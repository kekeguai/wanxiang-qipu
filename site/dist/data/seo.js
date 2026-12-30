// 首次访问的静态 HTML 与站内切页共用这份元数据。

export const SITE = 'https://wxq.007.al';
export const SITE_NAME = '万象棋谱';
export const NOINDEX = 'noindex, follow';

export const SEO = {
  home: ['王者万象棋攻略｜禁用推荐与阵容打法 - 万象棋谱', '开局按本局禁用阵营挑棋手和路线，查十套阵容的站位、买牌顺序和拍卖出价，也能浏览巅峰赛与万象大赛热门阵容。'],
  routes: ['王者万象棋阵容攻略｜十套路线与站位 - 万象棋谱', '从大河开团射到钟馗韩信，查看各套阵容的适配棋手、主核、成型站位、天赋和七个阶段的打法。'],
  lords: ['王者万象棋棋手技能与搭配推荐 - 万象棋谱', '查当前卡池的棋手技能与适配路线，了解棋手适合搭配的英雄和阵容，以及不同赛制的实测对局表现。'],
  comps: ['王者万象棋阵容榜与阵容码 - 万象棋谱', '查看巅峰赛与万象大赛热门阵容的场次、吃鸡率、变阵和推荐出装，浏览公开阵容与社区阵容，复制已核验的阵容码。'],
  cards: ['王者万象棋卡牌图鉴｜英雄、装备与天赋 - 万象棋谱', '查王者万象棋的英雄、装备、天赋和效果牌，按牌名或效果找费用、阶级、阵营和技能。'],
  rules: ['王者万象棋对局规则｜拍卖、买牌与站位 - 万象棋谱', '了解开局选棋手、拍卖、买牌、避开撞车和决赛换牌的通用打法。'],
  miss: ['没有这个页面 - 万象棋谱', '这个地址没有内容。回开局重新选。'],
};

export const routeSeo = (route) => [
  `${route.name}阵容攻略｜王者万象棋 - ${SITE_NAME}`,
  `${route.idea} 推荐棋手${route.lords.join('、')}，主核${route.carry}。查看成型站位、七阶段买法与拍卖上限。`,
];

export const playSeo = (route) => [
  `${route.name}对局助手 - ${SITE_NAME}`,
  `跟着${route.name}逐阶段买牌，查看拍卖出价上限和转型条件。`,
];

// 有独立静态页的固定路径（首页由 site/dist/index.html 承担）。
export const PAGES = [
  { path: '/routes', key: 'routes', label: '路线攻略' },
  { path: '/lords', key: 'lords', label: '棋手' },
  { path: '/comps', key: 'comps', label: '阵容榜' },
  { path: '/cards', key: 'cards', label: '卡牌图鉴' },
  { path: '/rules', key: 'rules', label: '通用规则' },
];

export function pageSchema(key, route) {
  if (key === 'home') {
    return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: SITE + '/', inLanguage: 'zh-CN' };
  }
  if (key === 'route') {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: '首页', item: SITE + '/' },
        { '@type': 'ListItem', position: 2, name: '路线攻略', item: SITE + '/routes' },
        { '@type': 'ListItem', position: 3, name: route.name, item: SITE + '/r/' + route.id },
      ],
    };
  }
  return null;
}
