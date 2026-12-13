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
  // EAST_HUB (虹桥东交通中心 / T2) — 10 routes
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
  {
    id: 'east-71-t2',
    routeNo: '71路T2线',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: 'T2到达广场外大巴通道',
    origin: '虹桥T2到达广场',
    terminus: '延安东路外滩',
    keyStops: '中运量公交 · 申昆路 · 延安西路 · 静安寺 · 人民广场',
    fare: '¥2',
    firstTrain: '05:00',
    lastTrain: '23:00',
    headwayMin: 6,
    isNight: false,
    isAirportExpress: false,
    color: '#0EA5E9',
  },
  {
    id: 'east-941',
    routeNo: '941路',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 7号站台',
    origin: '虹桥东交通中心',
    terminus: '上海火车站南广场',
    keyStops: '经停T1 · 虹桥路 · 上海动物园 · 中山公园',
    fare: '¥2',
    firstTrain: '05:30',
    lastTrain: '23:00',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#10B981',
  },
  {
    id: 'east-t1-t2-shuttle',
    routeNo: 'T1-T2免费摆渡车',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: 'T2到达层 1号门摆渡站',
    origin: '虹桥T2到达层',
    terminus: '虹桥T1航站楼',
    keyStops: '航站楼联络通道直达虹桥T1航站楼（免费接驳）',
    fare: '免费',
    firstTrain: '06:00',
    lastTrain: '22:30',
    headwayMin: 10,
    isNight: false,
    isAirportExpress: true,
    color: '#06B6D4',
  },
  {
    id: 'east-airport-loop-1',
    routeNo: '机场环一线',
    hubId: 'EAST_HUB',
    hubName: '虹桥东交通中心',
    bayLabel: '东中心 8号站台',
    origin: '虹桥东交通中心',
    terminus: '空港一路 / 七宝方向',
    keyStops: '空港一路 · 虹桥机场工作区 · 航华新村 · 七宝',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '21:00',
    headwayMin: 18,
    isNight: false,
    isAirportExpress: false,
    color: '#10B981',
  },

  // WEST_HUB (虹桥西交通中心 / 火车站 / 虹桥客运西站) — 20 routes
  {
    id: 'west-hub-1',
    routeNo: '虹桥枢纽1路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 A岛',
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
    bayLabel: '西中心 B岛',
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
    bayLabel: '西中心 C岛',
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
    bayLabel: '西中心 D岛',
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
    bayLabel: '西中心 E岛',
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
    bayLabel: '西中心 F岛',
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
    bayLabel: '西中心 G岛',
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
    bayLabel: '西中心 I岛',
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
    bayLabel: '西中心 J岛',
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
  {
    id: 'west-835',
    routeNo: '835路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 H岛',
    origin: '虹桥西交通中心',
    terminus: '申昆路枢纽站 / 天山路环线',
    keyStops: '申虹路 · 申昆路枢纽站 · 天山路 · 北新泾',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '22:00',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#34D399',
  },
  {
    id: 'west-minhang-23',
    routeNo: '闵行23路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 K岛',
    origin: '虹桥西交通中心',
    terminus: '宁虹路申滨路',
    keyStops: '申长路甬虹路 · 申滨路 · 虹桥商务区北片',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '21:30',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#34D399',
  },
  {
    id: 'west-320-night',
    routeNo: '320路(夜宵·西中心)',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 H岛',
    origin: '虹桥西交通中心',
    terminus: '延安东路外滩',
    keyStops: '延安西路 · 中山公园 · 静安寺 · 人民广场 · 外滩',
    fare: '¥2',
    firstTrain: '23:00',
    lastTrain: '05:00',
    headwayMin: 25,
    isNight: true,
    isAirportExpress: false,
    color: '#F59E0B',
  },
  {
    id: 'west-cbd-2',
    routeNo: '虹桥商务区2路',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 J岛',
    origin: '虹桥西交通中心',
    terminus: '商务区环线(南片)',
    keyStops: '虹桥天地 · 国家会展中心 · 绿谷 · 申长路',
    fare: '¥2',
    firstTrain: '06:30',
    lastTrain: '21:00',
    headwayMin: 15,
    isNight: false,
    isAirportExpress: false,
    color: '#38BDF8',
  },
  {
    id: 'west-honglian',
    routeNo: '虹练定班线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 L岛',
    origin: '虹桥西交通中心',
    terminus: '练塘汽车站',
    keyStops: '沪青平高速 · 青浦朱家角 · 朱枫公路 · 练塘',
    fare: '¥1-10',
    firstTrain: '06:30',
    lastTrain: '20:30',
    headwayMin: 30,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-hongnan',
    routeNo: '虹南快线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 A岛',
    origin: '虹桥西交通中心',
    terminus: '上海南站南广场',
    keyStops: '嘉闵高架 · 沪闵高架直达上海南站南广场',
    fare: '¥8',
    firstTrain: '06:30',
    lastTrain: '22:00',
    headwayMin: 20,
    isNight: false,
    isAirportExpress: false,
    color: '#10B981',
  },
  {
    id: 'west-jiahong',
    routeNo: '嘉虹线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 B岛',
    origin: '虹桥西交通中心',
    terminus: '嘉定客运中心 / 安亭',
    keyStops: '嘉闵高架 · 南翔 · 嘉定客运中心 · 安亭方向',
    fare: '¥6',
    firstTrain: '06:15',
    lastTrain: '21:30',
    headwayMin: 20,
    isNight: false,
    isAirportExpress: false,
    color: '#22C55E',
  },
  {
    id: 'west-shifanqu-1',
    routeNo: '示范区1路/毗邻快线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '西中心 L岛',
    origin: '虹桥西交通中心',
    terminus: '青浦淀山湖 · 吴江方向',
    keyStops: '长三角示范区 · 东方绿舟 · 淀山湖 · 吴江汾湖',
    fare: '¥5',
    firstTrain: '06:30',
    lastTrain: '20:30',
    headwayMin: 25,
    isNight: false,
    isAirportExpress: false,
    color: '#14B8A6',
  },
  {
    id: 'west-coach-suzhou',
    routeNo: '长途快巴 · 苏州线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '虹桥客运西站 1-3号检票口',
    origin: '虹桥客运西站',
    terminus: '苏州北广场 / 园区 / 吴江',
    keyStops: '京沪高速直达 · 苏州工业园区 · 苏州北广场 · 吴江（约90分钟）',
    fare: '¥50',
    firstTrain: '07:00',
    lastTrain: '21:00',
    headwayMin: 30,
    isNight: false,
    isAirportExpress: false,
    color: '#A855F7',
  },
  {
    id: 'west-coach-hangzhou',
    routeNo: '长途快巴 · 杭州线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '虹桥客运西站 4-6号检票口',
    origin: '虹桥客运西站',
    terminus: '杭州东站 / 客运中心',
    keyStops: '沪昆高速直达 · 杭州九堡客运中心 · 杭州东站（约120分钟）',
    fare: '¥85',
    firstTrain: '07:15',
    lastTrain: '20:30',
    headwayMin: 40,
    isNight: false,
    isAirportExpress: false,
    color: '#A855F7',
  },
  {
    id: 'west-coach-wuxi-nantong',
    routeNo: '长途快巴 · 无锡/南通线',
    hubId: 'WEST_HUB',
    hubName: '虹桥西交通中心',
    bayLabel: '虹桥客运西站 7-9号检票口',
    origin: '虹桥客运西站',
    terminus: '无锡汽车客运站 / 南通',
    keyStops: '沪宁/沈海高速 · 无锡汽车客运站 · 南通汽运东站（约110分钟）',
    fare: '¥65',
    firstTrain: '07:30',
    lastTrain: '20:00',
    headwayMin: 45,
    isNight: false,
    isAirportExpress: false,
    color: '#A855F7',
  },

  // T1_STOP (T1 航站楼公交站) — 6 routes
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
    routeNo: '941路(T1经停)',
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
  {
    id: 't1-806',
    routeNo: '806路',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 到达区公交站',
    origin: '虹桥机场1号航站楼',
    terminus: '卢浦大桥',
    keyStops: '虹桥路 · 徐家汇 · 肇嘉浜路 · 打浦桥',
    fare: '¥2',
    firstTrain: '06:00',
    lastTrain: '23:00',
    headwayMin: 12,
    isNight: false,
    isAirportExpress: false,
    color: '#60A5FA',
  },
  {
    id: 't1-t2-shuttle',
    routeNo: 'T1-T2免费摆渡车(T1始发)',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 到达层 6号门摆渡站',
    origin: '虹桥T1航站楼',
    terminus: '虹桥T2航站楼',
    keyStops: '航站楼联络通道直达虹桥T2航站楼（免费接驳）',
    fare: '免费',
    firstTrain: '06:00',
    lastTrain: '22:30',
    headwayMin: 10,
    isNight: false,
    isAirportExpress: true,
    color: '#06B6D4',
  },
  {
    id: 't1-91-196',
    routeNo: '91路 / 196路(空港一路接驳)',
    hubId: 'T1_STOP',
    hubName: 'T1 航站楼公交站',
    bayLabel: 'T1 外围空港一路站',
    origin: '空港一路迎宾三路',
    terminus: '北新泾 / 莘庄方向',
    keyStops: '空港一路 · 淞虹路 · 北新泾 · 七宝 · 莘庄',
    fare: '¥2',
    firstTrain: '05:30',
    lastTrain: '22:30',
    headwayMin: 14,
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

export interface ActiveBusTrip {
  tripKey: string;
  routeId: string;
  routeNo: string;
  hubId: BusHubId;
  hubName: string;
  bayLabel: string;
  terminus: string;
  fare: string;
  isNight: boolean;
  isAirportExpress: boolean;
  color: string;
  roadIdx: number;
  dir: 1 | -1;
  progress: number;
  nextMin: number | null;
  statusZh: string;
}

export type ScheduledBusTrip = ActiveBusTrip;

const MAX_ACTIVE_BUS_TRIPS = 16;
const BUS_HUB_ORDER: BusHubId[] = ['EAST_HUB', 'WEST_HUB', 'T1_STOP'];
const HUB_MIN_GUARANTEED_TRIPS: Record<BusHubId, number> = {
  EAST_HUB: 4,
  WEST_HUB: 7,
  T1_STOP: 3,
};

interface ActiveBusCandidate {
  trip: ActiveBusTrip;
  age: number;
  routeIndex: number;
}

function compareBusCandidates(a: ActiveBusCandidate, b: ActiveBusCandidate): number {
  if (a.age !== b.age) return a.age - b.age;
  if (a.trip.isAirportExpress !== b.trip.isAirportExpress) {
    return a.trip.isAirportExpress ? -1 : 1;
  }
  if (a.routeIndex !== b.routeIndex) return a.routeIndex - b.routeIndex;
  return b.trip.dir - a.trip.dir;
}

export function getActiveBusScheduledTrips(
  nowDate: Date,
  corridorLengthsM: number[],
  pickRoadIdx: (hubId: BusHubId, routeIdx: number) => number,
): ActiveBusTrip[] {
  const nowExactMin = getShanghaiExactMinutes(nowDate);
  const candidates: ActiveBusCandidate[] = [];

  HONGQIAO_BUS_ROUTES.forEach((route, index) => {
    const firstMin = parseHHMM(route.firstTrain);
    const lastMin = parseHHMM(route.lastTrain);
    const crossesMidnight = firstMin > lastMin;
    const operating = crossesMidnight
      ? nowExactMin >= firstMin || nowExactMin <= lastMin
      : nowExactMin >= firstMin && nowExactMin <= lastMin;
    if (!operating) return;

    const elapsed = crossesMidnight
      ? nowExactMin >= firstMin
        ? nowExactMin - firstMin
        : 1440 - firstMin + nowExactMin
      : nowExactMin - firstMin;
    const span = crossesMidnight ? 1440 - firstMin + lastMin : lastMin - firstMin;
    const phase = (index * 3) % route.headwayMin;

    const nextStep = Math.max(0, Math.ceil((elapsed - phase) / route.headwayMin));
    const nextElapsed = Math.min(span, phase + nextStep * route.headwayMin);
    const nextMin = Math.max(0, Math.floor(nextElapsed - elapsed));

    const roadIdx = pickRoadIdx(route.hubId, index);
    const corridorLenM = corridorLengthsM[roadIdx] ?? 2200;
    const speedMs = route.isAirportExpress ? 17.5 : 12.5;
    const runMin = corridorLenM / speedMs / 60;
    const dwellMin = 0.16;
    const totalWindowMin = dwellMin + runMin;

    // 1. Outbound departures (hub bay -> urban road exit boundary, then vanish)
    const minKOut = Math.max(0, Math.floor((elapsed - totalWindowMin - phase) / route.headwayMin));
    const maxKOut = Math.floor((Math.min(elapsed, span) - phase) / route.headwayMin);
    for (let k = minKOut; k <= maxKOut; k++) {
      const depOffset = phase + k * route.headwayMin;
      if (depOffset < 0 || depOffset > span) continue;
      const age = elapsed - depOffset;
      if (age < 0 || age > totalWindowMin) continue;
      const progress = age <= dwellMin ? 0 : Math.min(1, (age - dwellMin) / runMin);
      candidates.push({
        age,
        routeIndex: index,
        trip: {
          tripKey: `${route.id}-out-${Math.round(depOffset)}`,
          routeId: route.id,
          routeNo: route.routeNo,
          hubId: route.hubId,
          hubName: route.hubName,
          bayLabel: route.bayLabel,
          terminus: route.terminus,
          fare: route.fare,
          isNight: route.isNight,
          isAirportExpress: route.isAirportExpress,
          color: route.color,
          roadIdx,
          dir: 1,
          progress,
          nextMin,
          statusZh: age <= dwellMin ? '枢纽站台上下客' : `发往 ${route.terminus}`,
        },
      });
    }

    // 2. Inbound arrivals (urban boundary -> hub bay, then vanish cleanly into bay)
    const inPhase = (phase + route.headwayMin * 0.5) % route.headwayMin;
    const minKIn = Math.max(0, Math.floor((elapsed - totalWindowMin - inPhase) / route.headwayMin));
    const maxKIn = Math.floor((Math.min(elapsed, span) - inPhase) / route.headwayMin);
    for (let k = minKIn; k <= maxKIn; k++) {
      const enterOffset = inPhase + k * route.headwayMin;
      if (enterOffset < 0 || enterOffset > span) continue;
      const age = elapsed - enterOffset;
      if (age < 0 || age > totalWindowMin) continue;
      const progress = age < runMin ? Math.max(0, 1 - age / runMin) : 0;
      candidates.push({
        age,
        routeIndex: index,
        trip: {
          tripKey: `${route.id}-in-${Math.round(enterOffset)}`,
          routeId: route.id,
          routeNo: route.routeNo,
          hubId: route.hubId,
          hubName: route.hubName,
          bayLabel: route.bayLabel,
          terminus: route.hubName,
          fare: route.fare,
          isNight: route.isNight,
          isAirportExpress: route.isAirportExpress,
          color: route.color,
          roadIdx,
          dir: -1,
          progress,
          nextMin,
          statusZh: age >= runMin ? '进站终到清客' : `回程进站 · ${route.hubName}`,
        },
      });
    }
  });

  if (candidates.length <= MAX_ACTIVE_BUS_TRIPS) {
    return candidates.map((c) => c.trip);
  }

  // Cap on-road bus density to MAX_ACTIVE_BUS_TRIPS while ensuring all 3 hubs stay active
  // and prioritizing trips closest to current minute departure (smallest age).
  const byHub: Record<BusHubId, ActiveBusCandidate[]> = {
    EAST_HUB: [],
    WEST_HUB: [],
    T1_STOP: [],
  };
  for (const candidate of candidates) {
    byHub[candidate.trip.hubId].push(candidate);
  }

  const selected: ActiveBusCandidate[] = [];
  const overflow: ActiveBusCandidate[] = [];

  for (const hubId of BUS_HUB_ORDER) {
    const hubList = byHub[hubId];
    hubList.sort(compareBusCandidates);
    const quota = HUB_MIN_GUARANTEED_TRIPS[hubId];
    selected.push(...hubList.slice(0, quota));
    if (hubList.length > quota) {
      overflow.push(...hubList.slice(quota));
    }
  }

  if (selected.length < MAX_ACTIVE_BUS_TRIPS && overflow.length > 0) {
    overflow.sort(compareBusCandidates);
    selected.push(...overflow.slice(0, MAX_ACTIVE_BUS_TRIPS - selected.length));
  }

  selected.sort((a, b) => a.routeIndex - b.routeIndex || b.trip.dir - a.trip.dir);
  return selected.slice(0, MAX_ACTIVE_BUS_TRIPS).map((c) => c.trip);
}
