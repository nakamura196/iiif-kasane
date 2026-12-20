// Downloads and decodes Gaussian splats, and shares the result between the background load of a
// progressive model (SplatUpgrade) and the display (SplatScene). Imports spark, so only
// lazily loaded modules may import this file.

import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { Box3, Sphere, Vector3, type WebGLRenderer } from 'three';
import { isSplatPlyHeader, robustBounds } from '../../core';

const MAX_BOUND_SAMPLES = 100_000;
// How long a decoded splat outlives its last user: long enough to hand it from the
// background load to the display, short enough to free its memory soon.
const KEEP_MS = 5000;

export interface SplatAsset {
  mesh: SplatMesh;
  box: Box3;
  sphere: Sphere;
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

function sampleSplatBounds(splats: NonNullable<SplatMesh['splats']>): { box: Box3; sphere: Sphere } | null {
  const totalSplats = splats.getNumSplats();
  const stride = Math.max(1, Math.ceil(totalSplats / MAX_BOUND_SAMPLES));
  const sampleCapacity = Math.ceil(totalSplats / stride);
  const positions = new Float32Array(sampleCapacity * 3);
  let offset = 0;

  splats.forEachSplat((index, center) => {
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

async function loadSplat(url: string, fileName: string, signal: AbortSignal): Promise<SplatAsset> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Failed to load Gaussian splat (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  signal.throwIfAborted();
  if (hasPlyMagic(bytes) && !isSplatPlyHeader(readPlyHeader(bytes))) {
    throw new Error('This PLY file is not a Gaussian splat');
  }

  // extSplats keeps the centres as 32-bit floats. spark's default rounds them to 16 bits, which
  // turns millimetre or map coordinates into visible steps and cannot hold values above 65504.
  const mesh = new SplatMesh({ fileBytes: bytes, fileName, extSplats: true });
  try {
    await mesh.initialized;
    signal.throwIfAborted();
    // A file with built-in levels of detail has its splats only in lodSplats.
    const splats = mesh.extSplats?.lodSplats ?? mesh.splats;
    if (!splats || splats.getNumSplats() <= 0) throw new Error('Gaussian splat file contains no splats');
    const bounds = sampleSplatBounds(splats);
    if (!bounds) throw new Error('Gaussian splat file has no finite splat positions');
    return { mesh, ...bounds };
  } catch (err) {
    mesh.dispose();
    throw err;
  }
}

interface Entry {
  promise: Promise<SplatAsset>;
  asset: SplatAsset | null;
  abort: AbortController;
  users: number;
  timer?: ReturnType<typeof setTimeout>;
}

// Per renderer, because a mesh can stand in only one scene (Compare shows two).
const entries = new WeakMap<WebGLRenderer, Map<string, Entry>>();

/** The decoded splat, if it is already there. */
export const loadedSplat = (gl: WebGLRenderer, url: string): SplatAsset | null =>
  entries.get(gl)?.get(url)?.asset ?? null;

/** Loads a splat, or joins a load of the same URL. Call `release` once when done with it. */
export function acquireSplat(
  gl: WebGLRenderer,
  url: string,
  fileName: string,
): { promise: Promise<SplatAsset>; release: () => void } {
  const byUrl = entries.get(gl) ?? new Map<string, Entry>();
  entries.set(gl, byUrl);
  let entry = byUrl.get(url);
  if (!entry) {
    const abort = new AbortController();
    const created: Entry = { promise: loadSplat(url, fileName, abort.signal), asset: null, abort, users: 0 };
    created.promise.then(
      (asset) => {
        created.asset = asset;
      },
      () => {
        // Let a later visit try again.
        if (byUrl.get(url) === created) byUrl.delete(url);
      },
    );
    byUrl.set(url, created);
    entry = created;
  }
  const held = entry;
  clearTimeout(held.timer);
  held.users++;
  return {
    promise: held.promise,
    release: () => {
      if (--held.users > 0) return;
      held.timer = setTimeout(
        () => {
          if (byUrl.get(url) === held) byUrl.delete(url);
          held.abort.abort();
          held.promise.then(({ mesh }) => mesh.dispose(), () => {});
        },
        held.asset ? KEEP_MS : 0,
      );
    },
  };
}

/**
 * Creates the object that draws the splats of a scene. `even` is false when the manifest mirrors
 * or stretches the splat: spark then has to work with full covariances, because its normal mode
 * replaces the three scales by their average.
 */
export function createSplatRenderer(gl: WebGLRenderer, onDirty?: () => void, even = true): SparkRenderer {
  const spark = new SparkRenderer({ renderer: gl, onDirty, accumExtSplats: true, covSplats: !even });
  // Its internal screen-sized mesh must not catch clicks.
  spark.raycast = () => {};
  return spark;
}

/** Matches the mesh to the mode of `createSplatRenderer`. */
export function setSplatMode(mesh: SplatMesh, even: boolean) {
  if (mesh.covSplats === !even) return;
  mesh.covSplats = !even;
  mesh.updateGenerator();
}
