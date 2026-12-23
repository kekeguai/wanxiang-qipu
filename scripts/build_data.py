"""Build site/dist/data/cards.json from an explicitly selected official card API snapshot.

Images are cached as research/cache/cards/<sha256(url)[:24]>.png (downloaded once, not deployed).
cards.json keeps the logical path assets/cards/<name>.png; run scripts/build_assets_v5.py next to
convert them to site/dist/assets/c/*.webp and rewrite the paths.
Usage: python3 scripts/build_data.py (--fetch | --raw <snapshot-dir>)
--fetch downloads the five official endpoints into a fresh research/raw-<today> directory.
--raw selects an existing complete snapshot explicitly; there is no implicit stale-snapshot fallback.
site/dist/assets/c/ 里已有同名 webp 的卡图不再下载。卡图下不来时不写空路径：沿用旧 cards.json 里同一张卡
同一字段的非空旧值；没有旧值，或官方 CDN 回 403/429，就以非零退出码退出，不写 cards.json。
"""
import datetime, hashlib, html, http.client, json, os, re, shutil, ssl, sys, time, urllib.error, urllib.request
from pathlib import Path
from antibot import AntiBotError, read_url

ROOT = Path(__file__).resolve().parents[1]
RAW = None
ASSETS = ROOT / 'research' / 'cache' / 'cards'  # PNG 缓存（不上线）
WEBP = ROOT / 'site' / 'dist' / 'assets' / 'c'  # build_assets_v5.py 转好的 webp（进仓库）
OUT = ROOT / 'site' / 'dist' / 'data' / 'cards.json'
ENDPOINTS = {1: 'heroCards', 2: 'effectCards', 4: 'equipCards', 8: 'talentCards', 16: 'lords'}
URL = 'https://game.gtimg.cn/images/amside/ide_timer/589094_oscard_new_{}.js'
FETCH_ATTEMPTS = 3
FETCH_RETRY_DELAYS = (2, 5)


def _is_transient_fetch_error(error):
    if isinstance(error, (AntiBotError, urllib.error.HTTPError)):
        return False
    return isinstance(error, (
        urllib.error.URLError,
        TimeoutError,
        ConnectionError,
        http.client.HTTPException,
        ssl.SSLError,
    ))


def fetch_endpoint(url, timeout=30, attempts=FETCH_ATTEMPTS, retry_delays=FETCH_RETRY_DELAYS, sleep=time.sleep):
    for attempt in range(1, attempts + 1):
        try:
            return read_url(url, timeout=timeout, headers={'User-Agent': 'Mozilla/5.0'})
        except AntiBotError:
            raise
        except Exception as error:
            if not _is_transient_fetch_error(error) or attempt >= attempts:
                raise
            delay = retry_delays[min(attempt - 1, len(retry_delays) - 1)] if retry_delays else 0
            if delay > 0:
                sleep(delay)


def fetch_raw(sleep=time.sleep):
    global RAW
    target = ROOT / 'research' / ('raw-' + datetime.date.today().strftime('%Y%m%d'))
    if target.exists():
        raise FileExistsError(f'今日快照目录已存在，拒绝复用或覆盖: {target}；请显式指定其他输入或移走旧目录')
    temp = target.with_name(target.name + f'.tmp-{os.getpid()}')
    temp.mkdir(parents=True, exist_ok=False)
    try:
        for n in ENDPOINTS:
            url = URL.format(n)
            try:
                body = fetch_endpoint(url, timeout=30, sleep=sleep)
            except AntiBotError as e:
                raise SystemExit(str(e))
            (temp / f'oscard_{n}.js').write_bytes(body)
        validate_snapshot(temp)
        temp.rename(target)
        RAW = target
    except BaseException:
        shutil.rmtree(temp, ignore_errors=True)
        raise


def validate_snapshot(snapshot_dir):
    if not snapshot_dir.is_dir():
        raise ValueError(f'快照目录不存在: {snapshot_dir}')
    for n, key in ENDPOINTS.items():
        source = snapshot_dir / f'oscard_{n}.js'
        if not source.is_file():
            raise ValueError(f'快照缺少端点 {n}: {source}')
        text = source.read_text(encoding='utf-8')
        try:
            payload = json.loads(text[text.index('{'):text.rindex('}') + 1])
        except (ValueError, json.JSONDecodeError) as e:
            raise ValueError(f'端点 {n} JSON 无效: {source}: {e}') from e
        rows = payload.get(key) if isinstance(payload, dict) else None
        if not isinstance(rows, list) or not rows:
            raise ValueError(f'端点 {n} 的 {key} 必须是非空数组: {source}')


def snapshot_metadata(snapshot_dir):
    match = re.fullmatch(r'raw-(\d{8})', snapshot_dir.name)
    if not match:
        raise ValueError(f'快照目录名必须是 raw-YYYYMMDD: {snapshot_dir.name}')
    try:
        date = datetime.datetime.strptime(match.group(1), '%Y%m%d').date()
    except ValueError as e:
        raise ValueError(f'快照目录日期无效: {snapshot_dir.name}') from e
    return match.group(1), f'{date.month}/{date.day}'


def select_snapshot(argv, root=ROOT):
    fetch = False
    raw_arg = None
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == '--fetch' and not fetch and raw_arg is None:
            fetch = True
        elif arg == '--raw' and raw_arg is None and not fetch and i + 1 < len(argv) and not argv[i + 1].startswith('--'):
            raw_arg = argv[i + 1]
            i += 1
        else:
            raise ValueError('用法: build_data.py (--fetch | --raw <snapshot-dir>)')
        i += 1
    if fetch == (raw_arg is not None):
        raise ValueError('用法: build_data.py (--fetch | --raw <snapshot-dir>)')
    if fetch:
        return None
    snapshot = Path(raw_arg)
    if not snapshot.is_absolute():
        snapshot = root / snapshot
    snapshot = snapshot.resolve()
    validate_snapshot(snapshot)
    snapshot_metadata(snapshot)
    return snapshot


def load(n):
    if RAW is None:
        raise RuntimeError('必须先选择并校验卡牌快照')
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
            b = read_url(url, timeout=25, headers={'User-Agent': 'Mozilla/5.0', 'Referer': 'https://wxq.qq.com/'})
            if b.startswith(b'\x89PNG') or b.startswith(b'\xff\xd8') or b[:4] == b'RIFF':
                p.write_bytes(b)
            else:
                raise ValueError('not an image')
        except AntiBotError as e:
            raise SystemExit(f'{e}，不写 cards.json')
        except Exception as e:  # 普通失败记下；空值由 keep_old() 沿用旧 cards.json，兜不住则整体失败
            missing.append((url, str(e)))
            return ''
    return 'assets/cards/' + name


def base(c):
    return {'id': c['id'], 'name': c['name'], 'tier': c.get('quality'), 'faction': c.get('relationName', ''),
            'text': clean(c.get('desc')), 'cost': (c.get('shopBuyCost') or {}).get('Count'),
            'img': local(c.get('thumb') or c.get('image'))}


def validate_card_images(data):
    required = {
        'heroes': ('img', 'art'),
        'effects': ('img',),
        'equipment': ('img',),
        'talents': ('img',),
        'lords': ('img', 'art'),
    }
    missing = [f"{section} {card.get('id')} {card.get('name')} {field}"
               for section, fields in required.items()
               for card in data[section]
               for field in fields
               if not isinstance(card.get(field), str) or not card[field].strip()]
    return missing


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
    try:
        selected = select_snapshot(sys.argv[1:])
        if selected is None:
            fetch_raw()
        else:
            RAW = selected
    except Exception as e:
        sys.exit(f'快照选择/校验失败: {e}')
    snapshot, patch = snapshot_metadata(RAW)
    # patch 由快照日期推出（20261118 → 11/18），不再硬编码，免得和 snapshot 自相矛盾。
    data = {
        'meta': {'season': 'S1', 'snapshot': snapshot, 'patch': patch,
                 'source': 'game.gtimg.cn 官方卡牌接口'},
        'heroes': [hero(c) for c in load(1)],
        'effects': [with_related(c) for c in load(2)],
        'equipment': [with_related(c) for c in load(4)],
        'talents': [with_related(c) for c in load(8)],
        'lords': [lord(l) for l in load(16)],
    }
    lost = list(dict.fromkeys(keep_old(data) + validate_card_images(data)))
    if lost:
        for u, e in missing[:10]:
            print('  missing', u, e)
        sys.exit(f'{len(lost)} 个必需图片字段为空，旧 cards.json 里也没有可沿用的值，不写 cards.json：' + '；'.join(lost[:10]))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # 必须显式 utf-8：Windows 上 write_text 默认走 locale（cp936），中文会写坏
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(json.dumps({k: len(v) for k, v in data.items() if isinstance(v, list)}, ensure_ascii=False),
          'bytes', OUT.stat().st_size, 'missing images', len(missing))
    for u, e in missing[:10]:
        print('  missing', u, e)
