# TinySHA 系统架构与核心技术解析

本文档面向参与本教学项目的学员与开发者，系统拆解 TinySHA 背后的 7 个核心工程主题：**整体分层架构**、**本地米制坐标系与 Canvas 翻转陷阱**、**静态 OSM 懒加载与 Canvas 2D 渲染性能优化**、**滑行道图论寻路、纯净 10 态航班状态机与 12306 每日刷新架构**、**全栈安全与 BFF 防护**、**精简 18 层 Canvas 2D 渲染管线**，以及 **声景、偏好持久化与自动化 CI 体系**。

---

## 1. 整体架构图

```mermaid
flowchart LR
    subgraph Client["浏览器前端 (Vite + TypeScript + HTML5 Canvas 2D)"]
        Render["18 层渲染引擎<br/>renderer / staticGeometry / landmarks / pathOverlay / liveries / minimap"]
        UI["纯直读 HUD 与交互层<br/>hud / inspectorView / commandPalette / telemetryPanel / preferences / escapeHtml"]
        Audio["空间化声景引擎<br/>soundscape (Web Audio API)"]
        Sim["多模态仿真内核<br/>flightSim (纯净10态) / taxiGraph / transitSim (≤16公交控流)"]
        Data["数据源与懒加载层<br/>liveSources / metar / hsrTrains / metro & 35条bus / osm-hub & async osm-roads"]
    end

    subgraph EdgeBFF["同源 BFF 代理与安全网关"]
        ViteBFF["Vite 开发 BFF (vite.config.ts)<br/>滑动窗口限流 429 · SSRF 白名单"]
        VFProxy["飞常准代理 (server/variflightProxy.ts)<br/>parsePythonLiteral · locationCache 淘汰"]
        CFEdge["Cloudflare Pages Functions<br/>functions/api/metar.ts"]
        Cache[".cache/ 本地磁盘缓存<br/>data/ 853航班 + 773高铁快照"]
    end

    subgraph DailyPipeline["离线定制与每日自动化数据管线"]
        GHA["GitHub Actions 每日 04:30 CST<br/>.github/workflows/refresh-hsr.yml"]
        RefreshHsr["scripts/refresh-aoh-12306.mjs<br/>零种子双通道发现 · 跨线去重 · <300熔断"]
        MergeCsv["scripts/mergeFlightRecords.mjs<br/>个人飞行 CSV 合并与足迹标注"]
    end

    subgraph Upstream["外部 / 本地数据源"]
        ExtMetar["aviationweather.gov<br/>ZSSS 实时 METAR"]
        Ext12306["12306 公开接口 + api.rail.re<br/>AOH 车次与动车组号"]
        ExtVF["VariFlight MCP<br/>航班实况 / 单机 GPS"]
        ExtLocal["本地 RTL-SDR<br/>readsb / dump1090"]
        ExtFR24["Flightradar24 API"]
    end

    UI <--> Sim
    UI <--> Render
    Sim --> Render
    Sim --> Audio
    Data <--> Sim
    Data <-->|"REST /api/* & /data/*"| ViteBFF
    Data <-->|"生产环境 /api/metar"| CFEdge
    ViteBFF <--> VFProxy
    VFProxy <--> Cache
    GHA --> RefreshHsr
    RefreshHsr --> Ext12306
    RefreshHsr -->|"原子写入 sample-aoh-trains-lite.json"| Cache
    MergeCsv -->|"幂等更新 sample-sha-flights.json"| Cache
    ViteBFF --> ExtMetar
    CFEdge --> ExtMetar
    VFProxy --> ExtVF
    ViteBFF --> ExtLocal
    ViteBFF --> ExtFR24
```

---

## 2. 本地米制坐标系与 Canvas Y 轴翻转陷阱

### 2.1 等距平面投影（[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts)）
在机场与综合枢纽尺度（约 `6 km × 6 km`）内，无需引入重型 WebGL/3D 地图引擎，直接以虹桥机场基准点（ARP `31.1980° N, 121.3340° E`）为原点做局部线性展开：

$$
x = (\text{lon} - 121.3340) \times 95120 \quad (\text{向东为正，单位：米})
$$

$$
y = (\text{lat} - 31.1980) \times 111132 \quad (\text{向北为正，单位：米})
$$

`latLonToWorld` 与 `worldToLatLon` 负责 WGS-84 经纬度与平面米制坐标的双向转换。所有跑道（`3400 m × 45 m`）、飞机翼展（如 A320 `35.8 m`）、16 节复兴号动车组编组长度、OSM 建筑轮廓及国家会展中心「四叶草」均以**真实米数**统一建模，彻底避免比例失真。

### 2.2 为什么会出现“飞机倒着飞”以及标准解法（教学重点）
- **问题根源**：世界坐标系规定 `+y` 朝**正北**（屏幕上方向），因此相机变换矩阵在 [src/render/renderer.ts](../src/render/renderer.ts) 中使用 `ctx.scale(zoom, -zoom)` 将 Canvas Y 轴翻转。
- 但所有微缩精灵（飞机、复兴号、地铁、公交与汽车）都是在 Canvas 默认的「Y 轴向下」局部坐标系中绘制的（机头/车头朝 `-y`，顺时针为正航向角）。若直接 `ctx.rotate(heading)`，会导致精灵上下镜像且旋转方向相反（`0°` 朝南、`90°` 逆时针转）。
- **标准解法**：绘制任何有朝向的世界实体前，严格按如下顺序变换矩阵：
  ```ts
  ctx.translate(entity.x, entity.y);
  ctx.scale(1, -1); // 抵消世界相机的 Y 轴翻转
  ctx.rotate((entity.heading * Math.PI) / 180); // 此时 0°=北, 90°=东, 180°=南, 270°=西
  ```
- **文字标牌同理**：跑道号、航站楼、动车车次与飞机标签（含个人足迹星标 `✦`）统一在退出世界矩阵后，转换为屏幕像素坐标再绘制（`drawScreenLabels`），既避免镜像反字，也确保任意缩放倍率下文字清晰锐利。

---

## 3. 静态 OSM 懒加载与 Canvas 2D 渲染性能优化

随着虹桥站 16 股道、OSM 真实建筑、多级高架路网、35 条枢纽公交及周边地标（四叶草/商务区）不断丰富，项目从**首屏包体控制**、**每帧绘制开销**与**仿真采样复杂度**三个层面做了针对性工程优化：

### 3.1 `osm-roads.json` 异步按需代码分割（[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts)）
- 完整的周边高架、匝道、地面主次干道与公交走廊数据 [src/data/osm-roads.json](../src/data/osm-roads.json) 约 `211 KB`，默认情况下路网图层处于关闭状态。
- 通过 `loadOsmRoadsAsync()` 使用标准 ESM 动态导入 `import('../data/osm-roads.json')`，Vite 自动将其拆分为独立的按需异步 chunk：
  - **首屏主 bundle 体积显著瘦身**：主入口 JS 相比打包全量路网减少近 `200 kB`；
  - **并发去重与就地投影**：多次并发调用共享同一 `osmRoadsLoadPromise`，加载完成后一次性投影为世界坐标，填充 `OSM_ROADS` / `OSM_TRAFFIC_ROUTES` / `OSM_ROAD_LABELS` / `OSM_BUS_CORRIDORS`，并触发路网渲染桶重建；
  - 仅在用户主动开启路网图层（`R` 键或 HUD 开关）或查看枢纽公交时按需加载。

### 3.2 `Path2D` 建筑预编译缓存与 AABB 视口裁剪（[src/render/staticGeometry.ts](../src/render/staticGeometry.ts)）
- **建筑 `Path2D` 预编译**：`getCachedSolidBuildings()` 与 `getCachedCanopies()` 在首次使用时将全部 OSM 建筑外轮廓与镂空内环（`holes`）预编译为常驻内存的 `fillPath: Path2D` 和东南向方向阴影 `shadowPath: Path2D`，避免 60 fps 渲染循环中逐帧重复 `beginPath / moveTo / lineTo`。
- **分级道路桶与合批描边**：`rebuildRoadBuckets()` 将道路预先按遮挡层级切分为 7 个桶（`tunnel`、`gTertiary`、`gSecondary`、`gPrimary`、`ramps`、`trunk`、`motorway`），渲染时通过 `strokeVisibleRoads()` 对同一层级的可见道路合并为一次 `ctx.stroke()` 调用，显著减少 Canvas 状态切换。
- **AABB 视口裁剪**：所有静态建筑、道路线段、OSM 滑行道（`getIndexedTaxiways()`）与铁路线（`getIndexedRailLines()`）均预计算轴对齐包围盒（`WorldBounds`）。每帧仅当 `boundsIntersect(item.bounds, viewport, margin)` 为真时才提交绘制，放大细看局部机位或站台时可跳过绝大多数视口外几何。

### 3.3 折线二分查找采样与路面公交优雅控流（[src/sim/transitSim.ts](../src/sim/transitSim.ts) & [src/data/busSchedule.ts](../src/data/busSchedule.ts)）
- **折线 `WeakMap` 二分采样**：高铁 16 股道、地下轨交 4 条线路、6 条公交走廊与 18 条高架车流路径均由密集折线点构成。`getPolylineCache()` 为每条折线预计算累积弧长数组 `cumLens` 与总长度 `totalLen`；每帧调用 `samplePolyline(points, t)` 时，对 `cumLens` 执行 $O(\log N)$ **二分查找**定位目标距离所在区间，再线性插值输出精确位置 `(x, y)` 与切线航向 `heading`。
- **35 条公交路面同屏控流**：[src/data/busSchedule.ts](../src/data/busSchedule.ts) 维护全部 35 条枢纽在运公交与长三角快巴时刻表供大屏与站点直读；在渲染层发车时，`getActiveBusScheduledTrips()` 将同屏路面班车优雅控流在 `MAX_ACTIVE_BUS_TRIPS = 16` 辆以内，并按三站最低保底配额（`EAST_HUB: 4` / `WEST_HUB: 7` / `T1_STOP: 3`）优先保留最接近当前发车时刻的班次，既保证视觉清爽，又兼顾三站均衡活跃。

---

## 4. 滑行道寻路、纯净 10 态状态机与每日数据管线

### 4.1 滑行道拓扑图论寻路（[src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts)）
虹桥 T1 / T2 / 远机位 / FBO 与双跑道之间的真实 OSM 滑行道网络被构建为带权图：
- **节点类型**：`gate`（停机位）→ `apron`（机坪通道）→ `taxiway`（平行滑行道与联络道）→ `hold`（跑道外等待点）→ `runway`（跑道出入口）。
- **带状态 Dijkstra 最短路径**：`findTaxiPath(startId, endId, avoidRunways = true)` 同时施加两类工程约束：
  1. **避让跑道惩罚**：中继经过活跃跑道纵向边时施加高额权重惩罚（`×40`），自动引导飞机走平行滑行道或南北绕行联络道；
  2. **平滑转弯惩罚（`turnPenalty`）**：根据前驱向量与出边向量的点积对掉头/锐角折返施加惩罚（`+240`）并对急转弯施加轻微惩罚（`+35`），使滑行路线自然贴合真实滑行道圆角（fillet）。

### 4.2 航班纯净 10 态生命周期（[src/data/provider.ts](../src/data/provider.ts) & [src/sim/flightSim.ts](../src/sim/flightSim.ts)）
为回归纯粹直读观察体验，每架飞机运行在 **10 个严格定义的离散状态（`FlightPhase`）** 上，完整闭环呈现真实进离港流程：

```mermaid
stateDiagram-v2
    [*] --> APPROACH
    APPROACH --> LANDING_ROLL: 触地（触发接地烟雾与音效）
    LANDING_ROLL --> TAXI_IN: 脱离跑道
    TAXI_IN --> PARKED: 入位（廊桥伸出 / 机坪勤务车动画）
    PARKED --> PUSHBACK: 撤桥 + 牵引车顶推
    PUSHBACK --> TAXI_OUT: 断脱牵引车
    TAXI_OUT --> HOLD_SHORT: 到达跑道外等待线
    HOLD_SHORT --> LINEUP: 跑道净空与安全间隔满足
    LINEUP --> TAKEOFF: 对正跑道全推力加速
    TAKEOFF --> CLIMB_OUT: 离地爬升离场
    CLIMB_OUT --> [*]
```

- **滑行防穿模队列与防死锁退让**：`trafficBlockKind()` 通过机头前向向量点积判定前方扇区是否存在前机，自动减速停车排队；若在交叉口受非正前方同向机持续阻塞达 `6 s`，触发 `deadlockBypassSec = 3.5 s` 限时低速穿透窗口，彻底杜绝滑行互锁。
- **跑道互斥放行**：`promoteNextHoldShort()` 按入队顺序依次放行跑道外等待航班，严格校验起飞跑道净空与最小起飞时间间隔。

### 4.3 真实 `ZSSS` METAR 气象物理联动（[src/data/metar.ts](../src/data/metar.ts) + [src/sim/flightSim.ts](../src/sim/flightSim.ts)）
- 系统完全由实时 `ZSSS` METAR 报文驱动（自动截断 `BECMG` / `TEMPO` / `NOSIG` / `RMK` 趋势备注防误报），由 `computeFlowFromWind(wdir)` 依实况风向自动判定向北（`NORTH_36`：`36L 起 / 36R 落`）或向南（`SOUTH_18`：`18R 起 / 18L 落`）跑道流向。
- 实况天气直接调控物理运行间隔、跑道低能见度灯光与环境声景：

  | 实况天气等级 | 进近生成间隔倍率 (`getApproachSpawnScale`) | 最小起飞间隔 (`getMinTakeoffGapSec`) | 实时联动表现 |
  | :--- | :---: | :---: | :--- |
  | `CLEAR` / `CLOUDY` | `1.00×` | `5 s` | 常规双跑道高峰运行 |
  | `RAIN` | `1.15×` | `8 s` | 屏幕雨丝 + 滤波雨声通道 |
  | `MIST` | `1.35×` | `11 s` | 低能见度云雾 + 自动点亮跑道/滑行道灯光 |
  | `STORM` | `1.50×` | `14 s` | 暴雨雷声 + 跑道灯光 + 拉长安全间隔 |

### 4.4 12306 每日自动刷新工作流架构 & 个人飞行足迹数据流

#### 12306 每日自动刷新管线（[.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) + [scripts/refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs)）

```mermaid
flowchart LR
    Cron["GitHub Actions Cron<br/>30 20 * * * UTC<br/>(每日北京时间 04:30)<br/>+ workflow_dispatch 手动触发"] --> S1["Stage 1 · 零种子双通道发现<br/>leftTicket 20走廊 + search.12306.cn 自适应 G/T/K/D/C/S"]
    S1 --> S2["Stage 2 · 停站时刻核验<br/>kyfw.12306.cn (10并发)<br/>提取 AOH 到发/角色/完整停站表"]
    S2 --> S3["Stage 3 · 实配车组号补齐<br/>api.rail.re (3并发 · 礼貌限流退让)<br/>推导车型与 8/16 节编组"]
    S3 --> Dedupe["跨线双车次合并去重<br/>+ 历史股道/场别继承"]
    Dedupe --> Breaker{"有效车次 >= 300 ?<br/>(MIN_VALID_TRAINS)"}
    Breaker -->|"否（熔断 + --strict 告警）"| Keep["保持旧快照不动<br/>退出码非 0 通知排查"]
    Breaker -->|"是"| Atomic["写入 .tmp 并原子替换<br/>data/sample-aoh-trains-lite.json<br/>git diff 有变化则自动提交推送"]
```

- **单文件零依赖执行**：整个刷新管线不依赖外部 npm 包，采用 `dns.setDefaultResultOrder('ipv4first')` 规避 IPv6 边缘超时；即使全国铁路大调图全量重编车次也能通过零种子双通道自动发现当日车次；若 `api.rail.re` 连续限流（`EMU_RATE_LIMIT_STREAK = 15`）则自动回退历史种子车号，保证 12306 时刻表主干数据稳定产出。
- **零人工值守**：线上静态部署（Cloudflare Pages）监听 `main` 分支，当工作流在凌晨自动推送新的 `data/sample-aoh-trains-lite.json` 后，生产站点自动同步为当日 770+ 趟最新虹桥站开行车次。

#### 个人飞行足迹端到端数据流
1. **离线合并**：[scripts/mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs) 幂等解析个人 CSV，按 `direction:FLIGHT_NUMBER` 聚合写入 `myFlownCount` / `myLastFlownDate` 到 [data/sample-sha-flights.json](../data/sample-sha-flights.json)。
2. **状态透传**：[src/data/variflight.ts](../src/data/variflight.ts) → [src/sim/flightSim.ts](../src/sim/flightSim.ts) → [src/data/provider.ts](../src/data/provider.ts)（`AircraftState.myFlownCount` / `myLastFlownDate`）全程无损透传。
3. **四端联动呈现**：FIDS 航显大屏提供 **「✦ 我飞过」** 一键筛选与 `✦ 飞过×N` 徽章；[src/render/renderer.ts](../src/render/renderer.ts) 在飞机悬浮标牌绘制精致星标 `✦`；[src/ui/inspectorView.ts](../src/ui/inspectorView.ts) 展示「我的飞行足迹」卡片；[src/ui/commandPalette.ts](../src/ui/commandPalette.ts) 支持在 `⌘K` 中直接检索「我飞过」。

---

## 5. 全栈安全与 BFF 防护体系

TinySHA 在开发环境（[vite.config.ts](../vite.config.ts) + [server/variflightProxy.ts](../server/variflightProxy.ts)）、线上边缘函数（[functions/api/metar.ts](../functions/api/metar.ts)）与浏览器前端形成了完整的纵深防护示范：

1. **API 密钥零硬编码与零泄露**：服务端 `VARIFLIGHT_API_KEY` 仅读取自本地 `.env.local` 或进程环境变量，前端统一访问同源 BFF 接口 `/api/variflight/*`，打包产物 `dist/` 与开源仓库中永不出现真实密钥。
2. **滑动窗口限流与 429 保护（[vite.config.ts](../vite.config.ts)）**：
   - `createRateLimiter(maxRequests, windowMs)` 按客户端 IP（兼容 `X-Forwarded-For` 首跳与 `remoteAddress`）维护 60 秒滑动时间窗，并设置 `MAX_RATE_LIMIT_IPS = 1000` 自动清理过期 IP 桶，防止突发流量导致服务端内存膨胀；
   - 各代理端点独立限流：`/api/metar`（30 次/分）、`/api/variflight/sha`（20 次/分）、`/api/variflight/location`（30 次/分）、`/api/readsb`（60 次/分）、`/api/fr24`（20 次/分）；
   - 超限时返回 `HTTP 429 Too Many Requests`、`Cache-Control: no-store` 与精确计算的 `Retry-After` 秒数响应头。
3. **SSRF 主机名白名单（`/api/readsb`）**：由于本地 ADS-B 接收机地址可由用户输入，`isAllowedLocalHost()` 严格限定协议必须为 `http:` 且主机名仅允许 `localhost`、`127.0.0.1`、`[::1]` 及 RFC1918 私有网段（`10.x`、`172.16-31.x`、`192.168.x`），拦截对云元数据地址（如 `169.254.169.254`）或公网任意站点的探测。
4. **零 `eval` 解析与 `locationCache` 上限淘汰（[server/variflightProxy.ts](../server/variflightProxy.ts)）**：
   - 飞常准 MCP 返回的文本块包含 Python 字典字面量（单引号、`True`/`False`/`None`），`parsePythonLiteral()` 使用手写递归下降词法/语法分析器提取 JSON，杜绝代码注入；
   - 单机实时 GPS 缓存 `locationCache` 设置 `30 s` TTL 与 `MAX_LOCATION_CACHE = 200` 上限，通过 `pruneLocationCache()` 在写入前清理过期项并淘汰最旧条目，防止常驻服务内存泄漏。
5. **前端 DOM XSS 防护（[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts)）**：所有动态拼接进 HUD、详情检视卡、航显大屏、态势面板及 `Cmd/Ctrl + K` 命令面板的外部文本与 HTML 属性均强制经过 `escapeHtml()` / `escapeAttr()` 转义（`& < > " '`），色值同时经过正则白名单校验。
6. **客户端凭据 `sessionStorage` 隔离（[src/data/liveSources.ts](../src/data/liveSources.ts)）**：非敏感偏好（数据源模式、readsb 地址、轮询间隔）持久化于 `localStorage`（`tinysha_datasource_v2`），而用户临时填写的 `variflightKey` / `fr24Token` 单独隔离存储在会话级 `sessionStorage`（`tinysha_secrets_v1`），关闭页面即自动销毁；检测到旧版遗留凭据时会自动迁移并从 `localStorage` 抹除。

---

## 6. 精简 18 层 Canvas 2D 分层渲染管线

在 [src/render/renderer.ts](../src/render/renderer.ts) 的 `render()` 方法中，系统使用高分辨率 DPR 缩放与指数阻尼相机，严格按真实空间遮挡关系由下至上分层绘制（聚焦纯直读观景，无冗余叠加层）：

| 层次 | 渲染职责 | 关键方法 / 模块 |
| :---: | :--- | :--- |
| **L1** | 机场草坪、停机坪底板与城市地坪 | `drawLandAndTurf` |
| **L2** | **周边城市地标层**：国家会展中心「四叶草」、虹桥商务区 18 栋核心商业体与 71 路中运量 BRT 专道 | `drawSurroundingLandmarks`（[landmarks.ts](../src/render/landmarks.ts)） |
| **L3** | 地下地铁隧道底床（位于滑行道与建筑下方） | `drawMetroTunnelBed`（`showMetro`） |
| **L4** | 停机坪、OSM 滑行道沥青、等待线与低能见度黄色中线灯（AABB 视口裁剪） | `drawApronsAndTaxiways` |
| **L5** | 双平行跑道、内移入口标记、夜景/低能见度边灯与进近跑兔灯 | `drawRunways` |
| **L6** | 异步按需加载的多级 OSM 城市路网（地道→地面→高架匝道→高速）、车流、红绿灯、T2 出租车蓄车长龙与枢纽公交（同屏 `≤ 16` 辆） | `drawHighwaysAndTraffic`（`showRoads` + `strokeVisibleRoads`） |
| **L7** | 真实 OSM 铁路网与 16 股道（高速场 + 综合场）8/16 节编组动车组 | `drawRailAndTrains` |
| **L8** | **OSM 实心建筑层**：`Path2D` 预编译缓存绘制 T1/T2 航站楼、候车大厅、GTC、公交枢纽、机库、FBO、老塔台与投影 | `drawSolidBuildings`（`getCachedSolidBuildings`） |
| **L9** | **半透明站台雨棚分离层**：置于动车组与实心建筑之后，让 16 股道与进出站复兴号在雨棚下清晰透现 | `drawPlatformCanopies`（`getCachedCanopies`） |
| **L10** | **地下轨交 X 光透视与高对比度列车层**：覆盖屋顶之上，确保 2/10/17 号线与市域机场线列车清晰可追踪 | `drawMetroXRayAndTrains`（`showMetro`） |
| **L11** | **常驻可点击地铁/公交站点标记层**：地图直点 `M` / `B` 标牌查看实时时刻表 | `drawStationMarkers` |
| **L12** | 伸缩廊桥动画、机坪勤务车（摆渡车/加油车/行李牵引车）与接地白烟粒子 | `drawJetbridgesAndParticles` |
| **L13** | **选中实体运行轨迹引导层**：高亮选中飞机的滑行/五边进近路径，或高铁/地铁/公交运行轨迹 | `drawSelectedEntityPath`（[pathOverlay.ts](../src/render/pathOverlay.ts)） |
| **L14** | 地面滑行/停靠飞机与顶推牵引车 | `drawPushbackTug` & `drawAircraft`（[liveries.ts](../src/render/liveries.ts)） |
| **L15** | **空港一路拍机点细节层**：航班低空掠过东跑道南端时触发地面摄影师镜头闪光灯（纯视觉风貌） | `drawSpotterPlatform` |
| **L16** | 空中阶段飞机（`APPROACH` / `CLIMB_OUT`，带高度偏移阴影以确保浮于屋顶之上） | `drawAircraft` |
| **L17** | 随真实风向漂移的世界空间云雾层 | `drawWorldWeather`（`showWeatherFx`） |
| **L18** | 退出世界矩阵后的**屏幕空间清晰悬浮标牌**（含个人足迹 `✦` 星标）、黄昏/夜景氛围滤镜与雨滴/雷暴特效 | `drawScreenLabels` & `drawScreenRain` |

---

## 7. 声景引擎、偏好持久化与自动化 CI 体系

- **空间化 Web Audio 声景（[src/audio/soundscape.ts](../src/audio/soundscape.ts)）**：零外部音频素材，纯 Web Audio API 合成机坪底噪、雨声滤波与雷暴轰鸣（`playDistantThunder`）、起飞推力（`playTakeoffWhoosh`）、接地轮胎冲击（`playTouchdown`）与高铁发车 IGBT 变频加速声（`playHsrDepart`）；通过 `computeSpatialGain()` 按实体与相机中心距离及缩放级别平滑衰减，且在标签页切入后台时自动淡出并挂起 `AudioContext`。
- **偏好持久化与 URL 视角同步（[src/ui/preferences.ts](../src/ui/preferences.ts)）**：
  - 将天色模式（`timeMode`）与 `showMetro` / `showRoads` / `showLabels` / `showWeatherFx` 图层开关持久化至 `localStorage`（`tinysha_prefs_v1`）；
  - 通过 URL Hash 查询参数（如 `#preset=hsr&time=0830&speed=2&metro=1&roads=1`）双向同步相机机位、缩放、仿真时刻与图层状态，便于一键分享观景机位。
- **单元测试与双自动化工作流（Vitest + GitHub Actions）**：
  - 通过 `npm test`（Vitest）覆盖坐标投影、滑行道寻路、实时 METAR 解析、10 态航班仿真、高铁/公交班表、无 `eval` Python 字面量解析器及 DOM XSS 转义等核心逻辑；
  - [.github/workflows/ci.yml](../.github/workflows/ci.yml) 在每次 push / PR 自动执行 `tsc --noEmit`、`npm test` 与 `npm run build`；
  - [.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) 每日定时刷新 12306 虹桥站高铁时刻表并自动提交推送。
