// A "What if…?" line written on the home page before signing in. It waits in
// this browser's local storage through sign-up (and the e-mail confirmation,
// when the link opens in the same browser) and pre-fills the quick story start
// once. It never leaves the browser until the reader starts the story.
export const PENDING_PREMISE_KEY = 'alterward.pendingPremise';
export const PREMISE_MIN = 10;
export const PREMISE_MAX = 400;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStore(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function normalizePremise(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, PREMISE_MAX);
}

export function premiseReady(raw: string): boolean {
  return normalizePremise(raw).length >= PREMISE_MIN;
}

export function savePendingPremise(
  raw: string,
  store: Store | null = browserStore(),
  now = Date.now(),
): boolean {
  const text = normalizePremise(raw);
  if (text.length < PREMISE_MIN || !store) return false;
  try {
    store.setItem(PENDING_PREMISE_KEY, JSON.stringify({ text, at: now }));
    return true;
  } catch {
    return false;
  }
}

export function peekPendingPremise(
  store: Store | null = browserStore(),
  now = Date.now(),
): string | null {
  if (!store) return null;
  try {
    const raw = store.getItem(PENDING_PREMISE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { text?: unknown; at?: unknown };
    const text =
      typeof value.text === 'string' ? normalizePremise(value.text) : '';
    const fresh =
      typeof value.at === 'number' && now - value.at >= 0
        ? now - value.at <= MAX_AGE_MS
        : false;
    if (text.length < PREMISE_MIN || !fresh) {
      store.removeItem(PENDING_PREMISE_KEY);
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

export function takePendingPremise(
  store: Store | null = browserStore(),
  now = Date.now(),
): string | null {
  const text = peekPendingPremise(store, now);
  if (text && store) {
    try {
      store.removeItem(PENDING_PREMISE_KEY);
    } catch {
      /* The line was already applied; a leftover copy only expires. */
    }
  }
  return text;
}

// The same line also travels with the account (sign-up user metadata
// `premise`), so it survives an e-mail confirmation link that opens in another
// browser or on another device. Only a valid line counts.
export function premiseFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = (metadata as { premise?: unknown }).premise;
  if (typeof raw !== 'string') return null;
  const text = normalizePremise(raw);
  return text.length >= PREMISE_MIN ? text : null;
}
