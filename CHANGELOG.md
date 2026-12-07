# 更新日志

游戏版本：王者万象棋 S1 · 9/24。网站的每次发布都有发布号（`site/dist/release.json`），部署细节见 [docs/deployment.md](docs/deployment.md)。

## v5.0.5 · 2026-12-07 · 内页可收录（每路由独立静态页）

**为什么要改**

Search Console 报「备用网页（有适当的规范标记）」。原因是站点所有路径都回退到同一份 `index.html`，而它写死了 `<link rel="canonical" href="https://wxq.007.al/">`——`/comps`、`/routes`、`/r/<id>` 在 Google 首抓时等于集体声明「我是首页的备用页」，于是全被判成重复页不收录。`app.js` 的 `setSeo()` 运行时会改 canonical，但首抓不执行 JS。

**数据流程**

- 新增：`scripts/build_seo_pages.mjs` 为每个可索引地址生成独立静态页——5 个固定页、10 个路线详情 `/r/<id>`、10 个对局页 `/play/<id>`，外加 `404.html`；每份的 `title` / `description` / `canonical` / `og:*` / `twitter:*` 都是该地址自己的值。
- 新增：`site/dist/data/seo.js` 作为标题与描述的唯一来源，`app.js` 运行时与生成脚本都读它，不再各写一份。
- 修复：`/r/<id>` 原来与 `/routes` 共用同一组 title/description，10 个页面互相重复；改为按路线名生成（`<路线名>阵容怎么打`），`/play/<id>` 同理。
- 修复：`sitemap.xml` 从 1 个地址扩到 26 个（首页 + 5 个固定页 + 10 个路线页 + 10 个对局页），不再只提交首页。

**路由**

- 修复：`vercel.json` 的 `rewrites` 改为按路由命中各自静态页；去掉「所有非静态路径都改写 `index.html`」的兜底。
- 修复：`deploy/Caddyfile` 改用 `try_files {path} {path}/index.html`，未匹配的路径由 `handle_errors` 返回 `404.html`。
- 修复：不存在的地址原来返回 **200**（soft 404，`/nonexistent-xyz` 也 200），现在返回 **404**；`404.html` 带 `noindex` 且不带 canonical。`scripts/serve.mjs` 与 `verify-ui.mjs` 的本地静态解析同步成这套规则。

**验证与部署**

- 新增：`verify-site.mjs` 逐页校验 canonical / `og:url` / title / description 与 `data/seo.js` 一致、title 不重复、sitemap 覆盖全部页面且无重复地址、`404.html` 必须 `noindex`。
- CI：`auto-update.yml` 在 `build_comps_site.mjs` 之后增加生成静态页的步骤，保证 `release.json` 的摘要与文件一致。
- 文档：`docs/deployment.md` 更新路由说明（并写明不要再用「全部改写 index.html」的做法）；`docs/scripts.md` 补该脚本一节，同时修正「定时触发已暂停」这条过时描述（12-04 已恢复）。
## v5.0.4 · 2026-12-07 · 统计与变阵口径对齐

**数据流程**

- 修复：清掉 18 条记录上残留的 2026-11-21 统计。这 18 条同属 `rosterKey = 7|1101|1121|1131|1201|1211|5231|5241`，2026-12-04 的两次抓取都没再单独列出它（`minimumCount=10` 下不足 10 场），但合并时没开 `--reset-unmatched`，旧值被保留，而 `statsSnapshot.fetchedAt` 写的是 12-04，等于「旧数字挂新日期」。带统计记录 111 → 93。
- 修复：清掉 1 条记录（阿离伞猫无限轰炸）上残留的 3 条旧变阵，它的 `rosterKey` 已不在 2026-12-04 的变阵快照里。有变阵记录 71 → 70，变阵总数 1,044 → 1,041。
- 修复：`merge_variants.mjs` 新增 `--reset`，**默认关闭**。全量刷新时先清空所有记录的 `variants`，本次没补上的保持 `null`；不开时部分快照会留下上一次的变阵。
- 修复：`variantsSnapshot` 的 `recordsFilled` / `recordsWithVariants` / `variantsTotal` 与数据一致（70 / 70 / 1,041）。v5.0.3 合并时 `merge_variants.mjs` 写的就是 70 / 70 / 1,041，但它与实际数据对不上——`data/comps.json` 里另有 1 条残留记录带 3 条变阵，校验因此报计数不符；当时把三个计数手工改成 71 / 71 / 1,044 才通过，是错的。现在数据与计数一起回到 70 / 70 / 1,041。
- 修复：`merge_variants.mjs` 的跳过日志把「条记录」写成「个 key」，容易误读成 22 个 key 被跳过（实际 `snapshots/probe-variants/known-skip-keys.json` 里是 4 个 key，22 是受影响的记录数）。

**数据现状**

- 496 条记录：93 条有 datawxq 统计（快照 2026-12-04，样本 346,516），70 条有变阵（1,041 条）。
- 其余 403 条在站点 `minimumCount=10` 口径下没有返回样本，显示「暂无统计」，不估算。

## v5.0.3 · 2026-12-04 · datawxq 统计与变阵刷新

**数据流程**

- 数据：`data/comps.json` 的 datawxq 统计刷新到 2026-12-04。抓取改用 `minimumCount=10`（不再停留在站点默认的 50），站点返回 33 套阵容、样本 346,516 场，其中 17 个 `rosterKey` 匹配到 93 条记录。
- 数据：变阵同步刷新，覆盖记录从 66 增至 70，变阵总数 1,041 条；`variants.length > stats.variantCount` 的记录由 41 降至 10。
- 修复：`merge_variants.mjs` 不再直接把服务端的 `addedHeroes`/`removedHeroes` 当作相对请求 rosterKey 的差集。这两份字段多数时候确实是差集（581 条变阵里 547 条相同），但服务端对少数阵容换了聚类锚点，会出现「added 的英雄本来就在基准里、`lineupKey` 又等于基准」的情况。改为以响应里的 `heroes` 为事实、对当前基准重算差集，并校验 `lineupKey` 与英雄集合一致。新增 `scripts/lib/variant-roster.mjs` 承载该逻辑与回归测试。
- 修复：`merge_stats.mjs` 新增 `--reset-variants` / `--reset-unmatched`，**默认关闭**。全量刷新时开启，让本次没命中的记录不留旧值；部分快照下保持关闭，避免抹掉其他记录已有的统计与变阵。

**脚本与工具**

- 新增：`fetch_stats.mjs` 支持 `--gap` / `--settle` / `--first-wait`，可把每轮节奏拉长到分钟级以降低风控命中。
- 新增：`fetch_stats.mjs` 在 `findRejectedCapture` 命中时把响应原文落盘到 `snapshots/probe-stats/rejected-*.json`，便于区分真风控与正则误报。
- 修复：统计抓取用 `window.__wxqEpoch` 隔离导航首屏请求，只采纳切换筛选后、且请求体明确 `minimumCount=10` 的响应；此前首屏的 `minimumCount=50` 会被当作本次查询参数与分页总数。

**验证与部署**

- 修复：`validate.mjs` 不再比较 `variants.length` 与 `stats.variantCount`——两者来自不同服务端口径，不能互相充当边界；改为校验每条变阵的 `lineupKey` 与 `heroes` 一致、`addedHeroes`/`removedHeroes` 等于按当前基准重算的差集。
- CI：新增 `.gitattributes` 行尾规则（`*.mjs`/`*.js`/`*.json`/`*.py`/`*.yml`/`*.md`/`*.css`/`*.html` 一律 `text eol=lf`），避免 Windows 上 `core.autocrlf=true` 造成整文件假 diff。
## v5.0.2 · 2026-12-02 · 卡池图片 fail-closed

**数据流程**

- 修复：`build_data.py` 必须显式选择卡牌快照（`--fetch` 或 `--raw <snapshot-dir>`），不再回退到固定的 `research/raw-20260925`；`--raw` 目录名必须是 `raw-YYYYMMDD`。
- 修复：`--fetch` 先写到 `raw-YYYYMMDD.tmp-<pid>`，五个端点校验通过后才改名成正式快照；抓取失败清理临时目录，当天快照目录已存在时拒绝复用或覆盖。
- 修复：读快照前校验五个端点文件、JSON 结构与非空数据；`meta.patch` 改由 `snapshot_metadata()` 从快照日期统一推出，不再在 `__main__` 里另算一份。
- 修复：卡池每个必需图片字段（英雄 `img`/`art`、效果/装备/天赋 `img`、棋手 `img`/`art`）必须能从本次响应取得或从旧 `cards.json` 沿用，否则以非零退出码退出、不写 `cards.json`。
- 新增：`scripts/lib/card-images.mjs`（`validateCardImages`）与回归测试 `scripts/lib/card-images.test.mjs`；`scripts/tests/test_build_data.py` 改为离线快照与卡图路径回归，所有请求都 mock。

**验证与部署**

- 修复：`verify-site.mjs` 接入 `validateCardImages`，卡池图片路径统一由它断言，删掉逐处重复的 `file()` 调用。

**CI 与文档**

- CI：`verify.yml` 在 Linux 与 Windows 各加一步卡池图片路径回归；Windows 另跑快照/卡图 Python 回归（`PYTHONUTF8: 1`）。
- 文档：`docs/data-pipeline.md` 更新 `--fetch` / `--raw` 用法与快照完整性校验说明。

## v5.0.1 · 2026-11-20 · 维护性修复

**安全**

- 修复：图片与链接属性插值统一过 `esc()`，防止 XSS (#25) (#35)

**脚本与工具**

- 修复：六个抓取/配图脚本统一按 PID 收 Chrome 进程树，避免遗留进程
- 修复：`fetch_stats` Chrome 收尾统一走 `killChrome`，出错与 Ctrl-C 也收进程树 (#40)
- 修复：`verify-ui` CDP 等待按时间算预算，失败路径收掉 Chrome (#39)

**验证与部署**

- 修复：补 REVIEW.md 指出的 stats/variants 验证缺口 (#26) (#34)
- 修复：Vercel 带扩展名的缺失路径回 404，补安全响应头 (#22) (#33)
- 修复：阵容百分比精度改为 0/1%/整数三档，断言同源取 `app.js` (#20) (#37)

**CI 与文档**

- CI：第三方 action 钉到 commit SHA，避免供应链攻击 (#23) (#32)
- CI：`verify.yml` 步骤名去掉硬编码断言数，改为动态读取 (#24) (#36)
- 文档：断言数不再写死在文档里 (#20 后续) (#38)

## v5.0.0 · 2026-09-27 · 公开仓库

网站内容与线上发布 `20260926-151739` 逐字节相同。这一版整理了仓库，修了副驾和数据流程里的问题。

**副驾**

- 改用网站 v5 的数据（`plan.js` + `facts.js`）。之前仍在读 v4 的 `routes.js / guide.js / notes.js`，这些文件在 v5 已经下线，副驾启动即报错；v4 的推荐也还是「打成这套」口径。
- 选棋手的推荐顺序和网站开局推荐一致；本局禁用阵营打不了的路线不再参与推断。
- 修复：每一帧的建议用的是上一帧推断的路线。现在先更新局面、重新推断路线，再给建议。
- 修复：面板服务收到路径为 `//` 的请求会整个崩掉（开了 `--lan` 时局域网里任何人都能触发）。
- 面板显示「这个阶段的计划」（v5 的 7 个阶段），列出这阶段看到就拿的天赋。
- `demo --until N`：回放到第 N 帧停住，方便调面板。

**数据流程**

- `build_data.py` 的卡图缓存改到 `research/cache/cards/`。原先指向 v5 已移走的 `site/dist/assets/cards/`，重跑会让所有卡图路径变空。重建结果与线上 `cards.json` 一致。
- 社区阵容改用去掉作者信息的 `lineups.json`（`scripts/trim_lineups.py`，13.7 MB → 144 KB），`facts.js` 输出不变。
- 发布包输出到 `releases/`，不再堆在仓库根目录。

**测试与工程**

- `verify-ui.mjs` 自带静态服务器，一条命令即可跑；Chrome 路径可用 `CHROME` 指定，能在 Linux / CI 上跑。
- 副驾测试新增 `--replay`，任何系统都能回放已提交的 OCR 结果；记录的帧不再带本机临时路径。
- GitHub Actions：数据完整性、50 项浏览器交互、副驾回放、README 表格与数据一致性。
- `package.json` 脚本、`requirements.txt`、`.editorconfig`、`.gitattributes`。

**文档**

- 新 README：横幅、设备展示、开局动图、「两种算法」数据图（均有浅色 / 夜场两版），配图由 `scripts/build_readme_images.mjs` 从真实页面生成；路线表由 `scripts/sync_readme.mjs` 从数据生成。
- `docs/`：数据方法、架构、数据更新流程、部署。

## 网站发布历史

### 20260926-151739 · v5 路线结论重排

- 路线的主数字改为「专门打这套的棋手的全部对局」，档位按这个重排；「打成这套时」只作上限参考。
- 新增「体检」：成本、自动涨级、主核、弱点、没成型时。
- 马可养猪重新加入。

### 20260926-145954 · v5「冰晶」

- 全新前端：开局 → 对局副屏 → 路线页。
- 官方棋手 3D 立绘、卡面原画；官方 S1 竖纹玻璃（WebGL2）。
- 发布包从约 60 MB 降到 17 MB。

### 20260926-125503 · 文案清理 + 高清分层海报

- 去掉方法论叙述和统计术语，改成玩家用语；统计说明收进「数据说明」。
- 路线主核的高清分层海报（官网皮肤原画 + 抠图）。

### 20260926-025644 · v4「战术海报」+ 检索器验证

- 用 datawxq 大数据检索器做 150+ 次条件查询，验证机制假设：联动、撞车、棋手 × 主核、天赋与出装。

### 2026-09-25 · 万象副驾

- 局内副驾第一版：Mac 读取 iPad 镜像画面，Apple Vision OCR，语音 + 面板。起因是对局里没法在网页上逐回合填局面。

### 20260923-132939 · 本地推演

- 在浏览器 Web Worker 里按当前局面推演下一步。需要逐项录入局面，对局里用不上，之后改为副驾。

### 20260923-074906 · 深度研究版

- 接入 S1 深度推演与全英雄取舍研究（`research/deep-s1-2026-09-23/`）。

### 20260923-052344 · 首版

- 独立服务器上线：只读容器、原子切换、SHA-256 清单。
