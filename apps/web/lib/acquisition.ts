// Where a new reader came from, recorded once with the account at sign-up so
// the owner can see which outreach brings readers who register and read.
//
// Privacy: nothing is written to the device. The first page view of a browser
// tab is kept in memory only (it survives the app's own client navigation, not
// a reload). Only a channel label, the referring site's host and the first path
// are kept: no query string, no full referrer URL, no identifiers.
export type Acquisition = {
  channel: string;
  referrerHost: string | null;
  landingPath: string;
};

const CHANNEL = /^[a-z0-9][a-z0-9-]{0,39}$/;

// Referring hosts that map to a named channel. Anything else external is
// "referral"; no referrer is "direct".
const HOSTS: [RegExp, string][] = [
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)messenger\.com$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/(^|\.)indiehackers\.com$/, 'ih'],
  [/(^|\.)news\.ycombinator\.com$/, 'hn'],
  [/(^|\.)producthunt\.com$/, 'producthunt'],
  [/(^|\.)t\.co$|(^|\.)x\.com$|(^|\.)twitter\.com$/, 'x'],
  [/(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/, 'linkedin'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'youtube'],
  [/(^|\.)google\.[a-z.]+$/, 'google'],
  [
    /(^|\.)bing\.com$|(^|\.)duckduckgo\.com$|(^|\.)search\.yahoo\.com$/,
    'search',
  ],
];

function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host ? host.slice(0, 100) : null;
  } catch {
    return null;
  }
}

export function channelFor(ref: string | null, referrerHost: string | null) {
  const label = ref?.trim().toLowerCase() ?? '';
  if (CHANNEL.test(label)) return label;
  if (!referrerHost) return 'direct';
  return (
    HOSTS.find(([pattern]) => pattern.test(referrerHost))?.[1] ?? 'referral'
  );
}

export function acquisitionFrom(href: string, referrer: string): Acquisition {
  const page = new URL(href);
  const external = hostOf(referrer);
  const referrerHost = external && external !== page.hostname ? external : null;
  return {
    channel: channelFor(page.searchParams.get('ref'), referrerHost),
    referrerHost,
    landingPath: (page.pathname || '/').slice(0, 100),
  };
}

let firstTouch: Acquisition | null = null;

// Called once per page load from the root layout; the first call wins.
export function captureAcquisition(href: string, referrer: string) {
  if (firstTouch) return;
  try {
    firstTouch = acquisitionFrom(href, referrer);
  } catch {
    /* A malformed address only loses attribution. */
  }
}

export function currentAcquisition(): Acquisition | null {
  return firstTouch;
}

export function resetAcquisitionForTest() {
  firstTouch = null;
}
