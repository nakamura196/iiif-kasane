// <iiif-kasane iiif-content="..." collection="<url> <url>" locale="ja" content-language="zh" theme="auto" options='{"tab":"metadata","panelOpen":false,"panelPosition":"left","panelTabs":"rail","pager":false,"environment":"none"}'></iiif-kasane>
// Light DOM (no shadow root) so that the host page can set --iiif-viewer-* variables.
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../style.css';
import { decodeContentState } from '../core';
import { Viewer, type ViewerProps } from '../react/Viewer';
// The tag shows every kind of item, 3D Scenes included.
import '../react/scene';
import type { InfoTab } from '../react/layout/panels/Info';
import { ensureStyle } from './styleReady';

// Load style.css from the same directory as this module, once per page.
// (If the page already links it by hand, add data-iiif-viewer-style to that <link> to skip adding another.)
const styleState = ensureStyle(
  typeof document === 'undefined' ? undefined : document,
  new URL('style.css', import.meta.url).href,
);

const TABS: readonly InfoTab[] = ['metadata', 'annotations'];

function parseOptions(raw: string | null): {
  tab?: InfoTab;
  panelOpen?: boolean;
  panelPosition?: ViewerProps['panelPosition'];
  panelTabs?: ViewerProps['panelTabs'];
  pager?: boolean;
  environment?: string;
} {
  if (!raw) return {};
  try {
    const json: unknown = JSON.parse(raw);
    if (typeof json !== 'object' || json === null) return {};
    const { tab, panelOpen, panelPosition, panelTabs, pager, environment } = json as {
      tab?: unknown;
      panelOpen?: unknown;
      panelPosition?: unknown;
      panelTabs?: unknown;
      pager?: unknown;
      environment?: unknown;
    };
    return {
      ...(typeof tab === 'string' && (TABS as readonly string[]).includes(tab) ? { tab: tab as InfoTab } : {}),
      ...(typeof panelOpen === 'boolean' ? { panelOpen } : {}),
      ...(panelPosition === 'left' || panelPosition === 'right' ? { panelPosition } : {}),
      ...(panelTabs === 'rail' || panelTabs === 'top' ? { panelTabs } : {}),
      ...(typeof pager === 'boolean' ? { pager } : {}),
      ...(typeof environment === 'string' ? { environment } : {}),
    };
  } catch {
    return {};
  }
}

/**
 * The `collection` attribute: the Collections walked through to reach iiif-content, top first. Separated by
 * spaces, or a JSON array of strings when it starts with '[' (for a value that has a space in it).
 */
function parseCollection(raw: string | null): string[] {
  const text = (raw ?? '').trim();
  if (text.startsWith('[')) {
    try {
      const json: unknown = JSON.parse(text);
      return Array.isArray(json) ? json.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }
  return text.split(/\s+/).filter(Boolean);
}

export class IiifViewerElement extends HTMLElement {
  static observedAttributes = ['iiif-content', 'collection', 'locale', 'content-language', 'theme', 'options'];

  private root: Root | null = null;
  private container: HTMLDivElement | null = null;
  // Side panel tab: starts from options.tab, then follows the user's clicks.
  private tab: InfoTab | undefined;
  // Content language: starts from the attribute, then follows the reader's choice (an attribute change takes over again).
  // '' is automatic. The prop given to the viewer always follows this value, so setting the attribute back to an
  // earlier value after the reader chose another one still changes the prop.
  private contentLanguage = '';
  // true once the reader has chosen (also "Automatic"): a reconnect keeps it
  private contentLanguageByReader = false;

  connectedCallback() {
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.className = 'iiif-viewer-host';
      this.appendChild(this.container);
    }
    this.tab ??= parseOptions(this.getAttribute('options')).tab;
    if (!this.contentLanguageByReader) this.contentLanguage = this.getAttribute('content-language')?.trim() ?? '';
    // After a reconnect the old root is gone; create a new one.
    this.root ??= createRoot(this.container);
    if (styleState.ready) {
      this.render();
    } else {
      // Wait for style.css before the first render so controls do not flash unstyled.
      void styleState.promise.then(() => {
        if (this.isConnected && this.root) this.render();
      });
    }
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = null;
  }

  attributeChangedCallback(name: string) {
    if (name === 'content-language') {
      // the page set the attribute: it takes over again from the reader's choice
      this.contentLanguageByReader = false;
      this.contentLanguage = this.getAttribute('content-language')?.trim() ?? ''; // absent or empty: automatic
    }
    if (name === 'options') this.tab = parseOptions(this.getAttribute('options')).tab;
    if (this.root && styleState.ready) this.render();
  }

  private render() {
    if (!this.root) return;
    const content = decodeContentState(this.getAttribute('iiif-content'));
    if (!content) {
      this.root.render(
        createElement(
          'div',
          { role: 'alert', style: { padding: '1rem', fontSize: '0.875rem' } },
          'iiif-content is missing or not a manifest URL / content state.',
        ),
      );
      return;
    }
    // the raw values: the viewer decodes them (a content state gives its target) and drops those that are no address
    const collection = parseCollection(this.getAttribute('collection'));
    const lang = this.getAttribute('locale') ?? document.documentElement.lang;
    const locale: ViewerProps['locale'] = lang.toLowerCase().startsWith('en') ? 'en' : 'ja';
    const themeAttr = this.getAttribute('theme');
    const theme: ViewerProps['theme'] =
      themeAttr === 'light' || themeAttr === 'dark' || themeAttr === 'auto' ? themeAttr : 'auto';
    this.root.render(
      createElement(Viewer, {
        iiifContent: content,
        collection,
        // lets the embedding page write the location into its own URL (and give it back as iiif-content + collection)
        onShownChange: (shown) =>
          this.dispatchEvent(new CustomEvent('kasane-shown', { detail: shown, bubbles: true, composed: true })),
        locale,
        contentLanguage: this.contentLanguage,
        // the reader's choice is kept here and told to the embedding page (it may write it into its own URL)
        onContentLanguageChange: (language) => {
          this.contentLanguage = language ?? '';
          this.contentLanguageByReader = true;
          // render again so that the prop follows the reader (a later attribute change is then a change of the prop)
          this.render();
          this.dispatchEvent(
            new CustomEvent('kasane-content-language', { detail: { language }, bubbles: true, composed: true }),
          );
        },
        theme,
        tab: this.tab,
        panelOpen: parseOptions(this.getAttribute('options')).panelOpen,
        panelPosition: parseOptions(this.getAttribute('options')).panelPosition,
        panelTabs: parseOptions(this.getAttribute('options')).panelTabs,
        pager: parseOptions(this.getAttribute('options')).pager,
        environment: parseOptions(this.getAttribute('options')).environment,
        onTabChange: (next) => {
          this.tab = next;
          this.render();
        },
        className: 'h-full',
      }),
    );
  }
}

// The tag is <iiif-kasane>. <iiif-viewer> is the name before 0.3.0; it stays so that pages that already
// embed it keep working. A tag name can be defined only once per page, and the same class cannot be
// defined under two names, so the old name gets a subclass.
if (typeof customElements !== 'undefined') {
  if (!customElements.get('iiif-kasane')) customElements.define('iiif-kasane', IiifViewerElement);
  if (!customElements.get('iiif-viewer')) customElements.define('iiif-viewer', class extends IiifViewerElement {});
}
