export type AircraftModelCode =
  | 'C909'
  | 'C919'
  | 'A320'
  | 'B737'
  | 'A330'
  | 'B787'
  | 'A350'
  | 'B777'
  | 'G650';

export type SpecialLiveryCode =
  | 'C919_FIRST'
  | 'MU_CIIE'
  | 'MU_DISNEY'
  | 'HO_PEONY'
  | 'BIZJET';

export interface AircraftSpec {
  code: AircraftModelCode;
  name: string;
  lengthM: number;
  wingspanM: number;
  approachSpeedMs: number;
  taxiSpeedMs: number;
  takeoffAccelMs2: number;
  rotateSpeedMs: number;
  isWidebody: boolean;
  rearEngine?: boolean;
}

export const AIRCRAFT_SPECS: Record<AircraftModelCode, AircraftSpec> = {
  C909: {
    code: 'C909',
    name: 'COMAC C909 (ARJ21)',
    lengthM: 33.5,
    wingspanM: 27.3,
    approachSpeedMs: 63,
    taxiSpeedMs: 11,
    takeoffAccelMs2: 2.35,
    rotateSpeedMs: 68,
    isWidebody: false,
    rearEngine: true,
  },
  G650: {
    code: 'G650',
    name: 'Gulfstream G650ER',
    lengthM: 30.4,
    wingspanM: 30.4,
    approachSpeedMs: 64,
    taxiSpeedMs: 11.5,
    takeoffAccelMs2: 2.6,
    rotateSpeedMs: 70,
    isWidebody: false,
    rearEngine: true,
  },
  C919: {
    code: 'C919',
    name: 'COMAC C919',
    lengthM: 38.9,
    wingspanM: 35.8,
    approachSpeedMs: 68,
    taxiSpeedMs: 11,
    takeoffAccelMs2: 2.35,
    rotateSpeedMs: 74,
    isWidebody: false,
  },
  A320: {
    code: 'A320',
    name: 'Airbus A320neo',
    lengthM: 37.6,
    wingspanM: 35.8,
    approachSpeedMs: 67,
    taxiSpeedMs: 11,
    takeoffAccelMs2: 2.35,
    rotateSpeedMs: 73,
    isWidebody: false,
  },
  B737: {
    code: 'B737',
    name: 'Boeing 737-800',
    lengthM: 39.5,
    wingspanM: 35.8,
    approachSpeedMs: 70,
    taxiSpeedMs: 11,
    takeoffAccelMs2: 2.4,
    rotateSpeedMs: 76,
    isWidebody: false,
  },
  A330: {
    code: 'A330',
    name: 'Airbus A330-300',
    lengthM: 63.7,
    wingspanM: 60.3,
    approachSpeedMs: 73,
    taxiSpeedMs: 10,
    takeoffAccelMs2: 2.1,
    rotateSpeedMs: 80,
    isWidebody: true,
  },
  B787: {
    code: 'B787',
    name: 'Boeing 787-9',
    lengthM: 62.8,
    wingspanM: 60.1,
    approachSpeedMs: 74,
    taxiSpeedMs: 10,
    takeoffAccelMs2: 2.15,
    rotateSpeedMs: 81,
    isWidebody: true,
  },
  A350: {
    code: 'A350',
    name: 'Airbus A350-900',
    lengthM: 66.8,
    wingspanM: 64.8,
    approachSpeedMs: 74,
    taxiSpeedMs: 10,
    takeoffAccelMs2: 2.1,
    rotateSpeedMs: 81,
    isWidebody: true,
  },
  B777: {
    code: 'B777',
    name: 'Boeing 777-300ER',
    lengthM: 73.9,
    wingspanM: 64.8,
    approachSpeedMs: 76,
    taxiSpeedMs: 9.5,
    takeoffAccelMs2: 2.0,
    rotateSpeedMs: 83,
    isWidebody: true,
  },
};

export interface AirlineDef {
  iata: string;
  icao: string;
  nameZh: string;
  nameEn: string;
  terminal: 'T1' | 'T2' | 'FBO';
  fuselageColor: string;
  tailPrimary: string;
  tailAccent: string;
  stripeColor: string;
  liveryTag?: string;
  models: AircraftModelCode[];
  destinations: { iata: string; city: string }[];
  weight: number;
}

export const AIRLINES: AirlineDef[] = [
  {
    iata: 'MU',
    icao: 'CES',
    nameZh: '中国东方航空',
    nameEn: 'China Eastern',
    terminal: 'T2',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#FFFFFF',
    tailAccent: '#D71920',
    stripeColor: '#0B3A82',
    models: ['C919', 'C909', 'A320', 'A330', 'A350', 'B777'],
    destinations: [
      { iata: 'PEK', city: '北京首都' },
      { iata: 'PKX', city: '北京大兴' },
      { iata: 'CAN', city: '广州白云' },
      { iata: 'SZX', city: '深圳宝安' },
      { iata: 'TFU', city: '成都天府' },
      { iata: 'XIY', city: '西安咸阳' },
      { iata: 'KMG', city: '昆明长水' },
    ],
    weight: 34,
  },
  {
    iata: 'FM',
    icao: 'CSH',
    nameZh: '上海航空',
    nameEn: 'Shanghai Airlines',
    terminal: 'T2',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#C8102E',
    tailAccent: '#F5B800',
    stripeColor: '#C8102E',
    models: ['B737', 'B787'],
    destinations: [
      { iata: 'PEK', city: '北京首都' },
      { iata: 'CAN', city: '广州白云' },
      { iata: 'CKG', city: '重庆江北' },
      { iata: 'SYX', city: '三亚凤凰' },
      { iata: 'URC', city: '乌鲁木齐' },
    ],
    weight: 16,
  },
  {
    iata: 'CA',
    icao: 'CCA',
    nameZh: '中国国际航空',
    nameEn: 'Air China',
    terminal: 'T2',
    fuselageColor: '#F9FAFB',
    tailPrimary: '#FFFFFF',
    tailAccent: '#CE1126',
    stripeColor: '#1D4ED8',
    models: ['A320', 'A330', 'A350', 'B777'],
    destinations: [
      { iata: 'PEK', city: '北京首都' },
      { iata: 'CTU', city: '成都双流' },
      { iata: 'TFU', city: '成都天府' },
      { iata: 'CKG', city: '重庆江北' },
    ],
    weight: 14,
  },
  {
    iata: 'CZ',
    icao: 'CSN',
    nameZh: '中国南方航空',
    nameEn: 'China Southern',
    terminal: 'T2',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#0066B3',
    tailAccent: '#E11D48',
    stripeColor: '#0066B3',
    models: ['A320', 'A330', 'B787', 'A350'],
    destinations: [
      { iata: 'CAN', city: '广州白云' },
      { iata: 'SZX', city: '深圳宝安' },
      { iata: 'PKX', city: '北京大兴' },
      { iata: 'WUH', city: '武汉天河' },
    ],
    weight: 12,
  },
  {
    iata: 'HO',
    icao: 'DKH',
    nameZh: '吉祥航空',
    nameEn: 'Juneyao Air',
    terminal: 'T2',
    fuselageColor: '#FFF7FA',
    tailPrimary: '#8E1538',
    tailAccent: '#D4AF37',
    stripeColor: '#A61C44',
    liveryTag: '梦旅生花彩绘',
    models: ['A320', 'B787'],
    destinations: [
      { iata: 'SZX', city: '深圳宝安' },
      { iata: 'CAN', city: '广州白云' },
      { iata: 'TFU', city: '成都天府' },
      { iata: 'CSX', city: '长沙黄花' },
      { iata: 'SYX', city: '三亚凤凰' },
    ],
    weight: 11,
  },
  {
    iata: 'MF',
    icao: 'CXA',
    nameZh: '厦门航空',
    nameEn: 'XiamenAir',
    terminal: 'T2',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#005BAC',
    tailAccent: '#38BDF8',
    stripeColor: '#005BAC',
    models: ['B737', 'B787'],
    destinations: [
      { iata: 'XMN', city: '厦门高崎' },
      { iata: 'FOC', city: '福州长乐' },
      { iata: 'PEK', city: '北京大兴' },
    ],
    weight: 6,
  },
  {
    iata: '9C',
    icao: 'CQH',
    nameZh: '春秋航空',
    nameEn: 'Spring Airlines',
    terminal: 'T1',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#008C45',
    tailAccent: '#65A30D',
    stripeColor: '#008C45',
    models: ['A320'],
    destinations: [
      { iata: 'SZX', city: '深圳宝安' },
      { iata: 'XMN', city: '厦门高崎' },
      { iata: 'SJW', city: '石家庄' },
      { iata: 'SYX', city: '三亚凤凰' },
      { iata: 'KMG', city: '昆明长水' },
    ],
    weight: 10,
  },
  {
    iata: 'NH',
    icao: 'ANA',
    nameZh: '全日空',
    nameEn: 'ANA',
    terminal: 'T1',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#002D72',
    tailAccent: '#0075C9',
    stripeColor: '#002D72',
    models: ['B787'],
    destinations: [{ iata: 'HND', city: '东京羽田' }],
    weight: 3,
  },
  {
    iata: 'JL',
    icao: 'JAL',
    nameZh: '日本航空',
    nameEn: 'Japan Airlines',
    terminal: 'T1',
    fuselageColor: '#FFFFFF',
    tailPrimary: '#FFFFFF',
    tailAccent: '#C8102E',
    stripeColor: '#C8102E',
    models: ['B787'],
    destinations: [{ iata: 'HND', city: '东京羽田' }],
    weight: 3,
  },
  {
    iata: 'KE',
    icao: 'KAL',
    nameZh: '大韩航空',
    nameEn: 'Korean Air',
    terminal: 'T1',
    fuselageColor: '#E0F2FE',
    tailPrimary: '#00A3E0',
    tailAccent: '#D71920',
    stripeColor: '#00256C',
    models: ['A330', 'B737'],
    destinations: [{ iata: 'GMP', city: '首尔金浦' }],
    weight: 3,
  },
  {
    iata: 'BR',
    icao: 'EVA',
    nameZh: '长荣航空',
    nameEn: 'EVA Air',
    terminal: 'T1',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#006E46',
    tailAccent: '#F97316',
    stripeColor: '#006E46',
    models: ['A330', 'A320'],
    destinations: [{ iata: 'TSA', city: '台北松山' }],
    weight: 3,
  },
  {
    iata: 'CX',
    icao: 'CPA',
    nameZh: '国泰航空',
    nameEn: 'Cathay Pacific',
    terminal: 'T1',
    fuselageColor: '#F8FAFC',
    tailPrimary: '#006564',
    tailAccent: '#FFFFFF',
    stripeColor: '#006564',
    models: ['A330', 'A350'],
    destinations: [{ iata: 'HKG', city: '香港国际' }],
    weight: 4,
  },
  {
    iata: 'BJ',
    icao: 'BIZ',
    nameZh: '虹桥公务机 FBO',
    nameEn: 'Hongqiao Business Jet',
    terminal: 'FBO',
    fuselageColor: '#FFFBEB',
    tailPrimary: '#0F172A',
    tailAccent: '#D4AF37',
    stripeColor: '#D4AF37',
    liveryTag: '公务专机',
    models: ['G650'],
    destinations: [
      { iata: 'HKG', city: '香港国际' },
      { iata: 'PEK', city: '北京首都' },
      { iata: 'SZX', city: '深圳宝安' },
      { iata: 'HND', city: '东京羽田' },
      { iata: 'SIN', city: '新加坡樟宜' },
      { iata: 'MFM', city: '澳门国际' },
    ],
    weight: 4,
  },
];

export interface SpecialFleetEntry {
  reg: string;
  flight: string;
  airlineIata: string;
  model: AircraftModelCode;
  livery: SpecialLiveryCode;
  routeIata: string;
  routeCity: string;
  note: string;
}

export const SPECIAL_FLEET: SpecialFleetEntry[] = [
  {
    reg: 'B-919A',
    flight: 'MU9191',
    airlineIata: 'MU',
    model: 'C919',
    livery: 'C919_FIRST',
    routeIata: 'PKX',
    routeCity: '北京大兴',
    note: '全球首架商业运营 C919',
  },
  {
    reg: 'B-2002',
    flight: 'MU5101',
    airlineIata: 'MU',
    model: 'B777',
    livery: 'MU_CIIE',
    routeIata: 'PEK',
    routeCity: '北京首都',
    note: '东航·进博号主题彩绘',
  },
  {
    reg: 'B-6507',
    flight: 'MU5107',
    airlineIata: 'MU',
    model: 'A330',
    livery: 'MU_DISNEY',
    routeIata: 'CAN',
    routeCity: '广州白云',
    note: '东航·上海迪士尼主题彩绘',
  },
  {
    reg: 'B-209R',
    flight: 'HO1251',
    airlineIata: 'HO',
    model: 'B787',
    livery: 'HO_PEONY',
    routeIata: 'SZX',
    routeCity: '深圳宝安',
    note: '吉祥航空·梦旅生花/绚彩花瓣彩绘',
  },
  {
    reg: 'B-8168',
    flight: 'BIZ650',
    airlineIata: 'BJ',
    model: 'G650',
    livery: 'BIZJET',
    routeIata: 'HKG',
    routeCity: '香港国际',
    note: '虹桥公务机基地 · 湾流 G650ER',
  },
];

export const C919_FLEET = [
  { reg: 'B-919A', flight: 'MU9191', routeIata: 'PKX', routeCity: '北京大兴', note: '全球首架商业运营 C919' },
  { reg: 'B-919C', flight: 'MU9197', routeIata: 'TFU', routeCity: '成都天府', note: '东航第2架批产型 C919' },
  { reg: 'B-919D', flight: 'MU5159', routeIata: 'CAN', routeCity: '广州白云', note: '沪穗快线 C919 执飞' },
  { reg: 'B-919E', flight: 'MU2152', routeIata: 'XIY', routeCity: '西安咸阳', note: '沪陕航线 C919 执飞' },
];
