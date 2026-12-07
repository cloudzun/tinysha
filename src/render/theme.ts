export type TimeOfDayMode = 'auto' | 'day' | 'sunset' | 'night';

export interface WorldPalette {
  modeName: 'day' | 'dawn' | 'sunset' | 'night';
  isDark: boolean;
  landBg: string;
  turfBg: string;
  turfStripe: string;
  apronBg: string;
  taxiwayBg: string;
  taxiLine: string;
  runwayAsphalt: string;
  runwayConcrete: string;
  runwayMarking: string;
  highwayBg: string;
  highwayEdge: string;
  railBed: string;
  buildingShadow: string;
  terminalRoof: string;
  terminalRib: string;
  stationRoof: string;
  stationRib: string;
  hubRoof: string;
  labelText: string;
  pillBg: string;
  pillBorder: string;
  ambientTint: string;
}

const PALETTES: Record<'day' | 'dawn' | 'sunset' | 'night', WorldPalette> = {
  day: {
    modeName: 'day',
    isDark: false,
    landBg: '#E6ECE4',
    turfBg: '#C8DDBF',
    turfStripe: '#BFD6B6',
    apronBg: '#CBD5E1',
    taxiwayBg: '#94A3B8',
    taxiLine: '#FACC15',
    runwayAsphalt: '#334155',
    runwayConcrete: '#64748B',
    runwayMarking: '#F8FAFC',
    highwayBg: '#475569',
    highwayEdge: '#94A3B8',
    railBed: '#B8C0C8',
    buildingShadow: 'rgba(15, 23, 42, 0.22)',
    terminalRoof: '#F1F5F9',
    terminalRib: '#CBD5E1',
    stationRoof: '#E2E8F0',
    stationRib: '#94A3B8',
    hubRoof: '#E7EDF4',
    labelText: '#0F172A',
    pillBg: 'rgba(255, 255, 255, 0.88)',
    pillBorder: 'rgba(15, 23, 42, 0.14)',
    ambientTint: 'rgba(255, 255, 255, 0)',
  },
  dawn: {
    modeName: 'dawn',
    isDark: false,
    landBg: '#D8DDE4',
    turfBg: '#9FB8A8',
    turfStripe: '#95AF9E',
    apronBg: '#9AA8BA',
    taxiwayBg: '#6E7F96',
    taxiLine: '#F59E0B',
    runwayAsphalt: '#283344',
    runwayConcrete: '#4D5C70',
    runwayMarking: '#F1F5F9',
    highwayBg: '#3A4658',
    highwayEdge: '#738297',
    railBed: '#949FAB',
    buildingShadow: 'rgba(15, 23, 42, 0.30)',
    terminalRoof: '#E2E8F0',
    terminalRib: '#B5C2D1',
    stationRoof: '#D6DFEB',
    stationRib: '#8E9FB3',
    hubRoof: '#DCE4EE',
    labelText: '#0F172A',
    pillBg: 'rgba(248, 250, 252, 0.86)',
    pillBorder: 'rgba(15, 23, 42, 0.16)',
    ambientTint: 'rgba(251, 191, 146, 0.14)',
  },
  sunset: {
    modeName: 'sunset',
    isDark: false,
    landBg: '#CFC2BC',
    turfBg: '#969E86',
    turfStripe: '#8C947C',
    apronBg: '#9B9292',
    taxiwayBg: '#6B6870',
    taxiLine: '#FBBF24',
    runwayAsphalt: '#26232D',
    runwayConcrete: '#47424F',
    runwayMarking: '#FEF3C7',
    highwayBg: '#393440',
    highwayEdge: '#7A6E7B',
    railBed: '#877E85',
    buildingShadow: 'rgba(30, 15, 20, 0.34)',
    terminalRoof: '#F3DFD6',
    terminalRib: '#CFAFA3',
    stationRoof: '#EAD3CA',
    stationRib: '#B08F86',
    hubRoof: '#EBD7CE',
    labelText: '#1E1B24',
    pillBg: 'rgba(255, 247, 237, 0.88)',
    pillBorder: 'rgba(120, 53, 15, 0.22)',
    ambientTint: 'rgba(249, 115, 22, 0.17)',
  },
  night: {
    modeName: 'night',
    isDark: true,
    landBg: '#0B1220',
    turfBg: '#0F1C24',
    turfStripe: '#13222B',
    apronBg: '#1E293B',
    taxiwayBg: '#172030',
    taxiLine: '#D97706',
    runwayAsphalt: '#090D16',
    runwayConcrete: '#162032',
    runwayMarking: '#CBD5E1',
    highwayBg: '#111827',
    highwayEdge: '#334155',
    railBed: '#172133',
    buildingShadow: 'rgba(0, 0, 0, 0.55)',
    terminalRoof: '#253349',
    terminalRib: '#3B4E6B',
    stationRoof: '#1E2A3D',
    stationRib: '#354866',
    hubRoof: '#223045',
    labelText: '#E2E8F0',
    pillBg: 'rgba(15, 23, 42, 0.85)',
    pillBorder: 'rgba(148, 163, 184, 0.25)',
    ambientTint: 'rgba(10, 18, 38, 0.16)',
  },
};

export function getShanghaiHour(nowDate: Date = new Date()): number {
  const str = nowDate.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  const [h, m] = str.split(':').map(Number);
  return (h || 0) + (m || 0) / 60;
}

export function resolvePalette(mode: TimeOfDayMode, nowDate: Date = new Date()): WorldPalette {
  if (mode === 'day') return PALETTES.day;
  if (mode === 'sunset') return PALETTES.sunset;
  if (mode === 'night') return PALETTES.night;

  const h = getShanghaiHour(nowDate);
  if (h >= 5.5 && h < 7.5) return PALETTES.dawn;
  if (h >= 7.5 && h < 17.0) return PALETTES.day;
  if (h >= 17.0 && h < 19.0) return PALETTES.sunset;
  return PALETTES.night;
}
