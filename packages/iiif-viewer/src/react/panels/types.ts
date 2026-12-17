import type { ComponentType } from 'react';
import type { ContainerInfo, ManifestV4, ModelInspection } from '../../core';

// 右パネルのタブ 1 つ分の契約。新しいタブは、このファイルの型で panels/ に 1 ファイルを足す
// （一覧には自動で入る）。文言は messages/features/<機能>.{ja,en}.json の Info.<id> に書く。
export interface PanelContext {
  container?: ContainerInfo;
  manifest?: ManifestV4 | null;
  /** Number of 3D annotations loaded (annotationsAtom). Used when no container is given (compare page). */
  annotationCount?: number;
  /** Number of annotation pages made in the browser (inference results etc.), not counting search marks. */
  localAnnotationCount?: number;
  /** Inspected basis keys and toggleable parts of the currently loaded 3D model. */
  modelInspection?: ModelInspection | null;
}

export interface Panel {
  id: string;
  /** Tab position, smaller first. Without it the tab goes after the numbered ones. */
  order?: number;
  /** Tab name. Without it the name comes from Info.<id> in the viewer's messages (tabs added by the host page give their own). */
  label?: string;
  /** Whether the tab is shown for this container. */
  available: (ctx: PanelContext) => boolean;
  Component: ComponentType<PanelContext>;
}
