type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Every usable [lng, lat] of a GeoJSON geometry of any type. */
export const coordsOf = (geometry: Json): [number, number][] => {
  const out: [number, number][] = [];
  const walk = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') {
      if (Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180) {
        out.push([c[0], c[1]]);
      }
      return;
    }
    c.forEach(walk);
  };
  if (geometry.type === 'GeometryCollection') asList(geometry.geometries).forEach((g) => isObj(g) && out.push(...coordsOf(g)));
  else walk(geometry.coordinates);
  return out;
};
