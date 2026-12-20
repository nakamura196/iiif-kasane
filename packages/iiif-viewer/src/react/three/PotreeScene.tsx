'use client';

import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Matrix4, Sphere, type Group } from 'three';
import type { AnnotationSurface } from './Annotations';
import ModelStage, {
  ModelLoadingChip,
  useFitOnce,
  useModelStage,
  type PlacedModel,
  type StageModel,
  type ViewHandle,
} from './ModelStage';
import { loadPotree, type PotreeAsset } from './potreeAsset';

const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** Draws a Potree point cloud. Its files are z up, as 3D Tiles are, and turned to the y up of a Scene. */
export default function PotreeScene({
  url,
  extraModels,
  viewRef,
}: {
  url: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
}) {
  const { gl, camera } = useThree();
  const stage = useModelStage();
  const groupRef = useRef<Group>(null);

  // Keyed by URL so switching models resets state immediately without a stale render.
  const [loaded, setLoaded] = useState<{ url: string; asset: PotreeAsset } | null>(null);
  const asset = loaded?.url === url ? loaded.asset : null;
  const [shownAsset, setShownAsset] = useState<PotreeAsset | null>(null);
  const shown = asset !== null && shownAsset === asset;
  const [failure, setFailure] = useState<{ url: string; error: Error } | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let mine: PotreeAsset | null = null;
    const onNodeError = (e: unknown, isFirst: boolean) => {
      // Without the first node there is nothing to show; a later one only leaves its part coarse.
      if (isFirst) setFailure({ url, error: toError(e) });
      else console.warn('[iiif-viewer] Part of the point cloud could not be loaded:', e);
    };
    loadPotree(url, abort.signal, onNodeError).then(
      (a) => {
        mine = a;
        if (abort.signal.aborted) a.dispose();
        else setLoaded({ url, asset: a });
      },
      (e: unknown) => {
        if (!abort.signal.aborted) setFailure({ url, error: toError(e) });
      },
    );
    return () => {
      abort.abort();
      setLoaded((prev) => (prev?.asset === mine ? null : prev));
      mine?.dispose();
    };
  }, [url]);

  const matrix = useMemo(() => {
    const m = new Matrix4().makeRotationX(-Math.PI / 2);
    return stage.mainMatrix ? m.premultiply(stage.mainMatrix) : m;
  }, [stage.mainMatrix]);

  const [listeners] = useState(() => new Set<() => void>());
  const drawn = useRef<{ asset: PotreeAsset; key: string } | null>(null);
  useFrame(() => {
    if (!asset || asset.cloud.disposed) return;
    const { potree, cloud } = asset;
    groupRef.current?.updateWorldMatrix(true, true);
    const { nodeLoadPromises } = potree.updatePointClouds([cloud], camera, gl);
    const first = cloud.visibleNodes.length === 0;
    // Only a hierarchy file can fail here; the points report to onNodeError.
    for (const p of nodeLoadPromises) {
      p.catch((e: unknown) => {
        if (cloud.disposed) return;
        if (first) setFailure({ url, error: toError(e) });
        else console.warn('[iiif-viewer] Part of the point cloud could not be loaded:', e);
      });
    }
    const key = `${cloud.visibleNodes.length}:${cloud.numVisiblePoints}`;
    if (!first && (drawn.current?.asset !== asset || drawn.current.key !== key)) {
      drawn.current = { asset, key };
      setShownAsset(asset);
      listeners.forEach((f) => f());
    }
  });

  // Ready as soon as the bounds are known, not when points are on screen: the Fit button has to work also
  // when the first view misses the cloud.
  const stageModel = useMemo<StageModel | null>(() => {
    if (!asset) return null;
    const box = asset.box.clone().applyMatrix4(matrix);
    const sphere = asset.box.getBoundingSphere(new Sphere()).applyMatrix4(matrix);
    if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) return null;
    const { x, y, z } = sphere.center;
    const surface: AnnotationSurface = {
      objects: [asset.cloud],
      center: [x, y, z],
      radius: sphere.radius,
      tolerance: (distance) => Math.max(0.005 * sphere.radius, 0.01 * distance),
      subscribe: (onChange) => {
        listeners.add(onChange);
        return () => listeners.delete(onChange);
      },
    };
    return { box, sphere, surface, ready: true };
  }, [asset, matrix, listeners]);

  useFitOnce(stageModel?.sphere ?? null, url, Boolean(stage.cam));

  // Throw during render so ModelErrorBoundary displays it.
  if (failure?.url === url) throw failure.error;

  return (
    <ModelStage stage={stage} model={stageModel} extraModels={extraModels} viewRef={viewRef}>
      <group ref={groupRef} onClick={stage.measuring ? stage.onMeasureClick : undefined}>
        <group matrix={matrix} matrixAutoUpdate={false}>
          {asset && <primitive object={asset.cloud} dispose={null} />}
        </group>
      </group>
      {!shown && <ModelLoadingChip position={stageModel?.sphere.center} />}
    </ModelStage>
  );
}
