# TinySHA · 微缩上海虹桥国际机场与枢纽实时仿真

> 灵感来自 Hacker News 热门项目 [Tiny SFO](https://tinysfo.com/)，本项目是一个使用 **Vite + TypeScript + 原生 HTML5 Canvas 2D** 构建的微缩机场与空铁联运枢纽交互式教学范例，覆盖 **上海虹桥国际机场（`ZSSS` / `SHA`）T1 / T2 / 公务机基地（FBO）** 及紧邻的 **上海虹桥火车站**。

---

## 核心特性（教学亮点）

- **真实地理尺度与本地坐标投影**：以虹桥基准点（ARP `31.1980° N, 121.3340° E`）为原点构建米制平面坐标系，支持 WGS-84 经纬度与画布坐标双向互转（`latLonToWorld` / `worldToLatLon`）。
- **双跑道与空铁联运微缩生态**：
  - 东跑道 `18L/36R`（沥青）与西跑道 `18R/36L`（混凝土）及完整滑行道拓扑图；
  - T1 / T2 航站楼、虹桥公务机基地（FBO）、虹桥交通中心（GTC）天窗与连廊、上海虹桥站 12 股道与 8 节编组复兴号动车组（`CR400AF` / `CR400BF`）；
  - 地下轨交 X 光透视（地铁 2 / 10 / 17 号线、市域机场线）、地面高架车流、申昆路红绿灯与 T2 出租车蓄车池。
- **实时气象驱动跑道流向**：通过 Vite BFF 代理拉取 `aviationweather.gov` 的 `ZSSS` 实时 METAR 报文，自动识别晴/云/雾/雨天气特效，并根据风向自动切换向北（`36L起 / 36R落`）或向南（`18R起 / 18L落`）运行方向。
- **全状态机仿真与地面勤务动画**：五边进近、接地冒烟、脱离滑跑、廊桥伸缩对接、牵引车顶推、滑行道防撞排队与跑道净空检测，以及机坪摆渡车、加油车、行李拖车。
- **特绘涂装与彩蛋探索**：内置 `C919` 首架商业涂装、支线客机 `C909 (ARJ21)`、湾流 `G650`、东航进博号/迪士尼彩绘、吉祥牡丹彩绘，支持「空铁同框」检测与 5 处虹桥地标彩蛋。
- **进出港航显大屏（FIDS）与多数据源切换**：支持本地离线仿真、飞常准（VariFlight AI MCP）实况班表与按需 GPS/实拍图、本地 RTL-SDR（`readsb` / `dump1090`）、Flightradar24 API。
- **纯 Web Audio API 合成音效**：零外部音频素材，程序化生成微弱机坪风声、离场推力声效与提示音（默认静音）。

---

## 快速开始（学生零门槛运行）

### 环境要求
- Node.js 18+（建议 v20/v22）与 npm

### 1. 克隆并安装依赖
```bash
npm install
```

### 2. 启动开发服务器（无需任何 API Key 即可运行）
```bash
npm run dev
```
浏览器打开 `http://localhost:5173/`。  
未配置任何商业 Key 时，系统会自动加载项目内置的 **777 班虹桥单日全景教学样本快照**（[data/sample-sha-flights.json](./data/sample-sha-flights.json)，含进港 387 班 / 出港 390 班、T1 日韩港澳台全航点与 42 班 C919，界面标注为 `教学样本(777班)`）+ **实时 `ZSSS` METAR 气象**，零费用体验真实格式航显大屏、登机口与机坪调度。

### 3. （可选）接入飞常准实况数据源
如需同步当日真实虹桥航班与单机实时 GPS / 实拍图：
1. 在 [ai.variflight.com](https://ai.variflight.com/register) 注册获取 API Key（新账号有测试体验金）。
2. 复制环境变量模板为本地私密文件：
   ```bash
   cp .env.example .env.local
   ```
   *(Windows PowerShell 可用 `Copy-Item .env.example .env.local`)*
3. 在 `.env.local` 中填入你的 Key：
   ```env
   VARIFLIGHT_API_KEY=你的实际Key
   ```
4. 重启 `npm run dev`。

> ⚠️ **安全与费用保护提醒**：
> - **切勿将 `.env.local` 或任何真实 API Key 提交到 Git 仓库**（已在 `.gitignore` 中忽略）。
> - 本项目采用 **策略 B 缓存机制**：拉取一次当日虹桥 14 条核心干线数据后，将永久保存在本地 `.cache/` 目录中免费复用（¥0 扣费），仅当你主动点击界面右上角 `数据源` → `手动同步今日 (约¥7)` 并二次确认后，才会再次发起外部 API 请求。

### 4. 构建生产版本与类型检查
```bash
npm run build
```

### 5. 部署到 Cloudflare Pages（推荐线上托管方式）
本项目已内置静态回退与 Cloudflare Pages Functions 实时气象代理：
- 线上演示版默认自动加载内置 **777 班真实虹桥教学快照**（`dist/data/sample-sha-flights.json`，¥0 扣费，不暴露任何个人 API Key）；
- [functions/api/metar.ts](./functions/api/metar.ts) 会自动作为边缘函数生效，为线上版提供实时 `ZSSS` METAR 天气与跑道风向切换。

在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** 中按以下参数配置即可：

| 配置项 | 填写值 |
| :--- | :--- |
| Repository | `cloudzun/tinysha` |
| Production branch | `main` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| 环境变量 | **无需配置**（请勿在线上暴露个人飞常准 Key） |

---

## 项目目录结构

```text
tinysha/
├── data/
│   └── sample-sha-flights.json # 777 班虹桥单日全景教学样本（仅供教学实验，禁止商用分发）
├── docs/
│   ├── ARCHITECTURE.md        # 系统架构、坐标系、寻路与 Canvas 渲染管线讲解
│   └── DATA_SOURCES.md        # 国内外航空数据源对比、成本模型与合规边界
├── functions/
│   └── api/
│       └── metar.ts           # Cloudflare Pages 边缘函数：ZSSS 实时 METAR 代理与 CDN 缓存
├── scripts/
│   └── enrichShaSnapshot.mjs  # 可选：离线增量拉取全量虹桥航线快照的参考脚本（需手动执行）
├── server/
│   └── variflightProxy.ts     # 飞常准 MCP 服务端代理、Python 字面量安全解析器与磁盘缓存
├── src/
│   ├── audio/
│   │   └── soundscape.ts      # Web Audio API 程序化机坪声景合成器
│   ├── data/
│   │   ├── airlines.ts        # 航司配色、机型参数（含 C919/C909/G650）与特绘编队
│   │   ├── liveSources.ts     # 多数据源调度与 60fps 航迹平滑插值
│   │   ├── metar.ts           # ZSSS 实时 METAR 解析与跑道流向判定
│   │   ├── provider.ts        # 统一飞机状态契约与 ReadsbJsonAdapter 适配器
│   │   ├── schedule.ts        # 本地兜底离线班表定义
│   │   └── variflight.ts      # 飞常准前端客户端与机型映射
│   ├── render/
│   │   ├── liveries.ts        # 俯视飞机矢量/涂装绘制与顶推牵引车绘制
│   │   ├── renderer.ts        # 14 层 Canvas 2D 渲染引擎、阻尼相机与拾取命中测试
│   │   └── theme.ts           # 黎明 / 白天 / 黄昏 / 夜景动态调色盘
│   ├── sim/
│   │   ├── flightSim.ts       # 航班全周期状态机、冲突避让与真实时钟调度
│   │   ├── taxiGraph.ts       # 虹桥滑行道拓扑图与 Dijkstra 最短路径寻路
│   │   └── transitSim.ts      # 复兴号高铁、地铁、高架车流、红绿灯与地勤车辆仿真
│   ├── ui/
│   │   └── hud.ts             # 悬浮 HUD、FIDS 航显大屏、数据源面板与详情卡
│   ├── world/
│   │   └── hongqiaoMap.ts     # 虹桥跑道、航站楼、火车站、路网与彩蛋几何定义
│   ├── main.ts                # 主循环入口与交互事件绑定
│   └── style.css              # 悬浮玻璃态 HUD 与响应式布局样式
├── .env.example               # 环境变量模板（不含真实密钥）
├── .gitignore                 # 忽略 node_modules、dist、.env.local 与 .cache
├── LICENSE                    # MIT 开源协议
├── package.json
├── tsconfig.json
└── vite.config.ts             # Vite 配置与开发期 BFF 接口中间件
```

---

## 推荐给学员的课后拓展练习

1. **练习 1（图形学与坐标）**：在 `src/world/hongqiaoMap.ts` 中为虹桥枢纽远景加入「国家会展中心（四叶草）」或外环高架立交匝道，并确保相机缩放与昼夜主题自适应。
2. **练习 2（图论与调度）**：在 `src/sim/taxiGraph.ts` 中增加一条穿越滑行道的单向限制，观察并优化高峰期 `HOLD_SHORT` 队列的通行效率。
3. **练习 3（全栈 BFF 安全）**：阅读 `vite.config.ts` 中 `/api/readsb` 的 SSRF 主机名校验与 `server/variflightProxy.ts` 的无 `eval` 解析器，尝试为你的练习接口增加请求限流（Rate Limiting）。
4. **练习 4（Web Audio 交互）**：在 `src/audio/soundscape.ts` 中为不同天气（`RAIN` / `STORM`）增加雨声滤波通道，并在虹桥高铁发车时合成微弱的牵引变频音效。
5. **练习 5（铁路专题延伸）**：参考本项目的架构，用 12306 公开静态接口打造独立的「微缩上海虹桥火车站（TinyAOH）」，实现 16 台 30 线道岔信号闭塞与真实列车经停图。

---

## 合规与许可说明

- 本项目仅供**前端图形学、仿真调度与全栈安全架构教学**使用，遵循 [MIT License](./LICENSE)。
- 严禁在中国大陆境内私自采集、向境外上传或公网直播航空无线电（VHF ATC）通话及未脱敏实时空域 ADS-B 信号，详见 [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md)。
