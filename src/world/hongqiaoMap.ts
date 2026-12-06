export interface Point2D {
  x: number;
  y: number;
}

export const ARP_LAT = 31.1980;
export const ARP_LON = 121.3340;
const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON = 95120;

/** Convert WGS-84 (lat, lon) to local Hongqiao metric world coordinates (+x East, +y North). */
export function latLonToWorld(lat: number, lon: number): Point2D {
  return {
    x: (lon - ARP_LON) * METERS_PER_DEG_LON,
    y: (lat - ARP_LAT) * METERS_PER_DEG_LAT,
  };
}

/** Convert local Hongqiao metric world coordinates back to WGS-84 (lat, lon). */
export function worldToLatLon(x: number, y: number): { lat: number; lon: number } {
  return {
    lat: ARP_LAT + y / METERS_PER_DEG_LAT,
    lon: ARP_LON + x / METERS_PER_DEG_LON,
  };
}

export interface RunwaySpec {
  id: string;
  northId: string;
  southId: string;
  northEnd: Point2D;
  southEnd: Point2D;
  width: number;
  surface: 'asphalt' | 'concrete';
  displacedNorth: number;
  displacedSouth: number;
  lengthLabel: string;
}

export const RUNWAYS: RunwaySpec[] = [
  {
    id: '18L/36R',
    northId: '18L',
    southId: '36R',
    northEnd: { x: 19, y: 1445 },
    southEnd: { x: 171, y: -1756 },
    width: 45,
    surface: 'asphalt',
    displacedNorth: 100,
    displacedSouth: 100,
    lengthLabel: '3400m × 45m',
  },
  {
    id: '18R/36L',
    northId: '18R',
    southId: '36L',
    northEnd: { x: -333, y: 1245 },
    southEnd: { x: -219, y: -1467 },
    width: 60,
    surface: 'concrete',
    displacedNorth: 300,
    displacedSouth: 300,
    lengthLabel: '3300m × 60m',
  },
];

export interface ApronPolygon {
  id: string;
  points: Point2D[];
  surface: 'concrete' | 'asphalt';
}

export const APRONS: ApronPolygon[] = [
  {
    id: 't2-apron',
    surface: 'concrete',
    points: [
      { x: -860, y: 740 },
      { x: -490, y: 740 },
      { x: -460, y: -1160 },
      { x: -860, y: -1160 },
    ],
  },
  {
    id: 't2-remote-north',
    surface: 'concrete',
    points: [
      { x: -890, y: 1180 },
      { x: -490, y: 1180 },
      { x: -490, y: 740 },
      { x: -890, y: 740 },
    ],
  },
  {
    id: 't1-apron',
    surface: 'concrete',
    points: [
      { x: 350, y: 460 },
      { x: 740, y: 460 },
      { x: 760, y: -920 },
      { x: 350, y: -920 },
    ],
  },
  {
    id: 'fbo-apron',
    surface: 'concrete',
    points: [
      { x: -860, y: -1170 },
      { x: -595, y: -1170 },
      { x: -595, y: -1440 },
      { x: -860, y: -1440 },
    ],
  },
];

export interface BuildingFootprint {
  id: string;
  label: string;
  kind: 'terminal' | 'station' | 'hub' | 'tower' | 'service';
  points: Point2D[];
  heightFactor: number;
}

export const BUILDINGS: BuildingFootprint[] = [
  // Terminal 2 Main Building
  {
    id: 't2-main',
    label: 'T2 航站楼',
    kind: 'terminal',
    heightFactor: 1.0,
    points: [
      { x: -1020, y: 310 },
      { x: -835, y: 310 },
      { x: -835, y: -750 },
      { x: -1020, y: -750 },
    ],
  },
  // T2 North Concourse Pier
  {
    id: 't2-pier-n',
    label: 'T2 北指廊',
    kind: 'terminal',
    heightFactor: 0.8,
    points: [
      { x: -865, y: 690 },
      { x: -785, y: 690 },
      { x: -785, y: 240 },
      { x: -865, y: 240 },
    ],
  },
  // T2 Center Pier
  {
    id: 't2-pier-c',
    label: 'T2 中央指廊',
    kind: 'terminal',
    heightFactor: 0.85,
    points: [
      { x: -855, y: 150 },
      { x: -775, y: 150 },
      { x: -775, y: -590 },
      { x: -855, y: -590 },
    ],
  },
  // T2 South Concourse Pier
  {
    id: 't2-pier-s',
    label: 'T2 南指廊',
    kind: 'terminal',
    heightFactor: 0.8,
    points: [
      { x: -865, y: -670 },
      { x: -785, y: -670 },
      { x: -785, y: -1100 },
      { x: -865, y: -1100 },
    ],
  },
  // Hongqiao Transportation Center (GTC) connecting Rail & T2
  {
    id: 'gtc-hub',
    label: '虹桥交通中心',
    kind: 'hub',
    heightFactor: 0.65,
    points: [
      { x: -1385, y: 95 },
      { x: -1030, y: 95 },
      { x: -1030, y: -535 },
      { x: -1385, y: -535 },
    ],
  },
  // Shanghai Hongqiao Railway Station Main Canopy
  {
    id: 'rail-station',
    label: '上海虹桥站',
    kind: 'station',
    heightFactor: 1.15,
    points: [
      { x: -1940, y: 240 },
      { x: -1440, y: 240 },
      { x: -1440, y: -680 },
      { x: -1940, y: -680 },
    ],
  },
  // Terminal 1 Building A (North Wing)
  {
    id: 't1-a',
    label: 'T1 A楼',
    kind: 'terminal',
    heightFactor: 0.85,
    points: [
      { x: 695, y: 290 },
      { x: 855, y: 290 },
      { x: 875, y: -110 },
      { x: 705, y: -110 },
    ],
  },
  // Terminal 1 Building B (South Wing)
  {
    id: 't1-b',
    label: 'T1 B楼',
    kind: 'terminal',
    heightFactor: 0.85,
    points: [
      { x: 705, y: -180 },
      { x: 875, y: -180 },
      { x: 850, y: -620 },
      { x: 690, y: -620 },
    ],
  },
  // Historic & Main ATC Tower near T1
  {
    id: 't1-tower',
    label: '虹桥塔台',
    kind: 'tower',
    heightFactor: 1.5,
    points: [
      { x: 540, y: 420 },
      { x: 590, y: 420 },
      { x: 590, y: 370 },
      { x: 540, y: 370 },
    ],
  },
  // West ATC Tower
  {
    id: 'west-tower',
    label: '西塔台',
    kind: 'tower',
    heightFactor: 1.4,
    points: [
      { x: -120, y: 20 },
      { x: -80, y: 20 },
      { x: -80, y: -20 },
      { x: -120, y: -20 },
    ],
  },
  // Hongqiao Business Aviation Base (FBO) Hangar
  {
    id: 'fbo-hangar',
    label: '公务机 FBO',
    kind: 'service',
    heightFactor: 0.75,
    points: [
      { x: -960, y: -1210 },
      { x: -845, y: -1210 },
      { x: -845, y: -1410 },
      { x: -960, y: -1410 },
    ],
  },
];

export const GTC_SKYLIGHTS: { x: number; y: number; w: number; h: number }[] = [
  { x: -1330, y: -70, w: 240, h: 90 },
  { x: -1330, y: -260, w: 240, h: 110 },
  { x: -1330, y: -470, w: 240, h: 90 },
];

export const SKYBRIDGES: { from: Point2D; to: Point2D }[] = [
  { from: { x: -1440, y: -120 }, to: { x: -1385, y: -120 } },
  { from: { x: -1440, y: -320 }, to: { x: -1385, y: -320 } },
  { from: { x: -1030, y: -120 }, to: { x: -1020, y: -120 } },
  { from: { x: -1030, y: -320 }, to: { x: -1020, y: -320 } },
];

export const TRAFFIC_LIGHTS: Point2D[] = [
  { x: -1150, y: 320 },
  { x: -1150, y: -560 },
];

export interface MetroLineSpec {
  id: string;
  name: string;
  color: string;
  isAirportLink?: boolean;
  path: Point2D[];
  stations: { name: string; pos: Point2D }[];
}

export const METRO_LINES: MetroLineSpec[] = [
  {
    id: 'line2',
    name: '地铁 2 号线',
    color: '#97D700',
    path: [
      { x: -2900, y: -185 },
      { x: -1690, y: -185 },
      { x: -940, y: -185 },
      { x: -100, y: -185 },
      { x: 1650, y: -140 },
    ],
    stations: [
      { name: '虹桥火车站', pos: { x: -1690, y: -185 } },
      { name: '虹桥2号航站楼', pos: { x: -940, y: -185 } },
    ],
  },
  {
    id: 'line10',
    name: '地铁 10 号线',
    color: '#C1A7E2',
    path: [
      { x: -2900, y: -255 },
      { x: -1690, y: -255 },
      { x: -940, y: -255 },
      { x: 750, y: -255 },
      { x: 1650, y: -280 },
    ],
    stations: [
      { name: '虹桥火车站', pos: { x: -1690, y: -255 } },
      { name: '虹桥2号航站楼', pos: { x: -940, y: -255 } },
      { name: '虹桥1号航站楼', pos: { x: 750, y: -255 } },
    ],
  },
  {
    id: 'line17',
    name: '地铁 17 号线',
    color: '#BC796F',
    path: [
      { x: -2900, y: 120 },
      { x: -2250, y: -40 },
      { x: -1690, y: -140 },
    ],
    stations: [{ name: '虹桥火车站', pos: { x: -1690, y: -140 } }],
  },
  {
    id: 'airport-link',
    name: '市域机场线',
    color: '#00A0E9',
    isAirportLink: true,
    path: [
      { x: -1450, y: -340 },
      { x: -940, y: -340 },
      { x: -650, y: -1200 },
      { x: -150, y: -2050 },
      { x: 1650, y: -2300 },
    ],
    stations: [
      { name: '虹桥2号航站楼站', pos: { x: -940, y: -340 } },
    ],
  },
];

export interface HighwaySpec {
  id: string;
  name: string;
  width: number;
  points: Point2D[];
  twoWay: boolean;
}

export const HIGHWAYS: HighwaySpec[] = [
  {
    id: 'songze',
    name: '崧泽高架',
    width: 34,
    twoWay: true,
    points: [
      { x: -2950, y: 1580 },
      { x: -1850, y: 1520 },
      { x: -750, y: 1540 },
      { x: 650, y: 1620 },
      { x: 1650, y: 1660 },
    ],
  },
  {
    id: 'jiamin',
    name: '嘉闵高架',
    width: 34,
    twoWay: true,
    points: [
      { x: -2280, y: 2200 },
      { x: -2260, y: 400 },
      { x: -2240, y: -1100 },
      { x: -2220, y: -2350 },
    ],
  },
  {
    id: 'g50-yanan',
    name: '延安/沪渝高架',
    width: 36,
    twoWay: true,
    points: [
      { x: -2950, y: -1950 },
      { x: -1400, y: -1930 },
      { x: 150, y: -1960 },
      { x: 1650, y: -1880 },
    ],
  },
  {
    id: 's20-outer',
    name: 'S20 外环高速',
    width: 36,
    twoWay: true,
    points: [
      { x: 1180, y: 2200 },
      { x: 1160, y: 200 },
      { x: 1140, y: -1200 },
      { x: 1130, y: -2350 },
    ],
  },
  {
    id: 'shenkun',
    name: '申昆路 / 虹翔路',
    width: 22,
    twoWay: true,
    points: [
      { x: -1150, y: 1500 },
      { x: -1150, y: 380 },
      { x: -1150, y: -900 },
      { x: -1150, y: -1920 },
    ],
  },
];

export interface RailTrackSpec {
  index: number;
  xOffset: number;
  points: Point2D[];
  direction: 'north' | 'south' | 'both';
}

export const RAIL_TRACKS: RailTrackSpec[] = Array.from({ length: 12 }, (_, idx) => {
  const xPlatform = -1870 + idx * 34;
  const fanShift = (idx - 5.5) * 18;
  return {
    index: idx + 1,
    xOffset: xPlatform,
    direction: idx < 6 ? 'north' : 'south',
    points: [
      { x: xPlatform - fanShift * 0.65, y: 2350 },
      { x: xPlatform - fanShift * 0.2, y: 900 },
      { x: xPlatform, y: 340 },
      { x: xPlatform, y: -780 },
      { x: xPlatform + fanShift * 0.2, y: -1350 },
      { x: xPlatform + fanShift * 0.7, y: -2350 },
    ],
  };
});

export interface EasterEggLandmark {
  id: 'spotters' | 'old-tower' | 'taxi-queue' | 'c919-hero' | 'fbo-base';
  title: string;
  subtitle: string;
  description: string;
  pos: Point2D;
  radius: number;
}

export const EASTER_EGGS: EasterEggLandmark[] = [
  {
    id: 'spotters',
    title: '空港一路观机坪',
    subtitle: '虹桥经典拍机点 · Runway Spotters',
    description:
      '东跑道（18L/36R）南端外侧的传奇拍机点！每当航班五边低空掠过准备接地时，地面上的摄影师们都会举起长焦镜头疯狂连拍（注意看镜头闪光）。',
    pos: { x: 255, y: -1875 },
    radius: 55,
  },
  {
    id: 'old-tower',
    title: '虹桥老塔台',
    subtitle: 'T1 航站楼旁的历史地标',
    description:
      '守护虹桥东侧航站楼与东跑道数十年的老塔台，见证了虹桥从军民合用小机场成长为长三角门户枢纽。如今西塔台协同指挥双跑道独立平行运行。',
    pos: { x: 565, y: 395 },
    radius: 50,
  },
  {
    id: 'taxi-queue',
    title: 'T2 出租车蓄车长龙',
    subtitle: '虹桥枢纽经典风景线',
    description:
      '大众薄荷绿、强生明黄、锦江深蓝……上海三大经典出租车在 T2 到达层外排队候客，与旁边的高铁客流无缝衔接。',
    pos: { x: -1075, y: -640 },
    radius: 65,
  },
  {
    id: 'c919-hero',
    title: '国产大飞机 C919 专属航班',
    subtitle: '东航全球首架 B-919A · MU9191',
    description:
      '上海虹桥是中国商飞 C919 商业运营的摇篮！东航 MU9191 每日从这里飞往北京大兴、成都天府与西安。在场内找到并点击正在运行中的 C919 即可点亮。',
    pos: { x: -755, y: 35 },
    radius: 55,
  },
  {
    id: 'fbo-base',
    title: '虹桥公务机基地 FBO',
    subtitle: 'T2 南侧高端公务机坪',
    description:
      '中国内地最繁忙的公务机运营基地之一！湾流 G650ER、庞巴迪环球快车等公务机停靠于此，拥有独立候机楼与机库。',
    pos: { x: -760, y: -1310 },
    radius: 60,
  },
];

export interface CameraPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  zoom: number;
}

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'overview', label: '全景', x: -450, y: -120, zoom: 0.34 },
  { id: 't2', label: 'T2', x: -790, y: -180, zoom: 0.72 },
  { id: 'runways', label: '双跑道', x: -80, y: -120, zoom: 0.45 },
  { id: 't1', label: 'T1', x: 640, y: -180, zoom: 0.78 },
  { id: 'hsr', label: '虹桥站', x: -1580, y: -220, zoom: 0.65 },
  { id: 'fbo', label: '公务机', x: -740, y: -1290, zoom: 0.88 },
];
