# 从 0 到 1 复刻 TinySHA：项目背景、实现拆解与“换一座机场”实战指南

> 本文档是一份面向高校师生、工程工作坊与独立开发者的**系统化教学复刻手册**。它将带你完整理解 **TinySHA（微缩上海虹桥国际机场与综合交通枢纽实时仿真）** 的设计动机、6 个渐进式工程实现阶段，并手把手教你把这套代码库改造为你家乡的任意微缩机场（如 `TinyPEK` / `TinyCAN` / `TinyTFU` / `TinyPVG`）。
>
> 延伸阅读：[系统架构解析](./ARCHITECTURE.md) · [数据源选型与合规说明](./DATA_SOURCES.md) · [项目快速开始](../README.md)

---

## 一、项目背景与教学定位

### 1.1 缘起：为什么中国机场不能直接照搬 Tiny SFO？

TinySHA 的灵感源自 Hacker News 上爆火的微缩实时机场项目 [Tiny SFO](https://tinysfo.com/)（旧金山国际机场微缩视图）。当你试图把 Tiny SFO 的架构直接“平移”到中国大陆机场时，会立刻遇到三个现实差异：

1. **免费社区 ADS-B 地面与低空覆盖几乎为零**：Tiny SFO 依赖北美高度密集的民间 ADS-B 接收网络（如 OpenSky、`adsb.fi`、`adsb.lol`），能直接拿到滑行道与停机位的实时坐标。但在中国大陆，实测虹桥（`ZSSS` / `SHA`）周边免费社区 ADS-B 可见架次常年趋近于 **0**，且涉及严格的无线电合规红线（详见 [DATA_SOURCES.md](./DATA_SOURCES.md)）。
2. **没有公开的 LiveATC 塔台语音流**：我国法律法规严禁采集、录制并在互联网公开发布航空指挥无线电通话，因此不能照搬北美项目的 LiveATC 语音转写。TinySHA 转而采用**虚拟调度文字日志（Dispatch Log） + 纯 Web Audio API 程序化声景**来还原机场氛围。
3. **中国枢纽独一无二的“四网融合”超级场景**：美国机场大多以公路接驳为主，而上海虹桥是世界罕见的**综合交通超级枢纽**——东侧是双平行跑道与 T1/T2/FBO 航站区，西侧无缝衔接亚洲最繁忙的高铁站 **上海虹桥站（高速场 + 综合场 16 股道、日均 620 趟去重跨线列车）**，地下穿越 **地铁 2 / 10 / 17 号线与 160 km/h 市域机场线**，外围则是多级高架路网、枢纽公交、71 路中运量 BRT 与国家会展中心「四叶草」。

因此，TinySHA 并没有做成“套壳雷达地图”，而是探索出一条**“真实地理几何（OSM） + 实时公开气象（METAR） + 脱敏班表/实况驱动的离散事件多模态仿真”**的中国本土化技术路线：零 API Key 即可免费运行 **777 班单日虹桥教学航班样本** + **620 趟高铁时刻表** + **实时 ZSSS METAR 风向跑道调度**。

### 1.2 为什么选择原生 HTML5 Canvas 2D + TypeScript + Vite？

查看 [package.json](../package.json) 你会发现，整个项目**没有任何运行时第三方依赖**（`dependencies` 为空，仅在 `devDependencies` 中使用 `vite`、`typescript` 和 `vitest`），没有引入 Three.js、Cesium、Mapbox 或 Leaflet 等重型 3D/地图框架。在教学场景下，这一选型有四个决定性优势：

- **学习曲线平滑、代码 100% 透明**：从 WGS-84 经纬度投影、矩阵翻转到 AABB 视口裁剪，每一行数学与渲染逻辑都清晰可见，没有“黑盒 SDK 调包”。
- **60fps 性能完全可控**：借助 `Path2D` 预编译、分级道路合批描边与异步代码分割，普通轻薄本与手机浏览器也能流畅跑满高刷帧率。
- **零门槛部署与免费托管**：纯静态前端产物配合一个 70 行的边缘气象代理函数，即可零成本部署到 Cloudflare Pages。
- **一课打通六大计算机核心专业课**：

| 工程能力维度 | 涉及核心知识点 | TinySHA 对应源码模块 |
| :--- | :--- | :--- |
| **计算机图形学** | 平面等距投影、2D 仿射变换矩阵与 Y 轴翻转、DPR 适配、`Path2D` 预编译、AABB 视口裁剪、18 层画家算法 | [hongqiaoMap.ts](../src/world/hongqiaoMap.ts)、[renderer.ts](../src/render/renderer.ts)、[staticGeometry.ts](../src/render/staticGeometry.ts) |
| **图论与数据结构** | 线段求交建图、BFS 最大连通分量、带前驱状态的堆优化 Dijkstra、转弯角点积惩罚、`WeakMap` + 二分查找 | [taxiGraph.ts](../src/sim/taxiGraph.ts)、[transitSim.ts](../src/sim/transitSim.ts) |
| **离散事件仿真** | 11 态有限状态机（FSM）、向量点积避让、死锁检测与限时穿透退让、跑道临界区互斥锁 | [flightSim.ts](../src/sim/flightSim.ts)、[provider.ts](../src/data/provider.ts) |
| **数字音频合成** | Web Audio API 节点图、粉红噪声/带通滤波、包络调制（ADSR）、IGBT 变频扫频、空间距离衰减 | [soundscape.ts](../src/audio/soundscape.ts) |
| **全栈安全与 BFF** | 环境变量隔离、SSRF 内网白名单、无 `eval` 递归下降解析器、IP 滑动窗口限流、`escapeHtml` 防 XSS、`sessionStorage` 凭据隔离 | [vite.config.ts](../vite.config.ts)、[variflightProxy.ts](../server/variflightProxy.ts)、[escapeHtml.ts](../src/ui/escapeHtml.ts)、[liveSources.ts](../src/data/liveSources.ts) |
| **软件工程与测试** | 接口抽象与适配器模式、HUD 签名缓存 + 事件委托、Vitest 单元测试、GitHub Actions CI、边缘函数部署 | [tests/](../tests/)、[.github/workflows/ci.yml](../.github/workflows/ci.yml)、[functions/api/metar.ts](../functions/api/metar.ts) |

---

## 二、从 0 到 1 复刻的 6 个工程阶段

如果你要从空目录重新手写一遍 TinySHA，建议严格遵循以下 **6 个渐进式阶段**。每个阶段结束都能得到一个可运行、可肉眼验证的里程碑版本。

```mermaid
flowchart LR
    S1["Stage 1<br/>地理投影与 OSM 底座"] --> S2["Stage 2<br/>滑行道建图与 Dijkstra"]
    S2 --> S3["Stage 3<br/>11 态飞机与防碰撞"]
    S3 --> S4["Stage 4<br/>高铁/地铁/公交联运"]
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

在 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中，常量取值为 `METERS_PER_DEG_LAT = 111132`、`METERS_PER_DEG_LON = 95120`（通用近似公式为 $111320 \times \cos(\text{lat})$），并由 `latLonToWorld(lat, lon)` 与 `worldToLatLon(x, y)` 实现双向转换。这样做最大的好处是：**全系统所有尺寸均采用真实米数**——东跑道 `3400 m × 45 m`、西跑道 `3300 m × 60 m`、A320 翼展 `35.8 m`、16 节复兴号动车组编组长度与 OSM 航站楼外墙严丝合缝，彻底消除比例违和感。

#### 1.2 `ctx.scale(zoom, -zoom)` Y 轴翻转陷阱与标准三行解法
HTML5 Canvas 的默认像素坐标系是 **`+y` 向下**，而地理世界坐标系是 **`+y` 向北（向上）**。因此相机矩阵在 [src/render/renderer.ts](../src/render/renderer.ts) 的 `render()` 中执行：

```ts
ctx.translate(rect.width / 2, rect.height / 2);
ctx.scale(this.camera.zoom, -this.camera.zoom); // 翻转 Y 轴使正北朝上
ctx.translate(-this.camera.x, -this.camera.y);
```

**教学高频踩坑点**：如果你此时直接调用 `ctx.translate(ac.x, ac.y); ctx.rotate(rad);` 去绘制一架机头朝 `-y` 的飞机精灵，飞机不仅会上下镜像，还会**逆时针反向旋转**（表现为“倒着飞”或“往反方向拐弯”）。

**标准三行变换解法**（见 [src/render/liveries.ts](../src/render/liveries.ts) 中的 `drawAircraft()`）：

```ts
ctx.translate(ac.x, ac.y);              // 1. 平移到世界坐标
ctx.scale(1, -1);                       // 2. 局部再次翻转 Y 轴，抵消相机翻转
ctx.rotate((ac.heading * Math.PI) / 180); // 3. 恢复标准罗盘顺时针航向：0°=北, 90°=东, 180°=南, 270°=西
```

同理，所有文字标牌（跑道号、航班号、动车车次、地铁站点）都**不在**翻转后的世界矩阵中 `fillText`，而是 `ctx.restore()` 退出世界变换后，经 `worldToScreen()` 换算为屏幕坐标，在 `drawScreenLabels()` 中统一绘制，保证文字既不镜像又在任意缩放级别下锐利清晰。

#### 1.3 用 OSM 抓取脚本提取真实枢纽底图
手工描点画 300 条滑行道和上千条城市高架既低效又不准确。TinySHA 编写了两个零依赖 Node.js 脚本，直接向 OpenStreetMap Overpass API 拉取真实矢量数据，并在米制空间执行道格拉斯-普克抽稀（`simplifyDP`）以压缩体积：

- [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) → 生成 `src/data/osm-hub-geometry.json`：提取 31 栋枢纽建筑（带外环 `rings` 与镂空内环 `holes`）、70 个带引导线的停机位 `stands`、301 段滑行道 `taxiways`、2 条跑道 `runways`、260 段高铁线路 `railLines` 与 6 个轨交/公交 POI（`transitPois`）。
- [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) → 生成 `src/data/osm-roads.json`（约 `211 KB`）：提取 1,318 条多级高架/匝道/地道/地面道路、交通流向路线 `trafficRoutes`、路名标签 `labels`、公交走廊 `busCorridors` 与红绿灯信号点 `signals`。

---

### Stage 2 · 滑行道拓扑建模与图论寻路

**对应源码**：[src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts)

拿到 OSM 滑行道折线后，它们只是一堆彼此独立的线段集合，还不能用于寻路。Stage 2 的核心任务是把“视觉折线”转化为**可计算的拓扑图**。

#### 2.1 自动拓扑建图流水线（`buildOsmGraph`）
1. **跑道离散化与线段求交打断**：将 `OSM_TAXIWAYS` 的每段线段与按 60 m 步长切分的 `RUNWAYS` 中心线汇入 `segs`；通过 `segCross()` 查找所有交叉点，并通过 `projSeg()` 对距离小于 `3.5 m` 的 T 型路口端点自动打断（`splits`）。
2. **节点吸附与最大连通分量清洗**：`snapNode()` 将间距 `< 3.5 m` 的端点合并为同一拓扑节点；随后运行 BFS 仅保留**最大连通分量**，自动剔除 OSM 中孤立的废弃滑行道碎片，并给每个节点赋予 `kind: 'gate' | 'apron' | 'taxiway' | 'hold' | 'runway'`。
3. **停机位挂载与跑道特征自动发现**：
   - 遍历 `OSM_STANDS`，计算航站楼外墙最近锚点 `wallAnchor` 与停靠机头朝向 `parkedHeading`，调用 `ensureApronAttachNode()` 动态打断最近的机坪滑行道边，确保飞机推出（`pushbackNodeId`）与入位（`G_<ref>`）严格贴合黄色引导线；
   - 通过 `findClosestRunwayNode()`、`discoverRunwayExits()`、`computeHoldShortPoint()` 与 `populateHoldShortBars()` 自动推导双跑道起飞对正点（`TAKEOFF_LINEUP_NODES`）、高速脱离道（`RUNWAY_EXIT_NODE_IDS`）及距跑道中心线约 74~78 m 的等待线（`HOLD_SHORT_POINTS` / `HOLD_SHORT_BARS`）。

#### 2.2 为什么标准 Dijkstra 不够用？（跑道避让 + 转弯惩罚）
在真实机场里，飞机**绝对不能**为了抄近路而沿着活跃跑道纵向滑行，也不能在滑行道交叉口走“急折返之字弯”。如果只按欧氏距离跑普通 Dijkstra，飞机必然会抄近道上跑道或贴着锐角折返。

`findTaxiPath(startId, endId, avoidRunways = true)` 采用**二叉最小堆 + 带前驱节点状态（`key = ${nodeId}|${prevNodeId}`）的扩展 Dijkstra**，引入三项关键约束：

1. **禁止穿行其他停机位**：`if (vNode.kind === 'gate' && edge.to !== endId) continue;`
2. **跑道纵向重罚、正交横穿放行**：当 `avoidRunways = true` 时，如果边属于跑道纵向段（`edge.isRunwayLink`），代价乘以 **`40` 倍**；若仅单点穿过跑道联络道（如 H4/H5/H6/H7 跨跑道滑行），仅附加轻微惩罚 **`+45`**，既避免占用跑道，又允许 T1 航班合理横穿东跑道。
3. **平滑转弯惩罚（`turnPenalty`）**：利用入边单位向量 $(inU_x, inU_y)$ 与出边单位向量 $(outU_x, outU_y)$ 的点积 $\text{dot} = inU_x \cdot outU_x + inU_y \cdot outU_y$：
   - 掉头或锐角折返（`edge.to === cur.prevNodeId || dot < -0.35`）：加罚 **`+240`**；
   - 大于约 75° 的急转（`dot < 0.25`）：加罚 **`+35`**，引导飞机自动选择平滑圆角联络道（fillet）。

---

### Stage 3 · 离散事件状态机与防碰撞调度

**对应源码**：[src/sim/flightSim.ts](../src/sim/flightSim.ts)、[src/data/provider.ts](../src/data/provider.ts)

#### 3.1 11 态飞机生命周期（含 `GO_AROUND` 复飞）
[src/data/provider.ts](../src/data/provider.ts) 定义了统一的 `FlightDataProvider` 接口与 11 个离散运行状态 `FlightPhase`：

```mermaid
stateDiagram-v2
    [*] --> APPROACH
    APPROACH --> GO_AROUND: 塔台指令 / 雷雨风切变(28%) / 单跑道净空冲突
    GO_AROUND --> APPROACH: 爬升至 2800ft 出界后重建五边进近
    APPROACH --> LANDING_ROLL: 触地（烟雾粒子 + 接地音效）
    LANDING_ROLL --> TAXI_IN: 减速并从快速脱离道滑出
    TAXI_IN --> PARKED: 沿 Dijkstra 路径滑行入位
    PARKED --> PUSHBACK: 廊桥撤离 + 牵引车顶推
    PUSHBACK --> TAXI_OUT: 断脱牵引车
    TAXI_OUT --> HOLD_SHORT: 滑至跑道外等待线排队
    HOLD_SHORT --> LINEUP: 跑道净空满足且获起飞许可
    LINEUP --> TAKEOFF: 对正跑道中心线全推力加速
    TAKEOFF --> CLIMB_OUT: 离地爬升离场
    CLIMB_OUT --> [*]
```

`HongqiaoFlightSimulator.update(dtSec)` 在每一帧推进有限状态机，同时通过 `setWeatherCondition()` 让气象直接改变物理间隔：`getApproachSpawnScale()` 在 `CLEAR / RAIN / MIST / STORM` 下分别施加 `1.0× / 1.15× / 1.35× / 1.50×` 进近间隔倍率（单跑道模式再叠乘 `1.25×`），`getMinTakeoffGapSec()` 将最小起飞放行间隔拉长至 `5 s / 8 s / 11 s / 14 s`。

#### 3.2 前向扇区点积避让（`forwardDot`）与防死锁退让
多架飞机同时在密集的 T2 滑行道网络中滑行，极易发生追尾、穿模或十字路口互相礼让的**永久死锁**。TinySHA 在 [src/sim/flightSim.ts](../src/sim/flightSim.ts) 中实现了一套轻量且稳健的地面避让机制：

- **扇区向量检测（`trafficBlockKind`）**：计算自身朝向单位向量 $\vec{f} = (\sin\theta, \cos\theta)$ 与指向他机单位向量的点积 `forwardDot = (dx * fx + dy * fy) / dist`，以及两机航向点积 `headingDot`：
  - **同向跟车**（`headingDot > 0.65 && forwardDot > 0.78`）：紧跟前机减速停车，进入 `hold_queue` 或 `taxi` 等待态；
  - **近距汇入保护**（`dist < 42 m && headingDot > 0.25`）：比较双方 `forwardDot`，靠后者礼让，对称时按 `self.id > other.id` 确定性破平局；
  - **对向会车**（`headingDot < -0.45`）：不在中线硬停，而是在 `stepAlongTaxiQueue()` 中施加 `+5.2 m` 右侧肩偏移错车通过；
  - **交叉口路权仲裁**：依据 `taxiPhasePriority()`（跑道队列 `3` > 滑出 `2` > 滑入 `1` > 顶推 `0`）决定谁先行。
- **防死锁限时退让（`resolveTaxiDesiredSpeed` + `deadlockBypassSec`）**：若某机在交叉口被非正前方同向机（`!hasPlaneDeadAhead(ac, 54)`）持续阻塞达到 `taxiWaitSec >= 6` 秒，系统自动为其授予 `deadlockBypassSec = 3.5` 秒的临时低速通过窗口，彻底消除多机互锁。

#### 3.3 跑道净空互斥、Mini ATC 与仿真时钟对齐
- **跑道互斥与手动放行**：`promoteNextHoldShort()` 按入队序号 `holdShortEnteredSeq` 选取排首离场航班，严格校验 `isTakeoffRunwayOccupied('')`；开启 `setManualAtcMode(true)` 后，排首机标记为 `awaitingTakeoffClearance = true`，直到用户调用 `grantTakeoffClearance(aircraftId)` 才允许进跑道 `LINEUP`；开启 `setSingleRunwayMode(true)` 后，东跑道维护关闭，进近机在距接地点 `320~720 m` 区间持续校验 `isWestRunwayBlockedForLanding(ac.id)`，若西跑道被占则自动触发 `enterGoAround()`。
- **跨天时刻表时钟对齐**：`setSimNow()` / `reseedForTime()` 允许拖动时间轴跳转至任意时刻；`applyVariFlightFlights()` 使用 `parseShanghaiDateMs()` 将快照中的 `HH:MM` 映射到当前上海日期，确保内置 **777 班教学快照**跨任意日期打开都能准确匹配当前时段起降波次。同时 `ReadsbJsonAdapter` 可将本地 RTL-SDR 的 `aircraft.json` 无缝适配为相同的 `AircraftState[]`。

---

### Stage 4 · 多模态联运与时空耦合

**对应源码**：[src/sim/transitSim.ts](../src/sim/transitSim.ts)、[src/data/hsrTrains.ts](../src/data/hsrTrains.ts)、[src/data/metroSchedule.ts](../src/data/metroSchedule.ts)、[src/data/busSchedule.ts](../src/data/busSchedule.ts)、[src/data/transferHelper.ts](../src/data/transferHelper.ts)

#### 4.1 四网共享同一套仿真时钟
在 [src/main.ts](../src/main.ts) 中，主循环统一推进 `simClockMs`（支持暂停、倍速与点击 24 小时潮汐柱一键跳转），并同步注入 `flightSim.setSimNow()` 与 `transitSim.syncToSimTime()`：
- **高铁（16 股道 · 620 趟车次）**：`HongqiaoTransitSimulator` 读取 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)，通过 `mapTrackToIndex()` 将综合场（20–30 站台）与高速场（1–19 站台）映射到 `RAIL_TRACKS` 16 条真实股道，`inferTrainDirection()` 根据南北走廊城市表推断上下行，`resolveHsrLivery()` 区分智能复兴号（瑞龙智行/龙凤呈祥）、常规复兴号与和谐号涂装。
- **地铁与市域机场线**：[src/data/metroSchedule.ts](../src/data/metroSchedule.ts) 的 `getActiveMetroScheduledTrips()` 按真实首末班与发车间隔（高峰/平峰）推演 2/10/17 号线（6/8 节 A 型车）与 160 km/h 市域机场线（4 节市域 C 型动车组）在 `METRO_LINES` 上的实时进度。
- **枢纽公交与机坪勤务车**：[src/data/busSchedule.ts](../src/data/busSchedule.ts) 的 `getActiveBusScheduledTrips()` 驱动东/西交通中心及 T1 公交站发车；`GroundServiceVehicle`（摆渡车、加油车、行李牵引车）则监听停靠中的 `PARKED` 航班，自动执行 `PATROL → APPROACH → SERVICING → RETURN` 地面保障状态机。

#### 4.2 `WeakMap` 累积弧长二分采样优化
几十列高铁、地铁、公交与上百辆高架汽车每帧都需要沿多点折线计算进度 `t ∈ [0, 1]` 对应的 `(x, y, heading)`。如果每帧线性遍历折线求和，计算量会随点数急剧膨胀。

[src/sim/transitSim.ts](../src/sim/transitSim.ts) 通过 `PolylineCache = new WeakMap<Point2D[], PolylineCacheEntry>()` 实现了零内存泄漏的懒缓存：
- 首次访问某条折线数组时，`getPolylineCache(points)` 一次性计算前缀累积弧长数组 `cumLens` 与总长 `totalLen`；
- 之后每帧调用 `samplePolyline(points, t)` 时，直接对 `cumLens` 做 $O(\log N)$ **二分查找**定位 `targetDist = clamped * totalLen` 所在的折线段 `[lo, lo + 1]`，再通过一次线性插值输出精确位置和切线航向 `heading`。

#### 4.3 跨模态空铁换乘风险评估与动态路线模拟
选中任意航班或高铁车次后，[src/data/transferHelper.ts](../src/data/transferHelper.ts) 的 `findTransfersForAircraft()` 或 `findTransfersForHsr()` 会扫描时间窗内（如航班→高铁 `35~140 min`、高铁→航班 `45~160 min`）可衔接的跨模态班次与地铁/市域机场线，结合各航站楼的真实步行通廊（如虹桥站↔T2 B1 自动步道步行 12 分、T1 需换乘地铁 10 号线步行 22 分）与安检耗时，由 `classifyTransferRisk()` 计算净余量 $\text{margin} = \text{bufferMin} - (\text{walkMin} + \text{securityMin})$：
- 空铁换乘：`margin >= 15 min` → `GREEN`（充裕）、`>= 3 min` → `AMBER`（紧凑）、`< 3 min` → `ROSE`（紧张）；
- 地铁/市域线衔接：`margin >= 4 min` → `GREEN`、`>= 0 min` → `AMBER`、`< 0 min` → `ROSE`。

点击推荐卡片后，返回的 `corridorPoints` 会直接传给 [src/render/pathOverlay.ts](../src/render/pathOverlay.ts) 的 `drawActiveTransferRoute()`，在地图上渲染带动态流光与起终点脉冲的换乘引导路线。

---

### Stage 5 · 60fps 渲染管线、性能调优与空间声景

**对应源码**：[src/render/renderer.ts](../src/render/renderer.ts)、[src/render/staticGeometry.ts](../src/render/staticGeometry.ts)、[src/render/landmarks.ts](../src/render/landmarks.ts)、[src/render/pathOverlay.ts](../src/render/pathOverlay.ts)、[src/ui/hud.ts](../src/ui/hud.ts)、[src/ui/inspectorView.ts](../src/ui/inspectorView.ts)、[src/audio/soundscape.ts](../src/audio/soundscape.ts)

#### 5.1 18 层画家算法渲染管线（`HongqiaoRenderer.render`）
为了正确表现“地下地铁隧道在滑行道下、高铁列车穿行于半透明站台雨棚之下、地下 X 光轨交透视浮于屋顶之上、空中进近飞机掠过航站楼顶、文字标签永不模糊”的空间层次，`render()` 严格按以下 18 层由底至顶绘制：

| 层级 | 绘制内容 | 核心方法 / 模块 |
| :---: | :--- | :--- |
| **L1** | 机场草坪、城市底板与网格 | `drawLandAndTurf` |
| **L2** | 周边城市地标：国家会展中心「四叶草」、虹桥商务区 18 栋核心商业体与 71 路中运量 BRT 专道 | `drawSurroundingLandmarks`（[landmarks.ts](../src/render/landmarks.ts)） |
| **L3** | 地下地铁隧道底床（`showMetro` 开启时） | `drawMetroTunnelBed` |
| **L4** | 停机坪、OSM 滑行道沥青、等待线与低能见度中线灯 | `drawApronsAndTaxiways` |
| **L5** | 双平行跑道、内移入口标记、跑兔灯与单跑道封闭叉号 | `drawRunways` |
| **L6** | 多级 OSM 城市路网、车流、红绿灯、T2 出租车蓄车池与枢纽公交（`showRoads`） | `drawHighwaysAndTraffic` |
| **L7** | OSM 真实铁路网与 16 股道 8/16 节复兴号/和谐号动车组 | `drawRailAndTrains` |
| **L8** | OSM 实心建筑（T1/T2 航站楼、候车厅、GTC、机库、FBO、塔台与方向投影） | `drawSolidBuildings` |
| **L9** | **半透明站台雨棚分离层**（置于高铁之后，让 16 股道列车在雨棚下若隐若现） | `drawPlatformCanopies` |
| **L10** | 地下轨交 X 光透视与高对比度地铁/市域机场线列车（`showMetro`） | `drawMetroXRayAndTrains` |
| **L11** | 空铁换乘通廊（`showTransfers`）与常驻可点击地铁/公交站点标牌 | `drawTransferCorridors` & `drawStationMarkers` |
| **L12** | 伸缩廊桥动画、摆渡/加油/行李勤务车与接地白烟粒子 | `drawJetbridgesAndParticles` |
| **L13** | 选中实体路径引导（滑行/五边/复飞/高铁）与空铁换乘流光叠加层 | `drawSelectedEntityPath` & `drawActiveTransferRoute`（[pathOverlay.ts](../src/render/pathOverlay.ts)） |
| **L14** | 地面阶段飞机与顶推牵引车 | `drawPushbackTug` & `drawAircraft`（[liveries.ts](../src/render/liveries.ts)） |
| **L15** | 拍机点闪光灯与 8 处虹桥彩蛋信标光环 | `drawEasterEggDetails` |
| **L16** | 空中阶段飞机（`APPROACH` / `GO_AROUND` / `CLIMB_OUT`，带高度偏移阴影） | `drawAircraft` |
| **L17** | 世界空间随风漂移的云雾与低能见度雾气（`showWeatherFx`） | `drawWorldWeather` |
| **L18** | 退出世界矩阵后的屏幕空间清晰悬浮标牌、昼夜氛围滤镜与雨滴/雷暴特效 | `drawScreenLabels` & `drawScreenRain` |

#### 5.2 四大核心性能调优手段
1. **`osm-roads.json` 异步代码分割懒加载**：`loadOsmRoadsAsync()` 使用动态 `import('../data/osm-roads.json')` 将约 `211 KB`（1,318 条道路）的周边路网拆分为独立异步 chunk，**使首屏主 JS 体积从约 `575 kB` 降至约 `380 kB`**；内置 `osmRoadsLoadPromise` 并发去重，仅在用户开启路网图层（`R` 键）或追踪公交时按需加载，并在加载完毕后触发 `renderer.onOsmRoadsLoaded()` 与 `transitSim.reloadRoadCorridors()`。
2. **`Path2D` 建筑预编译缓存**：[src/render/staticGeometry.ts](../src/render/staticGeometry.ts) 中的 `getCachedSolidBuildings()` 与 `getCachedCanopies()` 首次渲染时即通过 `buildRingsPath2D()` 将全部建筑内外环（含东南向投影偏移）编译为常驻内存的 `Path2D`，每帧只需一次 `ctx.fill(entry.fillPath, 'evenodd')`。
3. **分级道路 7 桶合批 + AABB 视口裁剪**：`rebuildRoadBuckets()` 将道路按遮挡关系预分为 `tunnel`、`gTertiary`、`gSecondary`、`gPrimary`、`ramps`、`trunk`、`motorway` 七个桶；渲染时所有静态建筑、道路、滑行道（`getIndexedTaxiways`）与铁路（`getIndexedRailLines`）先经过 `boundsIntersect(item.bounds, viewport, margin)` 裁剪，同桶可见道路通过 `strokeVisibleRoads()` 合并为**单次 `ctx.stroke()`**。
4. **HUD 签名缓存 + 单容器事件委托**：60fps 渲染循环若每帧改写右侧面板与顶部栏的 `innerHTML`，不仅会触发高频 DOM 回流，还会导致用户刚点下的按钮因为 DOM 重建而点击失效。[src/ui/hud.ts](../src/ui/hud.ts) 维护了 `lastClockSignature`、`lastTelemetrySignature`、`lastMetarSignature`、`lastEggSignature`、`lastDispatchSignature` 五个脏检查签名，[src/ui/inspectorView.ts](../src/ui/inspectorView.ts) 维护了 `lastSignature`，仅当可见状态字符串变化时才更新 DOM；所有交互按钮统一由父容器上的单个 `click` 监听器配合 `target.closest(...)` 事件委托响应。

#### 5.3 纯 Web Audio API 空间化声景
[src/audio/soundscape.ts](../src/audio/soundscape.ts) 的 `AirfieldSoundscape` **零外部 `.mp3` / `.wav` 文件**，全部音频由浏览器原生 `AudioContext` 实时合成：
- **持续氛围通道**：3 秒共享白噪声缓冲经粉红噪声滤波器 + `340 Hz` 低通合成机坪微风底噪；雨天平滑淡入 `680 Hz` 高通 + `1850 Hz` 带通的雨声通道；雷暴状态定时触发低通滚雷与 `48→30 Hz` 正弦次声（`playDistantThunder`）。
- **事件合成音效**：起飞涡扇升频与喷流带通噪声（`playTakeoffWhoosh`）、接地轮胎高频尖啸与起落架闷响（`playTouchdown`）、复兴号出站特征性的 **IGBT 三段升频泛音**（`playHsrDepart`）以及复飞 TO/GA 锯齿波高推力拉起（`playGoAround`）。
- **空间距离衰减与后台节能**：[src/main.ts](../src/main.ts) 在触发事件回调前调用 `soundscape.computeSpatialGain(worldX, worldY, camX, camY, zoom)`，按距相机中心距离做平方衰减并结合缩放倍率调制；浏览器切到后台标签页时调用 `setPaused(true)` 平滑淡出并 `ctx.suspend()` 节省电量。

---

### Stage 6 · 全栈 BFF 安全边界、自动化测试与免费部署

**对应源码**：[vite.config.ts](../vite.config.ts)、[server/variflightProxy.ts](../server/variflightProxy.ts)、[functions/api/metar.ts](../functions/api/metar.ts)、[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts)、[src/data/liveSources.ts](../src/data/liveSources.ts)、[tests/](../tests/)、[.github/workflows/ci.yml](../.github/workflows/ci.yml)

#### 6.1 同源 BFF 纵深安全防护
作为一门全栈工程范例，TinySHA 在前端、本地开发 BFF 与边缘函数中落地了 6 条真实生产级安全边界：

1. **API Key 零前端暴露**：`resolveVariFlightApiKey()` 仅在 Node 服务端读取进程环境变量或本地 `.env.local`（已被 `.gitignore` 忽略），前端只请求同源 `/api/variflight/*`。
2. **SSRF 主机名白名单**：针对允许用户填写 URL 的 `/api/readsb` 代理，`isAllowedLocalHost()` 强制要求协议为 `http:` 且目标仅限 `localhost`、`127.0.0.1`、`[::1]` 及 RFC1918 私有网段（`10.x`、`172.16–31.x`、`192.168.x`），拦截对公网或云元数据地址（如 `169.254.169.254`）的探测。
3. **零 `eval` 递归下降解析器与有界缓存**：飞常准 MCP 返回的是 Python 字典字面量（单引号、`True`/`False`/`None`），`parsePythonLiteral()` 使用手写递归下降语法分析器安全转为 JS 对象，杜绝代码注入；单机 GPS 缓存 `locationCache` 配置 `30 s` TTL 与 `MAX_LOCATION_CACHE = 200` 上限，通过 `pruneLocationCache()` 自动淘汰过期与最旧条目。
4. **IP 滑动窗口限流（HTTP 429）**：[vite.config.ts](../vite.config.ts) 中的 `createRateLimiter(maxRequests, windowMs)` 按客户端 IP（兼容 `X-Forwarded-For` 首跳与 `remoteAddress`）执行 60 秒滑动窗限流，并在桶数量超过 `MAX_RATE_LIMIT_IPS = 1000` 时自动清理过期桶；五个端点独立限流（`/api/metar` 30 次/分、`/api/variflight/sha` 20 次/分、`/api/variflight/location` 30 次/分、`/api/readsb` 60 次/分、`/api/fr24` 20 次/分），超限返回 `HTTP 429` 与 `Retry-After` 头。
5. **DOM XSS 转义防护**：[src/ui/escapeHtml.ts](../src/ui/escapeHtml.ts) 提供 `escapeHtml()` 与 `escapeAttr()`，所有注入到 HUD、详情卡、态势面板与命令面板的外部字符串与属性均强制转义 `& < > " '`。
6. **前端敏感凭据 `sessionStorage` 隔离**：[src/data/liveSources.ts](../src/data/liveSources.ts) 将非敏感配置存入 `localStorage`（`tinysha_datasource_v2`），而用户临时输入的 `variflightKey` / `fr24Token` 隔离存储于标签页级 `sessionStorage`（`tinysha_secrets_v1`），关闭页面自动清除，并兼容自动迁移擦除旧版遗留凭据。

#### 6.2 自动化测试（6 套 41 个单测）、CI 与 Cloudflare Pages 免费部署
运行 `npm test` 即可通过 Vitest 执行全部 **6 个测试文件、41 个单元测试**：

| 测试文件 | 用例数 | 覆盖核心逻辑 |
| :--- | :---: | :--- |
| [tests/flightSim.test.ts](../tests/flightSim.test.ts) | 7 | 初始机队分布、仿真时钟 `setSimNow`/`reseedForTime`、`triggerGoAround` 复飞闭环、手动 ATC 放行、单跑道演练、加速顶推、24h 航班潮汐柱 |
| [tests/mapAndGraph.test.ts](../tests/mapAndGraph.test.ts) | 6 | `latLonToWorld` / `worldToLatLon` 往返精度（`< 1e-6°`）、8 处彩蛋唯一性、`findTaxiPath` 连通性与跑道避让惩罚 |
| [tests/hsrAndTransfer.test.ts](../tests/hsrAndTransfer.test.ts) | 5 | 跨线双车次拆分与匹配、高铁多涂装解析、航班↔高铁/地铁跨模态换乘推荐与取消航班过滤 |
| [tests/metar.test.ts](../tests/metar.test.ts) | 11 | `parseCondition` 天气判别、`BECMG`/`TEMPO`/`RMK` 趋势备注防误判回归、`computeFlowFromWind` 风向选跑道、`applyWeatherOverride` 沙盒覆盖 |
| [tests/variflightProxy.test.ts](../tests/variflightProxy.test.ts) | 8 | `parsePythonLiteral` 单双引号/转义/Unicode、`True`/`False`/`None`、科学计数法、深层嵌套、尾逗号与非法语法抛错 |
| [tests/uiUtils.test.ts](../tests/uiUtils.test.ts) | 4 | `escapeHtml` / `escapeAttr` XSS 载荷拦截、`renderTelemetryHtml` 24 小时潮汐按钮与恶意车次注入防护 |

仓库已内置 GitHub Actions 流水线 [.github/workflows/ci.yml](../.github/workflows/ci.yml)，每次 `push` / `pull_request` 自动运行 `npx tsc --noEmit`、`npm test` 与 `npm run build`。构建时 `vite.config.ts` 的 `closeBundle()` 钩子会自动将 `data/sample-*.json` 复制到 `dist/data/`；部署到 Cloudflare Pages 时，[functions/api/metar.ts](../functions/api/metar.ts) 会自动作为边缘函数生效（带 `Cache-Control: public, s-maxage=300, max-age=180` CDN 缓存与失败兜底），实现全栈零费用上线。

---

## 三、实战：如何“换一座机场”复刻成你家乡的微缩枢纽？

把 TinySHA 改成 **TinyPEK（北京首都）**、**TinyCAN（广州白云）**、**TinyTFU（成都天府）** 或 **TinyPVG（上海浦东）**，不需要重写仿真引擎和渲染管线——你只需要沿着下面的 **6 步改造检查表** 逐项替换地理坐标、OSM 数据、跑道拓扑、气象站与本地班表。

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
- [ ] 以你的 `ARP_LAT` / `ARP_LON` 为中心，按南北 `±0.030°`（约 ±3.3 km）、东西 `±0.035°`（按需微调，大型多跑道机场可放宽至 `±0.045°`）设置包围盒：
  - 修改 [scripts/fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs) 中的 `BBOX`、`CORE`、`CANOPY_BOX`、`RAIL_BOX`、`AIRFIELD_BOX`、`OVERPASS_QUERY` 内的坐标范围、`NAME_RE` 航站楼/地名正则以及 `DEFAULT_TRANSIT_POIS`。
  - 修改 [scripts/fetch-osm-roads.mjs](../scripts/fetch-osm-roads.mjs) 中的 `ROAD_BOX`、`CORE_BOX` 与 `OVERPASS_QUERY`。
- [ ] 在终端重新抓取生成新的真实矢量几何：
  ```bash
  node scripts/fetch-osm-hub.mjs
  node scripts/fetch-osm-roads.mjs
  ```
- [ ] 检查生成的 `src/data/osm-hub-geometry.json` 与 `src/data/osm-roads.json`：确认 `buildings`、`runways`、`taxiways`、`stands` 均非空。

#### Step 3 · 重建目标机场的跑道、停机位与滑行道拓扑
- [ ] 在 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中：
  - 更新 `RUNWAYS` 数组（将 `osmRwy18L` / `osmRwy18R` 的 `ref` 匹配规则改为目标机场真实跑道号，如 `01/19`、`02L/20R`，并更新 `width`、`surface` 与兜底端坐标）；
  - 更新 `CAMERA_PRESETS`（将 7 个机位坐标对准新机场的航站楼、跑道与交通中心）；
  - 按需替换或精简 `METRO_LINES`、`METRO_STATIONS`、`BUS_HUBS`、`RAIL_TRACKS` 与 `TRANSFER_CORRIDORS`（若目标机场无相邻高铁站，可减少或隐藏 `RAIL_TRACKS`）。
- [ ] 在 [src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts) 中：
  - 更新 `t2Building` / `t1Building` 的航站楼名称匹配（用于停机位廊桥 `wallAnchor` 计算）；
  - 更新 `WIDEBODY_STANDS` 宽体机位编号集合；
  - 检查 `TAKEOFF_LINEUP_NODES`、`RUNWAY_EXIT_NODE_IDS` 与 `HOLD_SHORT_POINTS` 所引用的跑道索引（`RUNWAYS[0]` / `RUNWAYS[1]`）与方向键（`NORTH_36` / `SOUTH_18`）。
  - *进阶提示*：如果改造像成都天府 `TFU` 这样含东西向侧风跑道（`11/29`）的机场，需要在 `discoverRunwayExits()` 中将 `forwardDot` 改为沿真实跑道方向向量点积，而不是只看 `dy`。

#### Step 4 · 替换气象站 ICAO 代码与跑道风向规则
- [ ] 将全仓气象查询的 `ZSSS` 替换为目标机场 4 字母 ICAO 代码（如 `ZBAA` / `ZGGG` / `ZUTF` / `ZSPD`）：
  1. [vite.config.ts](../vite.config.ts)：更新 `FALLBACK_METAR` 与 `/api/metar` 中的 `https://aviationweather.gov/api/data/metar?ids=<ICAO>&format=json`；
  2. [functions/api/metar.ts](../functions/api/metar.ts)：同步更新线上边缘函数的 `FALLBACK_METAR` 与上游请求 URL；
  3. [src/data/metar.ts](../src/data/metar.ts)：更新 `fetchZsssMetar()` 中的默认 `icaoId` 和兜底 `rawOb`；若目标跑道并非南北向，同时修改 `computeFlowFromWind(wdir)` 的顺逆风角度分界线。

#### Step 5 · 替换离线班表样本、基地航司、地标与彩蛋
- [ ] **航司与涂装**：在 [src/data/airlines.ts](../src/data/airlines.ts) 补充当地主基地航司（如首都国航 `CA`、白云南航 `CZ`、天府川航 `3U`/国航 `CA`）及其特色彩绘。
- [ ] **离线航班与轨交样本**：
  - 更新 [src/data/schedule.ts](../src/data/schedule.ts) 中的 `HONGQIAO_SCHEDULE`（以及 `preferredGate` 对应的真实新机位号）；
  - 替换 [data/sample-sha-flights.json](../data/sample-sha-flights.json)（以及如保留高铁联运时的 [data/sample-aoh-trains-lite.json](../data/sample-aoh-trains-lite.json)）；
  - 若需要接飞常准或 FR24 实况，同步修改 [server/variflightProxy.ts](../server/variflightProxy.ts) 的 `SHA_CORRIDORS` 热门航线列表，以及 [vite.config.ts](../vite.config.ts) 中 `/api/fr24` 的经纬度 `bounds`。
- [ ] **地标与本地彩蛋**：修改 [src/render/landmarks.ts](../src/render/landmarks.ts)（把「四叶草」与虹桥商务区换成你家乡机场周边的特色地标）和 [src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts) 中的 `EASTER_EGGS`（如首都机场八卦台拍机点、天府机场太阳神鸟航站楼等）。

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
- [ ] 访问分配的 `*.pages.dev` 域名，打开浏览器开发者工具验证 `/api/metar` 返回你的新机场实时气象、飞机沿新 OSM 滑行道无穿模滑行起降。

---

## 四、推荐教学排课方案（4 周 / 8 课时实战大纲）

本方案可直接用于高校计算机/软件工程专业**综合实训课、前端图形学专题课或开源开发训练营**（每周 2 课时讲授与研讨 + 4–6 小时课后编码实践）。

| 周次 | 课程主题 | 重点阅读源码 | 动手实验作业 | 量化验收标准 |
| :---: | :--- | :--- | :--- | :--- |
| **第 1 周**<br/>*(课时 1–2)* | **地理投影、OSM 矢量采集与 Canvas 2D 相机** | [hongqiaoMap.ts](../src/world/hongqiaoMap.ts)<br/>[fetch-osm-hub.mjs](../scripts/fetch-osm-hub.mjs)<br/>[renderer.ts](../src/render/renderer.ts) *(L340–526)* | 1. 手写 `latLonToWorld` / `worldToLatLon` 及单测；<br/>2. 实现支持鼠标滚轮定点缩放、拖拽平移与指数阻尼的 Canvas 相机；<br/>3. 渲染 OSM 跑道与建筑，并在图上画出正确朝向 `0°/90°/180°/270°` 的测试飞机（攻克 `scale(1, -1)` 翻转陷阱）。 | - 往返坐标误差 `< 1e-6°`；<br/>- 缩放平移帧率稳定 60fps；<br/>- 4 个罗盘朝向精灵无镜像、无反旋，屏幕文字清晰不倒置。 |
| **第 2 周**<br/>*(课时 3–4)* | **滑行道图论建模、Dijkstra 寻路与 11 态仿真内核** | [taxiGraph.ts](../src/sim/taxiGraph.ts)<br/>[flightSim.ts](../src/sim/flightSim.ts)<br/>[provider.ts](../src/data/provider.ts) | 1. 复现 `buildOsmGraph` 与带 `turnPenalty` / 跑道避让惩罚的 `findTaxiPath`；<br/>2. 实现 11 态 `FlightPhase` 闭环与 `forwardDot` 前向避让 + `deadlockBypassSec` 防死锁；<br/>3. 接入 `GO_AROUND` 复飞、手动 ATC 放行与单跑道净空互斥。 | - 任意机位到起飞点可寻得连通路径且不沿跑道纵向滑行；<br/>- 连续高速仿真 10 分钟无滑行死锁、无双机同占跑道；<br/>- 通过 `flightSim.test.ts` 与 `mapAndGraph.test.ts`。 |
| **第 3 周**<br/>*(课时 5–6)* | **多模态时空耦合、60fps 渲染优化与空间声景** | [transitSim.ts](../src/sim/transitSim.ts)<br/>[transferHelper.ts](../src/data/transferHelper.ts)<br/>[staticGeometry.ts](../src/render/staticGeometry.ts)<br/>[soundscape.ts](../src/audio/soundscape.ts) | 1. 用 `WeakMap` + 二分查找实现 `samplePolyline`，驱动高铁/地铁/公交共享仿真时钟；<br/>2. 引入 `Path2D` 建筑缓存、AABB 视口裁剪与 `osm-roads.json` 动态 `import()` 懒加载，对比 Chrome DevTools Performance 前后耗时；<br/>3. 编写纯 Web Audio 合成器实现雨声与起飞/高铁空间音效。 | - 开启路网前首屏主 bundle 减小 >150 kB；<br/>- 放大局部机位时视口外静态几何全部跳过；<br/>- 选中航班可显示三级风险空铁换乘流光路线；<br/>- 切屏后台自动静音挂起 `AudioContext`。 |
| **第 4 周**<br/>*(课时 7–8)* | **全栈 BFF 安全边界、自动化测试与“换一座机场”结课实战** | [vite.config.ts](../vite.config.ts)<br/>[variflightProxy.ts](../server/variflightProxy.ts)<br/>[escapeHtml.ts](../src/ui/escapeHtml.ts)<br/>[functions/api/metar.ts](../functions/api/metar.ts)<br/>[ci.yml](../.github/workflows/ci.yml) | 1. 为本地 BFF 补齐 IP 限流（429）、SSRF 白名单与 `parsePythonLiteral` 递归下降解析；<br/>2. 分组自选一座家乡机场（如 `PEK`/`CAN`/`TFU`/`PVG`），按第三章 6 步指南完成换机场复刻；<br/>3. 跑通 GitHub Actions CI 并发布至 Cloudflare Pages 路演答辩。 | - 故意注入 `<script>` 航班名与 `169.254.169.254` SSRF 地址均被拦截；<br/>- `npx tsc --noEmit && npm test && npm run build` 全绿；<br/>- 线上 `*.pages.dev` 可访问且实时拉取目标机场 METAR。 |

### 结课答辩推荐评分权重

| 评分维度 | 权重 | 核心考察点 |
| :--- | :---: | :--- |
| **地理与仿真准确度** | `35%` | 新机场投影比例准确、滑行道连通无漂移、进离场状态机与风向跑道切换正常 |
| **工程质量与性能优化** | `25%` | 遵循分层渲染、懒加载与 `Path2D`/AABB 优化，无内存泄漏与 HUD 闪烁 |
| **安全规范与自动化测试** | `20%` | 零硬编码密钥、完备 XSS/SSRF/限流防护、新增针对新机场的 Vitest 断言并通过 CI |
| **本地特色与文档表达** | `20%` | 融入当地基地航司、周边地标、特色轨交或彩蛋，并附清晰部署演示文档 |
