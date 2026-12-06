# TinySHA 系统架构与核心技术解析

本文档面向参与本教学项目的学员，拆解 TinySHA 背后的 5 个核心工程问题：**为什么不用 3D 引擎**、**地理坐标与 Canvas 翻转陷阱**、**滑行道图论寻路**、**BFF 代理安全边界**、以及 **14 层渲染管线**。

---

## 1. 整体架构图

```mermaid
flowchart LR
    Browser["浏览器前端 (HTML5 Canvas 2D + HUD)"]
    Sim["仿真引擎 (flightSim / transitSim / taxiGraph)"]
    Live["数据源调度与插值 (liveSources)"]
    BFF["Vite BFF 代理 (vite.config.ts + server/)"]
    Cache[".cache/ 本地磁盘缓存"]
    ExtMetar["aviationweather.gov (ZSSS METAR)"]
    ExtVF["VariFlight MCP (需 .env.local Key)"]
    ExtLocal["本地 RTL-SDR (readsb aircraft.json)"]

    Browser <--> Sim
    Browser <--> Live
    Live <-->|"REST /api/*"| BFF
    BFF <--> Cache
    BFF --> ExtMetar
    BFF --> ExtVF
    BFF --> ExtLocal
```

---

## 2. 本地米制坐标系与 Canvas Y 轴翻转陷阱

### 2.1 等距平面投影（[src/world/hongqiaoMap.ts](../src/world/hongqiaoMap.ts)）
在机场尺度（约 `6km × 6km`）内，无需引入复杂的 Web Mercator 或 Cesium 引擎，直接以虹桥基准点 `(31.1980° N, 121.3340° E)` 为原点做局部线性展开：

$$
x = (\text{lon} - 121.3340) \times 95120 \quad (\text{向东为正，单位：米})
$$

$$
y = (\text{lat} - 31.1980) \times 111132 \quad (\text{向北为正，单位：米})
$$

这样所有跑道长度（`3400m × 45m`）、飞机翼展（`35.8m`）、高铁车厢长度（`22m`）都可以直接用**真实米数**建模，无需再做比例换算。

### 2.2 为什么会出现“飞机倒着飞”以及如何彻底解决（教学重点）
- **问题根源**：世界坐标规定 `+y` 朝**正北**（屏幕上方向），因此相机矩阵在 [src/render/renderer.ts](../src/render/renderer.ts) 中使用了 `ctx.scale(zoom, -zoom)` 把 Y 轴翻转。
- 但所有微缩精灵（飞机、复兴号、汽车）都是在 Canvas 默认的「Y 轴向下」局部坐标系中绘制的（车头/机头在 `-y`，顺时针正角旋转）。如果不先还原局部 Y 轴，直接 `ctx.rotate(heading)` 会导致精灵上下镜像、旋转方向相反（`0°` 朝南、`90°` 逆时针转）。
- **标准解法**：在绘制任何有朝向的实体前，按固定顺序执行：
  ```ts
  ctx.translate(entity.x, entity.y);
  ctx.scale(1, -1); // 抵消世界相机的 Y 轴翻转
  ctx.rotate((entity.heading * Math.PI) / 180); // 此时 0°=北, 90°=东, 180°=南, 270°=西
  ```
- **文字同理**：画布上写文字（例如跑道号 `36L` / `18R`）也必须在翻转 Y 轴后绘制，或者统一转换到屏幕坐标后再用 `drawPill` 绘制（参见 `drawScreenLabels`），否则文字会变成镜像反字。

---

## 3. 滑行道拓扑图与运行状态机

### 3.1 图论寻路（[src/sim/taxiGraph.ts](../src/sim/taxiGraph.ts)）
虹桥机坪与跑道之间的滑行线路被抽象为无向带权图：
- **节点类型**：`gate`（停机位）→ `apron`（机坪滑行道）→ `taxiway`（`K`/`H`/`A`/`C` 及绕行联络道）→ `runway`（跑道接入口）。
- **Dijkstra 避让跑道惩罚**：调用 `findTaxiPath(startId, endId, true)` 时，中继经过 `runway` 节点的边权重乘以惩罚系数 `8`，从而自动引导飞机优先走平行滑行道或南北绕行道，避免长时间占用活跃跑道。

### 3.2 飞机生命周期与防穿模（[src/sim/flightSim.ts](../src/sim/flightSim.ts)）
每架飞机遵循 10 个明确状态：
`APPROACH` → `LANDING_ROLL`（触发接地白烟粒子）→ `TAXI_IN` → `PARKED`（廊桥伸出动画）→ `PUSHBACK`（牵引车顶推）→ `TAXI_OUT` → `HOLD_SHORT` → `LINEUP` → `TAKEOFF` → `CLIMB_OUT`。

- **滑行间距控制**：`hasTrafficAhead` 通过机头前向向量点积（`forwardDot > 0.45`）判断 95 米扇区内是否有前机，自动减速停车排队。
- **起飞跑道净空**：`isTakeoffRunwayOccupied` 在飞机进入 `LINEUP` 前检查 `18R/36L` 跑道走廊是否有占用飞机。

---

## 4. 全栈安全与 BFF 代理设计

初学者做前端可视化时，常犯两个安全错误：**把 API Key 硬编码到 `src/`** 和 **直接用浏览器抓任意第三方地址**。本项目在 `vite.config.ts` 与 [server/variflightProxy.ts](../server/variflightProxy.ts) 中示范了规范的 BFF（Backend-for-Frontend）做法：

1. **密钥零泄露**：`VARIFLIGHT_API_KEY` 仅保存在服务端 `.env.local`，前端仅请求同源接口 `/api/variflight/sha`，浏览器 Network 面板与打包产物 `dist/` 中永远不会出现真实密钥。
2. **SSRF 防护（`/api/readsb`）**：由于本地 SDR 地址由用户输入，代理层通过 `isAllowedLocalHost` 白名单严格限制仅允许 `localhost`、`127.0.0.1`、`[::1]` 及内网 RFC1918 IP，禁止代理访问云主机元数据（如 `169.254.169.254`）或公网任意目标。
3. **禁止 `eval` 解析外部文本**：飞常准 MCP 工具返回的文本包含 Python 字典风格字符串（单引号、`True`/`False`/`None`）。`parsePythonLiteral` 使用手写递归下降词法/语法解析器提取结构化 JSON，完全杜绝代码注入风险。

---

## 5. Canvas 2D 14 层渲染管线

在 [src/render/renderer.ts](../src/render/renderer.ts) 的 `render()` 方法中，严格按视觉遮挡关系分层绘制（利用高缩放 DPR 保障 Retina 屏幕清晰度）：

1. 机场草坪与虹桥枢纽地坪（`drawLandAndTurf`）
2. 地下地铁与市域机场线 X 光透视层（`drawMetroLayer`）
3. 停机坪、滑行道沥青与黄色引导线（`drawApronsAndTaxiways`）
4. 双平行跑道、内移入口标记、夜景边灯与进近跑兔灯（`drawRunways`）
5. 高架路网、车流、申昆路红绿灯与 T2 出租车蓄车池（`drawHighwaysAndTraffic`）
6. 12 条铁路股道与 8 节编组复兴号动车组（`drawRailAndTrains`）
7. 航站楼、交通中心天窗、连廊、虹桥站波浪屋顶与旋转雷达塔台（`drawBuildings`）
8. 伸缩廊桥、摆渡车/加油车/行李牵引车、接地烟雾粒子（`drawJetbridgesAndParticles`）
9. 地面滑行/停靠飞机与顶推牵引车
10. 拍机点摄影师闪光灯与彩蛋高亮环（`drawEasterEggDetails`）
11. 进近与离场爬升中的空中飞机（确保高于屋顶并带高度偏移阴影）
12. 随风向漂移的云雾层（`drawWorldWeather`）
13. 退出世界矩阵，在**屏幕空间**绘制永不随缩放模糊变形的悬浮标牌（`drawScreenLabels`）
14. 屏幕空间黄昏/夜景氛围滤镜与雨滴粒子（`drawScreenRain`）
