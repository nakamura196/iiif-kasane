'use client';

import { useEffect, useMemo, useState, type Ref } from 'react';
import { useThree } from '@react-three/fiber';
import { useAtomValue } from 'jotai';
import { chosenOption } from '../../core';
import { isEvenTransform, splatFileName } from '../../core/services/splatFile';
import { modelChoicesAtom, paintedModelsAtom } from '../atoms';
import type { AnnotationSurface } from './Annotations';
import ModelStage, {
  ModelLoadingChip,
  useFitOnce,
  useModelStage,
  type PlacedModel,
  type StageModel,
  type ViewHandle,
} from './ModelStage';
import { acquireSplat, createSplatRenderer, loadedSplat, setSplatMode, type SplatAsset } from './splatAsset';

interface LoadedSplat extends SplatAsset {
  url: string;
}

export default function SplatScene({
  url,
  extraModels,
  viewRef,
}: {
  url: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
}) {
  const { gl, scene, invalidate } = useThree();
  const stage = useModelStage();
  const paintedModels = useAtomValue(paintedModelsAtom);
  const choices = useAtomValue(modelChoicesAtom);
  const fallbackOptionUrl = paintedModels[0] ? chosenOption(paintedModels[0], choices).url : undefined;
  const fileName = useMemo(
    () => splatFileName(url, fallbackOptionUrl),
    [url, fallbackOptionUrl],
  );

  // Keyed by URL so switching models resets state immediately without a stale render.
  // A splat that a progressive model loaded in the background is there from the first render.
  const [loaded, setLoaded] = useState<LoadedSplat | null>(() => {
    const asset = loadedSplat(gl, url);
    return asset && { url, ...asset };
  });
  const current = loaded?.url === url ? loaded : null;
  const [fatalErrorState, setFatalErrorState] = useState<{ url: string; error: Error } | null>(null);
  const fatalError = fatalErrorState?.url === url ? fatalErrorState.error : null;

  useEffect(() => {
    let cancelled = false;
    const { promise, release } = acquireSplat(gl, url, fileName);
    promise.then(
      (asset) => {
        if (!cancelled) setLoaded((prev) => (prev?.mesh === asset.mesh ? prev : { url, ...asset }));
      },
      (err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err ?? 'Failed to load Gaussian splat'));
        setFatalErrorState({ url, error });
      },
    );
    return () => {
      cancelled = true;
      setLoaded((prev) => (prev?.url === url ? null : prev));
      release();
    };
  }, [url, fileName, gl]);

  const mesh = current?.mesh ?? null;
  const even = useMemo(() => !stage.mainMatrix || isEvenTransform(stage.mainMatrix.elements), [stage.mainMatrix]);
  useEffect(() => {
    if (!mesh) return;
    let spark: ReturnType<typeof createSplatRenderer>;
    try {
      setSplatMode(mesh, even);
      spark = createSplatRenderer(gl, invalidate, even);
    } catch (err) {
      setFatalErrorState({ url, error: err instanceof Error ? err : new Error(String(err)) });
      return;
    }
    scene.add(spark);
    invalidate();
    return () => {
      scene.remove(spark);
      spark.dispose();
    };
  }, [mesh, even, url, gl, scene, invalidate]);

  const bounds = useMemo(() => {
    if (!current) return null;
    const box = stage.mainMatrix
      ? current.box.clone().applyMatrix4(stage.mainMatrix)
      : current.box;
    const sphere = stage.mainMatrix
      ? current.sphere.clone().applyMatrix4(stage.mainMatrix)
      : current.sphere;
    if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) return null;
    return { box, sphere };
  }, [current, stage.mainMatrix]);

  const annotationSurface = useMemo<AnnotationSurface | null>(() => {
    if (!current || !bounds) return null;
    const { center, radius } = bounds.sphere;
    return {
      objects: [current.mesh],
      center: [center.x, center.y, center.z],
      radius,
      // Gaussian splats are fuzzy 3D ellipsoids rather than a sharp mesh surface, so splats
      // around an annotated point extend slightly toward the camera; scale the tolerance with
      // both model size and view distance so a surface's own splats do not hide its mark.
      // Measured on a 139k-splat scan, 174 surface points seen from 10 degrees aside: 1% of the
      // radius wrongly hid 22% of them, 2% hid 15%, while marks showing through from behind rose only from 11% to 12%.
      tolerance: (distance: number) => Math.max(0.02 * radius, 0.01 * distance),
    };
  }, [current, bounds]);

  const stageModel = useMemo<StageModel | null>(
    () =>
      bounds && current
        ? {
            box: bounds.box,
            sphere: bounds.sphere,
            surface: annotationSurface,
            ready: true,
          }
        : null,
    [bounds, current, annotationSurface],
  );

  // Fit the camera once when bounds arrive (unless a manifest default Camera is active).
  useFitOnce(bounds?.sphere ?? null, url, Boolean(stage.cam));

  // Throw fatal load/parse errors during render so ModelErrorBoundary displays them.
  if (fatalError) {
    throw fatalError;
  }

  const splatContent = current ? <primitive object={current.mesh} dispose={null} /> : null;

  return (
    <ModelStage
      stage={stage}
      model={stageModel}
      extraModels={extraModels}
      viewRef={viewRef}
    >
      <group onClick={stage.measuring ? stage.onMeasureClick : undefined}>
        {stage.mainMatrix ? (
          <group matrix={stage.mainMatrix} matrixAutoUpdate={false}>
            {splatContent}
          </group>
        ) : (
          splatContent
        )}
      </group>
      {!current && <ModelLoadingChip position={bounds?.sphere.center} />}
    </ModelStage>
  );
}
