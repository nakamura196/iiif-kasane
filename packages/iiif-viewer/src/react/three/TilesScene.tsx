'use client';

import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import {
  Box3,
  type BufferGeometry,
  Matrix4,
  type Object3D,
  PerspectiveCamera,
  Sphere,
  Vector3,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { TilesRenderer, type TileBoundingVolume } from '3d-tiles-renderer/three';
import { GLTFExtensionsPlugin } from '3d-tiles-renderer/three/plugins';
import { DEFAULT_LRU_CACHE, LRUCache, type Tile, type Tileset } from '3d-tiles-renderer/core';
import {
  fitView,
  inheritRootQuery,
  tilesetUpAxis,
  type Bounds3,
  type Vec3,
} from '../../core';
import { useTranslations } from '../env';
import { Spinner } from '../layout/Loading';
import type { AnnotationSurface } from './Annotations';
import ModelStage, {
  placeCamera,
  useModelStage,
  type PlacedModel,
  type StageModel,
  type ViewHandle,
} from './ModelStage';

const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.5/';
const IDENTITY = new Matrix4();
const GIB = 2 ** 30;
// Default 0.4 GB cache refuses fine tiles on large scans (~0.52 GB); raise per-renderer budget
// on fine-pointer (desktop) devices while keeping library defaults on coarse-pointer devices.
const LRU_MIN_BYTES = 0.6 * GIB;
const LRU_MAX_BYTES = 0.8 * GIB;
// How far in front of a mark a coarse tile may lie without hiding it: 0.2% of the view distance.
// The error the renderer allows on screen (errorTarget, about 2% of the distance) is far too loose:
// on a real scan it showed marks that were behind the model. The tiles' own geometricError is no
// measure either, since exporters write placeholders (1000, 32, 16).
const TILES_OCCLUSION_TOLERANCE = (distance: number) => Math.max(0.01, distance * 0.002);

function hasCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? Boolean(window.matchMedia('(pointer: coarse)')?.matches)
    : false;
}

// Shared across instances and never disposed: disposing mid-decode leaves promises unsettled
// and leaks slots in 3d-tiles-renderer's shared DEFAULT_PARSE_QUEUE.
let sharedDracoLoader: DRACOLoader | null = null;
function getDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  }
  return sharedDracoLoader;
}

interface TilesStats {
  queued: number;
  downloading: number;
  parsing: number;
  failed: number;
}

interface TileEngineData {
  boundingVolume?: TileBoundingVolume | null;
  transform?: Matrix4;
  transformInverse?: Matrix4;
}

type TileWithEngineData = Tile & { engineData?: TileEngineData };

// Compute a loaded tile's content bounds and its bounding volume AABB in the
// frame where TilesRenderer applies _upRotationMatrix (tileset space when the
// tile has no transform, or tile-local space with tile.engineData.transform
// removed so any tile translation/rotation is not rotated by tilesetIsYUp).
function tileAndContentBounds(
  scene: Object3D,
  tile: TileWithEngineData,
): { content: Bounds3; tile: Bounds3 } | null {
  const engineData = tile.engineData;
  const bv = engineData?.boundingVolume;
  if (!bv) return null;

  // At 'load-model', scene.parent is null (not yet attached to tiles.group),
  // so scene's world matrix equals scene.matrix = tileTransform * local * upRotation.
  scene.updateMatrixWorld(true);
  const inv = engineData.transformInverse;
  const hasTransform = Boolean(engineData.transform && inv && !engineData.transform.equals(IDENTITY));

  const contentBox = new Box3();
  if (hasTransform && inv) {
    const tmpBox = new Box3();
    const tmpMat = new Matrix4();
    scene.traverse((obj) => {
      const geometry = (obj as { geometry?: BufferGeometry }).geometry;
      if (!geometry) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (!geometry.boundingBox) return;
      tmpBox.copy(geometry.boundingBox);
      tmpMat.multiplyMatrices(inv, obj.matrixWorld);
      tmpBox.applyMatrix4(tmpMat);
      contentBox.union(tmpBox);
    });
  } else {
    contentBox.setFromObject(scene);
  }
  if (contentBox.isEmpty()) return null;

  const tileBox = new Box3();
  if (hasTransform && inv) {
    if (bv.sphere) {
      bv.sphere.clone().applyMatrix4(inv).getBoundingBox(tileBox);
    } else {
      const obbBox = new Box3();
      const obbMat = new Matrix4();
      bv.getOBB(obbBox, obbMat);
      obbMat.premultiply(inv);
      tileBox.copy(obbBox).applyMatrix4(obbMat);
    }
  } else {
    bv.getAABB(tileBox);
  }
  if (tileBox.isEmpty()) return null;

  return {
    content: {
      min: [contentBox.min.x, contentBox.min.y, contentBox.min.z],
      max: [contentBox.max.x, contentBox.max.y, contentBox.max.z],
    },
    tile: {
      min: [tileBox.min.x, tileBox.min.y, tileBox.min.z],
      max: [tileBox.max.x, tileBox.max.y, tileBox.max.z],
    },
  };
}

export default function TilesScene({
  url,
  extraModels,
  viewRef,
}: {
  url: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
}) {
  const { camera, gl, size, controls, invalidate } = useThree();
  const t = useTranslations('Viewer');
  const stage = useModelStage();

  const [tiles, setTiles] = useState<TilesRenderer | null>(null);
  const tilesRef = useRef<TilesRenderer | null>(null);

  // Keyed by URL so switching models resets state immediately without a stale render.
  const [orientation, setOrientation] = useState<{ url: string; yUp: boolean }>({ url, yUp: false });
  const yUp = orientation.url === url && orientation.yUp;
  const orientationCheckedUrlRef = useRef<string | null>(null);

  const [rawBounds, setRawBounds] = useState<{ url: string; box: Box3; sphere: Sphere } | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const hasLoadedModel = loadedUrl === url;
  // Set once the up axis will not change any more. Until then the stage is not "ready":
  // a later flip would place the camera again and lose a story view already flown to.
  const [settledUrl, setSettledUrl] = useState<string | null>(null);
  const orientationSettled = settledUrl === url;
  const hasShownModelRef = useRef(false);
  const [fatalErrorState, setFatalErrorState] = useState<{ url: string; error: Error } | null>(null);
  const fatalError = fatalErrorState?.url === url ? fatalErrorState.error : null;

  // Parent transform mapping tileset local coordinates into scene coordinates.
  const parentMatrix = useMemo(() => {
    const m = new Matrix4();
    if (!yUp) m.makeRotationX(-Math.PI / 2);
    if (stage.mainMatrix) m.premultiply(stage.mainMatrix);
    return m;
  }, [yUp, stage.mainMatrix]);

  const bounds = useMemo(() => {
    if (!rawBounds || rawBounds.url !== url) return null;
    const box = rawBounds.box.clone().applyMatrix4(parentMatrix);
    const sphere = rawBounds.sphere.clone().applyMatrix4(parentMatrix);
    if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) return null;
    return { box, sphere };
  }, [rawBounds, url, parentMatrix]);

  // Occlusion raycast delegates via TilesGroup to active tiles; scale tolerance with distance.
  const annotationSurface = useMemo<AnnotationSurface | null>(() => {
    if (!tiles || !bounds) return null;
    const { center, radius } = bounds.sphere;
    return {
      objects: [tiles.group],
      center: [center.x, center.y, center.z],
      radius,
      tolerance: TILES_OCCLUSION_TOLERANCE,
      subscribe: (onChange) => {
        tiles.addEventListener('tile-visibility-change', onChange);
        return () => tiles.removeEventListener('tile-visibility-change', onChange);
      },
    };
  }, [tiles, bounds]);

  const stageModel = useMemo<StageModel | null>(
    () =>
      bounds
        ? {
            box: bounds.box,
            sphere: bounds.sphere,
            surface: annotationSurface,
            ready: hasLoadedModel && orientationSettled,
          }
        : null,
    [bounds, annotationSurface, hasLoadedModel, orientationSettled],
  );

  // Create and manage the imperative TilesRenderer instance (StrictMode-safe).
  useEffect(() => {
    let cancelled = false;
    let lastTileError: Error | null = null;
    hasShownModelRef.current = false;

    const renderer = new TilesRenderer(url);
    const lruCache = new LRUCache();
    lruCache.unloadPriorityCallback = DEFAULT_LRU_CACHE.unloadPriorityCallback;
    if (!hasCoarsePointer()) {
      lruCache.minBytesSize = LRU_MIN_BYTES;
      lruCache.maxBytesSize = LRU_MAX_BYTES;
    }
    renderer.lruCache = lruCache;

    // TilesRendererBase resolves relative tile URIs against the root folder and drops its
    // query string; copy root query params onto same-origin tile/sub-tileset requests only,
    // leaving the root URL itself (tile === null) unchanged.
    let resolvedRootUrl = url;
    if (typeof window !== 'undefined') {
      try {
        resolvedRootUrl = new URL(url, window.location.href).toString();
      } catch {
        resolvedRootUrl = url;
      }
    }
    renderer.registerPlugin({
      name: 'ROOT_QUERY_PARAMS_PLUGIN',
      preprocessURL: (tileUrl: string, tile: Tile | null) =>
        tile === null ? tileUrl : inheritRootQuery(tileUrl, resolvedRootUrl),
    });

    const plugin = new GLTFExtensionsPlugin({
      dracoLoader: getDracoLoader(),
      meshoptDecoder: MeshoptDecoder,
    });
    renderer.registerPlugin(plugin);

    const onLoadRootTileset = (e: { tileset: Tileset; url: string }) => {
      if (cancelled) return;
      if (yUp) {
        // Keep glTF content un-rotated when the tileset's bounding volumes are Y-up.
        // TilesRenderer.loadRootTileset caches _upRotationMatrix before dispatching
        // 'load-root-tileset', so reset both asset.gltfUpAxis and _upRotationMatrix.
        (e.tileset.asset as { gltfUpAxis?: string }).gltfUpAxis = 'z';
        (renderer as unknown as { _upRotationMatrix?: Matrix4 })._upRotationMatrix?.identity();
      }
      const box = new Box3();
      const sphere = new Sphere();
      const hasBox = renderer.getBoundingBox(box) && !box.isEmpty();
      const hasSphere = renderer.getBoundingSphere(sphere) && Number.isFinite(sphere.radius) && sphere.radius > 0;
      if (hasBox && !hasSphere) {
        box.getBoundingSphere(sphere);
      } else if (hasSphere && !hasBox) {
        sphere.getBoundingBox(box);
      }
      if (!box.isEmpty() && Number.isFinite(sphere.radius) && sphere.radius > 0) {
        setRawBounds({ url, box, sphere });
      }
    };

    const onLoadModel = (e: { scene: Object3D; tile: Tile; url: string }) => {
      if (cancelled) return;
      if (!yUp && orientationCheckedUrlRef.current !== url) {
        const pair = tileAndContentBounds(e.scene, e.tile as TileWithEngineData);
        const axis = pair ? tilesetUpAxis(pair.content, pair.tile) : null;
        // Mark checked only when a tile unambiguously resolves to Y-up or Z-up;
        // symmetric or non-fitting tiles keep checking later tiles.
        if (axis !== null) {
          orientationCheckedUrlRef.current = url;
          if (axis === 'y') {
            // Stop this renderer at once so no sideways model draws or clears loading.
            cancelled = true;
            if (tilesRef.current === renderer) tilesRef.current = null;
            renderer.group.visible = false;
            setLoadedUrl((prev) => (prev === url ? null : prev));
            setSettledUrl((prev) => (prev === url ? null : prev));
            setOrientation({ url, yUp: true });
            return;
          }
        }
      }
      hasShownModelRef.current = true;
      setLoadedUrl(url);
      if (yUp || orientationCheckedUrlRef.current === url) setSettledUrl(url);
    };

    const onLoadError = (e: { tile: Tile | null; error: Error; url: string | URL }) => {
      if (cancelled) return;
      const error = e.error instanceof Error ? e.error : new Error(String(e.error ?? 'Failed to load 3D Tiles'));
      if (e.tile === null) {
        setFatalErrorState({ url, error });
      } else {
        lastTileError = error;
        console.warn('[iiif-viewer] 3D Tiles tile failed to load:', e.url, error);
        invalidate();
      }
    };

    const onTilesLoadEnd = () => {
      if (cancelled) return;
      if (hasShownModelRef.current) {
        // Every tile for this view is in and none told the axis: go on with the current one.
        setSettledUrl(url);
        return;
      }
      const stats = (renderer as unknown as { stats?: TilesStats }).stats;
      if (stats && stats.downloading === 0 && stats.parsing === 0 && stats.queued === 0 && stats.failed > 0) {
        setFatalErrorState({ url, error: lastTileError ?? new Error('Failed to load 3D Tiles') });
      }
    };

    const onNeedsUpdate = () => {
      if (!cancelled) invalidate();
    };

    renderer.addEventListener('load-root-tileset', onLoadRootTileset);
    renderer.addEventListener('load-model', onLoadModel);
    renderer.addEventListener('load-error', onLoadError);
    renderer.addEventListener('tiles-load-end', onTilesLoadEnd);
    renderer.addEventListener('needs-update', onNeedsUpdate);

    tilesRef.current = renderer;
    setTiles(renderer);

    return () => {
      cancelled = true;
      renderer.removeEventListener('load-root-tileset', onLoadRootTileset);
      renderer.removeEventListener('load-model', onLoadModel);
      renderer.removeEventListener('load-error', onLoadError);
      renderer.removeEventListener('tiles-load-end', onTilesLoadEnd);
      renderer.removeEventListener('needs-update', onNeedsUpdate);
      if (tilesRef.current === renderer) tilesRef.current = null;
      renderer.dispose();
      setTiles((prev) => (prev === renderer ? null : prev));
    };
  }, [url, yUp, invalidate]);

  // Register the active camera and resolution, and clean up on camera change.
  useEffect(() => {
    if (!tiles) return;
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, gl);
    return () => {
      tiles.deleteCamera(camera);
    };
  }, [tiles, camera, gl]);

  // Keep camera resolution synced when the canvas resizes.
  useEffect(() => {
    if (!tiles) return;
    tiles.setResolutionFromRenderer(camera, gl);
  }, [tiles, camera, gl, size.width, size.height]);

  // Per-frame tileset traversal and streaming update.
  useFrame(() => {
    const current = tilesRef.current;
    if (!current || !current.group.parent || !current.hasCamera(camera)) return;
    camera.updateMatrixWorld();
    current.group.updateWorldMatrix(true, false);
    current.setResolutionFromRenderer(camera, gl);
    current.update();
  });

  // Fit the camera once when bounds arrive (unless a manifest default Camera is active).
  // Re-runs only if the tileset URL changes or the one-time Y-up orientation flip occurs;
  // never reframes as finer tiles stream in.
  const frameKey = `${url}:${yUp ? 'y' : 'z'}`;
  const framedKeyRef = useRef<string | null>(null);
  const initialTargetRef = useRef<Vector3 | null>(null);
  const appliedControlsRef = useRef<unknown>(null);

  useEffect(() => {
    if (stage.cam || !bounds) return;
    const { center, radius } = bounds.sphere;
    const orbit = controls as unknown as { target?: Vector3; update?: () => void } | null;

    if (framedKeyRef.current !== frameKey) {
      framedKeyRef.current = frameKey;
      appliedControlsRef.current = null;
      const fov = camera instanceof PerspectiveCamera ? camera.fov : 50;
      const aspect = size.height > 0 ? size.width / size.height : 1;
      const c: Vec3 = [center.x, center.y, center.z];
      const view = fitView(c, radius, [c[0], c[1] + 2, c[2] + 5], fov, aspect);
      const target = new Vector3(...view.target);
      initialTargetRef.current = target;

      placeCamera(camera, {
        position: view.position,
        target,
        center,
        radius,
        // a small object in metres needs a nearer plane than 1 cm
        minNear: Math.min(0.01, radius * 0.01),
      });
      camera.updateMatrixWorld();

      if (orbit?.target) {
        orbit.target.copy(target);
        orbit.update?.();
        appliedControlsRef.current = orbit;
      }
    } else if (orbit?.target && appliedControlsRef.current === null && initialTargetRef.current) {
      orbit.target.copy(initialTargetRef.current);
      orbit.update?.();
      appliedControlsRef.current = orbit;
    }
  }, [stage.cam, bounds, frameKey, camera, controls, size.width, size.height]);

  // Throw fatal root/initial load errors during render so ModelErrorBoundary displays them.
  if (fatalError) {
    throw fatalError;
  }

  const tilesContent = (
    <group rotation={yUp ? [0, 0, 0] : [-Math.PI / 2, 0, 0]}>
      {tiles && <primitive object={tiles.group} dispose={null} />}
    </group>
  );

  return (
    <ModelStage
      stage={stage}
      model={stageModel}
      cameraKey={yUp ? 'yup' : 'zup'}
      extraModels={extraModels}
      viewRef={viewRef}
    >
      <group onClick={stage.measuring ? stage.onMeasureClick : undefined}>
        {stage.mainMatrix ? (
          <group matrix={stage.mainMatrix} matrixAutoUpdate={false}>
            {tilesContent}
          </group>
        ) : (
          tilesContent
        )}
      </group>
      {!hasLoadedModel && (
        <Html center position={bounds?.sphere.center} style={{ pointerEvents: 'none' }}>
          <div
            className="flex items-center gap-2 rounded-full bg-[var(--ds-surface)]/85 px-3 py-1.5 text-xs text-[var(--ds-fg)] shadow-sm backdrop-blur-sm whitespace-nowrap"
            role="status"
          >
            <Spinner small />
            <span>{t('loading')}</span>
          </div>
        </Html>
      )}
    </ModelStage>
  );
}
