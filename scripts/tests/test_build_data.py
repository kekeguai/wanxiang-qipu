"""Offline snapshot and image-path regressions for build_data.py.

The builder runs under a temporary ROOT and all HTTP reads are mocked; the repository's
cards.json and official endpoints are never touched.
"""
import datetime, hashlib, http.client, importlib, io, json, runpy, shutil, ssl, sys, tempfile, unittest, urllib.error
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
from antibot import read_url
ENDPOINTS = {1: 'heroCards', 2: 'effectCards', 4: 'equipCards', 8: 'talentCards', 16: 'lords'}
T_URL, A_URL = 'https://game.gtimg.cn/c/1-thumb.png', 'https://game.gtimg.cn/c/1-image.png'
OLD = ('assets/c/old-thumb.webp', 'assets/c/old-image.webp')
SECTIONS = ('heroes', 'effects', 'equipment', 'talents', 'lords')


def h(url):
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def hero(i, **urls):
    return {
        'id': i, 'name': f'英雄{i}', 'heroCard': {'properties': {}, 'skillList': []},
        'quality': 1, **urls,
    }


def two_heroes():
    return [hero(1, thumb=T_URL, image=A_URL), hero(2, thumb=T_URL + '?2', image=A_URL + '?2')]


def endpoints(heroes=None):
    return {
        1: [hero(1, thumb=T_URL, image=A_URL)] if heroes is None else heroes,
        2: [{'id': 2, 'name': '效果甲', 'quality': 1, 'desc': '效果', 'image': 'https://img/effect'}],
        4: [{'id': 3, 'name': '装备甲', 'quality': 1, 'desc': '装备', 'image': 'https://img/equip'}],
        8: [{'id': 4, 'name': '天赋甲', 'quality': 1, 'desc': '天赋', 'image': 'https://img/talent'}],
        16: [{'lordId': 5, 'name': '棋手甲', 'avatar': 'https://img/lord', 'portraitV2': 'https://img/lord-art', 'talent': []}],
    }


class Env(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch('antibot.urllib.request.urlopen')
        self.urlopen = patcher.start()
        self.addCleanup(patcher.stop)

    def fresh(self, heroes=None, err=None, payloads=None):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        (self.root / 'scripts').mkdir()
        shutil.copy(SCRIPTS / 'build_data.py', self.root / 'scripts')
        self.snapshot = self.root / 'research/raw-20000101'
        self.snapshot.mkdir(parents=True)
        self.payloads = payloads or endpoints(heroes)
        for n, key in ENDPOINTS.items():
            (self.snapshot / f'oscard_{n}.js').write_text(json.dumps({key: self.payloads[n]}), encoding='utf-8')
        self.out = self.root / 'site/dist/data/cards.json'
        self.webp = self.root / 'site/dist/assets/c'
        self.urlopen.reset_mock()
        self.urlopen.side_effect = AssertionError('不该发请求') if err is None else err

    def webps(self, *urls):
        self.webp.mkdir(parents=True, exist_ok=True)
        for url in urls:
            (self.webp / f'{h(url)}.webp').write_bytes(b'RIFF')

    def old(self, img=OLD[0], art=OLD[1]):
        old = {section: [] for section in SECTIONS}
        for section, card in zip(SECTIONS, self.payloads.values()):
            raw = card[0]
            old[section].append({'id': raw.get('id', raw.get('lordId')), 'img': img, 'art': art})
        self.out.parent.mkdir(parents=True, exist_ok=True)
        self.out.write_text(json.dumps(old), encoding='utf-8')
        return self.out.read_bytes()

    def build_data(self, args=None):
        argv = ['build_data.py', *(args if args is not None else ['--raw', str(self.snapshot)])]
        with mock.patch.object(sys, 'argv', argv), redirect_stdout(io.StringIO()):
            runpy.run_path(str(self.root / 'scripts/build_data.py'), run_name='__main__')
        return json.loads(self.out.read_text(encoding='utf-8'))

    def assertFails(self, before, args=None):
        with self.assertRaises(SystemExit) as cm:
            self.build_data(args)
        self.assertNotIn(cm.exception.code, (None, 0))
        self.assertEqual(self.out.read_bytes() if self.out.exists() else None, before)

    def assert_fetch_validation_uses_temporary_snapshot(self, snapshot_dir, target):
        self.assertFalse(target.exists(), f'正式快照在校验前已出现: {target}')
        self.assertNotEqual(snapshot_dir, target)
        self.assertEqual(snapshot_dir.parent, target.parent)
        self.assertRegex(snapshot_dir.name, rf'^{target.name}\.tmp-\d+$')
        self.assertTrue(snapshot_dir.is_dir())
        self.assertEqual(
            {path.name for path in snapshot_dir.iterdir()},
            {f'oscard_{n}.js' for n in ENDPOINTS},
        )


class BuildData(Env):
    def test_snapshot_must_be_explicit(self):
        self.fresh()
        stale = self.root / 'research/raw-20260925'
        shutil.copytree(self.snapshot, stale)
        self.assertEqual(
            {path.name for path in stale.iterdir()},
            {f'oscard_{n}.js' for n in ENDPOINTS},
        )
        spec = importlib.util.spec_from_file_location(
            'isolated_build_data_stale_fixture', self.root / 'scripts/build_data.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.validate_snapshot(stale)
        urls = [
            url for rows in self.payloads.values()
            for card in rows
            for field in ('thumb', 'image', 'avatar', 'portraitV2')
            if (url := card.get(field))
        ]
        self.webps(*urls)
        self.assertFails(None, args=[])
        self.assertFails(None, args=['--fetch', '--raw', str(self.snapshot)])
        self.assertFails(None, args=['--raw'])

    def test_fetch_refuses_existing_daily_snapshot(self):
        self.fresh()
        today = datetime.date.today().strftime('%Y%m%d')
        target = self.root / f'research/raw-{today}'
        target.mkdir()
        marker = target / 'preserve.txt'
        marker.write_text('existing snapshot', encoding='utf-8')
        module = importlib.util.module_from_spec(
            spec := importlib.util.spec_from_file_location('isolated_build_data_existing', self.root / 'scripts/build_data.py'))
        spec.loader.exec_module(module)
        module.ROOT = self.root
        with self.assertRaises(FileExistsError):
            module.fetch_raw()
        self.assertEqual(self.urlopen.call_count, 0)
        self.assertEqual(marker.read_text(encoding='utf-8'), 'existing snapshot')

    def test_snapshot_directory_name_must_contain_a_valid_date(self):
        self.fresh()
        invalid = self.snapshot.parent / 'raw-fixture'
        shutil.copytree(self.snapshot, invalid)
        with self.assertRaisesRegex(ValueError, '快照目录名必须是 raw-YYYYMMDD'):
            from build_data import select_snapshot
            select_snapshot(['--raw', str(invalid)], self.root)

    def test_valid_snapshot_builds_without_requests_when_webps_exist(self):
        self.fresh()
        self.webps(T_URL, A_URL, 'https://img/effect', 'https://img/equip', 'https://img/talent',
                   'https://img/lord', 'https://img/lord-art')
        self.urlopen.return_value.read.return_value = b'RIFF'
        data = self.build_data()
        self.assertEqual(data['meta']['snapshot'], '20000101')
        self.assertEqual(set(data) - {'meta'}, set(SECTIONS))
        self.assertEqual(self.urlopen.call_count, 0)

    def test_incomplete_or_invalid_snapshot_fails_before_requests_or_output(self):
        for kind in ('missing', 'empty', 'bad-json', 'missing-key'):
            with self.subTest(kind=kind):
                self.fresh()
                first = self.snapshot / 'oscard_2.js'
                if kind == 'missing':
                    first.unlink()
                elif kind == 'empty':
                    first.write_text(json.dumps({'effectCards': []}), encoding='utf-8')
                elif kind == 'bad-json':
                    first.write_text('{bad json', encoding='utf-8')
                else:
                    first.write_text(json.dumps({'wrongKey': []}), encoding='utf-8')
                self.assertFails(None)
                self.assertEqual(self.urlopen.call_count, 0)

    def test_fetch_raw_refusal_stops_and_does_not_publish_partial_snapshot(self):
        for code in (403, 429):
            with self.subTest(code=code):
                self.fresh()
                (self.root / 'research').mkdir(exist_ok=True)
                build_script = self.root / 'scripts/build_data.py'
                spec = importlib.util.spec_from_file_location('isolated_build_data', build_script)
                module = importlib.util.module_from_spec(spec)
                refusal = urllib.error.HTTPError('https://game.gtimg.cn/', code, 'blocked', None, io.BytesIO(b'blocked'))
                with mock.patch('urllib.request.urlopen', side_effect=refusal) as open_url:
                    spec.loader.exec_module(module)
                    module.ROOT = self.root
                    with self.assertRaises(SystemExit):
                        module.fetch_raw()
                self.assertEqual(open_url.call_count, 1)
                # The failed download removes its temporary directory; never creates the selected final snapshot.
                today = datetime.date.today().strftime('%Y%m%d')
                self.assertFalse((self.root / f'research/raw-{today}').exists())
                self.assertEqual(list((self.root / 'research').glob('raw-*.tmp-*')), [])

    def test_fetch_raw_success_atomically_publishes_valid_snapshot(self):
        self.fresh()
        module = importlib.util.module_from_spec(
            spec := importlib.util.spec_from_file_location('isolated_build_data_fetch_success', self.root / 'scripts/build_data.py'))
        spec.loader.exec_module(module)
        module.ROOT = self.root
        self.urlopen.side_effect = [
            io.BytesIO(json.dumps({ENDPOINTS[n]: self.payloads[n]}).encode('utf-8'))
            for n in ENDPOINTS
        ]
        today = datetime.date.today().strftime('%Y%m%d')
        target = self.root / f'research/raw-{today}'
        original_validate = module.validate_snapshot
        validation_calls = []

        def inspect_before_validation(snapshot_dir):
            snapshot_dir = Path(snapshot_dir)
            self.assert_fetch_validation_uses_temporary_snapshot(snapshot_dir, target)
            validation_calls.append(snapshot_dir)
            return original_validate(snapshot_dir)

        with mock.patch.object(module, 'validate_snapshot', side_effect=inspect_before_validation):
            module.fetch_raw()

        self.assertEqual(len(validation_calls), 1)
        self.assertEqual(module.RAW, target)
        self.assertTrue(target.is_dir(), '正式快照发布后必须存在')
        self.assertFalse(validation_calls[0].exists(), '临时快照发布后必须不存在')
        self.assertEqual({p.name for p in target.iterdir()}, {f'oscard_{n}.js' for n in ENDPOINTS})
        self.assertEqual(list((self.root / 'research').glob('raw-*.tmp-*')), [])
        self.assertEqual(self.urlopen.call_count, len(ENDPOINTS))

    def test_fetch_raw_validation_failure_cleans_temporary_snapshot(self):
        self.fresh()
        module = importlib.util.module_from_spec(
            spec := importlib.util.spec_from_file_location('isolated_build_data_fetch_invalid', self.root / 'scripts/build_data.py'))
        spec.loader.exec_module(module)
        module.ROOT = self.root
        invalid_payloads = dict(self.payloads)
        invalid_payloads[16] = []
        self.urlopen.side_effect = [
            io.BytesIO(json.dumps({ENDPOINTS[n]: invalid_payloads[n]}).encode('utf-8'))
            for n in ENDPOINTS
        ]

        with self.assertRaisesRegex(ValueError, '必须是非空数组'):
            module.fetch_raw()

        today = datetime.date.today().strftime('%Y%m%d')
        self.assertFalse((self.root / f'research/raw-{today}').exists())
        self.assertEqual(list((self.root / 'research').glob('raw-*.tmp-*')), [])
        self.assertEqual(self.urlopen.call_count, len(ENDPOINTS))

    def test_fetch_raw_retries_transient_transport_errors_and_publishes(self):
        self.fresh()
        module = importlib.util.spec_from_file_location(
            'isolated_build_data_retry_success', self.root / 'scripts/build_data.py')
        mod = importlib.util.module_from_spec(module)
        module.loader.exec_module(mod)
        mod.ROOT = self.root
        responses = [
            urllib.error.URLError(ssl.SSLError('The handshake operation timed out')),
            io.BytesIO(json.dumps({ENDPOINTS[1]: self.payloads[1]}).encode('utf-8')),
            http.client.RemoteDisconnected('Remote end closed connection without response'),
            TimeoutError('timed out'),
            io.BytesIO(json.dumps({ENDPOINTS[2]: self.payloads[2]}).encode('utf-8')),
            io.BytesIO(json.dumps({ENDPOINTS[4]: self.payloads[4]}).encode('utf-8')),
            io.BytesIO(json.dumps({ENDPOINTS[8]: self.payloads[8]}).encode('utf-8')),
            io.BytesIO(json.dumps({ENDPOINTS[16]: self.payloads[16]}).encode('utf-8')),
        ]
        self.urlopen.side_effect = responses
        sleeps = []
        mod.fetch_raw(sleep=sleeps.append)

        today = datetime.date.today().strftime('%Y%m%d')
        target = self.root / f'research/raw-{today}'
        self.assertTrue(target.is_dir())
        self.assertEqual(mod.RAW, target)
        self.assertEqual(self.urlopen.call_count, len(responses))
        self.assertEqual(sleeps, [2, 2, 5])

    def test_fetch_raw_transient_failure_exhausted_cleans_temporary_snapshot(self):
        self.fresh()
        spec = importlib.util.spec_from_file_location(
            'isolated_build_data_retry_exhausted', self.root / 'scripts/build_data.py')
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.ROOT = self.root
        self.urlopen.side_effect = urllib.error.URLError(ssl.SSLError('The handshake operation timed out'))
        sleeps = []

        with self.assertRaises(urllib.error.URLError):
            mod.fetch_raw(sleep=sleeps.append)

        today = datetime.date.today().strftime('%Y%m%d')
        self.assertFalse((self.root / f'research/raw-{today}').exists())
        self.assertEqual(list((self.root / 'research').glob('raw-*.tmp-*')), [])
        self.assertEqual(self.urlopen.call_count, mod.FETCH_ATTEMPTS)
        self.assertEqual(sleeps, [2, 5])

    def test_fetch_raw_does_not_retry_http_error_or_subsequent_antibot_refusal(self):
        for seq, expected_exc, expected_calls, expected_sleeps in (
            (
                [urllib.error.HTTPError('https://game.gtimg.cn/', 502, 'Bad Gateway', None, io.BytesIO(b'bad gateway'))],
                urllib.error.HTTPError,
                1,
                [],
            ),
            (
                [
                    urllib.error.URLError(ssl.SSLError('The handshake operation timed out')),
                    urllib.error.HTTPError('https://game.gtimg.cn/', 429, 'Too Many Requests', None, io.BytesIO(b'limit')),
                ],
                SystemExit,
                2,
                [2],
            ),
        ):
            with self.subTest(expected_exc=expected_exc.__name__):
                self.fresh()
                spec = importlib.util.spec_from_file_location(
                    'isolated_build_data_no_retry', self.root / 'scripts/build_data.py')
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                mod.ROOT = self.root
                self.urlopen.side_effect = seq
                sleeps = []
                with self.assertRaises(expected_exc):
                    mod.fetch_raw(sleep=sleeps.append)
                self.assertEqual(self.urlopen.call_count, expected_calls)
                self.assertEqual(sleeps, expected_sleeps)
                today = datetime.date.today().strftime('%Y%m%d')
                self.assertFalse((self.root / f'research/raw-{today}').exists())
                self.assertEqual(list((self.root / 'research').glob('raw-*.tmp-*')), [])

    def test_keep_old_value_for_every_required_section(self):
        self.fresh(err=urllib.error.URLError('timed out'))
        self.old()
        data = self.build_data()
        for section in SECTIONS:
            self.assertTrue(data[section][0]['img'])
            if section in ('heroes', 'lords'):
                self.assertTrue(data[section][0]['art'])

    def test_whitespace_old_image_is_rejected_without_overwriting_old_file(self):
        self.fresh(err=urllib.error.URLError('timed out'))
        before = self.old(img='   ')

        with self.assertRaises(SystemExit) as cm:
            self.build_data()

        self.assertNotIn(cm.exception.code, (None, 0))
        self.assertIn('heroes 1 英雄1 img', str(cm.exception.code))
        self.assertEqual(self.out.read_bytes(), before)

    def test_missing_required_image_never_overwrites_old_file(self):
        self.fresh(payloads={
            **endpoints(),
            8: [{'id': 44, 'name': '新天赋甲', 'quality': 1, 'desc': '天赋'}],
        })
        before = self.old()
        old_data = json.loads(before)
        old_data['talents'][0]['id'] = 4
        self.out.write_text(json.dumps(old_data), encoding='utf-8')
        before = self.out.read_bytes()
        self.assertFails(before)

    def test_403_429_stop(self):
        for code in (403, 429):
            with self.subTest(code=code):
                self.fresh(err=urllib.error.HTTPError(T_URL, code, 'blocked', None, io.BytesIO(b'blocked')))
                before = self.old()
                self.assertFails(before)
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
    """Exercise cards.json validation and image handoff without importing Pillow."""

    @classmethod
    def setUpClass(cls):
        cls.m = importlib.import_module('build_assets_v5')

    def cards(self):
        with mock.patch.object(self.m, 'ROOT', self.root), mock.patch.object(self.m, 'DIST', self.root / 'site/dist'), \
                mock.patch.dict(sys.modules, {'PIL': None}):
            self.m.cards()
        return [(x['img'], x['art']) for x in json.loads(self.out.read_text(encoding='utf-8'))['heroes']]

    def test_empty_path_raises(self):
        self.fresh()
        before = self.old(img='', art=OLD[1])
        with self.assertRaises(ValueError):
            self.cards()
        self.assertEqual(self.out.read_bytes(), before)

    def test_handoff(self):
        """Cached PNG paths map to same-hash webps; old webp paths remain unchanged."""
        self.fresh(heroes=two_heroes(), err=urllib.error.URLError('timed out'))
        self.webps(T_URL, A_URL)
        before = json.loads(self.old(*OLD))
        before['heroes'].append({'id': 2, 'img': OLD[0], 'art': OLD[1]})
        self.out.write_text(json.dumps(before), encoding='utf-8')
        self.build_data()
        self.assertEqual(self.cards(), [(f'assets/c/{h(T_URL)}.webp', f'assets/c/{h(A_URL)}.webp'), OLD])


if __name__ == '__main__':
    unittest.main()
