import { describe, expect, it, vi } from 'vitest';
import {
  isPublicIndexablePath,
  publicIndexingAllowed,
  publicSiteOrigin,
} from '../apps/web/lib/seo';

describe('public SEO indexing helpers', () => {
  it('blocks indexing in legacy closed-beta mode and allows it in service mode', () => {
    expect(publicIndexingAllowed({ CLOSED_SITE_ENABLED: 'true' })).toBe(false);
    expect(
      publicIndexingAllowed({
        CLOSED_SITE_ENABLED: 'true',
        SERVICE_ACCESS_ENFORCEMENT: 'false',
      }),
    ).toBe(false);
    expect(
      publicIndexingAllowed({
        CLOSED_SITE_ENABLED: 'true',
        SERVICE_ACCESS_ENFORCEMENT: 'true',
      }),
    ).toBe(true);
    expect(publicIndexingAllowed({ CLOSED_SITE_ENABLED: 'false' })).toBe(true);
  });

  it('allows indexing only on explicit public GET/HEAD routes', () => {
    expect(isPublicIndexablePath('GET', '/')).toBe(true);
    expect(isPublicIndexablePath('HEAD', '/sitemap.xml')).toBe(true);
    expect(isPublicIndexablePath('GET', '/robots.txt')).toBe(true);
    expect(
      isPublicIndexablePath(
        'GET',
        '/official-lives/official-e8acd32f71ecfb23ace2c4151c53daa1',
      ),
    ).toBe(true);

    expect(isPublicIndexablePath('POST', '/')).toBe(false);
    expect(isPublicIndexablePath('GET', '/account')).toBe(false);
    expect(isPublicIndexablePath('GET', '/billing')).toBe(false);
    expect(isPublicIndexablePath('GET', '/lives/abc')).toBe(false);
    expect(isPublicIndexablePath('GET', '/unlisted/abc')).toBe(false);
    expect(isPublicIndexablePath('GET', '/share-preview/slug')).toBe(false);
    expect(isPublicIndexablePath('GET', '/official-lives/not-hex')).toBe(false);
  });

  it('uses PUBLIC_SITE_URL origin when valid and falls back to alterward.com', () => {
    expect(
      publicSiteOrigin({ PUBLIC_SITE_URL: 'https://alterward.com/path' }),
    ).toBe('https://alterward.com');
    expect(publicSiteOrigin({})).toBe('https://alterward.com');
  });
});

describe('shared link preview image', () => {
  const app = new URL('../apps/web/app/', import.meta.url);
  for (const name of ['opengraph-image', 'twitter-image']) {
    it(`${name} is a 1200x630 PNG with alt text`, async () => {
      const { readFile } = await import('node:fs/promises');
      const png = await readFile(new URL(`${name}.png`, app));
      expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
      expect(png.readUInt32BE(16)).toBe(1200);
      expect(png.readUInt32BE(20)).toBe(630);
      expect(png.length).toBeLessThan(5 * 1024 * 1024);
      const alt = (
        await readFile(new URL(`${name}.alt.txt`, app), 'utf8')
      ).trim();
      expect(alt.length).toBeGreaterThan(10);
      expect(alt.length).toBeLessThanOrEqual(420);
    });
  }
});

describe('web analytics beacon', () => {
  it('loads only on the production origin', async () => {
    const { webAnalyticsToken } = await import('../apps/web/lib/web-analytics');
    expect(
      webAnalyticsToken({ PUBLIC_SITE_URL: 'https://alterward.com' }),
    ).toMatch(/^[a-f0-9]{32}$/);
    for (const url of [
      undefined,
      '',
      'http://127.0.0.1:4180',
      'https://staging.alterward.com',
      'not a url',
    ])
      expect(webAnalyticsToken({ PUBLIC_SITE_URL: url })).toBeNull();
  });
});

describe('robots.txt', () => {
  it('lets link-preview images be fetched and keeps private paths closed', async () => {
    vi.stubEnv('CLOSED_SITE_ENABLED', 'false');
    try {
      const { default: robots } = await import('../apps/web/app/robots');
      const [rule] = [robots().rules].flat();
      expect(rule!.allow).toContain('/share-preview/');
      expect(rule!.disallow).not.toContain('/share-preview/');
      for (const path of ['/account', '/billing', '/lives/', '/api/'])
        expect(rule!.disallow).toContain(path);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('lets crawlers render official story pages from the public API', async () => {
    vi.stubEnv('CLOSED_SITE_ENABLED', 'false');
    try {
      const { default: robots } = await import('../apps/web/app/robots');
      const [rule] = [robots().rules].flat();
      const allow = [rule!.allow].flat();
      expect(allow).toContain('/api/public/official-lives/');
      // Only the official story reads open up; the rest of the API stays closed.
      expect(allow.filter((path) => path?.startsWith('/api/'))).toEqual([
        '/api/public/official-lives/',
      ]);
      expect(rule!.disallow).toContain('/api/');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
