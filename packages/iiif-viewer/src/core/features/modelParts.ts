// 3D モデル（GLB / glTF）の推定根拠（userData.basis）とパーツ構造の読み取り・適用。
// React や Three.js のランタイムに依存しない（構造型だけで扱い、マテリアル生成は呼び出し側から渡す）。

export interface MaterialLike {
  name?: string;
}

export interface SceneNodeLike<M extends MaterialLike = MaterialLike> {
  name: string;
  visible: boolean;
  isMesh?: boolean;
  parent?: SceneNodeLike<M> | null;
  children: SceneNodeLike<M>[];
  userData?: Record<string, unknown>;
  material?: M | M[];
}

export interface BasisSummary {
  key: string;
  meshCount: number;
  color: string;
}

export interface ModelPart {
  /** パーツを一意に識別する id */
  id: string;
  /** 画面に出す名前（ノード名、または連番をまとめた幹の名前） */
  label: string;
  /** このパーツが制御する対象ノードの、パーツ階層でのインデックス一覧 */
  nodeIndices: number[];
  /** 対応するノード名一覧 */
  nodeNames: string[];
  /** まとめたノード数（単独ノードなら 1） */
  count: number;
  /** 読み込み時の初期表示状態 */
  defaultVisible: boolean;
  /** 配下の色分け対象メッシュが単一の basis のみ持つならそのキー、混在・無しなら null */
  basis: string | null;
}

export interface ModelInspection {
  basis: BasisSummary[];
  parts: ModelPart[];
}

export interface BasisColorState<M extends MaterialLike = MaterialLike> {
  originals: WeakMap<SceneNodeLike<M>, M | M[]>;
}

/** 既知の basis キーに対する既定色（3D Atlas of Roman Africa の凡例に準拠） */
export const KNOWN_BASIS_COLORS: Readonly<Record<string, string>> = {
  'plan-position': '#7f9bb3',
  conjecture: '#d9803f',
};

const KNOWN_BASIS_ORDER: readonly string[] = ['plan-position', 'conjecture'];

/** 未知の basis キーに自動で割り当てる落ち着いたパレット */
export const FALLBACK_BASIS_PALETTE: readonly string[] = [
  '#6a9f6e',
  '#9b7eb8',
  '#c9a64b',
  '#5ea8a7',
  '#c46c7b',
  '#7c8a99',
];

/** 根拠色分けの対象から除外するマテリアル名（小文字比較） */
export const EXCLUDED_BASIS_MATERIALS: ReadonlySet<string> = new Set(['water']);

/** 同じ幹の連番ノードを 1 グループにまとめる最小個数 */
const NUMBERED_GROUP_THRESHOLD = 3;

const NUMBERED_NAME_RE = /^(.+?)[_-]?\d+$/;

export function createBasisColorState<M extends MaterialLike = MaterialLike>(): BasisColorState<M> {
  return { originals: new WeakMap() };
}

/** basis キーに対する表示色を返す。未知のキーは unknownIndex またはハッシュでパレットから選ぶ。 */
export function basisColorOf(key: string, unknownIndex?: number): string {
  const known = KNOWN_BASIS_COLORS[key];
  if (known) return known;
  if (unknownIndex !== undefined) {
    return FALLBACK_BASIS_PALETTE[Math.abs(unknownIndex) % FALLBACK_BASIS_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BASIS_PALETTE[hash % FALLBACK_BASIS_PALETTE.length];
}

/** 水面など、根拠色分けでも元のマテリアルを保つべき対象かどうか。 */
export function isExcludedBasisMaterial(material?: MaterialLike | null): boolean {
  if (!material || typeof material.name !== 'string') return false;
  return EXCLUDED_BASIS_MATERIALS.has(material.name.trim().toLowerCase());
}

/** 自身または親ノードを辿って最初に現れる非空の userData.basis を返す。 */
export function resolveNodeBasis<M extends MaterialLike>(node: SceneNodeLike<M>): string | null {
  let cur: SceneNodeLike<M> | null | undefined = node;
  let depth = 0;
  while (cur && depth < 64) {
    const raw = cur.userData?.basis;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.length > 0) return trimmed;
    }
    cur = cur.parent;
    depth++;
  }
  return null;
}

function traverseNodes<M extends MaterialLike>(
  root: SceneNodeLike<M>,
  visit: (node: SceneNodeLike<M>) => void,
): void {
  visit(root);
  for (const child of root.children) {
    traverseNodes(child, visit);
  }
}

function hasAnyMesh<M extends MaterialLike>(node: SceneNodeLike<M>): boolean {
  if (node.isMesh) return true;
  for (const child of node.children) {
    if (hasAnyMesh(child)) return true;
  }
  return false;
}

function hasColorableMaterial<M extends MaterialLike>(mesh: SceneNodeLike<M>): boolean {
  if (mesh.material === undefined) return true;
  if (Array.isArray(mesh.material)) {
    return mesh.material.some((m) => !isExcludedBasisMaterial(m));
  }
  return !isExcludedBasisMaterial(mesh.material);
}

/**
 * パーツ切替の対象となるノード群を返す。
 * glTF にありがちな単一ラッパーノード（例: `root` 直下に全パーツがある構造）は自動で降りる。
 * メッシュを 1 つも含まない補助ノード（カメラ・ライト等）は省く。
 */
export function resolvePartNodes<M extends MaterialLike>(root: SceneNodeLike<M>): SceneNodeLike<M>[] {
  let current = root;
  let depth = 0;
  while (
    depth < 8 &&
    current.children.length === 1 &&
    !current.children[0].isMesh &&
    current.children[0].children.length > 0
  ) {
    current = current.children[0];
    depth++;
  }
  return current.children.filter(hasAnyMesh);
}

function stemOf(name: string): string | null {
  const m = NUMBERED_NAME_RE.exec(name);
  if (!m) return null;
  const stem = m[1].replace(/[_-]+$/, '');
  return stem.length > 0 ? stem : null;
}

function singleBasisOfNodes<M extends MaterialLike>(nodes: SceneNodeLike<M>[]): string | null {
  let found: string | null = null;
  let mixed = false;
  for (const node of nodes) {
    traverseNodes(node, (n) => {
      if (mixed || !n.isMesh || !hasColorableMaterial(n)) return;
      const b = resolveNodeBasis(n);
      if (!b) return;
      if (found === null) found = b;
      else if (found !== b) mixed = true;
    });
    if (mixed) return null;
  }
  return found;
}

/** 対象ノード一覧からパーツ一覧を組み立てる。3 個以上の連番ノード群は 1 パーツにまとめる。 */
export function buildModelParts<M extends MaterialLike>(nodes: SceneNodeLike<M>[]): ModelPart[] {
  if (nodes.length === 0) return [];

  const stemIndices = new Map<string, number[]>();
  nodes.forEach((node, idx) => {
    const stem = stemOf(node.name);
    if (!stem) return;
    const list = stemIndices.get(stem);
    if (list) list.push(idx);
    else stemIndices.set(stem, [idx]);
  });

  const groupableStems = new Set<string>();
  for (const [stem, indices] of stemIndices) {
    if (indices.length >= NUMBERED_GROUP_THRESHOLD) {
      groupableStems.add(stem);
    }
  }

  const buildList = (useGroups: boolean): ModelPart[] => {
    const parts: ModelPart[] = [];
    const emittedStems = new Set<string>();
    const usedIds = new Map<string, number>();

    const uniqueId = (base: string): string => {
      const count = usedIds.get(base) ?? 0;
      usedIds.set(base, count + 1);
      return count === 0 ? base : `${base}#${count}`;
    };

    nodes.forEach((node, idx) => {
      const stem = useGroups ? stemOf(node.name) : null;
      if (stem && groupableStems.has(stem)) {
        if (emittedStems.has(stem)) return;
        emittedStems.add(stem);
        const indices = stemIndices.get(stem)!;
        const groupNodes = indices.map((i) => nodes[i]);
        parts.push({
          id: uniqueId(`group:${stem}`),
          label: stem,
          nodeIndices: indices,
          nodeNames: groupNodes.map((n) => n.name),
          count: groupNodes.length,
          defaultVisible: groupNodes.some((n) => n.visible),
          basis: singleBasisOfNodes(groupNodes),
        });
        return;
      }

      const label = node.name.trim() || `Part ${idx + 1}`;
      parts.push({
        id: uniqueId(`node:${label}`),
        label,
        nodeIndices: [idx],
        nodeNames: [node.name],
        count: 1,
        defaultVisible: node.visible,
        basis: singleBasisOfNodes([node]),
      });
    });

    return parts;
  };

  const grouped = buildList(true);
  // 全ノードが 1 つの連番グループに吸収されて 1 件になる場合は、個別表示を残す
  if (grouped.length <= 1 && nodes.length > 1) {
    return buildList(false);
  }
  return grouped;
}

/** Three.js シーンから推定根拠（basis）一覧とパーツ一覧を抽出する。 */
export function inspectModelScene<M extends MaterialLike>(root: SceneNodeLike<M>): ModelInspection {
  const counts = new Map<string, number>();
  traverseNodes(root, (node) => {
    if (!node.isMesh) return;
    if (!hasColorableMaterial(node)) return;
    const basis = resolveNodeBasis(node);
    if (!basis) return;
    counts.set(basis, (counts.get(basis) ?? 0) + 1);
  });

  const knownKeys = KNOWN_BASIS_ORDER.filter((k) => counts.has(k));
  const unknownKeys = [...counts.keys()].filter((k) => !(k in KNOWN_BASIS_COLORS)).sort();

  const basis: BasisSummary[] = [
    ...knownKeys.map((key) => ({
      key,
      meshCount: counts.get(key)!,
      color: basisColorOf(key),
    })),
    ...unknownKeys.map((key, idx) => ({
      key,
      meshCount: counts.get(key)!,
      color: basisColorOf(key, idx),
    })),
  ];

  const parts = buildModelParts(resolvePartNodes(root));
  return { basis, parts };
}

/** 右パネルにパーツ／推定根拠タブを出すべきモデルかどうか。 */
export function hasModelFeatures(info: ModelInspection | null | undefined): boolean {
  return !!info && (info.basis.length > 0 || info.parts.length > 1);
}

/**
 * シーン内のメッシュに推定根拠の色分けマテリアルを適用、または元のマテリアルへ復元する。
 * - 初回適用時に元のマテリアル（配列なら浅いコピー）を state.originals へ退避する。
 * - water など除外対象マテリアルは元のまま保つ（配列マテリアル内の一部だけ除外も可）。
 */
export function applyBasisColoring<M extends MaterialLike>(
  root: SceneNodeLike<M>,
  enabled: boolean,
  state: BasisColorState<M>,
  getBasisMaterial: (key: string, color: string) => M,
  colorMap?: ReadonlyMap<string, string>,
): void {
  traverseNodes(root, (node) => {
    if (!node.isMesh) return;

    if (!enabled) {
      if (state.originals.has(node)) {
        const orig = state.originals.get(node)!;
        node.material = Array.isArray(orig) ? [...orig] : orig;
      }
      return;
    }

    const basis = resolveNodeBasis(node);
    if (!basis) return;

    if (!state.originals.has(node) && node.material !== undefined) {
      state.originals.set(node, Array.isArray(node.material) ? [...node.material] : node.material);
    }

    const orig = state.originals.get(node);
    if (orig === undefined) return;

    const color = colorMap?.get(basis) ?? basisColorOf(basis);
    if (Array.isArray(orig)) {
      node.material = orig.map((m) => (isExcludedBasisMaterial(m) ? m : getBasisMaterial(basis, color)));
    } else if (isExcludedBasisMaterial(orig)) {
      node.material = orig;
    } else {
      node.material = getBasisMaterial(basis, color);
    }
  });
}

/** 初期状態で非表示だったパーツの id マップを作る。 */
export function initialHiddenPartsOf(parts: readonly ModelPart[]): Record<string, boolean> {
  const hidden: Record<string, boolean> = {};
  for (const part of parts) {
    if (!part.defaultVisible) hidden[part.id] = true;
  }
  return hidden;
}

/** パーツ一覧と非表示 id 集合に従って各対象ノードの visible を更新する。 */
export function applyPartVisibility<M extends MaterialLike>(
  root: SceneNodeLike<M>,
  parts: readonly ModelPart[],
  hiddenPartIds: ReadonlySet<string>,
): void {
  const nodes = resolvePartNodes(root);
  for (const part of parts) {
    const visible = !hiddenPartIds.has(part.id);
    for (const idx of part.nodeIndices) {
      const target = nodes[idx];
      if (target) target.visible = visible;
    }
  }
}
