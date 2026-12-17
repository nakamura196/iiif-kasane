'use client';

import { useTranslations } from '../../env';
import type { Panel } from '../../panels/types';
import type { SidePanelPosition } from '../SidePanel';
import { panelIcon } from './panelIcons';

type Props = {
  panels: Panel[];
  activeId: string | undefined;
  open: boolean;
  position: SidePanelPosition;
  labelOf: (panel: Panel) => string;
  onToggleOpen: () => void;
  onSelectTab: (id: string) => void;
  className?: string;
};

const ToggleIcon = ({ open, position }: { open: boolean; position: SidePanelPosition }) => {
  // Point inward to open, outward to collapse.
  const dir = open ? (position === 'left' ? 'left' : 'right') : position === 'left' ? 'right' : 'left';
  const d = dir === 'left' ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7';
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
};

/**
 * Mirador-style vertical icon rail for switching side panel tabs without horizontal scrolling.
 * Shown on wide viewports (sm+); narrow viewports fall back to horizontal tabs in Info.
 */
export default function PanelRail({
  panels,
  activeId,
  open,
  position,
  labelOf,
  onToggleOpen,
  onSelectTab,
  className = '',
}: Props) {
  const tSide = useTranslations('SidePanel');
  const borderClass = position === 'left' ? 'border-r' : 'border-l';
  const activeBarClass =
    position === 'left'
      ? 'border-l-2 border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
      : 'border-r-2 border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400';
  const idleBarClass =
    position === 'left'
      ? 'border-l-2 border-transparent text-gray-500 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 hover:bg-[var(--ds-surface-2)]'
      : 'border-r-2 border-transparent text-gray-500 dark:text-gray-300 hover:text-gray-800 dark:hover:text-gray-100 hover:bg-[var(--ds-surface-2)]';

  return (
    <nav
      aria-label={tSide('open')}
      className={`hidden sm:flex flex-col flex-none w-16 h-full bg-[var(--ds-surface)] ${borderClass} border-[var(--ds-border)] select-none ${className}`.trim()}
    >
      <button
        type="button"
        onClick={onToggleOpen}
        title={open ? tSide('close') : tSide('open')}
        aria-label={open ? tSide('close') : tSide('open')}
        aria-expanded={open}
        className="flex items-center justify-center h-10 shrink-0 border-b border-[var(--ds-border)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)] transition-colors"
      >
        <ToggleIcon open={open} position={position} />
      </button>

      <div className="flex-1 min-h-0 overflow-y-auto py-1 flex flex-col gap-0.5">
        {panels.map((p) => {
          const label = labelOf(p);
          const isActive = open && activeId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectTab(p.id)}
              title={label}
              aria-label={label}
              aria-pressed={isActive}
              className={`w-full px-1 py-2 flex flex-col items-center justify-center gap-1 transition-colors ${isActive ? activeBarClass : idleBarClass}`}
            >
              {panelIcon(p.id, p.icon)}
              <span className="text-[10px] leading-tight font-medium w-full truncate text-center">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
