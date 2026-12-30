// 卡面速查：静态页和交互页共用同一份官方卡池数据。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderLordReference(lords, routes) {
  const entries = lords.map((lord) => {
    const links = routes.filter((route) => route.lords.includes(lord.name))
      .map((route) => `<a href="/r/${esc(encodeURIComponent(route.id))}">${esc(route.name)}</a>`);
    const skills = lord.stages.map(({ stage, cards }) => {
      const definitions = cards.map(({ name, text }) => `<dd><strong>${esc(name)}</strong> ${esc(text)}</dd>`);
      return `<dt>${esc(stage)}</dt>${definitions.join('')}`;
    });
    return `<article class="seo-panel"><h3>${esc(lord.name)}</h3>
      <dl>${skills.join('')}</dl>
      ${links.length ? `<p><strong>适配路线</strong> ${links.join(' · ')}</p>` : ''}
    </article>`;
  });
  return `<div class="seo-grid">${entries.join('\n  ')}</div>`;
}

function sampleCards(all, preferred) {
  const byName = new Map(all.map((card) => [card.name, card]));
  const featured = preferred.map((name) => byName.get(name)).filter(Boolean);
  return [...new Set([...featured, ...all])].slice(0, 10);
}

export function renderCardReference(cards, routes) {
  const categories = [
    ['英雄', cards.heroes, routes.map((route) => route.carry)],
    ['效果牌', cards.effects, routes.flatMap((route) => (route.stages.a3?.bid || []).map(([name]) => name))],
    ['装备', cards.equipment, routes.flatMap((route) => route.gear)],
    ['天赋', cards.talents, routes.flatMap((route) => route.talents.must)],
  ];
  return categories.map(([label, all, preferred]) => {
    const definitions = sampleCards(all, preferred).map(({ name, text, skills }) => (
      `<dt>${esc(name)}</dt><dd>${esc(text || skills?.[0]?.text)}</dd>`
    ));
    return `<section><h2 class="d">${label}</h2><p class="muted">卡池共 ${esc(all.length.toLocaleString('zh-CN'))} 张</p>
      <dl>${definitions.join('')}</dl>
    </section>`;
  }).join('\n  ');
}
