export type BusHubId = 'EAST_HUB' | 'WEST_HUB' | 'T1_STOP';

export interface HubBusRoute {
  id: string;
  routeNo: string;
  hubId: BusHubId;
  hubName: string;
  bayLabel: string;
  origin: string;
  terminus: string;
  keyStops: string;
  fare: string;
  firstTrain: string;
  lastTrain: string;
  headwayMin: number;
  isNight: boolean;
  isAirportExpress: boolean;
  color: string;
}

export type BusBoardRow = HubBusRoute & {
  operating: boolean;
  nextMin: number | null;
  statusZh: string;
  statusTone: 'cyan' | 'green' | 'amber' | 'slate';
};

export const HONGQIAO_BUS_ROUTES: HubBusRoute[] = [
  // EAST_HUB (虹桥东交通中心 / T2) — 6 routes
  {
    id: 'east-hub-4',
    routeNo: '虹桥枢纽4路',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 1号站台',
    origin: '虹桥东交通中心',
    terminus: '紫竹科学园区',
    keyStops: '七宝 · 莘庄 · 春申路 · 剑川路',
    fare: '¥1-7',
    firstTrain: '06:00',
    lastTrain: '23:00',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#10B981',
  },
  {
    id: 'east-hub-9',
    routeNo: '虹桥枢纽9路',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 2号站台',
    origin: '虹桥东交通中心',
    terminus: '嘉定客运中心',
    keyStops: '嘉闵高架 · 南翔 · 嘉定新城',
    fare: '¥1-10',
    firstTrain: '06:00',
    lastTrain: '23:00',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#10B981',
  },
  {
    id: 'east-airport-1',
    routeNo: '机场一线',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 3号站台',
    origin: '虹桥东交通中心(T2)',
    terminus: '浦东1号2号航站楼',
    keyStops: '直达浦东国际机场 T1 / T2（经迎宾高速）',
    fare: '¥34',
    firstTrain: '06:00',
    lastTrain: '23:00',
    headwayMin: 20,
    isNight: false,
    isAirportExpress: true,
    color: '#06B6D4',
  },
  {
    id: 'east-316-night',
    routeNo: '316路(夜宵)',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 4号站台',
    origin: '虹桥东交通中心',
    terminus: '延安东路中山东一路',
    keyStops: '北翟路 · 天山路 · 静安寺 · 人民广场',
    fare: '¥2',
    firstTrain: '23:00',
    lastTrain: '05:00',
    headwayMin: 25,
    isNight: true,
    isAirportExpress: false,
    color: '#F59E0B',
  },
  {
    id: 'east-320-night',
    routeNo: '320路(夜宵)',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 5号站台',
    origin: '虹桥东交通中心',
    terminus: '延安东路中山东一路',
    keyStops: '延安西路 · 中山公园 · 静安寺 · 外滩',
    fare: '¥2',
    firstTrain: '23:30',
    lastTrain: '04:50',
    headwayMin: 25,
    isNight: true,
    isAirportExpress: false,
    color: '#F59E0B',
  },
  {
    id: 'east-shouhang-night',
    routeNo: '守航夜宵线',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 6号站台',
    origin: '虹桥东交通中心(T2)',
    terminus: '浦东1号2号航站楼',
    keyStops: '延安西路华山路 · 世纪大道 · 龙阳路 · 浦东机场',
    fare: '¥18-34',
    firstTrain: '23:00',
    lastTrain: '05:00',
    headwayMin: 30,
    isNight: true,
    isAirportExpress: true,
    color: '#F59E0B',
  },

  // WEST_HUB (虹桥西交通中心 / 火车站) — 9 routes
  {
    id: 'west-hub-1',
    routeNo: '虹桥枢纽1路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 1号车道',
    origin: '虹桥西交通中心',
    terminus: '上海南站',
    keyStops: '七宝 · 顾戴路 · 漕宝路',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '23:00',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hub-5',
    routeNo: '虹桥枢纽5路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 2号车道',
    origin: '虹桥西交通中心',
    terminus: '南桥汽车站',
    keyStops: 'S4沪金高速 · 奉浦大桥 · 奉贤南桥',
    fare: '¥1-11',
    firstTrain: '06:00',
    lastTrain: '22:30',
    headwayMin: 20,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hub-6',
    routeNo: '虹桥枢纽6路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 3号车道',
    origin: '虹桥西交通中心',
    terminus: '青浦新城站',
    keyStops: '沪青平公路 · 徐泾 · 赵巷 · 青浦城区',
    fare: '¥1-8',
    firstTrain: '06:00',
    lastTrain: '22:30',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hub-7',
    routeNo: '虹桥枢纽7路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 4号车道',
    origin: '虹桥西交通中心',
    terminus: '石化汽车站',
    keyStops: 'G15沈海高速 · 亭卫公路 · 金山石化',
    fare: '¥1-13',
    firstTrain: '06:15',
    lastTrain: '21:45',
    headwayMin: 25,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hub-8',
    routeNo: '虹桥枢纽8路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 5号车道',
    origin: '虹桥西交通中心',
    terminus: '朱泾汽车站',
    keyStops: 'G60沪昆高速 · 亭林 · 金山朱泾',
    fare: '¥1-12',
    firstTrain: '06:30',
    lastTrain: '21:30',
    headwayMin: 25,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hub-10',
    routeNo: '虹桥枢纽10路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 6号车道',
    origin: '虹桥西交通中心',
    terminus: '松江城东站',
    keyStops: 'G50/G60 · 松江大学城 · 松江新城',
    fare: '¥1-9',
    firstTrain: '06:00',
    lastTrain: '22:30',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-173',
    routeNo: '173路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 7号车道',
    origin: '虹桥西交通中心',
    terminus: '金耀路鹤霞路',
    keyStops: '七宝 · 华漕 · 江桥镇',
    fare: '¥2',
    firstTrain: '05:30',
    lastTrain: '22:30',
    headwayMin: 14,
    isNight: false,
    isAirportExpress: false,
    color: '#34D399',
  },
  {
    id: 'west-189-short',
    routeNo: '189路区间',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 8号车道',
    origin: '虹桥西交通中心',
    terminus: '莘庄地铁站北广场',
    keyStops: '七宝老街 · 七莘路 · 莘庄',
    fare: '¥2',
    firstTrain: '05:45',
    lastTrain: '22:30',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#34D399',
  },
  {
    id: 'west-cbd-1',
    routeNo: '虹桥商务区1路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 9号车道',
    origin: '虹桥西交通中心',
    terminus: '商务区环线',
    keyStops: '申虹路 · 国家会展中心 · 申长路',
    fare: '¥2',
    firstTrain: '06:30',
    lastTrain: '21:00',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#38BDF8',
  },

  // T1_STOP (T1 航站楼公交站) — 3 routes
  {
    id: 't1-807',
    routeNo: '807路',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 到达区公交站',
    origin: '虹桥机场1号航站楼',
    terminus: '清涧新村(真光路)',
    keyStops: '友乐路 · 北新泾 · 真光路',
    fare: '¥2',
    firstTrain: '05:30',
    lastTrain: '22:30',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#60A5FA',
  },
  {
    id: 't1-941',
    routeNo: '941路',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 到达区公交站',
    origin: '虹桥机场1号航站楼',
    terminus: '上海火车站南广场',
    keyStops: '上海动物园 · 中山公园 · 长寿路',
    fare: '¥2',
    firstTrain: '05:30',
    lastTrain: '23:00',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#60A5FA',
  },
  {
    id: 't1-1207',
    routeNo: '1207路',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 到达区公交站',
    origin: '虹桥机场1号航站楼',
    terminus: '上海动物园地铁站',
    keyStops: '迎宾一路 · 空港一路 · 虹桥路',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '22:00',
    headwayMin: 18,
    isNight: false,
    isAirportExpress: false,
    color: '#60A5FA',
  },
];

const SHANGHAI_OFFSET_MS = 8 * 60 * 60_000;

function getShanghaiExactMinutes(date: Date): number {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  return (
    shifted.getUTCHours() * 60 +
    shifted.getUTCMinutes() +
    shifted.getUTCSeconds() / 60
  );
}

function parseHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function getBusBoardRows(nowDate: Date = new Date()): BusBoardRow[] {
  const nowExactMin = getShanghaiExactMinutes(nowDate);
  const nowMin = Math.floor(nowExactMin);
  const isOvernightWindow = nowMin >= 1380 || nowMin < 300; // 23:00 - 05:00

  const rows: Array<{ row: BusBoardRow; index: number }> = HONGQIAO_BUS_ROUTES.map(
    (route, index) => {
      const firstMin = parseHHMM(route.firstTrain);
      const lastMin = parseHHMM(route.lastTrain);
      const crossesMidnight = firstMin > lastMin;

      const operating = crossesMidnight
        ? nowExactMin >= firstMin || nowExactMin <= lastMin
        : nowExactMin >= firstMin && nowExactMin <= lastMin;

      if (!operating) {
        let statusZh: string;
        if (route.isNight) {
          statusZh = `夜宵线 (${route.firstTrain}开班)`;
        } else if (nowExactMin < firstMin) {
          statusZh = `未开班 (${route.firstTrain}首班)`;
        } else {
          statusZh = '今日已停运';
        }
        return {
          index,
          row: {
            ...route,
            operating: false,
            nextMin: null,
            statusZh,
            statusTone: 'slate',
          },
        };
      }

      const elapsed = crossesMidnight
        ? nowExactMin >= firstMin
          ? nowExactMin - firstMin
          : 1440 - firstMin + nowExactMin
        : nowExactMin - firstMin;
      const span = crossesMidnight
        ? 1440 - firstMin + lastMin
        : lastMin - firstMin;

      const phase = (index * 3) % route.headwayMin;
      const step = Math.max(0, Math.ceil((elapsed - phase) / route.headwayMin));
      const nextElapsed = Math.min(span, phase + step * route.headwayMin);
      const nextMin = Math.max(0, Math.floor(nextElapsed - elapsed));

      let statusZh: string;
      let statusTone: BusBoardRow['statusTone'];
      if (route.isNight) {
        statusTone = 'amber';
        statusZh =
          nextMin === 0 ? '夜宵即将发车' : `夜宵运营 · ${nextMin}分`;
      } else if (route.isAirportExpress) {
        statusTone = 'cyan';
        statusZh =
          nextMin === 0 ? '机场专线即将发车' : `专线运营 · ${nextMin}分`;
      } else {
        statusTone = 'green';
        statusZh = nextMin === 0 ? '即将发车' : `约 ${nextMin} 分发车`;
      }

      return {
        index,
        row: {
          ...route,
          operating: true,
          nextMin,
          statusZh,
          statusTone,
        },
      };
    },
  );

  rows.sort((a, b) => {
    if (a.row.operating !== b.row.operating) {
      return a.row.operating ? -1 : 1;
    }

    if (a.row.operating) {
      if (isOvernightWindow && a.row.isNight !== b.row.isNight) {
        return a.row.isNight ? -1 : 1;
      }
      if (a.row.isAirportExpress !== b.row.isAirportExpress) {
        return a.row.isAirportExpress ? -1 : 1;
      }
      const nextA = a.row.nextMin ?? Number.MAX_SAFE_INTEGER;
      const nextB = b.row.nextMin ?? Number.MAX_SAFE_INTEGER;
      if (nextA !== nextB) return nextA - nextB;
    }

    return a.index - b.index;
  });

  return rows.map((entry) => entry.row);
}
