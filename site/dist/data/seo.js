// 每个可索引路由的 title / description。
// app.js 在运行时用（history 切页后更新 head），scripts/build_seo_pages.mjs 在构建时用
// （给每个路由生成独立的静态 HTML）。改这里就是改两处，不要再各写一份。

export const SITE = 'https://wxq.007.al';

export const SEO = {
  home: ['王者万象棋攻略助手 - 万象棋谱', '王者万象棋对局指南：按本局禁用挑棋手和路线，查看阶段打法、公开棋手阵容表现与社区阵容参考。'],
  routes: ['王者万象棋路线打法 - 万象棋谱', '十套成型路线的完整打法：主核、站位、天赋、每个阶段买什么、拍卖出价上限，以及打不成时改打哪套。'],
  lords: ['王者万象棋全棋手技能与组合数据 - 万象棋谱', '官方卡池全部棋手：技能、适配路线，以及公开棋手 × 阵容组合表现。'],
  comps: ['王者万象棋阵容与历史数据 - 万象棋谱', '公开阵容榜、社区阵容使用量与玩家评价；旧 S2 和历史变阵数据单独保留作存档。'],
  cards: ['王者万象棋英雄装备天赋图鉴 - 万象棋谱', '英雄、装备、天赋、效果牌全图鉴：费用、面板、阵营，按名字或效果即时搜索。'],
  rules: ['王者万象棋通用规则 - 万象棋谱', '不管打哪套都适用的对局规则，以及对局模式里会在对应阶段提醒的要点。'],
  miss: ['没有这个页面 - 万象棋谱', '这个地址没有内容。回开局重新选。'],
};

// 路线详情页与对局页按路线名生成，避免 10 个页面共用同一份 title/description。
export const routeSeo = (name) => [
  `${name}阵容怎么打 - 万象棋谱`,
  `${name}的完整打法：主核、站位、天赋、每个阶段买什么、拍卖出价上限，以及打不成时改打哪套。`,
];

export const playSeo = (name) => [
  `${name}对局怎么打 - 万象棋谱`,
  `${name}每一步买什么、拍卖出多少、什么时候换，按阶段走一遍。`,
];

// 有独立静态页的固定路径（首页由 site/dist/index.html 承担）。
export const PAGES = [
  { path: '/routes', key: 'routes', priority: '0.8' },
  { path: '/lords', key: 'lords', priority: '0.8' },
  { path: '/comps', key: 'comps', priority: '0.9' },
  { path: '/cards', key: 'cards', priority: '0.7' },
  { path: '/rules', key: 'rules', priority: '0.6' },
];
