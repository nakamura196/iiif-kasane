import { afterEach, describe, expect, it, vi } from 'vitest';
import { getController } from './authStore';

describe('getController', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is one Controller per probe, and a new content language can be set on it', () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const probe = { id: 'https://example.org/auth-test/probe', access: [] } as never;
    const a = getController(probe, 'ja');
    expect(a.language).toBe('ja');
    const b = getController(probe, 'zh,ja');
    expect(b).toBe(a);
    b.setLocale('zh,ja'); // what the hooks do in an effect
    expect(b.language).toBe('zh,ja');
  });

  it('updates prompt texts when the content language changes for an existing probe', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const probeEn = {
      id: 'https://example.org/auth-test/probe-lang',
      errorHeading: 'Unavailable',
      errorNote: 'Denied',
      access: [
        {
          profile: 'active' as const,
          id: 'https://example.org/login',
          label: 'Log in',
          heading: 'Sign in required',
          note: 'Please sign in.',
          confirmLabel: 'Proceed to login',
          tokenId: 'https://example.org/token',
          tokenErrorHeading: '',
          tokenErrorNote: '',
          logout: { id: 'https://example.org/logout', label: 'Log out' },
        },
      ],
    };
    const probeJa = {
      id: 'https://example.org/auth-test/probe-lang',
      errorHeading: '表示できません',
      errorNote: '拒否',
      access: [
        {
          profile: 'active' as const,
          id: 'https://example.org/login',
          label: 'ログイン',
          heading: 'ログインが必要です',
          note: 'サインインしてください。',
          confirmLabel: 'ログインへ進む',
          tokenId: 'https://example.org/token',
          tokenErrorHeading: '',
          tokenErrorNote: '',
          logout: { id: 'https://example.org/logout', label: 'ログアウト' },
        },
      ],
    };

    const c = getController(probeEn, 'en');
    // Force prompt state with English access service (as after a 401 probe).
    c.state = { phase: 'prompt', epoch: 0, access: probeEn.access[0], logoutOf: probeEn.access[0] };

    let notified = 0;
    const unsub = c.subscribe(() => {
      notified++;
    });

    c.update(probeJa, 'ja');
    unsub();

    expect(c.language).toBe('ja');
    expect(c.probe.access[0].confirmLabel).toBe('ログインへ進む');
    expect(c.state.access?.confirmLabel).toBe('ログインへ進む');
    expect(c.state.access?.heading).toBe('ログインが必要です');
    expect(c.state.logoutOf?.logout?.label).toBe('ログアウト');
    expect(notified).toBeGreaterThan(0);
  });
});
