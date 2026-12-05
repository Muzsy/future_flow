'use client';
import { clearLifeDraftCache } from '../lib/life-draft-cache';
import { usePublicCapabilities } from '../lib/public-capabilities';
import { TERMS_ACCEPTANCE_VERSION } from '@future-flow/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { publicReturnPath, signedInAuthTarget } from '../lib/public-return';
import {
  PREMISE_MAX,
  peekPendingPremise,
  premiseFromMetadata,
  premiseReady,
  savePendingPremise,
} from '../lib/pending-premise';
import { PrivacyNotice } from './privacy-notice';
import {
  ArrowUpRight,
  ArrowRight,
  GitBranch,
  ShieldCheck,
  Sparkles,
  Compass,
  BookOpen,
  Check,
  Lock,
  Download,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import {
  getQuestionnaire,
  languages,
  errorMessage,
  resolveEnabledLocale,
  type Locale,
  type Question,
  type Profile,
  type CandidateEvent,
  type ChapterOutput,
  type LifeState,
} from '@future-flow/contracts';
import {
  api,
  authConfigured,
  supabase,
  clientErrorMessage,
} from '../lib/client';
import { LanguageSelect, useLanguage } from './language-provider';
import { TurnstileWidget } from './turnstile-widget';
import { captchaSatisfied } from '../lib/turnstile';
import { resendSecondsLeft } from '../lib/signup-mail';
import { signInWithPassword, signUpWithPassword } from '../lib/auth-requests';
import { currentAcquisition } from '../lib/acquisition';
import { signupConsent } from '../lib/admission';
import { LifeExperience } from './life-experience';
import { AdmissionPanel, useAdmission } from './admission-gate';
import {
  inviteFromSearch,
  loginRedirectPath,
  rememberInvite,
  rememberedInvite,
} from '../lib/referral-invite';
import { admissionGated, showsContent } from '../lib/admission';
import { PublicPreviewEditor } from './public-preview-editor';
import { ConnectionsExperience } from './connections-dashboard';
import { FeedbackForm } from './feedback-form';
import { PublicSafetyPanel } from './public-safety-panel';
import { formatDate } from '../lib/i18n';
import { markSitePage } from '../lib/site-history';
import { ProfileMenu } from './profile-menu';
import { SAMPLE_STORIES } from '../lib/sample-stories';

type Answers = Record<string, string | number | boolean | string[]>;
type Version = { id: string; version_no: number; snapshot: Profile };
type ProfileResponse = {
  current: Version | null;
  acknowledged: boolean;
  draft: {
    revision: number;
    answers: Answers;
    relationships: Profile['relationships'];
  };
};
type FutureCard = {
  content_locale: Locale;
  id: string;
  title: string;
  status: string;
  root_branch_id: string;
  created_at: string;
  job_id: string | null;
};
type EventRow = {
  id: string;
  effective_at: string;
  inherited?: boolean;
  canon: CandidateEvent & { stateAfter: LifeState };
};
type Decision = {
  id: string;
  event_id: string;
  prompt: string;
  options: { id: string; payload: { label: string; description: string } }[];
};
type Branch = {
  content_locale: Locale;
  id: string;
  future_id: string;
  name: string;
  status: string;
  job_id: string | null;
  parent_branch_id: string | null;
  events: EventRow[];
  chapters: { id: string; payload: ChapterOutput['chapters'][number] }[];
  decisions: Decision[];
};
type Future = {
  id: string;
  profile_version_id: string;
  branches: {
    id: string;
    parent_branch_id: string | null;
    name: string;
    status: string;
    job_id: string | null;
  }[];
};
type Job = {
  id: string;
  branch_id: string;
  status: string;
  stage: string;
  error_message_safe: string | null;
  error_code: string | null;
};
const message = clientErrorMessage;

export function Experience({
  allowSignup = true,
  turnstileSiteKey = null,
  singlePageStoryStart = false,
}: {
  allowSignup?: boolean;
  turnstileSiteKey?: string | null;
  singlePageStoryStart?: boolean;
}) {
  const { locale, t } = useLanguage();
  const questionnaire = getQuestionnaire(locale);
  const branchName = (item: {
    name: string;
    parent_branch_id: string | null;
  }) => (item.parent_branch_id === null ? t('story.baseline') : item.name);
  const sections = [
    t('profile.lifeSituation'),
    t('profile.workSecurity'),
    t('profile.temperament'),
    t('profile.directionRelationships'),
    t('profile.summary'),
  ];
  const router = useRouter(),
    pathname = usePathname();
  const [route, id] = pathname.split('/').filter(Boolean);
  const page = route ?? 'home';
  // The account carries a home page "What if…?" line not used yet.
  const [accountPremise, setAccountPremise] = useState(false);
  const [identity, setIdentity] = useState<{
      email: string;
      id: string;
    } | null>(null),
    [authReady, setAuthReady] = useState(false);
  const user = identity?.email ?? null;
  const [sharedEnabled, setSharedEnabled] = useState(false);
  const publicAreas = usePublicCapabilities(user);
  // Bounded open admission: pages that use the generation or personal-data API
  // render only for an admitted account that gave the 18+/terms consent.
  const gated = admissionGated(page);
  const admission = useAdmission(user, gated);
  const [inviteCode, setInviteCode] = useState('');
  // Lets "Back" on billing and the legal pages return to this page.
  useEffect(() => {
    markSitePage(pathname);
  }, [pathname]);
  useEffect(() => {
    if (page !== 'connections' || id !== 'invite') {
      setInviteCode('');
      return;
    }
    const capture = () => {
      const value = new URLSearchParams(window.location.hash.slice(1)).get(
        'invite',
      );
      if (window.location.hash) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname,
        );
        setInviteCode(value ?? '');
      }
    };
    capture();
    window.addEventListener('hashchange', capture);
    return () => window.removeEventListener('hashchange', capture);
  }, [page, id]);
  const [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [signup, setSignup] = useState(false),
    [invited, setInvited] = useState(false),
    // Set once Supabase accepted a sign-up and sent the confirmation email.
    [mailSent, setMailSent] = useState<{ email: string; at: number } | null>(
      null,
    ),
    [clock, setClock] = useState(() => Date.now());
  const mailSentRef = useRef<HTMLDivElement>(null);
  const resendLeft = mailSent ? resendSecondsLeft(mailSent.at, clock) : 0;
  // Ticks only while the "send again" lock is counting down.
  useEffect(() => {
    if (!mailSent || resendLeft <= 0) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mailSent, resendLeft]);
  // The confirmation must be seen, also on a phone where the form is long.
  useEffect(() => {
    if (mailSent)
      mailSentRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
  }, [mailSent]);
  // An invite link (`/login?invite=`) is remembered, taken out of the address,
  // and opens the sign-up view. The API verifies the token later; this only
  // carries it.
  // Sign-in and registration have their own addresses (/login, /signup), so a
  // link can open either form directly and a reload never switches the form.
  const authPage = page === 'login' || page === 'signup';
  useEffect(() => {
    setSignup(page === 'signup' && allowSignup);
  }, [page, allowSignup]);
  useEffect(() => {
    if (!authPage) return;
    const params = new URLSearchParams(window.location.search);
    const token = inviteFromSearch(window.location.search);
    if (params.has('invite')) {
      params.delete('invite');
      const rest = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + (rest ? '?' + rest : ''),
      );
      if (token) rememberInvite(token);
    }
    if (token && allowSignup) {
      setInvited(true);
      if (page === 'login') router.replace('/signup');
    }
  }, [page, authPage, allowSignup, router]);
  const [captchaToken, setCaptchaToken] = useState(''),
    [captchaReset, setCaptchaReset] = useState(0);
  // The home page "What if…?" line, kept in this browser until the story start.
  const [whatIf, setWhatIf] = useState(''),
    [whatIfShort, setWhatIfShort] = useState(false),
    [pendingPremise, setPendingPremise] = useState<string | null>(null);
  useEffect(() => {
    setPendingPremise(authPage ? peekPendingPremise() : null);
  }, [authPage]);
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false),
    [acknowledged, setAcknowledged] = useState(false);
  // The 18+ and terms consent on the sign-up form (stored after the first
  // sign-in, so the separate consent step is skipped).
  const [signupAdult, setSignupAdult] = useState(false),
    [signupAccepted, setSignupAccepted] = useState(false);
  const [step, setStep] = useState(0),
    [answers, setAnswers] = useState<Answers>({}),
    [relationships, setRelationships] = useState<Profile['relationships']>([]),
    [revision, setRevision] = useState(0);
  const [version, setVersion] = useState<Version | null>(null),
    [futures, setFutures] = useState<FutureCard[]>([]);
  const [branch, setBranch] = useState<Branch | null>(null),
    [future, setFuture] = useState<Future | null>(null),
    [job, setJob] = useState<Job | null>(null);
  const [tab, setTab] = useState<'story' | 'timeline' | 'compare'>('story'),
    [compareBranch, setCompareBranch] = useState<Branch | null>(null),
    [confirmation, setConfirmation] = useState('');
  useEffect(() => {
    let stopped = false;
    setSharedEnabled(false);
    if (user)
      void api<{ friendEnabled: boolean }>('/shared-capabilities', {}, 'v2')
        .then((value) => {
          if (!stopped) setSharedEnabled(value.friendEnabled);
        })
        .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [user]);
  useEffect(() => {
    setNotice('');
    setConfirmation('');
  }, [locale]);
  const futureRequest = useRef<{
    snapshot: string;
    profileVersionId: string;
    key: string;
  } | null>(null);
  const decisionRequest = useRef<{
    decisionId: string;
    optionId: string;
    key: string;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = (path: string) => {
    setMenuOpen(false);
    setNotice('');
    router.push(path);
  };
  // A reader who is already signed in never sees the sign-in or registration
  // form again (AW-003: a sample story's "Start your own story" opened the
  // registration form). A sign-in in progress (`busy`) navigates on its own.
  useEffect(() => {
    if (!authPage || !user || busy) return;
    const target = publicReturnPath(
      new URLSearchParams(window.location.search).get('returnTo'),
    );
    router.replace(
      target ??
        (peekPendingPremise() || accountPremise
          ? '/start'
          : signedInAuthTarget(page === 'signup' ? 'signup' : 'login')),
    );
  }, [authPage, user, busy, page, router, accountPremise]);
  useEffect(() => {
    if (!authConfigured) {
      setAuthReady(true);
      return;
    }
    const auth = supabase().auth;
    void auth.getSession().then(({ data }) => {
      const account = data.session?.user;
      setAccountPremise(!!premiseFromMetadata(account?.user_metadata));
      setIdentity(
        account?.email ? { email: account.email, id: account.id } : null,
      );
      setAuthReady(true);
    });
    const { data } = auth.onAuthStateChange((_event, session) => {
      const account = session?.user;
      setAccountPremise(!!premiseFromMetadata(account?.user_metadata));
      setIdentity(
        account?.email ? { email: account.email, id: account.id } : null,
      );
      if (_event === 'SIGNED_OUT') {
        clearLifeDraftCache();
        setInviteCode('');
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    setNotice('');
    setBranch(null);
    setJob(null);
    setCompareBranch(null);
    if (!user) return;
    let cancelled = false;
    async function load() {
      try {
        if (page === 'onboarding' || page === 'profile') {
          const data = await api<ProfileResponse>('/profile');
          if (cancelled) return;
          setAnswers(data.draft.answers);
          setRelationships(data.draft.relationships);
          setRevision(data.draft.revision);
          setVersion(data.current);
          setAdult(data.acknowledged);
          setAcknowledged(data.acknowledged);
          setStep(0);
        }
        if (page === 'futures') {
          const data = await api<FutureCard[]>('/futures');
          if (!cancelled) setFutures(data);
        }
        if (page === 'branch' && id) {
          const data = await api<Branch>(`/branches/${id}`);
          if (cancelled) return;
          setBranch(data);
          const owner = await api<Future>(`/futures/${data.future_id}`);
          if (!cancelled) setFuture(owner);
        }
      } catch (error) {
        if (!cancelled) setNotice(message(error));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [page, id, user]);
  useEffect(() => {
    if (page !== 'job' || !id || !user) return;
    let cancelled = false,
      pending = false;
    async function poll() {
      if (pending) return;
      pending = true;
      try {
        const data = await api<Job>(`/jobs/${id}`);
        if (cancelled) return;
        setJob(data);
        if (data.status === 'completed')
          router.replace(`/branch/${data.branch_id}`);
      } catch (error) {
        if (!cancelled) setNotice(message(error));
      } finally {
        pending = false;
      }
    }
    void poll();
    const interval = setInterval(() => {
      void poll();
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [page, id, user, router]);
  async function action(run: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    try {
      await run();
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }
  async function login(event: FormEvent) {
    event.preventDefault();
    const target = publicReturnPath(
      new URLSearchParams(window.location.search).get('returnTo'),
    );
    // A Turnstile token is single-use: it goes to exactly one request.
    const captcha = { siteKey: turnstileSiteKey, token: captchaToken };
    setCaptchaToken('');
    setMailSent(null);
    // A "What if…?" line kept with the account (written before signing up,
    // maybe in another browser) also leads to the story starter.
    let waitingLine = false;
    await action(async () => {
      if (signup && allowSignup) {
        const { data, error } = await signUpWithPassword(
          supabase().auth,
          {
            email,
            password,
            emailRedirectTo:
              window.location.origin +
              loginRedirectPath(target, rememberedInvite()),
            acquisition: currentAcquisition(),
            consent: signupConsent(),
            premise: peekPendingPremise(),
          },
          captcha,
        );
        if (error) throw error;
        if (!data.session) {
          const sentAt = Date.now();
          setClock(sentAt);
          setMailSent({ email, at: sentAt });
          return;
        }
      } else {
        const { data, error } = await signInWithPassword(
          supabase().auth,
          { email, password },
          captcha,
        );
        if (error) throw error;
        waitingLine = !!premiseFromMetadata(data.user?.user_metadata);
      }
      setPassword('');
      navigate(
        target ?? (peekPendingPremise() || waitingLine ? '/start' : '/lives'),
      );
    });
    setCaptchaReset((value) => value + 1);
  }
  async function save() {
    await api('/me/consent', {
      method: 'POST',
      body: JSON.stringify({
        adult,
        acknowledged,
        termsVersion: TERMS_ACCEPTANCE_VERSION,
      }),
    });
    const saved = await api<{ revision: number }>('/profile/draft', {
      method: 'PATCH',
      body: JSON.stringify({
        revision,
        answers,
        relationships:
          answers.noCloseRelationships === true ? [] : relationships,
      }),
    });
    setRevision(saved.revision);
    return saved.revision;
  }
  async function nextStep() {
    await action(async () => {
      await save();
      setStep((value) => Math.min(value + 1, 4));
    });
  }
  async function createFuture() {
    await action(async () => {
      const snapshot = JSON.stringify({
        locale: resolveEnabledLocale(locale),
        answers,
        relationships:
          answers.noCloseRelationships === true ? [] : relationships,
      });
      if (futureRequest.current?.snapshot !== snapshot) {
        const saved = await save();
        const committed = await api<{
          profileVersionId: string;
          version: number;
          profile: Profile;
        }>('/profile/draft/commit', {
          method: 'POST',
          body: JSON.stringify({ revision: saved }),
        });
        setVersion({
          id: committed.profileVersionId,
          version_no: committed.version,
          snapshot: committed.profile,
        });
        futureRequest.current = {
          snapshot,
          profileVersionId: committed.profileVersionId,
          key: crypto.randomUUID(),
        };
      }
      const request = futureRequest.current!;
      const generated = await api<{ jobId: string }>('/futures', {
        method: 'POST',
        headers: { 'Idempotency-Key': request.key },
        body: JSON.stringify({
          profileVersionId: request.profileVersionId,
          horizonYears: 10,
          mode: 'baseline',
          locale: resolveEnabledLocale(locale),
        }),
      });
      futureRequest.current = null;
      navigate(`/job/${generated.jobId}`);
    });
  }
  async function resolve(decisionId: string, optionId: string) {
    await action(async () => {
      if (
        decisionRequest.current?.decisionId !== decisionId ||
        decisionRequest.current?.optionId !== optionId
      )
        decisionRequest.current = {
          decisionId,
          optionId,
          key: crypto.randomUUID(),
        };
      const created = await api<{ jobId: string }>(
        `/decisions/${decisionId}/resolve`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': decisionRequest.current.key },
          body: JSON.stringify({ type: 'option', optionId }),
        },
      );
      decisionRequest.current = null;
      navigate(`/job/${created.jobId}`);
    });
  }
  function questionField(question: Question) {
    const value = answers[question.key];
    const update = (answer: string | number | boolean | string[]) => {
      setAnswers((current) => ({ ...current, [question.key]: answer }));
    };
    return (
      <label
        className={`field ${question.type === 'ranking' ? 'wide' : ''}`}
        key={question.key}
      >
        <span>{question.label}</span>
        {question.type === 'select' && (
          <select
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => update(e.target.value)}
          >
            <option value="">{t('common.choose')}</option>
            {question.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
        {question.type === 'text' && (
          <input
            value={typeof value === 'string' ? value : ''}
            maxLength={
              question.key === 'region' || question.key === 'workDomain'
                ? 80
                : 160
            }
            onChange={(e) => update(e.target.value)}
            placeholder={
              question.key === 'goalTitle' ? t('profile.goalExample') : ''
            }
          />
        )}
        {question.type === 'number' && (
          <input
            type="number"
            min={0}
            max={15}
            value={typeof value === 'number' ? value : ''}
            onChange={(e) => {
              if (e.target.value !== '') update(Number(e.target.value));
            }}
          />
        )}
        {question.type === 'scale' && (
          <>
            <input
              aria-label={question.label}
              type="range"
              min={0}
              max={100}
              value={typeof value === 'number' ? value : 50}
              onChange={(e) => update(Number(e.target.value))}
            />
            <div className="range-labels">
              <span>{t('common.low')}</span>
              <span>
                {typeof value === 'number'
                  ? `${value} / 100`
                  : t('profile.unanswered')}
              </span>
              <span>{t('common.high')}</span>
            </div>
            {value === undefined && (
              <button
                type="button"
                className="text-button"
                onClick={() => update(50)}
              >
                {t('profile.chooseMiddle')}
              </button>
            )}
          </>
        )}
        {question.type === 'boolean' && (
          <div className="checkbox">
            <input
              type="checkbox"
              checked={value === true}
              onChange={(e) => update(e.target.checked)}
            />
            <span>{t('common.yes')}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => update(false)}
            >
              {t('profile.hasRelationships')}
            </button>
          </div>
        )}
        {question.type === 'ranking' && (
          <div className="chips">
            {question.options?.map((option) => {
              const selected = Array.isArray(value) ? value : [];
              const rank = selected.indexOf(option.value);
              return (
                <button
                  type="button"
                  key={option.value}
                  className={`chip ${rank >= 0 ? 'selected' : ''}`}
                  onClick={() => {
                    if (rank >= 0)
                      update(selected.filter((item) => item !== option.value));
                    else if (selected.length < 5)
                      update([...selected, option.value]);
                  }}
                >
                  {rank >= 0 ? `${rank + 1}. ` : ''}
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
        {question.help && <small>{question.help}</small>}
      </label>
    );
  }
  const decisionPanel = (decision: Decision) => (
    <div className="decision" key={decision.id}>
      <div className="eyebrow">{t('story.nextDecision')}</div>
      <h3 lang={branch?.content_locale}>{decision.prompt}</h3>
      {decision.options.map((option) => (
        <button
          className="option"
          key={option.id}
          disabled={busy}
          onClick={() => {
            void resolve(decision.id, option.id);
          }}
        >
          <span lang={branch?.content_locale}>{option.payload.label}</span>
          <small lang={branch?.content_locale}>
            {option.payload.description}
          </small>
        </button>
      ))}
      <p className="subtle" style={{ marginTop: 15 }}>
        {t('story.decisionHelp')}
      </p>
    </div>
  );
  const completedQuestions = questionnaire.questions.filter(
    (q) => answers[q.key] !== undefined && answers[q.key] !== '',
  ).length;
  const protectedPage = [
    'lives',
    'start',
    'life',
    'preview',
    'onboarding',
    'profile',
    'futures',
    'branch',
    'job',
    'settings',
    'feedback',
    'connections',
  ].includes(page);
  return (
    <>
      <header>
        <button className="brand" onClick={() => navigate('/')}>
          <span className="brand-icon">
            <GitBranch size={23} />
          </span>
          alterward
          <span
            style={{
              fontSize: 10,
              letterSpacing: 1,
              color: '#889280',
              alignSelf: 'start',
              marginTop: 3,
            }}
          >
            ALPHA
          </span>
        </button>
        <div className="header-actions">
          <LanguageSelect />
          <nav className="nav" aria-label={t('nav.main')}>
            {user ? (
              <>
                <div
                  id="app-nav-links"
                  className={`nav-links${menuOpen ? ' open' : ''}`}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setMenuOpen(false);
                  }}
                >
                  {publicAreas.discover && (
                    <a href="/discover">{t('nav.discover')}</a>
                  )}
                  {publicAreas.scenarios && (
                    <a href="/scenarios">{t('nav.scenarios')}</a>
                  )}
                  {publicAreas.saved && <a href="/saved">{t('nav.saved')}</a>}
                  <button
                    className={
                      page === 'lives' || page === 'futures' ? 'active' : ''
                    }
                    aria-current={page === 'lives' ? 'page' : undefined}
                    onClick={() => navigate('/lives')}
                  >
                    {t('nav.lives')}
                  </button>
                  <button
                    className={
                      page === 'start' || page === 'onboarding' ? 'active' : ''
                    }
                    aria-current={page === 'start' ? 'page' : undefined}
                    onClick={() => navigate('/start')}
                  >
                    {t('nav.startLife')}
                  </button>
                  {sharedEnabled && (
                    <button
                      className={page === 'connections' ? 'active' : ''}
                      onClick={() => navigate('/connections')}
                    >
                      Connections
                    </button>
                  )}
                  {publicAreas.publications && (
                    <button onClick={() => navigate('/publications')}>
                      {t('nav.publications')}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="menu-toggle"
                  aria-expanded={menuOpen}
                  aria-controls="app-nav-links"
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setMenuOpen(false);
                  }}
                  aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  {menuOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
              </>
            ) : (
              <button onClick={() => navigate('/privacy')}>
                {t('nav.privacy')}
              </button>
            )}
            {user ? (
              <ProfileMenu
                email={user}
                onSignOut={() =>
                  action(async () => {
                    await supabase().auth.signOut();
                    navigate('/');
                  })
                }
              />
            ) : (
              <button className="login" onClick={() => navigate('/login')}>
                {t('auth.signInShort')}
                <ArrowUpRight size={12} />
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="shell">
        {notice && (
          <div role="alert" className="notice error">
            {notice}
          </div>
        )}
        {protectedPage && authReady && !user ? (
          <div className="panel narrow">
            <Lock color="#2d6347" />
            <h1>{t('auth.privateStory')}</h1>
            <p>{t('auth.signInToContinue')}</p>
            <button className="primary" onClick={() => navigate('/login')}>
              {t('auth.signIn')}
              <ArrowRight size={16} />
            </button>
          </div>
        ) : protectedPage && gated && user && !showsContent(admission.state) ? (
          <AdmissionPanel
            admission={admission}
            onSignOut={() => {
              void action(async () => {
                await supabase().auth.signOut();
                navigate('/');
              });
            }}
          />
        ) : (
          <>
            {identity && ['lives', 'start', 'life'].includes(page) && (
              <LifeExperience
                key={`${page}:${id ?? ''}:${identity.id}:${identity.email}`}
                page={page}
                id={id}
                user={identity.email}
                userId={identity.id}
                sharedEnabled={sharedEnabled}
                singlePageStoryStart={singlePageStoryStart}
                publicationsEnabled={publicAreas.publications}
              />
            )}
            {page === 'connections' && user && (
              <ConnectionsExperience
                key={`${id ?? ''}:${user}`}
                id={id}
                inviteCode={inviteCode}
              />
            )}
            {page === 'preview' && user && id && (
              <PublicPreviewEditor key={`${id}:${user}`} branchId={id} />
            )}
            {page === 'feedback' && user && <FeedbackForm key={user} />}
            {page === 'home' && (
              <>
                <section className="hero">
                  <div>
                    <div className="eyebrow">{t('home.eyebrow')}</div>
                    <h1>
                      {t('home.oneLife')}
                      <br />
                      {t('home.many')} <em>{t('home.possibilities')}</em>
                    </h1>
                    <p className="intro">{t('home.introduction')}</p>
                    <form
                      className="what-if"
                      noValidate
                      onSubmit={(event) => {
                        event.preventDefault();
                        const line = whatIf.trim();
                        if (line && !premiseReady(line)) {
                          setWhatIfShort(true);
                          return;
                        }
                        if (line) savePendingPremise(line);
                        navigate(
                          user ? '/start' : allowSignup ? '/signup' : '/login',
                        );
                      }}
                    >
                      <label htmlFor="what-if-line">
                        {t('home.whatIfLabel')}
                      </label>
                      <div className="what-if-row">
                        <input
                          id="what-if-line"
                          type="text"
                          maxLength={PREMISE_MAX}
                          autoComplete="off"
                          placeholder={t('home.whatIfPlaceholder')}
                          value={whatIf}
                          aria-describedby="what-if-hint"
                          aria-invalid={whatIfShort || undefined}
                          onChange={(event) => {
                            setWhatIf(event.target.value);
                            setWhatIfShort(false);
                          }}
                        />
                        <button className="primary" type="submit">
                          {t('home.start')}
                          <ArrowUpRight size={17} />
                        </button>
                      </div>
                      <small
                        id="what-if-hint"
                        className={whatIfShort ? 'what-if-error' : undefined}
                      >
                        {whatIfShort
                          ? t('home.whatIfTooShort')
                          : t('home.whatIfHint')}
                      </small>
                    </form>
                    <div className="hero-actions">
                      <button
                        className="text-button"
                        onClick={() =>
                          document
                            .getElementById('how')
                            ?.scrollIntoView({ behavior: 'smooth' })
                        }
                      >
                        {t('home.howItWorks')}
                        <ArrowRight size={13} />
                      </button>
                    </div>
                    {!user && (
                      <p className="free-chapter">{t('home.freeChapter')}</p>
                    )}
                    <div className="fineprint">
                      <Lock size={12} />
                      {t('home.notes')}
                    </div>
                    <p className="fineprint fiction-note">
                      {t('home.fictionNote')}
                    </p>
                  </div>
                  <div
                    className="orbit"
                    aria-label={t('home.illustrationLabel')}
                  >
                    <span className="illustration-label">
                      {t('home.illustrationHeading')}
                    </span>
                    <svg
                      className="tree"
                      viewBox="0 0 500 500"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M325 463 C310 385 252 380 249 292 C247 226 159 226 126 143"
                        stroke="#668960"
                        strokeWidth="2"
                      />
                      <path
                        d="M249 292 C285 232 346 286 374 225"
                        stroke="#759a66"
                        strokeWidth="2"
                      />
                      <path
                        d="M272 366 C220 351 180 361 136 355"
                        stroke="#91aa7f"
                        strokeWidth="2"
                        strokeDasharray="5 6"
                      />
                      <circle cx="249" cy="292" r="7" fill="#2d6347" />
                      <circle cx="126" cy="143" r="4" fill="#2d6347" />
                      <circle cx="374" cy="225" r="4" fill="#2d6347" />
                      <circle cx="136" cy="355" r="4" fill="#2d6347" />
                    </svg>
                    <div className="path-card one">
                      <small>{t('home.cityBadge')}</small>
                      <h3>{t('home.cityTitle')}</h3>
                      <p>{t('home.cityDescription')}</p>
                    </div>
                    <div className="path-card two">
                      <small>{t('home.ideaBadge')}</small>
                      <h3>{t('home.ideaTitle')}</h3>
                      <p>{t('home.ideaDescription')}</p>
                    </div>
                    <div className="path-card three">
                      <small>{t('home.changeBadge')}</small>
                      <h3>{t('home.changeTitle')}</h3>
                      <p>{t('home.changeDescription')}</p>
                    </div>
                    <div className="root-node">
                      <Compass size={14} />
                      {t('home.present')}
                    </div>
                  </div>
                </section>
                <section className="principles" id="how">
                  <div className="principle">
                    <Compass size={22} />
                    <div>
                      <h3>{t('home.personalTitle')}</h3>
                      <p>{t('home.personalDescription')}</p>
                    </div>
                  </div>
                  <div className="principle">
                    <GitBranch size={22} />
                    <div>
                      <h3>{t('home.choiceTitle')}</h3>
                      <p>{t('home.choiceDescription')}</p>
                    </div>
                  </div>
                  <div className="principle">
                    <ShieldCheck size={22} />
                    <div>
                      <h3>{t('home.privateTitle')}</h3>
                      <p>{t('home.privateDescription')}</p>
                    </div>
                  </div>
                </section>
                <section className="samples" aria-labelledby="samples-title">
                  <h2 id="samples-title">{t('home.samplesTitle')}</h2>
                  <p>{t('home.samplesIntro')}</p>
                  <div className="sample-cards">
                    {SAMPLE_STORIES.map((story) => (
                      <a
                        key={story.key}
                        className="sample-card"
                        href={`/official-lives/${story.slug}`}
                      >
                        <small>{t(story.category)}</small>
                        <h3 lang="en">{story.title}</h3>
                        <p>{t(story.description)}</p>
                        <span className="read">
                          {t('home.sampleRead')}
                          <ArrowRight size={13} aria-hidden="true" />
                        </span>
                      </a>
                    ))}
                  </div>
                </section>
                <p className="subtle" style={{ marginTop: 30 }}>
                  {t('home.illustrationNote')}
                </p>
              </>
            )}
            {authPage && (
              <section className="panel narrow">
                <div className="eyebrow">{t('auth.eyebrow')}</div>
                <h1>
                  {signup ? t('auth.signUpTitle') : t('auth.welcomeBack')}
                </h1>
                <p>
                  {signup
                    ? t('auth.signUpDescription')
                    : t('auth.signInDescription')}
                </p>
                {signup && (
                  <p className="free-chapter">{t('auth.signUpFreeChapter')}</p>
                )}
                {signup && invited && (
                  <p className="notice" role="status">
                    {t('referral.signupNotice')}
                  </p>
                )}
                {pendingPremise && (
                  <div className="notice success what-if-saved" role="status">
                    <p>{t('auth.pendingPremise')}</p>
                    <q>{pendingPremise}</q>
                  </div>
                )}
                {!authConfigured ? (
                  <div className="notice">{t('auth.notConfigured')}</div>
                ) : (
                  <form
                    onSubmit={(event) => {
                      void login(event);
                    }}
                  >
                    <label className="field">
                      <span>{t('auth.email')}</span>
                      <input
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>{t('auth.password')}</span>
                      <input
                        type="password"
                        minLength={10}
                        required
                        autoComplete={
                          signup ? 'new-password' : 'current-password'
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        aria-describedby={
                          signup ? 'signup-password-rule' : undefined
                        }
                      />
                      {signup && (
                        <small id="signup-password-rule">
                          {t('auth.passwordRule')}
                        </small>
                      )}
                    </label>
                    {signup && (
                      <>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            required
                            checked={signupAdult}
                            onChange={(event) =>
                              setSignupAdult(event.target.checked)
                            }
                          />
                          <span>{t('admission.adult')}</span>
                        </label>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            required
                            checked={signupAccepted}
                            onChange={(event) =>
                              setSignupAccepted(event.target.checked)
                            }
                          />
                          <span>
                            {t('admission.acceptPrefix')}{' '}
                            <a
                              href="/terms"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {t('legal.termsLink')}
                            </a>{' '}
                            {t('admission.acceptMiddle')}{' '}
                            <a
                              href="/privacy-notice"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {t('legal.privacyLink')}
                            </a>
                            {t('admission.acceptSuffix')}
                          </span>
                        </label>
                      </>
                    )}
                    {turnstileSiteKey !== null && (
                      <>
                        <TurnstileWidget
                          siteKey={turnstileSiteKey}
                          resetCounter={captchaReset}
                          onToken={setCaptchaToken}
                        />
                        <p className="fineprint">{t('auth.captchaNote')}</p>
                      </>
                    )}
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        (signup &&
                          mailSent === null &&
                          (!signupAdult || !signupAccepted)) ||
                        (signup && mailSent !== null && resendLeft > 0) ||
                        !captchaSatisfied(turnstileSiteKey, captchaToken)
                      }
                    >
                      {busy ? (
                        t('common.pleaseWait')
                      ) : signup && mailSent ? (
                        resendLeft > 0 ? (
                          <>
                            <Check size={16} /> {t('auth.mailSentButton')}
                          </>
                        ) : (
                          t('auth.mailResendButton')
                        )
                      ) : signup ? (
                        t('auth.createAccount')
                      ) : (
                        t('auth.signIn')
                      )}{' '}
                      {!(signup && mailSent && resendLeft > 0) && (
                        <ArrowRight size={16} />
                      )}
                    </button>
                    {signup && mailSent && (
                      <div
                        ref={mailSentRef}
                        className="notice success"
                        role="status"
                        aria-live="polite"
                        data-mail-sent="true"
                        style={{ marginTop: 16 }}
                      >
                        <strong>
                          {t('auth.mailSentTitle', { email: mailSent.email })}
                        </strong>
                        <br />
                        {t('auth.mailSentBody')}
                        {resendLeft > 0 && (
                          <>
                            <br />
                            <span className="subtle">
                              {t('auth.mailResendWait', {
                                seconds: resendLeft,
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </form>
                )}
                {allowSignup && (
                  <button
                    className="text-button"
                    style={{ marginTop: 20 }}
                    onClick={() => {
                      setMailSent(null);
                      navigate(signup ? '/login' : '/signup');
                    }}
                  >
                    {signup ? t('auth.haveAccount') : t('auth.needAccount')}
                  </button>
                )}
                {!allowSignup && <p>{t('auth.registrationClosed')}</p>}
                <p>
                  <a href="/account-access">
                    Account access and password recovery
                  </a>
                </p>
              </section>
            )}
            {(page === 'onboarding' || page === 'profile') && user && (
              <>
                <div className="page-head">
                  <div>
                    <div className="eyebrow">{t('profile.eyebrow')}</div>
                    <h1>{t('profile.title')}</h1>
                    <p>{t('profile.description')}</p>
                  </div>
                  <span className="badge">
                    {completedQuestions} / {questionnaire.questions.length}{' '}
                    {t('profile.answers')}
                  </span>
                </div>
                <div className="progress">
                  <div
                    style={{
                      width: `${(completedQuestions / questionnaire.questions.length) * 100}%`,
                    }}
                  />
                </div>
                <div className="step-layout">
                  <aside className="steps" aria-label={t('profile.sections')}>
                    {sections.map((section, index) => (
                      <button
                        key={section}
                        className={step === index ? 'active' : ''}
                        onClick={() => setStep(index)}
                      >
                        <span className="step-number">{index + 1}</span>
                        {section}
                      </button>
                    ))}
                  </aside>
                  <section className="panel">
                    {step === 0 && (
                      <>
                        <div className="notice">
                          {t('profile.consentNotice')}
                        </div>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={adult}
                            onChange={(e) => setAdult(e.target.checked)}
                          />
                          <span>{t('profile.adult')}</span>
                        </label>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={acknowledged}
                            onChange={(e) => setAcknowledged(e.target.checked)}
                          />
                          <span>
                            {t('profile.readPrivacy')}{' '}
                            <button
                              className="text-button"
                              onClick={() =>
                                window.open(
                                  '/privacy',
                                  '_blank',
                                  'noopener,noreferrer',
                                )
                              }
                            >
                              {t('profile.privacyLink')}
                            </button>
                            {t('profile.understandAI')}
                          </span>
                        </label>
                      </>
                    )}
                    <div className="form-grid">
                      {step < 4 &&
                        (questionnaire.questions as Question[])
                          .filter(
                            (question) => question.section === sections[step],
                          )
                          .map(questionField)}
                    </div>
                    {step === 3 && answers.noCloseRelationships !== true && (
                      <>
                        <h3 style={{ marginTop: 20, fontSize: 17 }}>
                          {t('profile.relationshipsTitle')}
                        </h3>
                        <p className="subtle">
                          {t('profile.relationshipsHelp')}
                        </p>
                        {relationships.map((relationship, index) => (
                          <div className="relation-row" key={relationship.id}>
                            <input
                              aria-label={t('relationship.label', {
                                number: index + 1,
                              })}
                              maxLength={50}
                              value={relationship.label}
                              onChange={(e) =>
                                setRelationships((current) =>
                                  current.map((r, i) =>
                                    i === index
                                      ? { ...r, label: e.target.value }
                                      : r,
                                  ),
                                )
                              }
                            />
                            <select
                              aria-label={t('relationship.type', {
                                number: index + 1,
                              })}
                              value={relationship.type}
                              onChange={(e) =>
                                setRelationships((current) =>
                                  current.map((r, i) =>
                                    i === index
                                      ? {
                                          ...r,
                                          type: e.target
                                            .value as Profile['relationships'][number]['type'],
                                        }
                                      : r,
                                  ),
                                )
                              }
                            >
                              <option value="friend">
                                {t('relationship.friend')}
                              </option>
                              <option value="partner">
                                {t('relationship.partner')}
                              </option>
                              <option value="family">
                                {t('relationship.family')}
                              </option>
                              <option value="colleague">
                                {t('relationship.colleague')}
                              </option>
                              <option value="other">
                                {t('relationship.other')}
                              </option>
                            </select>
                            <button
                              className="text-button"
                              onClick={() =>
                                setRelationships((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                            >
                              {t('common.remove')}
                            </button>
                          </div>
                        ))}
                        <button
                          className="secondary"
                          disabled={relationships.length >= 12}
                          onClick={() =>
                            setRelationships((current) => [
                              ...current,
                              {
                                id: crypto.randomUUID(),
                                label: t('relationship.defaultName', {
                                  number: current.length + 1,
                                }),
                                type: 'friend',
                                closeness: 50,
                                support: 50,
                                conflict: 0,
                              },
                            ])
                          }
                        >
                          <Plus size={14} />
                          {t('profile.addRelationship')}
                        </button>
                      </>
                    )}
                    {step === 4 && (
                      <>
                        <div className="eyebrow">
                          {t('profile.reviewEyebrow')}
                        </div>
                        <h2 style={{ margin: '15px 0 25px' }}>
                          {t('profile.reviewTitle')}
                        </h2>
                        <div className="form-grid">
                          {(questionnaire.questions as Question[])
                            .filter(
                              (q) => q.type !== 'scale' && q.type !== 'boolean',
                            )
                            .map((q) => (
                              <div className="field" key={q.key}>
                                <span>{q.label}</span>
                                <p className="subtle">
                                  {Array.isArray(answers[q.key])
                                    ? (answers[q.key] as string[])
                                        .map(
                                          (value) =>
                                            q.options?.find(
                                              (option) =>
                                                option.value === value,
                                            )?.label ?? value,
                                        )
                                        .join(' → ')
                                    : (q.options?.find(
                                        (option) =>
                                          option.value === answers[q.key],
                                      )?.label ??
                                      String(
                                        answers[q.key] ??
                                          t('profile.unanswered'),
                                      ))}
                                </p>
                              </div>
                            ))}
                        </div>
                        <p className="subtle">
                          {t('profile.temperamentSummary')}{' '}
                          {
                            questionnaire.questions.filter(
                              (q) =>
                                q.section === t('profile.temperament') &&
                                answers[q.key] !== undefined,
                            ).length
                          }{' '}
                          {t('profile.traitAnswers')}
                          {relationships.length}
                          {t('profile.relationshipCount')}
                          {version
                            ? t('profile.previousVersion', {
                                version: version.version_no,
                              })
                            : ''}
                        </p>
                        <div className="notice" style={{ marginTop: 25 }}>
                          {t('profile.generationNotice')}
                        </div>
                      </>
                    )}
                    <div className="actions">
                      {step > 0 && (
                        <button
                          className="secondary"
                          onClick={() => setStep((value) => value - 1)}
                        >
                          {t('common.back')}
                        </button>
                      )}
                      <button
                        className="text-button"
                        disabled={busy || !adult || !acknowledged}
                        onClick={() => {
                          void action(async () => {
                            await save();
                            setNotice(t('profile.saved'));
                          });
                        }}
                      >
                        {t('common.save')}
                      </button>
                      {step < 4 ? (
                        <button
                          className="primary"
                          disabled={busy || !adult || !acknowledged}
                          onClick={() => {
                            void nextStep();
                          }}
                        >
                          {t('profile.saveContinue')}
                          <ArrowRight size={15} />
                        </button>
                      ) : (
                        <button
                          className="primary"
                          disabled={busy || !adult || !acknowledged}
                          onClick={() => {
                            void createFuture();
                          }}
                        >
                          {t('profile.generate')}
                          <Sparkles size={15} />
                        </button>
                      )}
                    </div>
                  </section>
                </div>
              </>
            )}
            {page === 'futures' && user && (
              <>
                <div className="page-head">
                  <div>
                    <div className="eyebrow">{t('lives.eyebrow')}</div>
                    <h1>{t('lives.title')}</h1>
                    <p>{t('lives.description')}</p>
                  </div>
                  <button
                    className="primary"
                    onClick={() => navigate('/onboarding')}
                  >
                    <Plus size={16} />
                    {t('lives.new')}
                  </button>
                </div>
                {futures.length ? (
                  <div className="card-grid">
                    {futures.map((item) => (
                      <button
                        key={item.id}
                        className="future-card"
                        onClick={() =>
                          navigate(
                            item.status !== 'completed' && item.job_id
                              ? `/job/${item.job_id}`
                              : `/branch/${item.root_branch_id}`,
                          )
                        }
                      >
                        <GitBranch color="#2d6347" size={22} />
                        <span className="badge">
                          {item.status === 'completed'
                            ? t('status.completed')
                            : item.status === 'failed'
                              ? t('status.failed')
                              : t('status.generating')}
                        </span>
                        <h2>{item.title}</h2>
                        <p>
                          {formatDate(item.created_at, locale)}{' '}
                          {t('lives.horizon')}
                        </p>
                        <ArrowUpRight size={16} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    <BookOpen size={30} />
                    <h2 style={{ marginTop: 20 }}>{t('lives.emptyTitle')}</h2>
                    <p>{t('lives.emptyDescription')}</p>
                    <button
                      className="primary"
                      style={{ marginTop: 25 }}
                      onClick={() => navigate('/onboarding')}
                    >
                      {t('lives.begin')}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}
              </>
            )}
            {page === 'job' && user && (
              <div className="generation">
                <div className="eyebrow" style={{ justifyContent: 'center' }}>
                  {t('job.eyebrow')}
                </div>
                {job?.status === 'failed' ? (
                  <>
                    <h1>{t('job.failed')}</h1>
                    <p>
                      {errorMessage(locale, job.error_code ?? 'REQUEST_FAILED')}
                    </p>
                    <button
                      className="primary"
                      style={{ marginTop: 25 }}
                      onClick={() => navigate('/onboarding')}
                    >
                      {t('job.backToProfile')}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="spinner" />
                    <h1>{t('job.title')}</h1>
                    <p>{t('job.description')}</p>
                    <div className="stage-list">
                      {[
                        ['QUEUED', t('job.queued')],
                        ['SIMULATING_EVENTS', t('job.events')],
                        ['WRITING_CHAPTERS', t('job.chapters')],
                        ['CHECKING_STORY', t('job.check')],
                        ['PERSISTING', t('job.save')],
                      ].map(([key, label]) => (
                        <div
                          key={key}
                          className={job?.stage === key ? 'done' : ''}
                        >
                          {job?.stage === key ? '●' : '○'} {label}
                        </div>
                      ))}
                    </div>
                    <p className="subtle">{t('job.resumeHelp')}</p>
                  </>
                )}
              </div>
            )}
            {page === 'branch' &&
              user &&
              (branch ? (
                <>
                  <div className="page-head">
                    <div>
                      <div className="eyebrow">{t('story.eyebrow')}</div>
                      <h1>{branchName(branch)}</h1>
                      <p>{t('story.profileVersion')}</p>
                      <p className="subtle">
                        {t('story.language')}:{' '}
                        {languages[branch.content_locale].nativeName}
                      </p>
                    </div>
                    <button
                      className="secondary"
                      onClick={() => navigate('/futures')}
                    >
                      {t('nav.lives')}
                      <GitBranch size={14} />
                    </button>
                  </div>
                  {branch.content_locale !== locale && (
                    <div className="notice">
                      {t('story.originalLanguage', {
                        language: languages[branch.content_locale].nativeName,
                      })}
                    </div>
                  )}
                  {future && (
                    <div className="tabs" aria-label={t('story.chooseBranch')}>
                      {future.branches.map((item) => (
                        <button
                          key={item.id}
                          className={item.id === branch.id ? 'active' : ''}
                          onClick={() =>
                            navigate(
                              item.status !== 'completed' && item.job_id
                                ? `/job/${item.job_id}`
                                : `/branch/${item.id}`,
                            )
                          }
                        >
                          {branchName(item)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="tabs" aria-label={t('story.views')}>
                    <button
                      className={tab === 'story' ? 'active' : ''}
                      onClick={() => setTab('story')}
                    >
                      {t('story.story')}
                    </button>
                    <button
                      className={tab === 'timeline' ? 'active' : ''}
                      onClick={() => setTab('timeline')}
                    >
                      {t('story.timeline')}
                    </button>
                    <button
                      className={tab === 'compare' ? 'active' : ''}
                      onClick={() => setTab('compare')}
                    >
                      {t('story.compare')}
                    </button>
                  </div>
                  {branch.status !== 'completed' ? (
                    <div className="notice">
                      {branch.status === 'failed'
                        ? t('story.failed')
                        : t('story.generatingHelp')}
                      {branch.job_id && (
                        <button
                          className="text-button"
                          onClick={() => navigate(`/job/${branch.job_id}`)}
                        >
                          {t('story.generationStatus')}
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {tab === 'story' && (
                        <div className="story">
                          {branch.chapters.map(
                            ({ id: chapterId, payload: chapter }) => (
                              <article
                                className="chapter panel"
                                key={chapterId}
                              >
                                <div className="eyebrow">
                                  {t('story.chapter', {
                                    number: chapter.chapterNo,
                                  })}
                                </div>
                                <h2 lang={branch.content_locale}>
                                  {chapter.title}
                                </h2>
                                <p
                                  className="lead"
                                  lang={branch.content_locale}
                                >
                                  {chapter.lead}
                                </p>
                                <div
                                  className="prose"
                                  lang={branch.content_locale}
                                >
                                  {chapter.body}
                                </div>
                                {chapter.decisionEventKey &&
                                  branch.decisions
                                    .filter(
                                      (decision) =>
                                        branch.events.find(
                                          (event) =>
                                            event.id === decision.event_id,
                                        )?.canon.key ===
                                        chapter.decisionEventKey,
                                    )
                                    .map(decisionPanel)}
                              </article>
                            ),
                          )}
                          {branch.decisions
                            .filter(
                              (decision) =>
                                !branch.chapters.some(
                                  (chapter) =>
                                    chapter.payload.decisionEventKey ===
                                    branch.events.find(
                                      (event) => event.id === decision.event_id,
                                    )?.canon.key,
                                ),
                            )
                            .map(decisionPanel)}
                        </div>
                      )}
                      {tab === 'timeline' && (
                        <div className="timeline">
                          {branch.events.map((event) => (
                            <article className="event panel" key={event.id}>
                              <span className="badge">
                                {formatDate(event.effective_at, locale)}
                                {event.inherited
                                  ? t('story.sharedHistory')
                                  : ''}
                              </span>
                              <h3 lang={branch.content_locale}>
                                {event.canon.title}
                              </h3>
                              <p lang={branch.content_locale}>
                                {event.canon.summary}
                              </p>
                              <details>
                                <summary>{t('story.why')}</summary>
                                {event.canon.causes.map((cause, index) => (
                                  <p key={index} lang={branch.content_locale}>
                                    {cause.explanation}
                                  </p>
                                ))}
                                <p>{t('story.causeNote')}</p>
                              </details>
                              {branch.decisions
                                .filter(
                                  (decision) => decision.event_id === event.id,
                                )
                                .map(decisionPanel)}
                            </article>
                          ))}
                        </div>
                      )}
                      {tab === 'compare' && (
                        <>
                          <label className="field">
                            <span>{t('story.compareLabel')}</span>
                            <select
                              value={compareBranch?.id ?? ''}
                              onChange={(e) => {
                                const selected = e.target.value;
                                if (selected)
                                  void action(async () =>
                                    setCompareBranch(
                                      await api<Branch>(
                                        `/branches/${selected}`,
                                      ),
                                    ),
                                  );
                                else setCompareBranch(null);
                              }}
                            >
                              <option value="">
                                {t('story.comparePlaceholder')}
                              </option>
                              {future?.branches
                                .filter(
                                  (item) =>
                                    item.id !== branch.id &&
                                    item.status === 'completed',
                                )
                                .map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {branchName(item)}
                                  </option>
                                ))}
                            </select>
                          </label>
                          {compareBranch ? (
                            <div className="compare">
                              {[branch, compareBranch].map((item) => (
                                <section className="panel" key={item.id}>
                                  <h3>{branchName(item)}</h3>
                                  {item.events
                                    .filter((event) => !event.inherited)
                                    .map((event) => (
                                      <div className="metric" key={event.id}>
                                        <span lang={item.content_locale}>
                                          {event.canon.title}
                                        </span>
                                        <span>
                                          {event.effective_at.slice(0, 4)}
                                        </span>
                                      </div>
                                    ))}
                                </section>
                              ))}
                            </div>
                          ) : (
                            <p className="subtle">{t('story.compareHelp')}</p>
                          )}
                        </>
                      )}
                    </>
                  )}
                  <p className="subtle" style={{ marginTop: 30 }}>
                    {t('story.disclaimer')}
                  </p>
                </>
              ) : (
                <div className="empty">{t('story.loading')}</div>
              ))}
            {(page === 'privacy' || page === 'settings') && (
              <section
                className="panel privacy-copy"
                style={{ maxWidth: 800, margin: 'auto' }}
              >
                <div className="eyebrow">{t('home.privateTitle')}</div>
                <PrivacyNotice />
                {user && (
                  <>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        void action(async () => {
                          const data = await api('/me/export');
                          const url = URL.createObjectURL(
                            new Blob([JSON.stringify(data, null, 2)], {
                              type: 'application/json',
                            }),
                          );
                          const anchor = document.createElement('a');
                          anchor.href = url;
                          anchor.download = 'alterward-export.json';
                          anchor.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                        });
                      }}
                    >
                      <Download size={15} />
                      {t('privacy.download')}
                    </button>
                    <h2>{t('privacy.deleteTitle')}</h2>
                    <PublicSafetyPanel key={user} />
                    <label className="field">
                      <span>{t('privacy.deletePrompt')}</span>
                      <input
                        value={confirmation}
                        onChange={(e) => setConfirmation(e.target.value)}
                      />
                    </label>
                    <button
                      className="primary danger"
                      disabled={
                        busy || confirmation !== t('privacy.deleteConfirmation')
                      }
                      onClick={() => {
                        void action(async () => {
                          await api('/me', {
                            method: 'DELETE',
                            body: JSON.stringify({ confirmation }),
                          });
                          clearLifeDraftCache();
                          await supabase().auth.signOut();
                          navigate('/');
                        });
                      }}
                    >
                      {t('privacy.delete')}
                    </button>
                  </>
                )}
              </section>
            )}
          </>
        )}
      </main>
      <footer>
        <span>© {new Date().getFullYear()} alterward</span>
        {user && (
          <button className="text-button" onClick={() => navigate('/feedback')}>
            Give feedback
          </button>
        )}
        <a href="/terms">{t('legal.termsLink')}</a>
        <span>{t('footer.note')}</span>
      </footer>
    </>
  );
}
