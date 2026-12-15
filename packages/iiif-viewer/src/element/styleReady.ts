export interface StyleLinkLike {
  rel: string;
  href: string;
  sheet?: unknown;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface StyleDocumentLike {
  querySelector(selector: string): StyleLinkLike | null;
  createElement(tagName: 'link'): StyleLinkLike;
  head: { appendChild(node: StyleLinkLike): unknown } | null;
}

export interface StyleReadyState {
  /** True once the stylesheet has loaded (or failed / timed out so rendering is never blocked forever). */
  ready: boolean;
  /** Resolves when `ready` becomes true. */
  promise: Promise<void>;
}

const STYLE_ATTR = 'data-iiif-viewer-style';
const DEFAULT_TIMEOUT_MS = 3000;

function isLinkLoaded(link: StyleLinkLike): boolean {
  try {
    return Boolean(link.sheet);
  } catch {
    // Accessing .sheet on a cross-origin stylesheet should not throw, but treat it as loaded if it ever does.
    return true;
  }
}

/**
 * Ensures the viewer stylesheet `<link>` is in the document head once per page, and reports when it is ready.
 * Waiting for `promise` before the first render prevents a flash of unstyled controls when the tag script runs
 * before `style.css` arrives. If the host page already linked the stylesheet with `data-iiif-viewer-style`,
 * that link is reused without adding a second one.
 */
export function ensureStyle(
  doc: Document | StyleDocumentLike | undefined,
  href: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): StyleReadyState {
  if (!doc || !doc.head) return { ready: true, promise: Promise.resolve() };

  let link = doc.querySelector(`link[${STYLE_ATTR}]`) as StyleLinkLike | null;
  if (!link) {
    link = doc.createElement('link') as StyleLinkLike;
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute(STYLE_ATTR, '');
    (doc.head as { appendChild(node: StyleLinkLike): unknown }).appendChild(link);
  }

  if (isLinkLoaded(link)) return { ready: true, promise: Promise.resolve() };

  const state: StyleReadyState = { ready: false, promise: Promise.resolve() };
  state.promise = new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      state.ready = true;
      link!.removeEventListener('load', finish);
      link!.removeEventListener('error', finish);
      if (timer !== undefined) clearTimeout(timer);
      resolve();
    };
    const timer = timeoutMs > 0 ? setTimeout(finish, timeoutMs) : undefined;
    link!.addEventListener('load', finish, { once: true });
    link!.addEventListener('error', finish, { once: true });
  });
  return state;
}
