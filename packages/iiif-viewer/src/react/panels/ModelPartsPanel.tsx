'use client';

import { useAtom, useAtomValue } from 'jotai';
import { hasModelFeatures } from '../../core';
import { colorByBasisAtom, hiddenModelPartsAtom, modelInspectionAtom } from '../atoms';
import { useTranslations } from '../env';
import type { Panel, PanelContext } from './types';

// 3D モデル（GLB）の推定根拠（userData.basis）による色分け切替と、パーツ（ノード）ごとの表示 ON/OFF。
// モデルに basis 属性または複数パーツがあるときだけ右パネルのタブに表示される。

function ModelPartsTab() {
  const t = useTranslations('ModelParts');
  const inspection = useAtomValue(modelInspectionAtom);
  const [colorByBasis, setColorByBasis] = useAtom(colorByBasisAtom);
  const [hiddenParts, setHiddenParts] = useAtom(hiddenModelPartsAtom);

  if (!inspection || !hasModelFeatures(inspection)) {
    return <div className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('empty')}</div>;
  }

  const { basis, parts } = inspection;
  const basisColorMap = new Map(basis.map((b) => [b.key, b.color]));
  const hiddenCount = parts.filter((p) => !!hiddenParts[p.id]).length;

  const basisLabel = (key: string): string => {
    if (key === 'plan-position') return t('basisPlanPosition');
    if (key === 'conjecture') return t('basisConjecture');
    return key;
  };

  const togglePart = (id: string) => {
    setHiddenParts((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  };

  const showAll = () => {
    setHiddenParts({});
  };

  return (
    <div className="p-3 space-y-4 text-sm text-[var(--ds-fg)]">
      {basis.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('basisHeading')}
          </h3>
          <label className="flex items-center gap-2 rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 py-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={colorByBasis}
              onChange={(e) => setColorByBasis(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
            <span className="font-medium">{t('colorByBasis')}</span>
          </label>
          <ul className="space-y-1.5 pl-0.5">
            {basis.map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 min-w-0" title={item.key}>
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-sm border border-black/15 dark:border-white/20"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{basisLabel(item.key)}</span>
                  {basisLabel(item.key) !== item.key && (
                    <span className="text-gray-400 dark:text-gray-500 font-mono text-[11px] truncate">
                      ({item.key})
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-gray-500 dark:text-gray-400 tabular-nums">
                  {t('meshCount', { count: item.meshCount })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('basisNote')}</p>
        </section>
      )}

      {parts.length > 1 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {t('partsHeading')}
            </h3>
            <button
              type="button"
              onClick={showAll}
              disabled={hiddenCount === 0}
              className="text-xs underline disabled:opacity-40 disabled:no-underline"
            >
              {t('showAll')}
            </button>
          </div>
          <ul className="space-y-1">
            {parts.map((part) => {
              const visible = !hiddenParts[part.id];
              const basisColor = part.basis ? basisColorMap.get(part.basis) : undefined;
              return (
                <li key={part.id}>
                  <label className="flex items-center justify-between gap-2 rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 py-1.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60">
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => togglePart(part.id)}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      {basisColor && (
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-black/15 dark:border-white/20"
                          style={{ backgroundColor: basisColor }}
                          title={part.basis ?? undefined}
                          aria-hidden="true"
                        />
                      )}
                      <span className={`truncate ${visible ? '' : 'opacity-50 line-through'}`} title={part.label}>
                        {part.label}
                      </span>
                    </span>
                    {part.count > 1 && (
                      <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                        {t('partCount', { count: part.count })}
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export const modelPartsPanel: Panel = {
  id: 'modelParts',
  order: 45,
  available: ({ container, modelInspection }: PanelContext) =>
    (!container || container.kind === 'Scene') && hasModelFeatures(modelInspection),
  Component: ModelPartsTab,
};
