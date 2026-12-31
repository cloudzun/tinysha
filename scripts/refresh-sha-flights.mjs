#!/usr/bin/env node
/**
 * TinySHA — 上海虹桥（SHA/ZSSS）航班时刻聚合与机型/机龄离线补齐脚本
 *
 * 三段混合管线（零第三方 npm 依赖，纯 Node.js 18+/22 ESM）：
 *   1. AirLabs FIDS 班表拉取（可选，需配置 AIRLABS_API_KEY）：
 *      - 调用 https://airlabs.co/api/v9/schedules?dep_iata=SHA 与 arr_iata=SHA（每次仅 2 次请求）；
 *      - 自动过滤代码共享航班（cs_flight_iata / cs_airline_iata），避免同一架物理飞机重复入表；
 *      - 可选 --with-routes 叠加 /api/v9/routes 补齐季节班表与常见执飞机型（+2 次请求）。
 *      - 注：AirLabs Schedules 返回约 -2h ~ +10h 滚动窗口，配合每日 2 次定时合并即可覆盖完整 24h。
 *   2. 智能快照合并（保留高价值字段，不丢失历史与个人足迹）：
 *      - 按 `direction:FLIGHT_NUMBER` 与现有 `data/sample-sha-flights.json` 合并；
 *      - 用 AirLabs 新鲜数据更新计划/预计/实际时刻、航班状态、登机口与机型变化；
 *      - 完整保留现有快照的机尾号（registration）、机龄（aircraftAge）、停机位（standGate）、
 *        值机岛（checkinTable）、廊桥/远机位标记、准点率、中文航司/机场名及个人足迹
 *        （myFlownCount / myLastFlownDate）；
 *      - 窗口外的航班自动保留，防止 10 小时滚动窗口截断全天班表。
 *   3. 多源免费机型与机龄补齐（¥0 免付费 Key）：
 *      - Tier 1: 快照内同机号复用记忆（registration -> ftype / genericModel / aircraftAge）
 *      - Tier 2: OpenSky Aircraft Database CSV（支持 --opensky-csv=<path> 或 --fetch-opensky，
 *                可由 built / firstflightdate 精确推算 aircraftAge 机龄）
 *      - Tier 3: Mictronics / wiedehopf/tar1090-db 离线航空器库（ODC-By 1.0，gzip CSV，
 *                实测覆盖虹桥 91%+ 在飞注册号，自动缓存至 .cache/aircraft-db/）
 *      - Tier 4: ADSBDB 免费免 Key REST API（https://api.adsbdb.com/v0/aircraft/<reg>，
 *                仅对仍缺机型/型号的注册号按需低速查询）
 *      - Tier 5: 内置 ICAO Doc 8643 常见机型代码 -> 完整机型名兜底映射
 *
 * 署名与许可声明：
 *   - 离线航空器注册号与机型数据可衍生自 Mictronics Aircraft Database
 *     (https://www.mictronics.de/aircraft-database/, Open Data Commons Attribution License v1.0,
 *     via wiedehopf/tar1090-db) 与 OpenSky Network Aircraft Database (CC BY-SA)。
 *   - 生成的静态快照仅供教学、个人编程学习与非商业展示，禁止商业二次分发。
 *
 * 用法：
 *   node scripts/refresh-sha-flights.mjs                     # 若有 AIRLABS_API_KEY 则拉取合并 + 离线补齐；无 Key 自动仅做离线补齐
 *   node scripts/refresh-sha-flights.mjs --skip-airlabs      # 仅执行离线机型/机龄补齐（¥0）
 *   node scripts/refresh-sha-flights.mjs --with-routes       # AirLabs Schedules + Routes 联合拉取（4 次请求）
 *   node scripts/refresh-sha-flights.mjs --opensky-csv=path  # 使用本地 OpenSky CSV 补齐机龄与机型
 *   node scripts/refresh-sha-flights.mjs --fetch-opensky     # 尝试从 OpenSky S3 拉取最新月度 CSV 缓存
 *   node scripts/refresh-sha-flights.mjs --dry-run           # 演练模式，打印统计不落盘
 *   node scripts/refresh-sha-flights.mjs --strict            # 熔断或 AirLabs 请求失败时返回非 0 退出码
 */

import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_SNAPSHOT_PATH = path.join(ROOT_DIR, 'data', 'sample-sha-flights.json');
const CACHE_DIR = path.join(ROOT_DIR, '.cache', 'aircraft-db');
const TAR1090_CACHE_PATH = path.join(CACHE_DIR, 'tar1090-aircraft.csv.gz');
const OPENSKY_CACHE_PATH = path.join(CACHE_DIR, 'opensky-aircraft.csv');

const AIRLABS_API_BASE = 'https://airlabs.co/api/v9';
const TAR1090_DB_URL = 'https://github.com/wiedehopf/tar1090-db/raw/csv/aircraft.csv.gz';
const ADSBDB_AIRCRAFT_BASE = 'https://api.adsbdb.com/v0/aircraft';
const OPENSKY_S3_BASE = 'https://s3.opensky-network.org/data-samples/metadata';

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MIN_VALID_FLIGHTS = 400;
const ADSBDB_MAX_LOOKUPS = 60;
const ADSBDB_DELAY_MS = 150;
const USER_AGENT = 'TinySHA-FlightRefresh/1.0 (+https://github.com/cloudzun/tinysha)';

/** T1 国际/港澳台通航点（上海虹桥 T1 专属，与春秋 9C 共同使用 T1） */
const SHA_T1_INTL_AIRPORTS = new Set(['HND', 'GMP', 'TSA', 'HKG', 'MFM']);

/** 常见通航机场中文名映射（含虹桥全部 42 个常见航点 + 国内/东亚热点扩展） */
export const AIRPORT_ZH_MAP = {
  SHA: { city: '上海', airport: '上海虹桥' },
  PVG: { city: '上海', airport: '上海浦东' },
  PEK: { city: '北京', airport: '北京首都' },
  PKX: { city: '北京', airport: '北京大兴' },
  CAN: { city: '广州', airport: '广州白云' },
  SZX: { city: '深圳', airport: '深圳宝安' },
  TFU: { city: '成都', airport: '成都天府' },
  CTU: { city: '成都', airport: '成都双流' },
  CKG: { city: '重庆', airport: '重庆江北' },
  XIY: { city: '西安', airport: '西安咸阳' },
  XMN: { city: '厦门', airport: '厦门高崎' },
  KMG: { city: '昆明', airport: '昆明长水' },
  WUH: { city: '武汉', airport: '武汉天河' },
  CSX: { city: '长沙', airport: '长沙黄花' },
  SYX: { city: '三亚', airport: '三亚凤凰' },
  HAK: { city: '海口', airport: '海口美兰' },
  TAO: { city: '青岛', airport: '青岛胶东' },
  FOC: { city: '福州', airport: '福州长乐' },
  CGO: { city: '郑州', airport: '郑州新郑' },
  TSN: { city: '天津', airport: '天津滨海' },
  URC: { city: '乌鲁木齐', airport: '乌鲁木齐天山' },
  DLC: { city: '大连', airport: '大连周水子' },
  SHE: { city: '沈阳', airport: '沈阳桃仙' },
  HRB: { city: '哈尔滨', airport: '哈尔滨太平' },
  CGQ: { city: '长春', airport: '长春龙嘉' },
  KWE: { city: '贵阳', airport: '贵阳龙洞堡' },
  NNG: { city: '南宁', airport: '南宁吴圩' },
  TNA: { city: '济南', airport: '济南遥墙' },
  SJW: { city: '石家庄', airport: '石家庄正定' },
  TYN: { city: '太原', airport: '太原武宿' },
  LHW: { city: '兰州', airport: '兰州中川' },
  KHN: { city: '南昌', airport: '南昌昌北' },
  ZUH: { city: '珠海', airport: '珠海金湾' },
  SWA: { city: '揭阳', airport: '揭阳潮汕' },
  JJN: { city: '泉州', airport: '泉州晋江' },
  YNT: { city: '烟台', airport: '烟台蓬莱' },
  HET: { city: '呼和浩特', airport: '呼和浩特盛乐' },
  WNZ: { city: '温州', airport: '温州龙湾' },
  NGB: { city: '宁波', airport: '宁波栎社' },
  DLU: { city: '大理', airport: '大理凤仪' },
  LZH: { city: '柳州', airport: '柳州白莲' },
  KWL: { city: '桂林', airport: '桂林两江' },
  LJG: { city: '丽江', airport: '丽江三义' },
  INC: { city: '银川', airport: '银川河东' },
  XNN: { city: '西宁', airport: '西宁曹家堡' },
  LXA: { city: '拉萨', airport: '拉萨贡嘎' },
  BHY: { city: '北海', airport: '北海福成' },
  ZHA: { city: '湛江', airport: '湛江吴川' },
  DYG: { city: '张家界', airport: '张家界荷花' },
  HLD: { city: '海拉尔', airport: '呼伦贝尔海拉尔' },
  HND: { city: '东京', airport: '羽田' },
  GMP: { city: '首尔', airport: '金浦' },
  TSA: { city: '台北', airport: '松山' },
  HKG: { city: '香港', airport: '香港' },
  MFM: { city: '澳门', airport: '澳门' },
};

/** 常见虹桥执飞航司中文全称 */
export const AIRLINE_ZH_MAP = {
  MU: '中国东方航空股份有限公司',
  FM: '上海航空有限公司',
  CA: '中国国际航空股份有限公司',
  CZ: '中国南方航空股份有限公司',
  HO: '上海吉祥航空股份有限公司',
  '9C': '春秋航空有限公司',
  HU: '海南航空股份有限公司',
  MF: '厦门航空有限公司',
  ZH: '深圳航空有限责任公司',
  SC: '山东航空股份有限公司',
  KN: '中国联合航空有限公司',
  NS: '河北航空有限公司',
  '8L': '云南祥鹏航空有限责任公司',
  TV: '西藏航空',
  Y8: '金鹏航空股份有限公司',
  '3U': '四川航空股份有限公司',
  GS: '天津航空有限责任公司',
  PN: '西部航空有限责任公司',
  JD: '北京首都航空有限公司',
  EU: '成都航空有限公司',
  G5: '华夏航空股份有限公司',
  GJ: '浙江长龙航空有限公司',
  QW: '青岛航空股份有限公司',
  KY: '昆明航空有限公司',
  UQ: '乌鲁木齐航空有限责任公司',
  DR: '瑞丽航空有限公司',
  FU: '福州航空有限责任公司',
  GX: '北部湾航空有限责任公司',
  CX: '香港国泰航空有限公司',
  HX: '香港航空有限公司',
  UO: '香港快运航空',
  NX: '澳门航空股份有限公司',
  CI: '中华航空公司',
  BR: '长荣航空股份有限公司',
  JL: '日本航空有限公司',
  NH: '全日空航空公司',
  KE: '大韩航空公司',
  OZ: '韩亚航空公司',
};

/** ICAO Doc 8643 常见民航机型代码 -> 标准机型全称 */
export const ICAO_TYPE_MODEL_MAP = {
  C919: 'COMAC C919',
  AJ27: 'COMAC C909 (ARJ21-700)',
  C909: 'COMAC C909 (ARJ21-700)',
  A319: 'Airbus A319',
  A19N: 'Airbus A319neo',
  A320: 'Airbus A320',
  A20N: 'Airbus A320neo',
  A321: 'Airbus A321',
  A21N: 'Airbus A321neo',
  A332: 'Airbus A330-200',
  A333: 'Airbus A330-300',
  A339: 'Airbus A330-900neo',
  A359: 'Airbus A350-900',
  A35K: 'Airbus A350-1000',
  B737: 'Boeing 737-700',
  B738: 'Boeing 737-800',
  B739: 'Boeing 737-900',
  B37M: 'Boeing 737 MAX 7',
  B38M: 'Boeing 737 MAX 8',
  B39M: 'Boeing 737 MAX 9',
  B744: 'Boeing 747-400',
  B748: 'Boeing 747-8I',
  B763: 'Boeing 767-300ER',
  B772: 'Boeing 777-200ER',
  B773: 'Boeing 777-300',
  B77W: 'Boeing 777-300ER',
  B788: 'Boeing 787-8',
  B789: 'Boeing 787-9',
  B78X: 'Boeing 787-10',
  E190: 'Embraer E190',
  E195: 'Embraer E195',
  CRJ9: 'Bombardier CRJ-900',
  GLF5: 'Gulfstream G550',
  GLF6: 'Gulfstream G650ER',
};

/**
 * 获取当前上海日期 YYYY-MM-DD（UTC+8）
 */
export function getShanghaiDateStr(now = new Date()) {
  const cst = new Date(now.getTime() + 8 * 3600 * 1000);
  return cst.toISOString().slice(0, 10);
}

/**
 * 读取指定环境变量（优先 process.env，其次 .env.local）
 */
export function readEnvKey(keyName, rootDir = ROOT_DIR) {
  if (process.env[keyName]?.trim()) {
    return process.env[keyName].trim();
  }
  const envPath = path.join(rootDir, '.env.local');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf-8');
    const re = new RegExp(`^\\s*${keyName}\\s*=\\s*(.+?)\\s*$`);
    for (const line of content.split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue;
      const m = re.exec(line);
      if (m && m[1]) return m[1].replace(/^['"]|['"]$/g, '').trim();
    }
  }
  return '';
}

/**
 * 规范化机尾号：
 * - 中国大陆 Bxxxx 自动补连字符为 B-XXXX
 * - 空值/占位返回 '--'
 */
export function normalizeRegistration(raw) {
  const clean = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean || clean === '--' || clean === 'N/A' || clean === 'UNKNOWN') return '--';
  if (/^B[0-9A-Z]{4}$/.test(clean)) return `B-${clean.slice(1)}`;
  return clean;
}

/**
 * 还原无连字符原始机号 rawAnum（如 B-919A -> B919A）
 */
export function toRawAnum(reg) {
  if (!reg || reg === '--') return '';
  return reg.replace(/-/g, '').toUpperCase();
}

/**
 * 判断机型字符串是否为有效具体机型（非空、非 JET 等泛称）
 */
export function isSpecificAircraftType(ftype) {
  const f = String(ftype ?? '').trim().toUpperCase();
  return Boolean(f && f !== 'JET' && f !== 'UNKNOWN' && f !== '--' && f !== 'N/A');
}

/**
 * 提取机型所属大类（避免 AirLabs 返回泛化的 A320 时覆盖快照中更细分的 A20N）
 */
export function getAircraftFamily(ftype) {
  const f = String(ftype ?? '').trim().toUpperCase();
  if (!f) return '';
  if (f.includes('919')) return 'C919';
  if (f.includes('ARJ') || f.includes('909') || f === 'AJ27') return 'C909';
  if (['A319', 'A19N', 'A320', 'A20N', 'A321', 'A21N', '319', '320', '321'].includes(f)) return 'A320';
  if (['B737', 'B738', 'B739', 'B37M', 'B38M', 'B39M', '737', '738', '739'].includes(f)) return 'B737';
  if (['A332', 'A333', 'A338', 'A339', '332', '333', '330'].includes(f)) return 'A330';
  if (['A359', 'A35K', '359', '350'].includes(f)) return 'A350';
  if (['B788', 'B789', 'B78X', '788', '789', '787'].includes(f)) return 'B787';
  if (['B772', 'B773', 'B77W', '772', '773', '77W', '777'].includes(f)) return 'B777';
  return f;
}

/**
 * 规范化机型全称（去除重复厂商名、统一大小写风格）
 */
export function formatAircraftModelName(manufacturer, model, ftype = '') {
  const mfr = String(manufacturer ?? '').trim();
  const mdl = String(model ?? '').trim();

  if (mfr && mdl) {
    const mfrLower = mfr.toLowerCase();
    const mdlLower = mdl.toLowerCase();
    if (mdlLower.startsWith(mfrLower)) return normalizeModelCasing(mdl);
    return normalizeModelCasing(`${mfr} ${mdl}`);
  }
  if (mdl) return normalizeModelCasing(mdl);
  const code = String(ftype ?? '').trim().toUpperCase();
  if (code && ICAO_TYPE_MODEL_MAP[code]) return ICAO_TYPE_MODEL_MAP[code];
  return code || '';
}

function normalizeModelCasing(raw) {
  let s = raw.trim().replace(/\s+/g, ' ');
  s = s.replace(/^AIRBUS\b/i, 'Airbus');
  s = s.replace(/^BOEING\b/i, 'Boeing');
  s = s.replace(/^COMAC\b/i, 'COMAC');
  s = s.replace(/^EMBRAER\b/i, 'Embraer');
  s = s.replace(/^BOMBARDIER\b/i, 'Bombardier');
  s = s.replace(/^GULFSTREAM\b/i, 'Gulfstream');
  s = s.replace(/\bA-(\d{3})/g, 'A$1');
  s = s.replace(/\bC-919\b/g, 'C919');
  return s;
}

/**
 * 根据出厂/首飞日期（YYYY、YYYY-MM 或 YYYY-MM-DD）与目标日期计算精确机龄（保留 1 位小数）
 */
export function calcAircraftAge(builtStr, targetDateStr) {
  const raw = String(builtStr ?? '').trim();
  if (!raw) return undefined;

  let builtMs = NaN;
  const fullMatch = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(raw);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Math.min(12, Math.max(1, Number(fullMatch[2])));
    const day = fullMatch[3] ? Math.min(28, Math.max(1, Number(fullMatch[3]))) : 15;
    if (year >= 1970 && year <= 2035) {
      builtMs = Date.UTC(year, month - 1, day);
    }
  } else {
    const yearMatch = /^(\d{4})$/.exec(raw);
    if (yearMatch) {
      const year = Number(yearMatch[1]);
      if (year >= 1970 && year <= 2035) {
        builtMs = Date.UTC(year, 6, 1); // mid-year estimate when only year is known
      }
    }
  }

  if (!Number.isFinite(builtMs)) return undefined;

  const targetMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(targetDateStr ?? ''));
  const refMs = targetMatch
    ? Date.UTC(Number(targetMatch[1]), Number(targetMatch[2]) - 1, Number(targetMatch[3]))
    : Date.now();

  const years = (refMs - builtMs) / (365.2425 * 24 * 3600 * 1000);
  if (years < -0.2 || years > 45) return undefined;
  return Math.max(0, Math.round(years * 10) / 10);
}

/**
 * 规范化 AirLabs 本地时间（"YYYY-MM-DD HH:MM" -> "YYYY-MM-DD HH:MM:00"）
 */
export function normalizeAirLabsDateTime(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(s)) {
    const clean = s.replace('T', ' ').slice(0, 19);
    return clean.length === 16 ? `${clean}:00` : clean;
  }
  return s;
}

/**
 * 提取时间串中的 HH:MM:SS（用于全天排序和跨日日期对齐）
 */
export function extractTimeOfDay(dateTimeStr) {
  const m = /(\d{2}:\d{2}(?::\d{2})?)/.exec(String(dateTimeStr ?? ''));
  if (!m) return '99:99:99';
  return m[1].length === 5 ? `${m[1]}:00` : m[1];
}

/**
 * 将历史记录中的 YYYY-MM-DD 前缀替换为目标日期（保留 HH:MM:SS）
 */
export function rebaseDateTimePrefix(dateTimeStr, targetDate) {
  const s = String(dateTimeStr ?? '').trim();
  if (!s || !targetDate) return s;
  if (/^\d{4}-\d{2}-\d{2} /.test(s)) {
    return `${targetDate}${s.slice(10)}`;
  }
  return s;
}

/**
 * 推断上海虹桥航站楼（T1 / T2）
 */
export function inferShaTerminal(rawTerminal, airlineIata, depCode, arrCode) {
  const t = String(rawTerminal ?? '').trim().toUpperCase();
  if (t === '1' || t === 'T1' || t.includes('T1')) return 'T1';
  if (t === '2' || t === 'T2' || t.includes('T2')) return 'T2';
  const iata = String(airlineIata ?? '').trim().toUpperCase();
  if (iata === '9C') return 'T1';
  const otherAirport = depCode === 'SHA' ? arrCode : depCode;
  if (SHA_T1_INTL_AIRPORTS.has(String(otherAirport ?? '').toUpperCase())) return 'T1';
  return 'T2';
}

/**
 * AirLabs 状态映射为 TinySHA 中文航班状态
 */
export function mapAirLabsStatus(status, delayedMin = 0) {
  const st = String(status ?? '').trim().toLowerCase();
  if (st === 'landed') return '到达';
  if (st === 'active' || st === 'en-route') return '起飞';
  if (st === 'cancelled') return '取消';
  if (typeof delayedMin === 'number' && delayedMin >= 20) return '延误';
  return '计划';
}

/**
 * 将单条 AirLabs `/schedules` 返回记录规范化为 `VariFlightRecord`
 * 自动过滤代码共享（cs_flight_iata / cs_airline_iata）
 */
export function normalizeAirLabsFlight(raw, direction, routeHints = new Map()) {
  if (!raw || typeof raw !== 'object') return null;

  // 过滤代码共享航班，仅保留实际承运航班
  if (raw.cs_flight_iata || raw.cs_airline_iata) return null;

  const flightNumber = String(raw.flight_iata ?? '').trim().toUpperCase();
  if (!flightNumber || flightNumber.length < 3) return null;

  const airlineIata = String(raw.airline_iata ?? flightNumber.slice(0, 2)).trim().toUpperCase();
  const depCode = String(raw.dep_iata ?? (direction === 'DEP' ? 'SHA' : '')).trim().toUpperCase();
  const arrCode = String(raw.arr_iata ?? (direction === 'ARR' ? 'SHA' : '')).trim().toUpperCase();
  if (!depCode || !arrCode) return null;
  if (direction === 'DEP' && depCode !== 'SHA') return null;
  if (direction === 'ARR' && arrCode !== 'SHA') return null;

  const routeHint = routeHints.get(`${direction}:${flightNumber}`) || routeHints.get(flightNumber);
  const rawFtype = String(raw.aircraft_icao ?? routeHint?.aircraft_icao ?? '').trim().toUpperCase();
  const ftype = isSpecificAircraftType(rawFtype) ? rawFtype : '';
  const genericModel = ftype ? ICAO_TYPE_MODEL_MAP[ftype] || ftype : '';

  const registration = normalizeRegistration(raw.reg_number ?? raw.reg ?? '');
  const rawAnum = toRawAnum(registration);

  const rawTerm = direction === 'DEP' ? raw.dep_terminal : raw.arr_terminal;
  const terminal = inferShaTerminal(rawTerm, airlineIata, depCode, arrCode);

  let boardGate = String(direction === 'DEP' ? (raw.dep_gate ?? '') : (raw.arr_gate ?? '')).trim().toUpperCase();
  if (boardGate && terminal === 'T1' && /^\d{1,2}$/.test(boardGate)) {
    boardGate = `T${boardGate}`;
  }

  const planTime = normalizeAirLabsDateTime(direction === 'DEP' ? raw.dep_time : raw.arr_time);
  const estTime =
    normalizeAirLabsDateTime(direction === 'DEP' ? raw.dep_estimated : raw.arr_estimated) || planTime;
  const actualTime = normalizeAirLabsDateTime(direction === 'DEP' ? raw.dep_actual : raw.arr_actual);
  if (!planTime && !estTime) return null;

  const delayedMin = Number(
    direction === 'DEP' ? (raw.dep_delayed ?? raw.delayed ?? 0) : (raw.arr_delayed ?? raw.delayed ?? 0),
  );

  const depInfo = AIRPORT_ZH_MAP[depCode];
  const arrInfo = AIRPORT_ZH_MAP[arrCode];

  return {
    flightNumber,
    airlineName: AIRLINE_ZH_MAP[airlineIata] || airlineIata,
    airlineIata,
    ftype,
    genericModel,
    registration,
    rawAnum,
    direction,
    depCode,
    arrCode,
    depCity: depInfo?.city || depCode,
    arrCity: arrInfo?.city || arrCode,
    depAirport: depInfo?.airport || depCode,
    arrAirport: arrInfo?.airport || arrCode,
    terminal,
    boardGate,
    standGate: '',
    checkinTable: '',
    isRemoteBridge: false,
    planTime: planTime || estTime,
    estTime: estTime || planTime,
    actualTime,
    outgateTime: '',
    ingateTime: '',
    flightState: mapAirLabsStatus(raw.status, Number.isFinite(delayedMin) ? delayedMin : 0),
    boardState: '',
    delayReason: Number.isFinite(delayedMin) && delayedMin >= 20 ? `延误约 ${delayedMin} 分钟` : '',
    ontimeRate: '',
  };
}

/**
 * 将 AirLabs 新拉取班表与现有快照智能合并：
 * - 同航班：刷新时刻/状态/登机口/机型，保留尾号、机龄、停机位、值机岛、个人足迹与中文名称；
 * - 窗口外旧航班：完整保留（不因 10 小时窗口截断）；
 * - 新发现航班：补全入表。
 */
export function mergeFlightsWithSnapshot(existingFlights, airlabsFlights, targetDate, options = {}) {
  const { rebasePreservedDates = airlabsFlights.length > 0 } = options;

  const mergedMap = new Map();
  for (const rec of existingFlights) {
    const key = `${rec.direction}:${String(rec.flightNumber).toUpperCase()}`;
    mergedMap.set(key, { ...rec });
  }

  let matchedCount = 0;
  let addedCount = 0;
  let typeUpgradedCount = 0;
  const touchedKeys = new Set();

  for (const fresh of airlabsFlights) {
    const key = `${fresh.direction}:${String(fresh.flightNumber).toUpperCase()}`;
    const prev = mergedMap.get(key);
    touchedKeys.add(key);

    if (prev) {
      matchedCount++;
      const merged = { ...prev };

      // 1. 时刻与实况状态刷新
      if (fresh.planTime) merged.planTime = fresh.planTime;
      if (fresh.estTime) merged.estTime = fresh.estTime;
      if (fresh.actualTime) {
        merged.actualTime = fresh.actualTime;
      } else if (rebasePreservedDates && prev.planTime?.slice(0, 10) !== targetDate) {
        // 跨日后清理前一日的旧实际起降/离港时间，避免新日期仍显示昨日实飞时刻
        merged.actualTime = '';
        merged.outgateTime = '';
        merged.ingateTime = '';
      }
      if (fresh.flightState) merged.flightState = fresh.flightState;
      if (fresh.delayReason) merged.delayReason = fresh.delayReason;

      // 2. 航站楼与登机口（仅用非空值更新）
      if (fresh.terminal) merged.terminal = fresh.terminal;
      if (fresh.boardGate) merged.boardGate = fresh.boardGate;

      // 3. 航点同步（若航班改换航点）
      if (fresh.depCode && fresh.depCode !== prev.depCode) {
        merged.depCode = fresh.depCode;
        merged.depCity = fresh.depCity;
        merged.depAirport = fresh.depAirport;
      }
      if (fresh.arrCode && fresh.arrCode !== prev.arrCode) {
        merged.arrCode = fresh.arrCode;
        merged.arrCity = fresh.arrCity;
        merged.arrAirport = fresh.arrAirport;
      }

      // 4. 机型升级策略：
      //    - 若旧快照是泛称 JET 或为空，立即采用 AirLabs 机型；
      //    - 若 AirLabs 提供了不同大类机型（如 A320 -> C919 / A333），采用新机型；
      //    - 若同属一大类且旧快照更细分（如旧 A20N vs 新 A320）且 AirLabs 未给新注册号，保留旧细分机型。
      if (isSpecificAircraftType(fresh.ftype)) {
        const prevSpecific = isSpecificAircraftType(prev.ftype);
        const sameFamily = getAircraftFamily(prev.ftype) === getAircraftFamily(fresh.ftype);
        const hasNewReg = fresh.registration && fresh.registration !== '--' && fresh.registration !== prev.registration;
        if (!prevSpecific || !sameFamily || hasNewReg) {
          merged.ftype = fresh.ftype;
          merged.genericModel = fresh.genericModel || ICAO_TYPE_MODEL_MAP[fresh.ftype] || fresh.ftype;
          typeUpgradedCount++;
        }
      }

      // 5. 注册号：AirLabs 若提供了真实尾号则更新，否则保留原有尾号与机龄
      if (fresh.registration && fresh.registration !== '--') {
        if (fresh.registration !== prev.registration) {
          merged.registration = fresh.registration;
          merged.rawAnum = fresh.rawAnum || toRawAnum(fresh.registration);
          // 换了新尾号时清除旧尾号的机龄，交由后续离线库按新尾号重算
          delete merged.aircraftAge;
        }
      }

      mergedMap.set(key, merged);
    } else {
      addedCount++;
      const inserted = {
        ...fresh,
        ftype: isSpecificAircraftType(fresh.ftype) ? fresh.ftype : 'A320',
        genericModel:
          fresh.genericModel ||
          (isSpecificAircraftType(fresh.ftype) ? ICAO_TYPE_MODEL_MAP[fresh.ftype] || fresh.ftype : 'Airbus A320'),
      };
      mergedMap.set(key, inserted);
    }
  }

  // 对窗口外保留的历史航班，在跨日同步时对齐 planTime / estTime 日期前缀
  let preservedCount = 0;
  for (const [key, rec] of mergedMap.entries()) {
    if (!touchedKeys.has(key)) {
      preservedCount++;
      if (rebasePreservedDates && targetDate) {
        rec.planTime = rebaseDateTimePrefix(rec.planTime, targetDate);
        rec.estTime = rebaseDateTimePrefix(rec.estTime, targetDate);
        if (rec.actualTime) rec.actualTime = rebaseDateTimePrefix(rec.actualTime, targetDate);
        if (rec.outgateTime) rec.outgateTime = rebaseDateTimePrefix(rec.outgateTime, targetDate);
        if (rec.ingateTime) rec.ingateTime = rebaseDateTimePrefix(rec.ingateTime, targetDate);
      }
    }
  }

  const values = [...mergedMap.values()];
  const flights =
    airlabsFlights.length > 0
      ? values.sort((a, b) => {
          const ta = extractTimeOfDay(a.planTime || a.estTime);
          const tb = extractTimeOfDay(b.planTime || b.estTime);
          if (ta !== tb) return ta.localeCompare(tb);
          return a.flightNumber.localeCompare(b.flightNumber);
        })
      : values;

  return {
    flights,
    stats: {
      matchedCount,
      addedCount,
      preservedCount,
      typeUpgradedCount,
    },
  };
}

/**
 * 解析单行 RFC-4180 / OpenSky 风格 CSV（兼容双引号与单引号包裹）
 */
export function parseCsvLine(line, delimiter = ',') {
  const fields = [];
  let cur = '';
  let quote = '';

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) {
        if (line[i + 1] === quote) {
          cur += quote;
          i++;
        } else {
          quote = '';
        }
      } else {
        cur += ch;
      }
    } else if ((ch === '"' || ch === "'") && cur === '') {
      quote = ch;
    } else if (ch === delimiter) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

/**
 * 解析 OpenSky Aircraft Database CSV（仅索引目标注册号集合，内存开销极低）
 * 兼容 `aircraft-database-complete-YYYY-MM.csv`（单引号包裹）与 `aircraftDatabase.csv`（双引号包裹）
 */
export function indexOpenSkyCsv(csvText, targetRegs) {
  const index = new Map();
  if (!csvText || targetRegs.size === 0) return index;

  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) return index;

  const header = parseCsvLine(lines[0], ',').map((h) => h.toLowerCase().replace(/^['"]|['"]$/g, ''));
  const colIdx = {
    icao24: header.indexOf('icao24'),
    registration: header.indexOf('registration'),
    manufacturername: header.indexOf('manufacturername'),
    model: header.indexOf('model'),
    typecode: header.indexOf('typecode'),
    built: header.indexOf('built'),
    firstflightdate: header.indexOf('firstflightdate'),
    owner: header.indexOf('owner'),
    operator: header.indexOf('operator'),
  };

  if (colIdx.registration < 0) return index;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line, ',');
    const reg = normalizeRegistration(cols[colIdx.registration]);
    if (reg === '--' || !targetRegs.has(reg)) continue;

    const typecode = colIdx.typecode >= 0 ? String(cols[colIdx.typecode] ?? '').trim().toUpperCase() : '';
    const manufacturer = colIdx.manufacturername >= 0 ? String(cols[colIdx.manufacturername] ?? '').trim() : '';
    const model = colIdx.model >= 0 ? String(cols[colIdx.model] ?? '').trim() : '';
    const built = colIdx.built >= 0 ? String(cols[colIdx.built] ?? '').trim() : '';
    const firstFlight = colIdx.firstflightdate >= 0 ? String(cols[colIdx.firstflightdate] ?? '').trim() : '';
    const icao24 = colIdx.icao24 >= 0 ? String(cols[colIdx.icao24] ?? '').trim().toUpperCase() : '';

    index.set(reg, {
      source: 'opensky',
      icao24,
      registration: reg,
      ftype: isSpecificAircraftType(typecode) ? typecode : '',
      genericModel: formatAircraftModelName(manufacturer, model, typecode),
      built: built || firstFlight,
    });
  }

  return index;
}

/**
 * 解析 Mictronics / wiedehopf/tar1090-db 离线分号分隔 CSV（`icao24;reg;typecode;flags;desc;year;...`）
 * 仅索引目标注册号集合，扫描 65 万行仅需约 150ms
 */
export function indexTar1090Csv(csvText, targetRegs) {
  const index = new Map();
  if (!csvText || targetRegs.size === 0) return index;

  const lines = csvText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split(';');
    if (cols.length < 5) continue;

    const reg = normalizeRegistration(cols[1]);
    if (reg === '--' || !targetRegs.has(reg)) continue;

    const icao24 = String(cols[0] ?? '').trim().toUpperCase();
    const typecode = String(cols[2] ?? '').trim().toUpperCase();
    const desc = String(cols[4] ?? '').trim();
    const yearRaw = String(cols[5] ?? '').trim();

    index.set(reg, {
      source: 'tar1090-db',
      icao24,
      registration: reg,
      ftype: isSpecificAircraftType(typecode) ? typecode : '',
      genericModel: formatAircraftModelName('', desc, typecode),
      built: /^\d{4}/.test(yearRaw) ? yearRaw : '',
    });
  }

  return index;
}

/**
 * 解析 ADSBDB `/v0/aircraft/<reg>` 响应
 */
export function parseAdsbdbAircraftResponse(payload) {
  const ac = payload?.response?.aircraft;
  if (!ac || typeof ac !== 'object') return null;

  const typecode = String(ac.icao_type ?? '').trim().toUpperCase();
  const model = String(ac.type ?? '').trim();
  const manufacturer = String(ac.manufacturer ?? '').trim();
  const reg = normalizeRegistration(ac.registration ?? '');

  if (!isSpecificAircraftType(typecode) && !model) return null;

  return {
    source: 'adsbdb',
    icao24: String(ac.mode_s ?? '').trim().toUpperCase(),
    registration: reg,
    ftype: isSpecificAircraftType(typecode) ? typecode : '',
    genericModel: formatAircraftModelName(manufacturer, model, typecode),
    built: '',
  };
}

/**
 * 对航班列表执行五级免费机型/机龄富化（幂等，不覆盖已有高质量字段）
 */
export function enrichFlightsWithAircraftIndexes(flights, targetDate, indexes = {}) {
  const { openSkyIndex = new Map(), tar1090Index = new Map(), adsbdbIndex = new Map() } = indexes;

  // Tier 1: 快照内同机号记忆（如果同一架飞机在快照中有多班，复用其已验证机型与机龄）
  const fleetMemory = new Map();
  for (const f of flights) {
    const reg = normalizeRegistration(f.registration);
    if (reg === '--') continue;
    const cur = fleetMemory.get(reg) || {};
    if (isSpecificAircraftType(f.ftype) && !cur.ftype) cur.ftype = f.ftype;
    if (f.genericModel && f.genericModel !== f.ftype && f.genericModel !== 'JET' && !cur.genericModel) {
      cur.genericModel = f.genericModel;
    }
    if (typeof f.aircraftAge === 'number' && Number.isFinite(f.aircraftAge) && cur.aircraftAge === undefined) {
      cur.aircraftAge = f.aircraftAge;
    }
    fleetMemory.set(reg, cur);
  }

  const stats = {
    fleetMemoryHits: 0,
    openSkyTypeHits: 0,
    openSkyAgeHits: 0,
    tar1090TypeHits: 0,
    tar1090AgeHits: 0,
    adsbdbTypeHits: 0,
    icaoMapModelHits: 0,
    tar1090MatchedRegs: 0,
    openSkyMatchedRegs: 0,
  };

  const seenTarRegs = new Set();
  const seenOpenSkyRegs = new Set();

  for (const f of flights) {
    const reg = normalizeRegistration(f.registration);
    f.registration = reg;
    if (reg !== '--' && !f.rawAnum) {
      f.rawAnum = toRawAnum(reg);
    }

    const needsType = () => !isSpecificAircraftType(f.ftype);
    const needsGeneric = () =>
      !f.genericModel || f.genericModel === 'JET' || f.genericModel.toUpperCase() === String(f.ftype ?? '').toUpperCase();
    const needsAge = () => typeof f.aircraftAge !== 'number' || !Number.isFinite(f.aircraftAge);

    if (reg !== '--') {
      // Tier 1: Fleet memory
      const mem = fleetMemory.get(reg);
      if (mem) {
        let used = false;
        if (needsType() && mem.ftype) {
          f.ftype = mem.ftype;
          used = true;
        }
        if (needsGeneric() && mem.genericModel) {
          f.genericModel = mem.genericModel;
          used = true;
        }
        if (needsAge() && mem.aircraftAge !== undefined) {
          f.aircraftAge = mem.aircraftAge;
          used = true;
        }
        if (used) stats.fleetMemoryHits++;
      }

      // Tier 2: OpenSky CSV（同时支持机型与 built 出厂年份推算机龄）
      const os = openSkyIndex.get(reg);
      if (os) {
        seenOpenSkyRegs.add(reg);
        let usedType = false;
        if (needsType() && os.ftype) {
          f.ftype = os.ftype;
          usedType = true;
        }
        if (needsGeneric() && os.genericModel) {
          f.genericModel = os.genericModel;
          usedType = true;
        }
        if (usedType) stats.openSkyTypeHits++;

        if (needsAge() && os.built) {
          const age = calcAircraftAge(os.built, targetDate);
          if (age !== undefined) {
            f.aircraftAge = age;
            stats.openSkyAgeHits++;
          }
        }
      }

      // Tier 3: tar1090-db (Mictronics ODC-By 1.0)
      const tar = tar1090Index.get(reg);
      if (tar) {
        seenTarRegs.add(reg);
        let usedType = false;
        if (needsType() && tar.ftype) {
          f.ftype = tar.ftype;
          usedType = true;
        }
        if (needsGeneric() && tar.genericModel) {
          f.genericModel = tar.genericModel;
          usedType = true;
        }
        if (usedType) stats.tar1090TypeHits++;

        if (needsAge() && tar.built) {
          const age = calcAircraftAge(tar.built, targetDate);
          if (age !== undefined) {
            f.aircraftAge = age;
            stats.tar1090AgeHits++;
          }
        }
      }

      // Tier 4: ADSBDB API
      const adsb = adsbdbIndex.get(reg);
      if (adsb) {
        let usedType = false;
        if (needsType() && adsb.ftype) {
          f.ftype = adsb.ftype;
          usedType = true;
        }
        if (needsGeneric() && adsb.genericModel) {
          f.genericModel = adsb.genericModel;
          usedType = true;
        }
        if (usedType) stats.adsbdbTypeHits++;
      }
    }

    // Tier 5: 内置 ICAO Doc 8643 代码 -> 标准机型名兜底
    if (isSpecificAircraftType(f.ftype) && needsGeneric()) {
      const mapped = ICAO_TYPE_MODEL_MAP[f.ftype.toUpperCase()];
      if (mapped) {
        f.genericModel = mapped;
        stats.icaoMapModelHits++;
      }
    }
  }

  stats.tar1090MatchedRegs = seenTarRegs.size;
  stats.openSkyMatchedRegs = seenOpenSkyRegs.size;
  return stats;
}

/* =========================== 网络请求与缓存工具 =========================== */

async function fetchWithTimeout(url, options = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function isCacheFresh(filePath, ttlMs = CACHE_TTL_MS) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  return stat.size > 0 && Date.now() - stat.mtimeMs < ttlMs;
}

async function fetchAirLabsEndpoint(endpoint, params, apiKey) {
  const qs = new URLSearchParams({ ...params, api_key: apiKey });
  const url = `${AIRLABS_API_BASE}/${endpoint}?${qs.toString()}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 20_000);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`AirLabs /${endpoint} returned non-JSON (HTTP ${res.status})`);
  }
  if (!res.ok || json.error) {
    const msg = json?.error?.message || `HTTP ${res.status}`;
    const code = json?.error?.code ? ` [${json.error.code}]` : '';
    throw new Error(`AirLabs /${endpoint} error${code}: ${msg}`);
  }
  return Array.isArray(json.response) ? json.response : [];
}

async function fetchAirLabsShaBundle(apiKey, { withRoutes = false } = {}) {
  const routeHints = new Map();

  if (withRoutes) {
    console.log('[AirLabs] 正在拉取 SHA 航线班表参考 (/routes)...');
    const [depRoutes, arrRoutes] = await Promise.all([
      fetchAirLabsEndpoint('routes', { dep_iata: 'SHA' }, apiKey),
      fetchAirLabsEndpoint('routes', { arr_iata: 'SHA' }, apiKey),
    ]);
    for (const r of depRoutes) {
      if (r.cs_flight_iata || !r.flight_iata) continue;
      const fn = String(r.flight_iata).trim().toUpperCase();
      routeHints.set(`DEP:${fn}`, r);
      if (!routeHints.has(fn)) routeHints.set(fn, r);
    }
    for (const r of arrRoutes) {
      if (r.cs_flight_iata || !r.flight_iata) continue;
      const fn = String(r.flight_iata).trim().toUpperCase();
      routeHints.set(`ARR:${fn}`, r);
      if (!routeHints.has(fn)) routeHints.set(fn, r);
    }
    console.log(`[AirLabs] /routes 收集有效航线机型线索: ${routeHints.size} 条`);
  }

  console.log('[AirLabs] 正在拉取 SHA 进出港实时班表 (/schedules, 2 次请求)...');
  const [rawDeps, rawArrs] = await Promise.all([
    fetchAirLabsEndpoint('schedules', { dep_iata: 'SHA' }, apiKey),
    fetchAirLabsEndpoint('schedules', { arr_iata: 'SHA' }, apiKey),
  ]);

  let codeshareSkipped = 0;
  const normalized = [];

  for (const item of rawDeps) {
    if (item?.cs_flight_iata || item?.cs_airline_iata) {
      codeshareSkipped++;
      continue;
    }
    const rec = normalizeAirLabsFlight(item, 'DEP', routeHints);
    if (rec) normalized.push(rec);
  }

  for (const item of rawArrs) {
    if (item?.cs_flight_iata || item?.cs_airline_iata) {
      codeshareSkipped++;
      continue;
    }
    const rec = normalizeAirLabsFlight(item, 'ARR', routeHints);
    if (rec) normalized.push(rec);
  }

  console.log(
    `[AirLabs] 原始返回 DEP=${rawDeps.length} / ARR=${rawArrs.length}，过滤代码共享 ${codeshareSkipped} 条，有效物理航班 ${normalized.length} 班`,
  );

  return {
    flights: normalized,
    rawDepCount: rawDeps.length,
    rawArrCount: rawArrs.length,
    codeshareSkipped,
  };
}

async function loadTar1090Index(targetRegs, customPath = '') {
  let filePath = customPath;
  if (!filePath) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    filePath = TAR1090_CACHE_PATH;
    if (!isCacheFresh(filePath)) {
      console.log(`[tar1090-db] 下载离线航空器库 (${TAR1090_DB_URL})...`);
      const res = await fetchWithTimeout(TAR1090_DB_URL, {}, 30_000);
      if (!res.ok) throw new Error(`tar1090-db HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, filePath);
      console.log(`[tar1090-db] 已缓存 ${(buf.length / 1024 / 1024).toFixed(2)} MB -> ${path.relative(ROOT_DIR, filePath)}`);
    } else {
      console.log(`[tar1090-db] 复用本地缓存: ${path.relative(ROOT_DIR, filePath)}`);
    }
  } else if (!fs.existsSync(filePath)) {
    throw new Error(`指定的 tar1090 CSV 不存在: ${filePath}`);
  }

  const rawBuf = fs.readFileSync(filePath);
  const text = filePath.endsWith('.gz') ? zlib.gunzipSync(rawBuf).toString('utf-8') : rawBuf.toString('utf-8');
  return indexTar1090Csv(text, targetRegs);
}

async function loadOpenSkyIndex(targetRegs, { customPath = '', allowDownload = false } = {}) {
  let filePath = customPath || (fs.existsSync(OPENSKY_CACHE_PATH) ? OPENSKY_CACHE_PATH : '');

  if (!filePath && allowDownload) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const now = new Date();
    const candidates = [];
    for (let offset = 0; offset < 6; offset++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      candidates.push(`${OPENSKY_S3_BASE}/aircraft-database-complete-${ym}.csv`);
    }
    candidates.push(`${OPENSKY_S3_BASE}/aircraftDatabase.csv`);

    for (const url of candidates) {
      try {
        console.log(`[OpenSky] 尝试拉取 ${url}...`);
        const res = await fetchWithTimeout(url, {}, 20_000);
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const tmp = `${OPENSKY_CACHE_PATH}.tmp`;
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, OPENSKY_CACHE_PATH);
        filePath = OPENSKY_CACHE_PATH;
        console.log(`[OpenSky] 已缓存 ${(buf.length / 1024 / 1024).toFixed(2)} MB -> ${path.relative(ROOT_DIR, filePath)}`);
        break;
      } catch (err) {
        console.warn(`[OpenSky] 跳过 ${url}: ${err.message}`);
      }
    }
  }

  if (!filePath || !fs.existsSync(filePath)) {
    return new Map();
  }

  console.log(`[OpenSky] 正在索引本地航空器库: ${path.relative(ROOT_DIR, filePath)}`);
  const text = fs.readFileSync(filePath, 'utf-8');
  return indexOpenSkyCsv(text, targetRegs);
}

async function fetchAdsbdbLookupIndex(regsToLookup) {
  const index = new Map();
  const list = [...regsToLookup].slice(0, ADSBDB_MAX_LOOKUPS);
  if (list.length === 0) return index;

  console.log(`[ADSBDB] 按需查询 ${list.length} 个缺失机型/型号的注册号...`);
  let consecutiveErrors = 0;

  for (const reg of list) {
    if (consecutiveErrors >= 5) {
      console.warn('[ADSBDB] 连续错误达到熔断阈值（5 次），停止后续查询');
      break;
    }
    try {
      const res = await fetchWithTimeout(`${ADSBDB_AIRCRAFT_BASE}/${encodeURIComponent(reg)}`, {}, 5_000);
      if (res.status === 404) {
        consecutiveErrors = 0;
      } else if (res.ok) {
        consecutiveErrors = 0;
        const parsed = parseAdsbdbAircraftResponse(await res.json());
        if (parsed) index.set(reg, parsed);
      } else if (res.status === 429 || res.status >= 500) {
        consecutiveErrors++;
      }
    } catch {
      consecutiveErrors++;
    }
    await new Promise((r) => setTimeout(r, ADSBDB_DELAY_MS));
  }

  console.log(`[ADSBDB] 命中 ${index.size} / ${list.length} 个注册号`);
  return index;
}

/* =========================== 主流程入口 =========================== */

function parseCliArgs(argv) {
  const args = {
    date: getShanghaiDateStr(),
    snapshotPath: DEFAULT_SNAPSHOT_PATH,
    skipAirlabs: false,
    requireAirlabs: false,
    withRoutes: false,
    openskyCsv: '',
    fetchOpensky: false,
    tar1090Csv: '',
    skipTar1090: false,
    skipAdsbdb: false,
    dryRun: false,
    strict: false,
  };

  for (const arg of argv) {
    if (arg.startsWith('--date=')) args.date = arg.slice('--date='.length).trim();
    else if (arg.startsWith('--snapshot=')) args.snapshotPath = path.resolve(arg.slice('--snapshot='.length).trim());
    else if (arg === '--skip-airlabs') args.skipAirlabs = true;
    else if (arg === '--require-airlabs') args.requireAirlabs = true;
    else if (arg === '--with-routes') args.withRoutes = true;
    else if (arg.startsWith('--opensky-csv=')) args.openskyCsv = path.resolve(arg.slice('--opensky-csv='.length).trim());
    else if (arg === '--fetch-opensky') args.fetchOpensky = true;
    else if (arg.startsWith('--tar1090-csv=')) args.tar1090Csv = path.resolve(arg.slice('--tar1090-csv='.length).trim());
    else if (arg === '--skip-tar1090') args.skipTar1090 = true;
    else if (arg === '--skip-adsbdb') args.skipAdsbdb = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--strict') args.strict = true;
  }

  return args;
}

function summarizeCompleteness(flights) {
  const total = flights.length;
  let withFtype = 0;
  let withGeneric = 0;
  let withReg = 0;
  let withAge = 0;
  let withGate = 0;
  let withStand = 0;
  let withFlown = 0;

  for (const f of flights) {
    if (isSpecificAircraftType(f.ftype)) withFtype++;
    if (f.genericModel && f.genericModel !== 'JET') withGeneric++;
    if (f.registration && f.registration !== '--') withReg++;
    if (typeof f.aircraftAge === 'number' && Number.isFinite(f.aircraftAge)) withAge++;
    if (f.boardGate) withGate++;
    if (f.standGate) withStand++;
    if (typeof f.myFlownCount === 'number' && f.myFlownCount > 0) withFlown++;
  }

  return { total, withFtype, withGeneric, withReg, withAge, withGate, withStand, withFlown };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  console.log('============================================================');
  console.log(`TinySHA 航班聚合与离线补齐 | 目标日期: ${opts.date}`);
  console.log(`快照文件: ${path.relative(ROOT_DIR, opts.snapshotPath)}`);
  console.log('============================================================');

  if (!fs.existsSync(opts.snapshotPath)) {
    throw new Error(`现有快照不存在: ${opts.snapshotPath}`);
  }

  const snapshot = JSON.parse(fs.readFileSync(opts.snapshotPath, 'utf-8'));
  const existingFlights = Array.isArray(snapshot.flights) ? snapshot.flights : [];
  console.log(`[Snapshot] 已加载现有快照: ${existingFlights.length} 班 (date=${snapshot.date})`);

  // Stage 1: AirLabs FIDS 拉取
  let airlabsFlights = [];
  let airlabsUsed = false;
  const airlabsKey = opts.skipAirlabs ? '' : readEnvKey('AIRLABS_API_KEY');

  if (!opts.skipAirlabs && airlabsKey) {
    try {
      const res = await fetchAirLabsShaBundle(airlabsKey, { withRoutes: opts.withRoutes });
      airlabsFlights = res.flights;
      airlabsUsed = airlabsFlights.length > 0;
    } catch (err) {
      console.error(`[AirLabs] 拉取失败: ${err.message}`);
      if (opts.strict || opts.requireAirlabs) {
        process.exit(1);
      }
      console.warn('[AirLabs] 已降级为仅执行离线机型/机龄补齐');
    }
  } else if (opts.requireAirlabs) {
    console.error('[AirLabs] 未配置 AIRLABS_API_KEY（已指定 --require-airlabs），终止执行');
    process.exit(1);
  } else {
    console.log(
      opts.skipAirlabs
        ? '[AirLabs] 已通过 --skip-airlabs 跳过在线班表拉取'
        : '[AirLabs] 未检测到 AIRLABS_API_KEY，跳过在线拉取，继续执行离线机型/机龄补齐',
    );
  }

  // Stage 2: 与现有快照智能合并
  const mergeTargetDate = airlabsUsed ? opts.date : snapshot.date || opts.date;
  const { flights: mergedFlights, stats: mergeStats } = mergeFlightsWithSnapshot(
    existingFlights,
    airlabsFlights,
    mergeTargetDate,
    { rebasePreservedDates: airlabsUsed },
  );

  if (airlabsUsed) {
    console.log(
      `[Merge] 匹配更新 ${mergeStats.matchedCount} 班 | 新增 ${mergeStats.addedCount} 班 | 窗口外保留 ${mergeStats.preservedCount} 班 | 机型更新 ${mergeStats.typeUpgradedCount} 班`,
    );
  }

  // 安全熔断检查
  if (mergedFlights.length < MIN_VALID_FLIGHTS || mergedFlights.length < existingFlights.length * 0.9) {
    console.error(
      `[Guard] 安全熔断触发：合并后航班数 (${mergedFlights.length}) 异常偏低（阈值 ${MIN_VALID_FLIGHTS}，原快照 ${existingFlights.length}），绝不覆写原文件`,
    );
    if (opts.strict) process.exit(1);
    return;
  }

  // Stage 3: 多源离线/免费机型与机龄补齐
  const allRegs = new Set(
    mergedFlights
      .map((f) => normalizeRegistration(f.registration))
      .filter((r) => r && r !== '--'),
  );

  let openSkyIndex = new Map();
  try {
    openSkyIndex = await loadOpenSkyIndex(allRegs, {
      customPath: opts.openskyCsv,
      allowDownload: opts.fetchOpensky,
    });
  } catch (err) {
    console.warn(`[OpenSky] 跳过: ${err.message}`);
  }

  let tar1090Index = new Map();
  if (!opts.skipTar1090) {
    try {
      tar1090Index = await loadTar1090Index(allRegs, opts.tar1090Csv);
      console.log(`[tar1090-db] 在线/缓存匹配虹桥注册号: ${tar1090Index.size} / ${allRegs.size}`);
    } catch (err) {
      console.warn(`[tar1090-db] 跳过: ${err.message}`);
    }
  }

  // 先跑一次本地库富化，找出仍缺失具体机型/型号的注册号再查 ADSBDB
  const preliminaryStats = enrichFlightsWithAircraftIndexes(mergedFlights, mergeTargetDate, {
    openSkyIndex,
    tar1090Index,
  });

  let adsbdbIndex = new Map();
  if (!opts.skipAdsbdb) {
    const stillMissingRegs = new Set();
    for (const f of mergedFlights) {
      if (f.registration === '--') continue;
      const missingType = !isSpecificAircraftType(f.ftype);
      const missingModel = !f.genericModel || f.genericModel === 'JET' || f.genericModel === f.ftype;
      if (missingType || missingModel) {
        stillMissingRegs.add(f.registration);
      }
    }
    if (stillMissingRegs.size > 0) {
      adsbdbIndex = await fetchAdsbdbLookupIndex(stillMissingRegs);
      if (adsbdbIndex.size > 0) {
        const adsbStats = enrichFlightsWithAircraftIndexes(mergedFlights, mergeTargetDate, {
          adsbdbIndex,
        });
        preliminaryStats.adsbdbTypeHits += adsbStats.adsbdbTypeHits;
        preliminaryStats.icaoMapModelHits += adsbStats.icaoMapModelHits;
      }
    } else {
      console.log('[ADSBDB] 所有含注册号航班均已具备完整机型与型号，无需额外网络查询');
    }
  }

  console.log('[Enrich] 补齐统计:', preliminaryStats);

  const summary = summarizeCompleteness(mergedFlights);
  console.log(
    `[Summary] 总航班 ${summary.total} | 细分机型 ${summary.withFtype}/${summary.total} | 完整型号 ${summary.withGeneric}/${summary.total} | 注册号 ${summary.withReg}/${summary.total} | 机龄 ${summary.withAge}/${summary.total} | 登机口 ${summary.withGate}/${summary.total} | 机位 ${summary.withStand}/${summary.total} | 个人足迹 ${summary.withFlown}`,
  );

  // 构建输出 JSON（仅在有实际内容变更时更新 fetchedAt，避免无意义 git diff）
  const nextDate = airlabsUsed ? opts.date : snapshot.date;
  const flightsChanged = JSON.stringify(existingFlights) !== JSON.stringify(mergedFlights);
  const dateChanged = nextDate !== snapshot.date;

  if (!flightsChanged && !dateChanged) {
    console.log('[Done] 快照内容无变化，无需写入文件。');
    return;
  }

  const nextPayload = {
    ...snapshot,
    source: snapshot.source || 'sample',
    notice:
      airlabsUsed
        ? `仅供课堂教学与离线实验使用的静态脱敏快照（${nextDate}，AirLabs + 历史快照融合，离线机型库遵循 ODC-By 1.0），禁止商业二次分发`
        : snapshot.notice,
    date: nextDate,
    fetchedAt: new Date().toISOString(),
    count: mergedFlights.length,
    flights: mergedFlights,
  };

  if (opts.dryRun) {
    console.log('[DryRun] 演练模式未写入磁盘。');
    return;
  }

  const tmpPath = `${opts.snapshotPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(nextPayload, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmpPath, opts.snapshotPath);
  console.log(`[Write] 已原子更新 ${path.relative(ROOT_DIR, opts.snapshotPath)} (${mergedFlights.length} 班)`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error('[Fatal]', err);
    process.exit(1);
  });
}
