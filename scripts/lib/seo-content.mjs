// 可直接阅读的首包正文，使用与站内交互页面相同的数据。
import { renderCardReference, renderLordReference } from '../../site/dist/data/card-reference.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
const names = (values) => esc(values.join('、'));
const guideUrl = (route) => '/r/' + esc(encodeURIComponent(route.id));
const playUrl = (route) => '/play/' + esc(encodeURIComponent(route.id));
const guideLink = (route) => `<a href="${guideUrl(route)}">${esc(route.name)}</a>`;
const count = new Intl.NumberFormat('zh-CN');

function page(title, content, before = '') {
  return `<div class="wrap seo-content">
  ${before}<h1 class="d">${esc(title)}</h1>
  ${content}
</div>`;
}

function bullets(lines) {
  return lines.length ? `<ul>${lines.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>` : '';
}

function guideCards(routes) {
  return `<div class="seo-grid">${routes.map((route) => `<article class="seo-panel">
    <h3>${guideLink(route)}</h3>
    <p class="muted">${esc(route.faction)} · 主核 ${esc(route.carry)} · 棋手 ${names(route.lords)}</p>
    <p>${esc(route.idea)}</p>
  </article>`).join('\n  ')}</div>`;
}

function homePage(routes) {
  return page('王者万象棋攻略助手', `<p class="seo-lead">按本局禁用和已解锁的棋手选路线，再看开局买牌、拍卖、站位与决赛换牌。</p>
  <div class="seo-actions">
    <a class="btn go" href="/routes">查看路线攻略</a><a class="btn" href="/comps">查看阵容榜</a>
  </div>
  <section><h2 class="d">按主核与棋手找路线</h2>${guideCards(routes)}</section>
  <section><h2 class="d">对局速查</h2>
    <ul><li><a href="/lords">棋手技能和适配路线</a></li><li><a href="/cards">英雄、效果牌、装备和天赋</a></li><li><a href="/rules">开局选棋手、撞车与决赛换牌</a></li></ul>
  </section>`);
}

function routesPage(routes) {
  return page('王者万象棋路线攻略', `<p class="seo-lead">对照本局禁用、手牌和棋手技能，从 ${esc(routes.length)} 套路线中选主核。每套攻略都有成型阵容、阶段买法和转阵时机。</p>
  <section><h2 class="d">全部路线</h2>${guideCards(routes)}</section>
  <p>想先看看别人打了什么？<a href="/comps">查看实测和社区阵容</a>。</p>`);
}

function breadcrumbs(route) {
  return `<nav class="seo-breadcrumb" aria-label="面包屑"><ol>
    <li><a href="/">首页</a></li><li><a href="/routes">路线攻略</a></li><li aria-current="page">${esc(route.name)}</li>
  </ol></nav>`;
}

function stageCard(stage, plan) {
  const auction = stage.kind === 'auction';
  const detail = auction
    ? bullets((plan.bid || []).map(([name, cap, reason]) => `${name}（出价上限 ${cap}${reason ? `，${reason}` : ''}）`))
    : `${plan.buy?.length ? `<p><strong>优先买牌</strong> ${names(plan.buy)}</p>` : ''}${bullets(plan.do || [])}`;
  return `<article class="seo-panel">
    <h3>${esc(stage.name)}</h3><p class="muted">${esc(stage.rounds)} · ${esc(auction ? stage.pool : stage.level)}</p>
    ${detail}
  </article>`;
}

function routePage(route, routes, stages) {
  const byId = new Map(routes.map((item) => [item.id, item]));
  const pivotIds = new Set(route.pivots.map((pivot) => pivot.to));
  const related = routes.filter((item) => item.id !== route.id && !pivotIds.has(item.id)
    && (item.faction === route.faction || item.lords.some((lord) => route.lords.includes(lord)))).slice(0, 3);
  return page(route.name, `<p class="seo-lead">${esc(route.idea)}</p>
  <p><strong>阵营</strong> ${esc(route.faction)} · <strong>主核</strong> ${esc(route.carry)}</p>
  <div class="seo-actions"><a class="btn go" href="${playUrl(route)}">打开对局助手</a><a class="btn" href="/comps">查看阵容榜</a></div>
  <section><h2 class="d">适配棋手与核心机制</h2>
    <div class="seo-grid"><div class="seo-panel"><h3>适配棋手</h3>
      <ul>${route.lords.map((lord) => `<li><strong>${esc(lord)}</strong> ${esc(route.lordWhy?.[lord])}</li>`).join('')}</ul>
      <p><a href="/lords">查看棋手技能</a></p>
    </div><div class="seo-panel"><h3>核心机制</h3>
      <ul>${route.logic.map(({ cards, key, text }) => `<li><strong>${esc(key)}</strong> · ${names(cards)}。${esc(text)}</li>`).join('')}</ul>
    </div></div>
  </section>
  <section><h2 class="d">成型阵容和站位</h2>
    <p><strong>成型英雄</strong> ${names(route.board.map(({ h }) => h))}</p>
    ${bullets(route.place)}
    <p><strong>主核装备</strong> ${names(route.gear)}</p>
    <p><strong>优先天赋</strong> ${names(route.talents.must)}</p>
  </section>
  <section id="plan"><h2 class="d">分阶段打法</h2>
    <div class="seo-grid">${stages.filter(({ id }) => route.stages[id]).map((stage) => stageCard(stage, route.stages[stage.id])).join('\n    ')}</div>
  </section>
  <section><h2 class="d">什么时候转阵</h2>
    <ul>${route.pivots.map((pivot) => {
      const target = byId.get(pivot.to);
      return `<li><strong>${esc(pivot.when)}</strong> · ${esc(pivot.do)}${target ? `（${guideLink(target)}）` : ''}</li>`;
    }).join('')}</ul>
    ${related.length ? `<p><strong>相关路线</strong> ${related.map(guideLink).join(' · ')}</p>` : ''}
    <p><a href="/routes">查看全部路线</a></p>
  </section>`, breadcrumbs(route));
}

function lordsPage(lords, routes) {
  return page('王者万象棋棋手技能', `<p class="seo-lead">对照 ${esc(lords.length)} 位棋手的技能、秘技及专属牌，查看站内适配路线。</p>
  <section><h2 class="d">棋手资料</h2>${renderLordReference(lords, routes)}</section>`);
}

function lineupList(rows, summarize) {
  return `<ol>${rows.map((row) => `<li><strong>${esc(row.name)}</strong>
    ${row.heroes?.length ? `<p>${names(row.heroes)}</p>` : ''}
    <p class="muted">${esc(summarize(row))}</p></li>`).join('')}</ol>`;
}

function liveLineupSummary({ count: games, avg, first, top3 }) {
  return `${count.format(games)} 场 · 平均第 ${avg.toFixed(2)} 名 · 吃鸡 ${(100 * first).toFixed(1)}% · 前三 ${(100 * top3).toFixed(1)}%`;
}

function publicLineupSummary({ sharePct, firstPct, top3Pct }) {
  return `份额 ${sharePct.toFixed(1)}% · 登顶 ${firstPct.toFixed(1)}% · 前三 ${top3Pct.toFixed(1)}%`;
}

function wikiLineupSummary(row) {
  const details = [`社区使用量约 ${count.format(row.uses / 10_000)} 万次`];
  if (row.score != null) details.push(`评分 ${row.score.toFixed(1)}`);
  if (row.likes != null) details.push(`${count.format(row.likes)} 个赞`);
  return details.join(' · ');
}

function compsPage(liveStats, publicSources) {
  const publicMeta = publicSources.meta.whatsYour;
  const wikiMeta = publicSources.meta.wxqWiki;
  const liveModes = ['peak', 'grandPrix'].filter((key) => liveStats.meta[key] && liveStats[key]?.length);
  return page('王者万象棋阵容榜', `<p class="seo-lead">查看巅峰赛和万象大赛的实测阵容，以及公开阵容榜和社区阵容榜。也可以按主核和棋手对照<a href="/routes">路线攻略</a>。</p>
  ${liveModes.length ? `<section id="live-comps"><h2 class="d">最新实测对局阵容</h2>
    <div class="seo-grid">${liveModes.map((key) => {
      const meta = liveStats.meta[key];
      const top = liveStats[key].slice(0, 5);
      const scope = meta.statsScope === 'allPlayers' ? '全服 · ' : '';
      return `<article class="seo-panel"><h3>${esc(meta.mode)}</h3>
        <p>${esc(meta.snapshotDate)} 快照 · ${scope}近 ${esc(meta.windowDays)} 天 · ${esc(count.format(meta.sampleCount))} 份样本</p>
        <p class="muted">收录 ${esc(liveStats[key].length)} 套阵容，以下为场次最多的前 ${top.length} 套。</p>
        ${lineupList(top, liveLineupSummary)}
      </article>`;
    }).join('\n    ')}</div>
  </section>` : ''}
  <section id="public-popular"><h2 class="d">公开阵容榜</h2>
    <p>${esc(publicMeta.snapshotDate)} 快照 · ${esc(publicMeta.mode)} · ${esc(publicMeta.segment)} · ${esc(publicMeta.startDate)} 至 ${esc(publicMeta.endDate)}</p>
    <p class="muted">按公开份额列出榜首阵容。榜单共收录 ${esc(publicSources.whatsYour.lineups.length)} 套。</p>
    ${lineupList(publicSources.whatsYour.lineups.slice(0, 5), publicLineupSummary)}
  </section>
  <section id="wiki-lineups"><h2 class="d">社区阵容榜</h2>
    <p>采集于 ${esc(wikiMeta.capturedAt.slice(0, 10))}，记录社区使用量、玩家评分与点赞。共收录 ${esc(publicSources.wxqWiki.lineups.length)} 套。</p>
    ${lineupList(publicSources.wxqWiki.lineups.slice(0, 5), wikiLineupSummary)}
  </section>`);
}

function cardsPage(cards, routes) {
  return page('王者万象棋卡牌图鉴', `<p class="seo-lead">查英雄、效果牌、装备和天赋的卡面说明。以下列出路线中常用的卡牌，<a href="/lords">棋手技能</a>可单独查询。</p>
  ${renderCardReference(cards, routes)}`);
}

function rulesPage(rules) {
  return page('王者万象棋通用规则', `<p class="seo-lead">从开局选棋手到决赛换牌，遇到撞车、主核缺保护或阵容发力慢时可以对照这些做法。</p>
  <section><h2 class="d">对局要点</h2><div class="seo-grid">${rules.map(({ title, body }) => `<article class="seo-panel"><h3>${esc(title)}</h3><p>${esc(body)}</p></article>`).join('\n  ')}</div></section>
  <p><a href="/routes">查看每套路线的阶段打法</a></p>`);
}

function playPage(route, stages) {
  const opening = stages.find(({ kind }) => kind === 'round');
  const buys = route.stages[opening?.id]?.buy || [];
  return page(`${route.name}对局助手`, `<p class="seo-lead">${esc(route.idea)}</p>
  <p><strong>主核</strong> ${esc(route.carry)} · <strong>适配棋手</strong> ${names(route.lords)}</p>
  ${buys.length ? `<p><strong>开局优先买</strong> ${names(buys)}</p>` : ''}
  <p>对局中可以按回合查看买牌、拍卖、装备和转阵建议。</p>
  <div class="seo-actions"><a class="btn go" href="${guideUrl(route)}">查看${esc(route.name)}攻略</a><a class="btn" href="/routes">返回路线攻略</a></div>`);
}

export function renderSeoContent({ key, route, routes, stages, rules, cards, publicSources, liveStats }) {
  switch (key) {
    case 'home': return homePage(routes);
    case 'routes': return routesPage(routes);
    case 'lords': return lordsPage(cards.lords, routes);
    case 'comps': return compsPage(liveStats, publicSources);
    case 'cards': return cardsPage(cards, routes);
    case 'rules': return rulesPage(rules);
    case 'route': return routePage(route, routes, stages);
    case 'play': return playPage(route, stages);
    case 'miss': return page('找不到这个页面', `<p class="seo-lead">从首页重新选路线，或直接去攻略和阵容榜找需要的内容。</p>
      <div class="seo-actions"><a class="btn go" href="/">返回首页</a><a class="btn" href="/routes">路线攻略</a><a class="btn" href="/comps">阵容榜</a></div>`);
    default: throw new Error(`未知的静态页面 ${key}`);
  }
}
