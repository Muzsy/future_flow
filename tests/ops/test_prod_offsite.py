"""Plan 055 F2a: pure parts of the offsite copy and restore check."""
import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location(
    'prod_offsite', Path(__file__).resolve().parents[2] / 'scripts/prod/offsite.py')
offsite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(offsite)


class OffsiteTests(unittest.TestCase):
    def test_readiness_waits_for_the_final_tcp_server(self):
        calls = []
        answers = iter([1, 0])  # the init window says no on TCP, then the real start

        def fake(args, **kwargs):
            calls.append(args)
            code = next(answers) if 'pg_isready' in args else 0
            return mock.Mock(returncode=code)

        with mock.patch.object(offsite.subprocess, 'run', side_effect=fake):
            offsite.wait_until_ready('box')
        probes = [c for c in calls if 'pg_isready' in c]
        self.assertEqual(len(probes), 2)
        self.assertTrue(all(c[-2:] == ['-h', '127.0.0.1'] for c in probes))

    def test_readiness_gives_up(self):
        with mock.patch.object(offsite.subprocess, 'run', return_value=mock.Mock(returncode=2)):
            with self.assertRaises(TimeoutError):
                offsite.wait_until_ready('box', attempts=3)

    def test_only_new_backup_directories_are_copied(self):
        remote = ['20261201T031500Z-aaaaaaaa', '20261202T031500Z-bbbbbbbb', 'junk', '../etc']
        self.assertEqual(offsite.to_copy(remote, {'20261201T031500Z-aaaaaaaa'}),
                         ['20261202T031500Z-bbbbbbbb'])

    def test_local_copies_are_kept_fourteen_days_and_the_newest_always(self):
        now = dt.datetime(2026, 12, 20, tzinfo=dt.timezone.utc)
        names = ['20261201T031500Z-aaaaaaaa', '20261210T031500Z-bbbbbbbb']
        self.assertEqual(offsite.local_expired(names, now), ['20261201T031500Z-aaaaaaaa'])
        self.assertEqual(offsite.local_expired(['20261101T031500Z-aaaaaaaa'], now), [])

    def test_a_copy_must_match_its_manifest(self):
        with tempfile.TemporaryDirectory() as tmp:
            run = '20261201T031500Z-aaaaaaaa'
            d = Path(tmp) / run
            d.mkdir()
            data = b'encrypted'
            (d / 'application.dump.age').write_bytes(data)
            manifest = {'schemaVersion': 'alterward-prod-backup-1', 'runId': run,
                        'encryptedFiles': {'application.dump.age': {
                            'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)}}}
            (d / 'manifest.json').write_text(json.dumps(manifest))
            self.assertEqual(offsite.verify_copy(d)['runId'], run)
            (d / 'application.dump.age').write_bytes(b'tampered!')
            with self.assertRaises(ValueError):
                offsite.verify_copy(d)


if __name__ == '__main__':
    unittest.main()
