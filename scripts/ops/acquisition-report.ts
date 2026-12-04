// Owner's weekly sign-up funnel report. Runs in a one-off container of the api
// image (scripts/prod/funnel.py), over the same pinned-TLS database connection
// as the service probe. Read-only; prints one JSON line with counts only.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TLSSocket } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { acquisitionReport, parseReportInput } from '../lib/acquisition-report';

async function main() {
  const input = parseReportInput(readFileSync(0, 'utf8'));
  if (!process.env.DATABASE_SSL_CA_FILE || !process.env.DATABASE_URL)
    throw Error('Pinned TLS database required');
  const { Client } = createRequire(resolve('packages/database/package.json'))(
    'pg',
  );
  const ca = readFileSync(process.env.DATABASE_SSL_CA_FILE, 'utf8');
  const host = new URL(process.env.DATABASE_URL).hostname;
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true, ca },
    connectionTimeoutMillis: 10000,
  });
  const watchdog = setTimeout(() => process.exit(1), 120000);
  watchdog.unref();
  try {
    await client.connect();
    const socket = client.connection.stream;
    if (
      !(socket instanceof TLSSocket) ||
      !socket.encrypted ||
      socket.authorized !== true ||
      !new X509Certificate(socket.getPeerCertificate().raw).checkHost(host)
    )
      throw Error('TLS identity mismatch');
    await client.query('BEGIN READ ONLY');
    const report = await acquisitionReport(client, input);
    await client.query('ROLLBACK');
    console.log(JSON.stringify(report));
  } finally {
    clearTimeout(watchdog);
    await client.end();
  }
}
main().catch((error: unknown) => {
  console.error(
    'ALTERWARD_REPORT_FAILURE ' +
      (error instanceof Error ? error.message.slice(0, 200) : 'unknown'),
  );
  process.exitCode = 1;
});
