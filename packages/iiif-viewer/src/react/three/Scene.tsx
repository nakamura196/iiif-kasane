'use client';

import { lazy, memo, Suspense, useEffect, useMemo, useRef, type Ref, type RefObject } from 'react';
import { Bounds, Clone, useAnimations, useGLTF } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { Box3, Group, Matrix4, Mesh, Sphere, type AnimationClip, type Material, type Object3D } from 'three';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  colorAttributeAtom,
  colorByBasisAtom,
  hiddenModelPartsAtom,
  modelAnimationAtom,
  modelChoicesAtom,
  modelInspectionAtom,
  paintedModelsAtom,
} from '../atoms';
import { createBasisMaterialPool, type BasisMaterialPool } from './modelPartsThree';
import type { AnnotationSurface } from './Annotations';
import ModelStage, {
  useModelStage,
  useSizedPoints,
  type PlacedModel,
  type StageModel,
  type ViewHandle,
} from './ModelStage';
import {
  applyAttributeColoring,
  applyPartVisibility,
  chosenOption,
  createBasisColorState,
  initialHiddenPartsOf,
  inspectModelScene,
  isSplatUrlAmong,
  isTilesetUrlAmong,
  type BasisColorState,
  type SceneNodeLike,
} from '../../core';
import { isPotreeUrlAmong } from '../../core/services/potree';

export type { PlacedModel, ViewHandle } from './ModelStage';

const GLB_OCCLUSION_TOLERANCE = () => 0.01;

// Loop all glTF animation clips together; modelAnimationAtom.playing pauses or resumes them.
function useModelAnimation(model: { animations: AnimationClip[] }) {
  const root = useRef<Group>(null);
  const { actions } = useAnimations(model.animations, root);
  const setAnimation = useSetAtom(modelAnimationAtom);
  const { playing } = useAtomValue(modelAnimationAtom);

  useEffect(() => {
    setAnimation({ clips: model.animations.length, playing: true });
    return () => setAnimation({ clips: 0, playing: true });
  }, [model, setAnimation]);

  useEffect(() => {
    const all = Object.values(actions);
    all.forEach((a) => a?.reset().play());
    return () => all.forEach((a) => a?.stop());
  }, [actions]);

  useEffect(() => {
    Object.values(actions).forEach((a) => {
      if (a) a.paused = !playing;
    });
  }, [actions, playing]);

  return root;
}

// Animated models render as primitives because cloning rebuilds light targets at the origin.
// Memoized so state toggles (basis coloring, parts, annotations) do not make <Clone> reset props.
const ModelBody = memo(function ModelBody({
  model,
  mainMatrix,
  rootRef,
  onClick,
}: {
  model: { scene: Object3D; animations: AnimationClip[] };
  mainMatrix: Matrix4 | null;
  rootRef: RefObject<Group | null>;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const drawn = model.animations.length > 0 ? <primitive object={model.scene} /> : <Clone object={model.scene} />;
  return (
    <group ref={rootRef} onClick={onClick}>
      {mainMatrix ? (
        <group matrix={mainMatrix} matrixAutoUpdate={false}>
          {drawn}
        </group>
      ) : (
        drawn
      )}
    </group>
  );
});

function GltfScene({
  glbUrl,
  extraModels = [],
  viewRef,
}: {
  glbUrl: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
}) {
  const [modelInspection, setModelInspection] = useAtom(modelInspectionAtom);
  const [colorAttribute, setColorAttribute] = useAtom(colorAttributeAtom);
  const [colorByBasis, setColorByBasis] = useAtom(colorByBasisAtom);
  const [hiddenParts, setHiddenParts] = useAtom(hiddenModelPartsAtom);

  const stage = useModelStage();
  const model = useGLTF(glbUrl);
  useSizedPoints(model.scene);

  const rawBox = useMemo(() => new Box3().setFromObject(model.scene), [model]);
  const box = useMemo(
    () => (stage.mainMatrix ? rawBox.clone().applyMatrix4(stage.mainMatrix) : rawBox),
    [rawBox, stage.mainMatrix],
  );
  const sphere = useMemo(() => {
    const s = rawBox.getBoundingSphere(new Sphere());
    return stage.mainMatrix ? s.applyMatrix4(stage.mainMatrix) : s;
  }, [rawBox, stage.mainMatrix]);

  // Build the occlusion surface from model.scene meshes and un-transformed sphere.
  const surface = useMemo<AnnotationSurface>(() => {
    const objects: Mesh[] = [];
    model.scene.traverse((child) => {
      if (child.type === 'Mesh') {
        objects.push(child as Mesh);
      }
    });
    const rawSphere = rawBox.getBoundingSphere(new Sphere());
    return {
      objects,
      center: [rawSphere.center.x, rawSphere.center.y, rawSphere.center.z],
      radius: rawSphere.radius || 1,
      tolerance: GLB_OCCLUSION_TOLERANCE,
    };
  }, [model, rawBox]);

  const stageModel = useMemo<StageModel>(
    () => ({ box, sphere, surface, ready: true }),
    [box, sphere, surface],
  );

  const animationRoot = useModelAnimation(model);

  // Inspect basis metadata and parts on model load; restore materials and state on cleanup.
  const basisColorStateRef = useRef<BasisColorState<Material> | null>(null);
  const basisPoolRef = useRef<BasisMaterialPool | null>(null);

  useEffect(() => {
    const container = stage.mainMatrix ? animationRoot.current?.children[0] : animationRoot.current;
    const sceneRoot = container?.children[0] as unknown as SceneNodeLike<Material> | undefined;
    if (!sceneRoot) return;

    const inspection = inspectModelScene(sceneRoot);
    const initialHidden = initialHiddenPartsOf(inspection.parts);
    const colorState = createBasisColorState<Material>();
    const pool = createBasisMaterialPool();
    basisColorStateRef.current = colorState;
    basisPoolRef.current = pool;

    setModelInspection(inspection);
    setColorAttribute(null);
    setColorByBasis(false);
    setHiddenParts(initialHidden);

    return () => {
      applyAttributeColoring(sceneRoot, null, colorState, pool.get);
      applyPartVisibility(sceneRoot, inspection.parts, new Set(Object.keys(initialHidden)));
      pool.dispose();
      basisColorStateRef.current = null;
      basisPoolRef.current = null;
      setModelInspection(null);
      setColorAttribute(null);
      setColorByBasis(false);
      setHiddenParts({});
    };
  }, [model, stage.mainMatrix, animationRoot, setModelInspection, setColorAttribute, setColorByBasis, setHiddenParts]);

  // Apply attribute or basis coloring to the rendered mesh tree.
  useEffect(() => {
    const container = stage.mainMatrix ? animationRoot.current?.children[0] : animationRoot.current;
    const sceneRoot = container?.children[0] as unknown as SceneNodeLike<Material> | undefined;
    const colorState = basisColorStateRef.current;
    const pool = basisPoolRef.current;
    if (!sceneRoot || !colorState || !pool || !modelInspection) return;
    const activeAttr = colorAttribute ?? (colorByBasis ? 'basis' : null);
    const attrMeta = activeAttr ? modelInspection.attributes?.find((a) => a.key === activeAttr) : undefined;
    const colorMap = attrMeta
      ? new Map(attrMeta.values.map((v) => [v.value, v.color]))
      : activeAttr === 'basis'
        ? new Map(modelInspection.basis.map((b) => [b.key, b.color]))
        : undefined;
    applyAttributeColoring(sceneRoot, activeAttr, colorState, pool.get, colorMap);
  }, [model, stage.mainMatrix, animationRoot, colorAttribute, colorByBasis, modelInspection]);

  // Apply part visibility to the rendered mesh tree.
  useEffect(() => {
    const container = stage.mainMatrix ? animationRoot.current?.children[0] : animationRoot.current;
    const sceneRoot = container?.children[0] as unknown as SceneNodeLike<Material> | undefined;
    if (!sceneRoot || !modelInspection) return;
    const hiddenSet = new Set(
      Object.entries(hiddenParts)
        .filter(([, hidden]) => hidden)
        .map(([id]) => id),
    );
    applyPartVisibility(sceneRoot, modelInspection.parts, hiddenSet);
  }, [model, stage.mainMatrix, animationRoot, hiddenParts, modelInspection]);

  const body = (
    <ModelBody
      model={model}
      mainMatrix={stage.mainMatrix}
      rootRef={animationRoot}
      onClick={stage.onMeasureClick}
    />
  );

  return (
    <ModelStage
      stage={stage}
      model={stageModel}
      extraModels={extraModels}
      viewRef={viewRef}
    >
      {stage.cam ? (
        body
      ) : (
        /* Auto-frame the model regardless of its units (cm/m/mm) or center
           offset. Bounds fits the (makeDefault) OrbitControls camera to the
           model's bounding box on load, replacing the old fixed camera that
           left many Smithsonian scans off-screen / oversized. Only the model is
           wrapped so the fit targets the mesh, not the annotation markers. */
        <Bounds fit clip margin={1.2}>
          {body}
        </Bounds>
      )}
    </ModelStage>
  );
}

const TilesScene = lazy(() => import('./TilesScene'));
const SplatScene = lazy(() => import('./SplatScene'));
const PotreeScene = lazy(() => import('./PotreeScene'));
const EMPTY_EXTRAS: PlacedModel[] = [];

export default function Scene({
  glbUrl,
  extraModels = EMPTY_EXTRAS,
  viewRef,
}: {
  glbUrl: string;
  extraModels?: PlacedModel[];
  viewRef?: Ref<ViewHandle>;
}) {
  const paintedModels = useAtomValue(paintedModelsAtom);
  const choices = useAtomValue(modelChoicesAtom);
  // Match the URL actually being drawn against all painted options first so Compare
  // views and IIIF Auth substitutes/signed URLs pick the right loader.
  const allOptions = useMemo(() => paintedModels.flatMap((pm) => pm.options), [paintedModels]);
  const mainBody = paintedModels[0] ? chosenOption(paintedModels[0], choices).body : undefined;
  const mainIsTileset = isTilesetUrlAmong(glbUrl, allOptions, mainBody);
  const mainIsSplat = !mainIsTileset && isSplatUrlAmong(glbUrl, allOptions, mainBody);
  const mainIsPotree = !mainIsTileset && !mainIsSplat && isPotreeUrlAmong(glbUrl, allOptions, mainBody);

  const { gltfExtras, skippedExtras } = useMemo(() => {
    if (extraModels.length === 0) {
      return { gltfExtras: EMPTY_EXTRAS, skippedExtras: [] as string[] };
    }
    const kept: PlacedModel[] = [];
    const skipped: string[] = [];
    extraModels.forEach((m, i) => {
      const fallbackBody =
        extraModels.length === paintedModels.length - 1 && paintedModels[i + 1]
          ? chosenOption(paintedModels[i + 1], choices).body
          : undefined;
      if (
        isTilesetUrlAmong(m.url, allOptions, fallbackBody) ||
        isSplatUrlAmong(m.url, allOptions, fallbackBody) ||
        isPotreeUrlAmong(m.url, allOptions, fallbackBody)
      ) {
        skipped.push(m.url);
      } else {
        kept.push(m);
      }
    });
    return { gltfExtras: kept, skippedExtras: skipped };
  }, [extraModels, allOptions, paintedModels, choices]);

  const warnedExtrasRef = useRef('');
  const skippedKey = skippedExtras.join('\n');
  useEffect(() => {
    if (!skippedKey || warnedExtrasRef.current === skippedKey) return;
    warnedExtrasRef.current = skippedKey;
    console.warn(
      '[iiif-viewer] Extra 3D Tiles, Gaussian splat and point cloud models are not supported yet and were skipped:',
      skippedExtras,
    );
  }, [skippedKey, skippedExtras]);

  if (mainIsTileset) {
    return (
      <Suspense fallback={null}>
        <TilesScene url={glbUrl} extraModels={gltfExtras} viewRef={viewRef} />
      </Suspense>
    );
  }
  if (mainIsSplat) {
    return (
      <Suspense fallback={null}>
        <SplatScene url={glbUrl} extraModels={gltfExtras} viewRef={viewRef} />
      </Suspense>
    );
  }
  if (mainIsPotree) {
    return (
      <Suspense fallback={null}>
        <PotreeScene url={glbUrl} extraModels={gltfExtras} viewRef={viewRef} />
      </Suspense>
    );
  }
  return <GltfScene glbUrl={glbUrl} extraModels={gltfExtras} viewRef={viewRef} />;
}
