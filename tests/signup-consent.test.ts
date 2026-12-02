import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TERMS_ACCEPTANCE_VERSION } from '@future-flow/contracts';
import { hasSignupConsent, signupConsent } from '../apps/web/lib/admission';
import { signUpWithPassword } from '../apps/web/lib/auth-requests';

describe('18+ and terms consent on the sign-up form', () => {
  it('records the current terms version with the time of acceptance', () => {
    expect(signupConsent(new Date('2026-12-02T18:00:00Z'))).toEqual({
      termsVersion: TERMS_ACCEPTANCE_VERSION,
      adult: true,
      acknowledged: true,
      acceptedAt: '2026-12-02T18:00:00.000Z',
    });
  });

  it('counts only a complete consent for the current terms version', () => {
    expect(hasSignupConsent({ consent: signupConsent() })).toBe(true);
    expect(
      hasSignupConsent({
        consent: { ...signupConsent(), termsVersion: 'terms-2020-01-01' },
      }),
    ).toBe(false);
    expect(
      hasSignupConsent({ consent: { ...signupConsent(), adult: false } }),
    ).toBe(false);
    expect(
      hasSignupConsent({
        consent: { ...signupConsent(), acknowledged: 'yes' },
      }),
    ).toBe(false);
    expect(hasSignupConsent({ acquisition: { channel: 'friends' } })).toBe(
      false,
    );
    expect(hasSignupConsent(null)).toBe(false);
    expect(hasSignupConsent(undefined)).toBe(false);
  });

  it('sends the consent with the sign-up as account metadata', async () => {
    const signUp = vi.fn(async () => ({ data: {}, error: null }));
    const consent = signupConsent();
    await signUpWithPassword(
      { signUp } as never,
      {
        email: 'reader@example.test',
        password: 'long-enough-password',
        emailRedirectTo: 'https://alterward.com/login',
        acquisition: {
          channel: 'friends',
          referrerHost: null,
          landingPath: '/',
        },
        consent,
      },
      { siteKey: null, token: '' },
    );
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: {
            acquisition: {
              channel: 'friends',
              referrerHost: null,
              landingPath: '/',
            },
            consent,
          },
        }),
      }),
    );
  });

  it('requires both boxes on the form and stores the consent at admission', () => {
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    const gate = readFileSync('apps/web/components/admission-gate.tsx', 'utf8');
    expect(experience).toMatch(/consent: signupConsent\(\)/);
    expect(experience).toMatch(
      /mailSent === null &&\s*\(!signupAdult \|\| !signupAccepted\)/,
    );
    expect(experience).toMatch(/t\('admission\.adult'\)/);
    // The consent step submits once from the metadata, through the same
    // POST /me/consent body as the visible step.
    expect(gate).toMatch(
      /hasSignupConsent\(data\.session\?\.user\.user_metadata\)\)\s*await submit\(true\)/,
    );
    expect(gate).toMatch(/if \(!fromSignup && !canSubmitConsent\(/);
    expect(gate).toMatch(/consentBody\(rememberedInvite\(\)\)/);
  });
});
