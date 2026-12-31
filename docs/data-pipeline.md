# 更新数据

常规更新使用官方卡池、公开阵容榜和社区阵容榜。实测阵容与棋手榜使用本地导出，每次导入会校验两种赛制的文件。素材更新与历史统计维护见下文。

```mermaid
flowchart TB
  A["官方卡牌与素材"] --> U["npm run update:data"]
  B["本地实测导出"] --> U
  C["公开榜单与社区条目"] --> U
  P["十套路线的打法与历史统计"] --> U
  U --> G["生成站点数据、静态页面与 README"]
  G --> H["校验源数据与站点"]
  H --> J["生成并校验发布清单"]
```

## 准备

```sh
pip3 install -r requirements.txt     # Pillow、numpy、opencv-python、fonttools
brew install potrace                 # 阵营 / 关键词图标矢量化（build_assets_v5.py）
```

还需要 Node 22+。公开榜单采集使用普通页面 GET，浏览器测试和截图需要 Google Chrome，通过 Chrome DevTools 协议运行。Chrome 不在默认位置时设 `CHROME=<路径>`。历史维护的 `fetch_stats.mjs` 与 `fetch_variants.mjs` 读取 `CHROME_PATH`。

## 从本地导出更新站点

在仓库根目录运行以下命令。默认从同一目录导入巅峰赛与万象大赛的完整实测快照，刷新公开阵容榜和社区阵容榜，再重建十套路线的关联数据、阵容页、静态页面、README 和发布清单。

```sh
npm run update:data -- --in ../out
```

- 导入以两份棋手榜的 `filters.version` 为准，两份版本必须一致。只更新巅峰赛时，显式添加 `--preserve-grand-prix`，沿用已发布的万象大赛数据。
- 同一榜单快照必须保留已核验的变阵详情。相同口径更新时，详情套数至少达到上一版已核验套数与本期榜单总数中的较小值。可按发布摘要和上游导出结果核对覆盖。
- 加 `--skip-public` 会沿用本地公开榜和社区榜。省略 `--in` 会沿用本地实测快照。两者一起使用时只读取现有数据并重建产物。
- 公开榜的快照日期或统计窗口在相同口径下回退时，视为该来源刷新失败。失败的来源沿用上一次可用快照。命令会列出各来源结果和最终用于发布的日期。
- 发布前校验源数据、站点、README 和发布清单。命令退出非零时，查看报错并修正后重跑。

部署链路使用现有官方卡池和素材。官方卡池更新见下节。Windows 可用 `npm.cmd run update:data`，默认通过 `py -3` 运行 Python。macOS 和 Linux 默认使用 `python3`，也可以通过 `WXQ_PYTHON` 指定 Python 可执行文件路径。

## 1. 官方卡牌

```sh
python3 scripts/build_data.py --fetch
# 或者明确指定一个已有且完整的快照目录
python3 scripts/build_data.py --raw research/raw-YYYYMMDD
```

- 从官方卡牌接口下载 5 个端点（英雄、效果、装备、天赋、棋手）到全新的 `research/raw-YYYYMMDD/`，校验完整后生成 `site/dist/data/cards.json`。当天快照目录已存在时拒绝复用/覆盖；抓取失败会清理本次临时快照。
- 构建必须明确选择 `--fetch` 或 `--raw <snapshot-dir>`；`--raw` 目录名须为有效的 `raw-YYYYMMDD`，脚本不会回退到固定旧快照。
- 读取快照前会检查五个端点文件、JSON 结构及非空数据；卡池每个必需图片字段必须能从新响应取得或从旧 `cards.json` 沿用，否则拒绝写入。
- 卡面图片按 URL 的 SHA-256 命名，缓存在 `research/cache/cards/`（不进仓库、不上线），已存在的不重复下载。

## 2. 卡图转 WebP、棋手立绘、图标

```sh
python3 scripts/build_assets_v5.py
```

- `research/cache/cards/*.png` → `site/dist/assets/c/*.webp`，并把 `cards.json` 里的图片路径改成 WebP。**第 1 步之后必须跑这一步**，否则 `cards.json` 指向不存在的 PNG。
- `research/v4/official/lord/` 的官方棋手 3D 立绘 → `site/dist/assets/lord/`（大图、小图、头像）+ `data/lords.json`（此处指 `site/dist/data/lords.json`，素材宽高表；与 `data/lords.json`（棋手 id/name）不是同一文件）。
- `research/v4/official/icon/` 的阵营 / 关键词图标 → potrace 矢量化 → `data/icons.js`。

## 3. 游戏内卡面渲染

```sh
python3 scripts/fetch_art.py
```

下载官方「游戏内卡面渲染」，缩放存为 `site/dist/assets/art/*.webp`，写 `data/art.json`。查牌抽屉里的大卡面用这个。

## 4. 公开榜单与社区条目

```sh
npm run update:public
node scripts/sync_readme.mjs
```

`scripts/update_public_sources.mjs` 依次读取 whatsYour.fun 的 `/rankings/combinations`、`/rankings/lineups` 和万象棋知识库的 `/lineups`、`/tier`，解析服务端渲染的可见内容，生成 `site/dist/data/public-sources.js`。全部页面成功读取和解析、两个 whatsYour 榜单的日期与筛选口径一致后，才原子写入新快照。失败时命令退出并保留已有输出。

| 来源 | 采集字段 | 快照记录 |
|---|---|---|
| whatsYour 组合榜 | 棋手、阵容、流派、份额、登顶率、前三率、平均名次 | 快照日、窗口起止、比赛模式、页面分段、全页对局及样本总数、页面覆盖率 |
| whatsYour 阵容榜 | 阵容、流派、可见英雄、登场份额、登顶率、前三率、详情链接 | 与组合榜核对日期和筛选口径 |
| 万象棋知识库阵容库 | 条目键、阵容、适配棋手、英雄、使用量、玩家评分、点赞、标签、详情链接 | 目录总数、实际读取卡片数、强度榜标题与可见日期 |

组合榜与阵容榜按阵容名精确关联，并按 `/` 拆分流派标签，要求阵容榜的流派集合包含组合行的全部流派。符合条件的同名候选须唯一。路线还需要包含主核、至少五张英雄重合，组合棋手也需要属于该路线的适配棋手。未匹配的路线或所选棋手显示暂无当前统计。知识库保留条目身份和社区指标。

whatsYour 未提供每条组合的场次数与按禁用拆分的成绩。知识库的使用量、评分和点赞按社区指标展示，其对局窗口与模式待说明。页面覆盖率的分母和两个站点上游样本独立性也待核实。现有 `facts.js`、`evidence.js`、S2 与历史阵容中的旧统计保留原来源和日期，后续常规更新读取这两个公开来源。

## 可选历史维护 · datawxq 榜单

```sh
node scripts/fetch_meta.mjs    # 约 3 分钟 → research/v2/datawxq-<今天>/
python3 scripts/build_meta.py  # 取最新一次抓取 → site/dist/data/meta.js
```

用无头 Chrome 像普通访客一样浏览 datawxq.com 的棋手榜和阵容榜（全部 + 每个禁用阵营），不调用网站的签名接口。

历史阵容统计单独刷新，当前维护口径是万象大赛 `gameType=2`、近 7 天、`allPlayers`。脚本会用真实鼠标事件点选比赛模式与最小场次筛选，逐页滚动加载。按用户会话指定的约 30 秒节奏运行，不能与其他 datawxq 抓取并发：

```sh
node scripts/fetch_stats.mjs --game-type 2 --gap 30000 --settle 3000 --first-wait 15000
node scripts/merge_stats.mjs --in snapshots/probe-stats/<本次抓取输出文件>.json
```

先核对抓取输出里的 `query.gameType`、`query.time` 和 `statisticsScope`，再合并完整快照。`--game-type 170` 是巅峰赛，不能混入万象大赛历史统计。每次运行会在 `snapshots/probe-stats/` 忽略目录保存包含原始响应正文的本地 JSONL 取证，先落盘再分类。遇到访问拒绝、验证码或风控响应，脚本停止后续 UI 操作，保留本地证据，禁止重试或改口径。

可以只做首屏/模式诊断而不点场次筛选或加载分页：

```sh
node scripts/fetch_stats.mjs --game-type 2 --gap 30000 --settle 3000 --first-wait 15000 --diagnose
```

若首屏默认查询就被拒绝，脚本会在改变模式前停止。遇到拒绝后不再发送后续请求或重试。页面先显示拒绝提示时，脚本最多等待 10 秒，让已发起请求的正文完成取证，超时仍保留请求记录和等待结果。取证文件包含完整响应正文和站点返回字段，只保留在本机忽略目录。

### 从本地快照更新巅峰赛

当两份本地阵容文件都是同一批巅峰赛数据时，使用 `--preserve-grand-prix` 导入棋手榜、巅峰赛阵容与变阵。
每次导入先检查本次 `meta_commanders.json` 的 `filters.version`，确认是本次 UI 导出的官方卡池版本号且格式为 `vYYMMDD`；不要复用上次运行的版本。导入时把这次核对出的值放入 `--version`。`_shape_meta.json` 里的页面查询参数可能来自较早或不同页面的筛选状态，不能据此沿用固定版本。

```powershell
$version = (Get-Content -Raw '..\out\meta_commanders.json' | ConvertFrom-Json).filters.version
if ($version -notmatch '^v\d{6}$') { throw "请先核对本次导出的 filters.version：$version" }
Write-Output "已从本次棋手榜导出核对版本 $version"
npm.cmd run import:datawxq -- --in ../out --version $version --preserve-grand-prix
```

导入器校验巅峰赛模式、阵容总条数和样本数，并比较 `meta_lineups.json` 与 `stats_lineups.json` 中用于发布的记录。万象大赛沿用现有快照。

### 从同一目录更新巅峰赛和万象大赛

两套导出同存时，巅峰赛文件沿用原名，万象大赛文件带 `-万象大赛.json` 后缀。
更新两个模式时，分别核对 `meta_commanders.json` 和 `meta_commanders-万象大赛.json` 的 `filters.version` 并确认它们属于本次导出同一卡池版本。导入 `--version` 使用核对后的共同值。

```powershell
$peakVersion = (Get-Content -Raw '..\out\meta_commanders.json' | ConvertFrom-Json).filters.version
$grandPrixVersion = (Get-Content -Raw '..\out\meta_commanders-万象大赛.json' | ConvertFrom-Json).filters.version
if ($peakVersion -notmatch '^v\d{6}$' -or $grandPrixVersion -ne $peakVersion) { throw "两份棋手榜卡池版本未核对一致：巅峰 $peakVersion，万象大赛 $grandPrixVersion" }
Write-Output "已从两份本次棋手榜导出核对共同版本 $peakVersion"
npm.cmd run import:datawxq -- --in ../out --version $peakVersion --include-grand-prix
```

两种模式均需提供各自的 `meta_lineups`、`stats_lineups`、`variants_detail` 和 `meta_commanders` 文件。导入器核对各模式的阵容条数、样本数和发布记录，检查变阵的模式、时间窗、场次门槛、请求覆盖和父阵容场次。棋手榜请求版本和阵容筛选版本分别记录。

导入器要求不限场次的巅峰赛棋手榜覆盖并逐个匹配当次官方卡池的棋手 ID 和名称，然后把当时核验的 `cardCountAtImport` 保存到 `meta.commanders`。站点校验会比较实测数据的 `cardSnapshot` 和当前官方卡池的 `meta.snapshot`。旧版快照低于当前棋手数时，只有记录的导入时棋手数与该快照的实测条数一致，才会保留旧快照并提示两边日期和数量。不限场次的导入快照缺少这项完整覆盖证明时须先重新导入。最低场次筛选仍按记录的筛选口径接受缺席棋手。

所有已收录的棋手、英雄、装备和相关 ID 仍须与当前卡池匹配。若牌被改名或下架且旧实测明细无法匹配，校验会失败并提示对应快照日期和重导入办法。快照日期无效或晚于当前卡池时也会失败。本站当前校验能确认 ID 是否存在于当前卡池及其名称，不能核实早期卡池内的历史外键关系。

直接调用导入器后，运行 `npm run update:data -- --skip-public` 重新生成并校验站点。阵容榜的首屏 HTML 会使用刚导入的各赛制快照。

## 可选历史维护 · 检索器

```sh
node scripts/explore.mjs research/v2/explore/q-heroes.json research/v2/explore/r-heroes.json   # 约 50 分钟
# 另有 q-lords、q-combos、q-combos2、q-contest 四组查询
python3 research/v3/build_evidence.py   # → site/dist/data/evidence.js
python3 research/v3/deep.py             # 分析报告 → research/v3/deep-report.txt（可选）
```

`q-*.json` 是查询清单：每条写明「必须有」「不能有」的卡和要读的标签页。`scripts/explore-probe.mjs` 用来探查检索器页面结构变了没有。

## 可选历史维护 · 官方社区阵容快照

社区阵容的原始分页（`research/v4/lineups/p*.js`）和合并结果（`all.json`）含作者昵称、用户 ID 和头像，只留在本地。

```sh
python3 scripts/trim_lineups.py   # all.json → lineups.json（只留阵容码、名字、英雄、棋手、导入次数）
```

## 5. 改打法

打法在 `site/dist/data/plan.js`：阶段、禁用推荐、10 条路线（体检、机制链、站位、每阶段买法、天赋、转型）、陷阱、通用规则。写作规则写在文件开头：短句、动词开头、用游戏里的叫法，不写统计数字。

先写机制假设和可证伪的预测，再查数据（见 `research/v3/hypotheses.md`）。

## 6. 历史数字适配

```sh
node scripts/build_facts.mjs
```

把 `plan.js` 的路线和历史 `meta.js`、`evidence.js`、`lineups.json` 对齐，生成 `facts.js`。控制台打印的档位、棋手全部对局、「打成」数字和搭档都沿用历史来源日期，路线 id 和历史榜单阵容家族的对应关系在脚本顶部的 `FAMILY`。当前公开来源由第 4 步单独生成。

## 7. 验证

```sh
node scripts/verify-site.mjs
node scripts/verify-ui.mjs
node --test scripts/lib/public-sources.test.mjs
GPU=1 node scripts/verify-ui.mjs   # 可选：检查玻璃真的在画
node copilot/test/run.mjs          # macOS：副驾完整流程
```

`verify-ui.mjs` 覆盖开局、路线、阵容和棋手页的来源口径及展示。更新数据后检查日期、匹配关系和历史标记，再按真实新快照更新相关预期。

## 8. README 与配图

```sh
node scripts/sync_readme.mjs              # 重写 README 的「十套路线」「当前阵容榜」两张表
node scripts/build_readme_images.mjs      # 重做 docs/images/ 的横幅、设备展示、数据图、截图、副驾面板、动图
```

配图的源页面在 `docs/src/`，直接读 `site/dist` 的数据和素材。

## 9. 发布

```sh
npm run build:seo                 # 按当前路线、卡池、实测和公开数据生成静态正文与 sitemap
python3 scripts/make_release.py   # 写 site/dist/release.json（每个文件的 SHA-256），打包到 releases/
```

上传和切换见 [deployment.md](deployment.md)。在 `CHANGELOG.md` 记一笔，并在 GitHub 发一个 Release，关注了 Releases 的人会收到通知。

## 可选：素材

```sh
python3 scripts/fetch_skins.py [英雄 …]           # 路线主核：官网皮肤原画 → SIFT 匹配卡面所用皮肤 → Vision 抠图 → 海报
python3 scripts/fetch_skins.py --cut-only 张良 瑶  # 只要紧裁切
python3 scripts/cut_focus.py                      # 抠图的脸部焦点
python3 scripts/build_font.py                     # 标题字体按站内文字子集化
python3 scripts/build_og.py                       # 分享卡片 assets/og.jpg
```

- `fetch_skins.py` 需要先编译抠图工具：`swiftc -O -parse-as-library scripts/lift/main.swift -o scripts/lift/lift`（macOS，Apple Vision）。原画缓存在 `research/skins/`。
- `build_font.py`、`build_og.py` 需要阿里妈妈数黑体原文件：

  ```sh
  mkdir -p research/v4/fonts/alimama-shu-hei-ti-1.0.5
  curl -sL "$(npm view @fontpkg/alimama-shu-hei-ti@1.0.5 dist.tarball)" | tar -xz -C research/v4/fonts/alimama-shu-hei-ti-1.0.5 --strip-components=1
  ```
