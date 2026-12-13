import { describe, expect, it } from 'vitest';
import { computeFlowFromWind, parseCondition } from '../src/data/metar';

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

  it('ignores BECMG / TEMPO / NOSIG / RMK trend groups when main observation is clear (regression)', () => {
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
        'METAR ZSSS 060400Z 03003MPS CAVOK 24/16 Q1015 NOSIG TSRA',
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
