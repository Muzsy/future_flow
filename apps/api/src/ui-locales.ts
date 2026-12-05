import {
  enabledLocales,
  supportedLocales,
  type Locale,
} from '@future-flow/contracts';

// Interface (not story) languages beyond the product's enabled ones, for a
// short list of named accounts: UI_PREVIEW_LOCALE_USER_IDS, comma-separated
// account UUIDs (at most 10). Stories are always written in an enabled
// content locale; this only lets those accounts switch the interface.
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function uiPreviewUsersFromEnv(
  raw = process.env.UI_PREVIEW_LOCALE_USER_IDS ?? '',
): ReadonlySet<string> {
  const ids = raw
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (
    ids.length > 10 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !UUID.test(id))
  )
    throw Error('Invalid UI_PREVIEW_LOCALE_USER_IDS');
  return new Set(ids);
}

export function uiLocalesFor(
  userId: string,
  previewUsers: ReadonlySet<string>,
): Locale[] {
  return previewUsers.has(userId.toLowerCase())
    ? [...supportedLocales]
    : [...enabledLocales];
}
