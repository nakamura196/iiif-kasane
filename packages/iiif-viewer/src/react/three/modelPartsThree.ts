import { MeshStandardMaterial } from 'three';

export interface BasisMaterialPool {
  get: (key: string, color: string) => MeshStandardMaterial;
  dispose: () => void;
}

/**
 * 推定根拠（basis）キーごとに 1 つの MeshStandardMaterial をキャッシュして返すプール。
 * モデルの切り替え・アンマウント時に dispose() を呼んで GPU リソースを解放する。
 */
export function createBasisMaterialPool(): BasisMaterialPool {
  const cache = new Map<string, MeshStandardMaterial>();
  return {
    get(key: string, color: string): MeshStandardMaterial {
      const cacheKey = `${key}:${color}`;
      const existing = cache.get(cacheKey);
      if (existing) return existing;
      const material = new MeshStandardMaterial({
        name: `basis:${key}`,
        color,
        roughness: 0.78,
        metalness: 0.05,
      });
      cache.set(cacheKey, material);
      return material;
    },
    dispose(): void {
      for (const mat of cache.values()) {
        mat.dispose();
      }
      cache.clear();
    },
  };
}
