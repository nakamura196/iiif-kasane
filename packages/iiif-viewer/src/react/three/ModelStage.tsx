'use client';

import {
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type ReactNode,
  type Ref,
} from 'react';
import { Clone, Html, useGLTF } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { Box3, Matrix4, PerspectiveCamera, Points, PointsMaterial, Sphere, Vector3, type Camera, type Object3D } from 'three';
import gsap from 'gsap';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  manifestAtom,
  measuringAtom,
  modelChoicesAtom,
  modelRadiusAtom,
  paintedModelsAtom,
  sceneIdAtom,
  showAnnotationsAtom,
  showGridAtom,
} from '../atoms';
import { useTheme, useTranslations } from '../env';
import { Spinner } from '../layout/Loading';
import { storyCameraAtom, storyCameraDoneAtom } from '../overlays/storyState';
import {
  chosenOption,
  defaultCameraOf,
  fitView,
  isSplatModel,
  isTilesetModel,
  runFocusFlight,
  sceneSpatialScaleOf,
  topView,
  upgradeUrl,
  ZOOM_MAX_FACTOR,
  type DefaultCamera,
  type Vec3,
} from '../../core';
import Annotations, { type AnnotationSurface } from './Annotations';
import MeasureMarks, { useMeasure } from './MeasureTool';
import ModelErrorBoundary from './ModelErrorBoundary';

// Put the camera at `position` looking at `target` at once (flyTo animates), with the whole model
// (`center`, `radius`) inside the clipping range, including as far out as the zoom buttons go.
export function placeCamera(
  camera: Camera,
  view: { position: Vec3; target: Vector3; center: Vector3; radius: number; fov?: number; minNear?: number },
) {
  const { position, target, center, radius, fov, minNear = 0.01 } = view;
  camera.position.set(...position);
  if (camera instanceof PerspectiveCamera) {
    if (fov) camera.fov = fov;
    const reach = camera.position.distanceTo(center) + radius;
    camera.near = Math.max(reach / 10000, minNear);
    camera.far = Math.max(reach * 2, radius * (ZOOM_MAX_FACTOR + 1) * 2);
    camera.updateProjectionMatrix();
  }
  camera.lookAt(target);
}

// Fit the camera once per `frameKey` when `sphere` arrives (unless `skip` is true, e.g. when a
// manifest default Camera is active), and sync the OrbitControls target if controls mount later.
export function useFitOnce(sphere: Sphere | null, frameKey: string, skip = false) {
  const { camera, size, controls } = useThree();
  const framedKeyRef = useRef<string | null>(null);
  const initialTargetRef = useRef<Vector3 | null>(null);
  const appliedControlsRef = useRef<unknown>(null);

  useEffect(() => {
    if (skip || !sphere) return;
    const { center, radius } = sphere;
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
  }, [skip, sphere, frameKey, camera, controls, size.width, size.height]);
}

export function ModelLoadingChip({ position }: { position?: Vector3 }) {
  const t = useTranslations('Viewer');
  return (
    <Html center position={position} style={{ pointerEvents: 'none' }}>
      <div
        className="flex items-center gap-2 rounded-full bg-[var(--ds-surface)]/85 px-3 py-1.5 text-xs text-[var(--ds-fg)] shadow-sm backdrop-blur-sm whitespace-nowrap"
        role="status"
      >
        <Spinner small />
        <span>{t('loading')}</span>
      </div>
    </Html>
  );
}

// Place the camera from the manifest's default Camera (Presentation 4.0).
// Without lookAt, aim at the model's center.
export function ManifestCamera({ cam, center, radius }: { cam: DefaultCamera; center: Vector3; radius: number }) {
  const { camera, controls } = useThree();
  // Apply once per Camera so progressive upgrades do not pull the view back.
  const applied = useRef<DefaultCamera | null>(null);
  useEffect(() => {
    if (applied.current === cam) return;
    applied.current = cam;
    const target = cam.lookAt ? new Vector3(...cam.lookAt) : center;
    placeCamera(camera, { position: cam.position, target, center, radius, fov: cam.fieldOfView });
    const orbit = controls as unknown as { target?: Vector3; update?: () => void } | null;
    orbit?.target?.copy(target);
    orbit?.update?.();
  }, [cam, center, radius, camera, controls]);
  return null;
}

// Actions requested by the canvas view buttons.
export interface ViewHandle {
  fit: () => void; // fit whole model
  top: () => void; // top-down view
  goTo: (cam: DefaultCamera) => void; // a Camera from the manifest
}

// Fly camera to position looking at target, keeping the model inside the clipping range.
function flyTo(camera: Camera, controls: unknown, c: Vec3, radius: number, position: Vec3, target: Vec3) {
  if (camera instanceof PerspectiveCamera) {
    const reach = Math.hypot(position[0] - c[0], position[1] - c[1], position[2] - c[2]) + radius;
    camera.near = Math.max(reach / 10000, 0.01);
    camera.far = Math.max(camera.far, reach * 2);
    camera.updateProjectionMatrix();
  }
  const orbit = controls as { target: Vector3; update?: () => void; enabled?: boolean } | null;
  runFocusFlight({ camera, controls: orbit, gsap }, position, target);
}

// Handles view-button and story camera flights using the model's bounding sphere.
export function ViewController({ handle, center, radius }: { handle: Ref<ViewHandle>; center: Vector3; radius: number }) {
  const { camera, controls, size } = useThree();
  const views = useMemo((): ViewHandle => {
    const c: Vec3 = [center.x, center.y, center.z];
    // Read fov at click time in case ManifestCamera updated it after mount.
    const fov = () => (camera instanceof PerspectiveCamera ? camera.fov : 50);
    const aspect = size.height > 0 ? size.width / size.height : 1;
    const fly = (position: Vec3, target: Vec3) => flyTo(camera, controls, c, radius, position, target);
    const here: () => Vec3 = () => [camera.position.x, camera.position.y, camera.position.z];
    return {
      fit: () => {
        const v = fitView(c, radius, here(), fov(), aspect);
        fly(v.position, v.target);
      },
      top: () => {
        const v = topView(c, radius, fov(), aspect);
        fly(v.position, v.target);
      },
      goTo: (cam) => fly(cam.position, cam.lookAt ?? c),
    };
  }, [camera, controls, size, center, radius]);
  useImperativeHandle(handle, () => views, [views]);
  // Fly to a story step's Camera once this Scene is mounted.
  const request = useAtomValue(storyCameraAtom);
  const sceneId = useAtomValue(sceneIdAtom);
  const [done, setDone] = useAtom(storyCameraDoneAtom);
  useEffect(() => {
    if (!request || request.seq === done || request.sceneId !== sceneId) return;
    setDone(request.seq);
    views.goTo(request.camera);
  }, [request, done, sceneId, views, setDone]);
  return null;
}

// Compute a power-of-ten floor grid at the bottom of the model's bounding box.
function floorGridLayout(box: Box3, radius: number) {
  const r = radius > 0 && Number.isFinite(radius) ? radius : 1;
  const cell = 10 ** Math.floor(Math.log10(r));
  const divisions = Math.max(2, Math.ceil((3 * r) / cell));
  const center = box.getCenter(new Vector3());
  return { size: divisions * cell, divisions, position: [center.x, box.min.y, center.z] as Vec3 };
}

export function FloorGrid({ box, radius }: { box: Box3; radius: number }) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const { size, divisions, position } = useMemo(() => floorGridLayout(box, radius), [box, radius]);
  return (
    <gridHelper
      args={[size, divisions, isDark ? 0x374151 : 0x9ca3af, isDark ? 0x1f2937 : 0xe5e7eb]}
      position={position}
    />
  );
}

// A glTF point cloud without a material is drawn by three.js one pixel per point,
// which leaves a sparse cloud almost invisible. Give such points a size in metres
// from their spacing (area seen from above / count), so that they touch.
function sizePoints(root: Object3D, fov: number) {
  root.traverse((o) => {
    if (!(o instanceof Points) || !(o.material instanceof PointsMaterial) || o.material.sizeAttenuation) return;
    const box = new Box3().setFromObject(o);
    const count = o.geometry.getAttribute('position')?.count ?? 0;
    if (count === 0) return;
    const spacing = Math.sqrt(((box.max.x - box.min.x) * (box.max.z - box.min.z)) / count);
    // three.js draws a point size*(h/2)/depth px tall; an m-metre object is m*(h/2)/(depth*tan(fov/2))
    o.material.size = (1.5 * spacing) / Math.tan(((fov / 2) * Math.PI) / 180);
    o.material.sizeAttenuation = true;
    o.material.needsUpdate = true;
  });
}

export function useSizedPoints(root: Object3D) {
  const { camera } = useThree();
  const fov = camera instanceof PerspectiveCamera ? camera.fov : 50;
  useMemo(() => sizePoints(root, fov), [root, fov]);
}

export interface PlacedModel {
  url: string;
  position: [number, number, number];
  // Column-major 4x4 transform applied before position.
  matrix?: number[];
}

// Build a Matrix4 from manifest elements, or null when absent.
export const useMatrix4 = (elements: number[] | undefined): Matrix4 | null =>
  useMemo(() => (elements ? new Matrix4().fromArray(elements) : null), [elements]);

// Extra model painted beside the main one, loaded in its own Suspense.
function PlacedGLTF({ url, position, matrix, onClick }: PlacedModel & { onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const model = useGLTF(url);
  useSizedPoints(model.scene);
  const m = useMatrix4(matrix);
  return (
    <group position={position} onClick={onClick}>
      {m ? (
        <group matrix={m} matrixAutoUpdate={false}>
          <Clone object={model.scene} />
        </group>
      ) : (
        <Clone object={model.scene} />
      )}
    </group>
  );
}

export interface StageModel {
  box: Box3;
  sphere: Sphere;
  surface: AnnotationSurface | null;
  ready: boolean;
}

export interface ModelStageState {
  cam: DefaultCamera | null;
  mainMatrix: Matrix4 | null;
  measuring: boolean;
  onMeasureClick: (e: ThreeEvent<MouseEvent>) => void;
  spatialScale: ReturnType<typeof sceneSpatialScaleOf>;
  measurePoints: Vector3[];
}

// Shared stage inputs needed before drawing a format-specific model.
export function useModelStage(): ModelStageState {
  const manifest = useAtomValue(manifestAtom);
  const sceneId = useAtomValue(sceneIdAtom);
  const paintedModels = useAtomValue(paintedModelsAtom);
  const choices = useAtomValue(modelChoicesAtom);

  const cam = useMemo(() => defaultCameraOf(manifest, sceneId), [manifest, sceneId]);
  const mainMatrix = useMatrix4(paintedModels[0] ? chosenOption(paintedModels[0], choices).matrix : undefined);
  const spatialScale = useMemo(() => sceneSpatialScaleOf(manifest, sceneId), [manifest, sceneId]);
  const measuring = useAtomValue(measuringAtom) && !!spatialScale;
  const measure = useMeasure(measuring);

  // Keep one stable click handler so memoized model bodies do not re-render on measure updates.
  const onClickRef = useRef(measure.onClick);
  useEffect(() => {
    onClickRef.current = measure.onClick;
  }, [measure.onClick]);
  const onMeasureClick = useCallback((e: ThreeEvent<MouseEvent>) => {
    onClickRef.current(e);
  }, []);

  return {
    cam,
    mainMatrix,
    measuring,
    onMeasureClick,
    spatialScale,
    measurePoints: measure.points,
  };
}

const EMPTY_EXTRAS: PlacedModel[] = [];

// Preload a progressive model's detailed version in the background, then switch to it.
// useGLTF caches the result so the swap itself does not suspend.
function Upgrade({ url, onReady }: { url: string; onReady: () => void }) {
  useGLTF(url);
  useEffect(onReady, [onReady]);
  return null;
}

// Switch a progressive model whose detailed option is a tileset once the light model
// is ready; tilesets stream progressively and must not be passed to useGLTF.
// The switch unmounts the light model, so first check that the root tileset can be read:
// a missing, broken or login-protected one must leave the light model on screen.
function TilesetUpgrade({ url, ready, onReady }: { url: string; ready: boolean; onReady: () => void }) {
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    fetch(url, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const tileset = (await res.json()) as { asset?: unknown; root?: unknown } | null;
        if (!tileset?.asset || !tileset.root) throw new Error('not a tileset');
        if (!abort.signal.aborted) onReadyRef.current();
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) console.warn('[iiif-viewer] Detailed 3D Tiles not available, keeping the light model:', e);
      });
    return () => abort.abort();
  }, [url, ready]);
  return null;
}

// Switch a progressive model whose detailed option is a Gaussian splat once the light
// model is ready; splats must not be passed to useGLTF. Probe readability first via HEAD
// (falling back to a 1-byte ranged GET for GET-only presigned URLs) so a missing or
// protected detailed splat leaves the light model on screen.
function SplatUpgrade({ url, ready, onReady }: { url: string; ready: boolean; onReady: () => void }) {
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    (async () => {
      let res = await fetch(url, { method: 'HEAD', signal: abort.signal });
      if (res.status === 400 || res.status === 403 || res.status === 405 || res.status === 501) {
        res = await fetch(url, {
          headers: { Range: 'bytes=0-0' },
          signal: abort.signal,
        });
        void res.body?.cancel();
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!abort.signal.aborted) onReadyRef.current();
    })().catch((e: unknown) => {
      if (!abort.signal.aborted) {
        console.warn('[iiif-viewer] Detailed Gaussian splat not available, keeping the light model:', e);
      }
    });
    return () => abort.abort();
  }, [url, ready]);
  return null;
}

// Shared scene features around a format-specific model: camera, grid, view buttons,
// extra GLBs, annotations, and measuring marks.
export default function ModelStage({
  stage,
  model,
  cameraKey,
  extraModels = EMPTY_EXTRAS,
  viewRef,
  children,
}: {
  stage: ModelStageState;
  model: StageModel | null;
  cameraKey?: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
  children?: ReactNode;
}) {
  const showGrid = useAtomValue(showGridAtom);
  const showAnnotations = useAtomValue(showAnnotationsAtom);
  const paintedModels = useAtomValue(paintedModelsAtom);
  const [choices, setChoices] = useAtom(modelChoicesAtom);
  const setModelRadius = useSetAtom(modelRadiusAtom);

  const upgrades = useMemo(
    () =>
      paintedModels.flatMap((m, modelIndex) => {
        const url = upgradeUrl(m, choices);
        if (!url) return [];
        const index = m.options.length - 1;
        const body = m.options[index].body;
        const kind: 'tileset' | 'splat' | 'gltf' = isTilesetModel(body, url)
          ? 'tileset'
          : isSplatModel(body, url)
            ? 'splat'
            : 'gltf';
        // Extra 3D Tiles and Gaussian splat models stay unsupported, so never upgrade an extra to them.
        if (kind !== 'gltf' && modelIndex > 0) return [];
        return [{ id: m.id, url, index, kind }];
      }),
    [paintedModels, choices],
  );

  const radius = model?.sphere.radius ?? null;
  useEffect(() => {
    if (radius !== null) setModelRadius(radius);
    return () => setModelRadius(null);
  }, [radius, setModelRadius]);

  return (
    <>
      {children}
      {model && stage.cam && (
        <ManifestCamera
          key={cameraKey}
          cam={stage.cam}
          center={model.sphere.center}
          radius={model.sphere.radius}
        />
      )}
      {model && showGrid && <FloorGrid box={model.box} radius={model.sphere.radius} />}
      {/* Wait until the model is ready (first tile settled orientation) so story flights
          and view buttons are not consumed before final bounds are known. */}
      {model?.ready && viewRef && (
        <ViewController handle={viewRef} center={model.sphere.center} radius={model.sphere.radius} />
      )}
      {extraModels.map((m, i) => (
        // Leave out an extra model that fails to load; keep the rest.
        <ModelErrorBoundary key={`${i}:${m.url}`}>
          <Suspense fallback={null}>
            <PlacedGLTF url={m.url} position={m.position} matrix={m.matrix} onClick={stage.onMeasureClick} />
          </Suspense>
        </ModelErrorBoundary>
      ))}
      {upgrades.map((u) => {
        const markReady = () =>
          startTransition(() => setChoices((c) => (u.id in c ? c : { ...c, [u.id]: u.index })));
        return (
          // Give up a failed detailed version and keep the light one.
          <ModelErrorBoundary key={u.id}>
            <Suspense fallback={null}>
              {u.kind === 'tileset' ? (
                <TilesetUpgrade url={u.url} ready={Boolean(model?.ready)} onReady={markReady} />
              ) : u.kind === 'splat' ? (
                <SplatUpgrade url={u.url} ready={Boolean(model?.ready)} onReady={markReady} />
              ) : (
                <Upgrade url={u.url} onReady={markReady} />
              )}
            </Suspense>
          </ModelErrorBoundary>
        );
      })}
      {/* Hide annotation marks while measuring so mark clicks do not mix with picks. */}
      {model?.ready && model.surface && showAnnotations && !stage.measuring && (
        <Annotations surface={model.surface} />
      )}
      {model && stage.measuring && stage.spatialScale && (
        <MeasureMarks
          points={stage.measurePoints}
          scale={stage.spatialScale}
          size={model.sphere.radius * 0.012}
        />
      )}
    </>
  );
}
