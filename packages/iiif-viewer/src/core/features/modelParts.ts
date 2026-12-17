// 3D モデル（GLB / glTF）の属性（userData / glTF extras）による色分けとパーツ構造の読み取り・適用。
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

export interface AttributeValueSummary {
  value: string;
  meshCount: number;
  color: string;
}

export interface ModelAttribute {
  /** glTF extras（Three.js userData）の属性キー（例: 'basis', 'period', 'category'） */
  key: string;
  /** 検出された値ごとの件数・表示色 */
  values: AttributeValueSummary[];
  /** この属性を持つ色分け対象メッシュの総数 */
  meshCount: number;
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
  /** 配下の色分け対象メッシュが単一の値のみ持つ属性のマップ（属性キー → 値） */
  attributes?: Record<string, string>;
}

export interface ModelInspection {
  basis: BasisSummary[];
  /** 検出された色分け可能な属性一覧（basis があれば先頭） */
  attributes?: ModelAttribute[];
  parts: ModelPart[];
}

export interface BasisColorState<M extends MaterialLike = MaterialLike> {
  originals: WeakMap<SceneNodeLike<M>, M | M[]>;
}

/** 既知の basis キーに対する既定色（3D Atlas of Roman Africa の凡例に準拠） */
export const KNOWN_BASIS_COLORS: Readonly<Record<string, string>> = {
  'plan-position': '#7f9bb3',
  conjecture: '#d9803f',
  find: '#6a9f6e',
};

const KNOWN_BASIS_ORDER: readonly string[] = ['plan-position', 'conjecture', 'find'];

/** 未知の値・汎用属性に自動で割り当てる落ち着いたパレット */
export const FALLBACK_BASIS_PALETTE: readonly string[] = [
  '#6a9f6e',
  '#9b7eb8',
  '#c9a64b',
  '#5ea8a7',
  '#c46c7b',
  '#7c8a99',
  '#5b84b1',
  '#c67c53',
];

/** 色分けの対象から除外するマテリアル名（小文字比較） */
export const EXCLUDED_BASIS_MATERIALS: ReadonlySet<string> = new Set(['water']);

/** 色分け属性として扱わない内部・識別子系の userData キー（小文字比較） */
export const EXCLUDED_ATTRIBUTE_KEYS: ReadonlySet<string> = new Set([
  'name',
  'id',
  'uuid',
  'url',
  'href',
  'src',
  'mat',
  'material',
  'gltfextensions',
]);

/** 同じ幹の連番ノードを 1 グループにまとめる最小個数 */
const NUMBERED_GROUP_THRESHOLD = 3;

const NUMBERED_NAME_RE = /^(.+?)[_-]?\d+$/;

/** カテゴリ属性として扱う文字列値の最大長・最大ユニーク数 */
const MAX_ATTR_VALUE_LENGTH = 64;
const MAX_ATTR_UNIQUE_VALUES = 24;

export function createBasisColorState<M extends MaterialLike = MaterialLike>(): BasisColorState<M> {
  return { originals: new WeakMap() };
}

/** 属性値に対する表示色を返す。未知の値は unknownIndex またはハッシュでパレットから選ぶ。 */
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

/** 汎用属性の値に対する表示色を返す（basis 以外は既定色に縛られずパレット順で割り当てる）。 */
export function attributeValueColorOf(attributeKey: string, value: string, index?: number): string {
  if (attributeKey === 'basis') {
    return basisColorOf(value, index);
  }
  if (index !== undefined) {
    return FALLBACK_BASIS_PALETTE[Math.abs(index) % FALLBACK_BASIS_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BASIS_PALETTE[hash % FALLBACK_BASIS_PALETTE.length];
}

/** 水面など、色分けでも元のマテリアルを保つべき対象かどうか。 */
export function isExcludedBasisMaterial(material?: MaterialLike | null): boolean {
  if (!material || typeof material.name !== 'string') return false;
  return EXCLUDED_BASIS_MATERIALS.has(material.name.trim().toLowerCase());
}

function isCandidateAttributeKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.startsWith('_')) return false;
  return !EXCLUDED_ATTRIBUTE_KEYS.has(trimmed.toLowerCase());
}

function normalizeAttributeValue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ATTR_VALUE_LENGTH) return null;
  return trimmed;
}

/** 自身または親ノードを辿って最初に現れる非空の文字列 userData[attributeKey] を返す。 */
export function resolveNodeAttribute<M extends MaterialLike>(
  node: SceneNodeLike<M>,
  attributeKey: string,
): string | null {
  let cur: SceneNodeLike<M> | null | undefined = node;
  let depth = 0;
  while (cur && depth < 64) {
    const value = normalizeAttributeValue(cur.userData?.[attributeKey]);
    if (value !== null) return value;
    cur = cur.parent;
    depth++;
  }
  return null;
}

/** 自身または親ノードを辿って最初に現れる非空の userData.basis を返す。 */
export function resolveNodeBasis<M extends MaterialLike>(node: SceneNodeLike<M>): string | null {
  return resolveNodeAttribute(node, 'basis');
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

function singleAttributeOfNodes<M extends MaterialLike>(
  nodes: SceneNodeLike<M>[],
  attributeKey: string,
): string | null {
  let found: string | null = null;
  let mixed = false;
  for (const node of nodes) {
    traverseNodes(node, (n) => {
      if (mixed || !n.isMesh || !hasColorableMaterial(n)) return;
      const v = resolveNodeAttribute(n, attributeKey);
      if (!v) return;
      if (found === null) found = v;
      else if (found !== v) mixed = true;
    });
    if (mixed) return null;
  }
  return found;
}

function singleAttributesOfNodes<M extends MaterialLike>(
  nodes: SceneNodeLike<M>[],
  attributeKeys: readonly string[],
): Record<string, string> | undefined {
  if (attributeKeys.length === 0) return undefined;
  const out: Record<string, string> = {};
  let hasAny = false;
  for (const key of attributeKeys) {
    const val = singleAttributeOfNodes(nodes, key);
    if (val !== null) {
      out[key] = val;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/** 対象ノード一覧からパーツ一覧を組み立てる。3 個以上の連番ノード群は 1 パーツにまとめる。 */
export function buildModelParts<M extends MaterialLike>(
  nodes: SceneNodeLike<M>[],
  attributeKeys: readonly string[] = [],
): ModelPart[] {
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
        const attrs = singleAttributesOfNodes(groupNodes, attributeKeys);
        parts.push({
          id: uniqueId(`group:${stem}`),
          label: stem,
          nodeIndices: indices,
          nodeNames: groupNodes.map((n) => n.name),
          count: groupNodes.length,
          defaultVisible: groupNodes.some((n) => n.visible),
          basis: singleAttributeOfNodes(groupNodes, 'basis'),
          ...(attrs ? { attributes: attrs } : {}),
        });
        return;
      }

      const label = node.name.trim() || `Part ${idx + 1}`;
      const attrs = singleAttributesOfNodes([node], attributeKeys);
      parts.push({
        id: uniqueId(`node:${label}`),
        label,
        nodeIndices: [idx],
        nodeNames: [node.name],
        count: 1,
        defaultVisible: node.visible,
        basis: singleAttributeOfNodes([node], 'basis'),
        ...(attrs ? { attributes: attrs } : {}),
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

/** Three.js シーンから色分け可能な属性一覧（basis を含む）とパーツ一覧を抽出する。 */
export function inspectModelScene<M extends MaterialLike>(root: SceneNodeLike<M>): ModelInspection {
  // 1. シーン内の全ノードから候補となる文字列属性キーを収集
  const candidateKeys = new Set<string>();
  traverseNodes(root, (node) => {
    if (!node.userData) return;
    for (const [key, raw] of Object.entries(node.userData)) {
      if (!isCandidateAttributeKey(key)) continue;
      if (normalizeAttributeValue(raw) !== null) {
        candidateKeys.add(key);
      }
    }
  });

  // 2. 各候補キーについて、色分け対象メッシュごとの値（親ノード継承込み）を集計
  const keyCounts = new Map<string, Map<string, number>>();
  const keyTotals = new Map<string, number>();
  if (candidateKeys.size > 0) {
    traverseNodes(root, (node) => {
      if (!node.isMesh || !hasColorableMaterial(node)) return;
      for (const key of candidateKeys) {
        const value = resolveNodeAttribute(node, key);
        if (value === null) continue;
        let valueMap = keyCounts.get(key);
        if (!valueMap) {
          valueMap = new Map();
          keyCounts.set(key, valueMap);
        }
        valueMap.set(value, (valueMap.get(value) ?? 0) + 1);
        keyTotals.set(key, (keyTotals.get(key) ?? 0) + 1);
      }
    });
  }

  // 3. カテゴリとして意味のある属性のみを残し、表示順に並べる
  const attributes: ModelAttribute[] = [];
  for (const [key, valueMap] of keyCounts) {
    const total = keyTotals.get(key) ?? 0;
    const uniqueCount = valueMap.size;
    if (uniqueCount === 0 || uniqueCount > MAX_ATTR_UNIQUE_VALUES) continue;
    // 3 メッシュ以上あるのに全メッシュで値が異なる一意 ID のような属性は色分け対象から外す（basis は例外として常に許可）
    if (key !== 'basis' && total >= 3 && uniqueCount === total) continue;

    let values: AttributeValueSummary[];
    if (key === 'basis') {
      const knownValues = KNOWN_BASIS_ORDER.filter((v) => valueMap.has(v));
      const unknownValues = [...valueMap.keys()].filter((v) => !(v in KNOWN_BASIS_COLORS)).sort();
      values = [
        ...knownValues.map((value) => ({
          value,
          meshCount: valueMap.get(value)!,
          color: basisColorOf(value),
        })),
        ...unknownValues.map((value, idx) => ({
          value,
          meshCount: valueMap.get(value)!,
          color: basisColorOf(value, idx),
        })),
      ];
    } else {
      const sorted = [...valueMap.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      values = sorted.map(([value, meshCount], idx) => ({
        value,
        meshCount,
        color: attributeValueColorOf(key, value, idx),
      }));
    }

    attributes.push({ key, values, meshCount: total });
  }

  attributes.sort((a, b) => {
    if (a.key === 'basis') return -1;
    if (b.key === 'basis') return 1;
    return b.meshCount - a.meshCount || a.key.localeCompare(b.key);
  });

  const basisAttr = attributes.find((a) => a.key === 'basis');
  const basis: BasisSummary[] = basisAttr
    ? basisAttr.values.map((v) => ({ key: v.value, meshCount: v.meshCount, color: v.color }))
    : [];

  const parts = buildModelParts(
    resolvePartNodes(root),
    attributes.map((a) => a.key),
  );

  return { basis, attributes, parts };
}

/** 右パネルにパーツ／属性色分けタブを出すべきモデルかどうか。 */
export function hasModelFeatures(info: ModelInspection | null | undefined): boolean {
  return !!info && (info.basis.length > 0 || (info.attributes?.length ?? 0) > 0 || info.parts.length > 1);
}

/**
 * シーン内のメッシュに指定した属性（attributeKey）の色分けマテリアルを適用、または元のマテリアルへ復元する。
 * - attributeKey が null のときは全メッシュを元のマテリアルへ復元する。
 * - 別属性へ切り替えたとき、新しい属性を持たないメッシュも確実に元のマテリアルへ戻す。
 * - water など除外対象マテリアルは元のまま保つ（配列マテリアル内の一部だけ除外も可）。
 */
export function applyAttributeColoring<M extends MaterialLike>(
  root: SceneNodeLike<M>,
  attributeKey: string | null,
  state: BasisColorState<M>,
  getColorMaterial: (key: string, color: string) => M,
  colorMap?: ReadonlyMap<string, string>,
): void {
  const restore = (node: SceneNodeLike<M>) => {
    if (state.originals.has(node)) {
      const orig = state.originals.get(node)!;
      node.material = Array.isArray(orig) ? [...orig] : orig;
    }
  };

  traverseNodes(root, (node) => {
    if (!node.isMesh) return;

    if (!attributeKey) {
      restore(node);
      return;
    }

    const value = resolveNodeAttribute(node, attributeKey);
    if (!value) {
      restore(node);
      return;
    }

    if (!state.originals.has(node) && node.material !== undefined) {
      state.originals.set(node, Array.isArray(node.material) ? [...node.material] : node.material);
    }

    const orig = state.originals.get(node);
    if (orig === undefined) return;

    const color = colorMap?.get(value) ?? attributeValueColorOf(attributeKey, value);
    const cacheKey = attributeKey === 'basis' ? value : `${attributeKey}:${value}`;
    if (Array.isArray(orig)) {
      node.material = orig.map((m) => (isExcludedBasisMaterial(m) ? m : getColorMaterial(cacheKey, color)));
    } else if (isExcludedBasisMaterial(orig)) {
      node.material = orig;
    } else {
      node.material = getColorMaterial(cacheKey, color);
    }
  });
}

/**
 * シーン内のメッシュに推定根拠（basis）の色分けマテリアルを適用、または元のマテリアルへ復元する。
 * （後方互換ラッパー）
 */
export function applyBasisColoring<M extends MaterialLike>(
  root: SceneNodeLike<M>,
  enabled: boolean,
  state: BasisColorState<M>,
  getBasisMaterial: (key: string, color: string) => M,
  colorMap?: ReadonlyMap<string, string>,
): void {
  applyAttributeColoring(root, enabled ? 'basis' : null, state, getBasisMaterial, colorMap);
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
