import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  publicReturnPath,
  publicLoginHref,
  signedInAuthTarget,
} from '../apps/web/lib/public-return';
describe('public reader return after authentication', () => {
  it('round trips both approved public reader routes without starting a life', () => {
    for (const slug of [
      'life-' + 'a'.repeat(32),
      'official-' + 'b'.repeat(32),
      'scenario-' + 'c'.repeat(32),
    ]) {
      const href = publicLoginHref(slug),
        value = new URL(href, 'https://alterward.com').searchParams.get(
          'returnTo',
        );
      expect(publicReturnPath(value)).toBe(
        `/${slug.startsWith('scenario-') ? 'scenarios' : slug.startsWith('official-') ? 'official-lives' : 'lives'}/${slug}`,
      );
    }
  });
  it('refuses external, encoded, credential-bearing, malformed and arbitrary redirects', () => {
    const source = '/lives/life-' + 'a'.repeat(32);
    for (const value of [
      null,
      12,
      {},
      'https://example.invalid' + source,
      '//example.invalid' + source,
      'javascript:alert(1)',
      '/\\example.invalid',
      source + '?token=secret',
      source + '#secret',
      '/unlisted?token=secret',
      '/life/' + crypto.randomUUID(),
      '/lives/../settings',
      '/official-lives/life-' + 'a'.repeat(32),
      '%2Flives%2Flife-' + 'a'.repeat(32),
      source + '%0d%0a',
      '/login?returnTo=/settings',
      '/scenarios/publish/' + crypto.randomUUID(),
      '/scenarios/life-' + 'a'.repeat(32),
      '/scenarios/scenario-' + 'a'.repeat(32) + '?profile=secret',
    ])
      expect(publicReturnPath(value)).toBeNull();
    expect(publicLoginHref('malformed')).toBe('/login');
  });
});

describe('a signed-in reader on /login or /signup (AW-003)', () => {
  it('goes to the story starter from registration and to their lives from sign-in', () => {
    expect(signedInAuthTarget('signup')).toBe('/start');
    expect(signedInAuthTarget('login')).toBe('/lives');
  });
  it('is sent on whenever signed in, except while a sign-in is in progress', () => {
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    expect(experience).toMatch(
      /if \(!authPage \|\| !user \|\| busy\) return;[\s\S]{0,200}router\.replace\(\s*target \?\? signedInAuthTarget\(/,
    );
  });
});
