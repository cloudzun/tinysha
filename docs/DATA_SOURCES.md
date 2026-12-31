# TinySHA 全量数据来源、采集管线、成本与合规指南

制作微缩综合交通枢纽（如 Tiny SFO / TinySHA）最大的工程门槛往往不是前端渲染，而是**多模态真数据怎么来、如何低成本稳定复用、如何实现每日自动化刷新与个人数据融合，以及如何严守法规与开源许可边界**。

本文档完整记录 TinySHA（上海虹桥国际机场 `ZSSS/SHA` + 上海虹桥火车站 `AOH` + 轨交/市域铁 + 35 条枢纽在运公交与长三角快巴 + 周边立体路网）全部 **6 大模态** 的数据来源、字段结构、省额度降级策略、[`scripts/`](../scripts/) 全部 **7 个采集/清洗/合并/刷新脚本** 与 GitHub Actions 定时工作流，以及合规红线。架构层与渲染层解析可配合阅读 [ARCHITECTURE.md](./ARCHITECTURE.md)。

---

## 一、全枢纽 6 大模态数据源总览

TinySHA 将民航、气象、高铁、轨道交通、枢纽公交与真实 OpenStreetMap 地理底图统一到同一个米制枢纽世界（原点为虹桥机场基准点 ARP `31.1980° N, 121.3340° E`）。全量数据资产总览如下：

| 模态 | 数据文件 / 接口 | 数据规模（仓库实测） | 数据来源 | 更新策略 | 费用 | 许可 / 使用约束 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. 航空气象** | `/api/metar`<br/>[vite.config.ts](../vite.config.ts)（开发）<br/>[functions/api/metar.ts](../functions/api/metar.ts)（生产）<br/>[src/data/metar.ts](../src/data/metar.ts) | 实时 `ZSSS` METAR 报文（含风向/风速/温露/能见度/修正海压/云况 + 1 份 CAVOK 兜底报文） | 美国国家气象局公开接口 `aviationweather.gov`（`/api/data/metar?ids=ZSSS&format=json`） | 纯实时拉取与风向自动判定跑道流向；开发 BFF 5 分钟内存缓存（30 次/分限流），Cloudflare Pages 边缘缓存 `s-maxage=300`；超时 5 秒自动降级至内置兜底报文 | **¥0**（免费免 Key） | 美国联邦政府公开气象数据（Public Domain） |
| **2. 航空班表与实况** | [data/sample-sha-flights.json](../data/sample-sha-flights.json)<br/>[server/variflightProxy.ts](../server/variflightProxy.ts)<br/>[src/data/liveSources.ts](../src/data/liveSources.ts)<br/>[src/data/variflight.ts](../src/data/variflight.ts)<br/>[src/data/provider.ts](../src/data/provider.ts)<br/>[src/data/schedule.ts](../src/data/schedule.ts) | • 全景快照：**853 班**（760.4 KB，出港 429 / 进港 424；T1 169 / T2 684；覆盖 **42 个通航机场**含新增 **大理 `DLU`**、**柳州 `LZH`**；**44 班 C919**；融合 `flight-records.csv` 的 252 条 / 去重 **173 个**个人飞行足迹航班）<br/>• 离线兜底：**38 班**（`HONGQIAO_SCHEDULE`，含彩绘机与 FBO 公务机）<br/>• ADS-B 示例：**6 架**（`SAMPLE_READSB_SNAPSHOT`） | • 飞友 AI 开放平台 VariFlight MCP（历史快照 + 手动同步 + 单机 GPS）<br/>• 个人飞行记录 CSV 合并（[mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs)）<br/>• Flightradar24 API（可选）<br/>• 本地 RTL-SDR `readsb`/`dump1090`（可选） | **策略 B 三级降级**：`.cache/` 个人缓存 → `data/sample-sha-flights.json` 永久复用 → 内置 38 班兜底；手动同步需二次确认；单机 GPS 30 秒内存缓存（上限 200 条） | 默认 **¥0**；手动同步核心 14 航段约 **¥7/次**；FR24 需自备付费 Token | 静态教学样本仅限教学与离线学习，**禁止商用再分发**；实时接口遵循各自平台条款 |
| **3. 虹桥站高铁时刻表** | [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)<br/>[src/data/hsrTrains.ts](../src/data/hsrTrains.ts)<br/>[.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) | • 当日开行样本：**773 趟**去重跨线车次（513.7 KB，最新刷新日期 `2026-12-31`，已适配 2026-12-28 调图与 `G/T/K/C` 新编排：`G` 325 / `T` 334 / `K` 107 / `C` 7）：始发 293 / 终到 291 / 经停 189；高速场 377 / 综合场 396；8 编组 600 / 16 编组 173；跨线双车次 370 趟；实配 `emuNos` 真实复兴号/和谐号车号 **360 趟**<br/>• 内置兜底：**12 趟**（`FALLBACK_AOH_TRAINS`） | 12306 公开接口（`kyfw.12306.cn` 动态 `leftTicket` 20 通道走廊 + `search.12306.cn` 自适应 `G/T/K/D/C/S` 前缀全量发现 + `queryTrainInfo` 停站核验）+ `api.rail.re` 动车组实配车组号 | 由 [refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs) 与 GitHub Actions 每天北京时间 `04:30` 零种子自动刷新并提交推送（带 `< 300` 趟安全熔断与 `--strict` 告警）；前端运行期懒加载 | **¥0** | 公开时刻表衍生静态快照，仅限教学与非商业展示 |
| **4. 轨道交通与市域机场线** | [src/data/metroSchedule.ts](../src/data/metroSchedule.ts)<br/>[src/sim/transitSim.ts](../src/sim/transitSim.ts)<br/>[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) | **4 条线路**（地铁 2 / 10 / 17 号线 + 市域机场线），**3 座枢纽站**（虹桥火车站 / 虹桥 2 号航站楼 / 虹桥 1 号航站楼），**14 个方向站台服务条目**（`METRO_SERVICES`） | 上海申通地铁 & 上海申铁公开首末班时刻表（含 2 号线西延伸蟠祥路·国家会计学院、市域机场线 2026-04-01 新版运行图）、高峰/平峰行车间隔与车辆编组规格 | 随代码内置；运行时按当前上海时间（UTC+8）动态推算首末班状态、下一班倒计时与在线运行列车位置 | **¥0** | 公开公共交通运营信息；代码遵循 [LICENSE](../LICENSE)（MIT） |
| **5. 枢纽公交与长三角快巴** | [src/data/busSchedule.ts](../src/data/busSchedule.ts)<br/>[src/sim/transitSim.ts](../src/sim/transitSim.ts) | **35 条在运真实线路**（`HONGQIAO_BUS_ROUTES`）：东交通中心 `EAST_HUB` **9 条**（原机场一线已于 2025-11-15 停运）、西交通中心 `WEST_HUB` **20 条**（含虹桥客运西站长三角快巴）、T1 公交站 `T1_STOP` **6 条** | 虹桥枢纽东/西交通中心、虹桥客运西站及 T1 公交站公开线路、站台车道、票价与首末班表 | 随代码内置；运行时按上海时间自动切换日间线与跨零点夜宵线；路面同屏优雅控流 `≤ 16` 辆（`MAX_ACTIVE_BUS_TRIPS = 16`），大屏与站点时刻表展示全部 35 条 | **¥0** | 公开公共交通运营信息；代码遵循 [LICENSE](../LICENSE)（MIT） |
| **6. 真实地理矢量底图** | • 核心枢纽：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)<br/>• 周边路网：[src/data/osm-roads.json](../src/data/osm-roads.json)<br/>• 投影加载：[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) | • 枢纽底图（100.5 KB）：**31 栋建筑**、**4 块机坪**、**301 条滑行道**、**2 条跑道**、**260 条铁路线**、**70 个真实停机位与引导线**、**6 处枢纽站点 POI**<br/>• 立体路网（210.9 KB）：**1,318 条多级道路**（含 424 条高架/立交）、**6 条公交走廊**、**18 条连续车流路径**、**18 处路名标注**、**6 处信号灯路口** | OpenStreetMap（通过 Overpass API 多镜像 + OSM API 0.6 `/map` 备用） | 离线脚本 [fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 与 [fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 一次抓取、裁剪抽稀后入库；`osm-roads.json` 前端懒加载以降低首屏体积 | **¥0** | **ODbL 1.0**（须保留 `© OpenStreetMap contributors` 署名） |

### 1.1 各非航模态核心参数明细

#### 航空气象解析细节（[src/data/metar.ts](../src/data/metar.ts)）
- **风向自动判定跑道运行流向**：`computeFlowFromWind(wdir)` 当实况风向在 `90° < wdir < 270°`（偏南风）时自动启用向南起降 `SOUTH_18`（`18R 起 / 18L 落`），其余情况自动启用向北起降 `NORTH_36`（`36L 起 / 36R 落`）。
- **防误报趋势组截断**：`parseCondition(rawOb, cover)` 会先截断 `BECMG` / `TEMPO` / `NOSIG` / `RMK` 之后的趋势/备注字段，仅根据当前实况观测正文判定 `STORM` / `RAIN` / `MIST` / `CLOUDY` / `CLEAR`，避免晴天因预报趋势含 `TSRA` 而误渲染为雷暴。

#### 轨道交通与市域机场线运营参数（[src/data/metroSchedule.ts](../src/data/metroSchedule.ts) & [src/sim/transitSim.ts](../src/sim/transitSim.ts)）

| 线路 ID | 线路名称 | 覆盖枢纽站 | 车辆编组（`transitSim.ts`） | 典型首末班（常规运行图） | 发车间隔（早/晚高峰 · 平峰 · 夜间） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `line2` | 轨道交通 2 号线 | 虹桥火车站、虹桥 2 号航站楼 | 8 节 A 型地铁 | `05:31–22:03`（往浦东）/ `06:07–24:00`（往蟠祥路·国家会计学院） | 3 分 · 5 分 · 8 分 |
| `line10` | 轨道交通 10 号线 | 虹桥火车站、虹桥 2 号航站楼、虹桥 1 号航站楼 | 6 节 A 型全自动无人驾驶 | `05:55–22:00`（往基隆路）/ `06:15–23:25`（往虹桥火车站） | 3 分 · 5 分 · 8 分 |
| `line17` | 轨道交通 17 号线 | 虹桥火车站 | 6 节 A 型地铁 | `06:00–23:00`（往东方绿舟/西岑）/ `06:15–23:15`（终到清客） | 4 分 · 7 分 · 7 分 |
| `airport-link` | 市域机场线 | 虹桥 2 号航站楼 | 4 节市域 C 型动车组（160 km/h） | `05:45–22:00`（往浦东 1 号 2 号航站楼）/ `06:40–22:55`（浦东来车终到） | 全日固定 15 分 |

> 高峰时段定义为早高峰 `07:30–09:30`、晚高峰 `17:00–19:30`，夜间低谷为 `21:30–06:00`。

#### 35 条枢纽公交与长三角快巴完整清单（[src/data/busSchedule.ts](../src/data/busSchedule.ts)）

为避免 35 条线路同时发车造成画布路面拥挤，[src/data/busSchedule.ts](../src/data/busSchedule.ts) 在 `getActiveBusScheduledTrips()` 中内置了 **`MAX_ACTIVE_BUS_TRIPS = 16` 的同屏优雅控流机制**，并按 `EAST_HUB: 4 / WEST_HUB: 7 / T1_STOP: 3` 保障三大交通场站始终均衡活跃；而在枢纽大屏与地图站点时刻表中则会完整展示全部 **35 条** 线路的实时倒计时与发车状态（原东交通中心 `机场一线` 已于 2025-11-15 正式停运，两场日间直连由市域机场线与 2 号线承接，夜间保留 `守航夜宵线`）：

| 枢纽场站 ID | 场站名称 | 线路数量 | 全部线路清单 | 对应 OSM 公交走廊 |
| :--- | :--- | :---: | :--- | :--- |
| `EAST_HUB` | 虹桥东交通中心（T2） | **9 条** | 虹桥枢纽 4 路、虹桥枢纽 9 路、**316 路(夜宵)**、**320 路(夜宵)**、**守航夜宵线**、**71 路 T2 线**（中运量外滩）、**941 路**、**T1-T2 免费摆渡车**、**机场环一线** | `EAST_HUB_N` / `EAST_HUB_S` |
| `WEST_HUB` | 虹桥西交通中心（火车站 / 客运西站） | **20 条** | 虹桥枢纽 1 / 5 / 6 / 7 / 8 / 10 路、173 路、189 路区间、虹桥商务区 1 路、**835 路**、**闵行 23 路**、**320 路(夜宵·西中心)**、**虹桥商务区 2 路**、**虹练定班线**、**虹南快线**、**嘉虹线**、**示范区 1 路/毗邻快线**，以及虹桥客运西站 **长途快巴 · 苏州线**、**杭州线**、**无锡/南通线** | `WEST_HUB_N` / `WEST_HUB_S` |
| `T1_STOP` | T1 航站楼公交站 | **6 条** | 807 路、941 路(T1 经停)、1207 路、**806 路**、**T1-T2 免费摆渡车(T1 始发)**、**91 路 / 196 路(空港一路接驳)** | `T1_STOP_N` / `T1_STOP_S` |

#### 真实 OSM 矢量底图要素细分

- **[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)**（100.5 KB）：
  - **31 栋建筑**：航站楼 `terminal` 2、火车站 `station` 1、高铁站台雨棚 `canopy` 18、交通中心 `hub` 1、机库 `hangar` 4、长途客运站 `bus_station` 1、公务机楼 `fbo` 2、塔台 `tower` 2。
  - **飞行区设施**：机坪 `aprons` 4 块、滑行道 `taxiways` 301 条、跑道 `runways` 2 条、真实停机位 `stands` **70 个**（T2 廊桥 45、T1 廊桥 13、T2 远机位 4、T1 远机位 4、FBO 4，含机头坐标与入位引导线）。
  - **铁路与站点**：铁路线 `railLines` **260 条**（正线 `hsr_main` 103、车场/联络线 `hsr_yard` 120、站台股道 `hsr_platform` 37）及 6 组交通枢纽 `transitPois`。
- **[src/data/osm-roads.json](../src/data/osm-roads.json)**（210.9 KB）：
  - **1,318 条道路**（高架/桥梁 `layer >= 1` 占 424 条）：高速 `motorway` 37、快速路/高架 `trunk` 93、立交匝道 `ramp` 251、主干道 `primary` 234、次干道 `secondary` 455、支路 `tertiary` 248。
  - **路由与装饰层**：6 条公交走廊 `busCorridors`、18 条连续命名车流线 `trafficRoutes`、18 处核心路名 `labels`、6 处地面主要路口 `signals`。

---

## 二、航空数据源实测对比与「策略 B（永久本地快照 + 三级降级）」

### 2.1 各航空数据源实测对比（以虹桥 `ZSSS` / `SHA` 为例）

| 数据源 | 覆盖数据 | 虹桥实测可用性 | 费用 / 配额 | BFF 代理与限流 | 适用场景 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **`aviationweather.gov` METAR** | 机场实时风向风速、温度、露点、能见度、气压与天气现象 | ✅ 直通可用 | 免费免 Key | `/api/metar`（30 次/分，5 分钟缓存） | 实时气象渲染、风向自动切换跑道起降方向 |
| **本地全景航班快照（853 班）** | 单日全景航班号、机尾号、登机口、机位、值机岛、延误、42 个通航机场（含大理 `DLU` / 柳州 `LZH`）、44 班 C919 及 173 班个人飞行足迹 | ✅ 100% 可用 | **¥0**（随仓库分发） | `/api/variflight/sha` 或静态 `./data/sample-sha-flights.json` | 零门槛课堂教学、离线观景、Cloudflare Pages 静态部署 |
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
    P2 -->|"命中（默认开箱体验）"| UseSample["加载 853 班单日全景样本快照<br/>含 173 班个人飞行足迹 · ¥0 免 Key"]
    P2 -->|"缺失或手动切为 sim 模式"| P3["优先级 3：回退内置离线仿真班表<br/>src/data/schedule.ts（38 班 · ¥0）"]
    CheckForce -->|"是（force=1）"| CheckKey{"已配置 VARIFLIGHT_API_KEY？"}
    CheckKey -->|"否"| ErrNoKey["拒绝请求并提示配置 .env.local"]
    CheckKey -->|"是"| FetchLive["并发调用 VariFlight MCP（14 干线，约 ¥7）<br/>去重写盘 .cache/variflight-sha-YYYY-MM-DD.json"]
```

核心工程保障机制：
1. **三级降级零门槛**：首次克隆仓库、未配置任何 API Key，或部署到无后端代理的静态托管（如 Cloudflare Pages）时，自动无缝加载 [data/sample-sha-flights.json](../data/sample-sha-flights.json)（**853 班**，含出港 429 / 进港 424、42 个通航机场、T1 日韩港澳台 5 航点、44 班 C919 及 173 班个人飞行足迹），真正实现 **¥0 开箱即看**。
2. **默认永久复用（¥0 扣费）**：只要 `.cache/` 或 `data/sample-sha-flights.json` 存在，无论刷新多少次页面、或跨天打开，服务端都不会发起任何计费请求。
3. **跨天自动对齐时钟**：[src/sim/flightSim.ts](../src/sim/flightSim.ts) 会将快照中航班时刻的 `HH:MM` 映射到当前上海日期，即便复用历史日期快照，仍可按当前真实时间准确推演对应时段的起降、滑行与停靠。
4. **手动同步二次确认与单机缓存**：只有用户显式点击同步按钮并确认弹窗（`?force=1`）时才向飞常准发请求；单机尾号实时定位 `/api/variflight/location` 配备 30 秒内存缓存与 200 条容量淘汰（`pruneLocationCache`），防止重复点查浪费额度或内存泄漏。

---

## 三、数据采集、刷新与个人合并脚本使用指南（`scripts/` 全部 7 个脚本）

仓库 [`scripts/`](../scripts/) 目录下提供 **7 个零第三方依赖的纯 Node.js ESM（`.mjs`）脚本**（需 Node.js 18+，推荐 Node.js 22），完整覆盖 OSM 矢量底图抓取、12306 每日高铁刷新、离线高铁提炼、AirLabs + 离线航空器库航班聚合刷新、飞常准航班样本扩充与个人飞行记录 CSV 合并：

| 序号 | 脚本文件 | 用途 | 费用 / 触发方式 |
| :---: | :--- | :--- | :--- |
| 1 | [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) | 抓取并清洗枢纽航站楼、雨棚、滑行道、70 个停机位与铁路几何 | ¥0 · 离线手动 |
| 2 | [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) | 抓取多级城市路网并通过 Dijkstra 生成 6 条公交走廊与 18 条车流线 | ¥0 · 离线手动 |
| 3 | [scripts/refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs) | 直连 12306 + `api.rail.re` 零种子每日刷新虹桥站车次与动车组号 | ¥0 · 每日定时 / 手动 |
| 4 | [scripts/extract-aoh-lite.mjs](../scripts/extract-aoh-lite.mjs) | 离线备选：从兄弟项目全量高铁 JSON 提炼虹桥站轻量时刻表 | ¥0 · 离线手动 |
| 5 | [scripts/refresh-sha-flights.mjs](../scripts/refresh-sha-flights.mjs) | **新增**：AirLabs 免费 FIDS 聚合 + 现有快照合并 + OpenSky / `tar1090-db` / ADSBDB 离线机型与机龄补齐 | ¥0（免费 1,000 次/月）· 每日 2 次定时 / 手动 |
| 6 | [scripts/enrichShaSnapshot.mjs](../scripts/enrichShaSnapshot.mjs) | 通过 VariFlight MCP 批量拉取 70 条航段扩充全天全景航班样本 | 按次计费 · 离线手动 |
| 7 | [scripts/mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs) | 将个人历史飞行记录 CSV 合并进虹桥样本并标注「✦ 我飞过」足迹 | ¥0 · 离线手动 |

---

### 3.1 `scripts/fetch-osm-hub.mjs` — 枢纽核心几何底图采集

- **脚本路径**：[scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)
- **用途**：从 OpenStreetMap 抓取并清洗机场航站楼、塔台、机库、FBO、高铁站房与站台雨棚、机坪、滑行道、跑道、真实停机位及引导线、高铁站场轨线与枢纽站点 POI。
- **输入 / 输出**：
  - 实时输入：OpenStreetMap Overpass API（或官方 OSM API 0.6 `/map`）
  - 离线兜底输入（可选）：`src/data/osm-airport-buildings.json` 或已有 `src/data/osm-hub-geometry.json`
  - 输出文件：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)（约 100.5 KB）
- **运行命令**：
  ```bash
  node scripts/fetch-osm-hub.mjs
  ```
- **关键地理与投影参数**：
  - **全局抓取 `BBOX`**：`{ south: 31.168, west: 121.298, north: 31.226, east: 121.362 }`
  - **精细子区域裁剪盒**：`CORE`（建筑）、`CANOPY_BOX`（站台雨棚）、`RAIL_BOX`（高铁轨线）、`AIRFIELD_BOX`（跑道/滑行道）
  - **ARP 基准点与本地米制投影常数**（须与 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 严格一致）：`ARP_LAT = 31.198`，`ARP_LON = 121.334`，`METERS_PER_DEG_LAT = 111132`，`METERS_PER_DEG_LON = 95120`
- **容错、几何清洗与去重逻辑**：
  1. **三级源容错**：依次轮询 3 个 Overpass 镜像（单次超时 120 秒）→ 全部不可用时降级到官方 OSM API 0.6 `/map` XML 端点 → 断网时降级至本地已有文件。
  2. **多边形环拼接与孔洞保留**：`joinRings` 自动拼接 `outer`/`inner` 环并保留天井镂空 `holes`，按面积 `120–400,000 m²` 过滤杂建筑。
  3. **裁剪与米制 Douglas-Peucker 抽稀**：用 Liang-Barsky 算法裁断越界折线，在米制空间执行 `simplifyDP` 抽稀，坐标保留 6 位小数。
  4. **停机位与登机口绑定**：`collectStands` 匹配 OSM 停机位与引导线，显式映射 T2 廊桥（45）、T1 廊桥（13）与远机位/FBO（12）共 **70 个停机位**。

### 3.2 `scripts/fetch-osm-roads.mjs` — 立体路网抓取与图论公交走廊路由

- **脚本路径**：[scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs)
- **用途**：抓取枢纽周边多级高架、高速、立交匝道与城市地面道路，构建带单双行和图层高度的有向拓扑路网图，使用 Dijkstra 最短路自动规划 6 条真实公交走廊、18 条连续车流路径、路名标注与信号灯路口。
- **输入 / 输出**：
  - 依赖输入：[src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json)
  - 输出文件：[src/data/osm-roads.json](../src/data/osm-roads.json)（约 210.9 KB）
- **运行命令**（需先完成 `fetch-osm-hub.mjs`）：
  ```bash
  node scripts/fetch-osm-roads.mjs
  ```
- **关键工程特性**：4 镜像 Overpass 轮询、立体分层（`-1` 地道 / `0` 地面 / `1` 高架 / `2` 双层立交）、3 m 空间哈希桶自动吸附断点、二叉最小堆 Dijkstra 路由，生成 `busCorridors`（6 条）与 `trafficRoutes`（18 条）。

### 3.3 `scripts/refresh-aoh-12306.mjs` — 12306 每日自动刷新上海虹桥站班次与动车组号

- **脚本路径**：[scripts/refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs)
- **自动化工作流**：[.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml)
- **用途**：直接串联 12306 公开接口与 `api.rail.re`，采用**零种子双通道全量发现机制**自动拉取目标日期（默认当日北京时间）上海虹桥站（`AOH`）开行的全部图定与临客车次（全面兼容 2026 版《列车车次编排规定》的 `G/T/K/D/C/S` 字头），完成跨线双车次去重合并、历史股道/场别继承与真实复兴号/和谐号车组号补齐。
- **三段实时接口管线**：
  1. **零种子双通道车次发现**：
     - **通道 1A（走廊全量发现，覆盖经停/始发/终到）**：自动抓取 `kyfw.12306.cn/otn/leftTicket/init` 会话 Cookie 与动态 `CLeftTicketUrl`，遍历虹桥辐射的 **20 个骨干方向车站**（京沪/沪宁/沪苏通/沪昆/沪苏湖），按 `AOH` 精确站码过滤提取全部始发、终到及经停车次；
     - **通道 1B（自适应前缀兜底）**：对 `https://search.12306.cn/search/v1/train/search?keyword=<PREFIX>&date=<YYYYMMDD>` 执行 `G/T/K/D/C/S` 自适应 BFS 前缀细分（遇 200 条上限自动下钻），无须依赖历史种子即可补齐全部 `上海虹桥` 始发/终到车次（即使全国调图重编车次也不会断更）。
  2. **停站时刻核验**：`https://kyfw.12306.cn/otn/queryTrainInfo/query?leftTicketDTO.train_no=<TRAIN_NO>&leftTicketDTO.train_date=<YYYY-MM-DD>&rand_code=`（10 并发，提取上海虹桥到发时刻、角色 `ORIGINATING`/`TERMINATING`/`THROUGH` 与完整停站时刻表）
  3. **实配车组号补齐**：`https://api.rail.re/train/<CODE>`（3 并发 + 120 ms 礼貌间隔，3.5 秒超时；连续触发 15 次限流自动熔断退回历史种子车号，确保 120 天内新鲜实配车组号与 8/16 节编组精确推导）
- **运行命令与常用参数**：
  ```bash
  # 默认按当前上海日期全量刷新 data/sample-aoh-trains-lite.json
  node scripts/refresh-aoh-12306.mjs

  # 指定日期、跳过 rail.re 查车号、或仅小样本验证（受 <300 熔断保护不会覆写旧文件）
  node scripts/refresh-aoh-12306.mjs --date=2026-12-31
  node scripts/refresh-aoh-12306.mjs --skip-emu
  node scripts/refresh-aoh-12306.mjs --limit=20
  node scripts/refresh-aoh-12306.mjs --strict
  ```
- **可靠性与安全熔断保障**：
  - **IPv4 优先**：启用 `dns.setDefaultResultOrder('ipv4first')` 规避不可达 IPv6 CDN 边缘导致的 Happy Eyeballs 假死。
  - **`< 300` 趟安全熔断与 `--strict` 告警**：若本次成功提取的虹桥有效车次少于 `MIN_VALID_TRAINS = 300`，脚本自动熔断退出且**绝不覆写**仓库中现有的 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)；GitHub Actions 定时工作流默认启用 `--strict`，熔断时以非 0 退出码触发失败告警，避免静默断更。
  - **原子写盘**：先写入 `.tmp` 临时文件再 `fs.renameSync` 原子替换，防止中途崩溃破坏 JSON。
  - **GitHub Actions 每日定时刷新**：[.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) 通过 `cron: '30 20 * * *'`（每天 **北京时间 04:30**）在 `ubuntu-latest` + Node 22 上以 `--strict` 运行刷新脚本；若 `git diff` 检测到数据变更则自动以 `github-actions[bot]` 提交并推送至主分支，并支持在 GitHub Actions 页面通过 `workflow_dispatch` 手动指定 `date` 与 `skip_emu` 触发。
  - **实测产出**：`2026-12-31` 刷新产出 **773 趟**当日开行车次（513.7 KB，含 `G` 325 / `T` 334 / `K` 107 / `C` 7；跨线双车次 370 趟、含真实复兴号/和谐号车组号 **360 趟**、16 节长编组 173 趟）。

### 3.4 `scripts/extract-aoh-lite.mjs` — 离线高铁时刻表清洗与跨线去重（备选）

- **脚本路径**：[scripts/extract-aoh-lite.mjs](../scripts/extract-aoh-lite.mjs)
- **用途**：离线备选方案——当你本地已有兄弟项目全量虹桥站铁路数据集（`../tinyaoh/data/sample-aoh-trains.json`）时，可离线执行跨线双车次合并与 `scoreRawTrain` 车号优选，生成相同 Schema 的 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)。
- **运行命令**：
  ```bash
  node scripts/extract-aoh-lite.mjs
  ```

### 3.5 `scripts/refresh-sha-flights.mjs` — AirLabs 免费 FIDS 聚合与离线机型/机龄补齐

- **脚本路径**：[scripts/refresh-sha-flights.mjs](../scripts/refresh-sha-flights.mjs)
- **自动化工作流**：[.github/workflows/refresh-sha-flights.yml](../.github/workflows/refresh-sha-flights.yml)
- **用途**：以 **¥0 免费额度**（AirLabs 免费 1,000 次/月）按机场维度拉取上海虹桥（`SHA`）进出港时刻与机型，与现有 [data/sample-sha-flights.json](../data/sample-sha-flights.json) 智能合并，并通过 **OpenSky CSV + `tar1090-db`（Mictronics ODC-By 1.0）+ ADSBDB + ICAO Doc 8643** 五级免费管线离线补齐机型、完整型号与机龄。
- **三段混合管线**：
  1. **AirLabs FIDS 班表拉取（可选，需 `AIRLABS_API_KEY`）**：调用 `https://airlabs.co/api/v9/schedules?dep_iata=SHA` 与 `arr_iata=SHA`（仅 2 次请求/轮；可选 `--with-routes` 叠加 `/routes` +2 次请求补齐季节执飞机型），自动过滤代码共享航班（`cs_flight_iata` / `cs_airline_iata`）。
  2. **智能快照合并**：按 `direction:FLIGHT_NUMBER` 合并，刷新时刻、状态、登机口与机型变动（避免泛化 `A320` 覆盖已有细分 `A20N`），同时**无损保留**历史快照中的机尾号（`registration`）、机龄（`aircraftAge`）、停机位（`standGate`）、值机岛（`checkinTable`）、中文航司/机场名与个人飞行足迹（`myFlownCount` / `myLastFlownDate`）；AirLabs 约 10 小时滚动窗口外的旧航班自动保留并对齐日期前缀，配合 GitHub Actions 每日 **06:30 / 15:30 CST** 两轮刷新（4 次/天 ≈ **120 次/月**）即可覆盖全天 24 小时。
  3. **五级免费机型/机龄补齐（¥0 免付费 Key）**：
     - 快照内同机号复用记忆 → **OpenSky Aircraft Database CSV**（支持 `--opensky-csv=<path>` 或 `--fetch-opensky`，由 `built` / `firstflightdate` 精确推算 `aircraftAge`） → **`tar1090-db` Mictronics 离线 gzip CSV**（自动缓存至 `.cache/aircraft-db/`，实测命中虹桥 **345 / 376 = 91.8%** 注册号） → **ADSBDB 免费 API**（`api.adsbdb.com/v0/aircraft/<reg>` 按需低速补全） → 内置 **ICAO Doc 8643** 标准型号映射。
- **运行命令**：
  ```bash
  # 在 .env.local 配置 AIRLABS_API_KEY 后执行全量聚合 + 离线补齐（无 Key 时自动仅跑离线补齐）
  node scripts/refresh-sha-flights.mjs

  # 仅跑离线机型/机龄补齐（¥0 免任何 Key）
  node scripts/refresh-sha-flights.mjs --skip-airlabs --dry-run

  # 叠加 AirLabs /routes 与本地 OpenSky CSV 精确计算新交付机龄
  node scripts/refresh-sha-flights.mjs --with-routes --opensky-csv=/path/to/aircraft-database-complete.csv
  ```
- **GitHub Actions 启用方式**：在仓库 **Settings → Secrets and variables → Actions** 中添加 `AIRLABS_API_KEY` 后，[.github/workflows/refresh-sha-flights.yml](../.github/workflows/refresh-sha-flights.yml) 即会在每日 06:30 / 15:30 CST 自动拉取合并并提交；未配置 Secret 时定时任务静默跳过不报错。
- **离线航空器库署名**：`tar1090-db` 离线机型与注册号数据衍生自 Mictronics Aircraft Database（`https://www.mictronics.de/aircraft-database/`，Open Data Commons Attribution License v1.0，via `wiedehopf/tar1090-db`）；OpenSky 航空器库遵循 CC BY-SA。

### 3.6 `scripts/enrichShaSnapshot.mjs` — 飞常准全天全景航班样本扩充

- **脚本路径**：[scripts/enrichShaSnapshot.mjs](../scripts/enrichShaSnapshot.mjs)
- **用途**：在已有 14 条核心干线快照基础上，通过 VariFlight MCP 批量拉取其余 **70 条航段**（合计覆盖 84 条单向航段 / 40 个基础通航机场），构建覆盖虹桥全天进出港、T1 国际/港澳台航点与国内主要干线的静态基础样本。
- **运行命令**：
  ```bash
  # 请先在 .env.local 配置 VARIFLIGHT_API_KEY
  # ⚠️ 注意：本脚本将发起 70 次 searchFlightsByDepArr 调用，按实测约消耗 ¥35 额度
  node scripts/enrichShaSnapshot.mjs
  ```
- **关键工程特性**：航段互斥防重、5 并发分批与配额熔断（遇 `余额` / `quota` / `402` / `403` 自动保存已拉取数据并中止）、无 `eval` 递归下降 `parsePythonLiteral` 解析、过滤代码共享（`ShareFlag === '1'`）与注册号规范化。

### 3.7 `scripts/mergeFlightRecords.mjs` — 个人历史飞行记录 CSV 合并与足迹标注

- **脚本路径**：[scripts/mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs)
- **用途**：将个人导出的历史飞行记录 CSV（如航旅纵横 / 飞常准导出格式）合并进 [data/sample-sha-flights.json](../data/sample-sha-flights.json)，为自己曾经乘坐过的虹桥进出港航班打上 `myFlownCount`（乘坐次数）与 `myLastFlownDate`（最近日期）足迹标记，并对样本中原本缺失的历史虹桥航班自动补全符合 `VariFlightRecord` 规范的记录。
- **运行命令**：
  ```bash
  node scripts/mergeFlightRecords.mjs /path/to/flight-records.csv [data/sample-sha-flights.json]
  ```
- **支持 CSV 字段表头（UTF-8，自动兼容 BOM 与双引号转义）**：
  `日期, 航班号, 航空公司代码, 航空公司, 出发机场代码, 出发城市, 出发机场, 到达机场代码, 到达城市, 到达机场, 出发时间, 到达时间`
- **核心合并逻辑与幂等设计**：
  1. **筛选与聚合**：仅筛选 `出发机场代码 === 'SHA'`（出港 `DEP`）或 `到达机场代码 === 'SHA'`（进港 `ARR`）的记录；按 `direction:FLIGHT_NUMBER` 聚合，累加 `myFlownCount` 并保留最新一次乘机的 `myLastFlownDate` 及对应时刻。
  2. **幂等清洗**：每次执行前先清除样本中旧的 `myFlownCount` / `myLastFlownDate`，确保使用更新后的 CSV 反复执行结果完全可重现。
  3. **确定性补全**：对样本中已存在的航班直接写入足迹字段；对样本中未覆盖的历史航班（如新增通航点 **大理 `DLU`**、**柳州 `LZH`**），基于 FNV-1a 32-bit 稳定哈希确定性分配航司主力机型、不冲突的 `B-XXXX` 注册号（主动避让 `B-919A` 等特绘机号）、对应航站楼（春秋 `9C` 归 `T1`，其余归 `T2`）及廊桥机位与值机岛。
  4. **仓库实测结果**：融合 `flight-records.csv` 中的 **252 条**虹桥历史记录（去重 **173 个**虹桥进出港航班），在原有基础全景样本上补齐 76 班缺失航线至 **853 班**（760.4 KB），通航机场扩展至 **42 个**，并在前端联动 FIDS **「✦ 我飞过」** 一键筛选、`✦ 飞过×N` 徽章、画布标牌星标 `✦`、详情卡「我的飞行足迹」与 `⌘K` 搜索。

### 3.8 想复刻其他机场 / 枢纽？改参速查清单

如果想基于 TinySHA 制作自己的 **TinyPEK（北京首都） / TinyCAN（广州白云） / TinyTFU（成都天府）**，按以下 4 步修改即可直接重跑管线（详细实战见 [REPLICATION_GUIDE.md](./REPLICATION_GUIDE.md)）：

1. **确定新机场的 ARP 与米制换算系数**：同步修改 [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)、[scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 与 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中的 `ARP_LAT`、`ARP_LON`、`METERS_PER_DEG_LAT`、`METERS_PER_DEG_LON`。
2. **重设地理抓取 `BBOX` 与子区域裁剪盒**：依次执行 `node scripts/fetch-osm-hub.mjs && node scripts/fetch-osm-roads.mjs`。
3. **切换气象 ICAO 与航班航段**：将 [vite.config.ts](../vite.config.ts)、[functions/api/metar.ts](../functions/api/metar.ts) 和 [src/data/metar.ts](../src/data/metar.ts) 中的 `ZSSS` 替换为目标机场四字码；替换 `SHA_CORRIDORS`（及 `enrichShaSnapshot.mjs` 中的航段），或用 [scripts/mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs) 合并自己的飞行记录。
4. **替换高铁与地面交通班表**：如需高铁站联动，可修改 [scripts/refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs) 的 `STATION_NAME` / `STATION_CODE` 与 `AOH_CORRIDOR_SPOKES` 复用 12306 刷新管线；按目标枢纽更新 [src/data/metroSchedule.ts](../src/data/metroSchedule.ts) 与 [src/data/busSchedule.ts](../src/data/busSchedule.ts)。

---

## 四、数据脱敏、开源署名与合规红线

### 4.1 中国大陆航空无线电（VHF ATC）与 ADS-B 合规红线（务必遵守）

1. **严禁向境外平台回传或公网转发 ADS-B 信号**：个人出于无线电与航空爱好在本地被动接收 1090 MHz ADS-B 信号时，**绝对不要**架设任何指向境外众包平台（Flightradar24、FlightAware、adsb.fi、OpenSky 等）的 Feeder 转发站，也不要在公网服务器上对外公开实时空域轨迹接口。
   - 本项目在 [vite.config.ts](../vite.config.ts) 的 `/api/readsb` 代理中已在代码层强制实施 **SSRF 与局域网白名单拦截**（仅允许 `http://` 协议访问 `localhost`、`127.0.0.1`、`::1` 及 RFC1918 内网段 `192.168.x.x` / `10.x.x.x` / `172.16–31.x.x`），严防将本地接收器暴露为公网代理。
2. **严禁采集、录制与公开发布航空无线电指挥通话（ATC）**：中国大陆法律法规严禁擅自监听、录制并在互联网公开发布民航陆空通话。TinySHA 全程不包含任何真实电台音频流，所有运行动态均由**本地仿真事件日志 + 程序化 Web Audio API 合成环境声景**驱动。
3. **公开演示与教学最佳实践**：面向公网部署或课堂分发时，应优先采用**历史静态脱敏时刻表 + 公开航空气象 METAR + 公开轨道/公交/铁路时刻表**驱动仿真，不暴露任何实时敏感航空信号与付费密钥。

### 4.2 OpenStreetMap（ODbL 1.0）地理数据署名要求

- 本项目仓库内的 [src/data/osm-hub-geometry.json](../src/data/osm-hub-geometry.json) 与 [src/data/osm-roads.json](../src/data/osm-roads.json) 均提取并衍生自 OpenStreetMap 地图数据，遵循 **Open Database License 1.0（ODbL 1.0）** 许可协议（独立于项目源码的 [MIT License](../LICENSE)）。
- **必须保留署名**：任何基于本项目二次开发、展示或再分发上述地理 JSON 数据的站点与文档，均须在页面或文档显眼位置保留 `© OpenStreetMap contributors`（ODbL 1.0）署名，且对 OSM 衍生数据库所做的公开修改须以相同 ODbL 协议共享（Share-Alike）。
- **礼貌抓取原则**：切勿在浏览器前端运行时直接高频请求公共 Overpass API；必须通过离线脚本一次抓取、本地裁剪抽稀后作为静态资产分发，并在脚本请求头中保留可识别的 `User-Agent`。

### 4.3 教学样本快照与 API 密钥安全声明

1. **教学快照禁止商用再分发**：
   - [data/sample-sha-flights.json](../data/sample-sha-flights.json)（853 班，内置 `notice` 字段声明）与 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)（773 趟，12306 每日刷新快照）**仅供课堂教学、个人编程学习与非商业观景实验使用**，严禁用于任何商业再分发、转售、数据二次售卖，亦不得作为真实出行航班或铁路票务查询依据。
2. **密钥隔离与防泄露**：
   - 个人申请的 `VARIFLIGHT_API_KEY` 与 Flightradar24 Token 仅应写入本地 `.env.local`（已被 `.gitignore` 忽略，格式见 [.env.example](../.env.example)），**绝不可硬编码进源码或提交到 Git 仓库**。
   - 在浏览器数据源面板中临时填写的密钥在 [src/data/liveSources.ts](../src/data/liveSources.ts) 中仅存入 `sessionStorage`（关闭标签页即清除，不落盘 `localStorage`），且生产环境静态部署（如 Cloudflare Pages）默认不开放计费型代理接口，仅放行免费的 `/api/metar`，从架构上杜绝额度盗刷。
