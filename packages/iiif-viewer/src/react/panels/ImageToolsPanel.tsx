'use client';

import { useMemo } from 'react';
import { useAtom } from 'jotai';
import {
  ADJUSTMENT_MAX,
  ADJUSTMENT_MIN,
  clampAdjustmentPercent,
  containersOf,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_IMAGE_TRANSFORM,
  DEFAULT_VIEWING_OVERRIDE,
  has2dImageContainer,
  isDefaultImageAdjustments,
  isDefaultImageTransform,
  isDefaultViewingOverride,
  isEquirectangularCanvas,
  normalizeRotation,
  rawCanvasOf,
  resolvePanoramaMode,
  stepRotation,
  viewingOf,
  type ViewingDirection,
  type ViewingDirectionOverride,
  type ViewingMode,
  type ViewingModeOverride,
} from '../../core';
import { useTranslations } from '../env';
import {
  imageAdjustmentsAtom,
  imageTransformAtom,
  panoramaOverrideAtom,
  viewingOverrideAtom,
} from '../internalState';
import type { Panel, PanelContext } from './types';

const ACTION_BTN =
  'inline-flex items-center justify-center gap-1.5 rounded border border-[var(--ds-border)] px-2.5 py-1.5 text-xs text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)] transition-colors';

const TOGGLE_BTN = (active: boolean) =>
  `inline-flex items-center justify-center gap-1.5 rounded border px-2.5 py-1.5 text-xs transition-colors ${
    active
      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 font-medium'
      : 'border-[var(--ds-border)] text-[var(--ds-fg)] hover:bg-[var(--ds-surface-2)]'
  }`;

function SliderRow({
  id,
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs text-[var(--ds-fg)]">
          {label}
        </label>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={min}
            max={max}
            value={value}
            aria-label={`${label} (${unit})`}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChange(v);
            }}
            className="w-14 rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] px-1.5 py-0.5 text-xs text-right tabular-nums text-[var(--ds-fg)]"
          />
          <span className="text-xs text-gray-500 dark:text-gray-400 w-3">{unit}</span>
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}

function ImageToolsTab({ manifest, container, shown }: PanelContext) {
  const t = useTranslations('ImageTools');
  const [adjustments, setAdjustments] = useAtom(imageAdjustmentsAtom);
  const [transform, setTransform] = useAtom(imageTransformAtom);
  const [viewingOverride, setViewingOverride] = useAtom(viewingOverrideAtom);
  const [panoramaOverrides, setPanoramaOverrides] = useAtom(panoramaOverrideAtom);

  const pageCount = useMemo(() => containersOf(manifest).length, [manifest]);
  const isCollection = (manifest as { type?: string } | null)?.type === 'Collection';
  const showViewingControls = !isCollection && pageCount >= 2;
  const manifestViewing = useMemo(() => viewingOf(manifest), [manifest]);

  const rawCanvas = useMemo(
    () => (container ? rawCanvasOf(shown?.raw ?? manifest, container.id) ?? rawCanvasOf(manifest, container.id) : undefined),
    [container, shown, manifest],
  );
  const autoPanorama = useMemo(
    () => isEquirectangularCanvas(rawCanvas, shown?.raw ?? manifest),
    [rawCanvas, shown, manifest],
  );
  const panoramaOverride = container ? panoramaOverrides[container.id] : undefined;
  const panoramaActive = resolvePanoramaMode(autoPanorama, panoramaOverride);
  const panoramaDefault = panoramaOverride === undefined;

  const adjDefault = isDefaultImageAdjustments(adjustments);
  const transformDefault = isDefaultImageTransform(transform);
  const viewingDefault = isDefaultViewingOverride(viewingOverride);
  const allDefault = adjDefault && transformDefault && panoramaDefault && (!showViewingControls || viewingDefault);

  const modeLabel = (mode: ViewingMode): string => {
    switch (mode) {
      case 'paged':
        return t('modePaged');
      case 'continuous':
        return t('modeContinuous');
      case 'unordered':
        return t('modeUnordered');
      default:
        return t('modeIndividuals');
    }
  };

  const directionLabel = (dir: ViewingDirection): string => {
    switch (dir) {
      case 'right-to-left':
        return t('directionRtl');
      case 'top-to-bottom':
        return t('directionTtb');
      case 'bottom-to-top':
        return t('directionBtt');
      default:
        return t('directionLtr');
    }
  };

  const resetAll = () => {
    setAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS });
    setTransform({ ...DEFAULT_IMAGE_TRANSFORM });
    setViewingOverride({ ...DEFAULT_VIEWING_OVERRIDE });
    if (container) {
      setPanoramaOverrides((prev) => {
        if (!(container.id in prev)) return prev;
        const next = { ...prev };
        delete next[container.id];
        return next;
      });
    }
  };

  const angleDisplay = Math.round(normalizeRotation(transform.rotation));

  const modeOptions: Array<{ value: ViewingModeOverride | null; label: string }> = [
    { value: null, label: t('modeAuto') },
    { value: 'individuals', label: t('modeIndividuals') },
    { value: 'paged', label: t('modePaged') },
    { value: 'continuous', label: t('modeContinuous') },
  ];

  const directionOptions: Array<{ value: ViewingDirectionOverride | null; label: string }> = [
    { value: null, label: t('directionAuto') },
    { value: 'left-to-right', label: t('directionLtr') },
    { value: 'right-to-left', label: t('directionRtl') },
  ];

  return (
    <div className="p-3 space-y-4 text-sm text-[var(--ds-fg)]" data-testid="image-tools-panel">
      {/* Image adjustments */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('adjustmentsHeading')}
          </h3>
          <button
            type="button"
            disabled={adjDefault}
            onClick={() => setAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS })}
            className="text-xs underline disabled:opacity-40 disabled:no-underline"
          >
            {t('resetAdjustments')}
          </button>
        </div>

        <SliderRow
          id="image-tools-brightness"
          label={t('brightness')}
          value={clampAdjustmentPercent(adjustments.brightness)}
          min={ADJUSTMENT_MIN}
          max={ADJUSTMENT_MAX}
          unit="%"
          onChange={(v) => setAdjustments((prev) => ({ ...prev, brightness: clampAdjustmentPercent(v) }))}
        />

        <SliderRow
          id="image-tools-contrast"
          label={t('contrast')}
          value={clampAdjustmentPercent(adjustments.contrast)}
          min={ADJUSTMENT_MIN}
          max={ADJUSTMENT_MAX}
          unit="%"
          onChange={(v) => setAdjustments((prev) => ({ ...prev, contrast: clampAdjustmentPercent(v) }))}
        />

        <SliderRow
          id="image-tools-saturation"
          label={t('saturation')}
          value={clampAdjustmentPercent(adjustments.saturation)}
          min={ADJUSTMENT_MIN}
          max={ADJUSTMENT_MAX}
          unit="%"
          onChange={(v) => setAdjustments((prev) => ({ ...prev, saturation: clampAdjustmentPercent(v) }))}
        />

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            aria-pressed={adjustments.grayscale}
            onClick={() => setAdjustments((prev) => ({ ...prev, grayscale: !prev.grayscale }))}
            className={TOGGLE_BTN(adjustments.grayscale)}
          >
            {t('grayscale')}
          </button>
          <button
            type="button"
            aria-pressed={adjustments.invert}
            onClick={() => setAdjustments((prev) => ({ ...prev, invert: !prev.invert }))}
            className={TOGGLE_BTN(adjustments.invert)}
          >
            {t('invert')}
          </button>
        </div>
      </section>

      {/* Rotation and horizontal flip */}
      <section className="space-y-3 pt-3 border-t border-[var(--ds-border)]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('transformHeading')}
          </h3>
          <button
            type="button"
            disabled={transformDefault}
            onClick={() => setTransform({ ...DEFAULT_IMAGE_TRANSFORM })}
            className="text-xs underline disabled:opacity-40 disabled:no-underline"
          >
            {t('resetTransform')}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTransform((prev) => ({ ...prev, rotation: stepRotation(prev.rotation, -90) }))}
            className={ACTION_BTN}
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
            {t('rotateLeft')}
          </button>
          <button
            type="button"
            onClick={() => setTransform((prev) => ({ ...prev, rotation: stepRotation(prev.rotation, 90) }))}
            className={ACTION_BTN}
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            {t('rotateRight')}
          </button>
        </div>

        <SliderRow
          id="image-tools-rotation"
          label={t('angle')}
          value={angleDisplay}
          min={0}
          max={360}
          unit="°"
          onChange={(v) => setTransform((prev) => ({ ...prev, rotation: normalizeRotation(v) }))}
        />

        <button
          type="button"
          aria-pressed={transform.mirror}
          onClick={() => setTransform((prev) => ({ ...prev, mirror: !prev.mirror }))}
          className={`w-full ${TOGGLE_BTN(transform.mirror)}`}
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M12 3v18" />
            <path d="M8 7 3 12l5 5V7Z" />
            <path d="m16 7 5 5-5 5V7Z" />
          </svg>
          {t('flipHorizontal')}
        </button>
      </section>

      {/* Page layout and reading direction (multi-page manifests only) */}
      {showViewingControls && (
        <section className="space-y-3 pt-3 border-t border-[var(--ds-border)]" data-testid="viewing-override-section">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {t('viewingHeading')}
            </h3>
            <button
              type="button"
              disabled={viewingDefault}
              onClick={() => setViewingOverride({ ...DEFAULT_VIEWING_OVERRIDE })}
              className="text-xs underline disabled:opacity-40 disabled:no-underline"
            >
              {t('resetViewing')}
            </button>
          </div>

          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('manifestDefaultNote', {
              mode: modeLabel(manifestViewing.mode),
              direction: directionLabel(manifestViewing.direction),
            })}
          </p>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--ds-fg)]">{t('viewingMode')}</div>
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('viewingMode')}>
              {modeOptions.map((opt) => (
                <button
                  key={opt.value ?? 'auto'}
                  type="button"
                  aria-pressed={viewingOverride.mode === opt.value}
                  onClick={() => setViewingOverride((prev) => ({ ...prev, mode: opt.value }))}
                  className={TOGGLE_BTN(viewingOverride.mode === opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[var(--ds-fg)]">{t('viewingDirection')}</div>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('viewingDirection')}>
              {directionOptions.map((opt) => (
                <button
                  key={opt.value ?? 'auto'}
                  type="button"
                  aria-pressed={viewingOverride.direction === opt.value}
                  onClick={() => setViewingOverride((prev) => ({ ...prev, direction: opt.value }))}
                  className={TOGGLE_BTN(viewingOverride.direction === opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 360° equirectangular panorama toggle */}
      {container && (
        <section className="space-y-2 pt-2 border-t border-[var(--ds-border)]">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('panoramaHeading')}
          </h3>
          <button
            type="button"
            data-testid="image-tools-panorama-toggle"
            aria-pressed={panoramaActive}
            onClick={() =>
              setPanoramaOverrides((prev) => ({
                ...prev,
                [container.id]: !panoramaActive,
              }))
            }
            className={`w-full ${TOGGLE_BTN(panoramaActive)}`}
          >
            {panoramaActive ? t('panoramaToggleOn') : t('panoramaToggleOff')}
          </button>
        </section>
      )}

      {/* Global reset */}
      <div className="pt-2 border-t border-[var(--ds-border)]">
        <button
          type="button"
          disabled={allDefault}
          onClick={resetAll}
          className={`w-full ${ACTION_BTN} disabled:opacity-40 disabled:hover:bg-transparent`}
        >
          {t('resetAll')}
        </button>
      </div>
    </div>
  );
}

export const imageToolsPanel: Panel = {
  id: 'imageTools',
  order: 45,
  available: ({ container, manifest, shown }) => {
    if (!container) return false;
    if ((manifest as { type?: string } | null)?.type === 'Collection') return false;
    const rawCanvas = rawCanvasOf(shown?.raw ?? manifest, container.id) ?? rawCanvasOf(manifest, container.id);
    return has2dImageContainer(container, rawCanvas);
  },
  Component: ImageToolsTab,
};
