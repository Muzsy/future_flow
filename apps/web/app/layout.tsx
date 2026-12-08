import type { Metadata } from 'next';
import Script from 'next/script';
import { DM_Sans, Manrope } from 'next/font/google';
import { cookies } from 'next/headers';
import {
  LOCALE_COOKIE,
  resolveEnabledLocale,
  resolveLocale,
} from '@future-flow/contracts';
import { LanguageProvider } from '../components/language-provider';
import { AcquisitionCapture } from '../components/acquisition-capture';
import { translate } from '../lib/i18n';
import { webAnalyticsToken } from '../lib/web-analytics';
import { publicSiteOrigin } from '../lib/seo';
import './globals.css';
// Fonts are downloaded at build time and served from our own origin, so the
// browser never contacts Google (faster first paint, no visitor IP to Google).
const bodyFont = DM_Sans({
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
  variable: '--font-body',
});
const headingFont = Manrope({
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
  variable: '--font-heading',
});
async function selectedLocale() {
  return resolveEnabledLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}
export async function generateMetadata(): Promise<Metadata> {
  const locale = await selectedLocale();
  return {
    // Absolute URLs for the file-based Open Graph and Twitter images.
    metadataBase: new URL(publicSiteOrigin()),
    title: translate(locale, 'metadata.title'),
    description: translate(locale, 'metadata.description'),
    robots: { index: false, follow: false, noarchive: true },
    referrer: 'no-referrer',
    icons: {
      icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
      apple: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    },
  };
}
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The interface may be shown in a supported language that is not enabled
  // yet: the language selector offers it only to the accounts the API names
  // (UI_PREVIEW_LOCALE_USER_IDS). Metadata stays in an enabled language.
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const analyticsToken = webAnalyticsToken();
  return (
    <html
      lang={locale}
      className={`${bodyFont.variable} ${headingFont.variable}`}
    >
      <body>
        <AcquisitionCapture />
        <LanguageProvider initialLocale={locale}>{children}</LanguageProvider>
        {analyticsToken && (
          <Script
            src="https://static.cloudflareinsights.com/beacon.min.js"
            strategy="afterInteractive"
            data-cf-beacon={JSON.stringify({ token: analyticsToken })}
          />
        )}
      </body>
    </html>
  );
}
