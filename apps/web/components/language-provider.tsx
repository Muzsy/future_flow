'use client';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  languages,
  enabledLocales,
  resolveLocale,
  type Locale,
} from '@future-flow/contracts';
import { translate, type MessageKey } from '../lib/i18n';
import { api, authConfigured, supabase } from '../lib/client';
import { allowedUiLocale, uiLocalesFrom } from '../lib/ui-locales';

type LanguageContextValue = {
  locale: Locale;
  // Interface languages this visitor may choose: the enabled ones, plus a
  // preview language for the accounts the API names.
  available: readonly Locale[];
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, parameters?: Record<string, string | number>) => string;
};
const LanguageContext = createContext<LanguageContextValue | null>(null);

function writeCookie(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
}

export function LanguageProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, updateLocale] = useState(resolveLocale(initialLocale));
  const [available, setAvailable] = useState<readonly Locale[]>(enabledLocales);
  const router = useRouter();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // A signed-in account learns its interface languages from the API. An
  // account without the preview language that still has it selected (an old
  // cookie, another account on this browser) goes back to the default.
  useEffect(() => {
    if (!authConfigured) return;
    let active = true;
    async function refresh(signedIn: boolean) {
      if (!signedIn) {
        if (active) setAvailable(enabledLocales);
        return;
      }
      try {
        const locales = uiLocalesFrom(
          await api<unknown>('/me/ui-locales', {}, 'v2'),
        );
        if (!active) return;
        setAvailable(locales);
        updateLocale((current) => {
          if (allowedUiLocale(current, locales)) return current;
          writeCookie(DEFAULT_LOCALE);
          return DEFAULT_LOCALE;
        });
      } catch {
        if (active) setAvailable(enabledLocales);
      }
    }
    void supabase()
      .auth.getSession()
      .then(({ data }) => refresh(!!data.session));
    const { data } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT')
        void refresh(!!session);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      available,
      t: (key, parameters) => translate(locale, key, parameters),
      setLocale: (next) => {
        const selected = allowedUiLocale(next, available)
          ? next
          : DEFAULT_LOCALE;
        writeCookie(selected);
        updateLocale(selected);
        router.refresh();
      },
    }),
    [locale, available, router],
  );
  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}
export function useLanguage() {
  const language = useContext(LanguageContext);
  if (!language) throw new Error('LanguageProvider is required.');
  return language;
}
export function LanguageSelect() {
  const { locale, available, setLocale, t } = useLanguage();
  if (available.length < 2) return null;
  return (
    <label className="language-select">
      <span>{t('language.label')}</span>
      <select
        aria-label={t('language.label')}
        value={locale}
        onChange={(event) => {
          const selected = available.find(
            (code) => code === event.target.value,
          );
          if (selected) setLocale(selected);
        }}
      >
        {available.map((code) => (
          <option key={code} value={code} lang={code}>
            {languages[code].nativeName}
          </option>
        ))}
      </select>
    </label>
  );
}
