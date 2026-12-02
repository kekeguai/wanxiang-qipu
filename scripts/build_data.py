"""Build site/dist/data/cards.json from the official card API snapshot (research/raw-20260925).

Images are cached as research/cache/cards/<sha256(url)[:24]>.png (downloaded once, not deployed).
cards.json keeps the logical path assets/cards/<name>.png; run scripts/build_assets_v5.py next to
convert them to site/dist/assets/c/*.webp and rewrite the paths.
Usage: python3 scripts/build_data.py [--fetch]
--fetch re-downloads the five official endpoints into research/raw-<today> first.
site/dist/assets/c/ 里已有同名 webp 的卡图不再下载。卡图下不来时不写空路径：沿用旧 cards.json 里同一张卡
同一字段的非空旧值；没有旧值，或官方 CDN 回 403/429，就以非零退出码退出，不写 cards.json。
"""
import datetime, hashlib, html, json, re, sys, urllib.error, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'research' / 'raw-20260925'
ASSETS = ROOT / 'research' / 'cache' / 'cards'  # PNG 缓存（不上线）
WEBP = ROOT / 'site' / 'dist' / 'assets' / 'c'  # build_assets_v5.py 转好的 webp（进仓库）
OUT = ROOT / 'site' / 'dist' / 'data' / 'cards.json'
ENDPOINTS = {1: 'heroCards', 2: 'effectCards', 4: 'equipCards', 8: 'talentCards', 16: 'lords'}
URL = 'https://game.gtimg.cn/images/amside/ide_timer/589094_oscard_new_{}.js'


def fetch_raw():
    global RAW
    RAW = ROOT / 'research' / ('raw-' + datetime.date.today().strftime('%Y%m%d'))
    RAW.mkdir(parents=True, exist_ok=True)
    for n in ENDPOINTS:
        req = urllib.request.Request(URL.format(n), headers={'User-Agent': 'Mozilla/5.0'})
        (RAW / f'oscard_{n}.js').write_bytes(urllib.request.urlopen(req, timeout=30).read())


def load(n):
    t = (RAW / f'oscard_{n}.js').read_text(encoding='utf-8')
    return json.loads(t[t.index('{'):t.rindex('}') + 1])[ENDPOINTS[n]]


def clean(v):
    return html.unescape(re.sub(r'<[^>]*>', '', v or '')).strip()


missing = []


def local(url):
    if not url or not url.startswith('http'):
        return ''
    name = hashlib.sha256(url.encode()).hexdigest()[:24] + '.png'
    p = ASSETS / name
    # research/cache 不进仓库，CI 上每次都是空的。build_assets_v5.py 按 PNG 文件名（同一个 sha256(url)[:24]）
    # 找 webp，webp 已存在就不读 PNG，所以这时不用再下载，返回的路径照旧。
    if not p.exists() and not (WEBP / (p.stem + '.webp')).exists():
        ASSETS.mkdir(parents=True, exist_ok=True)
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Referer': 'https://wxq.qq.com/'})
            b = urllib.request.urlopen(req, timeout=25).read()
            if b.startswith(b'\x89PNG') or b.startswith(b'\xff\xd8') or b[:4] == b'RIFF':
                p.write_bytes(b)
            else:
                raise ValueError('not an image')
        except Exception as e:  # 记下继续；空值由 keep_old() 用旧 cards.json 兜底，兜不住就整体失败
            # 403/429 按风控拒绝处理：立即停下，后面的图不再请求，也不写 cards.json
            if isinstance(e, urllib.error.HTTPError) and e.code in (403, 429):
                sys.exit(f'HTTP {e.code} {url}：按风控拒绝处理，停止下载，不写 cards.json')
            missing.append((url, str(e)))
            return ''
    return 'assets/cards/' + name


def base(c):
    return {'id': c['id'], 'name': c['name'], 'tier': c.get('quality'), 'faction': c.get('relationName', ''),
            'text': clean(c.get('desc')), 'cost': (c.get('shopBuyCost') or {}).get('Count'),
            'img': local(c.get('thumb') or c.get('image'))}


def hero(c):
    h = c['heroCard']
    p = h.get('properties', {})
    item = base(c)
    item.update({
        'awake': clean((h.get('awakeingCard') or {}).get('desc')),
        'kw': [k['name'] for k in h.get('keywordDescription', []) if k.get('name')],
        'stats': {'hp': p.get('HP'), 'atk': p.get('phyAttack'), 'ap': p.get('magAttack'), 'range': p.get('attackDistance'),
                  'mana0': p.get('initEnergy'), 'mana': p.get('energy'), 'as': p.get('attackSpeed'),
                  # 完整战斗属性：护甲、暴击、移速、初始能量。上面 7 项是旧字段，保持不动。
                  'phyDefense': p.get('phyDefense'), 'magDefense': p.get('magDefense'),
                  'criticalRate': p.get('criticalRate'), 'criticalEffect': p.get('criticalEffect'),
                  'moveSpeed': p.get('moveSpeed'), 'initEnergy': p.get('initEnergy')},
        'skills': [{'name': s['name'], 'text': clean(s['desc']),
                    'nodes': [{'lv': q['level'], 'text': clean(q['desc'])} for q in (s.get('enhanceSkill') or {}).get('params', [])]}
                   for s in h.get('skillList', [])],
        'art': local(c.get('image')),
    })
    return item


def with_related(c):
    item = base(c)
    rel = [{'name': x['name'], 'text': clean(x.get('desc'))} for x in (c.get('previewCards') or [])]
    if rel:
        item['rel'] = rel
    return item


def lord(l):
    def walk(card, out, seen):
        if card['id'] in seen:
            return
        seen.add(card['id'])
        out.append({'name': card['name'], 'text': clean(card.get('desc'))})
        for p in card.get('previewCards') or []:
            walk(p, out, seen)
    stages = []
    for t in l['talent']:
        out, seen = [], set()
        for c in t['cards']:
            walk(c, out, seen)
        stages.append({'stage': t['name'], 'cards': out})
    return {'id': l['lordId'], 'name': l['name'], 'img': local(l.get('avatar') or l.get('icon')),
            'art': local(l.get('portraitV2') or l.get('portrait')), 'stages': stages}


def keep_old(data):
    """local() 给了空串（URL 缺失、不是 http、下载出错）的 img/art，沿用旧 cards.json 里同一张卡同一字段的非空旧值。
    旧值多半已是 assets/c/*.webp，build_assets_v5.py 会原样保留。返回仍然没有图的字段。"""
    old = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {}
    prev = {(s, x.get('id'), k): x[k] for s, v in old.items() if isinstance(v, list)
            for x in v for k in ('img', 'art') if x.get(k)}
    lost = []
    for s, v in data.items():
        if not isinstance(v, list):
            continue
        for x in v:
            for k in ('img', 'art'):
                if k in x and not x[k]:
                    x[k] = prev.get((s, x['id'], k), '')
                    if x[k]:
                        print('  kept old', s, x['id'], k, x[k])
                    else:
                        lost.append(f"{s} {x['id']} {x['name']} {k}")
    return lost


if __name__ == '__main__':
    if '--fetch' in sys.argv:
        fetch_raw()
    snapshot = RAW.name.replace('raw-', '')
    # patch 由快照日期推出（20261118 → 11/18），不再硬编码，免得和 snapshot 自相矛盾。
    data = {
        'meta': {'season': 'S1', 'snapshot': snapshot, 'patch': f'{int(snapshot[4:6])}/{int(snapshot[6:8])}',
                 'source': 'game.gtimg.cn 官方卡牌接口'},
        'heroes': [hero(c) for c in load(1)],
        'effects': [with_related(c) for c in load(2)],
        'equipment': [with_related(c) for c in load(4)],
        'talents': [with_related(c) for c in load(8)],
        'lords': [lord(l) for l in load(16)],
    }
    lost = keep_old(data)
    if lost:
        for u, e in missing[:10]:
            print('  missing', u, e)
        sys.exit(f'{len(lost)} 个 img/art 没有图，旧 cards.json 里也没有可沿用的值，不写 cards.json：' + '；'.join(lost[:10]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # 必须显式 utf-8：Windows 上 write_text 默认走 locale（cp936），中文会写坏
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(json.dumps({k: len(v) for k, v in data.items() if isinstance(v, list)}, ensure_ascii=False),
          'bytes', OUT.stat().st_size, 'missing images', len(missing))
    for u, e in missing[:10]:
        print('  missing', u, e)
