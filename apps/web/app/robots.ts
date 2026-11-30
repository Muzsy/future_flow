import type { MetadataRoute } from 'next';
import { publicIndexingAllowed, publicSiteOrigin } from '../lib/seo';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const origin = publicSiteOrigin();
  if (!publicIndexingAllowed()) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
    };
  }
  return {
    rules: [
      {
        userAgent: '*',
        // Link-preview images stay crawlable so social cards (X, Facebook,
        // Slack) can fetch them; each response itself sends noindex.
        allow: ['/', '/official-lives/', '/share-preview/'],
        disallow: [
          '/account',
          '/account-access',
          '/billing',
          '/lives/',
          '/unlisted/',
          '/official-unlisted/',
          '/api/',
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}
