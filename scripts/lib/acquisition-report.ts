// Aggregate sign-up funnel by arrival channel and sign-up week. Read-only.
// Output carries counts only: no e-mail addresses, account identifiers,
// referring hosts or story content leave the database.
type Queryable = {
  query: (
    sql: string,
    values?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
};

export const FUNNEL_STEPS = [
  'signedUp',
  'confirmed',
  'consented',
  'admitted',
  'firstChapter',
  'secondChapter',
  'returnedLaterDay',
] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export type FunnelRow = { week: string; channel: string } & Record<
  FunnelStep,
  number
>;

export function parseReportInput(raw: string): { days: number } {
  const value = raw.trim() ? (JSON.parse(raw) as { days?: unknown }) : {};
  const days = value.days ?? 56;
  if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 730)
    throw Error('days must be an integer between 1 and 730');
  return { days: days as number };
}

// The channel label is re-validated here; anything else is "unknown", so a
// crafted sign-up metadata value cannot inject text into the report.
export const ACQUISITION_REPORT_SQL = `
WITH u AS (
  SELECT id,
    created_at,
    email_confirmed_at IS NOT NULL AS confirmed,
    CASE WHEN raw_user_meta_data #>> '{acquisition,channel}' ~ '^[a-z0-9][a-z0-9-]{0,39}$'
         THEN raw_user_meta_data #>> '{acquisition,channel}' ELSE 'unknown' END AS channel
  FROM auth.users
  WHERE deleted_at IS NULL AND created_at >= now() - make_interval(days => $1::int)
), steps AS (
  SELECT u.id, u.channel,
    to_char(date_trunc('week', u.created_at), 'IYYY-"W"IW') AS week,
    u.confirmed,
    EXISTS (SELECT 1 FROM ff_consents c WHERE c.user_id = u.id) AS consented,
    EXISTS (SELECT 1 FROM aw_service_admissions a WHERE a.user_id = u.id AND a.state = 'active') AS admitted,
    EXISTS (SELECT 1 FROM aw_metrics m WHERE m.user_id = u.id AND m.kind = 'first_period_completed') AS first_chapter,
    EXISTS (SELECT 1 FROM aw_metrics m WHERE m.user_id = u.id AND m.kind = 'continuation_completed') AS second_chapter,
    EXISTS (SELECT 1 FROM aw_activity_sessions s WHERE s.user_id = u.id
            AND s.started_at::date > u.created_at::date) AS returned
  FROM u
)
SELECT week, channel,
  count(*)::int AS signed_up,
  count(*) FILTER (WHERE confirmed)::int AS confirmed,
  count(*) FILTER (WHERE consented)::int AS consented,
  count(*) FILTER (WHERE admitted)::int AS admitted,
  count(*) FILTER (WHERE first_chapter)::int AS first_chapter,
  count(*) FILTER (WHERE second_chapter)::int AS second_chapter,
  count(*) FILTER (WHERE returned)::int AS returned_later_day
FROM steps
GROUP BY week, channel
ORDER BY week DESC, signed_up DESC, channel`;

export async function acquisitionReport(
  client: Queryable,
  { days }: { days: number },
) {
  const { rows } = await client.query(ACQUISITION_REPORT_SQL, [days]);
  const funnel: FunnelRow[] = rows.map((row) => ({
    week: String(row.week),
    channel: String(row.channel),
    signedUp: Number(row.signed_up),
    confirmed: Number(row.confirmed),
    consented: Number(row.consented),
    admitted: Number(row.admitted),
    firstChapter: Number(row.first_chapter),
    secondChapter: Number(row.second_chapter),
    returnedLaterDay: Number(row.returned_later_day),
  }));
  const totals = Object.fromEntries(
    FUNNEL_STEPS.map((step) => [
      step,
      funnel.reduce((sum, row) => sum + row[step], 0),
    ]),
  ) as Record<FunnelStep, number>;
  return {
    version: 'alterward-acquisition-report-1',
    days,
    generatedAt: new Date().toISOString(),
    totals,
    funnel,
    definition:
      'Accounts created in the window, by ISO week of sign-up and first-touch arrival channel recorded at sign-up (unknown = no label, e.g. accounts created before 2026-12-02). confirmed = e-mail confirmed; consented = 18+/terms consent stored; admitted = active service admission; firstChapter / secondChapter = first period / a continuation completed; returnedLaterDay = an activity session on a later calendar day than sign-up. Counts only.',
  };
}
