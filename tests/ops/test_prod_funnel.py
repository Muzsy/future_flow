"""Owner's sign-up funnel report (no Docker, no database)."""
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import unittest
from contextlib import redirect_stdout
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('prod_funnel', ROOT / 'scripts/prod/funnel.py')
funnel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(funnel)

ROW = {'week': '2026-W49', 'channel': 'friends', 'signedUp': 4, 'confirmed': 3, 'consented': 3,
       'admitted': 3, 'firstChapter': 2, 'secondChapter': 1, 'returnedLaterDay': 1}
REPORT = {'version': 'alterward-acquisition-report-1', 'days': 56, 'funnel': [ROW],
          'totals': {k: v for k, v in ROW.items() if k not in ('week', 'channel')}}


class FunnelTest(unittest.TestCase):
    def test_runs_the_read_only_report_in_a_one_off_api_container(self):
        done = subprocess.CompletedProcess([], 0, stdout='noise\n' + json.dumps(REPORT) + '\n', stderr='')
        with mock.patch.object(funnel.subprocess, 'run', return_value=done) as run:
            self.assertEqual(funnel.run_report(14), REPORT)
        command = run.call_args.args[0]
        self.assertEqual(command[command.index('--entrypoint') + 1], 'node')
        self.assertIn('scripts/ops/acquisition-report.ts', command)
        self.assertIn('--no-deps', command)
        self.assertEqual(json.loads(run.call_args.kwargs['input']), {'days': 14})

    def test_a_failed_report_names_only_the_marker(self):
        failed = subprocess.CompletedProcess([], 1, stdout='', stderr='x\nALTERWARD_REPORT_FAILURE boom\n')
        with mock.patch.object(funnel.subprocess, 'run', return_value=failed):
            with self.assertRaisesRegex(RuntimeError, 'ALTERWARD_REPORT_FAILURE boom'):
                funnel.run_report(56)

    def test_table_lists_every_step_and_a_total(self):
        text = funnel.table(REPORT)
        self.assertIn('2nd chapter', text)
        self.assertIn('friends', text)
        self.assertRegex(text.splitlines()[-1], r'^total\s+4\s+3\s+3\s+3\s+2\s+1\s+1$')

    def test_refuses_an_out_of_range_window(self):
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(funnel.main(['--days', '0']), 1)
        self.assertEqual(json.loads(out.getvalue())['error'], 'Refusal')


if __name__ == '__main__':
    unittest.main()
