'use client';

import { useAtom, useAtomValue } from 'jotai';
import { hasModelFeatures, type ModelAttribute } from '../../core';
import { colorAttributeAtom, colorByBasisAtom, hiddenModelPartsAtom, modelInspectionAtom } from '../atoms';
import { useTranslations } from '../env';
import type { Panel, PanelContext } from './types';

// 3D モデル（GLB）の属性（userData / glTF extras）による色分け切替と、パーツ（ノード）ごとの表示 ON/OFF。
// モデルに色分け可能な属性または複数パーツがあるときだけ右パネルのタブに表示される。

const KNOWN_ATTR_LABEL_KEYS: Readonly<Record<string, string>> = {
  basis: 'attrBasis',
  period: 'attrPeriod',
  phase: 'attrPhase',
  category: 'attrCategory',
  use: 'attrUse',
  material: 'attrMaterial',
  state: 'attrState',
};

const KNOWN_BASIS_VALUE_KEYS: Readonly<Record<string, string>> = {
  'plan-position': 'basisPlanPosition',
  conjecture: 'basisConjecture',
  find: 'basisFind',
};

function ModelPartsTab() {
  const t = useTranslations('ModelParts');
  const inspection = useAtomValue(modelInspectionAtom);
  const [colorAttribute, setColorAttribute] = useAtom(colorAttributeAtom);
  const [colorByBasis, setColorByBasis] = useAtom(colorByBasisAtom);
  const [hiddenParts, setHiddenParts] = useAtom(hiddenModelPartsAtom);

  if (!inspection || !hasModelFeatures(inspection)) {
    return <div className="p-4 text-sm text-gray-500 dark:text-gray-400">{t('empty')}</div>;
  }

  // 後方互換: attributes が無い旧データでは basis から組み立てる
  const attributes: ModelAttribute[] =
    inspection.attributes && inspection.attributes.length > 0
      ? inspection.attributes
      : inspection.basis.length > 0
        ? [
            {
              key: 'basis',
              values: inspection.basis.map((b) => ({ value: b.key, meshCount: b.meshCount, color: b.color })),
              meshCount: inspection.basis.reduce((sum, b) => sum + b.meshCount, 0),
            },
          ]
        : [];

  const { parts } = inspection;
  const activeKey = colorAttribute ?? (colorByBasis ? 'basis' : null);
  const selectedAttr = activeKey ? attributes.find((a) => a.key === activeKey) : undefined;
  const legendAttr = selectedAttr ?? attributes[0];
  const dotAttr = selectedAttr ?? (attributes.length === 1 ? attributes[0] : undefined);
  const dotColorMap = dotAttr ? new Map(dotAttr.values.map((v) => [v.value, v.color])) : undefined;
  const hiddenCount = parts.filter((p) => !!hiddenParts[p.id]).length;

  const attrLabel = (key: string): string => {
    const msgKey = KNOWN_ATTR_LABEL_KEYS[key.toLowerCase()];
    return msgKey ? t(msgKey) : key;
  };

  const valueLabel = (attrKey: string, value: string): string => {
    if (attrKey === 'basis') {
      const msgKey = KNOWN_BASIS_VALUE_KEYS[value];
      if (msgKey) return t(msgKey);
    }
    return value;
  };

  const setSelectedAttribute = (nextKey: string | null) => {
    setColorAttribute(nextKey);
    setColorByBasis(nextKey === 'basis');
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
      {attributes.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {attributes.length === 1 && attributes[0].key === 'basis' ? t('basisHeading') : t('coloringHeading')}
          </h3>

          {attributes.length === 1 ? (
            <label className="flex items-center gap-2 rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={activeKey === attributes[0].key}
                onChange={(e) => setSelectedAttribute(e.target.checked ? attributes[0].key : null)}
                className="h-4 w-4 accent-blue-600"
              />
              <span className="font-medium">
                {attributes[0].key === 'basis'
                  ? t('colorByBasis')
                  : t('colorByAttribute', { attr: attrLabel(attributes[0].key) })}
              </span>
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="sr-only">{t('coloringSelectLabel')}</span>
              <select
                value={activeKey ?? ''}
                onChange={(e) => setSelectedAttribute(e.target.value || null)}
                className="w-full rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 py-2 text-sm text-[var(--ds-fg)]"
              >
                <option value="">{t('coloringNone')}</option>
                {attributes.map((attr) => {
                  const label = attrLabel(attr.key);
                  return (
                    <option key={attr.key} value={attr.key}>
                      {label !== attr.key ? `${label} (${attr.key})` : attr.key}
                    </option>
                  );
                })}
              </select>
            </label>
          )}

          {legendAttr && (
            <ul className="space-y-1.5 pl-0.5">
              {legendAttr.values.map((item) => {
                const label = valueLabel(legendAttr.key, item.value);
                return (
                  <li key={item.value} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 min-w-0" title={item.value}>
                      <span
                        className="inline-block h-3 w-3 shrink-0 rounded-sm border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{label}</span>
                      {label !== item.value && (
                        <span className="text-gray-400 dark:text-gray-500 font-mono text-[11px] truncate">
                          ({item.value})
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-gray-500 dark:text-gray-400 tabular-nums">
                      {t('meshCount', { count: item.meshCount })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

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
              const partVal = dotAttr
                ? (part.attributes?.[dotAttr.key] ?? (dotAttr.key === 'basis' ? part.basis : null))
                : null;
              const dotColor = partVal && dotColorMap ? dotColorMap.get(partVal) : undefined;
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
                      {dotColor && (
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-black/15 dark:border-white/20"
                          style={{ backgroundColor: dotColor }}
                          title={partVal ?? undefined}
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
