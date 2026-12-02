import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PENDING_PREMISE_KEY,
  normalizePremise,
  peekPendingPremise,
  premiseReady,
  savePendingPremise,
  takePendingPremise,
  premiseFromMetadata,
} from '../apps/web/lib/pending-premise';
import { signUpWithPassword } from '../apps/web/lib/auth-requests';
import { vi } from 'vitest';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('the home page "What if…?" line', () => {
  it('keeps a trimmed line of 10 to 400 characters', () => {
    expect(normalizePremise('  What   if I\n opened a bakery?  ')).toBe(
      'What if I opened a bakery?',
    );
    expect(premiseReady('too short')).toBe(false);
    expect(premiseReady('What if I moved?')).toBe(true);
    expect(normalizePremise('x'.repeat(500))).toHaveLength(400);
  });

  it('survives sign-up once and is then gone', () => {
    const store = memoryStore();
    expect(
      savePendingPremise('What if I finally opened that bakery?', store, 1000),
    ).toBe(true);
    expect(peekPendingPremise(store, 2000)).toBe(
      'What if I finally opened that bakery?',
    );
    expect(takePendingPremise(store, 2000)).toBe(
      'What if I finally opened that bakery?',
    );
    expect(takePendingPremise(store, 3000)).toBeNull();
    expect(store.data.has(PENDING_PREMISE_KEY)).toBe(false);
  });

  it('refuses short lines and drops stale or broken ones', () => {
    const store = memoryStore();
    expect(savePendingPremise('short', store)).toBe(false);
    expect(store.data.size).toBe(0);
    savePendingPremise('What if I moved to Lisbon?', store, 0);
    expect(peekPendingPremise(store, 8 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(store.data.size).toBe(0);
    store.setItem(PENDING_PREMISE_KEY, '{not json');
    expect(peekPendingPremise(store)).toBeNull();
    expect(savePendingPremise('What if I moved to Lisbon?', null)).toBe(false);
  });

  it('is wired from the home page through sign-in into the quick start', () => {
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    const life = readFileSync(
      'apps/web/components/life-experience.tsx',
      'utf8',
    );
    expect(experience).toMatch(/savePendingPremise\(line\)/);
    expect(experience).toMatch(/id="what-if-line"/);
    // A signed-in reader with a waiting line goes to the starter, not the list.
    expect(experience).toMatch(
      /peekPendingPremise\(\) \|\| accountPremise\s*\?\s*'\/start'/,
    );
    expect(experience).toMatch(
      /target \?\? \(peekPendingPremise\(\) \|\| waitingLine \? '\/start' : '\/lives'\)/,
    );
    expect(life).toMatch(/const local = takePendingPremise\(\);/);
    expect(life).toMatch(/const premise = local \?\? fromAccount;/);
    expect(life).toMatch(
      /startingSituation: \{ id: 'custom', note: premise \}/,
    );
  });
});

describe('quick fixes on the sign-up path', () => {
  it('states the password rule on the sign-up form', () => {
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    expect(experience).toMatch(/minLength=\{10\}/);
    expect(experience).toMatch(/t\('auth\.passwordRule'\)/);
  });

  it('serves the fonts from our own origin instead of Google', () => {
    const css = readFileSync('apps/web/app/globals.css', 'utf8');
    const layout = readFileSync('apps/web/app/layout.tsx', 'utf8');
    expect(css).not.toMatch(/fonts\.googleapis\.com/);
    expect(layout).toMatch(/from 'next\/font\/google'/);
    expect(css).toMatch(/var\(--font-body\)/);
    expect(css).toMatch(/var\(--font-heading\)/);
  });
});

describe('the line also travels with the account', () => {
  it('reads only a valid line from the account metadata', () => {
    expect(
      premiseFromMetadata({ premise: '  What if I   moved to Lisbon?  ' }),
    ).toBe('What if I moved to Lisbon?');
    expect(premiseFromMetadata({ premise: 'short' })).toBeNull();
    expect(premiseFromMetadata({ premise: null })).toBeNull();
    expect(premiseFromMetadata({ premise: 42 })).toBeNull();
    expect(premiseFromMetadata(undefined)).toBeNull();
  });

  it('is sent with the sign-up and used once, then removed', async () => {
    const signUp = vi.fn(async () => ({ data: {}, error: null }));
    await signUpWithPassword(
      { signUp } as never,
      {
        email: 'reader@example.test',
        password: 'long-enough-password',
        emailRedirectTo: 'https://alterward.com/login',
        premise: 'What if I finally opened that bakery?',
      },
      { siteKey: null, token: '' },
    );
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: { premise: 'What if I finally opened that bakery?' },
        }),
      }),
    );
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    const life = readFileSync(
      'apps/web/components/life-experience.tsx',
      'utf8',
    );
    expect(experience).toMatch(/premise: peekPendingPremise\(\)/);
    expect(life).toMatch(
      /premiseFromMetadata\(data\.session\?\.user\.user_metadata\)/,
    );
    expect(life).toMatch(/updateUser\(\{ data: \{ premise: null \} \}\)/);
    // The account copy never overwrites a situation the reader already chose.
    expect(life).toMatch(
      /!current\.story \|\| \(!local && current\.story\.startingSituation\.id\)/,
    );
  });
});
