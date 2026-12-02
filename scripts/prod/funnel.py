"""Weekly sign-up funnel report on the new production host. Read-only.

    python3 -I scripts/prod/funnel.py [--days 56] [--json]

Runs scripts/ops/acquisition-report.ts in a one-off container of the api image
over the same verify-full TLS database connection as the service probe, in a
READ ONLY transaction. The output has counts only: accounts created in the
window by ISO week and arrival channel, and how many of them confirmed their
e-mail, consented, were admitted, finished a first and a second chapter, and
came back on a later day. No e-mail addresses or account identifiers.
"""
import argparse
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location('prod_release', Path(__file__).with_name('release.py'))
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)

ROOT = release.ROOT
APP = Path(os.environ.get('ALTERWARD_APP', ROOT / 'app'))
REPORT = ['node', '--import', 'tsx', 'scripts/ops/acquisition-report.ts']
STEPS = [
    ('signedUp', 'signed up'),
    ('confirmed', 'confirmed'),
    ('consented', 'consented'),
    ('admitted', 'admitted'),
    ('firstChapter', '1st chapter'),
    ('secondChapter', '2nd chapter'),
    ('returnedLaterDay', 'came back'),
]


def run_report(days, timeout=180):
    out = subprocess.run(
        ['docker', 'compose', '-f', str(release.COMPOSE), '--env-file', str(release.ENV_FILE), 'run', '--rm',
         '--no-deps', '-T', '--entrypoint', REPORT[0], 'api', *REPORT[1:]],
        input=json.dumps({'days': days}), capture_output=True, text=True, timeout=timeout, cwd=APP)
    lines = [line for line in out.stdout.splitlines() if line.startswith('{')]
    if out.returncode or not lines:
        marker = next((line for line in out.stderr.splitlines() if 'ALTERWARD_REPORT_FAILURE' in line), '')
        raise RuntimeError('Funnel report failed' + (': ' + marker[:200] if marker else ''))
    return json.loads(lines[-1])


def table(report):
    head = ['week', 'channel'] + [label for _, label in STEPS]
    rows = [[row['week'], row['channel']] + [str(row[key]) for key, _ in STEPS] for row in report['funnel']]
    rows.append(['total', ''] + [str(report['totals'][key]) for key, _ in STEPS])
    widths = [max(len(r[i]) for r in [head] + rows) for i in range(len(head))]
    lines = ['  '.join(cell.ljust(widths[i]) for i, cell in enumerate(r)).rstrip() for r in [head] + rows]
    return '\n'.join([f"Sign-up funnel, last {report['days']} days (accounts created in the window)", *lines])


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('--days', type=int, default=56)
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)
    if not 1 <= args.days <= 730:
        print(json.dumps({'ok': False, 'error': 'Refusal', 'message': 'days must be between 1 and 730'}))
        return 1
    try:
        report = run_report(args.days)
    except Exception as error:
        print(json.dumps({'ok': False, 'error': type(error).__name__, 'message': str(error)[:200]}))
        return 1
    print(json.dumps(report) if args.json else table(report))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
