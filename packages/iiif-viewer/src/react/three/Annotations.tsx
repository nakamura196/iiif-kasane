'use client';

import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { useThree, useFrame } from '@react-three/fiber';
import gsap from 'gsap';
import AnnotationMarker from './AnnotationMarker';
import AreaMarker from './AreaMarker';
import { useAtom, useAtomValue } from 'jotai';
import { annotationsAtom, selectedAnnotationIdAtom, visibleAnnotationsAtom } from '../atoms';
import { storyNotesAtom, storyOpenAtom } from '../overlays/storyState';
import { useTranslations } from '../env';
import { Vector3, Object3D, Frustum, Matrix4, Raycaster } from 'three';
import { computeFocusCamera, groupByRegion, runFocusFlight } from '../../core';

// Reusable scratch objects for per-frame occlusion checks.
const sharedFrustum = new Frustum();
const sharedMatrix = new Matrix4();
const sharedRaycaster = new Raycaster();
// Disable hit radii on points and lines so point tiles do not hide every mark.
sharedRaycaster.params.Points.threshold = 0;
sharedRaycaster.params.Line.threshold = 0;
const sharedCameraDirection = new Vector3();
const sharedToAnnotation = new Vector3();

const CAMERA_MOVE_THRESHOLD = 0.01; // ignore tiny camera jitter
const IDLE_FRAMES_BEFORE_RAYCAST = 30; // ~0.5s at 60fps
// Cap streaming-triggered occlusion passes to ~5% of wall-clock time (1 / (1 + 20)).
const SUBSCRIBE_COOLDOWN_FACTOR = 20;
const DEFAULT_TOLERANCE = () => 0.01;

/** Surface that annotation marks sit on, used for occlusion raycasts and focus framing. */
export interface AnnotationSurface {
  objects: Object3D[];
  center: [number, number, number];
  radius: number;
  tolerance?: (distance: number) => number;
  subscribe?: (onChange: () => void) => () => void;
}

export default function Annotations({ surface }: { surface: AnnotationSurface }) {
  const t = useTranslations('Viewer');
  const [openAnnotationId, setOpenAnnotationId] = useState<string | null>(null);
  const [selectedAnnotationId, setSelectedAnnotationId] = useAtom(selectedAnnotationIdAtom);
  const [annotations] = useAtom(annotationsAtom);
  const [visibleAnnotations] = useAtom(visibleAnnotationsAtom);
  const { camera } = useThree();
  // OrbitControls (makeDefault) for updating target and pausing controls during flights.
  const controls = useThree((s) => s.controls) as unknown as
    | { target: Vector3; update?: () => void; enabled?: boolean }
    | null;
  const [visibilityMap, setVisibilityMap] = useState<Record<string, boolean>>({});
  const prevCameraPositionRef = useRef(new Vector3());
  const idleFrameCountRef = useRef(0);
  const needsImmediateRaycastRef = useRef(true);
  const subscribeStaleRef = useRef(false);
  const lastPassDurationRef = useRef(0);
  const lastPassEndRef = useRef(0);

  const markStale = useCallback(() => {
    subscribeStaleRef.current = true;
  }, []);

  const scheduleRaycast = useCallback(() => {
    idleFrameCountRef.current = 0;
    needsImmediateRaycastRef.current = true;
  }, []);

  // Re-run after the idle wait when the surface changes; geometry updates only mark stale
  // so streaming tiles do not reset the wait.
  useEffect(() => {
    scheduleRaycast();
    return surface.subscribe?.(markStale);
  }, [surface, scheduleRaycast, markStale]);

  // Re-run after the idle wait when annotations change.
  useEffect(() => {
    scheduleRaycast();
  }, [annotations, scheduleRaycast]);

  // Group annotations sharing the same target region into a single mark.
  const regionGroups = useMemo(() => groupByRegion(visibleAnnotations), [visibleAnnotations]);
  // Preserve 1-based numbering from the full annotation list.
  const numberOf = useMemo(
    () => new Map(annotations.map((a, i) => [a.id, i + 1])),
    [annotations],
  );

  const annotationPositions = useMemo(() => {
    const positions: Record<string, Vector3> = {};
    annotations.forEach((annotation) => {
      const value = annotation.data?.target?.selector?.value;
      if (value) {
        positions[annotation.id] = new Vector3(value[0], value[1], value[2]);
      }
    });
    return positions;
  }, [annotations]);

  // Run occlusion raycasts once the camera settles, throttled to at most once per 30 frames
  // (and at most ~5% of wall-clock time for passes triggered only by streaming updates).
  useFrame(() => {
    if (annotations.length === 0) return;

    const prevCameraPosition = prevCameraPositionRef.current;
    const cameraMoved = camera.position.distanceTo(prevCameraPosition) > CAMERA_MOVE_THRESHOLD;
    prevCameraPosition.copy(camera.position);

    if (cameraMoved) {
      idleFrameCountRef.current = 0;
      needsImmediateRaycastRef.current = true;
      return;
    }

    idleFrameCountRef.current++;

    const immediate = needsImmediateRaycastRef.current;
    const subscribeOnly = !immediate && subscribeStaleRef.current;
    if (!immediate && !subscribeOnly) return;
    if (idleFrameCountRef.current < IDLE_FRAMES_BEFORE_RAYCAST) return;
    // Delay only subscribe-driven passes after a slow pass; keep subscribeStaleRef set so
    // the final stale mark still runs once the cooldown elapses.
    if (
      subscribeOnly &&
      performance.now() - lastPassEndRef.current < lastPassDurationRef.current * SUBSCRIBE_COOLDOWN_FACTOR
    ) {
      return;
    }

    // Reset the counter so continuous geometry updates re-run at most once per 30 frames.
    needsImmediateRaycastRef.current = false;
    subscribeStaleRef.current = false;
    idleFrameCountRef.current = 0;

    const passStart = performance.now();

    sharedMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    sharedFrustum.setFromProjectionMatrix(sharedMatrix);
    camera.getWorldDirection(sharedCameraDirection);

    const newVisibilityMap: Record<string, boolean> = {};
    const inFrustum: { id: string; position: Vector3 }[] = [];

    // Pass 1: frustum and front-of-camera culling.
    annotations.forEach((annotation) => {
      const position = annotationPositions[annotation.id];
      if (!position) {
        newVisibilityMap[annotation.id] = true;
        return;
      }

      if (!sharedFrustum.containsPoint(position)) {
        newVisibilityMap[annotation.id] = false;
        return;
      }

      sharedToAnnotation.subVectors(position, camera.position).normalize();
      if (sharedCameraDirection.dot(sharedToAnnotation) <= 0) {
        newVisibilityMap[annotation.id] = false;
        return;
      }

      inFrustum.push({ id: annotation.id, position });
    });

    // Pass 2: raycast only annotations inside the view frustum.
    const toleranceOf = surface.tolerance ?? DEFAULT_TOLERANCE;
    if (surface.objects.length > 0) {
      const prevFar = sharedRaycaster.far;
      try {
        inFrustum.forEach(({ id, position }) => {
          const distance = camera.position.distanceTo(position);
          const limit = distance - toleranceOf(distance);
          if (limit <= sharedRaycaster.near) {
            newVisibilityMap[id] = true;
            return;
          }
          sharedToAnnotation.subVectors(position, camera.position).normalize();
          sharedRaycaster.set(camera.position, sharedToAnnotation);
          sharedRaycaster.far = limit;
          const intersects = sharedRaycaster.intersectObjects(surface.objects, true);
          newVisibilityMap[id] = intersects.length === 0;
        });
      } finally {
        sharedRaycaster.far = prevFar;
      }
    } else {
      inFrustum.forEach(({ id }) => {
        newVisibilityMap[id] = true;
      });
    }

    const passEnd = performance.now();
    lastPassDurationRef.current = Math.max(0, passEnd - passStart);
    lastPassEndRef.current = passEnd;

    setVisibilityMap(newVisibilityMap);
  });

  const focusRadius = surface.radius || 1;
  const focusCenter = surface.center;

  const focusOnAnnotation = useCallback((annotationId: string) => {
    const annotation = annotations.find((a) => a.id === annotationId);
    if (!annotation) return;

    const selector = annotation.data?.target?.selector;
    const value = selector?.value;
    if (!value) return;
    const camPosRaw = selector?.camPos as number[] | undefined;
    const normalRaw = selector?.normal as number[] | undefined;
    const lookAtRaw = selector?.camLookAt as number[] | undefined;

    const { position, target } = computeFocusCamera({
      target: [value[0], value[1], value[2]],
      cameraPos: [camera.position.x, camera.position.y, camera.position.z],
      radius: focusRadius,
      // camPos is valid only when distinct from the point (parser falls back to the point).
      camPos: Array.isArray(camPosRaw) && camPosRaw.length >= 3
        ? [camPosRaw[0], camPosRaw[1], camPosRaw[2]]
        : null,
      // Orbit around the manifest camera's lookAt when present.
      camLookAt: Array.isArray(lookAtRaw) && lookAtRaw.length >= 3
        ? [lookAtRaw[0], lookAtRaw[1], lookAtRaw[2]]
        : null,
      // Face the annotation normal (Voyager direction) when present.
      normal: Array.isArray(normalRaw) && normalRaw.length >= 3
        ? [normalRaw[0], normalRaw[1], normalRaw[2]]
        : null,
      // Fallback: look outward from the model center toward the point.
      center: focusCenter,
    });

    runFocusFlight({ camera, controls, gsap }, position, target);
  }, [annotations, camera, controls, focusRadius, focusCenter]);

  // A click on a mark that has its own Camera (`scope`) flies there: that is the view its maker chose.
  // A mark without one only opens its label, and the view moves from the label's button: framing the
  // point by itself went right up to it (Lincoln's life mask, 2026-11-12), unlike Voyager, which stays.
  // Notes picked elsewhere (the list) still fly, as before.
  const stay = useRef(false);
  const ownCamera = (a: (typeof annotations)[number] | undefined): boolean => {
    const s = a?.data?.target?.selector;
    const cam = s?.camPos as number[] | undefined;
    const at = s?.value as number[] | undefined;
    return !!cam && !!at && cam.some((v, i) => v !== at[i]);
  };
  const pick = (a: (typeof annotations)[number]) => {
    if (a.id === selectedAnnotationId) {
      // Already selected (effect will not re-run): open it and fly back to its Camera.
      setOpenAnnotationId(a.id);
      if (ownCamera(a)) focusOnAnnotation(a.id);
      return;
    }
    stay.current = !ownCamera(a);
    setSelectedAnnotationId(a.id);
  };
  // While a story is read, each step opens the label of the notes it names (`scope`), as a Voyager tour
  // step opens its active annotation, and the other marks step back. A step that names none closes it.
  const storyOpen = useAtomValue(storyOpenAtom);
  const storyNotes = useAtomValue(storyNotesAtom);
  const told = storyOpen ? storyNotes : null;
  // adjusted while rendering (not in an effect): a new step, or the story opened, opens its note
  const [toldBefore, setToldBefore] = useState(told);
  if (told !== toldBefore) {
    setToldBefore(told);
    if (told) setOpenAnnotationId(told[0] ?? null);
  }
  const zoom = { label: t('zoomToNote'), onClick: () => openAnnotationId && focusOnAnnotation(openAnnotationId) };

  useEffect(() => {
    if (selectedAnnotationId) {
      setOpenAnnotationId(selectedAnnotationId);
      if (stay.current) stay.current = false;
      else focusOnAnnotation(selectedAnnotationId);
    }
  }, [selectedAnnotationId, focusOnAnnotation]);

  return (
    <>
      {regionGroups.map((group) => {
        // Use the first annotation's selector shape (shared across a region group).
        const annotation = group.annotations[0];
        const type = annotation.data?.target?.selector?.type;
        const isOpen = group.annotations.some((a) => a.id === openAnnotationId);
        const dimmed = !!told?.length && !group.annotations.some((a) => told.includes(a.id));
        const label = group.annotations.length > 1
          ? group.annotations.map((a) => a.data.body.label).filter(Boolean).join(' / ')
          : undefined;

        return type === 'PointSelector' ? (
          <AnnotationMarker
            key={group.key}
            annotation={annotation}
            label={label}
            isOpen={isOpen}
            onClick={() => pick(annotation)}
            action={isOpen ? zoom : undefined}
            isVisible={visibilityMap[annotation.id] ?? true}
            dimmed={dimmed}
            named={storyOpen}
          />
        ) : (
          <AreaMarker
            key={group.key}
            number={String(numberOf.get(annotation.id) ?? '')}
            annotation={annotation}
            label={label}
            isOpen={isOpen}
            onClick={() => pick(annotation)}
          />
        );
      })}
    </>
  );
}
