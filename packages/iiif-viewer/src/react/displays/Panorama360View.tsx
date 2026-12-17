'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampPanoramaFov,
  clampPanoramaPitch,
  DEFAULT_PANORAMA_VIEW,
  wrapPanoramaYaw,
} from '../../core';
import { useTranslations } from '../env';
import { LoadingOverlay } from '../layout/Loading';

interface Panorama360ViewProps {
  /** URL of the equirectangular image to display in 360°. */
  src: string;
  /** Optional CSS filter (brightness, contrast, etc.) from Display Adjustments. */
  imageFilter?: string;
  /** Switches back to flat 2D image display. */
  onExit360?: () => void;
}

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;
varying vec2 vNdc;
uniform sampler2D uTex;
uniform float uYaw;
uniform float uPitch;
uniform float uTanHalfFov;
uniform float uAspect;

void main() {
  // Ray in camera space looking down -Z
  vec3 r = normalize(vec3(vNdc.x * uTanHalfFov * uAspect, vNdc.y * uTanHalfFov, -1.0));

  // Pitch around X axis
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  vec3 rp = vec3(r.x, r.y * cp - r.z * sp, r.y * sp + r.z * cp);

  // Yaw around Y axis
  float cy = cos(uYaw);
  float sy = sin(uYaw);
  vec3 d = normalize(vec3(rp.x * cy + rp.z * sy, rp.y, -rp.x * sy + rp.z * cy));

  // Equirectangular projection (WebGL1 NPOT-safe: fract on u, clamp on v)
  float u = fract(0.5 + atan(d.x, -d.z) / 6.28318530718);
  float v = clamp(0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359, 0.001, 0.999);
  gl_FragColor = texture2D(uTex, vec2(u, v));
}
`;

const VIEW_BTN =
  'px-2 py-1 text-xs bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors whitespace-nowrap';

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Interactive 360° equirectangular panorama viewer built on raw WebGL1 (zero Three.js dependency).
 * Supports pointer drag, pinch zoom, mouse wheel FOV zoom, zoom buttons, reset, and flat 2D toggle.
 */
export default function Panorama360View({ src, imageFilter, onExit360 }: Panorama360ViewProps) {
  const t = useTranslations('ImageTools');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef({ ...DEFAULT_PANORAMA_VIEW });
  const drawRef = useRef<() => void>(() => {});
  const pointersRef = useRef<Map<number, [number, number]>>(new Map());
  const pinchGapRef = useRef(0);

  const [loading, setLoading] = useState(true);
  const [fallbackReason, setFallbackReason] = useState<'webgl' | 'load' | null>(null);
  const [dragging, setDragging] = useState(false);

  // Initialize WebGL context and load equirectangular texture whenever `src` changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;

    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: false });
    if (!gl) {
      queueMicrotask(() => {
        if (!disposed) {
          setFallbackReason('webgl');
          setLoading(false);
        }
      });
      return () => {
        disposed = true;
      };
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !program) {
      queueMicrotask(() => {
        if (!disposed) {
          setFallbackReason('webgl');
          setLoading(false);
        }
      });
      return () => {
        disposed = true;
      };
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      queueMicrotask(() => {
        if (!disposed) {
          setFallbackReason('webgl');
          setLoading(false);
        }
      });
      return () => {
        disposed = true;
      };
    }

    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTex = gl.getUniformLocation(program, 'uTex');
    const uYaw = gl.getUniformLocation(program, 'uYaw');
    const uPitch = gl.getUniformLocation(program, 'uPitch');
    const uTanHalfFov = gl.getUniformLocation(program, 'uTanHalfFov');
    const uAspect = gl.getUniformLocation(program, 'uAspect');

    const texture = gl.createTexture();
    let textureReady = false;

    const render = () => {
      if (disposed || !textureReady) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uTex, 0);
      gl.uniform1f(uYaw, (viewRef.current.yaw * Math.PI) / 180);
      gl.uniform1f(uPitch, (viewRef.current.pitch * Math.PI) / 180);
      gl.uniform1f(uTanHalfFov, Math.tan(((viewRef.current.fov * Math.PI) / 180) * 0.5));
      gl.uniform1f(uAspect, w / h);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    drawRef.current = render;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => render()) : null;
    ro?.observe(canvas);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) return;
      try {
        const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
        let source: TexImageSource = img;
        if (img.naturalWidth > maxTex || img.naturalHeight > maxTex) {
          const scale = Math.min(maxTex / img.naturalWidth, maxTex / img.naturalHeight);
          const off = document.createElement('canvas');
          off.width = Math.max(1, Math.floor(img.naturalWidth * scale));
          off.height = Math.max(1, Math.floor(img.naturalHeight * scale));
          off.getContext('2d')?.drawImage(img, 0, 0, off.width, off.height);
          source = off;
        }
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        textureReady = true;
        setFallbackReason(null);
        setLoading(false);
        render();
      } catch {
        setFallbackReason('load');
        setLoading(false);
      }
    };
    img.onerror = () => {
      if (disposed) return;
      setFallbackReason('load');
      setLoading(false);
    };
    queueMicrotask(() => {
      if (!disposed) {
        setLoading(true);
        setFallbackReason(null);
      }
    });
    img.src = src;

    return () => {
      disposed = true;
      drawRef.current = () => {};
      ro?.disconnect();
      gl.deleteTexture(texture);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [src]);

  const zoomBy = useCallback((deltaFov: number) => {
    viewRef.current.fov = clampPanoramaFov(viewRef.current.fov + deltaFov);
    drawRef.current();
  }, []);

  const resetView = useCallback(() => {
    viewRef.current = { ...DEFAULT_PANORAMA_VIEW };
    drawRef.current();
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, [e.clientX, e.clientY]);
    pinchGapRef.current = 0;
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    const next: [number, number] = [e.clientX, e.clientY];
    pointersRef.current.set(e.pointerId, next);

    if (pointersRef.current.size === 2) {
      const [[x1, y1], [x2, y2]] = [...pointersRef.current.values()];
      const gap = Math.hypot(x2 - x1, y2 - y1);
      if (pinchGapRef.current > 0) {
        const scale = pinchGapRef.current / Math.max(gap, 1);
        viewRef.current.fov = clampPanoramaFov(viewRef.current.fov * scale);
        drawRef.current();
      }
      pinchGapRef.current = gap;
      return;
    }

    const h = Math.max(1, e.currentTarget.clientHeight);
    const degPerPx = viewRef.current.fov / h;
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    viewRef.current.yaw = wrapPanoramaYaw(viewRef.current.yaw - dx * degPerPx);
    viewRef.current.pitch = clampPanoramaPitch(viewRef.current.pitch + dy * degPerPx);
    drawRef.current();
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    pinchGapRef.current = 0;
    if (pointersRef.current.size === 0) setDragging(false);
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    zoomBy(e.deltaY > 0 ? 5 : -5);
  };

  return (
    <div
      data-testid="panorama-360-view"
      className="relative flex-1 min-h-0 min-w-0 bg-black overflow-hidden select-none"
    >
      {fallbackReason ? (
        <div className="relative w-full h-full flex flex-col items-center justify-center p-4 gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt=""
            className="max-w-full max-h-[85%] object-contain"
            style={imageFilter ? { filter: imageFilter } : undefined}
          />
          <p className="text-xs text-gray-300">{t('panoramaFallback')}</p>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          data-testid="panorama-360-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onWheel={onWheel}
          className={`block w-full h-full touch-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={imageFilter ? { filter: imageFilter } : undefined}
        />
      )}

      {loading && !fallbackReason && <LoadingOverlay label={t('panoramaLoading')} />}

      {/* Right-side controls (matching 3D viewer style; sits cleanly inside viewer-stage below viewer-topbar) */}
      <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-2">
        <div className="flex flex-col rounded overflow-hidden shadow">
          <button
            type="button"
            onClick={() => zoomBy(-10)}
            className="w-[29px] h-[29px] bg-white dark:bg-gray-800 flex items-center justify-center text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors border-b border-gray-200 dark:border-gray-600"
            aria-label="Zoom in"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v12M6 12h12" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => zoomBy(10)}
            className="w-[29px] h-[29px] bg-white dark:bg-gray-800 flex items-center justify-center text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            aria-label="Zoom out"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 12h12" />
            </svg>
          </button>
        </div>
        <div className="flex flex-col rounded overflow-hidden shadow">
          <button
            type="button"
            onClick={resetView}
            className={`${VIEW_BTN} ${onExit360 ? 'border-b border-gray-200 dark:border-gray-600' : ''}`}
          >
            {t('panoramaReset')}
          </button>
          {onExit360 && (
            <button type="button" onClick={onExit360} className={VIEW_BTN} data-testid="panorama-exit-2d">
              {t('panoramaExit2d')}
            </button>
          )}
        </div>
      </div>

      <div className="pointer-events-none absolute left-3 bottom-3 z-10 rounded bg-black/60 px-2.5 py-1 text-xs text-white/90">
        {t('panoramaHint')}
      </div>
    </div>
  );
}
