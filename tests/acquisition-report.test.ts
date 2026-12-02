import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations } from '../scripts/lib/migrations';
import {
  acquisitionReport,
  parseReportInput,
} from '../scripts/lib/acquisition-report';

let engine: PGlite;
const ids = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555',
];

beforeAll(async () => {
  engine = new PGlite();
  await engine.waitReady;
  await engine.exec('CREATE ROLE anon;CREATE ROLE authenticated;');
  await applyMigrations(engine);
  await engine.exec(`CREATE SCHEMA auth;CREATE TABLE auth.users(
    id uuid PRIMARY KEY, email text, created_at timestamptz NOT NULL,
    email_confirmed_at timestamptz, deleted_at timestamptz, raw_user_meta_data jsonb)`);
  const meta = (channel: string) =>
    JSON.stringify({
      acquisition: { channel, referrerHost: null, landingPath: '/' },
    });
  await engine.query(
    `INSERT INTO auth.users(id,email,created_at,email_confirmed_at,deleted_at,raw_user_meta_data) VALUES
     ($1,'a@example.test',now(),now(),NULL,$6),
     ($2,'b@example.test',now(),NULL,NULL,$6),
     ($3,'c@example.test',now(),now(),NULL,$7),
     ($4,'d@example.test',now()-interval '400 days',now(),NULL,$6),
     ($5,'e@example.test',now(),now(),now(),$6)`,
    [...ids, meta('friends'), '{"acquisition":{"channel":"x; DROP TABLE"}}'],
  );
  await engine.query('INSERT INTO ff_users(id) VALUES($1),($2)', [
    ids[0],
    ids[2],
  ]);
  await engine.query(
    "INSERT INTO ff_consents(id,user_id,policy_version,consent_type) VALUES(gen_random_uuid(),$1,'v1','adult')",
    [ids[0]],
  );
  await engine.query(
    "INSERT INTO aw_service_admissions(user_id,revision,state) VALUES($1,1,'active')",
    [ids[0]],
  );
});
afterAll(() => engine.close());

describe('sign-up funnel report', () => {
  it('counts each step by channel, with counts only', async () => {
    const report = await acquisitionReport(
      { query: (sql, values) => engine.query(sql, values) },
      { days: 56 },
    );
    const friends = report.funnel.find((row) => row.channel === 'friends')!;
    expect(friends).toMatchObject({
      signedUp: 2,
      confirmed: 1,
      consented: 1,
      admitted: 1,
      firstChapter: 0,
      secondChapter: 0,
    });
    // A crafted label is not echoed; deleted and out-of-window accounts are out.
    expect(report.funnel.map((row) => row.channel).sort()).toEqual([
      'friends',
      'unknown',
    ]);
    expect(report.totals.signedUp).toBe(3);
    expect(JSON.stringify(report)).not.toMatch(/example\.test|1111/);
  });

  it('accepts only a sane window', () => {
    expect(parseReportInput('')).toEqual({ days: 56 });
    expect(parseReportInput('{"days":7}')).toEqual({ days: 7 });
    expect(() => parseReportInput('{"days":0}')).toThrow();
    expect(() => parseReportInput('{"days":"7"}')).toThrow();
  });
});
