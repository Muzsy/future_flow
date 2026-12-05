import {
  enabledLocales,
  localeSchema,
  type Locale,
} from '@future-flow/contracts';

// The API's answer to GET /api/v2/me/ui-locales, checked: only supported
// locales, and always at least the enabled ones.
export function uiLocalesFrom(body: unknown): Locale[] {
  const raw =
    body && typeof body === 'object' && 'locales' in body
      ? (body as { locales: unknown }).locales
      : null;
  const listed = Array.isArray(raw)
    ? raw.flatMap((value) => {
        const parsed = localeSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  return [...new Set<Locale>([...enabledLocales, ...listed])];
}

export function allowedUiLocale(
  locale: Locale,
  available: readonly Locale[],
): boolean {
  return available.includes(locale);
}
