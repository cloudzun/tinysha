# 从 0 到 1 复刻 TinySHA：实现拆解、个人数据定制与“换一座机场”实战指南

> 本文档是一份面向高校师生、工程工作坊与独立开发者的**系统化教学复刻手册**。它将带你完整理解 **TinySHA（微缩上海虹桥国际机场与综合交通枢纽实时仿真）** 的设计动机、6 个渐进式工程实现阶段，手把手教你 **导入自己的飞行记录 CSV** 与 **复用 12306 每日自动刷新管线**，并指导你把这套代码库改造为你家乡的任意微缩机场（如 `TinyPEK` / `TinyCAN` / `TinyTFU` / `TinyPVG`）。
>
> 延伸阅读：[纯直读观景手册](./USER_GUIDE.md) · [系统架构解析](./ARCHITECTURE.md) · [数据源选型与合规说明](./DATA_SOURCES.md) · [项目快速开始](../README.md)

---

## 一、项目背景与教学定位

### 1.1 缘起：为什么中国机场不能直接照搬 Tiny SFO？

TinySHA 的灵感源自 Hacker News 上爆火的微缩实时机场项目 [Tiny SFO](https://tinysfo.com/)（旧金山国际机场微缩视图）。当你试图把 Tiny SFO 的架构直接“平移”到中国大陆机场时，会立刻遇到三个现实差异：

1. **免费社区 ADS-B 地面与低空覆盖几乎为零**：Tiny SFO 依赖北美高度密集的民间 ADS-B 接收网络（如 OpenSky、`adsb.fi`、`adsb.lol`），能直接拿到滑行道与停机位的实时坐标。但在中国大陆，实测虹桥（`ZSSS` / `SHA`）周边免费社区 ADS-B 可见架次常年趋近于 **0**，且涉及严格的无线电合规红线（详见 [DATA_SOURCES.md](./DATA_SOURCES.md)）。
2. **没有公开的 LiveATC 塔台语音流**：我国法律法规严禁采集、录制并在互联网公开发布航空指挥无线电通话，因此不能照搬北美项目的 LiveATC 语音转写。TinySHA 转而采用**虚拟调度文字日志（Dispatch Log） + 纯 Web Audio API 程序化声景**来还原机场氛围。
3. **中国枢纽独一无二的“四网融合”超级场景**：美国机场大多以公路接驳为主，而上海虹桥是世界罕见的**综合交通超级枢纽**——东侧是双平行跑道与 T1/T2/FBO 航站区，西侧无缝衔接亚洲最繁忙的高铁站 **上海虹桥站（高速场 + 综合场 16 股道、当日开行 773 趟去重跨线列车）**，地下穿越 **地铁 2 / 10 / 17 号线与 160 km/h 市域机场线**，外围则是多级高架路网、**35 条枢纽在运公交与长三角快巴**、71 路中运量 BRT 与国家会展中心「四叶草」。

因此，TinySHA 聚焦**纯粹直读观察**体验，探索出一条**“真实地理几何（OSM） + 实时公开气象（METAR） + 脱敏班表/每日自动刷新数据驱动的离散事件多模态仿真”**的中国本土化技术路线：零 API Key 即可免费运行 **853 班单日虹桥全景航班（含 173 班个人飞行足迹）** + **773 趟 12306 每日刷新高铁时刻表** + **35 条枢纽公交** + **实时 `ZSSS` METAR 风向跑道流向**。

### 1.2 为什么选择原生 HTML5 Canvas 2D + TypeScript + Vite？

查看 [package.json](../package.json) 你会发现，整个项目**没有任何运行时第三方依赖**（`dependencies` 为空，仅在 `devDependencies` 中使用 `vite`、`typescript` 和 `vitest`），没有引入 Three.js、Cesium、Mapbox 或 Leaflet 等重型 3D/地图框架。在教学场景下，这一选型有四个决定性优势：

- **学习曲线平滑、代码 100% 透明**：从 WGS-84 经纬度投影、矩阵翻转到 AABB 视口裁剪，每一行数学与渲染逻辑都清晰可见，没有“黑盒 SDK 调包”。
- **60fps 性能完全可控**：借助 `Path2D` 预编译、分级道路合批描边与异步代码分割，普通轻薄本与手机浏览器也能流畅跑满高刷帧率。
- **零门槛部署与免费托管**：纯静态前端产物配合一个 70 行的边缘气象代理函数与 GitHub Actions 定时刷新工作流，即可零成本托管到 Cloudflare Pages。
- **一课打通六大计算机核心专业课**：

| 工程能力维度 | 涉及核心知识点 | TinySHA 对应源码模块 |
| :--- | :--- | :--- |
| **计算机图形学** | 平面等距投影、2D 仿射变换矩阵与 Y 轴翻转、DPR 适配、`Path2D` 预编译、AABB 视口裁剪、18 层画家算法 | [hongqiaoMap.ts](../src/world/hongqiaoMap.ts)、[renderer.ts](../src/render/renderer.ts)、[staticGeometry.ts](../src/render/staticGeometry.ts) |
| **图论与数据结构** | 线段求交建图、BFS 最大连通分量、带前驱状态的堆优化 Dijkstra、转弯角点积惩罚、`WeakMap` + 二分查找 | [taxiGraph.ts](../src/sim/taxiGraph.ts)、[transitSim.ts](../src/sim/transitSim.ts) |
| **离散事件仿真** | 纯净 10 态有限状态机（FSM）、向量点积避让、死锁检测与限时穿透退让、跑道临界区互斥与气象间隔 | [flightSim.ts](../src/sim/flightSim.ts)、[provider.ts](../src/data/provider.ts) |
| **数字音频合成** | Web Audio API 节点图、粉红噪声/带通滤波、包络调制（ADSR）、IGBT 变频扫频、空间距离衰减 | [soundscape.ts](../src/audio/soundscape.ts) |
| **数据工程与自动化** | 12306 零种子双通道发现与熔断保护、原子写盘、幂等 CSV 合并与 FNV-1a 确定性分配、GitHub Actions 定时刷新 | [refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs)、[mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs)、[refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) |
| **全栈安全与工程化** | 环境变量隔离、SSRF 内网白名单、无 `eval` 递归下降解析器、IP 滑动窗口限流、`escapeHtml` 防 XSS、Vitest 与 CI | [vite.config.ts](../vite.config.ts)、[variflightProxy.ts](../server/variflightProxy.ts)、[escapeHtml.ts](../src/ui/escapeHtml.ts)、[ci.yml](../.github/workflows/ci.yml) |

---

## 二、从 0 到 1 复刻的 6 个工程阶段

如果你要从空目录重新手写一遍 TinySHA，建议严格遵循以下 **6 个渐进式阶段**。每个阶段结束都能得到一个可运行、可肉眼验证的里程碑版本。

```mermaid
flowchart LR
    S1["Stage 1<br/>地理投影与 OSM 底座"] --> S2["Stage 2<br/>滑行道建图与 Dijkstra"]
    S2 --> S3["Stage 3<br/>纯净 10 态飞机与防碰撞"]
    S3 --> S4["Stage 4<br/>高铁/地铁/35条公交与数据管线"]
    S4 --> S5["Stage 5<br/>18 层渲染优化与声景"]
    S5 --> S6["Stage 6<br/>BFF 安全、单测与部署"]
```

---

### Stage 1 · 地理投影与真实地图底座

**对应源码**：[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts)、[scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)、[scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs)

#### 1.1 ARP 局部等距米制展开公式
在单个机场与综合枢纽尺度（约 `6 km × 6 km`）内，地球曲率带来的误差小于米级，完全不需要复杂的 Web Mercator 瓦片金字塔。TinySHA 以虹桥机场基准点（ARP：`ARP_LAT = 31.1980`，`ARP_LON = 121.3340`）为原点 `(0, 0)`，建立**东为 `+x`、北为 `+y`、单位为米**的右手平面直角坐标系：

$$
x = (\text{lon} - \text{ARP\_LON}) \times \text{METERS\_PER\_DEG\_LON}
$$

$$
y = (\text{lat} - \text{ARP\_LAT}) \times \text{METERS\_PER\_DEG\_LAT}
$$

在 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中，常量取值为 `METERS_PER_DEG_LAT = 111132`、`METERS_PER_DEG_LON = 95120`（通用近似公式为 $111320 \times \cos(\text{lat})$），并由 `latLonToWorld(lat, lon)` 与 `worldToLatLon(x, y)` 实现双向转换。全系统所有尺寸均采用真实米数——东跑道 `3400 m × 45 m`、西跑道 `3300 m × 60 m`、A320 翼展 `35.8 m`、16 节复兴号动车组编组长度与 OSM 航站楼外墙严丝合缝。

#### 1.2 `ctx.scale(zoom, -zoom)` Y 轴翻转陷阱与标准三行解法
HTML5 Canvas 的默认像素坐标系是 **`+y` 向下**，而地理世界坐标系是 **`+y` 向北（向上）**。因此相机矩阵在 [src/render/renderer.ts](../src/render/renderer.ts) 的 `render()` 中执行：

```ts
ctx.translate(rect.width / 2, rect.height / 2);
ctx.scale(this.camera.zoom, -this.camera.zoom); // 翻转 Y 轴使正北朝上
ctx.translate(-this.camera.x, -this.camera.y);
```

**教学高频踩坑点**：直接 `ctx.rotate(rad)` 绘制机头朝 `-y` 的精灵会导致上下镜像且逆时针反向旋转。标准三行解法（见 [src/render/liveries.ts](../src/render/liveries.ts) 中的 `drawAircraft()`）：

```ts
ctx.translate(ac.x, ac.y);                // 1. 平移到世界坐标
ctx.scale(1, -1);                         // 2. 局部再次翻转 Y 轴，抵消相机翻转
ctx.rotate((ac.heading * Math.PI) / 180); // 3. 恢复标准罗盘顺时针航向：0°=北, 90°=东, 180°=南, 270°=西
```

同理，所有文字标牌（跑道号、航班号与星标 `✦`、动车车次、地铁/公交站点）都在 `ctx.restore()` 退出世界矩阵后，经 `worldToScreen()` 换算为屏幕坐标，在 `drawScreenLabels()` 中统一绘制。

#### 1.3 用 OSM 抓取脚本提取真实枢纽底图
- [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) → 生成 `src/data/osm-hub-geometry.json`（31 栋建筑、70 个带引导线的停机位、301 段滑行道、2 条跑道、260 段铁路线与 6 个站点 POI）。
- [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) → 生成 `src/data/osm-roads.json`（1,318 条多级道路、18 条车流路径、18 处路名、6 条公交走廊与 6 处信号灯）。

---

### Stage 2 · 滑行道拓扑建模与图论寻路

**对应源码**：[src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts)

#### 2.1 自动拓扑建图流水线（`buildOsmGraph`）
1. **跑道离散化与线段求交打断**：将 `OSM_TAXIWAYS` 与按 60 m 步长切分的 `RUNWAYS` 中心线汇入 `segs`，查找交叉点并对距离 `< 3.5 m` 的 T 型路口端点自动打断。
2. **节点吸附与最大连通分量清洗**：将间距 `< 3.5 m` 的端点合并为同一拓扑节点；运行 BFS 仅保留**最大连通分量**，剔除孤立碎片，并标注 `kind: 'gate' | 'apron' | 'taxiway' | 'hold' | 'runway'`。
3. **停机位挂载与跑道特征自动发现**：为 70 个 `OSM_STANDS` 计算航站楼外墙锚点 `wallAnchor` 与停靠航向 `parkedHeading`，动态挂载至最近机坪边；自动推导双跑道起飞对正点（`TAKEOFF_LINEUP_NODES`）、高速脱离道（`RUNWAY_EXIT_NODE_IDS`）及等待线（`HOLD_SHORT_POINTS` / `HOLD_SHORT_BARS`）。

#### 2.2 跑道避让 + 转弯惩罚扩展 Dijkstra
`findTaxiPath(startId, endId, avoidRunways = true)` 采用**二叉最小堆 + 带前驱节点状态（`key = ${nodeId}|${prevNodeId}`）的扩展 Dijkstra**，施加三项约束：
1. **禁止穿行其他停机位**：`if (vNode.kind === 'gate' && edge.to !== endId) continue;`
2. **跑道纵向重罚、正交横穿放行**：`avoidRunways = true` 时，跑道纵向边代价乘以 **`40` 倍**；单点正交横穿跑道联络道仅附加轻微惩罚 **`+45`**，兼顾安全与 T1 跨跑道通行。
3. **平滑转弯惩罚（`turnPenalty`）**：掉头或锐角折返（`dot < -0.35`）加罚 **`+240`**，大于约 75° 的急转（`dot < 0.25`）加罚 **`+35`**，使飞机自然贴合滑行道圆角。

---

### Stage 3 · 纯净 10 态离散事件状态机与防碰撞调度

**对应源码**：[src/sim/flightSim.ts](../src/sim/flightSim.ts)、[src/data/provider.ts](../src/data/provider.ts)

#### 3.1 纯净 10 态飞机生命周期（`FlightPhase`）
[src/data/provider.ts](../src/data/provider.ts) 定义了统一的 `FlightDataProvider` 接口与 **10 个离散运行状态 `FlightPhase`**（并附带 `myFlownCount` / `myLastFlownDate` 个人飞行足迹字段）：

```mermaid
stateDiagram-v2
    [*] --> APPROACH
    APPROACH --> LANDING_ROLL: 触地（烟雾粒子 + 接地音效）
    LANDING_ROLL --> TAXI_IN: 减速并从快速脱离道滑出
    TAXI_IN --> PARKED: 沿 Dijkstra 路径滑行入位
    PARKED --> PUSHBACK: 廊桥撤离 + 牵引车顶推
    PUSHBACK --> TAXI_OUT: 断脱牵引车
    TAXI_OUT --> HOLD_SHORT: 滑至跑道外等待线排队
    HOLD_SHORT --> LINEUP: 跑道净空与安全间隔满足
    LINEUP --> TAKEOFF: 对正跑道中心线全推力加速
    TAKEOFF --> CLIMB_OUT: 离地爬升离场
    CLIMB_OUT --> [*]
```

`HongqiaoFlightSimulator.update(dtSec)` 逐帧推进 10 态状态机，并通过 `setWeatherCondition()` 让实时 `ZSSS` METAR 直接调控运行物理间隔：`getApproachSpawnScale()` 在 `CLEAR / RAIN / MIST / STORM` 下分别施加 `1.00× / 1.15× / 1.35× / 1.50×` 进近间隔倍率，`getMinTakeoffGapSec()` 将最小起飞间隔调整为 `5 s / 8 s / 11 s / 14 s`。

#### 3.2 前向扇区点积避让（`forwardDot`）与防死锁退让
多架飞机在密集滑行道网络中同时运行时，[src/sim/flightSim.ts](../src/sim/flightSim.ts) 通过以下机制避免追尾、穿模与死锁：
- **扇区向量检测（`trafficBlockKind`）**：基于自身前向向量与他机连线夹角 `forwardDot` 及航向点积 `headingDot` 区分同向跟车、近距汇入、对向右侧肩偏移错车（`+5.2 m`）与交叉口优先级仲裁（跑道队列 > 滑出 > 滑入 > 顶推）。
- **防死锁限时退让（`deadlockBypassSec`）**：若在交叉口被非正前方同向机持续阻塞达 `6 s`，系统自动授予 `3.5 s` 临时低速通过窗口，彻底消除多机互锁。

#### 3.3 跑道互斥放行与跨天时刻表对齐
- **跑道互斥**：`promoteNextHoldShort()` 按入队序号 `holdShortEnteredSeq` 选取排首离场航班，在确认起飞跑道净空且满足最小起飞间隔后自动放行进入 `LINEUP`。
- **跨天时刻表时钟对齐**：`setSimNow()` / `reseedForTime()` 支持拖动时间轴或点击 24 小时潮汐柱跳转至任意时刻；`applyVariFlightFlights()` 将快照中的 `HH:MM` 映射到当前上海日期，确保内置 **853 班全景快照**跨任意日期打开都能准确匹配当前时段波次。

---

### Stage 4 · 多模态联运、路面控流与自动化数据管线

**对应源码**：[src/sim/transitSim.ts](../src/sim/transitSim.ts)、[src/data/hsrTrains.ts](../src/data/hsrTrains.ts)、[src/data/metroSchedule.ts](../src/data/metroSchedule.ts)、[src/data/busSchedule.ts](../src/data/busSchedule.ts)

#### 4.1 四网共享同一套仿真时钟
在 [src/main.ts](../src/main.ts) 中，主循环统一推进 `simClockMs`，同步驱动航空、高铁、地铁与公交：
- **高铁（16 股道 · 773 趟当日车次）**：`HongqiaoTransitSimulator` 读取 12306 每日刷新的 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)，通过 `mapTrackToIndex()` 映射高速场与综合场 16 条股道，并由 `resolveHsrLivery()` 区分智能复兴号、常规复兴号与和谐号涂装。
- **地铁与市域机场线**：[src/data/metroSchedule.ts](../src/data/metroSchedule.ts) 按真实首末班与高峰/平峰间隔推演 2/10/17 号线（6/8 节 A 型车）与 160 km/h 市域机场线（4 节市域 C 型动车组）。
- **35 条枢纽公交与优雅控流**：[src/data/busSchedule.ts](../src/data/busSchedule.ts) 维护东交通中心 9 条、西交通中心（含虹桥客运西站长三角快巴）20 条、T1 公交站 6 条共 **35 条**在运真实线路；`getActiveBusScheduledTrips()` 将路面同屏班车控流在 `MAX_ACTIVE_BUS_TRIPS = 16` 辆（并按 `4 / 7 / 3` 保障三站保底活跃），大屏与站点时刻表则完整直读全部 35 条。
- **机坪勤务车动画**：`GroundServiceVehicle`（摆渡车、加油车、行李牵引车）监听停靠中的 `PARKED` 航班，在画布机坪上自动执行 `PATROL → APPROACH → SERVICING → RETURN` 动画。

#### 4.2 `WeakMap` 累积弧长二分采样优化
[src/sim/transitSim.ts](../src/sim/transitSim.ts) 通过 `WeakMap<Point2D[], PolylineCacheEntry>` 懒缓存每条折线的前缀累积弧长 `cumLens`；每帧调用 `samplePolyline(points, t)` 时只需 $O(\log N)$ 二分查找即可输出精确坐标 `(x, y)` 与切线航向 `heading`。

---

### Stage 5 · 60fps 18 层渲染管线、性能调优与空间声景

**对应源码**：[src/render/renderer.ts](../src/render/renderer.ts)、[src/render/staticGeometry.ts](../src/render/staticGeometry.ts)、[src/render/landmarks.ts](../src/render/landmarks.ts)、[src/render/pathOverlay.ts](../src/render/pathOverlay.ts)、[src/ui/hud.ts](../src/ui/hud.ts)、[src/ui/inspectorView.ts](../src/ui/inspectorView.ts)、[src/audio/soundscape.ts](../src/audio/soundscape.ts)

#### 5.1 精简 18 层画家算法渲染管线（`HongqiaoRenderer.render`）
`render()` 严格按空间遮挡关系由底至顶绘制 18 层（完整对照表见 [ARCHITECTURE.md](./ARCHITECTURE.md#6-精简-18-层-canvas-2d-分层渲染管线)）：
- 底层（L1–L6）：地坪 → 国家会展中心「四叶草」/虹桥商务区/71 路 BRT → 地下地铁底床 → 停机坪/滑行道 → 双跑道 → 异步按需加载的多级 OSM 路网、T2 出租车长龙与枢纽公交；
- 中层（L7–L13）：16 股道动车组 → `Path2D` OSM 实心建筑 → **半透明站台雨棚**（让高铁透现）→ 地下轨交 X 光与列车 → 常驻可点击 `M`/`B` 站点标牌 → 伸缩廊桥/机坪勤务车/烟雾 → 选中实体轨迹引导层；
- 顶层（L14–L18）：地面飞机与顶推车 → 空港一路拍机点摄影师闪光灯（`drawSpotterPlatform`）→ 空中飞机（`APPROACH`/`CLIMB_OUT`）→ 世界云雾 → 退出世界矩阵后的屏幕空间清晰标牌（含个人足迹 `✦` 星标）、昼夜氛围滤镜与雨雷特效。

#### 5.2 四大核心性能调优手段
1. **`osm-roads.json` 异步代码分割懒加载**：`loadOsmRoadsAsync()` 动态 `import('../data/osm-roads.json')`，使首屏主 JS 体积显著瘦身近 `200 kB`，仅在用户开启路网（`R`）或查看公交时按需加载。
2. **`Path2D` 建筑预编译缓存**：[src/render/staticGeometry.ts](../src/render/staticGeometry.ts) 首次渲染时将全部建筑内外环及方向阴影预编译为 `Path2D`。
3. **分级道路 7 桶合批 + AABB 视口裁剪**：静态建筑、滑行道、铁路与 7 桶道路均先经 `boundsIntersect()` 视口裁剪，同桶道路合并为单次 `ctx.stroke()`。
4. **HUD 签名缓存 + 单容器事件委托**：[src/ui/hud.ts](../src/ui/hud.ts) 与 [src/ui/inspectorView.ts](../src/ui/inspectorView.ts) 通过脏检查签名避免 60fps 循环反复重绘 DOM，所有交互按钮由父容器统一事件委托处理。

#### 5.3 纯 Web Audio API 空间化声景
[src/audio/soundscape.ts](../src/audio/soundscape.ts) 零外部音频文件，纯 Web Audio API 合成机坪底噪、实况雨声与远雷（`playDistantThunder`）、起飞推力（`playTakeoffWhoosh`）、接地轮胎声（`playTouchdown`）与复兴号 IGBT 三段升频加速声（`playHsrDepart`），通过 `computeSpatialGain()` 按距相机中心距离与缩放倍率平滑衰减，切屏后台自动挂起 `AudioContext`。

---

### Stage 6 · 全栈 BFF 安全边界、自动化测试与免费部署

**对应源码**：[vite.config.ts](../vite.config.ts)、[server/variflightProxy.ts](../server/variflightProxy.ts)、[functions/api/metar.ts](../functions/api/metar.ts)、[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts)、[src/data/liveSources.ts](../src/data/liveSources.ts)、[tests/](../tests/)、[.github/workflows/ci.yml](../.github/workflows/ci.yml)

#### 6.1 同源 BFF 纵深安全防护
1. **API Key 零前端暴露**：`resolveVariFlightApiKey()` 仅在 Node 服务端读取环境变量或 `.env.local`。
2. **SSRF 主机名白名单**：`/api/readsb` 通过 `isAllowedLocalHost()` 仅放行 `http://` 协议的 `localhost`、`127.0.0.1`、`[::1]` 及 RFC1918 内网地址，拦截对公网与云元数据地址的探测。
3. **零 `eval` 递归下降解析器与有界缓存**：`parsePythonLiteral()` 安全解析飞常准 MCP 返回的 Python 字典字面量；`locationCache` 配置 `30 s` TTL 与 `200` 条上限淘汰。
4. **IP 滑动窗口限流（HTTP 429）**：[vite.config.ts](../vite.config.ts) 对 5 个代理端点分别实施 60 秒滑动窗限流并返回 `Retry-After`。
5. **DOM XSS 转义防护**：[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts) 的 `escapeHtml()` / `escapeAttr()` 覆盖全部动态 HTML 拼接。
6. **前端凭据 `sessionStorage` 隔离**：[src/data/liveSources.ts](../src/data/liveSources.ts) 将临时填写的 API Key 隔离在会话级 `sessionStorage`（`tinysha_secrets_v1`），关闭页面即销毁。

#### 6.2 自动化测试、双工作流与 Cloudflare Pages 免费部署
- 运行 `npm test` 执行 [tests/](../tests/) 下的 Vitest 单元测试套件（覆盖坐标投影、滑行道寻路、实时 METAR 解析、纯净 10 态航班仿真、高铁/公交班表、Python 字面量解析与 DOM XSS 防护）。
- 仓库内置两套 GitHub Actions 工作流：
  - [.github/workflows/ci.yml](../.github/workflows/ci.yml)：每次 `push` / `PR` 自动运行 `npx tsc --noEmit`、`npm test` 与 `npm run build`；
  - [.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml)：每天北京时间 `04:30` 自动刷新 12306 虹桥站高铁时刻表并提交推送。
- 构建时 `vite.config.ts` 的 `closeBundle()` 会将 `data/sample-*.json` 复制到 `dist/data/`；部署到 Cloudflare Pages 时 [functions/api/metar.ts](../functions/api/metar.ts) 自动生效为边缘函数，全栈零费用上线。

---

## 三、实战定制：导入你的个人飞行记录 CSV & 复用 12306 每日刷新

### 3.1 导入你自己的飞行记录 CSV（亮出「✦ 我飞过」航迹）

想在 TinySHA 的微缩虹桥画布、FIDS 大屏和全局搜索里看到**你自己曾经坐过的航班**？只需 3 步即可完成，全程零代码修改：

#### 第 1 步：准备 UTF-8 格式的飞行记录 CSV
从航旅纵横、飞常准或个人飞行日志表格导出 CSV 文件（如 `my-flights.csv`），首行表头包含以下中文列名（列顺序不限，脚本自动兼容 UTF-8 BOM 与双引号转义）：

```csv
日期,航班号,航空公司代码,航空公司,出发机场代码,出发城市,出发机场,到达机场代码,到达城市,到达机场,出发时间,到达时间
2025-10-18,MU5101,MU,东方航空,SHA,上海,上海虹桥国际机场,PEK,北京,北京首都国际机场,08:00,10:15
2026-03-02,MU5722,MU,东方航空,DLU,大理,大理凤仪机场,SHA,上海,上海虹桥国际机场,13:20,16:45
```

#### 第 2 步：运行幂等合并脚本 [scripts/mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs)
```bash
node scripts/mergeFlightRecords.mjs /path/to/my-flights.csv
```
*(如需写入自定义样本文件，可追加第二个参数：`node scripts/mergeFlightRecords.mjs ./my-flights.csv ./data/sample-sha-flights.json`)*

脚本会自动完成以下工作并打印统计汇总：
1. **自动筛选虹桥记录**：仅提取 `出发机场代码 === 'SHA'`（出港 `DEP`）或 `到达机场代码 === 'SHA'`（进港 `ARR`）的记录；
2. **清除旧标记保证幂等**：先清空样本中上一次合并的 `myFlownCount` / `myLastFlownDate`，以后你新增了乘机记录随时重跑都不会重复累加；
3. **聚合与确定性补全**：对已在样本中的航班写入历史乘坐次数与最近日期；对样本原本缺失的航班（例如你去过的冷门通航点），按 FNV-1a 哈希确定性地分配航司主力机型、不冲突的 `B-XXXX` 注册号、T1/T2 航站楼廊桥机位与值机岛，并按 `planTime` 升序写回 [data/sample-sha-flights.json](../data/sample-sha-flights.json)。

#### 第 3 步：启动预览，在 4 处看到你的专属飞行足迹
运行 `npm run dev` 打开页面：
- **FIDS 航显大屏**：点击 **「✦ 我飞过」** 一键筛选所有乘过的航班，每行带 **`✦ 飞过×N`** 徽章；
- **2D 画布悬浮标牌**：正在场内滑行或起降的已乘航班呼号旁会亮起精致星标 **`✦`**；
- **飞机详情检视卡**：点击该飞机即可看到 **「我的飞行足迹（乘坐次数与最近日期）」**；
- **全局快捷搜索（`⌘K`）**：直接输入 **`我飞过`** 即可列出并定位你的航班。

---

### 3.2 复用 12306 每日自动刷新管线（适配任意国内高铁站）

如果你希望让自己的仓库每天自动同步最新 12306 当日车次，或将其迁移到其他车站（如北京南站 `VNP`、广州南站 `IZQ`、成都东站 `ICW`）：

1. **本地调试与常用参数**：
   ```bash
   # 先用 --limit=20 小样本快速测试连通性（受 <300 熔断保护，绝不会覆盖正式快照）
   node scripts/refresh-aoh-12306.mjs --limit=20

   # 跳过 rail.re 仅刷新 12306 时刻表（速度更快）
   node scripts/refresh-aoh-12306.mjs --skip-emu

   # 指定日期全量刷新并开启严格校验（若 <300 趟则以非 0 退出码告警）
   node scripts/refresh-aoh-12306.mjs --date=2026-12-31 --strict
   ```
2. **复用至其他高铁站**：
   - 修改 [scripts/refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs) 顶部的 `STATION_NAME`（如 `'北京南'`）、`STATION_CODE`（如 `'VNP'`）与 `AOH_CORRIDOR_SPOKES`（目标车站辐射的周边骨干方向站码），并按目标车站规模微调安全熔断阈值 `MIN_VALID_TRAINS`（例如中型站可调为 `80`）及 `inferFallbackYardAndTrack()` 中的南北方向城市关键字与股道区间。
3. **开启 GitHub Actions 无人值守每日刷新**：
   - Fork 或推送仓库至 GitHub 后，确保仓库 **Settings → Actions → General → Workflow permissions** 具备 `Read and write permissions`（工作流文件 [.github/workflows/refresh-hsr.yml](../.github/workflows/refresh-hsr.yml) 已声明 `permissions: { contents: write }`）。
   - 工作流将在每天 **北京时间 04:30**（`cron: '30 20 * * *'` UTC）以 `--strict` 模式自动拉取最新当日车次并在检测到差异时自动 commit & push；也可随时在 GitHub 仓库的 **Actions → Daily Refresh AOH HSR Timetable → Run workflow** 中手动指定日期触发。

---

## 四、实战：如何“换一座机场”复刻成你家乡的微缩枢纽？

把 TinySHA 改成 **TinyPEK（北京首都）**、**TinyCAN（广州白云）**、**TinyTFU（成都天府）** 或 **TinyPVG（上海浦东）**，不需要重写仿真引擎和渲染管线——只需沿着下面的 **6 步改造检查表** 逐项替换地理坐标、OSM 数据、跑道拓扑、气象站与本地班表。

### 常见中国枢纽机场投影参数速查表

经度缩放因子按当地基准纬度 $\phi$ 计算：

$$
\text{METERS\_PER\_DEG\_LON} \approx \text{round}\!\left(111320 \times \cos\!\left(\phi \times \frac{\pi}{180}\right)\right)
$$

| 目标项目 | 机场名称 | IATA / ICAO | 推荐 `ARP_LAT` | 推荐 `ARP_LON` | `METERS_PER_DEG_LON` | 跑道布局特色 |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **TinySHA**（参照） | 上海虹桥 | `SHA` / `ZSSS` | `31.1980` | `121.3340` | `95120` | 2 条南北平行跑道 + 16 股道虹桥站 |
| **TinyPEK** | 北京首都 | `PEK` / `ZBAA` | `40.0799` | `116.6031` | `85176` | 3 条南北平行跑道（`18L/36R`、`18R/36L`、`01/19`）+ 首都机场线 |
| **TinyCAN** | 广州白云 | `CAN` / `ZGGG` | `23.3924` | `113.2988` | `102171` | 多条南北平行跑道（`01/19`、`02L/20R`、`02R/20L` 等）+ 地铁 3 号线 |
| **TinyTFU** | 成都天府 | `TFU` / `ZUTF` | `30.3125` | `104.4414` | `96101` | 「两纵一横」3 跑道（`01/19`、`02/20`、`11/29`）+ 蓉昆高铁下穿航站楼 |
| **TinyPVG** | 上海浦东 | `PVG` / `ZSPD` | `31.1443` | `121.8083` | `95275` | 4/5 条平行跑道 + 卫星厅 S1/S2 + 磁浮线与市域机场线 |

---

### 6 步改造检查表

#### Step 1 · 修改基准点 `ARP_LAT` / `ARP_LON` 与 `METERS_PER_DEG_LON`
- [ ] 修改 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 顶部的 `ARP_LAT`、`ARP_LON` 与 `METERS_PER_DEG_LON`（`METERS_PER_DEG_LAT` 可保持 `111132`）。
- [ ] 同步修改 [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 与 [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 中同名的 4 个投影常量，确保抓取脚本抽稀时的米制精度与运行期一致。

```ts
// 示例：改造为北京首都机场 TinyPEK（src/world/hongqiaoMap.ts）
export const ARP_LAT = 40.0799;
export const ARP_LON = 116.6031;
const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON = Math.round(111320 * Math.cos((ARP_LAT * Math.PI) / 180)); // 85176
```

#### Step 2 · 替换 Overpass `BBOX` 重跑 OSM 数据抓取脚本
- [ ] 以你的 `ARP_LAT` / `ARP_LON` 为中心，按南北 `±0.030°`（约 ±3.3 km）、东西 `±0.035°`（大型多跑道机场可放宽至 `±0.045°`）设置包围盒：
  - 修改 [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 中的 `BBOX`、`CORE`、`CANOPY_BOX`、`RAIL_BOX`、`AIRFIELD_BOX`、`OVERPASS_QUERY`、`NAME_RE` 及 `DEFAULT_TRANSIT_POIS`。
  - 修改 [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 中的 `ROAD_BOX`、`CORE_BOX` 与 `OVERPASS_QUERY`。
- [ ] 在终端重新抓取生成新的真实矢量几何：
  ```bash
  node scripts/fetch-osm-hub.mjs
  node scripts/fetch-osm-roads.mjs
  ```
- [ ] 检查生成的 `src/data/osm-hub-geometry.json` 与 `src/data/osm-roads.json`：确认 `buildings`、`runways`、`taxiways`、`stands` 均非空。

#### Step 3 · 重建目标机场的跑道、停机位与滑行道拓扑
- [ ] 在 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中：
  - 更新 `RUNWAYS` 数组（将 `ref` 匹配规则改为目标机场真实跑道号，如 `01/19`、`02L/20R`，并更新 `width`、`surface` 与兜底端坐标）；
  - 更新 `CAMERA_PRESETS`（将 7 个机位坐标对准新机场的航站楼、跑道与交通中心）及 `SPOTTER_SPOT_POS`（当地著名拍机点位置）；
  - 按需替换或精简 `METRO_LINES`、`METRO_STATIONS`、`BUS_HUBS` 与 `RAIL_TRACKS`（若目标机场无相邻高铁站，可隐藏 `RAIL_TRACKS`）。
- [ ] 在 [src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts) 中：
  - 更新航站楼名称匹配（用于停机位廊桥 `wallAnchor` 计算）与 `WIDEBODY_STANDS` 宽体机位编号集合；
  - 检查 `TAKEOFF_LINEUP_NODES`、`RUNWAY_EXIT_NODE_IDS` 与 `HOLD_SHORT_POINTS` 所引用的跑道索引与方向键。
  - *进阶提示*：如果改造像成都天府 `TFU` 这样含东西向侧风跑道（`11/29`）的机场，需在 `discoverRunwayExits()` 中沿真实跑道方向向量做点积。

#### Step 4 · 替换气象站 ICAO 代码与跑道风向规则
- [ ] 将全仓气象查询的 `ZSSS` 替换为目标机场 4 字母 ICAO 代码（如 `ZBAA` / `ZGGG` / `ZUTF` / `ZSPD`）：
  1. [vite.config.ts](../vite.config.ts)：更新 `FALLBACK_METAR` 与 `/api/metar` 中的上游查询 URL；
  2. [functions/api/metar.ts](../functions/api/metar.ts)：同步更新线上边缘函数的 `FALLBACK_METAR` 与上游请求 URL；
  3. [src/data/metar.ts](../src/data/metar.ts)：更新默认 `icaoId` 和兜底 `rawOb`；若目标跑道并非南北向，同时修改 `computeFlowFromWind(wdir)` 的顺逆风角度分界线。

#### Step 5 · 替换离线班表样本、基地航司、地标与个人飞行记录
- [ ] **航司与涂装**：在 [src/data/airlines.ts](../src/data/airlines.ts) 补充当地主基地航司（如首都国航 `CA`、白云南航 `CZ`、天府川航 `3U`/国航 `CA`）及其特色彩绘。
- [ ] **离线航班与轨交/公交样本**：
  - 更新 [src/data/schedule.ts](../src/data/schedule.ts) 中的 `HONGQIAO_SCHEDULE`（以及 `preferredGate` 对应的真实新机位号）；
  - 替换 [data/sample-sha-flights.json](../data/sample-sha-flights.json)（可配合 `scripts/mergeFlightRecords.mjs` 将筛机场条件由 `SHA` 改为目标三字码以导入个人飞行足迹）；
  - 按需更新 [src/data/metroSchedule.ts](../src/data/metroSchedule.ts)、[src/data/busSchedule.ts](../src/data/busSchedule.ts) 及高铁时刻表；
  - 若需要接飞常准或 FR24 实况，同步修改 [server/variflightProxy.ts](../server/variflightProxy.ts) 的 `SHA_CORRIDORS` 与 [vite.config.ts](../vite.config.ts) 中 `/api/fr24` 的经纬度 `bounds`。
- [ ] **周边城市地标**：修改 [src/render/landmarks.ts](../src/render/landmarks.ts)（把「四叶草」与虹桥商务区换成你家乡机场周边的特色建筑或道路地标）。

#### Step 6 · 回归测试、构建并部署到 Cloudflare Pages
- [ ] 同步更新 [tests/mapAndGraph.test.ts](../tests/mapAndGraph.test.ts)（校验新 `ARP_LAT` / `ARP_LON` 与新滑行道图连通性）及 [tests/metar.test.ts](../tests/metar.test.ts)（如有修改风向逻辑）。
- [ ] 本地运行全套验收命令，确保零类型错误、全部单测通过且产物体积健康：
  ```bash
  npx tsc --noEmit && npm test && npm run build
  ```
- [ ] 推送到你自己的 GitHub 仓库，在 **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** 中配置：
  - **Build command**：`npm run build`
  - **Build output directory**：`dist`
  - **环境变量**：建议仅配置 `NODE_VERSION = 22`（匹配 `vite@6` / `vitest@5`），**切勿**在线上暴露个人商业 API Key
- [ ] 访问分配的 `*.pages.dev` 域名，打开浏览器开发者工具验证 `/api/metar` 返回新机场实时气象、飞机沿新 OSM 滑行道无穿模滑行起降。

---

## 五、推荐教学排课方案（4 周 / 8 课时实战大纲）

本方案可直接用于高校计算机/软件工程专业**综合实训课、前端图形学专题课或开源开发训练营**（每周 2 课时讲授与研讨 + 4–6 小时课后编码实践）。

| 周次 | 课程主题 | 重点阅读源码 | 动手实验作业 | 量化验收标准 |
| :---: | :--- | :--- | :--- | :--- |
| **第 1 周**<br/>*(课时 1–2)* | **地理投影、OSM 矢量采集与 Canvas 2D 相机** | [hongqiaoMap.ts](../src/world/hongqiaoMap.ts)<br/>[fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)<br/>[renderer.ts](../src/render/renderer.ts) | 1. 手写 `latLonToWorld` / `worldToLatLon` 及单测；<br/>2. 实现支持鼠标滚轮定点缩放、拖拽平移与指数阻尼的 Canvas 相机；<br/>3. 渲染 OSM 跑道与建筑，画出朝向 `0°/90°/180°/270°` 的测试飞机（攻克 `scale(1, -1)` 翻转陷阱）。 | - 往返坐标误差 `< 1e-6°`；<br/>- 缩放平移帧率稳定 60fps；<br/>- 4 个罗盘朝向精灵无镜像、无反旋，屏幕文字清晰不倒置。 |
| **第 2 周**<br/>*(课时 3–4)* | **滑行道图论建模、Dijkstra 寻路与纯净 10 态仿真** | [taxiGraph.ts](../src/sim/taxiGraph.ts)<br/>[flightSim.ts](../src/sim/flightSim.ts)<br/>[provider.ts](../src/data/provider.ts)<br/>[metar.ts](../src/data/metar.ts) | 1. 复现 `buildOsmGraph` 与带 `turnPenalty` / 跑道避让惩罚的 `findTaxiPath`；<br/>2. 实现纯净 10 态 `FlightPhase` 闭环、`forwardDot` 前向避让与 `deadlockBypassSec` 防死锁；<br/>3. 接入实时 `ZSSS` METAR 报文解析与风向自动跑道切换、气象间隔联动。 | - 任意机位到起飞点可寻得连通路径且不沿跑道纵向滑行；<br/>- 连续高速仿真 10 分钟无滑行死锁、无双机同占跑道；<br/>- 通过 `flightSim.test.ts`、`mapAndGraph.test.ts` 与 `metar.test.ts`。 |
| **第 3 周**<br/>*(课时 5–6)* | **多模态时空耦合、60fps 渲染优化与空间声景** | [transitSim.ts](../src/sim/transitSim.ts)<br/>[busSchedule.ts](../src/data/busSchedule.ts)<br/>[staticGeometry.ts](../src/render/staticGeometry.ts)<br/>[soundscape.ts](../src/audio/soundscape.ts) | 1. 用 `WeakMap` + 二分查找实现 `samplePolyline`，驱动 773 趟高铁、地铁与 35 条公交（含 `≤16` 辆路面优雅控流）共享时钟；<br/>2. 引入 `Path2D` 建筑缓存、AABB 视口裁剪与 `osm-roads.json` 动态 `import()` 懒加载，对比性能剖析前后耗时；<br/>3. 编写纯 Web Audio 合成器实现雨声与起飞/接地/高铁空间音效。 | - 开启路网前首屏主 bundle 减小 >150 kB；<br/>- 放大局部机位时视口外静态几何全部跳过；<br/>- 切屏后台自动静音挂起 `AudioContext`。 |
| **第 4 周**<br/>*(课时 7–8)* | **数据自动化管线、全栈 BFF 安全与“换一座机场”结课实战** | [mergeFlightRecords.mjs](../scripts/mergeFlightRecords.mjs)<br/>[refresh-aoh-12306.mjs](../scripts/refresh-aoh-12306.mjs)<br/>[vite.config.ts](../vite.config.ts)<br/>[variflightProxy.ts](../server/variflightProxy.ts)<br/>[escapeHtml.ts](../src/ui/escapeHtml.ts)<br/>[ci.yml](../.github/workflows/ci.yml) | 1. 为本地 BFF 补齐 IP 限流（429）、SSRF 白名单与 `parsePythonLiteral` 递归下降解析；<br/>2. 导入个人飞行记录 CSV 并验证 FIDS「✦ 我飞过」足迹与 12306 定时刷新脚本安全熔断；<br/>3. 分组自选一座家乡机场（如 `PEK`/`CAN`/`TFU`/`PVG`），按第四章 6 步指南完成复刻、跑通 CI 并部署至 Cloudflare Pages 路演。 | - 故意注入 `<script>` 航班名与 `169.254.169.254` SSRF 地址均被拦截；<br/>- `npx tsc --noEmit && npm test && npm run build` 全绿；<br/>- 线上 `*.pages.dev` 可访问且实时拉取目标机场 METAR。 |

### 结课答辩推荐评分权重

| 评分维度 | 权重 | 核心考察点 |
| :--- | :---: | :--- |
| **地理与仿真准确度** | `35%` | 新机场投影比例准确、滑行道连通无漂移、10 态进离场与实时风向跑道切换正常 |
| **工程质量与性能优化** | `25%` | 遵循 18 层渲染、懒加载、`Path2D`/AABB 优化与路面控流，无内存泄漏与 HUD 闪烁 |
| **数据管线与安全测试** | `20%` | 零硬编码密钥、完备 XSS/SSRF/限流防护、个人 CSV / 定时刷新管线规范并通过 CI |
| **本地特色与文档表达** | `20%` | 融入当地基地航司、周边地标、特色轨交或公交快巴，并附清晰部署演示文档 |
