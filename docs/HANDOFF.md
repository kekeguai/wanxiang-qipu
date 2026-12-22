# 万象棋谱项目接手文档

> 更新时间：2026-12-22  >  核对基线：`origin/main` → `801ed99`（PR #89 第三方数据来源核对）

这份文档面向接手维护、数据更新、测试、发布和故障回退的人。项目是静态网站加 macOS 局内副驾，没有数据库、账号系统或后端 API。

## 1. 当前状态

- 仓库：[kekeguai/wanxiang-qipu](https://github.com/kekeguai/wanxiang-qipu)。
- 线上入口：<https://wxq.007.al/>。
- `main` 最近的重要合并：
  - PR #73：官方卡池更新，合并提交 `2de0156`。
  - PR #75：S2 阵容扩展到 23 套，合并提交 `27dc25b`。
  - PR #76：S2 热门阵容从前 6 套扩大到前 10 套。
  - PR #78：变阵按需渲染和本地路径边界修复，合并提交 `124a41c`。
  - PR #79：接手文档，合并提交 `fe1c868`。
  - PR #80：路线异步画布挂载竞态保护，合并提交 `ab53e11`。
  - PR #81 和 #82：官方卡池更新，合并提交 `8881ab7`、`cef7be6`。
  - PR #83：S2 阵容更新，合并提交 `cce0440`。
  - PR #84：UI 校验等待目标路径与页面内容就绪，合并提交 `18afb45`，本地与线上 UI 均通过 127/127。
  - PR #85：历史统计通过页面点选比赛模式并校验响应口径，合并提交 `c93400d`。
- PR #86：完整统计响应先同步保存后分类拒绝，合并提交 `1af709d`。若页面拒绝提示早于正文读完，最多等待 10 秒收尾已发起请求。
- PR #87：更新 S2 `v261217` 近 7 天万象大赛样本并复核当前卡池路线说明，合并提交 `7f7fe00`。
- PR #88：同步站点页眉与 S2 版本号，合并提交 `2115da4`，发布清单 `20261222-122054`。
- PR #89：记录 whatsYour.fun、HOKACE 和万象棋知识库的公开数据口径，合并提交 `801ed99`。
- 后续常规统计更新使用 whatsYour.fun 公开榜单与万象棋知识库公开条目。执行 `npm run update:public` 生成 `site/dist/data/public-sources.js`，再同步 README 并校验。首页和路线页显示能与当前路线、棋手匹配的公开组合表现，知识库条目按社区使用量、玩家评分和点赞展示。旧 datawxq 快照保留来源与日期，列入历史信息。
- 当前 S2 样本为 `v261217`，于 2026-12-21 通过隔离后台本机 Chrome 页面点击采集，页面操作间隔 30 秒。筛选的 `gameType=2` 对应万象大赛，`gameType=170` 对应巅峰赛。候选来源为顶尖棋手，接口的统计范围为 `allPlayers`，两者记录不同字段。36 组候选分 3 页；同期腾讯官方阵容完整读取 25 页、500 条；27 组精确匹配，26 套详情核验通过、297 条变阵，1 组因明确样本不足响应排除，9 组未匹配。采集源与组装结果在本机 Git 忽略目录。
- 历史阵容统计仍是 2026-12-04 快照（346,516 局），原查询为 `v261119 / gameType=2 / time=7 / allPlayers`。12 月 21 日本机 Chrome 首屏默认巅峰赛查询返回 HTTP 200、code `42000`、`success=false` 和通用系统异常信息，没有数据内容。按间隔 30 秒真实点击万象大赛后，目标查询成功返回 code `1`、`success=true`。因此默认未选中的巅峰赛拒绝没有阻止目标数据采集。其后完整万象大赛结果仍只匹配 4/274 个历史社区阵容键，不能代替历史阵容全量快照。历史统计仍保留原快照；路线榜单、检索器和 `facts.js` 的统计源仍标为 2026-09-25。
- 2026-12-21 夜间更新后：S2 为 36 组候选、26 组核验详情与 297 条变阵，1 组仅因精确的样本不足业务响应排除。当前阵容榜单和 `README.md` 热门回顾已生成；历史阵容 2026-12-04 样本及路线统计 2026-09-25 样本没有用部分查询替换。官方卡池来源表和路线嬴律说明已复核当前官方文本。
- 此前发布验证：`npm test` 通过（UI 127/127，副驾回放通过）；S2 13/13、取证 48/48、不变量 29/29、`validate`、README 检查、站点验证和 release SHA-256 检查通过。发布清单为 `20261222-122054`。
- 2026-12-22 外部公开数据核对报告在 [`docs/data-source-review-2026-12-22.md`](data-source-review-2026-12-22.md)。whatsYour.fun 的巅峰赛组合表现、HOKACE 的万象大赛终局结构和万象棋知识库社区条目各有不同口径；这三站中没有来源提供当前、按禁用拆分且完整注明棋手与样本数的数据。该报告用于交叉核对，不能直接重排开局推荐。
- 接手前先确认工作树和远端：

```sh
git fetch origin main
git status --short --branch
git rev-parse origin/main
```

## 2. 项目结构

| 位置 | 用途 |
|---|---|
| `site/dist/index.html` | 静态入口页 |
| `site/dist/app.js` | 原生 ES 模块前端、History 路由、页面模板和交互 |
| `site/dist/data/plan.js` | 人写的路线、禁用推荐、阶段、站位、天赋、装备、规则；不写统计数字 |
| `site/dist/data/facts.js` | `build_facts.mjs` 生成的路线和棋手统计 |
| `site/dist/data/public-sources.js` | whatsYour 公开榜单、知识库可见社区条目及来源元数据 |
| `site/dist/data/cards.json` | 官方卡池 |
| `site/dist/data/comps.json` | 前端阵容数据；由构建脚本裁剪/生成 |
| `data/comps.json` | 阵容构建源和归纳结果，不含前端所需的全部裁字段 |
| `data/s2-comps.json` | S2 样本源、候选范围、官方匹配和变阵核验元数据 |
| `scripts/` | 数据抓取、生成、校验、发布和本地测试脚本 |
| `copilot/` | macOS 局内副驾：Swift 读屏 + Node 判断 + SSE 面板 |
| `deploy/` | 自有服务器安装、原子发布和远端校验脚本 |
| `docs/` | 架构、数据管线、部署、方法论和本接手文档 |

## 3. 本地开发

需要 Node 22+；浏览器测试需要 Google Chrome。项目没有前端打包步骤，浏览器直接加载 `site/dist`。

```sh
cd wanxiang-qipu
npm run serve                         # http://127.0.0.1:4173/
npm test                              # 路径测试 + 数据校验 + Chrome UI + 副驾回放
npm run verify                        # 静态数据完整性
npm run validate                      # data/ 数据校验
node scripts/sync_readme.mjs --check  # README 数据表一致性
python3 scripts/verify_release.py    # release.json SHA-256 校验
```

Chrome 不在默认位置时：

```sh
CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe" npm test
```

可选 WebGL 检查：`GPU=1 node scripts/verify-ui.mjs`。副驾回放：`node copilot/test/run.mjs --replay`；macOS 实机完整测试见 [`copilot/README.md`](../copilot/README.md)。

## 4. 近期优化和维护注意

### 4.1 阵容变阵按需渲染

阵容页仍会显示所有阵容卡和变阵数量，但变阵 `<li>` 明细只在用户展开 `<details>` 时生成。实现位于 [`site/dist/app.js`](../site/dist/app.js)，回归断言位于 [`scripts/verify-ui.mjs`](../scripts/verify-ui.mjs)。

不要把变阵重新改回首屏全部 `.map(...).join(...)`；历史数据有 1,041 条变阵，首屏展开全部明细会增加 DOM 和移动端渲染成本。

### 4.2 本地静态路径边界

[`scripts/lib/path-containment.mjs`](../scripts/lib/path-containment.mjs) 的 `resolveInside()` 使用 `path.resolve` + `path.relative` 判断路径是否仍在可信根目录下。它已被以下工具复用：

- [`scripts/serve.mjs`](../scripts/serve.mjs)
- [`scripts/verify-ui.mjs`](../scripts/verify-ui.mjs)
- [`scripts/build_readme_images.mjs`](../scripts/build_readme_images.mjs)

不要恢复简单的 `candidate.startsWith(root)` 检查；共享前缀兄弟目录可能绕过这种判断。测试在 [`scripts/lib/path-containment.test.mjs`](../scripts/lib/path-containment.test.mjs)，已纳入 `npm test`。该校验是词法路径校验，不解析 symlink；如果未来本地工具允许用户控制 symlink，需要再增加 `realpath` 级别的策略。

## 5. 数据更新流程

完整流程见 [`docs/data-pipeline.md`](data-pipeline.md)。官方卡池与公开榜单分别更新，快照来源与日期分别记录。

### 官方卡池更新

```sh
python3 scripts/build_data.py --fetch
python3 scripts/build_assets_v5.py
python3 scripts/fetch_art.py
node scripts/build_facts.mjs
```

也可以使用完整且明确命名的本地快照：`python3 scripts/build_data.py --raw research/raw-YYYYMMDD`。不要覆盖已有日快照；脚本会校验五个端点和必需图片。

### 公开榜单与社区条目

```sh
npm run update:public
node scripts/sync_readme.mjs
node --test scripts/lib/public-sources.test.mjs
npm run verify
node scripts/sync_readme.mjs --check
```

采集器只对 whatsYour 的组合榜、阵容榜和知识库的阵容库、强度榜发起公开页面 GET，解析服务端渲染内容。全部页面完整解析、whatsYour 两榜日期与筛选口径一致后才原子写入输出，失败时保留旧快照。知识库目录总数和实际采集条目数分别保留。

whatsYour 组合行缺少各自场次数和按禁用拆分的表现，知识库的使用量与评分按社区指标展示。新来源与旧棋手全局统计、全服变阵分别保留口径。开局顺序仍由 `BANS.picks` 攻略维护，当前组合表现单独显示。

### 可选历史维护

以下脚本维护旧 datawxq 与官方社区快照。datawxq 访问继续遵循本机隔离后台 Chrome 页面操作和约 30 秒间隔，同一时刻只有一条采集流程。遇到验证码、限流或目标查询拒绝即停止。

```sh
node scripts/fetch_meta.mjs
python3 scripts/build_meta.py
python3 scripts/trim_lineups.py
node scripts/gen_comps.mjs --in <快照目录> --out data
node scripts/merge_stats.mjs
node scripts/merge_variants.mjs
node scripts/build_comps_site.mjs
```

原始社区快照可能包含作者昵称、用户 ID、头像，只留本地；不要把原始快照提交到仓库。没有外部快照时不要猜测或手改 `data/comps.json`。

### 历史 S2 维护

S2 更新必须保留候选来源、统计口径、版本、时间窗、官方 feed 页数/记录数、匹配数和未匹配键。页面候选来源与 API 的 `statisticsScope` 分别记录，本次页面显示「顶尖棋手」，统计响应为 `allPlayers`。只将与官方 roster 精确匹配且详情核验完整的组写入 `data/s2-comps.json`。本次第 27 组详情明确返回样本不足，精确响应及同口径请求证据已计入排除组，采集随即停止。生成后至少运行：

```sh
npm run test:s2
node scripts/build_comps_site.mjs
node scripts/sync_readme.mjs
npm run verify
npm run validate
node scripts/sync_readme.mjs --check
```

## 6. 提交、PR 和合并

建议从 `origin/main` 建分支或 worktree，不要直接在 `main` 上改：

```sh
git fetch origin main
git switch -c <topic> origin/main
# 修改、测试
git diff --check
git commit -m "<conventional commit>"
git push -u origin <topic>
```

GitHub token 位置记在用户偏好中：`D:\LS\ZcodeTemp\GitHub.md`。只在运行时读取；不要输出、提交、写入 remote URL 或长期保存 token。临时 credential helper 用后删除。

PR 合并前至少确认：

1. 本地 `npm test` 和数据/README/release 校验通过；
2. 独立审阅没有阻塞问题；
3. GitHub `verify`、`verify-windows` 和 Vercel 检查为 success；
4. base 是最新 `main`，没有 merge conflict；
5. 合并后再确认 `origin/main` 和生产站点。

## 7. 发布和回退

### Vercel

当前 GitHub 主分支合并后会由 Vercel 自动部署。部署后用生产 URL 验收关键页面、`release.json`、S2 阵容数量和浏览器 UI；不要把“PR 合并”当成“生产验证完成”。

### 自有服务器方案

若需要走 [`docs/deployment.md`](deployment.md) 的自有服务器流程：

```sh
python3 scripts/make_release.py
R=<上一步输出的 release>
scp releases/wanxiang-static-$R.tar.gz <ssh-user>@<server-ip>:/tmp/
ssh <ssh-user>@<server-ip> "sudo python3 - $R /tmp/wanxiang-static-$R.tar.gz" < deploy/update.py
node scripts/verify-ui.mjs https://<production-host>/
```

`make_release.py` 会生成 `site/dist/release.json` 和 tar.gz。`deploy/update.py` 做 SHA-256 校验、原子切换、健康检查和失败回退；不重启容器、不重载网关、不触碰其他服务。服务器地址、SSH 用户和密钥不要写入仓库。

回退时把 `/opt/wanxiang/current` 原子指回旧的 `releases/<发布号>`，不要直接覆盖当前目录。

## 8. 常见问题

- **UI 测试找不到 Chrome：** 设置 `CHROME`；不要因为缺 Chrome 就跳过数据校验，至少运行 `npm run verify` 和路径测试。
- **README 检查失败：** 先运行 `node scripts/sync_readme.mjs`，再运行 `--check`；不要手改生成表格。
- **release 校验失败：** 重新运行 `python3 scripts/make_release.py`，不要手改 `site/dist/release.json`。
- **深链接刷新 404：** 检查本地 `scripts/serve.mjs`、Vercel `vercel.json` 和 Caddy `try_files`/rewrite 是否仍保留 History 路由规则。
- **S2 数量异常：** 先检查 `data/s2-comps.json` 的版本、时间窗、scope、matched/unmatched 元数据，再运行 `npm run test:s2`；不要用历史阵容补齐当前样本。
- **浏览器生产检查偶发失败：** 先看是否为缓存、资源部署不同步或等待时间不足，再复测；记录具体页面和错误，不要马上改数据或断言。

## 9. 接手后的第一件事

```sh
git fetch origin main
git switch main
git reset --hard origin/main
npm test
npm run validate
node scripts/sync_readme.mjs --check
```

如果主工作树有未提交改动，不要执行 `reset --hard`；先保存 diff 或建立新的 worktree。确认测试通过后，再开始单独的审阅、数据更新或功能优化。
