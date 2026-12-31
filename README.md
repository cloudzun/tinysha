# TinySHA · 微缩上海虹桥国际机场与枢纽实时仿真

[![Live Demo](https://img.shields.io/badge/Live_Demo-tinysha.huaqloud.com-0ea5e9?style=flat-square)](https://tinysha.huaqloud.com/)
[![Stack](https://img.shields.io/badge/Canvas_2D_%2B_TypeScript-Vite_6-3178c6?style=flat-square)](#核心特性)
[![Dataset](https://img.shields.io/badge/内置真数据-853_航班_%7C_773_高铁_%7C_35_公交-10b981?style=flat-square)](#快速开始学生零门槛运行)
[![Zero API Key](https://img.shields.io/badge/API_Key-免配置即开即看-f59e0b?style=flat-square)](#快速开始学生零门槛运行)
[![License: MIT](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](./LICENSE)

> **[🌐 在线体验 TinySHA（https://tinysha.huaqloud.com/）](https://tinysha.huaqloud.com/)** — 聚焦纯粹直读观察，零门槛打开即看，免 API Key，内置 **853 班虹桥单日全景航班（含 173 班个人飞行足迹标注）** + **773 趟 12306 每日自动刷新虹桥站高铁时刻表（适配 2026 版 G/T/K/C 新车次）** + **35 条枢纽在运公交与长三角快巴** + **实时 `ZSSS` METAR 气象**。

---

## 项目背景与教学价值

灵感来自 Hacker News 热门项目 [Tiny SFO](https://tinysfo.com/)，**TinySHA** 立足亚洲独有的 **上海虹桥综合交通枢纽**，将 **虹桥国际机场（`ZSSS` / `SHA` T1 / T2 / 公务机基地 FBO）**、**16 台 30 线上海虹桥火车站（`AOH`）**、**地铁 2 / 10 / 17 号线与市域机场线**、**35 条枢纽在运公交及长三角快巴** 及周边 **虹桥商务区与国家会展中心（四叶草）** 浓缩于同一块实时微缩画布。全栈采用 **零 3D 框架的原生 HTML5 Canvas 2D + TypeScript + Vite BFF**，非常适合作为高校与实训营的一体化工程教学案例：

- **前端图形学与算法图论可视化**：从 WGS-84 本地米制投影、`Path2D` 几何缓存与 AABB 视口裁剪的 18 层 Canvas 2D 渲染管线，到带转弯惩罚的滑行道 Dijkstra 寻路与折线二分采样，抽象算法直接在画布上实时呈现。
- **纯粹直读仿真与多模态真数据管线**：围绕纯净 **10 态航班状态机**联动真实 `ZSSS` METAR 风向跑道流向与安全间隔；内置脱敏教学快照与 **个人飞行记录 CSV 合并脚本**、**12306 每日自动刷新工作流**，实现零费用开箱体验，同时完整保留实况数据接入链路。
- **全栈安全防护与工程测试闭环**：完整示范 Vite 开发期 BFF 代理、Cloudflare Pages 边缘函数、无 `eval` 字面量解析、SSRF 白名单、滑动窗口限流、DOM XSS 转义、Vitest 单元测试与 GitHub Actions 自动化 CI / 定时刷新工作流。

---

## 📚 教学与使用文档导航

无论你是第一次打开页面观景、准备课堂演示，还是打算导入个人飞行记录、深挖源码或复刻一座家乡机场，都可以按角色直达对应文档：

| 文档 | 适用对象 / 阅读时机 | 核心内容 |
| :--- | :--- | :--- |
| [📖 纯直读观景操作手册（USER_GUIDE.md）](./docs/USER_GUIDE.md) | **初次体验 / 课堂演示必看** | 3 分钟上手 6 大核心观景功能、界面分区、快捷键与 FAQ |
| [🛰️ 数据来源与采集管线（DATA_SOURCES.md）](./docs/DATA_SOURCES.md) | **了解真数据怎么来** | 航空/高铁/地铁/35 条公交/OSM 6 大数据源、6 个离线与定时脚本、策略 B 成本与合规红线 |
| [🏗️ 系统架构与技术解析（ARCHITECTURE.md）](./docs/ARCHITECTURE.md) | **深入代码与原理** | 坐标投影、18 层渲染管线、Path2D/视口裁剪优化、10 态状态机、12306 自动刷新与 BFF 安全防护 |
| [🛠️ 从 0 到 1 复刻指南（REPLICATION_GUIDE.md）](./docs/REPLICATION_GUIDE.md) | **动手复刻与数据定制** | 6 步工程拆解、导入个人飞行 CSV 实战、12306 定时刷新复用、“换一座机场”改造与 4 周教学大纲 |

---

## 核心特性

### ① 多模态微缩枢纽底座与三大真实数据扩充
- **真实地理尺度与双向坐标投影**：以虹桥基准点（ARP `31.1980° N, 121.3340° E`）为原点构建米制平面坐标系，支持 WGS-84 经纬度与画布坐标精确双向互转（`latLonToWorld` / `worldToLatLon`）。
- **853 班虹桥单日全景航班 + 个人飞行足迹标注**：还原东跑道 `18L/36R`（沥青）与西跑道 `18R/36L`（混凝土）、301 段真实 OSM 滑行道拓扑与 70 个停机位布局；内置 **853 班虹桥单日全景航班样本**（[data/sample-sha-flights.json](./data/sample-sha-flights.json)，含出港 429 / 进港 424、42 个通航机场含新增 **大理 `DLU`** 与 **柳州 `LZH`**、44 班 C919 及东航进博号 / 迪士尼 / 吉祥牡丹 / 湾流 G650 特绘编队），并融合 **173 个个人飞行足迹航班**（累计 252 条乘机记录），同时提供可复用脚本 [scripts/mergeFlightRecords.mjs](./scripts/mergeFlightRecords.mjs) 让你导入自己的飞行 CSV。
- **12306 每日自动刷新上海虹桥站（`AOH`）高铁时刻表**：还原 **高速场 + 综合场共 16 股道** 与 **773 趟当日开行去重跨线列车**（[data/sample-aoh-trains-lite.json](./data/sample-aoh-trains-lite.json)，已刷新至 `2026-12-31`，全面适配 2026-12-28 全国调图与 2026 版 `G/T/K/C` 新车次编排，含 **360 趟**真实复兴号/和谐号车组号），支持 8 / 16 节编组多涂装与半透明站台雨棚透视；由 [scripts/refresh-aoh-12306.mjs](./scripts/refresh-aoh-12306.mjs)（零种子双通道全量发现）与 [.github/workflows/refresh-hsr.yml](./.github/workflows/refresh-hsr.yml) 每天北京时间 `04:30` 自动刷新并带 `< 300` 趟安全熔断与 `--strict` 失败告警保护。
- **地下轨交 X 光与 35 条枢纽公交 / 长三角快巴**：提供地铁 **2 / 10 / 17 号线**（含 2 号线西延伸终点蟠祥路·国家会计学院）与 **市域机场线**（2026-04-01 新首末班 `05:45–22:00`）地下 X 光透视层；枢纽公交覆盖 **35 条在运真实线路**（[src/data/busSchedule.ts](./src/data/busSchedule.ts)：东交通中心 9 条含 71 路 T2 线 / 941 / T1-T2 免费摆渡车 / 机场环一线与夜宵线，已下线停运的机场一线；西交通中心 20 条含 835 / 闵行 23 / 商务区 2 路 / 虹练 / 虹南 / 嘉虹 / 示范区毗邻线及虹桥客运西站苏州/杭州/无锡南通快巴；T1 公交站 6 条含 806 / 摆渡车 / 91·196 接驳）；路面同屏优雅控流 `≤ 16` 辆，枢纽大屏与地图站点时刻表展示全部 35 条。
- **OSM 枢纽几何与纯视觉城市风貌**：真实提取 OSM 航站楼、候车厅、GTC、机库、滑行道与多级高架路网，精细呈现 **国家会展中心（四叶草）**、**虹桥商务区核心建筑群**、**虹桥老塔台**、**空港一路拍机点与摄影师闪光灯**、**71 路中运量 BRT 专道**、**T2 出租车蓄车长龙**、机坪地勤保障车辆动画、C919 与公务机基地 FBO。

### ② 纯粹直读观察与真实气象物理联动
- **4 合 1 纯直读枢纽大屏与「✦ 我飞过」足迹筛选**：支持在航班 FIDS（853 班）、虹桥高铁（773 趟）、地铁/市域线与 35 条枢纽公交 4 张看板间自由切换；FIDS 面板内置 **「✦ 我飞过」** 一键筛选与 `✦ 飞过×N` 徽章，点击已在场班次立刻飞镜定位追踪，点击未在场班次温和提示计划时刻，绝不强行派飞或改写运行秩序。
- **个人飞行足迹与轨迹引导**：画布上已乘过的航班标牌附带精致星标 `✦`，选中飞机后详情卡展示纯粹运营数据与 **「我的飞行足迹（乘坐次数与最近日期）」**，并在画布高亮当前滑行 / 五边进近 / 股道运行引导轨迹。
- **真实 `ZSSS` METAR 气象驱动**：通过 BFF / Cloudflare Edge 实时拉取 `aviationweather.gov` 的 `ZSSS` METAR 报文，依真实风向自动判定向北（`36L 起 / 36R 落`）或向南（`18R 起 / 18L 落`）运行流向，自动联动跑道/滑行道低能见度灯光、进近与起飞物理间隔以及云雾雨雷特效。
- **24 小时枢纽潮汐态势面板（AOC Telemetry）**：汇总航空 / 高铁 24 小时双柱潮汐分布（点击任意整点柱一键跳转仿真时钟）、T1 / T2 / 远机位实时占用率与虹桥站 16 股道状态热力格。

### ③ 视听体验与便捷工具
- **全局快捷搜索（`Cmd / Ctrl + K`）**：一键模糊检索全枢纽航班号（支持直接搜 **「我飞过」**）、高铁车次/动车组号、地铁 / 35 条公交线路、站点、停机位与 7 个视角预设，回车直达追踪。
- **空间化 Web Audio 声景**：零外部音频素材，纯 Web Audio API 合成机坪底噪、雨声滤波与远雷轰鸣、离场推力、接地轮胎声与高铁发车 IGBT 变频加速声，按实体与相机距离 / 缩放自动衰减，后台切屏自动静音挂起（默认静音）。
- **URL 机位同步、多端交互与多数据源切换**：URL Hash 参数双向同步视角、缩放、时刻与图层，复制地址栏即可分享机位；`localStorage` 持久化个人偏好；原生支持桌面滚轮与 **移动端双指捏合缩放**；支持切换内置全景样本、飞常准（VariFlight AI MCP）实况班表与按需单机 GPS / 实拍图、本地 RTL-SDR（`readsb` / `dump1090`）与 Flightradar24 API。

### ④ 性能、安全与自动化工程
- **高频 Canvas 渲染优化**：静态建筑与站台雨棚预编译为 `Path2D` 缓存，多级路网 7 桶合批并配合 AABB 视口裁剪；`osm-roads.json` 采用动态 `import()` 异步代码分割按需懒加载，显著减小首屏体积。
- **全栈安全与费用防护**：开发期 BFF 代理与 Cloudflare Pages 边缘函数隔离密钥与跨域请求；后端内置无 `eval` Python 字面量解析器、滑动窗口限流（`429` + `Retry-After`）、`/api/readsb` SSRF 主机白名单与磁盘/LRU 缓存（策略 B 防误扣费）；前端具备统一 HTML 转义防 DOM XSS（[src/ui/escapeHtml.ts](./src/ui/escapeHtml.ts)）与 `sessionStorage` 凭据隔离。
- **自动化 CI 与每日定时数据刷新**：配备 Vitest 单元测试与 GitHub Actions CI（[.github/workflows/ci.yml](./.github/workflows/ci.yml)）自动校验类型、单测与生产构建，并配备 [.github/workflows/refresh-hsr.yml](./.github/workflows/refresh-hsr.yml) 每日定时刷新 12306 虹桥站时刻表。

---

## 快捷操作与键盘快捷键

| 快捷键 / 手势 | 功能说明 |
| :--- | :--- |
| `Space` | 暂停 / 恢复仿真时钟与全场运行 |
| `Cmd / Ctrl + K` | 打开全局快捷搜索面板（支持搜「我飞过」，`↑↓` 选择、`Enter` 跳转、`Esc` 关闭） |
| `H` | 切换沉浸观景模式（隐藏 / 显示所有悬浮 HUD 面板） |
| `M` | 切换地下轨交 X 光透视层（2 / 10 / 17 号线 + 市域机场线） |
| `R` | 切换 OSM 城市公路、多级高架与 35 条枢纽公交图层（首次开启按需异步加载） |
| `L` | 切换屏幕空间悬浮标牌（飞机 / 动车 / 地标标签） |
| `1` ~ `7` | 一键切换 7 个机位视角预设（`1` 全景 / `2` T2 / `3` 双跑道 / `4` T1 / `5` 虹桥站 / `6` 综合枢纽 / `7` 公务机 FBO） |
| 鼠标拖拽 / 滚轮 | 平移地图 / 以鼠标指针为中心平滑缩放；点击实体或地铁/公交站点标牌打开详情与时刻表 |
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
未配置任何商业 Key 时，系统会自动加载项目内置的 **853 班虹桥单日全景航班样本**（[data/sample-sha-flights.json](./data/sample-sha-flights.json)，含出港 429 班 / 进港 424 班、42 个通航机场、44 班 C919 与 173 班个人飞行足迹标注）+ **773 趟上海虹桥站当日高铁时刻表**（[data/sample-aoh-trains-lite.json](./data/sample-aoh-trains-lite.json)）+ **35 条枢纽在运公交与长三角快巴** + **实时 `ZSSS` METAR 气象**，零费用开箱即看。

### 3. （可选）导入个人飞行 CSV / 刷新 12306 高铁或 AirLabs 虹桥航班
```bash
# 将个人历史飞行记录 CSV 合并进虹桥航班样本，标注「✦ 我飞过」足迹
node scripts/mergeFlightRecords.mjs /path/to/flight-records.csv

# 手动从 12306 + rail.re 刷新当日上海虹桥站（AOH）高铁车次与动车组号
node scripts/refresh-aoh-12306.mjs

# AirLabs 免费 FIDS 聚合 + OpenSky/tar1090-db/ADSBDB 离线机型机龄补齐（无 Key 自动仅跑离线补齐）
node scripts/refresh-sha-flights.mjs
```
详细字段格式与参数说明请见 [DATA_SOURCES.md](./docs/DATA_SOURCES.md) 与 [REPLICATION_GUIDE.md](./docs/REPLICATION_GUIDE.md)。

### 4. （可选）接入飞常准实况数据源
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

### 5. 运行单元测试、类型检查与生产构建
```bash
# 运行 Vitest 单元测试
npm test

# TypeScript 类型检查 + Vite 生产构建
npm run build
```
*(仓库已配置 GitHub Actions CI [.github/workflows/ci.yml](./.github/workflows/ci.yml)，每次推送与 PR 会自动执行 `tsc --noEmit`、`npm test` 与 `npm run build`。)*

### 6. 部署到 Cloudflare Pages（推荐线上托管方式）
本项目已内置静态回退与 Cloudflare Pages Functions 实时气象代理：
- 线上演示版默认自动加载内置 **853 班虹桥单日全景航班快照**（`dist/data/sample-sha-flights.json`）与 **773 趟 12306 每日刷新高铁快照**（`dist/data/sample-aoh-trains-lite.json`，¥0 扣费，不暴露任何个人 API Key）；
- [functions/api/metar.ts](./functions/api/metar.ts) 会自动作为边缘函数生效，为线上版提供实时 `ZSSS` METAR 天气与跑道风向自动判定。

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
│       ├── ci.yml                      # GitHub Actions CI：类型检查、Vitest 单测与生产构建
│       ├── refresh-hsr.yml             # 每日北京时间 04:30 自动刷新 12306 虹桥站高铁时刻表并提交推送
│       └── refresh-sha-flights.yml     # 每日 06:30 / 15:30 CST 通过 AirLabs + 离线航空器库聚合刷新虹桥航班快照
├── data/
│   ├── sample-aoh-trains-lite.json     # 773 趟上海虹桥站（AOH）12306 每日刷新跨线复兴号/和谐号时刻表
│   └── sample-sha-flights.json         # 853 班虹桥单日全景航班样本（含 173 班个人飞行足迹，仅供教学实验）
├── docs/
│   ├── ARCHITECTURE.md                 # 系统架构、坐标投影、18 层渲染管线、10 态状态机、12306 定时架构与 BFF 安全
│   ├── DATA_SOURCES.md                 # 6 大多模态数据源、7 个采集/合并/刷新脚本、35 条公交清单、策略 B 与合规边界
│   ├── REPLICATION_GUIDE.md            # 从 0 到 1 复刻指南、导入飞行 CSV、12306 定时刷新与“换一座机场”改造清单
│   └── USER_GUIDE.md                   # 纯直读观景操作手册：3 分钟上手 6 大功能、界面分区、快捷键与 FAQ
├── functions/
│   └── api/
│       └── metar.ts                    # Cloudflare Pages 边缘函数：ZSSS 实时 METAR 代理与 CDN 缓存
├── scripts/
│   ├── enrichShaSnapshot.mjs           # 可选：离线增量拉取全量虹桥航线快照的参考脚本（需手动执行）
│   ├── extract-aoh-lite.mjs            # 离线备选：从全量高铁数据集提炼虹桥站轻量时刻表快照
│   ├── fetch-osm-hub.mjs               # 从 OpenStreetMap 提取航站楼、雨棚、滑行道与铁路几何
│   ├── fetch-osm-roads.mjs             # 从 OpenStreetMap 提取多级高架、主次干道与公交走廊几何
│   ├── mergeFlightRecords.mjs          # 将个人历史飞行记录 CSV 合并进虹桥航班样本并标注「我飞过」足迹
│   ├── refresh-aoh-12306.mjs           # 直连 12306 + rail.re 零种子刷新当日虹桥站车次与动车组号（带 <300 熔断）
│   └── refresh-sha-flights.mjs         # AirLabs FIDS 聚合 + 现有快照合并 + OpenSky/tar1090-db/ADSBDB 离线机型机龄补齐
├── server/
│   └── variflightProxy.ts              # 飞常准 MCP 代理、无 eval Python 字面量解析器、磁盘与 LRU 缓存
├── src/
│   ├── audio/
│   │   └── soundscape.ts               # 空间化 Web Audio API 声景（机坪/雨雷/起飞/接地/高铁变频）
│   ├── data/
│   │   ├── airlines.ts                 # 航司配色、机型参数（含 C919/C909/G650）与特绘编队
│   │   ├── busSchedule.ts              # 35 条虹桥枢纽东/西交通中心、客运西站快巴及 T1 在运公交线路与控流调度
│   │   ├── hsrTrains.ts                # 虹桥站 16 股道动车时刻表解析与复兴号/和谐号涂装映射
│   │   ├── liveSources.ts              # 多数据源调度、60fps 插值与 sessionStorage 凭据隔离
│   │   ├── metar.ts                    # ZSSS 实时 METAR 解析与风向自动跑道流向判定
│   │   ├── metroSchedule.ts            # 地铁 2/10/17 号线与市域机场线首末班及站点时刻表
│   │   ├── osm-hub-geometry.json       # OSM 航站楼、雨棚、滑行道、停机位与铁路静态几何数据
│   │   ├── osm-roads.json              # OSM 多级城市高架与路网静态数据（动态 import 异步懒加载）
│   │   ├── provider.ts                 # 统一飞机 10 态契约、个人飞行足迹字段与 ReadsbJsonAdapter 适配器
│   │   ├── schedule.ts                 # 本地兜底离线班表定义
│   │   └── variflight.ts               # 飞常准前端客户端与机型映射
│   ├── render/
│   │   ├── landmarks.ts                # 国家会展中心（四叶草）、虹桥商务区建筑群与 71 路 BRT 专道
│   │   ├── liveries.ts                 # 俯视飞机矢量/涂装绘制与顶推牵引车绘制
│   │   ├── minimap.ts                  # 右下角枢纽缩略小地图渲染器
│   │   ├── pathOverlay.ts              # 选中实体（飞机/高铁/地铁/公交）运行轨迹引导层
│   │   ├── renderer.ts                 # 18 层 Canvas 2D 渲染引擎、阻尼相机与拾取命中测试
│   │   ├── staticGeometry.ts           # Path2D 建筑/雨棚缓存、分级道路桶与 AABB 视口裁剪
│   │   └── theme.ts                    # 黎明 / 白天 / 黄昏 / 夜景动态调色盘
│   ├── sim/
│   │   ├── flightSim.ts                # 纯净 10 态航班状态机、实时气象间隔联动与防穿模滑行队列
│   │   ├── taxiGraph.ts                # 虹桥 OSM 滑行道拓扑图与带转弯惩罚的 Dijkstra 寻路
│   │   └── transitSim.ts               # 16 股道复兴号、地铁、35 条公交（≤16 同屏）、高架车流、地勤车与二分采样
│   ├── ui/
│   │   ├── commandPalette.ts           # 全局快捷搜索面板（Cmd/Ctrl + K，支持搜「我飞过」）
│   │   ├── escapeHtml.ts               # HTML 文本与属性实体转义工具（防 DOM XSS）
│   │   ├── hud.ts                      # 悬浮 HUD、纯直读 4 合 1 枢纽大屏（含「✦ 我飞过」）、数据源面板与多端交互
│   │   ├── inspectorView.ts            # 纯粹运营详情检视卡（含「我的飞行足迹」与站点时刻表）
│   │   ├── preferences.ts              # localStorage 图层/天色偏好持久化与 URL Hash 视角同步
│   │   └── telemetryPanel.ts           # AOC 24 小时潮汐态势、机位占用率与 16 股道热力面板
│   ├── world/
│   │   └── hongqiaoMap.ts              # 虹桥坐标系投影、跑道/16 股道/拍机点/视角定义与异步路网加载
│   ├── main.ts                         # 主循环入口、键盘/双指手势事件绑定与模块编排
│   └── style.css                       # 悬浮玻璃态 HUD 与桌面/移动端响应式布局样式
├── tests/                              # Vitest 单元测试套件（坐标投影、滑行道寻路、METAR、仿真、安全工具等）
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
2. **练习 2（图论与机坪滑行）**：在 [src/sim/taxiGraph.ts](./src/sim/taxiGraph.ts) 中为部分南北联络滑行道增加单向通行约束，并在早晚高峰时段统计 `HOLD_SHORT` 队列的平均等待时长。
3. **练习 3（数据工程与自动化管线）**：参考 [scripts/mergeFlightRecords.mjs](./scripts/mergeFlightRecords.mjs) 与 [scripts/refresh-aoh-12306.mjs](./scripts/refresh-aoh-12306.mjs)，为你自己的常飞机场编写一份个人乘机 CSV 合并与列车时刻表定时刷新流水线。
4. **练习 4（全栈 BFF 与安全加固）**：阅读 [vite.config.ts](./vite.config.ts) 中的滑动窗口限流（`429` + `Retry-After`）、`/api/readsb` SSRF 主机白名单以及 [src/ui/escapeHtml.ts](./src/ui/escapeHtml.ts) 的 XSS 防护，尝试为生产部署补充严格的 CSP（Content-Security-Policy）响应头。
5. **练习 5（空间音频与双声道声场）**：在 [src/audio/soundscape.ts](./src/audio/soundscape.ts) 现有距离衰减的基础上，接入 `StereoPannerNode`，根据飞机或高铁相对相机中心的水平偏移（`worldX - camX`）合成真实的左右声道掠过声场。

---

## 合规与许可说明

- 本项目仅供**前端图形学、多模态仿真与全栈安全架构教学**使用，遵循 [MIT License](./LICENSE)。
- 严禁在中国大陆境内私自采集、向境外上传或公网直播航空无线电（VHF ATC）通话及未脱敏实时空域 ADS-B 信号，详见 [docs/DATA_SOURCES.md](./docs/DATA_SOURCES.md)。
