import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acquisitionFrom,
  captureAcquisition,
  channelFor,
  currentAcquisition,
  resetAcquisitionForTest,
} from '../apps/web/lib/acquisition';
import { signUpWithPassword } from '../apps/web/lib/auth-requests';

afterEach(() => resetAcquisitionForTest());

describe('arrival channel recorded at sign-up', () => {
  it('prefers a valid ref label, then a known referring site', () => {
    expect(channelFor('friends', 'm.facebook.com')).toBe('friends');
    expect(channelFor('Reddit-SP', null)).toBe('reddit-sp');
    expect(channelFor('<script>', 'm.facebook.com')).toBe('facebook');
    expect(channelFor(null, 'old.reddit.com')).toBe('reddit');
    expect(channelFor(null, 'www.google.hu')).toBe('google');
    expect(channelFor(null, 'news.ycombinator.com')).toBe('hn');
    expect(channelFor(null, 'blog.example.org')).toBe('referral');
    expect(channelFor(null, null)).toBe('direct');
  });

  it('keeps only the channel, the referring host and the first path', () => {
    expect(
      acquisitionFrom(
        'https://alterward.com/official-lives/x?ref=ih&utm_source=a#top',
        'https://www.indiehackers.com/post/secret-path?id=7',
      ),
    ).toEqual({
      channel: 'ih',
      referrerHost: 'www.indiehackers.com',
      landingPath: '/official-lives/x',
    });
    // The site's own pages are not a referrer.
    expect(
      acquisitionFrom('https://alterward.com/signup', 'https://alterward.com/'),
    ).toEqual({
      channel: 'direct',
      referrerHost: null,
      landingPath: '/signup',
    });
  });

  it('remembers the first page of the tab in memory, first call wins', () => {
    captureAcquisition('https://alterward.com/?ref=friends', '');
    captureAcquisition(
      'https://alterward.com/signup',
      'https://alterward.com/',
    );
    expect(currentAcquisition()?.channel).toBe('friends');
    // Nothing is written to the device.
    const source = readFileSync('apps/web/lib/acquisition.ts', 'utf8');
    expect(source).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
  });

  it('sends the arrival with the sign-up as account metadata', async () => {
    const signUp = vi.fn(async () => ({ data: {}, error: null }));
    const auth = { signUp } as never;
    await signUpWithPassword(
      auth,
      {
        email: 'reader@example.test',
        password: 'long-enough-password',
        emailRedirectTo: 'https://alterward.com/login',
        acquisition: {
          channel: 'friends',
          referrerHost: null,
          landingPath: '/',
        },
      },
      { siteKey: null, token: '' },
    );
    expect(signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: {
            acquisition: {
              channel: 'friends',
              referrerHost: null,
              landingPath: '/',
            },
          },
        }),
      }),
    );
    signUp.mockClear();
    await signUpWithPassword(
      auth,
      {
        email: 'reader@example.test',
        password: 'long-enough-password',
        emailRedirectTo: 'https://alterward.com/login',
      },
      { siteKey: null, token: '' },
    );
    expect(
      (signUp.mock.calls[0] as unknown as [{ options: object }])[0].options,
    ).not.toHaveProperty('data');
  });

  it('is captured on every page and described in the privacy notice', () => {
    const layout = readFileSync('apps/web/app/layout.tsx', 'utf8');
    const experience = readFileSync(
      'apps/web/components/experience.tsx',
      'utf8',
    );
    const messages = readFileSync('apps/web/lib/i18n/messages.ts', 'utf8');
    expect(layout).toMatch(/<AcquisitionCapture \/>/);
    expect(experience).toMatch(/acquisition: currentAcquisition\(\)/);
    expect(messages).toMatch(/Nothing is stored on your device for this\./);
    expect(messages).toMatch(/Ehhez az eszközödön semmit nem tárolunk\./);
  });
});
