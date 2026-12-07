# TinySHA 系统架构与核心技术解析

本文档面向参与本教学项目的学员与开发者，系统拆解 TinySHA 背后的 7 个核心工程主题：**整体分层架构**、**本地米制坐标系与 Canvas 翻转陷阱**、**静态 OSM 懒加载与 Canvas 2D 渲染性能优化**、**滑行道图论寻路与 Mini ATC 状态机**、**全栈安全与 BFF 防护**、**Canvas 2D 分层渲染管线**，以及 **交互体验与自动化验证体系**。

---

## 1. 整体架构图

```mermaid
flowchart LR
    subgraph Client["浏览器前端 (Vite + TypeScript + HTML5 Canvas 2D)"]
        Render["分层渲染引擎<br/>renderer / staticGeometry / landmarks / pathOverlay / liveries / minimap"]
        UI["悬浮 HUD 与交互层<br/>hud / inspectorView / commandPalette / telemetryPanel / photoCard / preferences / escapeHtml"]
        Audio["空间化声景引擎<br/>soundscape (Web Audio API)"]
        Sim["多模态仿真内核<br/>flightSim (Mini ATC) / taxiGraph / transitSim / transferHelper"]
        Data["数据源与懒加载层<br/>liveSources / metar / hsrTrains / metro & bus / osm-hub & async osm-roads"]
    end

    subgraph EdgeBFF["同源 BFF 代理与安全网关"]
        ViteBFF["Vite 开发 BFF (vite.config.ts)<br/>滑动窗口限流 429 · SSRF 白名单"]
        VFProxy["飞常准代理 (server/variflightProxy.ts)<br/>parsePythonLiteral · locationCache 淘汰"]
        CFEdge["Cloudflare Pages Functions<br/>functions/api/metar.ts"]
        Cache[".cache/ 本地磁盘缓存<br/>data/ 内置教学快照"]
    end

    subgraph Upstream["外部 / 本地数据源"]
        ExtMetar["aviationweather.gov<br/>ZSSS 实时 METAR"]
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
- **文字标牌同理**：跑道号、航站楼、动车车次与飞机标签统一在退出世界矩阵后，转换为屏幕像素坐标再绘制（`drawScreenLabels`），既避免镜像反字，也确保任意缩放倍率下文字清晰锐利。

---

## 3. 静态 OSM 懒加载与 Canvas 2D 渲染性能优化

随着虹桥站 16 股道、OSM 真实建筑、多级高架路网及周边地标（四叶草/商务区）不断丰富，项目从**首屏包体控制**、**每帧绘制开销**与**仿真采样复杂度**三个层面做了针对性工程优化：

### 3.1 `osm-roads.json` 异步按需代码分割（[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts)）
- 完整的周边高架、匝道、地面主次干道与公交走廊数据 [src/data/osm-roads.json](../src/data/osm-roads.json) 约 `216 KB`，默认情况下路网图层处于关闭状态。
- 通过 `loadOsmRoadsAsync()` 使用标准 ESM 动态导入 `import('../data/osm-roads.json')`，Vite 自动将其拆分为独立的按需异步 chunk：
  - **首屏主 bundle 体积显著瘦身**：主入口 JS 从原先打包全量路网时的约 **`575 kB`** 降至约 **`380 kB`**（实测约 `376 kB`）；
  - **并发去重与就地投影**：多次并发调用共享同一 `osmRoadsLoadPromise`，加载完成后一次性投影为世界坐标，填充 `OSM_ROADS` / `OSM_TRAFFIC_ROUTES` / `OSM_ROAD_LABELS` / `OSM_BUS_CORRIDORS`，并触发路网渲染桶重建；
  - 仅在用户主动开启路网图层（`R` 键或 HUD 开关）或点击追踪公交线路时按需加载。

### 3.2 `Path2D` 建筑预编译缓存与 AABB 视口裁剪（[src/render/staticGeometry.ts](../src/render/staticGeometry.ts)）
- **建筑 `Path2D` 预编译**：`getCachedSolidBuildings()` 与 `getCachedCanopies()` 在首次使用时将全部 OSM 建筑外轮廓与镂空内环（`holes`）预编译为常驻内存的 `fillPath: Path2D` 和东南向方向阴影 `shadowPath: Path2D`，避免 60 fps 渲染循环中逐帧重复 `beginPath / moveTo / lineTo`。
- **分级道路桶与合批描边**：`rebuildRoadBuckets()` 将道路预先按遮挡层级切分为 7 个桶（`tunnel`、`gTertiary`、`gSecondary`、`gPrimary`、`ramps`、`trunk`、`motorway`），渲染时通过 `strokeVisibleRoads()` 对同一层级的可见道路合并为一次 `ctx.stroke()` 调用，显著减少 Canvas 状态切换。
- **AABB 视口裁剪**：所有静态建筑、道路线段、OSM 滑行道（`getIndexedTaxiways()`）与铁路线（`getIndexedRailLines()`）均预计算轴对齐包围盒（`WorldBounds`）。每帧仅当 `boundsIntersect(item.bounds, viewport, margin)` 为真时才提交绘制，放大细看局部机位或站台时可跳过绝大多数视口外几何。

### 3.3 折线二分查找采样（[src/sim/transitSim.ts](../src/sim/transitSim.ts)）
- 高铁 16 股道、地下轨交 4 条线路、公交走廊与高架车流路径均由密集折线点构成。
- `getPolylineCache()` 为每条折线预计算累积弧长数组 `cumLens` 与总长度 `totalLen`；每帧调用 `samplePolyline(points, t)` 时，对 `cumLens` 执行 $O(\log N)$ **二分查找**定位目标距离所在区间，再做线性插值输出精确位置 `(x, y)` 与切线航向 `heading`，将大量并发移动实体的逐帧路径采样开销降至最低。

---

## 4. 滑行道拓扑图、运行状态机与 Mini ATC 调度

### 4.1 滑行道拓扑图论寻路（[src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts)）
虹桥 T1 / T2 / 远机位 / FBO 与双跑道之间的真实 OSM 滑行道网络被构建为带权图：
- **节点类型**：`gate`（停机位）→ `apron`（机坪通道）→ `taxiway`（平行滑行道与联络道）→ `hold`（跑道外等待点）→ `runway`（跑道出入口）。
- **带状态 Dijkstra 最短路径**：`findTaxiPath(startId, endId, avoidRunways = true)` 同时施加两类工程约束：
  1. **避让跑道惩罚**：中继经过活跃跑道节点时施加高额权重惩罚，自动引导飞机走平行滑行道或南北绕行联络道；
  2. **平滑转弯惩罚（`turnPenalty`）**：根据前驱向量与出边向量的点积对掉头/锐角折返施加惩罚（`+240`）并对急转弯施加轻微惩罚（`+35`），使滑行路线自然贴合真实滑行道圆角（fillet）。

### 4.2 航班 11 态生命周期与 `GO_AROUND` 复飞机制（[src/sim/flightSim.ts](../src/sim/flightSim.ts)）
每架飞机运行在 11 个严格定义的离散状态（`FlightPhase`）上：

```mermaid
stateDiagram-v2
    [*] --> APPROACH
    APPROACH --> GO_AROUND: 塔台指令复飞 / 雷雨风切变 / 单跑道净空冲突
    GO_AROUND --> APPROACH: 爬升至 2800ft 出界后重建五边进近
    APPROACH --> LANDING_ROLL: 触地（触发接地烟雾与音效）
    LANDING_ROLL --> TAXI_IN: 脱离跑道
    TAXI_IN --> PARKED: 入位（廊桥伸出 / 勤务保障）
    PARKED --> PUSHBACK: 撤桥 + 牵引车顶推
    PUSHBACK --> TAXI_OUT: 断脱牵引车
    TAXI_OUT --> HOLD_SHORT: 到达跑道外等待线
    HOLD_SHORT --> LINEUP: 净空满足且获起飞许可
    LINEUP --> TAKEOFF: 对正跑道全推力加速
    TAKEOFF --> CLIMB_OUT: 离地爬升
    CLIMB_OUT --> [*]
```

- **滑行防穿模队列**：`hasTrafficAhead` 通过机头前向向量点积判定前方扇区内是否存在前机，自动减速停车排队等待。
- **`GO_AROUND` 复飞触发条件**：
  1. **塔台人工指令复飞**：在 Mini ATC 或航班详情卡中点击「指令复飞」，调用 `triggerGoAround(aircraftId)`；
  2. **雷雨风切变自动复飞**：`STORM` 气象下，航班进近至距接地点 `350~650 m` 时按概率（28%，单机至多触发一次）自动执行风切变复飞；
  3. **单跑道净空保护自动复飞**：单跑道混合演练中，若距接地点 `320~720 m` 时西跑道仍被前序起降飞机占用（`isWestRunwayBlockedForLanding`），系统自动拉起复飞。
- 复飞飞机加速爬升至 `2800 ft`，飞离边界后自动重新切入五边进近队列，并记录复飞次数（`goAroundCount`）与塔台调度日志。

### 4.3 气象物理联动与天气沙盒（[src/data/metar.ts](../src/data/metar.ts) + [src/sim/flightSim.ts](../src/sim/flightSim.ts)）
- 除实时 `ZSSS` METAR 报文驱动（自动过滤 `BECMG` / `TEMPO` / `NOSIG` / `RMK` 趋势备注，避免误判当前实况）外，提供 **天气沙盒覆盖**（`applyWeatherOverride`：`LIVE` / `CLEAR` / `CLOUDY` / `MIST` / `RAIN` / `STORM`）。
- 气象状态直接影响物理运行间隔，而不仅是表面视觉特效：
  | 天气等级 | 进近生成间隔倍率 (`getApproachSpawnScale`) | 最小起飞间隔 (`getMinTakeoffGapSec`) | 联动表现 |
  | :--- | :---: | :---: | :--- |
  | `CLEAR` / `CLOUDY` | `1.00×` | `5 s` | 常规双跑道高峰运行 |
  | `RAIN` | `1.15×` | `8 s` | 屏幕雨丝 + 滤波雨声通道 |
  | `MIST` | `1.35×` | `11 s` | 低能见度云雾 + 放宽间隔 |
  | `STORM` | `1.50×` | `14 s` | 暴雨雷声 + 进近风切变自动复飞 |
  *(若同时开启单跑道混合演练，进近间隔倍率再叠加 `× 1.25`)*

### 4.4 Mini ATC 轻调度与单跑道互斥净空
- **手动起飞放行（`setManualAtcMode` / `grantTakeoffClearance`）**：开启后，滑行至 `HOLD_SHORT` 排首的离场航班会进入 `awaitingTakeoffClearance` 等待状态，只有用户通过详情卡或塔台操作下达起飞许可后才允许进入 `LINEUP`；同时支持对 `PARKED` 航班下达加速顶推（`expeditePushback`）。
- **单跑道混合演练（`setSingleRunwayMode`）**：模拟东跑道 `18L/36R` 维护关闭场景，所有进离场航班切换至西跑道 `18R/36L` 混合运行，同时启用起降双向互斥净空锁，并将并发五边进近上限由 `2` 架收敛为 `1` 架。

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
5. **前端 DOM XSS 防护（[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts)）**：所有动态拼接进 HUD、详情检视卡、航显大屏、态势面板及 `Cmd/Ctrl + K` 命令面板的外部文本与 HTML 属性均强制经过 `escapeHtml()` / `escapeAttr()` 转义（`& < > " '`），命令面板色值同时经过正则白名单校验。
6. **客户端凭据 `sessionStorage` 隔离（[src/data/liveSources.ts](../src/data/liveSources.ts)）**：非敏感偏好（数据源模式、readsb 地址、轮询间隔）持久化于 `localStorage`（`tinysha_datasource_v2`），而用户临时填写的 `variflightKey` / `fr24Token` 单独隔离存储在会话级 `sessionStorage`（`tinysha_secrets_v1`），关闭页面即自动销毁；检测到旧版遗留凭据时会自动迁移并从 `localStorage` 抹除。

---

## 6. Canvas 2D 分层渲染管线

在 [src/render/renderer.ts](../src/render/renderer.ts) 的 `render()` 方法中，系统使用高分辨率 DPR 缩放与指数阻尼相机，严格按真实空间遮挡关系由下至上分层绘制：

| 层次 | 渲染职责 | 关键方法 / 模块 |
| :---: | :--- | :--- |
| **L1** | 机场草坪、停机坪底板与城市地坪 | `drawLandAndTurf` |
| **L2** | **周边城市地标层**：国家会展中心「四叶草」、虹桥商务区 18 栋核心商业体与 71 路中运量 BRT 专道 | `drawSurroundingLandmarks`（[landmarks.ts](../src/render/landmarks.ts)） |
| **L3** | 地下地铁隧道底床（位于滑行道与建筑下方） | `drawMetroTunnelBed`（`showMetro`） |
| **L4** | 停机坪、OSM 滑行道沥青、等待线与黄色中线（AABB 视口裁剪） | `drawApronsAndTaxiways` |
| **L5** | 双平行跑道、内移入口标记、夜景边灯与进近跑兔灯 | `drawRunways` |
| **L6** | 异步按需加载的多级 OSM 城市路网（地道→地面→高架匝道→高速）、车流、红绿灯、出租车蓄车池与枢纽公交 | `drawHighwaysAndTraffic`（`showRoads` + `strokeVisibleRoads`） |
| **L7** | 真实 OSM 铁路网与 16 股道（高速场 + 综合场）8/16 节编组动车组 | `drawRailAndTrains` |
| **L8** | **OSM 实心建筑层**：`Path2D` 预编译缓存绘制 T1/T2 航站楼、候车大厅、GTC、公交枢纽、机库、FBO、塔台与投影 | `drawSolidBuildings`（`getCachedSolidBuildings`） |
| **L9** | **半透明站台雨棚分离层**：特意置于动车组与实心建筑之后，让 16 股道与进出站复兴号在雨棚下清晰可见 | `drawPlatformCanopies`（`getCachedCanopies`） |
| **L10** | **地下轨交 X 光透视与高对比度列车层**：覆盖屋顶之上，确保 2/10/17 号线与市域机场线列车清晰可追踪 | `drawMetroXRayAndTrains`（`showMetro`） |
| **L11** | 空铁换乘静态通廊指示（`showTransfers`）与**常驻可点击地铁/公交站点标记层** | `drawTransferCorridors` & `drawStationMarkers` |
| **L12** | **选中实体路径与空铁换乘动态引导层**：选中飞机的滑行/进近/复飞轨迹、列车路径及带绿/琥珀/玫红风险等级的换乘流光路线 | `drawSelectedEntityPath` & `drawActiveTransferRoute`（[pathOverlay.ts](../src/render/pathOverlay.ts)） |
| **L13** | 伸缩廊桥动画、摆渡车/加油车/行李牵引车与接地白烟粒子 | `drawJetbridgesAndParticles` |
| **L14** | 地面滑行/停靠飞机与顶推牵引车 | `drawPushbackTug` & `drawAircraft`（[liveries.ts](../src/render/liveries.ts)） |
| **L15** | 拍机点摄影师闪光灯与 8 处彩蛋信标光环 | `drawEasterEggDetails` |
| **L16** | 空中阶段飞机（`APPROACH` / `GO_AROUND` / `CLIMB_OUT`，带高度偏移阴影以确保浮于屋顶之上） | `drawAircraft` |
| **L17** | 随风向漂移的世界空间云雾层 | `drawWorldWeather`（`showWeatherFx`） |
| **L18** | 退出世界矩阵后的**屏幕空间清晰悬浮标牌**、黄昏/夜景氛围滤镜与雨滴/雷暴特效 | `drawScreenLabels` & `drawScreenRain` |

---

## 7. 多模态交互基础设施与自动化测试

- **交互式空铁换乘评估（[src/data/transferHelper.ts](../src/data/transferHelper.ts)）**：针对选中航班或高铁车次，自动匹配时间窗内可衔接的跨模态班次，结合步行时间（如虹桥站↔T2 B1 通廊或 T1 地铁换乘）、安检预留时间与时刻缓冲，输出 `充裕(GREEN)` / `紧凑(AMBER)` / `紧张(ROSE)` 三级风险评估，并联动 `pathOverlay.ts` 在地图上高亮动态引导路径。
- **空间化 Web Audio 声景（[src/audio/soundscape.ts](../src/audio/soundscape.ts)）**：零外部音频素材，纯 Web Audio API 合成机坪底噪、雨声滤波与雷暴轰鸣、起飞推力（`playTakeoffWhoosh`）、接地轮胎冲击（`playTouchdown`）、高铁发车 IGBT 变频加速声（`playHsrDepart`）及复飞拉起音效（`playGoAround`）；通过 `computeSpatialGain()` 按实体与相机中心距离及缩放级别平滑衰减，且在标签页切入后台时自动淡出并挂起 `AudioContext`。
- **偏好持久化、URL 视角同步与拍机纪念卡**：
  - [src/ui/preferences.ts](../src/ui/preferences.ts) 将图层开关、昼夜主题与 8 处已解锁彩蛋持久化至 `localStorage`，并通过 URL 查询参数同步相机坐标、缩放、仿真时刻与预设视角，方便一键分享当前机位；
  - [src/ui/photoCard.ts](../src/ui/photoCard.ts) 利用离屏 Canvas 将当前主画布叠加航空摄影取景框、ZSSS METAR 与运行流向信息栏，一键导出 `tinysha-ZSSS-YYYYMMDD-HHMMSS.png` 拍机纪念卡。
- **单元测试与持续集成（Vitest + GitHub Actions）**：通过 `npm test`（Vitest）覆盖坐标投影、METAR 解析、Python 字面量解析器、滑行道寻路、空铁换乘风险评估、HTML 转义与偏好序列化等核心逻辑，并由 [.github/workflows/ci.yml](../.github/workflows/ci.yml) 在每次 push / PR 自动执行 `tsc --noEmit`、`npm test` 与 `npm run build`。
