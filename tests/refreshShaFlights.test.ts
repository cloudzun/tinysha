import { describe, expect, it } from 'vitest';
import {
  calcAircraftAge,
  enrichFlightsWithAircraftIndexes,
  formatAircraftModelName,
  indexOpenSkyCsv,
  indexTar1090Csv,
  inferShaTerminal,
  mapAirLabsStatus,
  mergeFlightsWithSnapshot,
  normalizeAirLabsFlight,
  normalizeRegistration,
  parseAdsbdbAircraftResponse,
} from '../scripts/refresh-sha-flights.mjs';

describe('refresh-sha-flights helpers', () => {
  it('normalizes Chinese and international registrations cleanly', () => {
    expect(normalizeRegistration('b919a')).toBe('B-919A');
    expect(normalizeRegistration('B-32J0')).toBe('B-32J0');
    expect(normalizeRegistration('JA871A')).toBe('JA871A');
    expect(normalizeRegistration('')).toBe('--');
    expect(normalizeRegistration('--')).toBe('--');
  });

  it('infers SHA T1 vs T2 terminal accurately', () => {
    expect(inferShaTerminal('1', 'MU', 'SHA', 'PEK')).toBe('T1');
    expect(inferShaTerminal('T2', '9C', 'SHA', 'URC')).toBe('T2');
    expect(inferShaTerminal('', '9C', 'SHA', 'SYX')).toBe('T1');
    expect(inferShaTerminal('', 'MU', 'SHA', 'HND')).toBe('T1');
    expect(inferShaTerminal('', 'CX', 'HKG', 'SHA')).toBe('T1');
    expect(inferShaTerminal('', 'MU', 'SHA', 'PEK')).toBe('T2');
  });

  it('maps AirLabs status and delay thresholds to Chinese flight states', () => {
    expect(mapAirLabsStatus('landed', 0)).toBe('到达');
    expect(mapAirLabsStatus('active', 0)).toBe('起飞');
    expect(mapAirLabsStatus('cancelled', 0)).toBe('取消');
    expect(mapAirLabsStatus('scheduled', 25)).toBe('延误');
    expect(mapAirLabsStatus('scheduled', 5)).toBe('计划');
  });

  it('normalizes AirLabs schedule records and filters out codeshares', () => {
    const codeshare = normalizeAirLabsFlight(
      {
        airline_iata: 'FM',
        flight_iata: 'FM5101',
        cs_airline_iata: 'MU',
        cs_flight_iata: 'MU5101',
        dep_iata: 'SHA',
        arr_iata: 'PEK',
        dep_time: '2026-12-31 07:00',
        status: 'scheduled',
      },
      'DEP',
    );
    expect(codeshare).toBeNull();

    const routeHints = new Map([['DEP:MU9191', { aircraft_icao: 'C919' }]]);
    const operating = normalizeAirLabsFlight(
      {
        airline_iata: 'MU',
        flight_iata: 'MU9191',
        dep_iata: 'SHA',
        arr_iata: 'TFU',
        dep_terminal: '2',
        dep_gate: '56',
        dep_time: '2026-12-31 08:30',
        dep_estimated: '2026-12-31 08:40',
        status: 'active',
      },
      'DEP',
      routeHints,
    );

    expect(operating).not.toBeNull();
    expect(operating.flightNumber).toBe('MU9191');
    expect(operating.airlineName).toBe('中国东方航空股份有限公司');
    expect(operating.depCity).toBe('上海');
    expect(operating.arrAirport).toBe('成都天府');
    expect(operating.terminal).toBe('T2');
    expect(operating.boardGate).toBe('56');
    expect(operating.ftype).toBe('C919');
    expect(operating.genericModel).toBe('COMAC C919');
    expect(operating.planTime).toBe('2026-12-31 08:30:00');
    expect(operating.estTime).toBe('2026-12-31 08:40:00');
    expect(operating.flightState).toBe('起飞');
  });

  it('merges AirLabs updates while preserving registration, standGate, aircraftAge, and personal footprints', () => {
    const existing = [
      {
        flightNumber: 'MU5101',
        airlineName: '中国东方航空股份有限公司',
        airlineIata: 'MU',
        ftype: 'A20N',
        genericModel: 'Airbus A320-251N neo',
        registration: 'B-32J0',
        rawAnum: 'B32J0',
        direction: 'DEP',
        depCode: 'SHA',
        arrCode: 'PEK',
        depCity: '上海',
        arrCity: '北京',
        depAirport: '上海虹桥',
        arrAirport: '北京首都',
        terminal: 'T2',
        boardGate: '56',
        standGate: '256',
        checkinTable: 'C03-D07',
        isRemoteBridge: false,
        planTime: '2026-12-06 07:00:00',
        estTime: '2026-12-06 07:00:00',
        actualTime: '2026-12-06 07:05:00',
        outgateTime: '2026-12-06 06:58:00',
        ingateTime: '2026-12-06 09:05:00',
        flightState: '到达',
        boardState: '',
        delayReason: '',
        ontimeRate: '95.00%',
        aircraftAge: 2.1,
        myFlownCount: 4,
        myLastFlownDate: '2026-10-12',
      },
      {
        flightNumber: 'FM9265',
        airlineName: '上海航空有限公司',
        airlineIata: 'FM',
        ftype: 'JET',
        genericModel: 'JET',
        registration: '--',
        rawAnum: '',
        direction: 'DEP',
        depCode: 'SHA',
        arrCode: 'FOC',
        depCity: '上海',
        arrCity: '福州',
        depAirport: '上海虹桥',
        arrAirport: '福州长乐',
        terminal: 'T2',
        boardGate: '',
        standGate: '234',
        checkinTable: 'B,C,D',
        isRemoteBridge: false,
        planTime: '2026-12-06 06:55:00',
        estTime: '2026-12-06 06:55:00',
        actualTime: '',
        outgateTime: '',
        ingateTime: '',
        flightState: '提前取消',
        boardState: '',
        delayReason: '航司计划',
        ontimeRate: '100.00%',
      },
      {
        flightNumber: 'CA1520',
        airlineName: '中国国际航空股份有限公司',
        airlineIata: 'CA',
        ftype: 'A359',
        genericModel: 'Airbus A350-941',
        registration: 'B-308C',
        rawAnum: 'B308C',
        direction: 'DEP',
        depCode: 'SHA',
        arrCode: 'PEK',
        depCity: '上海',
        arrCity: '北京',
        depAirport: '上海虹桥',
        arrAirport: '北京首都',
        terminal: 'T2',
        boardGate: '30',
        standGate: '230',
        checkinTable: 'A06-A17',
        isRemoteBridge: false,
        planTime: '2026-12-06 21:00:00',
        estTime: '2026-12-06 21:00:00',
        actualTime: '',
        outgateTime: '',
        ingateTime: '',
        flightState: '计划',
        boardState: '',
        delayReason: '',
        ontimeRate: '92.00%',
        aircraftAge: 6.8,
      },
    ];

    const airlabs = [
      // Same family (A320 vs existing A20N) without reg -> should NOT downgrade A20N -> A320
      normalizeAirLabsFlight(
        {
          airline_iata: 'MU',
          flight_iata: 'MU5101',
          dep_iata: 'SHA',
          arr_iata: 'PEK',
          dep_terminal: '2',
          dep_gate: '58',
          dep_time: '2026-12-31 07:05',
          dep_estimated: '2026-12-31 07:10',
          aircraft_icao: 'A320',
          status: 'scheduled',
        },
        'DEP',
      ),
      // Previously cancelled JET -> upgraded to B738
      normalizeAirLabsFlight(
        {
          airline_iata: 'FM',
          flight_iata: 'FM9265',
          dep_iata: 'SHA',
          arr_iata: 'FOC',
          dep_terminal: '2',
          dep_gate: '62',
          dep_time: '2026-12-31 06:55',
          aircraft_icao: 'B738',
          status: 'scheduled',
        },
        'DEP',
      ),
      // Brand new flight discovered by AirLabs
      normalizeAirLabsFlight(
        {
          airline_iata: '9C',
          flight_iata: '9C8888',
          dep_iata: 'SHA',
          arr_iata: 'KWL',
          dep_time: '2026-12-31 12:15',
          aircraft_icao: 'A20N',
          status: 'scheduled',
        },
        'DEP',
      ),
    ];

    const { flights, stats } = mergeFlightsWithSnapshot(existing, airlabs, '2026-12-31');
    expect(stats.matchedCount).toBe(2);
    expect(stats.addedCount).toBe(1);
    expect(stats.preservedCount).toBe(1);
    expect(flights).toHaveLength(4);

    // Chronological order by HH:MM:SS
    expect(flights.map((f) => f.flightNumber)).toEqual(['FM9265', 'MU5101', '9C8888', 'CA1520']);

    const mu5101 = flights.find((f) => f.flightNumber === 'MU5101');
    expect(mu5101.planTime).toBe('2026-12-31 07:05:00');
    expect(mu5101.boardGate).toBe('58');
    expect(mu5101.standGate).toBe('256'); // preserved
    expect(mu5101.ftype).toBe('A20N'); // not downgraded to generic A320
    expect(mu5101.registration).toBe('B-32J0'); // preserved
    expect(mu5101.aircraftAge).toBe(2.1); // preserved
    expect(mu5101.myFlownCount).toBe(4); // preserved
    expect(mu5101.myLastFlownDate).toBe('2026-10-12'); // preserved
    expect(mu5101.actualTime).toBe(''); // stale previous-day actual cleared

    const fm9265 = flights.find((f) => f.flightNumber === 'FM9265');
    expect(fm9265.ftype).toBe('B738');
    expect(fm9265.genericModel).toBe('Boeing 737-800');
    expect(fm9265.flightState).toBe('计划');
    expect(fm9265.boardGate).toBe('62');

    const ca1520 = flights.find((f) => f.flightNumber === 'CA1520');
    expect(ca1520.planTime).toBe('2026-12-31 21:00:00'); // outside 10h window, preserved & date-aligned
    expect(ca1520.registration).toBe('B-308C');

    const new9c = flights.find((f) => f.flightNumber === '9C8888');
    expect(new9c.terminal).toBe('T1');
    expect(new9c.arrAirport).toBe('桂林两江');
    expect(new9c.genericModel).toBe('Airbus A320neo');
  });

  it('indexes OpenSky CSV, tar1090-db CSV, and ADSBDB responses to enrich aircraft type and age', () => {
    const openSkyCsv = [
      "'icao24','registration','manufacturername','model','typecode','built','firstflightdate'",
      "'781ef0','B-919A','Comac','C919','C919','2022-05-14',''",
      "'780abc','B-6507','Airbus','A330-343','A333','2014-06-01',''",
    ].join('\n');

    const tar1090Csv = [
      '782157;B-32J0;A20N;00;AIRBUS A-320neo;;;',
      '789999;B-9999;B789;00;BOEING 787-9 Dreamliner;2019;;',
    ].join('\n');

    const targetRegs = new Set(['B-919A', 'B-32J0', 'B-9999', 'B-8888']);
    const openSkyIndex = indexOpenSkyCsv(openSkyCsv, targetRegs);
    const tar1090Index = indexTar1090Csv(tar1090Csv, targetRegs);
    const adsbdbParsed = parseAdsbdbAircraftResponse({
      response: {
        aircraft: {
          type: 'A350-941',
          icao_type: 'A359',
          manufacturer: 'Airbus',
          mode_s: '781234',
          registration: 'B-8888',
        },
      },
    });
    const adsbdbIndex = new Map([['B-8888', adsbdbParsed]]);

    expect(calcAircraftAge('2022-05-14', '2026-12-31')).toBeCloseTo(4.6, 1);
    expect(formatAircraftModelName('Airbus', 'Airbus A320-214')).toBe('Airbus A320-214');

    const flights = [
      { flightNumber: 'MU9191', registration: 'B-919A', rawAnum: '', ftype: 'JET', genericModel: 'JET' },
      { flightNumber: '9C6927', registration: 'B-32J0', rawAnum: '', ftype: '', genericModel: '' },
      { flightNumber: 'FM9101', registration: 'B-9999', rawAnum: '', ftype: '', genericModel: '' },
      { flightNumber: 'MU5105', registration: 'B-8888', rawAnum: '', ftype: '', genericModel: '' },
    ];

    const stats = enrichFlightsWithAircraftIndexes(flights, '2026-12-31', {
      openSkyIndex,
      tar1090Index,
      adsbdbIndex,
    });

    expect(flights[0].ftype).toBe('C919');
    expect(flights[0].genericModel).toBe('COMAC C919');
    expect(flights[0].aircraftAge).toBeCloseTo(4.6, 1);
    expect(flights[0].rawAnum).toBe('B919A');

    expect(flights[1].ftype).toBe('A20N');
    expect(flights[1].genericModel).toBe('Airbus A320neo');

    expect(flights[2].ftype).toBe('B789');
    expect(flights[2].aircraftAge).toBeCloseTo(7.5, 1);

    expect(flights[3].ftype).toBe('A359');
    expect(flights[3].genericModel).toBe('Airbus A350-941');

    expect(stats.openSkyAgeHits).toBe(1);
    expect(stats.tar1090TypeHits).toBe(2);
    expect(stats.tar1090AgeHits).toBe(1);
    expect(stats.adsbdbTypeHits).toBe(1);
  });
});
