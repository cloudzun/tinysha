# TinySHA 全量数据来源、采集管线、成本与合规指南

制作微缩综合交通枢纽（如 Tiny SFO / TinySHA）最大的工程门槛往往不是前端渲染，而是**多模态真数据怎么来、如何低成本稳定复用、怎么离线复现采集，以及如何严守法规与开源许可边界**。

本文档完整记录 TinySHA（上海虹桥国际机场 `ZSSS/SHA` + 上海虹桥火车站 `AOH` + 轨交/市域铁 + 枢纽公交 + 周边立体路网）全部 **6 大模态** 的数据来源、字段结构、省额度降级策略、[`scripts/`](../scripts/) 离线采集复现教程及合规红线。架构层与渲染层解析可配合阅读 [ARCHITECTURE.md](./ARCHITECTURE.md)。

---

## 一、全枢纽 6 大模态数据源总览

TinySHA 将民航、气象、高铁、轨道交通、枢纽公交与真实 OpenStreetMap 地理底图统一到同一个米制枢纽世界（原点为虹桥机场基准点 ARP `31.1980° N, 121.3340° E`）。全量数据资产总览如下：

| 模态 | 数据文件 / 接口 | 数据规模（仓库实测） | 数据来源 | 更新策略 | 费用 | 许可 / 使用约束 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 航空气象** | `/api/metar`<br/>[vite.config.ts](../vite.config.ts)（开发）<br/>[functions/api/metar.ts](../functions/api/metar.ts)（生产）<br/>[src/data/metar.ts](../src/data/metar.ts) | 实时 `ZSSS` METAR 报文（含风向/风速/温露/能见度/修正海压/云况 + 1 份 CAVOK 兜底报文） | 美国国家气象局公开接口 `aviationweather.gov`（`/api/data/metar?ids=ZSSS&format=json`） | 实时拉取；开发 BFF 5 分钟内存缓存（30 次/分限流），Cloudflare Pages 边缘缓存 `s-maxage=300`；超时 5 秒自动降级至内置兜底报文 | **¥0**（免费免 Key） | 美国联邦政府公开气象数据（Public Domain） |
| **2. 航空班表与实况** | [data/sample-sha-flights.json](../data/sample-sha-flights.json)<br/>[server/variflightProxy.ts](../server/variflightProxy.ts)<br/>[src/data/liveSources.ts](../src/data/liveSources.ts)<br/>[src/data/variflight.ts](../src/data/variflight.ts)<br/>[src/data/provider.ts](../src/data/provider.ts)<br/>[src/data/schedule.ts](../src/data/schedule.ts) | • 教学快照：**777 班**（684.6 KB，出港 390 / 进港 387；T1 169 / T2 608；覆盖 40 个通航机场、42 班 C919）<br/>• 离线兜底：**38 班**（`HONGQIAO_SCHEDULE`，含多架彩绘机与 FBO 公务机）<br/>• ADS-B 示例：**6 架**（`SAMPLE_READSB_SNAPSHOT`） | • 飞友 AI 开放平台 VariFlight MCP（历史快照 + 手动同步 + 单机 GPS）<br/>• Flightradar24 API（可选）<br/>• 本地 RTL-SDR `readsb`/`dump1090`（可选）<br/>• 内置仿真班表 | **策略 B 三级降级**：`.cache/` 个人缓存 → `data/sample-sha-flights.json` 永久复用 → 内置 38 班兜底；手动同步需二次确认；单机 GPS 30 秒内存缓存（上限 200 条） | 默认 **¥0**；手动同步核心 14 航段约 **¥7/次**；FR24 需自备付费 Token | 静态教学样本仅限教学与离线学习，**禁止商用再分发**；实时接口遵循各自平台条款 |
| **3. 虹桥站高铁时刻表** | [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)<br/>[src/data/hsrTrains.ts](../src/data/hsrTrains.ts) | • 静态全天样本：**620 趟**去重车次（177.0 KB，快照日期 `2026-12-06`）：始发 254 / 终到 253 / 经停 113；高速场 352 / 综合场 268；8 编组 464 / 16 编组 156；跨线双车次 276 趟；实配 `emuNos` 车号 255 趟<br/>• 内置兜底：**12 趟**（`FALLBACK_AOH_TRAINS`） | 12306 公开运行图（经由兄弟项目 TinyAOH 整理） + `rail.re` EMU 动车组交路车型与车号 | 离线脚本 [extract-aoh-lite.mjs](../scripts/extract-aoh-lite.mjs) 清洗提取；运行时前端通过 `./data/sample-aoh-trains-lite.json` 懒加载并执行 `dedupeAohTrains` 校验 | **¥0** | 公开时刻表衍生静态快照，仅限教学与非商业展示 |
| **4. 轨道交通与市域机场线** | [src/data/metroSchedule.ts](../src/data/metroSchedule.ts)<br/>[src/sim/transitSim.ts](../src/sim/transitSim.ts)<br/>[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) | **4 条线路**（地铁 2 / 10 / 17 号线 + 市域机场线），**3 座枢纽站**（虹桥火车站 / 虹桥 2 号航站楼 / 虹桥 1 号航站楼），**14 个方向站台服务条目**（`METRO_SERVICES`） | 上海申通地铁 & 上海申铁公开首末班时刻表、高峰/平峰行车间隔与车辆编组规格 | 随代码内置；运行时按当前上海时间（UTC+8）动态推算首末班状态、下一班倒计时与在线运行列车位置 | **¥0** | 公开公共交通运营信息；代码遵循 [LICENSE](../LICENSE)（MIT） |
| **5. 枢纽公交专线** | [src/data/busSchedule.ts](../src/data/busSchedule.ts)<br/>[src/sim/transitSim.ts](../src/sim/transitSim.ts) | **18 条真实线路**（`HONGQIAO_BUS_ROUTES`）：东交通中心 `EAST_HUB` 6 条（含机场一线、316/320/守航夜宵线）、西交通中心 `WEST_HUB` 9 条、T1 公交站 `T1_STOP` 3 条 | 虹桥枢纽东/西交通中心及 T1 公交站公开线路、站台车道、票价与首末班表 | 随代码内置；运行时按上海时间自动切换日间线与跨零点夜宵线（`23:00–05:00`），沿 `osm-roads.json` 的 6 条公交走廊双向仿真发车 | **¥0** | 公开公共交通运营信息；代码遵循 [LICENSE](../LICENSE)（MIT） |
| **6. 真实地理矢量底图** | • 核心枢纽：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)<br/>• 周边路网：[src/data/osm-roads.json](../src/data/osm-roads.json)<br/>• 投影加载：[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) | • 枢纽底图（100.5 KB）：**31 栋建筑**、**4 块机坪**、**301 条滑行道**、**2 条跑道**、**260 条铁路线**、**70 个真实停机位与引导线**、**6 处换乘 POI**<br/>• 立体路网（210.9 KB）：**1,318 条多级道路**（含 424 条高架/立交）、**6 条公交走廊**、**18 条连续车流路径**、**18 处路名标注**、**6 处信号灯路口** | OpenStreetMap（通过 Overpass API 多镜像 + OSM API 0.6 `/map` 备用） | 离线脚本 [fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 与 [fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 一次抓取、裁剪抽稀后入库；`osm-roads.json` 前端懒加载以降低首屏体积 | **¥0** | **ODbL 1.0**（须保留 `© OpenStreetMap contributors` 署名） |

### 1.1 各非航模态核心参数明细

#### 航空气象解析细节（[src/data/metar.ts](../src/data/metar.ts)）
- **风向自动切换跑道运行模式**：`computeFlowFromWind(wdir)` 当风向在 `90° < wdir < 270°`（偏南风）时推荐向南起降 `SOUTH_18`（18L/18R），其余情况推荐向北起降 `NORTH_36`（36L/36R）。
- **防误报趋势组截断**：`parseCondition(rawOb, cover)` 会先截断 `BECMG` / `TEMPO` / `NOSIG` / `RMK` 之后的趋势/备注字段，仅根据当前实况观测正文判定 `STORM` / `RAIN` / `MIST` / `CLOUDY` / `CLEAR`，避免晴天因预报趋势含 `TSRA` 而误渲染为雷暴。

#### 轨道交通与市域机场线运营参数（[src/data/metroSchedule.ts](../src/data/metroSchedule.ts) & [src/sim/transitSim.ts](../src/sim/transitSim.ts)）

| 线路 ID | 线路名称 | 覆盖枢纽站 | 车辆编组（`transitSim.ts`） | 典型首末班（出发方向） | 发车间隔（早/晚高峰 · 平峰 · 夜间） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `line2` | 轨道交通 2 号线 | 虹桥火车站、虹桥 2 号航站楼 | 8 节 A 型地铁 | `05:30–22:45`（往浦东）/ `06:15–23:45`（往国家会展中心） | 3 分 · 5 分 · 8 分 |
| `line10` | 轨道交通 10 号线 | 虹桥火车站、虹桥 2 号航站楼、虹桥 1 号航站楼 | 6 节 A 型全自动无人驾驶 | `05:55–22:30`（往基隆路）/ `06:15–23:25`（往虹桥火车站） | 3 分 · 5 分 · 8 分 |
| `line17` | 轨道交通 17 号线 | 虹桥火车站 | 6 节 A 型地铁 | `06:00–23:00`（往东方绿舟/西岑） | 4 分 · 7 分 · 7 分 |
| `airport-link` | 市域机场线 | 虹桥 2 号航站楼 | 4 节市域 C 型动车组（160 km/h） | `06:00–22:00`（往浦东 1 号 2 号航站楼） | 全日固定 15 分 |

> 高峰时段定义为早高峰 `07:30–09:30`、晚高峰 `17:00–19:30`，夜间低谷为 `21:30–06:00`。

#### 枢纽公交 3 大场站分布（[src/data/busSchedule.ts](../src/data/busSchedule.ts)）

| 枢纽场站 ID | 场站名称 | 线路数量 | 代表线路与特色 | 对应 OSM 公交走廊 |
| :--- | :--- | :---: | :--- | :--- |
| `EAST_HUB` | 虹桥东交通中心（T2） | 6 条 | 虹桥枢纽 4/9 路、**机场一线**（直达浦东机场，¥34）、**316/320/守航夜宵线**（23:00–05:00 跨零点运营） | `EAST_HUB_N` / `EAST_HUB_S` |
| `WEST_HUB` | 虹桥西交通中心（火车站） | 9 条 | 虹桥枢纽 1/5/6/7/8/10 路、173 路、189 路区间、虹桥商务区 1 路（1–9 号车道） | `WEST_HUB_N` / `WEST_HUB_S` |
| `T1_STOP` | T1 航站楼公交站 | 3 条 | 807 路、941 路、1207 路（T1 到达区公交站） | `T1_STOP_N` / `T1_STOP_S` |

#### 真实 OSM 矢量底图要素细分

- **[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)**（100.5 KB）：
  - **31 栋建筑**：航站楼 `terminal` 2、火车站 `station` 1、高铁站台雨棚 `canopy` 18、交通中心 `hub` 1、机库 `hangar` 4、长途客运站 `bus_station` 1、公务机楼 `fbo` 2、塔台 `tower` 2。
  - **飞行区设施**：机坪 `aprons` 4 块、滑行道 `taxiways` 301 条、跑道 `runways` 2 条、真实停机位 `stands` **70 个**（T2 廊桥 45、T1 廊桥 13、T2 远机位 4、T1 远机位 4、FBO 4，含机头坐标与入位引导线）。
  - **铁路与换乘**：铁路线 `railLines` **260 条**（正线 `hsr_main` 103、车场/联络线 `hsr_yard` 120、站台股道 `hsr_platform` 37）及 6 组换乘 `transitPois`。
- **[src/data/osm-roads.json](../src/data/osm-roads.json)**（210.9 KB）：
  - **1,318 条道路**（高架/桥梁 `layer >= 1` 占 424 条）：高速 `motorway` 37、快速路/高架 `trunk` 93、立交匝道 `ramp` 251、主干道 `primary` 234、次干道 `secondary` 455、支路 `tertiary` 248。
  - **路由与装饰层**：6 条公交走廊 `busCorridors`、18 条连续命名车流线 `trafficRoutes`、18 处核心路名 `labels`、6 处地面主要路口 `signals`。

---

## 二、航空数据源实测对比与「策略 B（永久本地快照 + 三级降级）」

### 2.1 各航空数据源实测对比（以虹桥 `ZSSS` / `SHA` 为例）

| 数据源 | 覆盖数据 | 虹桥实测可用性 | 费用 / 配额 | BFF 代理与限流 | 适用场景 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **`aviationweather.gov` METAR** | 机场实时风向风速、温度、露点、能见度、气压与天气现象 | ✅ 直通可用 | 免费免 Key | `/api/metar`（30 次/分，5 分钟缓存） | 实时气象渲染、自动切换跑道起降方向 |
| **本地教学快照（777 班）** | 单日全景航班号、机尾号、登机口、机位、值机岛、延误、T1 国际/港澳台与 42 班 C919 | ✅ 100% 可用 | **¥0**（随仓库分发） | `/api/variflight/sha` 或静态 `./data/sample-sha-flights.json` | 零门槛课堂教学、离线演示、Cloudflare Pages 静态部署 |
| **本地离线仿真班表（38 班）** | 内置虹桥核心干线、国产机型与主题彩绘（`schedule.ts`） | ✅ 100% 可用 | **¥0** | 浏览器本地直读 | 纯离线开发、终极兜底 |
| **飞友 AI 开放平台（VariFlight MCP）** | 当日真实航班号、机尾号、登机口、机位、值机岛、延误、单机实拍图与 GPS | ✅ 国内最准 | 新用户送 ¥50；实测 `searchFlightsByDepArr` 约 **¥0.50/次**，`getRealtimeLocationByAnum` 约 **¥0.10~0.20/次** | `/api/variflight/sha`（20 次/分）<br/>`/api/variflight/location`（30 次/分，30 秒缓存） | 配合本地缓存做真实 FIDS 航显与单机点查 |
| **Flightradar24 Commercial API** | 全球实时 ADS-B 坐标流（`bounds=31.45,30.95,121.05,121.65`） | ✅ 需付费 | Explorer 约 USD 9/月（3 万 credits，按返回架次 6~8 credits/架扣费） | `/api/fr24`（20 次/分，前端默认 30 秒轮询） | 高频全空域实况雷达（注意高频轮询极耗额度） |
| **OpenSky / `adsb.fi` / `adsb.lol`** | 免费社区众包 ADS-B 原始信号 | ⚠️ 虹桥周边几乎为 **0 架** | 免费 | 未接入 | 仅适合欧美高密度社区覆盖机场（Tiny SFO 方案），不适合中国大陆低空与地面 |
| **Enhanced Radar / LiveATC** | 塔台实时语音与 AI 转写 | ❌ 不覆盖中国大陆 | 按条/按分钟计费 | 未接入（且受法规禁止） | 仅限北美等允许公开转播 ATC 地区 |
| **本地 RTL-SDR（`readsb` / `dump1090`）** | 本机窗边天线直收 1090 MHz 信号 | ✅ 近机场效果极佳 | 硬件一次性约 ¥100~200，月费 ¥0 | `/api/readsb`（60 次/分，严格限制本机/RFC1918 局域网防 SSRF） | 个人局域网实验（**须严守第四章合规红线**） |

### 2.2 为什么采用「策略 B（永久本地快照 + 三级降级）」？

在飞常准 MCP 实测中，通过 [server/variflightProxy.ts](../server/variflightProxy.ts) 拉取虹桥 **14 条核心干线**（`SHA_CORRIDORS`：10 条出港 `PEK/PKX/CAN/SZX/TFU/CKG/XIY/XMN/HND/HKG` + 4 条进港 `PEK/CAN/SZX/TFU`，4 路并发分批调用）可覆盖约 350+ 班核心航班，单次调用 14 次 `searchFlightsByDepArr` 约花费 **¥7.00**；若要覆盖 40 个通航机场的 84 条单向航段（见下文 `enrichShaSnapshot.mjs`），全量拉取一次约花费 **¥42.00**。

如果采用常规 Web 应用的“每 20 分钟缓存过期自动刷新”，新用户 ¥50 体验金一天之内就会被耗尽。因此 TinySHA 在 [server/variflightProxy.ts](../server/variflightProxy.ts)、[src/data/variflight.ts](../src/data/variflight.ts) 与 [src/data/liveSources.ts](../src/data/liveSources.ts) 中落地了教学级 **策略 B**：

```mermaid
flowchart TD
    Start["前端启动 / 请求航班班表<br/>(默认 mode = 'variflight')"] --> CheckForce{"用户是否点击<br/>「手动同步今日」并二次确认？"}
    CheckForce -->|"否（默认 ¥0 路径）"| P1{"优先级 1：本地 .cache/<br/>存在 variflight-sha-*.json？"}
    P1 -->|"命中（当日或最近历史快照）"| UseCache["直接复用本地个人缓存<br/>¥0 扣费 · 跨天自动对齐时钟"]
    P1 -->|"未命中 / 静态部署无 BFF"| P2{"优先级 2：data/sample-sha-flights.json<br/>是否存在？"}
    P2 -->|"命中（默认开箱体验）"| UseSample["加载 777 班单日全景教学快照<br/>标注: 教学样本快照 · ¥0 免 Key"]
    P2 -->|"缺失或手动切为 sim 模式"| P3["优先级 3：回退内置离线仿真班表<br/>src/data/schedule.ts（38 班 · ¥0）"]
    CheckForce -->|"是（force=1）"| CheckKey{"已配置 VARIFLIGHT_API_KEY？"}
    CheckKey -->|"否"| ErrNoKey["拒绝请求并提示配置 .env.local"]
    CheckKey -->|"是"| FetchLive["并发调用 VariFlight MCP（14 干线，约 ¥7）<br/>去重写盘 .cache/variflight-sha-YYYY-MM-DD.json"]
```

核心工程保障机制：
1. **三级降级零门槛**：首次克隆仓库、未配置任何 API Key，或部署到无后端代理的静态托管（如 Cloudflare Pages）时，自动无缝加载 [data/sample-sha-flights.json](../data/sample-sha-flights.json)（777 班，含出港 390 / 进港 387、T1 全日韩港澳台 5 航点 `HND:8 / GMP:8 / TSA:8 / HKG:14 / MFM:10` 及 42 班 C919），真正实现 **¥0 开箱即用**。
2. **默认永久复用（¥0 扣费）**：只要 `.cache/` 或 `data/sample-sha-flights.json` 存在，无论刷新多少次页面、或跨天打开，服务端都不会发起任何计费请求。
3. **跨天自动对齐时钟**：[src/sim/flightSim.ts](../src/sim/flightSim.ts) 会将快照中航班时刻的 `HH:MM` 映射到当前上海日期，即便复用历史日期快照，仍可按当前真实时间准确推演对应时段的起降、滑行与登机。
4. **手动同步二次确认与单机缓存**：只有用户显式点击同步按钮并确认弹窗（`?force=1`）时才向飞常准发请求；单机尾号实时定位 `/api/variflight/location` 配备 30 秒内存缓存与 200 条容量淘汰（`pruneLocationCache`），防止重复点查浪费额度或内存泄漏。

---

## 三、离线数据采集与清洗脚本使用指南（`scripts/` 复现教程）

仓库 [`scripts/`](../scripts/) 目录下提供 **4 个零第三方依赖的纯 Node.js ESM（`.mjs`）脚本**（需 Node.js 18+，推荐 Node.js 22），可完整复现 TinySHA 的全部静态数据资产，也可直接修改地理范围用于复刻其他机场或综合枢纽。

### 3.1 `scripts/fetch-osm-hub.mjs` — 枢纽核心几何底图采集

- **脚本路径**：[scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)
- **用途**：从 OpenStreetMap 抓取并清洗机场航站楼、塔台、机库、FBO、高铁站房与站台雨棚、机坪、滑行道、跑道、真实停机位及引导线、高铁站场轨线与换乘 POI。
- **输入 / 输出**：
  - 实时输入：OpenStreetMap Overpass API（或官方 OSM API 0.6 `/map`）
  - 离线兜底输入（可选）：`src/data/osm-airport-buildings.json` 或已有 `src/data/osm-hub-geometry.json`
  - 输出文件：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)（约 100.5 KB）
- **运行命令**：
  ```bash
  node scripts/fetch-osm-hub.mjs
  ```
- **关键地理与投影参数**（脚本顶部第 23–33 行）：
  - **全局抓取 `BBOX`**：`{ south: 31.168, west: 121.298, north: 31.226, east: 121.362 }`
  - **精细子区域裁剪盒**：
    - `CORE`（建筑核心过滤盒）：`31.180–31.216° N, 121.309–121.350° E`
    - `CANOPY_BOX`（高铁站台雨棚）：`31.186–31.202° N, 121.310–121.319° E`
    - `RAIL_BOX`（高铁轨线裁剪）：`31.170–31.224° N, 121.300–121.324° E`
    - `AIRFIELD_BOX`（跑道/滑行道裁剪）：`31.176–31.216° N, 121.320–121.350° E`
  - **ARP 基准点与本地米制投影常数**（须与 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 严格一致）：
    - `ARP_LAT = 31.198`，`ARP_LON = 121.334`
    - `METERS_PER_DEG_LAT = 111132`，`METERS_PER_DEG_LON = 95120`
- **容错、几何清洗与去重逻辑**：
  1. **三级源容错**：依次轮询 3 个 Overpass 镜像（`overpass.kumi.systems` → `overpass.private.coffee` → `overpass-api.de`，单次超时 120 秒）→ 全部不可用时降级到官方 OSM API 0.6 `/map` XML 端点（超时 180 秒，内置正则解析器 `parseOsmXml`）→ 断网时降级至本地已有文件。
  2. **多边形环拼接与孔洞保留**：`joinRings` 将 `relation` 的多段 `outer`/`inner` way 自动首尾相接，保留航站楼天井等镂空 `holes`，按面积 `120–400,000 m²` 过滤杂建筑。
  3. **裁剪与米制 Douglas-Peucker 抽稀**：用 Liang-Barsky 算法（`clipPolylineToBox`）裁断超出边界的铁路与滑行道；在米制空间执行 `simplifyDP` 抽稀（跑道 `1.0 m`、建筑/引导线 `1.5 m`、机坪/滑行道 `2.0 m`、铁路 `3.0 m`），坐标保留 6 位小数。
  4. **停机位与登机口绑定**：`collectStands` 匹配 OSM `aeroway=parking_position` 节点与引导线，自动反转引导线使其终点指向机头 `nose`，并显式映射 T2 廊桥（45 个）、T1 国际/国内廊桥（13 个）与远机位/FBO（12 个）共 **70 个停机位**（缺失节点如 247/249 号位基于登机口节点自动偏移补齐）。

### 3.2 `scripts/fetch-osm-roads.mjs` — 立体路网抓取与图论公交走廊路由

- **脚本路径**：[scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs)
- **用途**：抓取枢纽周边多级高架、高速、立交匝道与城市地面道路，构建带单双行和图层高度的有向拓扑路网图，使用 Dijkstra 最短路自动规划 6 条真实公交走廊、18 条连续车流路径、路名标注与信号灯路口。
- **输入 / 输出**：
  - 依赖输入：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)（读取 `transitPois` 中的东/西公交中心与 T1 公交站起讫坐标）
  - 输出文件：[src/data/osm-roads.json](../src/data/osm-roads.json)（约 210.9 KB）
- **运行命令**（需先完成 `fetch-osm-hub.mjs`）：
  ```bash
  node scripts/fetch-osm-roads.mjs
  ```
- **关键参数与容错机制**（脚本第 19–40 行）：
  - **路网 `ROAD_BOX`**：`{ south: 31.174, west: 121.298, north: 31.222, east: 121.358 }`
  - **路名标注 `CORE_BOX`**：`{ south: 31.182, west: 121.304, north: 31.214, east: 121.352 }`
  - **4 镜像 Overpass 轮询**（单次超时 75 秒）：`maps.mail.ru` → `overpass-api.de` → `overpass.osm.ch` → `overpass.kumi.systems`。
  - **立体分层与道路分级**：按 `highway` 分为 `motorway`/`trunk`/`ramp`/`primary`/`secondary`/`tertiary`/`service`，按 `tunnel`/`layer`/`bridge` 判定层级 `-1`（隧道）、`0`（地面）、`1`（高架）、`2`（双层立交），自动剔除穿越机场跑道下方的深埋隧道与短无名支路；高速/高架/匝道抽稀容差 `2.0 m`，普通道路 `3.0 m`，坐标保留 5 位小数。
  - **拓扑建图与寻路去断**：使用 3 m 空间哈希桶自动吸附 `≤ 2.5 m` 的相邻断点，借助二叉最小堆 `MinHeap` 实现带惩罚权重（优先地面、避隧道、单行失败时允许 `3.5×` 惩罚兜底）的 Dijkstra 路由，生成 `busCorridors`（6 条）与 `trafficRoutes`（20 条预设规范中成功贯通 18 条）；路名标注按优先级排布并保证彼此间距 `≥ 340 m`，信号灯路口选点保证间距 `≥ 280 m`（最多 6 处）。

### 3.3 `scripts/extract-aoh-lite.mjs` — 虹桥站高铁轻量时刻表清洗与跨线去重

- **脚本路径**：[scripts/extract-aoh-lite.mjs](../scripts/extract-aoh-lite.mjs)
- **用途**：从兄弟项目 TinyAOH 的全量虹桥站铁路数据集中提取 TinySHA 专用的轻量时刻表，合并跨线双车次并保留最优 `rail.re` 动车组车型与车号。
- **输入 / 输出**：
  - 输入文件：`../tinyaoh/data/sample-aoh-trains.json`（位于当前仓库同级目录 `../tinyaoh/`；若路径不同可调整脚本第 15 行 `IN_PATH`）
  - 输出文件：[data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)（177.0 KB，620 趟车次）
- **运行命令**：
  ```bash
  node scripts/extract-aoh-lite.mjs
  ```
- **去重、跨线合并与字段精简逻辑**：
  1. **跨线车次分组**：优先按 `trainNo12306` 唯一内部编号分组；无该字段时回退到 `startStation|endStation|role|aohArriveMin|aohDepartMin|prevStation|nextStation` 复合键。
  2. **双车次自然合并**：将同组拆分的跨线车次（如 `G102` 与 `G103`）经 `compareTrainCodes` 按字母+数字自然排序，合并为 `G102/G103`（仓库样本中合并了 **276 趟**跨线双车次）。
  3. **动车组信息打分优选（`scoreRawTrain`）**：`emuSource === 'rail.re'`（+100 分）> 含实测车号 `emuNos`（+50 分）> 16 节长编组（+10 分）> 车次匹配 `trainNo12306`（+5 分）；若主记录缺车号则从同组其他记录回填。
  4. **输出精简字段**（对应 [src/data/hsrTrains.ts](../src/data/hsrTrains.ts) 的 `AohTrainLite`）：仅保留 `trainCode`、`trainClass`、`startStation`、`endStation`、`role`、`aohArriveMin`、`aohDepartMin`、`yard`、`track`、`gate`、`emuModel`、`carCount`、`emuNos` 及虹桥前后相邻站 `prevStation`/`nextStation`，裁掉冗长的全线经停表，使体积控制在 177 KB。

### 3.4 `scripts/enrichShaSnapshot.mjs` — 飞常准全天全景航班样本扩充

- **脚本路径**：[scripts/enrichShaSnapshot.mjs](../scripts/enrichShaSnapshot.mjs)
- **用途**：在已有 14 条核心干线快照基础上，通过 VariFlight MCP 批量拉取其余 **70 条航段**，构建覆盖虹桥全天进出港、T1 国际/港澳台航点与国内主要干线的教学全景静态样本。
- **输入 / 输出**：
  - 凭据输入：环境变量 `VARIFLIGHT_API_KEY` 或仓库根目录 `.env.local`（模板见 [.env.example](../.env.example)）
  - 基准快照输入：`.cache/variflight-sha-2026-12-06.json`（运行前需先在应用中完成一次核心 14 干线同步，或按需修改脚本第 282 行目标日期文件名）
  - 同步输出：更新上述 `.cache/variflight-sha-*.json` 并写入 [data/sample-sha-flights.json](../data/sample-sha-flights.json)（777 班，684.6 KB）
- **运行命令**：
  ```bash
  # 请先在 .env.local 配置 VARIFLIGHT_API_KEY
  # ⚠️ 注意：本脚本将发起 70 次 searchFlightsByDepArr 调用，按实测约消耗 ¥35 额度
  node scripts/enrichShaSnapshot.mjs
  ```
- **关键工程特性**：
  - **航段互斥校验**：内置 `ALREADY_FETCHED`（14 条）与新增 `CORRIDORS`（6 条核心补齐进港 + 3 个 T1 国际/地区双向 `GMP/TSA/MFM` + 29 个国内主要城市双向 = 70 条）严格防重，总计覆盖 **84 条单向航段 / 40 个通航机场**。
  - **5 并发分批 & 配额熔断**：每批 5 条航段（共 14 批，单请求 14 秒超时）；若上游返回 `余额` / `quota` / `insufficient` / `credit` / `402` / `403` 立即置 `abortedForQuota = true` 熔断停止，并保存已成功拉取的全部数据。
  - **无 `eval` 安全解析与数据标准化**：内置递归下降 `parsePythonLiteral` 解析飞常准 MCP 返回的 Python 字典字符串；过滤代码共享（`ShareFlag === '1'`）；按 `direction:flightNumber:planTime` 键去重；将注册号规范化为 `B-XXXX` 格式；并自动在 `data/sample-sha-flights.json` 顶部写入非商业教学声明 `notice`。

### 3.5 想复刻其他机场 / 枢纽？改参速查清单

如果想基于 TinySHA 制作自己的 **TinyPEK（北京首都） / TinyCAN（广州白云） / TinyCTU（成都双流/天府）**，按以下 4 步修改即可直接重跑管线：

1. **确定新机场的 ARP 与米制换算系数**：
   - 查出目标机场基准点 `(ARP_LAT, ARP_LON)`，计算当地经度米数：
     `METERS_PER_DEG_LON = Math.round(111320 * Math.cos(ARP_LAT * Math.PI / 180))`（`METERS_PER_DEG_LAT` 保持 `111132`）。
   - 同步修改 [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)、[scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 与 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中的这 4 个常量。
2. **重设地理抓取 `BBOX` 与子区域裁剪盒**：
   - 在 [fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 中更新 `BBOX`、`CORE`、`AIRFIELD_BOX`（以及高铁站/航站楼的 `NAME_RE`、`DEFAULT_TRANSIT_POIS` 和 `collectStands` 的停机位编号规则），同步更新 `OVERPASS_QUERY` 字符串里的经纬度坐标。
   - 在 [fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 中更新 `ROAD_BOX`、`CORE_BOX`、`OVERPASS_QUERY`、公交走廊目标点 `busSpecs`、高架车流 `routeSpecs` 与优先路名 `priorityNames`。
   - 依次执行 `node scripts/fetch-osm-hub.mjs && node scripts/fetch-osm-roads.mjs`。
3. **切换气象 ICAO 与航班航段**：
   - 将 [vite.config.ts](../vite.config.ts)、[functions/api/metar.ts](../functions/api/metar.ts) 和 [src/data/metar.ts](../src/data/metar.ts) 中的 `ZSSS` 替换为目标机场四字码（如 `ZBAA` / `ZGGG`）。
   - 将 [server/variflightProxy.ts](../server/variflightProxy.ts) 中的 `SHA_CORRIDORS`（及 [enrichShaSnapshot.mjs](../scripts/enrichShaSnapshot.mjs) 中的 `CORRIDORS`）替换为目标机场 IATA 三字码与主要通航航点。
4. **替换地面交通班表**：
   - 按目标枢纽实际情况更新 [src/data/metroSchedule.ts](../src/data/metroSchedule.ts)、[src/data/busSchedule.ts](../src/data/busSchedule.ts) 及高铁时刻表（若为纯机场则可清空或关闭高铁图层）。

---

## 四、数据脱敏、开源署名与合规红线

### 4.1 中国大陆航空无线电（VHF ATC）与 ADS-B 合规红线（务必遵守）

1. **严禁向境外平台回传或公网转发 ADS-B 信号**：个人出于无线电与航空爱好在本地被动接收 1090 MHz ADS-B 信号时，**绝对不要**架设任何指向境外众包平台（Flightradar24、FlightAware、adsb.fi、OpenSky 等）的 Feeder 转发站，也不要在公网服务器上对外公开实时空域轨迹接口。
   - 本项目在 [vite.config.ts](../vite.config.ts) 的 `/api/readsb` 代理中已在代码层强制实施 **SSRF 与局域网白名单拦截**（仅允许 `http://` 协议访问 `localhost`、`127.0.0.1`、`::1` 及 RFC1918 内网段 `192.168.x.x` / `10.x.x.x` / `172.16–31.x.x`），严防将本地接收器暴露为公网代理。
2. **严禁采集、录制与公开发布航空无线电指挥通话（ATC）**：中国大陆法律法规严禁擅自监听、录制并在互联网公开发布民航陆空通话。TinySHA 全程不包含任何真实电台音频流，所有塔台调度展示均由**本地仿真事件日志 + 程序化 Web Audio API 合成环境声景**驱动。
3. **公开演示与教学最佳实践**：面向公网部署或课堂分发时，应优先采用**历史静态脱敏时刻表 + 公开航空气象 METAR + 公开轨道/公交/铁路静态信息**驱动仿真，不暴露任何实时敏感航空信号与付费密钥。

### 4.2 OpenStreetMap（ODbL 1.0）地理数据署名要求

- 本项目仓库内的 [src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json) 与 [src/data/osm-roads.json](../src/data/osm-roads.json) 均提取并衍生自 OpenStreetMap 地图数据，遵循 **Open Database License 1.0（ODbL 1.0）** 许可协议（独立于项目源码的 [MIT License](../LICENSE)）。
- **必须保留署名**：任何基于本项目二次开发、展示或再分发上述地理 JSON 数据的站点与文档，均须在页面或文档显眼位置保留 `© OpenStreetMap contributors`（ODbL 1.0）署名，且对 OSM 衍生数据库所做的公开修改须以相同 ODbL 协议共享（Share-Alike）。
- **礼貌抓取原则**：切勿在浏览器前端运行时直接高频请求公共 Overpass API；必须通过离线脚本一次抓取、本地裁剪抽稀后作为静态资产分发，并在脚本请求头中保留可识别的 `User-Agent`。

### 4.3 教学样本快照与 API 密钥安全声明

1. **教学快照禁止商用再分发**：
   - [data/sample-sha-flights.json](../data/sample-sha-flights.json)（内置 `notice` 字段声明）与 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json) 均为历史单日静态快照（`2026-12-06`），**仅供课堂教学、个人编程学习与离线仿真实验使用**，严禁用于任何商业再分发、转售、数据二次售卖，亦不得作为真实出行航班或铁路票务查询依据。
2. **密钥隔离与防泄露**：
   - 个人申请的 `VARIFLIGHT_API_KEY` 与 Flightradar24 Token 仅应写入本地 `.env.local`（已被 `.gitignore` 忽略，格式见 [.env.example](../.env.example)），**绝不可硬编码进源码或提交到 Git 仓库**。
   - 在浏览器数据源面板中临时填写的密钥在 [src/data/liveSources.ts](../src/data/liveSources.ts) 中仅存入 `sessionStorage`（关闭标签页即清除，不落盘 `localStorage`），且生产环境静态部署（如 Cloudflare Pages）默认不开放计费型代理接口，仅放行免费的 `/api/metar`，从架构上杜绝额度盗刷。
