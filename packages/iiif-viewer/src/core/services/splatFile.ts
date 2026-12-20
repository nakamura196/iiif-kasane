// Internal helpers for drawing a Gaussian splat. Framework-free: must not import three.js.
// Not part of the public core barrel.

import { hasSplatExtension, pathnameOf } from './modelUrl';

/**
 * The file name handed to the splat decoder. `.splat` and `.ksplat` have no signature bytes, so
 * the decoder knows them only by extension. The drawn URL may be a substitute (IIIF Auth, a
 * script such as `get.php`), so its name counts only with a known splat extension; otherwise
 * the URL in the manifest decides.
 */
export function splatFileName(url: string, manifestUrl?: string): string {
  const names = [url, manifestUrl ?? ''].map((u) => pathnameOf(u).split('/').pop() ?? '');
  return names.find((name) => hasSplatExtension(name.toLowerCase())) ?? (names[0] || 'model');
}

/**
 * Whether a column-major 4x4 matrix only turns, moves and evenly scales. Mirrored, stretched
 * and sheared matrices return false: a splat's size and turn alone cannot express those.
 */
export function isEvenTransform(m: ArrayLike<number>): boolean {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const aa = ax * ax + ay * ay + az * az;
  const bb = bx * bx + by * by + bz * bz;
  const cc = cx * cx + cy * cy + cz * cz;
  const eps = 1e-4 * Math.max(aa, bb, cc);
  const near = (x: number, y: number) => Math.abs(x - y) <= eps;
  const det = ax * (by * cz - bz * cy) - bx * (ay * cz - az * cy) + cx * (ay * bz - az * by);
  return (
    det > 0 &&
    near(aa, bb) &&
    near(aa, cc) &&
    near(ax * bx + ay * by + az * bz, 0) &&
    near(ax * cx + ay * cy + az * cz, 0) &&
    near(bx * cx + by * cy + bz * cz, 0)
  );
}
