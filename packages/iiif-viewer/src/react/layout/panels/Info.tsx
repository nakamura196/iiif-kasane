'use client';

import { useState } from 'react';
import { useAtomValue } from 'jotai';
import type { ContainerInfo, ManifestV4 } from '../../../core';
import { useTranslations } from '../../env';
import ContentLanguageSelect from '../ContentLanguageSelect';
import { withExtraPanels } from '../../panels/registry';
import type { Panel, PanelContext } from '../../panels/types';
import { annotationsAtom, modelInspectionAtom, shownManifestAtom } from '../../atoms';
import { inferenceResultsAtom } from '../../inference/state';
import { localAnnotationPagesAtom, localPageCountOn } from '../../overlays/canvasAnnotationState';
import { CONTENT_SEARCH_SOURCE } from '../../panels/ContentSearchPanel';

// Known tab names. Features add more, so any string is accepted too.
export type InfoTab = 'metadata' | 'annotations' | 'transcript' | (string & {});

export type PanelTabLayout = 'rail' | 'top';

export interface InfoPanelsState {
  ctx: PanelContext;
  available: Panel[];
  active: Panel | undefined;
  selectTab: (next: InfoTab) => void;
  labelOf: (panel: Panel) => string;
}

export function useInfoPanels({
  tab,
  onTabChange,
  container,
  manifest,
  extraPanels,
  hiddenPanels,
}: {
  tab?: InfoTab;
  onTabChange?: (tab: InfoTab) => void;
  container?: ContainerInfo;
  manifest?: ManifestV4 | null;
  extraPanels?: Panel[];
  hiddenPanels?: string[];
}): InfoPanelsState {
  const t = useTranslations('Info');
  const [inner, setInner] = useState<InfoTab | null>(null);
  const annotationCount = useAtomValue(annotationsAtom).length;
  const modelInspection = useAtomValue(modelInspectionAtom);
  const localPages = useAtomValue(localAnnotationPagesAtom);
  const inferenceCount = Object.keys(useAtomValue(inferenceResultsAtom)).length;
  // Text search marks themselves are not counted (else the marks alone would keep the tab).
  const localAnnotationCount = localPages.filter((l) => l.source !== CONTENT_SEARCH_SOURCE).length + inferenceCount;
  // The annotations tab lists only the current Canvas, so whether it shows is decided by the current Canvas too.
  const containerLocalAnnotationCount = localPageCountOn(localPages, container?.id, CONTENT_SEARCH_SOURCE);
  const shown = useAtomValue(shownManifestAtom);
  const ctx: PanelContext = {
    container,
    manifest,
    annotationCount,
    localAnnotationCount,
    containerLocalAnnotationCount,
    modelInspection,
    shown: shown && manifest && shown.manifest === manifest ? shown : undefined,
  };
  const available = withExtraPanels(extraPanels).filter((p) => !hiddenPanels?.includes(p.id) && p.available(ctx));
  const ids = available.map((p) => p.id);
  // "Metadata" also stands for the former "About" tab: old links with ?tab=about go there.
  const asked = tab === 'about' ? 'metadata' : tab;
  const wanted = asked ?? inner ?? ids[0];
  const active = available.find((p) => p.id === wanted) ?? available[0];

  const selectTab = (next: InfoTab) => {
    setInner(next);
    onTabChange?.(next);
  };

  const labelOf = (panel: Panel) => panel.label ?? t(panel.id);

  return { ctx, available, active, selectTab, labelOf };
}

type Props = {
  /** Controlled tab. Without it the component keeps the tab in its own state. */
  tab?: InfoTab;
  onTabChange?: (tab: InfoTab) => void;
  /** The container that is shown. Without it: metadata, and annotations when any are loaded (compare page). */
  container?: ContainerInfo;
  manifest?: ManifestV4 | null;
  /** Tabs added by the host page (links to its own pages etc.), mixed in by order. */
  extraPanels?: Panel[];
  /** Ids of the viewer's own tabs not to show. */
  hiddenPanels?: string[];
  /** 'top' renders horizontal tabs above the panel; 'rail' hides desktop horizontal tabs because PanelRail renders them. */
  tabLayout?: PanelTabLayout;
  /** Precomputed panel state shared with PanelRail so both stay in sync without duplicating hooks. */
  panelsState?: InfoPanelsState;
};

const TAB_CLASS = (active: boolean) =>
  `shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
    active
      ? 'border-blue-500 text-blue-600 dark:text-blue-400'
      : 'border-transparent text-gray-500 dark:text-gray-300 hover:text-gray-700 dark:hover:text-gray-400 hover:border-gray-300 dark:hover:border-gray-600'
  }`;

const Info = ({
  tab,
  onTabChange,
  container,
  manifest,
  extraPanels,
  hiddenPanels,
  tabLayout = 'top',
  panelsState,
}: Props) => {
  const internalState = useInfoPanels({ tab, onTabChange, container, manifest, extraPanels, hiddenPanels });
  const { ctx, available, active, selectTab, labelOf } = panelsState ?? internalState;

  return (
    <div className="h-full min-w-0 flex flex-col">
      {/* Desktop title bar when tabs live in the vertical icon rail */}
      {tabLayout === 'rail' && active && (
        <div className="hidden sm:flex items-center px-4 py-2.5 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100 truncate">{labelOf(active)}</h2>
        </div>
      )}

      {/* Horizontal tab bar (always shown in 'top' mode; shown only on narrow viewports in 'rail' mode) */}
      <div
        className={`${tabLayout === 'rail' ? 'flex sm:hidden' : 'flex'} pr-10 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800`}
      >
        <div className="flex flex-1 min-w-0 overflow-x-auto">
          {available.map((p) => (
            <button key={p.id} onClick={() => selectTab(p.id)} className={TAB_CLASS(active?.id === p.id)}>
              {labelOf(p)}
            </button>
          ))}
        </div>
      </div>

      <ContentLanguageSelect resource={manifest} />

      {/* Active tab content */}
      <div className="flex-1 overflow-auto bg-white dark:bg-gray-900">
        {active ? <active.Component {...ctx} /> : null}
      </div>
    </div>
  );
};

export default Info;
