# TinySHA · 微缩上海虹桥国际机场与枢纽实时仿真

[![Live Demo](https://img.shields.io/badge/Live_Demo-tinysha.huaqloud.com-0ea5e9?style=flat-square)](https://tinysha.huaqloud.com/)
[![Stack](https://img.shields.io/badge/Canvas_2D_%2B_TypeScript-Vite_6-3178c6?style=flat-square)](#核心特性)
[![Dataset](https://img.shields.io/badge/内置样本-777_航班_%7C_620_高铁-10b981?style=flat-square)](#快速开始学生零门槛运行)
[![Zero API Key](https://img.shields.io/badge/API_Key-免配置即开即玩-f59e0b?style=flat-square)](#快速开始学生零门槛运行)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](./LICENSE)

> **[🌐 在线体验 TinySHA（https://tinysha.huaqloud.com/）](https://tinysha.huaqloud.com/)** — 零门槛打开即玩，免 API Key，内置 **777 班虹桥单日全景航班** + **620 趟虹桥站高铁时刻表** + **实时 `ZSSS` METAR 气象**。

---

## 项目背景与教学价值

灵感来自 Hacker News 热门项目 [Tiny SFO](https://tinysfo.com/)，**TinySHA** 立足亚洲独有的 **上海虹桥综合交通枢纽**，将 **虹桥国际机场（`ZSSS` / `SHA` T1 / T2 / 公务机基地 FBO）**、**16 台 30 线上海虹桥火车站**、**地铁 2 / 10 / 17 号线与市域机场线**、**枢纽公交** 及周边 **虹桥商务区与国家会展中心（四叶草）** 浓缩于同一块实时画布。全栈采用 **零 3D 框架的原生 HTML5 Canvas 2D + TypeScript + Vite BFF**，非常适合作为高校与实训营的一体化工程教学案例：

- **前端图形学与算法图论可视化**：从 WGS-84 本地米制投影、`Path2D` 几何缓存与 AABB 视口裁剪的 18 层 Canvas 2D 渲染管线，到带转弯惩罚的滑行道 Dijkstra 寻路与折线二分采样，抽象算法直接在画布上实时呈现。
- **离散事件仿真与多模态真实数据贯通**：围绕 11 态航班状态机联动双跑道 / 单跑道 Mini ATC 调度、METAR 气象物理间隔与空铁换乘测算；内置脱敏教学快照实现零费用开箱体验，同时完整保留真实数据采集脚本与实况接入链路。
- **全栈安全防护与工程测试闭环**：完整示范 Vite 开发期 BFF 代理、Cloudflare Pages 边缘函数、无 `eval` 字面量解析、SSRF 白名单、滑动窗口限流、DOM XSS 转义、Vitest 单元测试与 GitHub Actions CI，帮助学员建立生产级工程素养。

---

## 📚 教学与使用文档导航

无论你是第一次打开页面体验、准备课堂演示，还是打算深挖源码、亲手复刻一座家乡机场，都可以按角色直达对应文档：

| 文档 | 适用对象 / 阅读时机 | 核心内容 |
| :--- | :--- | :--- |
| [📖 简明操作手册（USER_GUIDE.md）](./docs/USER_GUIDE.md) | **初次体验 / 课堂演示必看** | 3 分钟上手 7 大核心玩法、界面分区、8 处彩蛋攻略与 FAQ |
| [🛰️ 数据来源与采集管线（DATA_SOURCES.md）](./docs/DATA_SOURCES.md) | **了解真数据怎么来** | 航空/高铁/地铁/公交/OSM 6 大数据源、4 个离线采集脚本、策略 B 成本核算与合规红线 |
| [🏗️ 系统架构与技术解析（ARCHITECTURE.md）](./docs/ARCHITECTURE.md) | **深入代码与原理** | 坐标投影、18 层渲染管线、Path2D/视口裁剪优化、11 态状态机与 BFF 安全防护 |
| [🛠️ 从 0 到 1 复刻指南（REPLICATION_GUIDE.md）](./docs/REPLICATION_GUIDE.md) | **动手复刻自己的机场** | 6 步工程拆解、“换一座家乡机场”实战改造清单与 4 周教学排课大纲 |

---

## 核心特性

### ① 多模态微缩枢纽底座
- **真实地理尺度与双向坐标投影**：以虹桥基准点（ARP `31.1980° N, 121.3340° E`）为原点构建米制平面坐标系，支持 WGS-84 经纬度与画布坐标精确双向互转（`latLonToWorld` / `worldToLatLon`）。
- **ZSSS 双跑道与 777 班单日教学样本**：还原东跑道 `18L/36R`（沥青）与西跑道 `18R/36L`（混凝土）、真实 OSM 滑行道拓扑与停机位布局；内置 **777 班虹桥单日全景教学样本**（[data/sample-sha-flights.json](./data/sample-sha-flights.json)，含进港 387 / 出港 390、T1 日韩港澳台航点、42 班 C919 及东航进博号 / 迪士尼 / 吉祥牡丹 / 湾流 G650 特绘编队），零 API Key 即开即用。
- **上海虹桥站 16 股道与 620 趟去重跨线复兴号**：还原 **高速场 + 综合场共 16 股道** 与 **620 趟去重跨线列车时刻表**（[data/sample-aoh-trains-lite.json](./data/sample-aoh-trains-lite.json)），支持 8 / 16 节编组 `CR400AF` / `CR400BF` 智能复兴号与和谐号多涂装，采用半透明站台雨棚分离渲染，动车组进出站清晰透现。
- **地下轨交 X 光与可点击站点时刻表**：提供地铁 **2 / 10 / 17 号线** 与 **市域机场线** 的地下 X 光透视层；地图常驻可点击地铁站与公交枢纽标牌，点击即可查看实时发车倒计时与首末班时刻表。
- **OSM 枢纽几何与周边城市地标**：真实提取 OSM 航站楼、候车厅、GTC、机库、滑行道与多级高架路网，并精细绘制西侧 **国家会展中心（四叶草）**、**虹桥商务区核心建筑群**、71 路中运量 BRT 专道与 T2 出租车蓄车池。

### ② 交互仿真与 Mini ATC 演练
- **Mini ATC 轻调度演练**：支持 **手动起飞放行许可**（跑道外 `HOLD_SHORT` 需人工核准后进跑道）、**单跑道混合演练**（关闭东跑道，西跑道实施起降互斥净空）、**塔台指令复飞（`GO_AROUND`）** 以及停机位加速顶推。
- **气象物理联动与天气沙盒**：通过 BFF 代理获取 `aviationweather.gov` 实时 `ZSSS` METAR 报文并自动切换向北（`36L 起 / 36R 落`）或向南（`18R 起 / 18L 落`）跑道流向；内置天气沙盒（实况 / 晴 / 多云 / 轻雾 / 小雨 / 雷雨），真实联动五边进近与起飞放行间隔、雷雨风切变自动复飞以及雨雷声景。
- **交互式空铁换乘路线模拟与风险评估**：选中任意航班或高铁车次后，自动推荐时间窗内可衔接的跨模态班次，结合步行通廊 / 地铁接驳与安检预留时间，输出 `充裕` / `紧凑` / `紧张` 三级风险评估，并在画布高亮动态空铁换乘流光路线。
- **24 小时枢纽潮汐态势面板（AOC Telemetry）**：汇总航空 / 高铁 24 小时双柱潮汐分布（点击任意整点柱可一键跳转仿真时钟）、T1 / T2 / 远机位实时占用率与虹桥站 16 股道状态热力格。

### ③ 视听体验与便捷工具
- **全局快捷搜索（`Cmd / Ctrl + K`）**：一键模糊检索全枢纽航班号、高铁车次、地铁 / 公交线路、站点、停机位、彩蛋与视角预设，回车直达追踪。
- **空间化 Web Audio 声景**：零外部音频素材，纯 Web Audio API 合成机坪底噪、雨声滤波与远雷轰鸣、离场推力、接地轮胎声、高铁发车 IGBT 变频加速声与复飞拉起音效，按实体与相机距离 / 缩放自动衰减，后台切屏自动静音挂起（默认静音）。
- **拍机纪念卡 PNG 导出、URL 视角同步与多端交互**：一键离屏合成带 `ZSSS` METAR 与跑道流向水印的拍机纪念卡（`tinysha-ZSSS-*.png`）；URL 参数双向同步视角、缩放、时刻与图层，方便分享机位；`localStorage` 持久化偏好与 **8 处虹桥彩蛋** 解锁进度，原生支持桌面滚轮与 **移动端双指捏合缩放**。
- **进出港航显大屏（FIDS）与多数据源切换**：内置实时滚动 FIDS 航显板，并支持一键切换内置教学样本、飞常准（VariFlight AI MCP）实况班表与按需单机 GPS / 实拍图、本地 RTL-SDR（`readsb` / `dump1090`）与 Flightradar24 API。

### ④ 性能、安全与工程化
- **高频 Canvas 渲染优化**：静态建筑与站台雨棚预编译为 `Path2D` 缓存，多级路网分桶绘制并配合 AABB 视口裁剪；`osm-roads.json` 采用动态 `import()` 异步代码分割按需懒加载，显著减小首屏体积。
- **全栈安全与费用防护**：开发期 BFF 代理与 Cloudflare Pages 边缘函数隔离密钥与跨域请求；后端内置无 `eval` Python 字面量解析器、滑动窗口限流（`429` + `Retry-After`）、`/api/readsb` SSRF 主机白名单与磁盘/LRU 缓存（策略 B 防误扣费）；前端具备统一 HTML 转义防 DOM XSS（[src/ui/escapeHtml.ts](./src/ui/escapeHtml.ts)）与 `sessionStorage` 凭据隔离。
- **完整测试与自动化 CI**：配备 6 组 Vitest 单元测试覆盖坐标投影、滑行道寻路、METAR 解析、航班状态机 / Mini ATC、空铁换乘及安全工具，并接入 GitHub Actions CI（[.github/workflows/ci.yml](./.github/workflows/ci.yml)）自动校验类型、单测与生产构建。

---

## 快捷操作与键盘快捷键

| 快捷键 / 手势 | 功能说明 |
| :--- | :--- |
| `Space` | 暂停 / 恢复仿真时钟与全场运行 |
| `Cmd / Ctrl + K` | 打开全局快捷搜索面板（`↑↓` 选择、`Enter` 跳转、`Esc` 关闭） |
| `H` | 切换沉浸模式（隐藏 / 显示所有悬浮 HUD 面板） |
| `M` | 切换地下轨交 X 光透视层（2 / 10 / 17 号线 + 市域机场线） |
| `R` | 切换 OSM 城市公路、多级高架与枢纽公交图层（首次开启按需异步加载） |
| `T` | 切换空铁轨换乘通廊指示 |
| `L` | 切换屏幕空间悬浮标牌（飞机 / 动车 / 地标标签） |
| `1` ~ `7` | 一键切换 7 个机位视角预设（`1` 全景 / `2` T2 / `3` 双跑道 / `4` T1 / `5` 虹桥站 / `6` 综合枢纽 / `7` 公务机 FBO） |
| 鼠标拖拽 / 滚轮 | 平移地图 / 以鼠标指针为中心平滑缩放；点击实体或站点标牌打开详情与时刻表 |
| 移动端单指 / 双指捏合 | 单指拖拽平移视口，双指捏合自由缩放并可点击任意实体或站点 |

---

## 快速开始（学生零门槛运行）

### 环境要求
- Node.js 18+（建议 v20 / v22）与 npm

### 1. 克隆并安装依赖
```bash
npm install
```

### 2. 启动开发服务器（无需任何 API Key 即可运行）
```bash
npm run dev
```
浏览器打开 `http://localhost:5173/`。  
未配置任何商业 Key 时，系统会自动加载项目内置的 **777 班虹桥单日全景教学样本快照**（[data/sample-sha-flights.json](./data/sample-sha-flights.json)，含进港 387 班 / 出港 390 班、T1 日韩港澳台全航点与 42 班 C919，界面标注为 `教学样本(777班)`）+ **620 趟上海虹桥站高铁时刻表**（[data/sample-aoh-trains-lite.json](./data/sample-aoh-trains-lite.json)）+ **实时 `ZSSS` METAR 气象**，零费用体验完整空铁联运调度。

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

### 4. 运行单元测试、类型检查与生产构建
```bash
# 运行 Vitest 单元测试（坐标投影、METAR、滑行道寻路、Mini ATC、空铁换乘、安全解析与转义）
npm test

# TypeScript 类型检查 + Vite 生产构建
npm run build
```
*(仓库已配置 GitHub Actions CI [.github/workflows/ci.yml](./.github/workflows/ci.yml)，每次推送与 PR 会自动执行 `tsc --noEmit`、`npm test` 与 `npm run build`。)*

### 5. 部署到 Cloudflare Pages（推荐线上托管方式）
本项目已内置静态回退与 Cloudflare Pages Functions 实时气象代理：
- 线上演示版默认自动加载内置 **777 班真实虹桥教学快照**（`dist/data/sample-sha-flights.json`）与 **620 趟虹桥站高铁快照**（`dist/data/sample-aoh-trains-lite.json`，¥0 扣费，不暴露任何个人 API Key）；
- [functions/api/metar.ts](./functions/api/metar.ts) 会自动作为边缘函数生效，为线上版提供实时 `ZSSS` METAR 天气与跑道风向切换。

在 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** 中按以下参数配置即可：

| 配置项 | 填写值 |
| :--- | :--- |
| Repository | `cloudzun/tinysha` |
| Production branch | `main` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| 环境变量 | 建议配置 `NODE_VERSION = 22`（匹配 `vite@6` / `vitest@5`）；**无需且切勿**配置个人飞常准 Key |

> 💡 **部署提醒**：
> - 请在 Cloudflare Pages 环境变量中设置 `NODE_VERSION = 22`，避免默认旧版 Node 环境与 `vite@6` / `vitest@5` 产生版本不兼容。
> - Cloudflare Pages 及 CI 执行 `npm ci` 时强依赖锁文件一致性，更新依赖后务必同步提交 `package-lock.json`。

---

## 项目目录结构

```text
tinysha/
├── .github/
│   └── workflows/
│       └── ci.yml                      # GitHub Actions CI：类型检查、Vitest 单测与生产构建
├── data/
│   ├── sample-aoh-trains-lite.json     # 620 趟上海虹桥站（AOH）去重跨线复兴号/和谐号教学时刻表
│   └── sample-sha-flights.json         # 777 班虹桥单日全景教学样本（仅供教学实验，禁止商用分发）
├── docs/
│   ├── ARCHITECTURE.md                 # 系统架构、坐标投影、18 层渲染管线、性能优化、状态机与安全防护解析
│   ├── DATA_SOURCES.md                 # 6 大多模态数据源、4 个离线采集脚本、策略 B 成本模型与合规边界
│   ├── REPLICATION_GUIDE.md            # 从 0 到 1 复刻指南、“换一座家乡机场”改造清单与 4 周教学排课大纲
│   └── USER_GUIDE.md                   # 简明操作手册：3 分钟上手 7 大核心玩法、界面分区、8 处彩蛋与 FAQ
├── functions/
│   └── api/
│       └── metar.ts                    # Cloudflare Pages 边缘函数：ZSSS 实时 METAR 代理与 CDN 缓存
├── scripts/
│   ├── enrichShaSnapshot.mjs           # 可选：离线增量拉取全量虹桥航线快照的参考脚本（需手动执行）
│   ├── extract-aoh-lite.mjs            # 从全量高铁数据集提炼虹桥站轻量时刻表快照
│   ├── fetch-osm-hub.mjs               # 从 OpenStreetMap 提取航站楼、雨棚、滑行道与铁路几何
│   └── fetch-osm-roads.mjs             # 从 OpenStreetMap 提取多级高架、主次干道与公交走廊几何
├── server/
│   └── variflightProxy.ts              # 飞常准 MCP 代理、无 eval Python 字面量解析器、磁盘与 LRU 缓存
├── src/
│   ├── audio/
│   │   └── soundscape.ts               # 空间化 Web Audio API 声景（机坪/雨雷/起飞/接地/高铁变频/复飞）
│   ├── data/
│   │   ├── airlines.ts                 # 航司配色、机型参数（含 C919/C909/G650）与特绘编队
│   │   ├── busSchedule.ts              # 虹桥枢纽东/西交通中心及 T1 公交线路与发车时刻表
│   │   ├── hsrTrains.ts                # 虹桥站 16 股道动车时刻表解析与复兴号/和谐号涂装映射
│   │   ├── liveSources.ts              # 多数据源调度、60fps 插值与 sessionStorage 凭据隔离
│   │   ├── metar.ts                    # ZSSS 实时 METAR 解析、天气沙盒覆盖与跑道流向判定
│   │   ├── metroSchedule.ts            # 地铁 2/10/17 号线与市域机场线首末班及站点时刻表
│   │   ├── osm-hub-geometry.json       # OSM 航站楼、雨棚、滑行道、停机位与铁路静态几何数据
│   │   ├── osm-roads.json              # OSM 多级城市高架与路网静态数据（动态 import 异步懒加载）
│   │   ├── provider.ts                 # 统一飞机 11 态契约与 ReadsbJsonAdapter 适配器
│   │   ├── schedule.ts                 # 本地兜底离线班表定义
│   │   ├── transferHelper.ts           # 交互式空铁轨换乘推荐、步行/安检测算与三级风险评估
│   │   └── variflight.ts               # 飞常准前端客户端与机型映射
│   ├── render/
│   │   ├── landmarks.ts                # 国家会展中心（四叶草）、虹桥商务区建筑群与 71 路 BRT 专道
│   │   ├── liveries.ts                 # 俯视飞机矢量/涂装绘制与顶推牵引车绘制
│   │   ├── minimap.ts                  # 右下角枢纽缩略小地图渲染器
│   │   ├── pathOverlay.ts              # 选中实体轨迹与空铁换乘动态流光引导路径层
│   │   ├── renderer.ts                 # 分层 Canvas 2D 渲染引擎、阻尼相机与拾取命中测试
│   │   ├── staticGeometry.ts           # Path2D 建筑/雨棚缓存、分级道路桶与 AABB 视口裁剪
│   │   └── theme.ts                    # 黎明 / 白天 / 黄昏 / 夜景动态调色盘
│   ├── sim/
│   │   ├── flightSim.ts                # 航班 11 态状态机、气象间隔联动、GO_AROUND 与 Mini ATC 调度
│   │   ├── taxiGraph.ts                # 虹桥 OSM 滑行道拓扑图与带转弯惩罚的 Dijkstra 寻路
│   │   └── transitSim.ts               # 16 股道复兴号、地铁、公交、高架车流、红绿灯与折线二分采样
│   ├── ui/
│   │   ├── commandPalette.ts           # 全局快捷搜索面板（Cmd/Ctrl + K）
│   │   ├── escapeHtml.ts               # HTML 文本与属性实体转义工具（防 DOM XSS）
│   │   ├── hud.ts                      # 悬浮 HUD、FIDS 航显大屏、数据源面板与多端交互控制
│   │   ├── inspectorView.ts            # 飞机/高铁/地铁/公交/站点/彩蛋详情检视卡与安全清洗
│   │   ├── photoCard.ts                # 航空拍机纪念卡离屏合成与 PNG 导出
│   │   ├── preferences.ts              # localStorage 偏好/彩蛋持久化与 URL 视角查询参数同步
│   │   └── telemetryPanel.ts           # AOC 24 小时潮汐态势、机位占用率与 16 股道热力面板
│   ├── world/
│   │   └── hongqiaoMap.ts              # 虹桥坐标系投影、跑道/16 股道/彩蛋/视角定义与异步路网加载
│   ├── main.ts                         # 主循环入口、键盘/双指手势事件绑定与模块编排
│   └── style.css                       # 悬浮玻璃态 HUD 与桌面/移动端响应式布局样式
├── tests/
│   ├── flightSim.test.ts               # 航班状态机、复飞、气象间隔与 Mini ATC 单元测试
│   ├── hsrAndTransfer.test.ts          # 高铁时刻表、涂装映射与空铁换乘风险评估单元测试
│   ├── mapAndGraph.test.ts             # 坐标系双向投影与滑行道 Dijkstra 寻路单元测试
│   ├── metar.test.ts                   # METAR 实况解析、趋势组过滤与天气沙盒单元测试
│   ├── uiUtils.test.ts                 # HTML 转义、URL 视角解析与拍机卡文件名单元测试
│   └── variflightProxy.test.ts         # 无 eval Python 字面量解析器与代理辅助单元测试
├── .env.example                        # 环境变量模板（不含真实密钥）
├── .gitignore                          # 忽略 node_modules、dist、.env.local 与 .cache
├── index.html                          # 单页应用入口 HTML
├── LICENSE                             # MIT 开源协议
├── package.json
├── package-lock.json                   # 依赖版本锁文件（供 npm ci / CI 与 Cloudflare Pages 构建使用）
├── tsconfig.json
└── vite.config.ts                      # Vite 配置、开发期 BFF 中间件与滑动窗口限流
```

---

## 推荐给学员的课后拓展练习

1. **练习 1（图形学与建筑细节）**：参考 [src/render/landmarks.ts](./src/render/landmarks.ts) 中「国家会展中心（四叶草）」与虹桥商务区的分层绘制，为 T2 航站楼或虹桥站大屋顶加入随太阳高度角变化的动态投影与夜景玻璃幕墙反光。
2. **练习 2（图论与机坪调度）**：在 [src/sim/taxiGraph.ts](./src/sim/taxiGraph.ts) 中为部分南北联络滑行道增加单向通行约束，并在高峰时段对比单 / 双跑道模式下 `HOLD_SHORT` 队列的平均等待时长。
3. **练习 3（全栈 BFF 与安全加固）**：阅读 [vite.config.ts](./vite.config.ts) 中的滑动窗口限流（`429` + `Retry-After`）、`/api/readsb` SSRF 主机白名单以及 [src/ui/escapeHtml.ts](./src/ui/escapeHtml.ts) 的 XSS 防护，尝试为生产部署补充严格的 CSP（Content-Security-Policy）响应头。
4. **练习 4（空间音频与双声道声场）**：在 [src/audio/soundscape.ts](./src/audio/soundscape.ts) 现有距离衰减的基础上，接入 `StereoPannerNode`，根据飞机或高铁相对相机中心的水平偏移（`worldX - camX`）合成真实的左右声道掠过声场。
5. **练习 5（铁路专题延伸）**：参考本项目的架构，打造独立的「微缩上海虹桥火车站（TinyAOH）」，在 16 台 30 线的基础上实现咽喉区道岔联锁进路、轨道电路信号闭塞与交路接续可视化。

---

## 合规与许可说明

- 本项目仅供**前端图形学、仿真调度与全栈安全架构教学**使用，遵循 [MIT License](./LICENSE)。
- 严禁在中国大陆境内私自采集、向境外上传或公网直播航空无线电（VHF ATC）通话及未脱敏实时空域 ADS-B 信号，详见 [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md)。
