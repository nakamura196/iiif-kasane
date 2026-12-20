'use client';

import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { splatFileName } from '../../core/services/splatFile';
import { acquireSplat, createSplatRenderer } from './splatAsset';

// Switch a progressive model whose detailed option is a Gaussian splat. A splat cannot be drawn
// before its whole file is there, so download and decode it while the light model stays on
// screen. A missing, protected or broken file, or a three.js too old for spark, leaves it there.
export default function SplatUpgrade({
  url,
  ready,
  onReady,
}: {
  url: string;
  ready: boolean;
  onReady: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let release = () => {};
    (async () => {
      // Throws when this three.js cannot draw splats; then do not download anything.
      createSplatRenderer(gl).dispose();
      const held = acquireSplat(gl, url, splatFileName(url));
      release = held.release;
      await held.promise;
      if (!cancelled) onReadyRef.current();
    })().catch((e: unknown) => {
      if (!cancelled) {
        console.warn('[iiif-viewer] Detailed Gaussian splat not available, keeping the light model:', e);
      }
    });
    return () => {
      cancelled = true;
      release();
    };
  }, [gl, url, ready]);
  return null;
}
