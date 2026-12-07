# scripts/ CLI 契约

> 用法段落由各脚本的 `USAGE` 常量自动摘录；改脚本时请同步本文件。

## 用法

### `scripts/fetch_stats.mjs`

```text
usage: node scripts/fetch_stats.mjs [--out <json>] [--max-pages 500] [--gap 2500] [--settle 1000] [--first-wait 15000]
```

### `scripts/fetch_variants.mjs`

```text
usage: node scripts/fetch_variants.mjs [--out <json>] [--keys-file <json>] [--expect-version <v>] [--gap <ms>] [--max-retry <n>] [--proxy <url>]
```

### `scripts/merge_stats.mjs`

```text
usage: node scripts/merge_stats.mjs [--in <json>] [--dry] [--allow-partial] [--emit-pending] [--reset-variants] [--reset-unmatched]
```

### `scripts/merge_variants.mjs`

```text
usage: node scripts/merge_variants.mjs [--in <json>] [--dry] [--allow-partial] [--reset]
```

## 主要退出码

| 脚本 | 码 | 含义 |
|---|---|---|
| fetch_variants.mjs | 0 | 待抓清单为空，或未中止且批次正常结束。部分 key 失败时也可能返回 0，请检查输出的 `failed`。 |
| fetch_variants.mjs | 2 | 参数不合法，或 `--keys-file` 缺失、无法读取或格式不合法。 |
| fetch_variants.mjs | 1 | 页面请求模板的版本与 `--expect-version` 不符、全部 key 失败（未中止），或发生运行错误。 |
| fetch_variants.mjs | 3 | 命中风控，立即中止窗口、不重试；写出结果并通过不变量检查后退出。 |
| merge_stats.mjs | 1 | 输入快照不完整且未加 `--allow-partial`，或输入无效。 |
| merge_variants.mjs | 1 | 变阵覆盖不完整且未加 `--allow-partial`，或存在失败记录、结构校验不通过。 |

四个脚本均支持 `--help`（退出 0）。`--allow-partial` 只放行覆盖不完整，不豁免结构校验。

### 节流与诊断（`fetch_stats.mjs`）

- `--gap`：每轮滚动/点击后的等待毫秒数（默认 2500）。抓取被风控反复拒绝时拉长到分钟级（例如 `--gap 120000`）再试。
- `--settle`：等待请求落定的轮询间隔毫秒数（默认 1000）。
- `--first-wait`：页面首屏加载等待毫秒数（默认 15000）。
- 命中风控（`findRejectedCapture`）时会把响应原文写到 `snapshots/probe-stats/rejected-*.json`，用于区分真风控与正则误报；该文件不进仓库。

### 破坏性开关（`merge_stats.mjs`）

- `--reset-variants`：合并前清空**所有**记录的 `variants`。**仅在确认本次是全量刷新时使用。**
- `--reset-unmatched`：把本次快照未命中的记录统计清空（`source` 置空、六个字段置 null）。**仅在确认本次是全量刷新时使用。**
- 两者**默认关闭**。部分快照（只覆盖少数 rosterKey）下，开启它们会抹掉其余记录已有的统计与全部变阵。

`merge_variants.mjs` 另有一个 `--reset`，**默认关闭**，语义相同：开启后先清空所有记录的 `variants`，本次快照没补上的保持 `null`。
它和 `merge_stats.mjs --reset-variants` 作用相同，区别是 `merge_variants` 只处理**已有 datawxq 统计**的记录，所以全量刷新要先跑 `merge_stats` 再跑 `merge_variants`。

### 全量刷新顺序

统计与变阵是两次独立抓取，`fetchedAt` 通常不同；想让 `data/comps.json` 与抓取快照严格对应，按下面顺序跑，并在合并后重建站点、跑校验：

```bash
# 1) 统计：全量刷新，未命中的记录不留旧值
node scripts/merge_stats.mjs --in snapshots/probe-stats/stats-<ts>.json --reset-unmatched

# 2) 变阵：全量刷新，未补上的记录 variants 置 null
node scripts/merge_variants.mjs --in snapshots/probe-variants/fetch-variants-<ts>.json --reset --allow-partial

# 3) 重建站点数据与发布号，再校验
node scripts/build_comps_site.mjs
py -I -S scripts/make_release.py
node scripts/validate.mjs && node scripts/verify-site.mjs
```

两个 `--reset*` 必须同时开：只开一个会让「统计有、变阵还留着上一次」或反之，`variantsSnapshot` 的计数就会和实际记录对不上。
不开 `--reset-unmatched` 时，本次没命中的记录会保留上一次的统计，而 `statsSnapshot.fetchedAt` 已经被改成本次时间——这就是「旧数字挂新日期」，v5.0.4 修的就是这个。

### 变阵差集口径（`merge_variants.mjs`）

datawxq 返回的 `addedHeroes` / `removedHeroes` **多数时候**就是相对请求 rosterKey 的差集，但不能当作约定：服务端对少数阵容换了聚类锚点，会出现 `addedHeroes` 里的英雄本来就在基准里、`removedHeroes` 里的英雄本来就不在基准里、而 `lineupKey` 又恰好等于基准的情况。

实测两份快照 581 条变阵里，547 条与「按请求 rosterKey 重算」完全一致，34 条不一致且全部集中在同一个 `rosterKey`。

所以合并逻辑不采信这两个字段，而以响应里的 `heroes` 为事实，自己重算 `added = heroes − base`、`removed = base − heroes`，并校验 `lineupKey` 与英雄集合一致。`scripts/lib/variant-roster.mjs` 承载该逻辑与回归测试。

## 待抓清单的生成

`merge_stats.mjs --emit-pending` 只读取现有 `data/comps.json` 并导出 `snapshots/probe-variants/pending-keys.json`，不合并统计。
清单是排序后的 `rosterKey` 字符串数组，只包含已有 datawxq 统计、尚无变阵且未列入永久跳过表的 key。
`fetch_variants.mjs` 需通过 `--keys-file` 指定清单。缺参会在启动 Chrome 前被拒绝，不会产生站点请求。
命中风控即停止；不要切换代理、并发抓取或缩短请求间隔来继续该窗口。

## 已跟踪的审计文件

- `snapshots/probe-variants/fetch-attempt-2026-11-22-1459.json`
- `snapshots/probe-variants/fetch-block-2026-11-22.json`
- `snapshots/probe-variants/heroes-coverage-gap-2026-11-21.json`
- `snapshots/probe-variants/known-skip-keys.json`
- `snapshots/probe-variants/merge-gaps-2026-11-21T1458.json`
- `snapshots/probe-variants/merge-report-2026-11-21T1455.json`
- `snapshots/probe-variants/variants-backlog-2026-11-22.json`

`known-skip-keys.json` 是永久跳过表，`keys` 数组的条目含 `rosterKey` 和 `reason`。
当前原因包括 `parent-roster-mismatch` 和 `over-caliber`。延期与暂停的 key 见 `variants-backlog-*.json`。

## 每路由静态页（`scripts/build_seo_pages.mjs`）

```text
usage: node scripts/build_seo_pages.mjs
```

站点是 SPA，但**每个可索引地址都要有自己的静态 HTML**。脚本按 `site/dist/data/seo.js` 生成 <code>&lt;route&gt;/index.html</code>：

- 五个固定页：`/routes`、`/lords`、`/comps`、`/cards`、`/rules`
- 十条路线详情 `/r/<id>` 与对局页 `/play/<id>`，id 与文案都来自 `data/plan.js`
- `404.html`（`noindex`、不带 canonical）
- `sitemap.xml`（只列规范地址）

每份 HTML 的 `<title>`、`description`、`canonical`、`og:*`、`twitter:*` 都替换成该地址自己的值。

**为什么必须这样**：所有路径共用一份 `index.html` 时，它里面的 `canonical` 指向首页，内页等于集体声明「我是首页的备用页」。Google 首抓不执行 JS，看到的就是这个，于是把内页全判成「备用网页（有适当的规范标记）」而不收录——这正是 Search Console 那条提示的来源。`app.js` 运行时的 `setSeo()` 改不动首抓结果。

**改文案要改哪里**：`site/dist/data/seo.js`。`app.js` 运行时与这个脚本都读它，不要各写一份。

**门禁**：`verify-site.mjs` 会逐页检查 canonical / og:url / title / description 与 `seo.js` 一致、title 不重复、sitemap 覆盖全部页面且无重复、`404.html` 必须 `noindex` 且不带 canonical。

## CI

- `.github/workflows/verify.yml`：PR、推送 `main` 和手动触发。Linux job 运行 `validate.mjs`、站点与 UI 校验、
  copilot 回放、README 一致性检查和变阵不变量回归（26 项）。本地可运行 `npm run test:invariants`。
- `.github/workflows/auto-update.yml`：定时触发（`0 2 * * *` UTC，北京时间 10:00）与 `workflow_dispatch` 都启用；步骤级超时。只跑官方无风控接口，开 PR 等人工审核。
