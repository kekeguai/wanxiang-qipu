"""build_data.py → build_assets_v5.py 的卡图路径回归：卡图下不来时不把空路径写进 cards.json。

只用标准库：build_data.py 复制进临时目录当 __main__ 跑（ROOT 随之落在临时目录，碰不到仓库里的 cards.json），
urllib.request.urlopen 换成 mock，不发真实请求；build_assets_v5.cards() 屏蔽 PIL 跑，不需要 Pillow。
  python3 -m unittest discover -s scripts/tests -v
"""
import hashlib, importlib, io, json, runpy, shutil, sys, tempfile, unittest, urllib.error
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from antibot import read_url
ENDPOINTS = {1: 'heroCards', 2: 'effectCards', 4: 'equipCards', 8: 'talentCards', 16: 'lords'}
T_URL, A_URL = 'https://game.gtimg.cn/c/1-thumb.png', 'https://game.gtimg.cn/c/1-image.png'
OLD = ('assets/c/old-thumb.webp', 'assets/c/old-image.webp')  # 旧 cards.json 里已转成 webp 的 img/art


def h(url):  # 与 build_data.py 的缓存文件名同一规则
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def hero(i, **urls):
    return {'id': i, 'name': f'英雄{i}', 'heroCard': {}, **urls}


def two_heroes():
    return [hero(1, thumb=T_URL, image=A_URL), hero(2, thumb=T_URL + '?2', image=A_URL + '?2')]


# 卡图下不来的几种情况：(官方快照里的英雄, urlopen 抛的异常)
CAUSES = {
    'URL 缺失': ([hero(1)], None),
    '不是 http': ([hero(1, thumb='//game.gtimg.cn/c/1-thumb.png', image='c/1-image.png')], None),
    '下载超时': ([hero(1, thumb=T_URL, image=A_URL)], urllib.error.URLError('timed out')),
    'HTTP 404': ([hero(1, thumb=T_URL, image=A_URL)], urllib.error.HTTPError(A_URL, 404, 'Not Found', None, None)),
}


class Env(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch('antibot.urllib.request.urlopen')
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)

    def fresh(self, heroes, err=None):
        """新的临时 ROOT：一份 build_data.py 加五个接口快照。err 是 urlopen 要抛的异常，默认不许发请求。"""
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        (self.root / 'scripts').mkdir()
        shutil.copy(SCRIPTS / 'build_data.py', self.root / 'scripts')
        raw = self.root / 'research/raw-20260925'
        raw.mkdir(parents=True)
        for n, k in ENDPOINTS.items():
            (raw / f'oscard_{n}.js').write_text(json.dumps({k: heroes if n == 1 else []}), encoding='utf-8')
        self.out, self.webp = self.root / 'site/dist/data/cards.json', self.root / 'site/dist/assets/c'
        self.urlopen.reset_mock()
        self.urlopen.side_effect = AssertionError('不该发请求') if err is None else err

    def webps(self, *urls):
        self.webp.mkdir(parents=True, exist_ok=True)
        for u in urls:
            (self.webp / f'{h(u)}.webp').write_bytes(b'RIFF')

    def old(self, img, art, i=1):
        """写旧 cards.json（只有一张英雄卡），返回写入的字节，用来确认没被改写。"""
        old = {s: [] for s in ('heroes', 'effects', 'equipment', 'talents', 'lords')}
        old['heroes'].append({'id': i, 'img': img, 'art': art})
        self.out.parent.mkdir(parents=True, exist_ok=True)
        self.out.write_text(json.dumps(old), encoding='utf-8')
        return self.out.read_bytes()

    def build_data(self):
        with mock.patch.object(sys, 'argv', ['build_data.py']), redirect_stdout(io.StringIO()):
            runpy.run_path(str(self.root / 'scripts/build_data.py'), run_name='__main__')
        return [(x['img'], x['art']) for x in json.loads(self.out.read_text(encoding='utf-8'))['heroes']]

    def assertFails(self, before):
        """build_data.py 以非零退出码退出，cards.json 保持原样（before 为 None：原本没有，也不该生成）。"""
        with self.assertRaises(SystemExit) as cm:
            self.build_data()
        self.assertNotIn(cm.exception.code, (None, 0))
        self.assertEqual(self.out.read_bytes() if self.out.exists() else None, before)


class BuildData(Env):
    def test_webp_exists_no_request(self):
        """webp 已在 site/dist/assets/c/：不发请求，路径与真下载时一样是 assets/cards/<hash>.png。"""
        self.fresh(two_heroes())
        self.webps(T_URL, A_URL)
        self.urlopen.side_effect = None
        self.urlopen.return_value.read.return_value = b'\x89PNG\r\n\x1a\n'
        got = self.build_data()
        self.assertEqual([c.args[0].full_url for c in self.urlopen.call_args_list], [T_URL + '?2', A_URL + '?2'])
        self.assertEqual(got, [(f'assets/cards/{h(T_URL)}.png', f'assets/cards/{h(A_URL)}.png'),
                               (f'assets/cards/{h(T_URL + "?2")}.png', f'assets/cards/{h(A_URL + "?2")}.png')])

    def test_keep_old_value(self):
        """卡图下不来，旧 cards.json 同一张卡同一字段有非空旧值：沿用旧值。"""
        for cause, (heroes, err) in CAUSES.items():
            with self.subTest(cause):
                self.fresh(heroes, err)
                self.old(*OLD)
                self.assertEqual(self.build_data(), [OLD])

    def test_no_old_value_fails(self):
        """没有可沿用的旧值（没有旧 cards.json，或旧值本身为空）：非零退出码，不写 cards.json。"""
        for cause, (heroes, err) in CAUSES.items():
            for old in (None, ''):
                with self.subTest(cause, old=old):
                    self.fresh(heroes, err)
                    self.assertFails(None if old is None else self.old(old, old))

    def test_403_429_stop(self):
        """HTTP 403/429 按风控拒绝处理：第一张就停，后面不再请求，也不沿用旧值。"""
        for code in (403, 429):
            with self.subTest(code=code):
                self.fresh(two_heroes(), urllib.error.HTTPError(T_URL, code, 'blocked', None, None))
                self.assertFails(self.old(*OLD))
                self.assertEqual(self.urlopen.call_count, 1)

    def test_fetch_raw_refusal_stops_remaining_endpoints(self):
        for code in (403, 429):
            with self.subTest(code=code):
                self.fresh([])
                self.urlopen.side_effect = urllib.error.HTTPError('https://game.gtimg.cn/', code, 'blocked', None, None)
                build_script = self.root / 'scripts/build_data.py'
                spec = importlib.util.spec_from_file_location('isolated_build_data', build_script)
                module = importlib.util.module_from_spec(spec)
                with mock.patch('antibot.urllib.request.urlopen', self.urlopen):
                    spec.loader.exec_module(module)
                    module.RAW = self.root / 'research/raw-20261202'
                    with self.assertRaises(SystemExit):
                        module.fetch_raw()
                self.assertEqual(self.urlopen.call_count, 1)
                self.assertEqual(list((self.root / 'research/raw-20261202').glob('*.js')), [])


class BuildAssets(Env):
    """build_assets_v5.cards()：屏蔽 PIL 跑，凡是要转图就会报错，借此确认不重复转换、不依赖 Pillow。"""

    @classmethod
    def setUpClass(cls):
        cls.m = importlib.import_module('build_assets_v5')

    def cards(self):
        with mock.patch.object(self.m, 'ROOT', self.root), mock.patch.object(self.m, 'DIST', self.root / 'site/dist'), \
                mock.patch.dict(sys.modules, {'PIL': None}):
            self.m.cards()
        return [(x['img'], x['art']) for x in json.loads(self.out.read_text(encoding='utf-8'))['heroes']]

    def test_empty_path_raises(self):
        self.fresh([])
        before = self.old('', OLD[1])
        with self.assertRaises(ValueError):
            self.cards()
        self.assertEqual(self.out.read_bytes(), before)

    def test_handoff(self):
        """webp 已在时 build_data 给的 assets/cards/<hash>.png 落到同一 hash 的 webp；沿用的旧 webp 路径原样保留。"""
        self.fresh(two_heroes(), urllib.error.URLError('timed out'))
        self.webps(T_URL, A_URL)
        self.old(*OLD, i=2)
        self.build_data()
        self.assertEqual(self.cards(), [(f'assets/c/{h(T_URL)}.webp', f'assets/c/{h(A_URL)}.webp'), OLD])


if __name__ == '__main__':
    unittest.main()
