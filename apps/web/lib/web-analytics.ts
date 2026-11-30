// Cloudflare Web Analytics: cookieless, aggregate page-view measurement.
// The beacon token is public (it is printed in every page) and belongs to the
// production site only, so local, test and preview hosts never load it.
const PRODUCTION_ORIGIN = 'https://alterward.com';
const BEACON_TOKEN = '6ed43d34957a49fcb90ec8e43f7db523';

export function webAnalyticsToken(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  try {
    return new URL(env.PUBLIC_SITE_URL ?? '').origin === PRODUCTION_ORIGIN
      ? BEACON_TOKEN
      : null;
  } catch {
    return null;
  }
}
