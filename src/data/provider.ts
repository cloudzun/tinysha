import {
  AIRLINES,
  type AircraftModelCode,
  type AirlineDef,
  type SpecialLiveryCode,
} from './airlines';
import { latLonToWorld } from '../world/hongqiaoMap';

export type FlightPhase =
  | 'APPROACH'
  | 'GO_AROUND'
  | 'LANDING_ROLL'
  | 'TAXI_IN'
  | 'PARKED'
  | 'PUSHBACK'
  | 'TAXI_OUT'
  | 'HOLD_SHORT'
  | 'LINEUP'
  | 'TAKEOFF'
  | 'CLIMB_OUT';

export type AircraftPhase = FlightPhase;

export interface AircraftState {
  id: string;
  callsign: string;
  flightNumber: string;
  registration: string;
  model: AircraftModelCode;
  airline: AirlineDef;
  originIata: string;
  originCity: string;
  destIata: string;
  destCity: string;
  gateId: string;
  terminal: 'T1' | 'T2' | 'FBO';
  phase: FlightPhase;
  x: number;
  y: number;
  heading: number;
  altitudeFt: number;
  speedKt: number;
  speedMs: number;
  isC919Special: boolean;
  specialLivery?: SpecialLiveryCode;
  specialNote?: string;
  runwayId: string;
  dwellProgress: number; // 0..1 when parked
  hasJetbridge: boolean;
  jetbridgeExtend: number; // 0..1 animated docking state
  scheduleId?: string;
  checkinZone?: string;
  isDelayed?: boolean;
  rawAnum?: string;
  boardGate?: string;
  standGate?: string;
  ontimeRate?: string;
  aircraftAge?: number;
  delayReason?: string;
  genericModel?: string;
  isLiveVariFlight?: boolean;
  livePicUrl?: string;
  liveGpsUpdatedAt?: string;
  plannedRoute?: { x: number; y: number }[];
  turnaroundStage?: string;
  awaitingTakeoffClearance?: boolean;
  goAroundCount?: number;
}

export interface FlightDataProvider {
  readonly mode: 'simulation' | 'variflight' | 'readsb' | 'fr24';
  update(dtSec: number): void;
  getAircraft(): AircraftState[];
}

/**
 * Raw record schema from local dump1090 / readsb `aircraft.json`.
 */
export interface ReadsbRawAircraft {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | 'ground';
  gs?: number;
  track?: number;
  origin?: string;
  dest?: string;
}

export const SAMPLE_READSB_SNAPSHOT: ReadsbRawAircraft[] = [
  {
    hex: '781C91',
    flight: 'CES9191 ',
    r: 'B-919A',
    t: 'C919',
    lat: 31.1965,
    lon: 121.3315,
    alt_baro: 'ground',
    gs: 145,
    track: 357,
    origin: 'SHA',
    dest: 'PKX',
  },
  {
    hex: '780A12',
    flight: 'CCA1502 ',
    r: 'B-2045',
    t: 'A333',
    lat: 31.1745,
    lon: 121.3365,
    alt_baro: 420,
    gs: 138,
    track: 357,
    origin: 'PEK',
    dest: 'SHA',
  },
  {
    hex: '7812F4',
    flight: 'DKH1251 ',
    r: 'B-209R',
    t: 'B789',
    lat: 31.1982,
    lon: 121.3263,
    alt_baro: 'ground',
    gs: 12,
    track: 180,
    origin: 'SHA',
    dest: 'SZX',
  },
  {
    hex: '780998',
    flight: 'CQH8801 ',
    r: 'B-8921',
    t: 'A320',
    lat: 31.1960,
    lon: 121.3405,
    alt_baro: 'ground',
    gs: 0,
    track: 90,
    origin: 'SHA',
    dest: 'KMG',
  },
  {
    hex: '781B09',
    flight: 'CSH9101 ',
    r: 'B-5612',
    t: 'B738',
    lat: 31.2240,
    lon: 121.3335,
    alt_baro: 1450,
    gs: 185,
    track: 356,
    origin: 'SHA',
    dest: 'PEK',
  },
  {
    hex: '780F88',
    flight: 'CES9001 ',
    r: 'B-605A',
    t: 'ARJ2',
    lat: 31.1912,
    lon: 121.3278,
    alt_baro: 'ground',
    gs: 16,
    track: 0,
    origin: 'SHA',
    dest: 'WNZ',
  },
];

function mapTypeCode(t?: string, reg?: string): AircraftModelCode {
  if (reg?.startsWith('B-919') || t?.toUpperCase().includes('C919')) return 'C919';
  const up = (t ?? '').toUpperCase();
  if (up.startsWith('ARJ') || up.includes('C909')) return 'C909';
  if (up.startsWith('GLF') || up.includes('G650') || up.includes('G550')) return 'G650';
  if (up.startsWith('B77')) return 'B777';
  if (up.startsWith('A35')) return 'A350';
  if (up.startsWith('B78')) return 'B787';
  if (up.startsWith('A33')) return 'A330';
  if (up.startsWith('B73')) return 'B737';
  return 'A320';
}

function matchAirlineByCallsign(callsign: string, fallback: AirlineDef): AirlineDef {
  const prefix3 = callsign.slice(0, 3).toUpperCase();
  const prefix2 = callsign.slice(0, 2).toUpperCase();
  return (
    AIRLINES.find((a) => a.icao === prefix3 || a.iata === prefix2) ?? fallback
  );
}

export class ReadsbJsonAdapter {
  private readonly fallbackAirline: AirlineDef;

  constructor(fallbackAirline: AirlineDef) {
    this.fallbackAirline = fallbackAirline;
  }

  /** Convert dump1090/readsb JSON records into TinySHA `AircraftState` objects. */
  public convert(records: ReadsbRawAircraft[]): AircraftState[] {
    const out: AircraftState[] = [];
    for (const rec of records) {
      if (typeof rec.lat !== 'number' || typeof rec.lon !== 'number') continue;
      const world = latLonToWorld(rec.lat, rec.lon);
      // Filter far-off aircraft outside ±12km around ZSSS
      if (Math.abs(world.x) > 12000 || Math.abs(world.y) > 12000) continue;

      const isGround = rec.alt_baro === 'ground' || (typeof rec.alt_baro === 'number' && rec.alt_baro < 50);
      const altFt = typeof rec.alt_baro === 'number' ? Math.round(rec.alt_baro) : 0;
      const gsKt = typeof rec.gs === 'number' ? rec.gs : 0;
      const callsign = (rec.flight ?? rec.hex).trim() || rec.hex;
      const airline = matchAirlineByCallsign(callsign, this.fallbackAirline);
      const model = mapTypeCode(rec.t, rec.r);
      const isC919 = model === 'C919';
      let specialLivery: SpecialLiveryCode | undefined;
      if (isC919) specialLivery = 'C919_FIRST';
      else if (rec.r === 'B-2002') specialLivery = 'MU_CIIE';
      else if (rec.r === 'B-209R') specialLivery = 'HO_PEONY';
      else if (model === 'G650') specialLivery = 'BIZJET';

      out.push({
        id: `adsb-${rec.hex}`,
        callsign,
        flightNumber: callsign,
        registration: rec.r ?? rec.hex.toUpperCase(),
        model,
        airline,
        originIata: rec.origin ?? 'ZSSS',
        originCity: rec.origin === 'SHA' ? '上海虹桥' : rec.origin ?? '实收航迹',
        destIata: rec.dest ?? '---',
        destCity: rec.dest ?? 'ADS-B 实收',
        gateId: '--',
        terminal: airline.terminal,
        phase: isGround ? (gsKt < 2 ? 'PARKED' : gsKt > 60 ? 'TAKEOFF' : 'TAXI_OUT') : altFt < 1500 ? 'APPROACH' : 'CLIMB_OUT',
        x: world.x,
        y: world.y,
        heading: rec.track ?? 0,
        altitudeFt: altFt,
        speedKt: Math.round(gsKt),
        speedMs: gsKt * 0.51444,
        isC919Special: isC919,
        specialLivery,
        specialNote: isC919 ? 'ADS-B 实测 C919 目标' : '实时 ADS-B / API 数据',
        runwayId: '36L/36R',
        dwellProgress: 0,
        hasJetbridge: false,
        jetbridgeExtend: 0,
      });
    }
    return out;
  }
}
