import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  uiLocalesFor,
  uiPreviewUsersFromEnv,
} from '../apps/api/src/ui-locales';
import { allowedUiLocale, uiLocalesFrom } from '../apps/web/lib/ui-locales';

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('preview interface language for named accounts', () => {
  it('reads a short, valid account list from the environment', () => {
    expect([...uiPreviewUsersFromEnv('')]).toEqual([]);
    expect([...uiPreviewUsersFromEnv(` ${owner.toUpperCase()} `)]).toEqual([
      owner,
    ]);
    expect(() => uiPreviewUsersFromEnv('nope')).toThrow();
    expect(() => uiPreviewUsersFromEnv(`${owner},${owner}`)).toThrow();
  });

  it('offers Hungarian only to the listed accounts', () => {
    const users = uiPreviewUsersFromEnv(owner);
    expect(uiLocalesFor(owner, users)).toEqual(['en', 'hu']);
    expect(uiLocalesFor(other, users)).toEqual(['en']);
  });

  it('accepts only supported languages from the API, always with the enabled ones', () => {
    expect(uiLocalesFrom({ locales: ['en', 'hu'] })).toEqual(['en', 'hu']);
    expect(uiLocalesFrom({ locales: ['hu', 'xx', 7] })).toEqual(['en', 'hu']);
    expect(uiLocalesFrom(null)).toEqual(['en']);
    expect(allowedUiLocale('hu', ['en'])).toBe(false);
    expect(allowedUiLocale('hu', ['en', 'hu'])).toBe(true);
  });
});

describe('the interface language never changes the story language', () => {
  const life = readFileSync('apps/web/components/life-experience.tsx', 'utf8');
  const experience = readFileSync('apps/web/components/experience.tsx', 'utf8');

  it('writes drafts and stories in an enabled content language', () => {
    expect(life).toMatch(/contentLocale = resolveEnabledLocale\(locale\)/);
    expect(life).toMatch(
      /setSetup\(\{ \.\.\.payload, locale: contentLocale \}\)/,
    );
    expect(
      life.match(/locale: contentLocale,/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);
    // No story payload takes the interface locale directly.
    expect(life).not.toMatch(/\.\.\.setup,\s+locale,/);
    expect(experience).not.toMatch(/mode: 'baseline',\s+locale,/);
    expect(experience).toMatch(/locale: resolveEnabledLocale\(locale\)/);
  });

  it('lets the layout show a supported interface language and the selector follow the API', () => {
    const layout = readFileSync('apps/web/app/layout.tsx', 'utf8');
    const provider = readFileSync(
      'apps/web/components/language-provider.tsx',
      'utf8',
    );
    expect(layout).toMatch(/resolveLocale\(\(await cookies\(\)\)/);
    expect(provider).toMatch(/'\/me\/ui-locales'/);
    expect(provider).toMatch(/if \(available\.length < 2\) return null;/);
  });

  it('wires the list through the API and deployment', () => {
    const app = readFileSync('apps/api/src/app.ts', 'utf8');
    const compose = readFileSync('deploy/compose.yaml', 'utf8');
    expect(app).toMatch(/@Get\('me\/ui-locales'\)/);
    expect(app).toMatch(
      /provide: 'UI_PREVIEW_USERS', useValue: uiPreviewUsersFromEnv\(\)/,
    );
    expect(compose).toMatch(
      /UI_PREVIEW_LOCALE_USER_IDS: \$\{UI_PREVIEW_LOCALE_USER_IDS:-\}/,
    );
  });
});
