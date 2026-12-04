import type { SupabaseClient } from '@supabase/supabase-js';
import { ClientError } from './client';
import { captchaOptions, captchaSatisfied } from './turnstile';
import type { Acquisition } from './acquisition';
import type { SignupConsent } from './admission';

// The only place in the web app that calls the Supabase Auth methods that are
// protected by the CAPTCHA setting (sign-up, password sign-in, password
// recovery). Every call goes through the same fail-closed token gate and passes
// the single-use Turnstile token to exactly one request. tests/auth-requests
// .test.ts also fails if any other web file calls these methods directly.
type Auth = Pick<
  SupabaseClient['auth'],
  'signUp' | 'signInWithPassword' | 'resetPasswordForEmail'
>;
export type Captcha = { siteKey: string | null; token: string };

function captchaFor({ siteKey, token }: Captcha) {
  if (!captchaSatisfied(siteKey, token))
    throw new ClientError('CAPTCHA_REQUIRED');
  return captchaOptions(siteKey, token);
}

export function signUpWithPassword(
  auth: Auth,
  input: {
    email: string;
    password: string;
    emailRedirectTo: string;
    acquisition?: Acquisition | null;
    consent?: SignupConsent | null;
    premise?: string | null;
  },
  captcha: Captcha,
) {
  const { email, password, emailRedirectTo, acquisition, consent, premise } =
    input;
  const data = {
    ...(acquisition ? { acquisition } : {}),
    ...(consent ? { consent } : {}),
    // The home page "What if…?" line; used once by the quick start, then removed.
    ...(premise ? { premise } : {}),
  };
  return auth.signUp({
    email,
    password,
    options: {
      ...captchaFor(captcha),
      emailRedirectTo,
      // The arrival channel goes with the account, read only by the owner's
      // aggregate report (scripts/ops/acquisition-report.ts).
      // The 18+/terms consent given on the form; stored by the API at the
      // first signed-in admission check (components/admission-gate.tsx).
      ...(Object.keys(data).length ? { data } : {}),
    },
  });
}

export function signInWithPassword(
  auth: Auth,
  input: { email: string; password: string },
  captcha: Captcha,
) {
  return auth.signInWithPassword({
    email: input.email,
    password: input.password,
    options: captchaFor(captcha),
  });
}

export function sendPasswordRecovery(
  auth: Auth,
  input: { email: string; redirectTo: string },
  captcha: Captcha,
) {
  return auth.resetPasswordForEmail(input.email, {
    redirectTo: input.redirectTo,
    ...captchaFor(captcha),
  });
}
