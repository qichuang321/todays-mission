# Today's Mission · Happiness Quest Guild

根据《Happiness Project Proposal by Steven & Shawn & Jay》搭建的校园幸福计划网站。  
网站把提案里的「今日任务 / 社区板 / 任务投稿 / 任务日志 / 线下小摊」做成了一个完整的双语应用。

- **公开网站（GitHub Pages）**：<https://qichuang321.github.io/todays-mission/>
- **项目管理后台**：<https://qichuang321.github.io/todays-mission/admin.html>
- **后端 API（Cloudflare Pages Functions）**：<https://todays-mission-backend.pages.dev>
- **界面语言**：English / 中文
- **线上后端**：Cloudflare Pages Functions（Workers 运行时）+ D1 + KV

## 预览

![Today's Mission 首页](docs/home.png)

![匿名社区板](docs/community.png)

## 线上架构

```text
浏览器
  │
  ├─ GitHub Pages（静态前端）
  │    index.html / admin.html / js / css / assets
  │    路由使用 #/community、#/submit 等 hash，子路径部署和刷新都可用
  │
  └─ Cloudflare Pages Functions（API，pages.dev）
       ├─ D1：任务、匿名分享、审核、点赞、匿名统计
       └─ KV：社区分享图片（单张 4MB 上限，单值不超过 25MB）
```

- GitHub Pages 只负责静态文件；社区板、审核、点赞、投稿和图片上传都由 Cloudflare API 处理。
- 前端地址通过 `public/config.js` 配置；GitHub Actions 构建时用仓库变量 `TM_API_BASE` 写入 API 地址。
- 没有使用 `workers.dev` 作为线上 API：部分网络会拦截该域名，所以后端最终运行在 `*.pages.dev` 的 Pages Functions 上。
- 本地仍保留 Node + SQLite 版本，用于开发、测试和离线演示。

## 已实现的功能

### 1. 今日任务

- 35 个来自提案的初始任务：32 个常规任务（社交连接、个人幸福、善意行动）+ 3 个隐藏任务（SSR）
- 每次抽取有 **5%** 概率出现隐藏任务
- **每次打开或刷新页面都会重新抽取一个任务**；当前任务只保存在本次页面会话中
- 抽到任务后可以「换一个」，完成之前可以随意重抽
- 完成后写入浏览器里的任务日志，并显示第二天领取小糖果的提示
- 抽取、换任务、完成都会作为匿名事件计数，供后台评估使用
- 不需要注册，不需要填写姓名

### 2. 社区板

- 匿名分享任务经历，只能看点赞，**没有评论区**
- 每条分享最多一张图片；同一个浏览器可以连续发布多条，不再限制每天一条
- 新分享进入「等待项目组审核」，审核通过后才显示在社区板
- 支持社区 / 精选·SSR / 我的分享 三个视图
- 浏览器本地记录设备标识，因此「我的分享」只显示当前浏览器发布的内容
- 作者可以删除自己发布的分享；删除时同时移除图片
- 图片会在浏览器里重新压缩成 JPEG 再上传，既控制体积，也会去掉原图 EXIF 信息
- 上传他人照片前必须勾选授权确认，服务器也会再次校验

### 3. 任务投稿

- 可以不填姓名或账号，提交英文和/或中文的任务想法
- 每个想法进入待审核队列，由项目组通过后才加入任务池
- 投稿人可以在同一浏览器看到自己最近提交的想法和审核状态
- 每个设备最多保留 5 条待审核想法，避免刷屏

### 4. 任务日志

- 只存在当前浏览器的 `localStorage`
- 显示完成任务数、本周完成数、有记录的天数
- 保留每次完成的任务快照，任务池以后变更也不会影响旧日志
- 可以清空日志；已发布的匿名分享不受影响
- 清除浏览器数据或换浏览器后，日志不会同步，这是提案中「同一浏览器、不注册账号」的设计

### 5. 线下海报 / 二维码

- `#/poster` 生成一张 A4 彩色可打印海报
- 二维码由浏览器根据公开访问地址实时生成
- 线上优先使用后端 `/api/config` 返回的 `PUBLIC_SITE_URL`，本地开发可自动列出局域网地址
- 手机扫码打不开时，先确认手机和电脑在同一网络，并允许 Windows 防火墙中的 Node.js 专用网络访问
- 海报包含参与流程、奖励说明、四种任务类型、志愿/匿名/无评论/无排名提示
- 打印时自动隐藏网页控件，只保留 A4 海报，正好一页

测试覆盖的打印方式：

- 浏览器「打印 / 存为 PDF」
- 页面提供的 Print / Save as PDF 按钮
- 开发时用 Chrome `Page.printToPDF` 验证过输出为 1 页

### 6. 项目组后台

- 线上地址为 `admin.html`；需要管理密钥，密钥不会出现在公开页面
- 概览：待审核动态、待审核任务、已发布动态、点赞、完成数、今日完成、今日分享、今日参与者
- 动态队列：通过 / 驳回 / 下架 / 单条删除
- 动态列表支持勾选多条后「删除所选 / Delete selected」，后端提供批量删除接口，并同时清理图片和点赞记录
- 任务想法队列：通过（可以修改分类和中英文内容）/ 驳回
- 已加入任务池的社区任务可以「移除出任务池」
- 后台对所有用户输入做 HTML 转义，图片路径做白名单校验

## 本地开发（可选）

线上站点不需要本地 Node 服务也能运行。如果想在本地改样式或测试接口，仍可启动完整 Node 版本：

```powershell
cd "D:\Deepseek Harness\todays-mission"
node server.js
```

- 本地网站：`http://localhost:4173/#/`
- 本地后台：`http://localhost:4173/admin.html`
- 本地接口：同源 `/api/*`
- 本地数据：`data/guild.sqlite`、`data/uploads/`、`data/admin-key.txt`

需要 Node.js 24+（使用 Node 自带的 SQLite）。如果本机 PowerShell 禁用了 `npm.ps1`，直接用 `node server.js` 最稳妥。

想重置本地 Node 版本的数据：停止服务，删除 `data/guild.sqlite*` 和 `data/uploads/` 里的图片，再重新启动。

## Cloudflare 后端

### 线上资源

| 资源 | 名称 |
| --- | --- |
| Pages 项目 | `todays-mission-backend` |
| Pages 地址 | `https://todays-mission-backend.pages.dev` |
| D1 数据库 | `todays-mission` |
| KV 命名空间 | `todays-mission-uploads` |
| 管理密钥 Secret | `ADMIN_KEY` |
| 公开站点变量 | `PUBLIC_SITE_URL` |

### 后端代码

- `worker/index.js`：API 路由（开发用 Node 版本和 Cloudflare 版本使用同一套端点约定）
- `cloudflare/functions/[[path]].js`：Pages Functions 的入口，把请求交给 `worker/index.js`
- `cloudflare/wrangler.toml`：D1 / KV 绑定和 `SITE_TZ`、`PUBLIC_SITE_URL`
- `cloudflare/dist/`：Pages 项目的最小静态占位页
- `worker/schema.sql`：D1 表结构
- `worker/seed.sql`：35 个任务和 4 条示例分享（由 `scripts/generate-worker-seed.mjs` 生成）

### 重新部署后端

```powershell
cd "D:\Deepseek Harness\todays-mission"
npm.cmd install
npm.cmd run cloudflare:deploy
```

首次创建或重建远程数据库：

```powershell
npx wrangler d1 execute todays-mission --remote --file worker/schema.sql
npx wrangler d1 execute todays-mission --remote --file worker/seed.sql
npx wrangler secret put ADMIN_KEY --project-name todays-mission-backend
```

旧版 D1 数据库（`posts` 表含 `UNIQUE(device_id, local_date)`）升级时需要先备份，再执行迁移：

```powershell
cd cloudflare
wrangler d1 export todays-mission --remote --output ../data/backups/d1-before-multiple-posts.sql
wrangler d1 execute todays-mission --remote --file ../worker/migrations/001_allow_multiple_posts.sql
```

本地 Node 版本启动时也会自动检测并迁移旧数据库，不需要手动操作。

> 不要把真实密钥提交到仓库。线上的 `ADMIN_KEY` 只保存在 Cloudflare Secret 中；本机副本在 `data/worker-admin-key.txt`（已加入 `.gitignore`）。

### GitHub Pages 前端

- 仓库：`qichuang321/todays-mission`
- 工作流：`.github/workflows/pages.yml`
- 仓库变量：`TM_API_BASE = https://todays-mission-backend.pages.dev`
- 工作流会把 `public/` 构建到 `dist/pages/`，写入生产 `config.js`，再发布到 GitHub Pages。

本地预览静态构建：

```powershell
$env:TM_API_BASE = "https://todays-mission-backend.pages.dev"
node scripts/build-pages.mjs --require-api
```

然后把这个目录当作静态站点根目录：

```text
dist/pages/
```

必须通过 HTTP 服务器访问，不能直接双击 `index.html`（`file://` 下浏览器会限制模块脚本）。

## 配置项

### 本地 Node 版本

| 环境变量 | 默认值 | 作用 |
| --- | --- | --- |
| `PORT` | `4173` | 网站端口 |
| `HOST` | `0.0.0.0` | 监听地址。需要手机扫码访问局域网时保持 `0.0.0.0`；只在本机访问可设为 `127.0.0.1` |
| `PUBLIC_URL` | 空 | 对外公开地址；设置后海报二维码使用它 |
| `ADMIN_KEY` | 自动生成 | 后台密钥。未设置时保存在 `data/admin-key.txt` |
| `SITE_TZ` | `Asia/Shanghai` | 用于判断「每天」和后台今日统计的时区 |
| `DATA_DIR` | `./data` | SQLite、上传图片和密钥的存放目录 |

### Cloudflare 线上版本

| 名称 | 位置 | 作用 |
| --- | --- | --- |
| `ADMIN_KEY` | Pages Secret | 后台密钥 |
| `PUBLIC_SITE_URL` | `cloudflare/wrangler.toml` 的 `[vars]` | 海报二维码使用的公开网站地址 |
| `SITE_TZ` | `cloudflare/wrangler.toml` 的 `[vars]` | 每日日期和后台统计时区 |
| `DB` | D1 绑定 | 线上数据库 |
| `UPLOADS` | KV 绑定 | 社区图片 |

## 测试

```powershell
node scripts/smoke-test.mjs
```

如果 PowerShell 允许运行 npm 脚本，也可以用 `npm.cmd test`。测试会启动一个使用临时数据目录的隔离 Node 服务器，不会改动本地或线上数据。覆盖：

- 35 个初始任务与 4 条示例分享
- 匿名分享进入审核、同一浏览器可连续发布多条
- 管理员鉴权、动态审核发布
- 点赞 / 取消点赞
- 非作者不能删除、作者可以删除
- 后台批量删除多条帖子，并确认从管理列表移除
- 任务投稿、后台审核、进入公开任务池

服务端脚本语法检查：

```powershell
node --check server.js
node --check lib/missions.js
```

## 文件结构

```text
todays-mission/
├─ server.js                  本地 Node 版本：HTTP 服务、SQLite、审核逻辑
├─ lib/missions.js            初始任务池（英文 + 中文）
├─ lib/seed-posts.js          示例分享
├─ public/                    GitHub Pages 静态前端
│  ├─ index.html
│  ├─ admin.html
│  ├─ config.js               本地为空；GitHub Actions 构建时写入后端地址
│  ├─ styles.css
│  ├─ admin.css
│  ├─ js/
│  │  ├─ app.js               抽任务、社区、投稿、日志、海报
│  │  ├─ admin.js             后台交互
│  │  ├─ core.js              本地存储、请求、图片压缩、API 地址解析
│  │  ├─ i18n.js              中英文文案
│  │  └─ icons.js             内联 SVG 图标
│  ├─ vendor/qrcode.js        二维码生成库（MIT）
│  └─ assets/                 字体、示例插画、favicon、纸张纹理
├─ worker/
│  ├─ index.js                Cloudflare / Pages Functions 共用 API 路由
│  ├─ schema.sql              D1 表结构
│  ├─ seed.sql                初始任务与示例分享
│  └─ migrations/             D1 数据库升级脚本
├─ cloudflare/
│  ├─ functions/[[path]].js   Pages Functions 入口
│  ├─ wrangler.toml           D1 / KV 绑定
│  └─ dist/index.html         Pages 最小占位静态页
├─ scripts/
│  ├─ build-pages.mjs         构建 dist/pages
│  ├─ generate-worker-seed.mjs 生成 worker/seed.sql
│  ├─ smoke-test.mjs          Node API 快速测试
│  └─ cdp-*.mjs               开发用截图、表达式检查和 PDF 打印
├─ .github/workflows/pages.yml GitHub Pages 自动部署
├─ docs/                      README 预览图
└─ data/                      本地运行时数据，不提交
```

## 内容与设计说明

- 视觉方向来自提案里的两张参考图：深绿 + 羊皮纸 + 金色、故事书/任务公会气质、卡牌式今日任务。
- 初始任务保留提案的中英文内容；其中微积分挑战按题意把「find f(x)」修正为求导 `f'(x)`。
- 社区里的 4 条「Guild example」是页面示例，用于展示社区板的样子，后台可以删除。
- 所有参与均自愿；网站没有评论、排行榜、金钱奖励或真实姓名。
- 照片上传前必须确认已获得照片中人物的同意。
- 任务日志保存在浏览器；完成次数会以随机设备标识做匿名聚合统计，后台只看到总数，不看到真实身份。
- 线上前端和 API 都在 HTTPS 下；管理密钥只保存在 Cloudflare Secret，不会进入 GitHub 仓库。

## 第三方资源

- **QR Code Generator** by Kazuhiko Arase — MIT，见 `public/vendor/qrcode-LICENSE.txt`
- **Cormorant Garamond** — SIL Open Font License，见 `public/assets/fonts/CormorantGaramond-LICENSE.txt`
- **Nunito Sans** — SIL Open Font License，见 `public/assets/fonts/NunitoSans-LICENSE.txt`
- 其余插画（日落、歌单）和纸张纹理为本项目内联/自绘 SVG。
