import io
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))

from antibot import AntiBotError, is_antibot_text, read_url
from art_batch import fetch_bounded


class Response:
    def __init__(self, body, status=200):
        self.body = body
        self.status = status
        self.closed = False

    def read(self):
        return self.body

    def getcode(self):
        return self.status

    def close(self):
        self.closed = True


class AntiBotTests(unittest.TestCase):
    def test_recognizes_known_refusal_text(self):
        for text in ('系统异常', '请求参数异常', '42000', '访问过于频繁', 'Too many requests'):
            with self.subTest(text=text):
                self.assertTrue(is_antibot_text(text))

    def test_http_403_429_and_42000_abort(self):
        for code in (403, 429, 42000):
            with self.subTest(code=code):
                with self.assertRaises(AntiBotError):
                    read_url('https://example.invalid/', 1, opener=mock.Mock(side_effect=urllib.error.HTTPError(
                        'https://example.invalid/', code, 'blocked', None, io.BytesIO(b'blocked'))))

    def test_non_error_http_status_with_refusal_body_is_classified(self):
        for status in (200, 403, 429):
            with self.subTest(status=status):
                response = Response(b'{"success":false,"message":"42000"}', status=status)
                with self.assertRaises(AntiBotError):
                    read_url('https://example.invalid/', 1, opener=mock.Mock(return_value=response))
                self.assertTrue(response.closed)

    def test_http_200_challenge_body_aborts_and_closes_response(self):
        response = Response('系统异常，请联系站长')
        with self.assertRaises(AntiBotError):
            read_url('https://example.invalid/', 1, opener=mock.Mock(return_value=response))
        self.assertTrue(response.closed)

    def test_http_200_valid_body_is_returned_and_closed(self):
        response = Response(b'RIFF-data')
        self.assertEqual(read_url('https://example.invalid/', 1, opener=mock.Mock(return_value=response)), b'RIFF-data')
        self.assertTrue(response.closed)

    def test_non_refusal_http_error_is_preserved(self):
        error = urllib.error.HTTPError('https://example.invalid/', 404, 'Not Found', None, io.BytesIO(b'not found'))
        with self.assertRaises(urllib.error.HTTPError) as caught:
            read_url('https://example.invalid/', 1, opener=mock.Mock(side_effect=error))
        self.assertEqual(caught.exception.code, 404)

    def test_art_batch_does_not_refill_after_refusal(self):
        calls = []

        def fetch(job):
            calls.append(job)
            if job == 1:
                raise AntiBotError('blocked')
            return job, None

        with self.assertRaises(AntiBotError):
            fetch_bounded(range(5), fetch, max_workers=1)
        self.assertEqual(calls, [0, 1])

    def test_art_batch_keeps_non_refusal_failures_for_existing_fallback(self):
        calls = []

        def fetch(job):
            calls.append(job)
            return job, 'not found' if job == 1 else None

        self.assertEqual(fetch_bounded(range(3), fetch, max_workers=1), [(0, None), (1, 'not found'), (2, None)])
        self.assertEqual(calls, [0, 1, 2])


if __name__ == '__main__':
    unittest.main()
