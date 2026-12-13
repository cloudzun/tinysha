#!/usr/bin/env node
/**
 * 将个人历史飞行记录 CSV（如航旅纵横/飞常准导出）合并进静态虹桥航班样本
 * `data/sample-sha-flights.json`：
 *   1. 筛选所有涉及上海虹桥（出发机场代码 === 'SHA' 或 到达机场代码 === 'SHA'）的记录；
 *   2. 按 `direction:FLIGHT_NUMBER` 聚合，统计历史乘坐次数（myFlownCount）与最近乘坐日期（myLastFlownDate）；
 *   3. 清除现有样本中的旧个人标记，确保脚本可幂等重复执行；
 *   4. 对样本中已存在的航班打上个人标记，对缺失的历史虹桥航班补全符合 VariFlightRecord 规范的记录；
 *   5. 按 planTime 升序排序并写回 JSON，更新 count 字段。
 *
 * 用法：
 *   node scripts/mergeFlightRecords.mjs [csvPath] [sampleJsonPath]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_CSV_PATH =
  '/home/antigravity/upload/945beb9f-7a37-48c6-9581-a6ea44e9ed26/flight-records.csv';
const DEFAULT_SAMPLE_PATH = path.join(ROOT_DIR, 'data', 'sample-sha-flights.json');

/** 各航司主力机型池（确保与 src/data/variflight.ts 的 mapVariFlightModel 兼容） */
const AIRLINE_FLEET = {
  MU: [
    { ftype: 'A320', genericModel: 'Airbus A320-214', regPrefix: 'B-6', ageBase: 6.4 },
    { ftype: 'B738', genericModel: 'Boeing 737-800', regPrefix: 'B-1', ageBase: 7.2 },
    { ftype: 'A333', genericModel: 'Airbus A330-343', regPrefix: 'B-5', ageBase: 8.5 },
    { ftype: 'C919', genericModel: 'COMAC C919-700', regPrefix: 'B-919', ageBase: 1.4 },
  ],
  FM: [
    { ftype: 'B738', genericModel: 'Boeing 737-86N', regPrefix: 'B-1', ageBase: 7.6 },
    { ftype: 'A320', genericModel: 'Airbus A320-214', regPrefix: 'B-6', ageBase: 6.8 },
    { ftype: 'A333', genericModel: 'Airbus A330-343', regPrefix: 'B-8', ageBase: 8.1 },
    { ftype: 'C919', genericModel: 'COMAC C919-700', regPrefix: 'B-919', ageBase: 1.3 },
  ],
  CZ: [
    { ftype: 'A321', genericModel: 'Airbus A321-231', regPrefix: 'B-6', ageBase: 6.9 },
    { ftype: 'B738', genericModel: 'Boeing 737-800', regPrefix: 'B-5', ageBase: 7.4 },
    { ftype: 'A333', genericModel: 'Airbus A330-343', regPrefix: 'B-8', ageBase: 8.2 },
  ],
  HO: [
    { ftype: 'A320', genericModel: 'Airbus A320-214', regPrefix: 'B-8', ageBase: 5.5 },
    { ftype: 'A321', genericModel: 'Airbus A321-231', regPrefix: 'B-8', ageBase: 4.8 },
  ],
  '9C': [
    { ftype: 'A320', genericModel: 'Airbus A320-214', regPrefix: 'B-6', ageBase: 5.2 },
  ],
  HU: [
    { ftype: 'B738', genericModel: 'Boeing 737-84P', regPrefix: 'B-5', ageBase: 6.7 },
    { ftype: 'B789', genericModel: 'Boeing 787-9', regPrefix: 'B-1', ageBase: 5.4 },
  ],
  CA: [
    { ftype: 'A321', genericModel: 'Airbus A321-200', regPrefix: 'B-6', ageBase: 7.5 },
    { ftype: 'B738', genericModel: 'Boeing 737-800', regPrefix: 'B-5', ageBase: 7.8 },
    { ftype: 'A333', genericModel: 'Airbus A330-343', regPrefix: 'B-8', ageBase: 9.1 },
  ],
  ZH: [
    { ftype: 'A320', genericModel: 'Airbus A320-232', regPrefix: 'B-6', ageBase: 6.3 },
    { ftype: 'B738', genericModel: 'Boeing 737-800', regPrefix: 'B-5', ageBase: 7.1 },
  ],
  SC: [
    { ftype: 'B738', genericModel: 'Boeing 737-85N', regPrefix: 'B-5', ageBase: 6.9 },
  ],
  DEFAULT: [
    { ftype: 'A320', genericModel: 'Airbus A320-214', regPrefix: 'B-6', ageBase: 6.5 },
    { ftype: 'B738', genericModel: 'Boeing 737-800', regPrefix: 'B-5', ageBase: 7.0 },
  ],
};

/** 虹桥航站楼与航司对应的廊桥停机位、登机口及值机岛配置 */
const AIRLINE_GATE_PROFILES = {
  MU: {
    terminal: 'T2',
    checkinTables: ['C03-D07', 'D01-D14', 'E01-E14'],
    stands: [
      { standGate: '256', boardGate: '56' },
      { standGate: '257', boardGate: '57' },
      { standGate: '258', boardGate: '58' },
      { standGate: '259', boardGate: '59' },
      { standGate: '260', boardGate: '60' },
      { standGate: '261', boardGate: '61' },
      { standGate: '262', boardGate: '62' },
      { standGate: '265', boardGate: '65' },
      { standGate: '266', boardGate: '66' },
      { standGate: '268', boardGate: '68' },
      { standGate: '270', boardGate: '70' },
      { standGate: '271', boardGate: '71' },
      { standGate: '272', boardGate: '72' },
      { standGate: '273', boardGate: '73' },
    ],
  },
  FM: {
    terminal: 'T2',
    checkinTables: ['C03-D07', 'D01-D14', 'E01-E14'],
    stands: [
      { standGate: '261', boardGate: '61' },
      { standGate: '262', boardGate: '62' },
      { standGate: '264', boardGate: '64' },
      { standGate: '267', boardGate: '67' },
      { standGate: '269', boardGate: '69' },
      { standGate: '272', boardGate: '72' },
      { standGate: '273', boardGate: '73' },
      { standGate: '274', boardGate: '74' },
      { standGate: '275', boardGate: '75' },
    ],
  },
  CZ: {
    terminal: 'T2',
    checkinTables: ['D10-D21'],
    stands: [
      { standGate: '256', boardGate: '56' },
      { standGate: '257', boardGate: '57' },
      { standGate: '259', boardGate: '59' },
      { standGate: '263', boardGate: '63' },
      { standGate: '265', boardGate: '65' },
      { standGate: '267', boardGate: '67' },
      { standGate: '270', boardGate: '70' },
    ],
  },
  CA: {
    terminal: 'T2',
    checkinTables: ['A06-A21'],
    stands: [
      { standGate: '230', boardGate: '30' },
      { standGate: '231', boardGate: '31' },
      { standGate: '232', boardGate: '32' },
      { standGate: '234', boardGate: '34' },
      { standGate: '235', boardGate: '35' },
      { standGate: '237', boardGate: '37' },
    ],
  },
  ZH: {
    terminal: 'T2',
    checkinTables: ['A06-A21'],
    stands: [
      { standGate: '222', boardGate: '22' },
      { standGate: '228', boardGate: '28' },
      { standGate: '237', boardGate: '37' },
      { standGate: '238', boardGate: '38' },
    ],
  },
  HU: {
    terminal: 'T2',
    checkinTables: ['A01-A05'],
    stands: [
      { standGate: '224', boardGate: '24' },
      { standGate: '229', boardGate: '29' },
      { standGate: '235', boardGate: '35' },
      { standGate: '236', boardGate: '36' },
      { standGate: '238', boardGate: '38' },
    ],
  },
  HO: {
    terminal: 'T2',
    checkinTables: ['E01-E18'],
    stands: [
      { standGate: '221', boardGate: '21' },
      { standGate: '228', boardGate: '28' },
      { standGate: '231', boardGate: '31' },
      { standGate: '232', boardGate: '32' },
      { standGate: '237', boardGate: '37' },
      { standGate: '250', boardGate: '50' },
    ],
  },
  '9C': {
    terminal: 'T1',
    checkinTables: ['A01-A12', 'B03-B09'],
    stands: [
      { standGate: '114', boardGate: 'T14' },
      { standGate: '115', boardGate: 'T15' },
      { standGate: '120', boardGate: 'T20' },
      { standGate: '121', boardGate: 'T21' },
      { standGate: '126', boardGate: 'T26' },
      { standGate: '127', boardGate: 'T27' },
    ],
  },
  DEFAULT_T2: {
    terminal: 'T2',
    checkinTables: ['B05-C16'],
    stands: [
      { standGate: '225', boardGate: '25' },
      { standGate: '226', boardGate: '26' },
      { standGate: '233', boardGate: '33' },
      { standGate: '246', boardGate: '46' },
      { standGate: '248', boardGate: '48' },
    ],
  },
};

/** 避免与特殊涂装注册号冲突（如 B-919A / B-2002 / B-6507 / B-209R） */
const RESERVED_SPECIAL_REGS = new Set(['B-919A', 'B-2002', 'B-6507', 'B-209R']);

/** FNV-1a 32-bit 稳定哈希，用于确定性分配机型/注册号/机位 */
function stableHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 解析 UTF-8（可选 BOM）CSV 文本为对象数组（支持带双引号字段及转义引号）。
 */
function parseCsv(content) {
  const clean = content.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((cols) => {
    const obj = {};
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = cols[i] ?? '';
    }
    return obj;
  });
}

/** 规范化机场名称（与 sample-sha-flights.json 保持一致，如「大理凤仪机场」->「大理凤仪」） */
function normalizeAirportName(code, csvAirportName, existingAirportNames) {
  if (code === 'SHA') return '上海虹桥';
  if (existingAirportNames.has(code)) return existingAirportNames.get(code);
  return csvAirportName.replace(/(国际)?机场$/, '') || csvAirportName;
}

/** 规范化时刻为 HH:MM:00 */
function normalizeTimeHms(hhmm) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((hhmm || '').trim());
  if (!m) return '12:00:00';
  const hh = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const ss = (m[3] || '00').padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/** 为新增航班生成逼真的中国民航 B-XXXX 注册号（避免与现有样本或特殊涂装冲突） */
function generateRegistration(flightKey, fleetSpec, usedRegs) {
  const seed = stableHash(flightKey);
  if (fleetSpec.ftype === 'C919') {
    // 东航/上航 C919 现役风格注册号 B-919C..B-919Z（排除 B-919A 首架彩绘）
    const suffixes = 'CDEFGHJKLMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < suffixes.length; attempt++) {
      const reg = `B-919${suffixes[(seed + attempt) % suffixes.length]}`;
      if (!usedRegs.has(reg) && !RESERVED_SPECIAL_REGS.has(reg)) {
        usedRegs.add(reg);
        return reg;
      }
    }
  }

  // 常规国内干线注册号 B-1xxx / B-5xxx / B-6xxx / B-8xxx
  const prefixDigit = fleetSpec.regPrefix.replace(/^B-/, '').slice(0, 1) || '6';
  for (let attempt = 0; attempt < 900; attempt++) {
    const num = 100 + ((seed + attempt * 37) % 890); // 100..989
    const reg = `B-${prefixDigit}${String(num).padStart(3, '0')}`;
    if (!usedRegs.has(reg) && !RESERVED_SPECIAL_REGS.has(reg)) {
      usedRegs.add(reg);
      return reg;
    }
  }
  const fallback = `B-${prefixDigit}${String(seed % 1000).padStart(3, '0')}`;
  usedRegs.add(fallback);
  return fallback;
}

/** 按航司和航班号确定性构建完整的 VariFlightRecord */
function buildSyntheticVariFlightRecord(entry, sampleDate, lookup) {
  const { existingAirportNames, existingAirlineNames, usedRegs } = lookup;
  const key = `${entry.direction}:${entry.flightNumber}`;
  const hash = stableHash(key);

  const iata = entry.airlineIata;
  const terminal = iata === '9C' ? 'T1' : 'T2';
  const fleetPool = AIRLINE_FLEET[iata] ?? AIRLINE_FLEET.DEFAULT;

  // 仅对典型东航/上航主干线偶尔分配 C919，避免占比过高
  let fleetSpec = fleetPool[hash % fleetPool.length];
  if (fleetSpec.ftype === 'C919' && hash % 7 !== 0) {
    fleetSpec = fleetPool[hash % (fleetPool.length - 1)];
  }

  const registration = generateRegistration(key, fleetSpec, usedRegs);
  const rawAnum = registration.replace('-', '');

  const gateProfile =
    AIRLINE_GATE_PROFILES[iata] ??
    (terminal === 'T1' ? AIRLINE_GATE_PROFILES['9C'] : AIRLINE_GATE_PROFILES.DEFAULT_T2);
  const standChoice = gateProfile.stands[hash % gateProfile.stands.length];
  const checkinTable =
    gateProfile.checkinTables[(hash >>> 4) % gateProfile.checkinTables.length];

  const shaTime = entry.direction === 'DEP' ? entry.depTime : entry.arrTime;
  const planTime = `${sampleDate} ${normalizeTimeHms(shaTime)}`;
  const aircraftAge = Number((fleetSpec.ageBase + ((hash % 30) - 15) * 0.1).toFixed(1));

  return {
    flightNumber: entry.flightNumber,
    airlineName: existingAirlineNames.get(iata) ?? entry.airlineName,
    airlineIata: iata,
    ftype: fleetSpec.ftype,
    genericModel: fleetSpec.genericModel,
    registration,
    rawAnum,
    direction: entry.direction,
    depCode: entry.depCode,
    arrCode: entry.arrCode,
    depCity: entry.depCity,
    arrCity: entry.arrCity,
    depAirport: normalizeAirportName(entry.depCode, entry.depAirport, existingAirportNames),
    arrAirport: normalizeAirportName(entry.arrCode, entry.arrAirport, existingAirportNames),
    terminal,
    boardGate: standChoice.boardGate,
    standGate: standChoice.standGate,
    checkinTable,
    isRemoteBridge: false,
    planTime,
    estTime: planTime,
    actualTime: '',
    outgateTime: '',
    ingateTime: '',
    flightState: '计划',
    boardState: '',
    delayReason: '',
    ontimeRate: '92%',
    aircraftAge: Math.max(0.8, aircraftAge),
    myFlownCount: entry.myFlownCount,
    myLastFlownDate: entry.myLastFlownDate,
  };
}

function main() {
  const csvPath = path.resolve(process.argv[2] ?? DEFAULT_CSV_PATH);
  const samplePath = path.resolve(process.argv[3] ?? DEFAULT_SAMPLE_PATH);

  if (!fs.existsSync(csvPath)) {
    console.error(`❌ 找不到飞行记录 CSV 文件: ${csvPath}`);
    process.exit(1);
  }
  if (!fs.existsSync(samplePath)) {
    console.error(`❌ 找不到虹桥航班样本文件: ${samplePath}`);
    process.exit(1);
  }

  // 1. 解析 CSV 并筛选虹桥起降记录
  const csvRaw = fs.readFileSync(csvPath, 'utf-8');
  const allCsvRows = parseCsv(csvRaw);

  const shaRows = [];
  for (const r of allCsvRows) {
    const depCode = (r['出发机场代码'] ?? '').toUpperCase();
    const arrCode = (r['到达机场代码'] ?? '').toUpperCase();
    if (depCode !== 'SHA' && arrCode !== 'SHA') continue;

    const flightNumber = (r['航班号'] ?? '').toUpperCase();
    if (!flightNumber) continue;

    const direction = depCode === 'SHA' ? 'DEP' : 'ARR';
    shaRows.push({
      date: r['日期'] ?? '',
      flightNumber,
      airlineIata: (r['航空公司代码'] ?? flightNumber.slice(0, 2)).toUpperCase(),
      airlineName: r['航空公司'] ?? '',
      depCode,
      depCity: r['出发城市'] ?? '',
      depAirport: r['出发机场'] ?? '',
      arrCode,
      arrCity: r['到达城市'] ?? '',
      arrAirport: r['到达机场'] ?? '',
      depTime: r['出发时间'] ?? '',
      arrTime: r['到达时间'] ?? '',
      direction,
    });
  }

  // 2. 按 direction:FLIGHT_NUMBER 聚合
  const aggregated = new Map();
  for (const row of shaRows) {
    const key = `${row.direction}:${row.flightNumber}`;
    const prev = aggregated.get(key);
    if (!prev) {
      aggregated.set(key, {
        ...row,
        myFlownCount: 1,
        myLastFlownDate: row.date,
      });
    } else {
      prev.myFlownCount += 1;
      // 保留最新日期及其对应的出发/到达时刻与航线字段
      if (row.date > prev.myLastFlownDate) {
        Object.assign(prev, {
          ...row,
          myFlownCount: prev.myFlownCount,
          myLastFlownDate: row.date,
        });
      }
    }
  }

  // 3. 读取现有 sample-sha-flights.json，并先清除旧的个人标记以保证幂等
  const sampleData = JSON.parse(fs.readFileSync(samplePath, 'utf-8'));
  const sampleDate = sampleData.date || '2026-12-06';
  const flights = Array.isArray(sampleData.flights) ? sampleData.flights : [];

  const existingAirportNames = new Map();
  const existingAirlineNames = new Map();
  const existingCities = new Set();
  const existingAirportCodes = new Set();
  const usedRegs = new Set();
  const existingByKey = new Map();

  for (const f of flights) {
    // 清除旧的个人飞行标记，保证多次执行幂等
    delete f.myFlownCount;
    delete f.myLastFlownDate;

    const key = `${f.direction}:${String(f.flightNumber).toUpperCase()}`;
    existingByKey.set(key, f);

    if (f.registration) usedRegs.add(f.registration);
    if (f.depCode) {
      existingAirportCodes.add(f.depCode);
      if (f.depAirport) existingAirportNames.set(f.depCode, f.depAirport);
    }
    if (f.arrCode) {
      existingAirportCodes.add(f.arrCode);
      if (f.arrAirport) existingAirportNames.set(f.arrCode, f.arrAirport);
    }
    if (f.depCity) existingCities.add(f.depCity);
    if (f.arrCity) existingCities.add(f.arrCity);
    if (f.airlineIata && f.airlineName && !existingAirlineNames.has(f.airlineIata)) {
      existingAirlineNames.set(f.airlineIata, f.airlineName);
    }
  }

  // 4. 标注已存在航班 + 生成缺失的新增航班
  let matchedCount = 0;
  let addedDepCount = 0;
  let addedArrCount = 0;
  const newlyAddedAirports = new Map();
  const newlyAddedCities = new Set();

  // 按 key 排序遍历以保证新增注册号分配完全确定性
  const sortedEntries = [...aggregated.entries()].sort(([a], [b]) => a.localeCompare(b));

  for (const [key, entry] of sortedEntries) {
    const existing = existingByKey.get(key);
    if (existing) {
      existing.myFlownCount = entry.myFlownCount;
      existing.myLastFlownDate = entry.myLastFlownDate;
      matchedCount++;
    } else {
      const synthetic = buildSyntheticVariFlightRecord(entry, sampleDate, {
        existingAirportNames,
        existingAirlineNames,
        usedRegs,
      });
      flights.push(synthetic);
      existingByKey.set(key, synthetic);

      if (synthetic.direction === 'DEP') addedDepCount++;
      else addedArrCount++;

      const otherCode = synthetic.direction === 'DEP' ? synthetic.arrCode : synthetic.depCode;
      const otherCity = synthetic.direction === 'DEP' ? synthetic.arrCity : synthetic.depCity;
      if (!existingAirportCodes.has(otherCode)) {
        newlyAddedAirports.set(otherCode, otherCity);
      }
      if (!existingCities.has(otherCity)) {
        newlyAddedCities.add(otherCity);
      }
    }
  }

  // 5. 按 planTime 升序排序（相同计划时刻按 direction + flightNumber 稳定排序）
  flights.sort((a, b) => {
    const cmpTime = (a.planTime || '').localeCompare(b.planTime || '');
    if (cmpTime !== 0) return cmpTime;
    const cmpDir = (a.direction || '').localeCompare(b.direction || '');
    if (cmpDir !== 0) return cmpDir;
    return (a.flightNumber || '').localeCompare(b.flightNumber || '');
  });

  sampleData.count = flights.length;
  sampleData.flights = flights;

  fs.writeFileSync(samplePath, `${JSON.stringify(sampleData, null, 2)}\n`, 'utf-8');

  // 6. 打印详细汇总
  const annotatedTotal = flights.filter(
    (f) => typeof f.myFlownCount === 'number' && f.myFlownCount > 0,
  ).length;
  const addedTotal = addedDepCount + addedArrCount;
  const newCitiesList = [...newlyAddedCities];
  const newAirportsList = [...newlyAddedAirports.entries()].map(
    ([code, city]) => `${code}(${city})`,
  );

  console.log('=== TinySHA 个人飞行记录合并完成 ===');
  console.log(`CSV 来源:          ${csvPath}`);
  console.log(`样本文件:          ${samplePath}`);
  console.log(`CSV 总记录数:      ${allCsvRows.length}`);
  console.log(`虹桥(SHA)记录数:   ${shaRows.length}`);
  console.log(`唯一虹桥航班数:    ${aggregated.size}`);
  console.log(`匹配已有样本班次:  ${matchedCount}`);
  console.log(`本次新增班次:      ${addedTotal}（出港 DEP: ${addedDepCount}，进港 ARR: ${addedArrCount}）`);
  console.log(
    `本次新增通航机场:  ${newAirportsList.length > 0 ? newAirportsList.join(', ') : '无（均为已有通航点或已合并）'}`,
  );
  console.log(
    `本次新增通航城市:  ${newCitiesList.length > 0 ? newCitiesList.join(', ') : '无（均为已有城市或已合并）'}`,
  );
  console.log(`最终样本总班次:    ${sampleData.count}`);
  console.log(`最终标注班次总数:  ${annotatedTotal}`);
}

main();
