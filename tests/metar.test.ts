import { describe, expect, it } from 'vitest';
import {
  applyWeatherOverride,
  computeFlowFromWind,
  parseCondition,
  type MetarData,
} from '../src/data/metar';

function createBaseMetar(overrides: Partial<MetarData> = {}): MetarData {
  return {
    source: 'live',
    fetchedAt: '2026-12-07T04:00:00.000Z',
    icaoId: 'ZSSS',
    temp: 21,
    dewp: 14,
    wdir: 30,
    wspdKt: 6,
    wspdMps: 3,
    visibLabel: '10km+',
    altimHpa: 1016,
    cover: 'CAVOK',
    rawOb: 'METAR ZSSS 070400Z 03003MPS 340V080 CAVOK 21/14 Q1016 NOSIG',
    condition: 'CLEAR',
    recommendedFlow: 'NORTH_36',
    ...overrides,
  };
}

describe('parseCondition', () => {
  it('classifies clear CAVOK observations as CLEAR', () => {
    expect(
      parseCondition('METAR ZSSS 060400Z 03003MPS 340V080 CAVOK 21/14 Q1016 NOSIG', 'CAVOK'),
    ).toBe('CLEAR');
    expect(
      parseCondition('METAR ZSSS 060400Z 03003MPS 9999 FEW030 21/14 Q1016 NOSIG', 'FEW'),
    ).toBe('CLEAR');
  });

  it('classifies BKN and OVC cloud cover as CLOUDY when no precipitation or fog is present', () => {
    expect(
      parseCondition('METAR ZSSS 060400Z 04005MPS 9999 BKN020 20/14 Q1015 NOSIG', 'BKN'),
    ).toBe('CLOUDY');
    expect(
      parseCondition('METAR ZSSS 060400Z 04005MPS 9999 OVC015 19/15 Q1014 NOSIG', 'OVC'),
    ).toBe('CLOUDY');
  });

  it('classifies FG, BR, and HZ observations as MIST', () => {
    expect(
      parseCondition('METAR ZSSS 060400Z 02002MPS 0600 FG VV002 15/15 Q1018 NOSIG', 'OVC'),
    ).toBe('MIST');
    expect(
      parseCondition('METAR ZSSS 060400Z 02002MPS 2500 BR SCT010 16/15 Q1017 NOSIG', 'SCT'),
    ).toBe('MIST');
    expect(
      parseCondition('METAR ZSSS 060400Z 05003MPS 4000 HZ FEW025 22/16 Q1014 NOSIG', 'FEW'),
    ).toBe('MIST');
  });

  it('classifies RA, -RA, and SHRA observations as RAIN', () => {
    expect(
      parseCondition('METAR ZSSS 060400Z 08006MPS 5000 RA OVC012 18/17 Q1010 NOSIG', 'OVC'),
    ).toBe('RAIN');
    expect(
      parseCondition('METAR ZSSS 060400Z 08005MPS 6000 -RA BKN015 18/16 Q1011 NOSIG', 'BKN'),
    ).toBe('RAIN');
    expect(
      parseCondition('METAR ZSSS 060400Z 11007MPS 4500 SHRA BKN018 23/21 Q1009 NOSIG', 'BKN'),
    ).toBe('RAIN');
  });

  it('classifies TS, VCTS, and +RA observations as STORM', () => {
    expect(
      parseCondition('METAR ZSSS 060400Z 18012G18MPS 2000 TSRA BKN010CB 25/23 Q1004 NOSIG', 'BKN'),
    ).toBe('STORM');
    expect(
      parseCondition('METAR ZSSS 060400Z 17008MPS 8000 VCTS SCT020CB 27/22 Q1006 NOSIG', 'SCT'),
    ).toBe('STORM');
    expect(
      parseCondition('METAR ZSSS 060400Z 15010MPS 1500 +RA OVC008 24/23 Q1005 NOSIG', 'OVC'),
    ).toBe('STORM');
  });

  it('ignores BECMG / TEMPO / RMK trend groups when main observation is clear (regression)', () => {
    expect(
      parseCondition(
        'METAR ZSSS 060400Z 03003MPS CAVOK 24/16 Q1015 BECMG TL1110 TSRA',
        'CAVOK',
      ),
    ).toBe('CLEAR');
    expect(
      parseCondition(
        'METAR ZSSS 060400Z 03003MPS CAVOK 24/16 Q1015 TEMPO SHRA',
        'CAVOK',
      ),
    ).toBe('CLEAR');
    expect(
      parseCondition(
        'METAR ZSSS 060400Z 03003MPS 9999 FEW030 24/16 Q1015 RMK VCTS DISTANT',
        'FEW',
      ),
    ).toBe('CLEAR');
  });
});

describe('computeFlowFromWind', () => {
  it('selects NORTH_36 for northerly, easterly, and westerly boundary winds', () => {
    expect(computeFlowFromWind(10)).toBe('NORTH_36');
    expect(computeFlowFromWind(90)).toBe('NORTH_36');
    expect(computeFlowFromWind(270)).toBe('NORTH_36');
    expect(computeFlowFromWind(360)).toBe('NORTH_36');
  });

  it('selects SOUTH_18 for southerly winds strictly between 90 and 270 degrees', () => {
    expect(computeFlowFromWind(91)).toBe('SOUTH_18');
    expect(computeFlowFromWind(180)).toBe('SOUTH_18');
    expect(computeFlowFromWind(215)).toBe('SOUTH_18');
    expect(computeFlowFromWind(269)).toBe('SOUTH_18');
  });

  it('falls back safely to NORTH_36 for calm, zero, negative, or non-finite values', () => {
    expect(computeFlowFromWind(0)).toBe('NORTH_36');
    expect(computeFlowFromWind(-20)).toBe('NORTH_36');
    expect(computeFlowFromWind(Number.NaN)).toBe('NORTH_36');
    expect(computeFlowFromWind(Number.POSITIVE_INFINITY)).toBe('NORTH_36');
  });
});

describe('applyWeatherOverride', () => {
  it('returns base unchanged for LIVE override and handles null base', () => {
    const base = createBaseMetar();
    expect(applyWeatherOverride(base, 'LIVE')).toBe(base);
    expect(applyWeatherOverride(null, 'STORM')).toBeNull();
  });

  it('overrides condition, visibLabel, cover, wind, and sandbox marker without mutating base', () => {
    const base = createBaseMetar({ wspdMps: 4, wspdKt: 8 });
    const snapshot = { ...base };

    const storm = applyWeatherOverride(base, 'STORM')!;
    expect(storm).not.toBe(base);
    expect(storm.condition).toBe('STORM');
    expect(storm.visibLabel).toBe('2.5 km');
    expect(storm.cover).toBe('OVC');
    expect(storm.wspdMps).toBeGreaterThanOrEqual(14);
    expect(storm.wspdKt).toBeGreaterThanOrEqual(27);
    expect(storm.rawOb).toMatch(/\[SANDBOX STORM\]$/);

    const mist = applyWeatherOverride(base, 'MIST')!;
    expect(mist.condition).toBe('MIST');
    expect(mist.visibLabel).toBe('800 m');
    expect(mist.cover).toBe('BKN');
    expect(mist.wspdMps).toBeLessThanOrEqual(3);
    expect(mist.rawOb).toMatch(/\[SANDBOX MIST\]$/);

    const rain = applyWeatherOverride(base, 'RAIN')!;
    expect(rain.condition).toBe('RAIN');
    expect(rain.visibLabel).toBe('4.0 km');
    expect(rain.cover).toBe('OVC');
    expect(rain.wspdMps).toBeGreaterThanOrEqual(7);
    expect(rain.rawOb).toMatch(/\[SANDBOX RAIN\]$/);

    const clear = applyWeatherOverride(storm, 'CLEAR')!;
    expect(clear.condition).toBe('CLEAR');
    expect(clear.visibLabel).toBe('10km+');
    expect(clear.cover).toBe('CAVOK');
    expect(clear.rawOb).toMatch(/\[SANDBOX CLEAR\]$/);
    expect(clear.rawOb).not.toContain('[SANDBOX STORM]');

    // Base object must remain completely untouched
    expect(base).toEqual(snapshot);
  });
});
