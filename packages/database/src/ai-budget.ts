import { randomUUID } from 'node:crypto';
import {
  DomainError,
  serviceAccessEnforcementFromEnv,
} from '@future-flow/core';
import type { Database } from './index';
import { lifeRow } from './lives';
import {
  closedBetaConfigFromEnv,
  validateClosedBetaConfig,
  assertClosedBetaAdmission,
} from './closed-beta';

// Standard short-context ceilings, including cache writes. Checked 2026-11-03:
// https://developers.openai.com/api/docs/pricing
export const applicationModelPrices: Record<
  string,
  { inputCeiling: number; output: number }
> = {
  'gpt-6.1-sol': { inputCeiling: 2.5, output: 10 },
  'gpt-6.2-sol': { inputCeiling: 2.5, output: 10 },
  'gpt-6-luna': { inputCeiling: 0.125, output: 0.5 },
  // Standard global, up to 5m cache writes; the Claude transport rejects 1h usage.
  // https://platform.claude.com/docs/en/models/sonnet-5-5/overview
  'claude-sonnet-5-5': { inputCeiling: 2.5, output: 10 },
  // Explicit bounded editorial audits; no automatic model fallback.
  // Standard Haiku 4.5, including 5m cache writes, checked 2026-11-03:
  // https://platform.claude.com/docs/en/about-claude/pricing
  'claude-haiku-4-5-20251001': { inputCeiling: 1.25, output: 5 },
};
type Usage = { input_tokens: number; output_tokens: number };
// Default alert lines as fractions of the effective limit (owner decision D3
// pending: they only matter once a positive limit is configured).
export const SERVICE_USD_ALERT_THRESHOLDS: readonly number[] = [0.5, 0.8];
export type ServiceUsdAlert = {
  scope: 'project' | 'user';
  threshold: number;
  limitMicro: number;
  accountedMicro: number;
  window: { startsAt: string; endsAt: string };
};
export type ApplicationAiBudgetConfig = {
  provider?: 'openai' | 'anthropic';
  projectUsd: number;
  userUsd: number;
  initialProjectSpentUsd?: number;
  // A fixed, explicitly approved period. It never rolls over automatically.
  window?: { startsAt: string; endsAt: string };
  closedBetaUserIds?: string[];
  // Service profile: project, per-user and period limits that do not depend on
  // the closed-beta list, its 10/3.34 USD caps or its 30-day period. Zero limits
  // spend nothing; a positive limit without a fixed period is a configuration
  // error. Alerts fire when a reservation crosses a threshold of a limit.
  serviceProfile?: true;
  // Plan 054 continuous operation (owner decision 2026-11-22): in 'monitor'
  // mode the service profile never stops a generation for a USD total or a
  // date. Spending is accounted per UTC calendar month; projectUsd/userUsd are
  // monthly reference amounts whose thresholds (and 1x, 2x, 3x) raise alerts.
  // Entitlements (paid chapters, the free first chapter, admission places, the
  // daily limit) stay the limits; zero still disables generation.
  mode?: 'monitor';
  alertThresholds?: readonly number[];
  onAlert?: (alert: ServiceUsdAlert) => void;
};
// The UTC calendar month [first day, first day of the next month).
export function monthPeriod(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return invalidBudgetConfig();
  const [y, m] = month.split('-').map(Number) as [number, number];
  return {
    startsAt: new Date(Date.UTC(y, m - 1, 1)).toISOString(),
    endsAt: new Date(Date.UTC(y, m, 1)).toISOString(),
  };
}
function invalidBudgetConfig(): never {
  throw new DomainError(
    'AI_BUDGET_CONFIG',
    'Invalid budget configuration.',
    503,
  );
}
// A protected deployment precedes tester selection. Its worker can start with
// no spending period only when nobody is admitted and every allowance is zero.
function inactiveClosedBeta(config: ApplicationAiBudgetConfig) {
  return (
    config.closedBetaUserIds?.length === 0 &&
    config.projectUsd === 0 &&
    config.userUsd === 0 &&
    (config.initialProjectSpentUsd ?? 0) === 0
  );
}
// Strictly ascending fractions in (0,1), at most four; absent means the default.
function alertThresholds(raw: readonly number[] | undefined) {
  const list = raw ?? SERVICE_USD_ALERT_THRESHOLDS;
  if (
    !Array.isArray(list) ||
    list.length > 4 ||
    list.some(
      (t, i) =>
        typeof t !== 'number' ||
        !Number.isFinite(t) ||
        t <= 0 ||
        t >= 1 ||
        (i > 0 && t <= list[i - 1]!),
    )
  )
    return invalidBudgetConfig();
  return [...list];
}
// A service-profile budget must be bounded in time as soon as it can spend.
function assertServiceProfileBounded(config: ApplicationAiBudgetConfig) {
  if (config.mode !== undefined) {
    // Monitor mode has no fixed period and needs positive reference amounts.
    if (
      config.mode !== 'monitor' ||
      config.serviceProfile !== true ||
      config.window ||
      !(config.projectUsd > 0 && config.userUsd > 0) ||
      config.userUsd > config.projectUsd
    )
      invalidBudgetConfig();
    return;
  }
  if ((config.projectUsd > 0 || config.userUsd > 0) && !config.window)
    invalidBudgetConfig();
}
function budgetWindow(window: ApplicationAiBudgetConfig['window']) {
  if (!window) return undefined;
  const timestamps = [window.startsAt, window.endsAt].map((value) => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))
      invalidBudgetConfig();
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return invalidBudgetConfig();
    const canonical = date.toISOString();
    if (canonical !== value.replace(/Z$/, value.includes('.') ? 'Z' : '.000Z'))
      invalidBudgetConfig();
    return canonical;
  });
  const startsAt = timestamps[0]!,
    endsAt = timestamps[1]!;
  const duration = Date.parse(endsAt) - Date.parse(startsAt);
  if (duration <= 0 || duration > 366 * 24 * 60 * 60 * 1000)
    return invalidBudgetConfig();
  return { startsAt, endsAt };
}
// Owner decision 2026-10-19: closed narrative beta of three testers within a
// 10 USD project allowance. Claude audit allowances keep their 1/0.5 USD caps.
export const CLOSED_BETA_MAX_PROJECT_USD = 10;
export const CLOSED_BETA_MAX_USER_USD = 3.34;
const closedBetaCaps = (provider: 'openai' | 'anthropic') =>
  provider === 'anthropic'
    ? { projectUsd: 1, userUsd: 0.5 }
    : {
        projectUsd: CLOSED_BETA_MAX_PROJECT_USD,
        userUsd: CLOSED_BETA_MAX_USER_USD,
      };
// Creative narrative jobs may need the reviewed larger envelope. The runtime
// default stays 100,000 bytes; a server value outside the bound is refused.
export function fictionMaxRequestBytesFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.AI_FICTION_MAX_REQUEST_BYTES ?? '100000';
  const value = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < 100000 || value > 196608)
    return invalidBudgetConfig();
  return value;
}
export function applicationAiBudgetConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  provider: 'openai' | 'anthropic' = 'openai',
): ApplicationAiBudgetConfig {
  const required = env.AI_BUDGET_WINDOW_REQUIRED ?? 'false';
  if (!['true', 'false'].includes(required)) return invalidBudgetConfig();
  const startsAt = env.AI_BUDGET_WINDOW_START?.trim() ?? '',
    endsAt = env.AI_BUDGET_WINDOW_END?.trim() ?? '';
  if (Boolean(startsAt) !== Boolean(endsAt)) return invalidBudgetConfig();
  const config: ApplicationAiBudgetConfig = {
    ...(provider === 'anthropic' ? { provider } : {}),
    projectUsd: Number(
      provider === 'anthropic'
        ? (env.CLAUDE_PRODUCTION_BUDGET_USD ?? 0)
        : (env.AI_PROJECT_BUDGET_USD ?? 0),
    ),
    userUsd: Number(env.AI_USER_BUDGET_USD ?? 0),
    initialProjectSpentUsd:
      provider === 'anthropic'
        ? 0
        : Number(env.AI_PROJECT_INITIAL_SPENT_USD ?? 0),
    ...(startsAt ? { window: budgetWindow({ startsAt, endsAt }) } : {}),
  };
  if (
    (required === 'true' || provider === 'anthropic') &&
    config.projectUsd > 0 &&
    config.userUsd > 0 &&
    !config.window
  )
    return invalidBudgetConfig();
  for (const value of [
    config.projectUsd,
    config.userUsd,
    config.initialProjectSpentUsd ?? 0,
  ])
    if (!Number.isFinite(value) || value < 0 || value > 100000)
      return invalidBudgetConfig();
  // The service profile has its own budget contract. The closed-beta list stays
  // only a chapter-exemption source (billing.ts) and neither caps nor admits
  // spending here; the 30-day period and 10/3.34 USD caps belong to the old beta.
  // In the service profile AI_BUDGET_WINDOW_REQUIRED=false selects monitor
  // mode (no fixed period; the key already passes through Compose). A period
  // set next to it is a configuration error, never silently ignored.
  if (
    serviceAccessEnforcementFromEnv(env) &&
    provider === 'openai' &&
    // Explicitly set: a missing flag keeps the enforced, windowed profile.
    env.AI_BUDGET_WINDOW_REQUIRED === 'false'
  ) {
    if (startsAt) return invalidBudgetConfig();
    config.serviceProfile = true;
    config.mode = 'monitor';
    assertServiceProfileBounded(config);
    return config;
  }
  if (serviceAccessEnforcementFromEnv(env)) {
    config.serviceProfile = true;
    assertServiceProfileBounded(config);
    return config;
  }
  const beta = closedBetaConfigFromEnv(env);
  if (beta.enabled) {
    config.closedBetaUserIds = beta.userIds;
    if (
      config.projectUsd > closedBetaCaps(provider).projectUsd ||
      config.userUsd > closedBetaCaps(provider).userUsd
    )
      return invalidBudgetConfig();
    if (
      config.window
        ? Date.parse(config.window.endsAt) -
            Date.parse(config.window.startsAt) !==
          30 * 86400000
        : !inactiveClosedBeta(config)
    )
      return invalidBudgetConfig();
  }
  return config;
}
export class DatabaseAiBudget {
  private readonly projectKey: string;
  private readonly userKey: string;
  // Monitor mode adds 1x, 2x and 3x of the monthly reference to the alert lines.
  private readonly monitorLines: readonly number[];
  private readonly config: ApplicationAiBudgetConfig;
  private readonly thresholds: readonly number[];
  constructor(
    private readonly db: Database,
    private readonly userId: string,
    private readonly jobId: string,
    config: ApplicationAiBudgetConfig,
    private readonly lifeJobLeaseToken?: string,
    // Explicit reviewed dev callers may admit a larger fully priced envelope.
    // Runtime/env callers retain the 100,000-byte default.
    private readonly maxRequestBytes = 100000,
  ) {
    if (
      !Number.isSafeInteger(maxRequestBytes) ||
      maxRequestBytes < 100000 ||
      maxRequestBytes > 196608
    )
      invalidBudgetConfig();
    this.config = { ...config, window: budgetWindow(config.window) };
    if (config.serviceProfile !== undefined) {
      if (
        config.serviceProfile !== true ||
        config.closedBetaUserIds !== undefined
      )
        invalidBudgetConfig();
      assertServiceProfileBounded(this.config);
    } else if (
      config.alertThresholds !== undefined ||
      config.onAlert !== undefined
    )
      invalidBudgetConfig();
    this.thresholds = config.serviceProfile
      ? alertThresholds(config.alertThresholds)
      : [];
    this.monitorLines =
      this.config.mode === 'monitor' ? [...this.thresholds, 1, 2, 3] : [];
    if (config.closedBetaUserIds !== undefined) {
      this.config.closedBetaUserIds = validateClosedBetaConfig({
        enabled: true,
        userIds: config.closedBetaUserIds,
      }).userIds;
      if (
        config.projectUsd >
          closedBetaCaps(config.provider ?? 'openai').projectUsd ||
        config.userUsd > closedBetaCaps(config.provider ?? 'openai').userUsd ||
        (this.config.window
          ? Date.parse(this.config.window.endsAt) -
              Date.parse(this.config.window.startsAt) !==
            30 * 86400000
          : !inactiveClosedBeta(this.config))
      )
        invalidBudgetConfig();
    }
    if (
      config.provider !== undefined &&
      !['openai', 'anthropic'].includes(config.provider)
    )
      invalidBudgetConfig();
    if (
      config.provider === 'anthropic' &&
      !this.config.window &&
      !inactiveClosedBeta(this.config)
    )
      invalidBudgetConfig();
    const window = this.config.window;
    this.projectKey = window
      ? `project:${config.provider === 'anthropic' ? 'anthropic:' : ''}window:${window.startsAt}:${window.endsAt}`
      : 'project';
    this.userKey = window
      ? `user:${userId}:window:${window.startsAt}:${window.endsAt}`
      : `user:${userId}`;
    for (const value of [
      config.projectUsd,
      config.userUsd,
      config.initialProjectSpentUsd ?? 0,
    ])
      if (!Number.isFinite(value) || value < 0 || value > 100000)
        throw new DomainError(
          'AI_BUDGET_CONFIG',
          'Invalid budget configuration.',
          503,
        );
  }
  async reserve(raw: unknown): Promise<string> {
    if (this.config.closedBetaUserIds !== undefined)
      assertClosedBetaAdmission(
        { enabled: true, userIds: this.config.closedBetaUserIds },
        this.userId,
      );
    // Zero disables spending even when the database retains a previously approved limit.
    if (this.config.projectUsd === 0 || this.config.userUsd === 0)
      throw new DomainError(
        'AI_BUDGET_EXCEEDED',
        'AI generation is disabled.',
        503,
      );
    const p = raw as {
      model: string;
      max_output_tokens: number;
      text?: { format?: { name?: string } };
    };
    const rates =
      typeof p.model === 'string' &&
      Object.hasOwn(applicationModelPrices, p.model)
        ? applicationModelPrices[p.model]
        : undefined;
    // Byte count is a conservative bound for this JSON text request, including
    // schemas and an additional protocol margin. Long-context pricing is rejected.
    const inputBound = Buffer.byteLength(JSON.stringify(raw), 'utf8') + 4096;
    if (
      !rates ||
      (p.model.startsWith('claude-') ? 'anthropic' : 'openai') !==
        (this.config.provider ?? 'openai') ||
      inputBound > this.maxRequestBytes ||
      !Number.isInteger(p.max_output_tokens) ||
      p.max_output_tokens < 1 ||
      p.max_output_tokens > 12000
    )
      throw new DomainError(
        'AI_BUDGET_CONFIG',
        'Unpriced model or request outside budget bounds.',
        503,
      );
    const reserved = Math.ceil(
      inputBound * rates.inputCeiling + p.max_output_tokens * rates.output,
    );
    const { id, alerts } = await this.db.transaction(async (tx) => {
      // Monitor mode accounts per UTC calendar month of the database clock.
      let projectKey = this.projectKey,
        userKey = this.userKey,
        period = this.config.window;
      if (this.config.mode === 'monitor') {
        const [clock] = await tx.query<{ month: string }>(
          "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM') AS month",
        );
        period = monthPeriod(String(clock!.month));
        projectKey = `project:month:${clock!.month}`;
        userKey = `user:${this.userId}:month:${clock!.month}`;
      }
      const user = lifeRow(
        await tx.query('SELECT status FROM ff_users WHERE id=$1 FOR UPDATE', [
          this.userId,
        ]),
      );
      if (user.status !== 'active')
        throw new DomainError(
          'ACCOUNT_DELETING',
          'Account is being deleted.',
          403,
        );
      // Personal worker claims are fenced before any budget allocation. Keep
      // user -> job -> project -> user-account lock order with deletion/commit.
      if (this.lifeJobLeaseToken !== undefined) {
        const [job] = await tx.query(
          "SELECT id FROM aw_jobs WHERE id=$1 AND user_id=$2 AND lease_token=$3 AND status='running' AND lease_until>clock_timestamp() FOR UPDATE",
          [this.jobId, this.userId, this.lifeJobLeaseToken],
        );
        if (!job)
          throw new DomainError(
            'JOB_LEASE_LOST',
            'The job lease is no longer valid.',
            409,
          );
      }
      await tx.query(
        'INSERT INTO aw_budget_accounts(id,limit_micro,accounted_micro) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [
          projectKey,
          Math.floor(this.config.projectUsd * 1e6),
          Math.ceil((this.config.initialProjectSpentUsd ?? 0) * 1e6),
        ],
      );
      await tx.query(
        'INSERT INTO aw_budget_accounts(id,user_id,limit_micro,accounted_micro) VALUES($1,$2,$3,0) ON CONFLICT DO NOTHING',
        [userKey, this.userId, Math.floor(this.config.userUsd * 1e6)],
      );
      const project = lifeRow(
        await tx.query(
          'SELECT limit_micro,accounted_micro FROM aw_budget_accounts WHERE id=$1 FOR UPDATE',
          [projectKey],
        ),
      );
      const personal = lifeRow(
        await tx.query(
          'SELECT limit_micro,accounted_micro FROM aw_budget_accounts WHERE id=$1 FOR UPDATE',
          [userKey],
        ),
      );
      // Use the database wall clock after the account locks: a request that waited
      // for another worker cannot spend after the approved period has expired.
      if (this.config.window) {
        const [clock] = await tx.query<{ budget_now: Date }>(
          'SELECT clock_timestamp() AS budget_now',
        );
        const now = new Date(clock!.budget_now).getTime();
        if (
          !Number.isFinite(now) ||
          now < Date.parse(this.config.window.startsAt) ||
          now >= Date.parse(this.config.window.endsAt)
        )
          throw new DomainError(
            'AI_BUDGET_WINDOW_CLOSED',
            'The approved AI spending period is not active.',
            503,
          );
      }
      const alerts: ServiceUsdAlert[] = [];
      for (const [scope, account, configured] of [
        ['project', project, this.config.projectUsd],
        ['user', personal, this.config.userUsd],
      ] as const) {
        const limit = Math.min(
            Number(account.limit_micro),
            Math.floor(configured * 1e6),
          ),
          before = Number(account.accounted_micro);
        if (this.config.mode !== 'monitor' && before + reserved > limit)
          throw new DomainError(
            'AI_BUDGET_EXCEEDED',
            'AI budget exhausted.',
            503,
          );
        // Pessimistic: the reservation is the ceiling that is accounted now.
        for (const threshold of this.config.mode === 'monitor'
          ? this.monitorLines
          : this.thresholds) {
          const line = Math.ceil(limit * threshold);
          if (before < line && before + reserved >= line)
            alerts.push({
              scope,
              threshold,
              limitMicro: limit,
              accountedMicro: before + reserved,
              window: period!,
            });
        }
      }
      if (this.lifeJobLeaseToken !== undefined) {
        // Recheck the wall clock after budget locks. Count a processing attempt
        // only on its first funded call; rejected budgets and restarts are free.
        const [job] = await tx.query(
          "UPDATE aw_jobs SET attempt=attempt+CASE WHEN checkpoints->>'fundedLeaseToken'=$3::text THEN 0 ELSE 1 END,checkpoints=checkpoints||jsonb_build_object('fundedLeaseToken',$3::text) WHERE id=$1 AND user_id=$2 AND lease_token=$3 AND status='running' AND lease_until>clock_timestamp() AND (attempt<5 OR checkpoints->>'fundedLeaseToken'=$3::text) RETURNING id",
          [this.jobId, this.userId, this.lifeJobLeaseToken],
        );
        if (!job)
          throw new DomainError(
            'JOB_LEASE_LOST',
            'The job lease or funded attempt is no longer valid.',
            409,
          );
      }
      await tx.query(
        'UPDATE aw_budget_accounts SET accounted_micro=accounted_micro+$2 WHERE id IN ($1,$3)',
        [projectKey, reserved, userKey],
      );
      const id = randomUUID();
      await tx.query(
        "INSERT INTO aw_budget_reservations(id,user_id,project_key,user_key,job_id,model,task,reserved_micro,accounted_micro,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,'reserved')",
        [
          id,
          this.userId,
          projectKey,
          userKey,
          this.jobId,
          p.model,
          p.text?.format?.name ?? 'unknown',
          reserved,
        ],
      );
      return { id, alerts };
    });
    // After commit only: a rolled-back reservation raises no alert, and a failing
    // sink never blocks or reverses the (already fail-closed) spending path.
    for (const alert of alerts)
      try {
        this.config.onAlert?.(alert);
      } catch {
        /* alerting must not change the budget decision */
      }
    return id;
  }
  async settle(id: string, usage: Usage | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Consistent project -> user -> reservation lock order prevents settlement
      // racing with reservations from other workers.
      const preview = (
        await tx.query(
          'SELECT project_key,user_key FROM aw_budget_reservations WHERE id=$1',
          [id],
        )
      )[0];
      if (!preview) return;
      await tx.query(
        'SELECT id FROM aw_budget_accounts WHERE id=$1 FOR UPDATE',
        [preview.project_key],
      );
      if (preview.user_key)
        await tx.query(
          'SELECT id FROM aw_budget_accounts WHERE id=$1 FOR UPDATE',
          [preview.user_key],
        );
      const row = lifeRow(
        await tx.query(
          'SELECT * FROM aw_budget_reservations WHERE id=$1 FOR UPDATE',
          [id],
        ),
      );
      if (row.status === 'completed') return;
      if (
        !usage ||
        ![usage.input_tokens, usage.output_tokens].every(
          (n) => Number.isInteger(n) && n >= 0,
        )
      ) {
        await tx.query(
          "UPDATE aw_budget_reservations SET status='unknown',settled_at=now() WHERE id=$1",
          [id],
        );
        return;
      }
      const rates = applicationModelPrices[String(row.model)]!;
      const accounted = Math.ceil(
        usage.input_tokens * rates.inputCeiling +
          usage.output_tokens * rates.output,
      );
      await tx.query(
        'UPDATE aw_budget_accounts SET accounted_micro=accounted_micro+$2 WHERE id IN ($1,$3)',
        [
          row.project_key,
          accounted - Number(row.accounted_micro),
          row.user_key,
        ],
      );
      await tx.query(
        "UPDATE aw_budget_reservations SET status='completed',accounted_micro=$2,input_tokens=$3,output_tokens=$4,settled_at=now() WHERE id=$1",
        [id, accounted, usage.input_tokens, usage.output_tokens],
      );
    });
  }
}

// Read-only view for the operator monitor: usage of the service-profile period
// against its effective limits and which alert lines are already crossed. It
// changes nothing and needs no provider call.
export async function serviceUsdBudgetStatus(
  db: Database,
  config: ApplicationAiBudgetConfig,
) {
  if (config.serviceProfile !== true) return invalidBudgetConfig();
  let window = budgetWindow(config.window),
    projectKey: string,
    userSuffix: string;
  const monitor = config.mode === 'monitor';
  if (monitor) {
    assertServiceProfileBounded(config);
    const [clock] = await db.query<{ month: string }>(
      "SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM') AS month",
    );
    window = monthPeriod(String(clock!.month));
    projectKey = `project:month:${clock!.month}`;
    userSuffix = `:month:${clock!.month}`;
  } else {
    if (!window) return invalidBudgetConfig();
    assertServiceProfileBounded({ ...config, window });
    projectKey = `project:${config.provider === 'anthropic' ? 'anthropic:' : ''}window:${window.startsAt}:${window.endsAt}`;
    userSuffix = `:window:${window.startsAt}:${window.endsAt}`;
  }
  const thresholds = monitor
    ? [...alertThresholds(config.alertThresholds), 1, 2, 3]
    : alertThresholds(config.alertThresholds);
  const [project] = await db.query<{
    limit_micro: string | number;
    accounted_micro: string | number;
  }>('SELECT limit_micro,accounted_micro FROM aw_budget_accounts WHERE id=$1', [
    projectKey,
  ]);
  const limit = (configured: number, stored: number) =>
    Math.min(stored, Math.floor(configured * 1e6));
  const projectLimit = project
    ? limit(config.projectUsd, Number(project.limit_micro))
    : Math.floor(config.projectUsd * 1e6);
  const projectAccounted = project ? Number(project.accounted_micro) : 0;
  const users = await db.query<{
    limit_micro: string | number;
    accounted_micro: string | number;
  }>(
    "SELECT limit_micro,accounted_micro FROM aw_budget_accounts WHERE user_id IS NOT NULL AND id LIKE 'user:%' || $1",
    [userSuffix],
  );
  const userFractions = users.map((u) => {
    const cap = limit(config.userUsd, Number(u.limit_micro));
    return cap > 0 ? Number(u.accounted_micro) / cap : 1;
  });
  return {
    ...(monitor ? { mode: 'monitor' as const } : {}),
    window,
    spendCapable: config.projectUsd > 0 && config.userUsd > 0,
    project: {
      limitMicro: projectLimit,
      accountedMicro: projectAccounted,
      fraction: projectLimit > 0 ? projectAccounted / projectLimit : 1,
      crossed: thresholds.filter(
        (t) => projectAccounted >= Math.ceil(projectLimit * t),
      ),
    },
    users: {
      accounts: users.length,
      atOrAbove: thresholds.map((threshold) => ({
        threshold,
        count: userFractions.filter((f) => f >= threshold).length,
      })),
    },
  };
}
