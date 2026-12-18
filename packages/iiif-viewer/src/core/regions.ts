// Shared Region extension: annotations whose target Specific Resources share
// an id annotate the same region, and are shown as one group.
// Grouping is by id only — equal coordinates alone never merge annotations.

// Works for the 3D annotations and for the annotations on a Canvas (2D): anything with an id and a regionId.

export interface Regional {
  id: string;
  regionId?: string;
  /** The further targets of an annotation that has several (see `CanvasAnnotation.moreTargets`). */
  moreTargets?: { regionId?: string }[];
}

/** The shared regions an annotation is on, one per target that has one. */
export const regionIdsOf = (a: Omit<Regional, 'id'>): string[] => [
  ...new Set([a.regionId, ...(a.moreTargets ?? []).map((t) => t.regionId)].filter((id): id is string => !!id)),
];

export interface RegionGroup<T extends Regional = Regional> {
  // regionId when shared, otherwise the lone annotation's id.
  key: string;
  // In document order. The first one supplies the region's geometry.
  annotations: T[];
}

// An annotation on several shared regions joins the annotations of all of them into one group.
export const groupByRegion = <T extends Regional>(annotations: T[]): RegionGroup<T>[] => {
  const groups = new Set<RegionGroup<T>>();
  const byRegion = new Map<string, RegionGroup<T>>();
  const place = new Map<T, number>();
  annotations.forEach((annotation, i) => {
    const ids = annotation.moreTargets ? regionIdsOf(annotation) : annotation.regionId ? [annotation.regionId] : [];
    const found = new Set(ids.map((id) => byRegion.get(id)).filter((g): g is RegionGroup<T> => !!g));
    // the earliest of the groups takes in the others
    const [first, ...rest] = found.size > 1 ? [...groups].filter((g) => found.has(g)) : found;
    const group = first ?? { key: annotation.regionId ?? annotation.id, annotations: [] };
    for (const other of rest) {
      group.annotations.push(...other.annotations);
      groups.delete(other);
      for (const [id, g] of byRegion) if (g === other) byRegion.set(id, group);
    }
    group.annotations.push(annotation);
    place.set(annotation, i);
    if (rest.length > 0) group.annotations.sort((a, b) => place.get(a)! - place.get(b)!);
    groups.add(group);
    for (const id of ids) byRegion.set(id, group);
  });
  return [...groups];
};
