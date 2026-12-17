import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureStyle, type StyleDocumentLike, type StyleLinkLike } from './styleReady';

function makeFakeLink(initialSheet: unknown = null): StyleLinkLike & {
  attrs: Record<string, string>;
  emit: (event: string) => void;
  listenerCount: (event: string) => number;
} {
  const listeners = new Map<string, Set<() => void>>();
  const attrs: Record<string, string> = {};
  return {
    rel: '',
    href: '',
    sheet: initialSheet,
    attrs,
    setAttribute(name, value) {
      attrs[name] = value;
    },
    addEventListener(type, fn) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(event) {
      for (const fn of [...(listeners.get(event) ?? [])]) fn();
    },
    listenerCount(event) {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

function makeFakeDoc(existing: StyleLinkLike | null = null) {
  const appended: StyleLinkLike[] = [];
  const doc: StyleDocumentLike = {
    querySelector: () => existing ?? appended[0] ?? null,
    createElement: () => makeFakeLink(),
    head: {
      appendChild(node) {
        appended.push(node);
        return node;
      },
    },
  };
  return { doc, appended };
}

describe('ensureStyle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns ready immediately when there is no document', async () => {
    const state = ensureStyle(undefined, 'https://example.org/style.css');
    expect(state.ready).toBe(true);
    await expect(state.promise).resolves.toBeUndefined();
  });

  it('appends a stylesheet link and waits for its load event before marking ready', async () => {
    const { doc, appended } = makeFakeDoc();
    const state = ensureStyle(doc, 'https://example.org/style.css', 5000);

    expect(appended).toHaveLength(1);
    const link = appended[0] as ReturnType<typeof makeFakeLink>;
    expect(link.rel).toBe('stylesheet');
    expect(link.href).toBe('https://example.org/style.css');
    expect(link.attrs['data-iiif-viewer-style']).toBe('');
    expect(state.ready).toBe(false);

    link.emit('load');
    await state.promise;

    expect(state.ready).toBe(true);
    expect(link.listenerCount('load')).toBe(0);
    expect(link.listenerCount('error')).toBe(0);
  });

  it('resolves on error so the viewer still renders when style.css cannot be loaded', async () => {
    const { doc, appended } = makeFakeDoc();
    const state = ensureStyle(doc, 'https://example.org/style.css', 5000);
    const link = appended[0] as ReturnType<typeof makeFakeLink>;

    expect(state.ready).toBe(false);
    link.emit('error');
    await state.promise;

    expect(state.ready).toBe(true);
    expect(link.listenerCount('load')).toBe(0);
    expect(link.listenerCount('error')).toBe(0);
  });

  it('reuses an already-loaded link from the host page without waiting', () => {
    const existing = makeFakeLink({ cssRules: [] });
    const { doc, appended } = makeFakeDoc(existing);
    const state = ensureStyle(doc, 'https://example.org/style.css');

    expect(appended).toHaveLength(0);
    expect(state.ready).toBe(true);
  });

  it('waits on an existing host-page link that is still loading', async () => {
    const existing = makeFakeLink(null);
    const { doc, appended } = makeFakeDoc(existing);
    const state = ensureStyle(doc, 'https://example.org/style.css', 5000);

    expect(appended).toHaveLength(0);
    expect(state.ready).toBe(false);

    existing.emit('load');
    await state.promise;
    expect(state.ready).toBe(true);
  });

  it('falls back after the timeout if neither load nor error fires', async () => {
    vi.useFakeTimers();
    const { doc, appended } = makeFakeDoc();
    const state = ensureStyle(doc, 'https://example.org/style.css', 1000);
    const link = appended[0] as ReturnType<typeof makeFakeLink>;

    expect(state.ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await state.promise;

    expect(state.ready).toBe(true);
    expect(link.listenerCount('load')).toBe(0);
    expect(link.listenerCount('error')).toBe(0);
  });
});
