'use client';

import { useEffect, useMemo, useState, type Ref } from 'react';
import { useThree } from '@react-three/fiber';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { Box3, Sphere, Vector3 } from 'three';
import { useAtomValue } from 'jotai';
import { chosenOption, isSplatPlyHeader, robustBounds } from '../../core';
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

const MAX_BOUND_SAMPLES = 100_000;

function leafNameOf(url: string): string {
  let pathname: string;
  try {
    pathname = new URL(url, 'https://example.invalid').pathname;
  } catch {
    pathname = url.split(/[?#]/, 1)[0];
  }
  const slash = pathname.lastIndexOf('/');
  return slash >= 0 ? pathname.slice(slash + 1) : pathname;
}

function hasExtension(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1;
}

function resolveSplatFileName(url: string, fallbackUrl?: string): string {
  const direct = leafNameOf(url);
  if (hasExtension(direct)) return direct;
  if (fallbackUrl) {
    const fallback = leafNameOf(fallbackUrl);
    if (hasExtension(fallback)) return fallback;
  }
  return direct || 'model';
}

function hasPlyMagic(bytes: Uint8Array): boolean {
  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }
  if (bytes.length < offset + 4) return false;
  const p = bytes[offset] | 0x20;
  const l = bytes[offset + 1] | 0x20;
  const y = bytes[offset + 2] | 0x20;
  const sep = bytes[offset + 3];
  return (
    p === 0x70 &&
    l === 0x6c &&
    y === 0x79 &&
    (sep === 0x0a || sep === 0x0d || sep === 0x20 || sep === 0x09)
  );
}

function readPlyHeader(bytes: Uint8Array): string {
  const decoder = new TextDecoder('latin1');
  for (const limit of [65536, 1048576, bytes.length]) {
    const len = Math.min(bytes.length, limit);
    const text = decoder.decode(bytes.subarray(0, len));
    if (/(?:^|\r?\n)\s*end_header\s*(?:\r?\n|$)/i.test(text) || len >= bytes.length) {
      return text;
    }
  }
  return '';
}

function sampleSplatBounds(
  mesh: SplatMesh,
  totalSplats: number,
): { box: Box3; sphere: Sphere } | null {
  const stride = Math.max(1, Math.ceil(totalSplats / MAX_BOUND_SAMPLES));
  const sampleCapacity = Math.ceil(totalSplats / stride);
  const positions = new Float32Array(sampleCapacity * 3);
  let offset = 0;

  mesh.forEachSplat((index, center) => {
    if (index % stride !== 0 || offset + 3 > positions.length) return;
    positions[offset] = center.x;
    positions[offset + 1] = center.y;
    positions[offset + 2] = center.z;
    offset += 3;
  });

  const rb = robustBounds(offset === positions.length ? positions : positions.subarray(0, offset));
  if (!rb) return null;

  const box = new Box3(
    new Vector3(rb.min[0], rb.min[1], rb.min[2]),
    new Vector3(rb.max[0], rb.max[1], rb.max[2]),
  );
  const sphere = box.getBoundingSphere(new Sphere());
  if (sphere.radius <= 0) sphere.radius = 1;
  return { box, sphere };
}

interface LoadedSplat {
  url: string;
  mesh: SplatMesh;
  rawBox: Box3;
  rawSphere: Sphere;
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
    () => resolveSplatFileName(url, fallbackOptionUrl),
    [url, fallbackOptionUrl],
  );

  // Keyed by URL so switching models resets state immediately without a stale render.
  const [loaded, setLoaded] = useState<LoadedSplat | null>(null);
  const current = loaded?.url === url ? loaded : null;
  const [fatalErrorState, setFatalErrorState] = useState<{ url: string; error: Error } | null>(null);
  const fatalError = fatalErrorState?.url === url ? fatalErrorState.error : null;

  useEffect(() => {
    let cancelled = false;
    const abort = new AbortController();
    let activeSpark: SparkRenderer | null = null;
    let activeMesh: SplatMesh | null = null;

    (async () => {
      const res = await fetch(url, { signal: abort.signal });
      if (!res.ok) {
        throw new Error(`Failed to load Gaussian splat (HTTP ${res.status})`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (cancelled) return;

      if (hasPlyMagic(bytes)) {
        const header = readPlyHeader(bytes);
        if (!isSplatPlyHeader(header)) {
          throw new Error('This PLY file is not a Gaussian splat');
        }
      }

      const mesh = new SplatMesh({ fileBytes: bytes, fileName });
      try {
        await mesh.initialized;
      } catch (err) {
        mesh.dispose();
        throw err;
      }
      if (cancelled) {
        mesh.dispose();
        return;
      }

      const totalSplats = mesh.splats?.getNumSplats() ?? mesh.numSplats;
      if (totalSplats <= 0) {
        mesh.dispose();
        throw new Error('Gaussian splat file contains no splats');
      }

      const rawBounds = sampleSplatBounds(mesh, totalSplats);
      if (!rawBounds) {
        mesh.dispose();
        throw new Error('Gaussian splat file has no finite splat positions');
      }

      // Owned by the cleanup from here on, also when creating the renderer below throws.
      activeMesh = mesh;
      const spark = new SparkRenderer({ renderer: gl, onDirty: invalidate });
      // Prevent SparkRenderer's internal screen-quad Mesh geometry from intercepting raycasts.
      spark.raycast = () => {};
      scene.add(spark);

      activeSpark = spark;
      setLoaded({ url, mesh, rawBox: rawBounds.box, rawSphere: rawBounds.sphere });
      invalidate();
    })().catch((err: unknown) => {
      if (cancelled || abort.signal.aborted) return;
      const error =
        err instanceof Error ? err : new Error(String(err ?? 'Failed to load Gaussian splat'));
      setFatalErrorState({ url, error });
    });

    return () => {
      cancelled = true;
      abort.abort();
      if (activeSpark) {
        scene.remove(activeSpark);
        activeSpark.dispose();
        activeSpark = null;
      }
      if (activeMesh) {
        const disposed = activeMesh;
        activeMesh = null;
        disposed.dispose();
        setLoaded((prev) => (prev?.mesh === disposed ? null : prev));
      }
    };
  }, [url, fileName, gl, scene, invalidate]);

  const bounds = useMemo(() => {
    if (!current) return null;
    const box = stage.mainMatrix
      ? current.rawBox.clone().applyMatrix4(stage.mainMatrix)
      : current.rawBox;
    const sphere = stage.mainMatrix
      ? current.rawSphere.clone().applyMatrix4(stage.mainMatrix)
      : current.rawSphere;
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
      // radius wrongly hid 22% of them, 2% hid 14%, while marks showing through from behind rose only from 10% to 11%.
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
