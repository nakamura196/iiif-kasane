// Loads a Potree point cloud. Imports potree-core, so only lazily loaded modules may import this file.

import {
  PointSizeType,
  Potree,
  type PointCloudOctree,
  type PointCloudOctreeGeometry,
  type PointCloudOctreeGeometryNode,
} from 'potree-core';
import { Box3, BufferAttribute, Points, type Intersection, type Raycaster } from 'three';
import {
  checkPotreeCloud,
  checkPotreeNodeFile,
  heightColour,
  potreeFileUrl,
  shownLevelAt,
} from '../../core/services/potree';

// Points drawn at once. potree-core keeps up to twice as many in memory.
const POINT_BUDGET = 2_000_000;
const POINT_BUDGET_COARSE = 700_000; // phones and tablets

export interface PotreeAsset {
  potree: Potree;
  cloud: PointCloudOctree;
  /** Bounds of the points in the coordinates of the file (z up). */
  box: Box3;
  /** Distance between points of the first level; each further level halves it. */
  spacing: number;
  dispose: () => void;
}

const coarsePointer = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

const isFirstNode = (url: string) => new URL(url).pathname.endsWith('/r.bin');

// Hits the points as they are drawn: each one as wide as the gap to its neighbours, which depends on the
// finest node shown at that place. three.js has one radius for all points, in scene units (1 by default),
// which fits neither a coin nor a town.
// Measured on an aerial scan, 100 marks placed 30 m under the ground: with half the gap 32 of them showed
// through from above and 37 at 45 degrees, with the whole gap 0 and 7; marks on the ground stayed visible.
// Gives only the nearest hit, at the point itself rather than beside it on the ray.
function raycastCloud(cloud: PointCloudOctree, spacing: number, raycaster: Raycaster, hits: Intersection[]): void {
  const shown = new Set(cloud.visibleNodes.map((n) => n.name));
  const params = raycaster.params.Points;
  const before = params.threshold;
  let nearest: Intersection | null = null;
  try {
    for (const node of cloud.visibleNodes) {
      const points = node.sceneNode;
      if (!points?.geometry) continue;
      const position = points.geometry.getAttribute('position');
      const size = node.boundingBox.max.x - node.boundingBox.min.x;
      const found: Intersection[] = [];
      params.threshold = spacing / 2 ** node.level;
      Points.prototype.raycast.call(points, raycaster, found);
      for (const hit of found) {
        if (hit.index === undefined || (nearest && hit.distance >= nearest.distance)) continue;
        const at: [number, number, number] = [position.getX(hit.index), position.getY(hit.index), position.getZ(hit.index)];
        if ((hit.distanceToRay ?? 0) > spacing / 2 ** shownLevelAt(node.name, size, at, shown)) continue;
        nearest = hit;
        nearest.point.set(...at).applyMatrix4(points.matrixWorld);
      }
    }
  } finally {
    params.threshold = before;
  }
  if (nearest) hits.push(nearest);
}

// Colours by height for a file without colours. potree-core has such a mode, but it takes the height
// from the z of the scene, which is not up here.
function colourByHeight(node: PointCloudOctreeGeometryNode, low: number, high: number): void {
  const geometry = node.geometry;
  if (!geometry || geometry.getAttribute('color')) return;
  const position = geometry.getAttribute('position');
  const colours = new Uint8Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    colours.set(heightColour((node.boundingBox.min.z + position.getZ(i) - low) / (high - low)), i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colours, 3, true));
}

/** `onNodeError` gets every node whose points could not be loaded; `isFirst` when nothing can be shown. */
export async function loadPotree(
  url: string,
  signal: AbortSignal,
  onNodeError: (error: unknown, isFirst: boolean) => void,
): Promise<PotreeAsset> {
  const rootUrl = new URL(url, window.location.href).toString();
  let pointBytes = 1;
  const potree = new Potree();
  potree.pointBudget = coarsePointer() ? POINT_BUDGET_COARSE : POINT_BUDGET;

  // potree-core asks for 'cloud.js' by name, so a signed URL reaches it only through getUrl. It reads
  // any answer as points, also an error page, so check the answers here.
  const cloud = await potree.loadPointCloud('cloud.js', {
    getUrl: async (file) => (file === 'cloud.js' ? rootUrl : potreeFileUrl(file, rootUrl)),
    fetch: async (input, init) => {
      try {
        const res = await fetch(input, { ...init, signal });
        if (!res.ok) throw new Error(`Failed to load point cloud (HTTP ${res.status})`);
        if (input === rootUrl) {
          pointBytes = checkPotreeCloud(await res.clone().json());
          return res;
        }
        const data = await res.arrayBuffer();
        checkPotreeNodeFile(new URL(String(input)).pathname, res.headers.get('content-type'), data.byteLength, pointBytes);
        return new Response(data);
      } catch (e) {
        if (!isFirstNode(String(input))) throw e;
        // Asked for before `loader.load` below is in place, and its promise is dropped, so report it
        // here. Nothing waits for the answer.
        if (!signal.aborted) onNodeError(e, true);
        return new Promise<Response>(() => {});
      }
    },
  });

  // cloud.js always gives this kind (the other one is for metadata.json).
  const geometry = cloud.pcoGeometry as PointCloudOctreeGeometry;
  // For a node that also reads a hierarchy file, potree-core drops the promise of its points: a failure
  // would go unnoticed and keep one of the few loading slots for ever. So settle failures here.
  const load = geometry.loader.load.bind(geometry.loader);
  geometry.loader.load = (node) =>
    load(node).catch((e: unknown) => {
      node.loading = false;
      node.failed = true;
      geometry.numNodesLoading--;
      if (!signal.aborted) onNodeError(e, false);
    });
  const dispose = () => {
    // potree-core leaves the geometry of the root node.
    geometry.root?.geometry?.dispose();
    cloud.dispose();
  };
  if (signal.aborted) {
    dispose();
    signal.throwIfAborted();
  }

  const { material } = cloud;
  material.size = 1;
  material.pointSizeType = PointSizeType.ADAPTIVE;
  // Its default takes the colours of the file for linear ones and makes them too bright.
  material.outputColorEncoding = material.inputColorEncoding;
  if (!geometry.pointAttributes.hasColors()) {
    const { min, max } = geometry.tightBoundingBox;
    const colour = (node: PointCloudOctreeGeometryNode) => colourByHeight(node, min.z, max.z);
    geometry.addNodeLoadedCallback(colour);
    if (geometry.root.loaded) colour(geometry.root); // files before 1.5 come with it
  }

  const { spacing } = geometry;
  cloud.raycast = ((raycaster: Raycaster, hits: Intersection[]) => {
    raycastCloud(cloud, spacing, raycaster, hits);
    return false; // the nodes below are done
  }) as typeof cloud.raycast;

  // Survey coordinates are kept (cloud.position holds the offset of the file).
  const box = geometry.tightBoundingBox.clone().translate(cloud.position);
  return { potree, cloud, box, spacing, dispose };
}
