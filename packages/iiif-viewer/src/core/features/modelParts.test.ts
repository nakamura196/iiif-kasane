import { describe, expect, it } from 'vitest';
import {
  applyAttributeColoring,
  applyBasisColoring,
  applyPartVisibility,
  basisColorOf,
  createBasisColorState,
  FALLBACK_BASIS_PALETTE,
  hasModelFeatures,
  initialHiddenPartsOf,
  inspectModelScene,
  isExcludedBasisMaterial,
  KNOWN_BASIS_COLORS,
  resolveNodeAttribute,
  resolveNodeBasis,
  resolvePartNodes,
  type MaterialLike,
  type SceneNodeLike,
} from './modelParts';

interface TestMaterial extends MaterialLike {
  id: string;
  color?: string;
}

function makeNode(
  opts: Partial<SceneNodeLike<TestMaterial>> & { name?: string },
  children: SceneNodeLike<TestMaterial>[] = [],
): SceneNodeLike<TestMaterial> {
  const node: SceneNodeLike<TestMaterial> = {
    name: opts.name ?? '',
    visible: opts.visible ?? true,
    isMesh: opts.isMesh ?? false,
    parent: null,
    children,
    userData: opts.userData ?? {},
    material: opts.material,
  };
  for (const child of children) {
    child.parent = node;
  }
  return node;
}

function makeMesh(
  name: string,
  material: TestMaterial | TestMaterial[],
  userData?: Record<string, unknown>,
  visible = true,
): SceneNodeLike<TestMaterial> {
  return makeNode({ name, isMesh: true, material, userData, visible });
}

function mat(name: string, id = name): TestMaterial {
  return { name, id };
}

describe('basisColorOf and isExcludedBasisMaterial', () => {
  it('returns known colors for plan-position and conjecture', () => {
    expect(basisColorOf('plan-position')).toBe('#7f9bb3');
    expect(basisColorOf('conjecture')).toBe('#d9803f');
  });

  it('assigns palette colors for unknown basis keys', () => {
    expect(basisColorOf('excavated', 0)).toBe(FALLBACK_BASIS_PALETTE[0]);
    expect(basisColorOf('literary-source', 1)).toBe(FALLBACK_BASIS_PALETTE[1]);
    // ハッシュでも決定的かつパレット内の色を返す
    const h = basisColorOf('epigraphy');
    expect(FALLBACK_BASIS_PALETTE).toContain(h);
    expect(basisColorOf('epigraphy')).toBe(h);
  });

  it('excludes water material regardless of case or surrounding whitespace', () => {
    expect(isExcludedBasisMaterial({ name: 'water' })).toBe(true);
    expect(isExcludedBasisMaterial({ name: 'Water' })).toBe(true);
    expect(isExcludedBasisMaterial({ name: '  WATER  ' })).toBe(true);
    expect(isExcludedBasisMaterial({ name: 'stone' })).toBe(false);
    expect(isExcludedBasisMaterial({ name: 'pool_water' })).toBe(false);
    expect(isExcludedBasisMaterial(undefined)).toBe(false);
  });
});

describe('resolveNodeBasis', () => {
  it('reads basis from the node itself or inherits from ancestor nodes', () => {
    const leaf = makeMesh('prim_0', mat('wall'));
    const multiPrimGroup = makeNode({ name: 'walls', userData: { basis: 'plan-position' } }, [leaf]);
    const scene = makeNode({ name: 'Scene' }, [multiPrimGroup]);

    expect(resolveNodeBasis(leaf)).toBe('plan-position');
    expect(resolveNodeBasis(multiPrimGroup)).toBe('plan-position');
    expect(resolveNodeBasis(scene)).toBeNull();
  });

  it('prefers the nearest ancestor (child overrides parent)', () => {
    const child = makeMesh('door', mat('wood'), { basis: 'conjecture' });
    const parent = makeNode({ name: 'walls', userData: { basis: 'plan-position' } }, [child]);

    expect(resolveNodeBasis(child)).toBe('conjecture');
    expect(resolveNodeBasis(parent)).toBe('plan-position');
  });

  it('ignores empty or whitespace-only basis strings and keeps walking up', () => {
    const leaf = makeMesh('leaf', mat('wall'), { basis: '   ' });
    makeNode({ name: 'group', userData: { basis: 'conjecture' } }, [leaf]);
    expect(resolveNodeBasis(leaf)).toBe('conjecture');
  });
});

describe('inspectModelScene', () => {
  it('inspects a Laberii-like scene: basis counts, water exclusion, multi-primitive inheritance, and numbered grouping', () => {
    const wallsGroup = makeNode({ name: 'walls', userData: { basis: 'plan-position' } }, [
      makeMesh('walls_0', mat('wall')),
      makeMesh('walls_1', mat('stone')),
    ]);
    const wallsConj = makeMesh('walls_conjectured', mat('wall'), { basis: 'conjecture' });
    const poolWater = makeMesh('pool_water', mat('water'), { basis: 'conjecture' });
    const cols = [1, 2, 3, 4].map((i) => makeMesh(`col${i}`, mat('stone'), { basis: 'plan-position' }));
    const doors = [0, 1, 2].map((i) => makeMesh(`door_${i}`, mat('door'), { basis: 'conjecture' }));
    const curtains = makeNode({ name: 'curtains', userData: { basis: 'conjecture' } }, [
      makeMesh('curtain_0_closed', mat('linen')),
      makeMesh('curtain_0_open', mat('linen')),
    ]);
    const roofs = makeMesh('roofs', mat('roof'), { basis: 'conjecture' });
    const helperLight = makeNode({ name: 'DirectionalLight' }); // メッシュなし

    const scene = makeNode({ name: 'Scene' }, [
      wallsGroup,
      wallsConj,
      poolWater,
      ...cols,
      ...doors,
      curtains,
      roofs,
      helperLight,
    ]);

    const info = inspectModelScene(scene);

    // plan-position: walls(2) + cols(4) = 6
    // conjecture: walls_conjectured(1) + doors(3) + curtains(2) + roofs(1) = 7 (pool_water は water マテリアルなので除外)
    expect(info.basis).toEqual([
      { key: 'plan-position', meshCount: 6, color: KNOWN_BASIS_COLORS['plan-position'] },
      { key: 'conjecture', meshCount: 7, color: KNOWN_BASIS_COLORS.conjecture },
    ]);

    // helperLight は除外、col1..4 と door_0..2 はそれぞれ 1 パーツにまとまる
    expect(info.parts.map((p) => ({ label: p.label, count: p.count, basis: p.basis }))).toEqual([
      { label: 'walls', count: 1, basis: 'plan-position' },
      { label: 'walls_conjectured', count: 1, basis: 'conjecture' },
      { label: 'pool_water', count: 1, basis: null },
      { label: 'col', count: 4, basis: 'plan-position' },
      { label: 'door', count: 3, basis: 'conjecture' },
      { label: 'curtains', count: 1, basis: 'conjecture' },
      { label: 'roofs', count: 1, basis: 'conjecture' },
    ]);
    expect(hasModelFeatures(info)).toBe(true);
  });

  it('unwraps a single container node (Capitolium-like scene without basis)', () => {
    const parts = ['far1', 'far2', 'forum', 'ground', 'plan', 'town', 'view'].map((name) =>
      makeNode({ name }, [makeMesh(`${name}_mesh`, mat('stone'))]),
    );
    const rootWrapper = makeNode({ name: 'root' }, parts);
    const scene = makeNode({ name: 'Scene' }, [rootWrapper]);

    const info = inspectModelScene(scene);
    expect(info.basis).toEqual([]);
    // far1, far2 は 2 個なのでグルーピングされず個別表示
    expect(info.parts.map((p) => p.label)).toEqual(['far1', 'far2', 'forum', 'ground', 'plan', 'town', 'view']);
    expect(hasModelFeatures(info)).toBe(true);
  });

  it('returns hasModelFeatures=false for a single-mesh model without basis (Globe-like)', () => {
    const scene = makeNode({ name: 'Scene' }, [makeMesh('Node', mat('globe'))]);
    const info = inspectModelScene(scene);

    expect(info.basis).toEqual([]);
    expect(info.parts).toHaveLength(1);
    expect(hasModelFeatures(info)).toBe(false);
  });

  it('keeps individual parts when grouping all numbered nodes would collapse them into 1', () => {
    const scene = makeNode({ name: 'Scene' }, [
      makeMesh('part_1', mat('stone')),
      makeMesh('part_2', mat('stone')),
      makeMesh('part_3', mat('stone')),
    ]);
    const info = inspectModelScene(scene);
    expect(info.parts.map((p) => p.label)).toEqual(['part_1', 'part_2', 'part_3']);
    expect(hasModelFeatures(info)).toBe(true);
  });

  it('sorts unknown basis keys alphabetically after known ones with distinct fallback colors', () => {
    const scene = makeNode({ name: 'Scene' }, [
      makeMesh('a', mat('m1'), { basis: 'z-source' }),
      makeMesh('b', mat('m2'), { basis: 'conjecture' }),
      makeMesh('c', mat('m3'), { basis: 'a-source' }),
      makeMesh('d', mat('m4'), { basis: 'plan-position' }),
    ]);
    const info = inspectModelScene(scene);
    expect(info.basis.map((b) => b.key)).toEqual(['plan-position', 'conjecture', 'a-source', 'z-source']);
    expect(info.basis[2].color).toBe(FALLBACK_BASIS_PALETTE[0]);
    expect(info.basis[3].color).toBe(FALLBACK_BASIS_PALETTE[1]);
  });
});

describe('applyBasisColoring', () => {
  it('replaces materials by basis (including inherited and array materials), skips water, and restores originals on OFF', () => {
    const wallMat = mat('wall', 'orig-wall');
    const stoneMat = mat('stone', 'orig-stone');
    const waterMat = mat('water', 'orig-water');
    const woodMat = mat('wood', 'orig-wood');
    const plainMat = mat('plain', 'orig-plain');

    const inheritedLeaf = makeMesh('walls_prim', wallMat);
    const wallsGroup = makeNode({ name: 'walls', userData: { basis: 'plan-position' } }, [inheritedLeaf]);
    const waterMesh = makeMesh('pool_water', waterMat, { basis: 'conjecture' });
    const multiMatMesh = makeMesh('basin', [stoneMat, waterMat], { basis: 'conjecture' });
    const unknownBasisMesh = makeMesh('inscribed', woodMat, { basis: 'epigraphy' });
    const noBasisMesh = makeMesh('untagged', plainMat);

    const scene = makeNode({ name: 'Scene' }, [
      wallsGroup,
      waterMesh,
      multiMatMesh,
      unknownBasisMesh,
      noBasisMesh,
    ]);

    const info = inspectModelScene(scene);
    const colorMap = new Map(info.basis.map((b) => [b.key, b.color]));
    const state = createBasisColorState<TestMaterial>();
    const created = new Map<string, TestMaterial>();
    const getMat = (key: string, color: string) => {
      const existing = created.get(key);
      if (existing) return existing;
      const next: TestMaterial = { name: `basis:${key}`, id: `basis:${key}`, color };
      created.set(key, next);
      return next;
    };

    // ON
    applyBasisColoring(scene, true, state, getMat, colorMap);

    expect(inheritedLeaf.material).toEqual({
      name: 'basis:plan-position',
      id: 'basis:plan-position',
      color: '#7f9bb3',
    });
    // water 単一マテリアルはそのまま
    expect(waterMesh.material).toBe(waterMat);
    // 配列マテリアル: stone は置換され、water はそのまま
    expect(Array.isArray(multiMatMesh.material)).toBe(true);
    const multiArr = multiMatMesh.material as TestMaterial[];
    expect(multiArr[0]).toEqual({ name: 'basis:conjecture', id: 'basis:conjecture', color: '#d9803f' });
    expect(multiArr[1]).toBe(waterMat);
    // 未知の basis も自動パレット色で置換
    expect(unknownBasisMesh.material).toEqual({
      name: 'basis:epigraphy',
      id: 'basis:epigraphy',
      color: FALLBACK_BASIS_PALETTE[0],
    });
    // basis なしのメッシュは未変更
    expect(noBasisMesh.material).toBe(plainMat);

    // OFF → 完全に元へ戻る
    applyBasisColoring(scene, false, state, getMat, colorMap);

    expect(inheritedLeaf.material).toBe(wallMat);
    expect(waterMesh.material).toBe(waterMat);
    expect(multiMatMesh.material).toEqual([stoneMat, waterMat]);
    expect(unknownBasisMesh.material).toBe(woodMat);
    expect(noBasisMesh.material).toBe(plainMat);

    // 再度 ON → OFF しても元マテリアルが失われない
    applyBasisColoring(scene, true, state, getMat, colorMap);
    expect(inheritedLeaf.material).toEqual({
      name: 'basis:plan-position',
      id: 'basis:plan-position',
      color: '#7f9bb3',
    });
    applyBasisColoring(scene, false, state, getMat, colorMap);
    expect(inheritedLeaf.material).toBe(wallMat);
  });
});

describe('applyPartVisibility and initialHiddenPartsOf', () => {
  it('toggles individual and grouped parts and resets with empty set', () => {
    const roofs = makeMesh('roofs', mat('roof'));
    const walls = makeMesh('walls', mat('wall'));
    const cols = [1, 2, 3].map((i) => makeMesh(`col${i}`, mat('stone')));
    const scene = makeNode({ name: 'Scene' }, [roofs, walls, ...cols]);

    const info = inspectModelScene(scene);
    const roofsPart = info.parts.find((p) => p.label === 'roofs')!;
    const colPart = info.parts.find((p) => p.label === 'col')!;

    // roofs と col グループを非表示
    applyPartVisibility(scene, info.parts, new Set([roofsPart.id, colPart.id]));
    expect(roofs.visible).toBe(false);
    expect(walls.visible).toBe(true);
    expect(cols.every((c) => c.visible === false)).toBe(true);

    // すべて表示（リセット）
    applyPartVisibility(scene, info.parts, new Set());
    expect(roofs.visible).toBe(true);
    expect(walls.visible).toBe(true);
    expect(cols.every((c) => c.visible === true)).toBe(true);
  });

  it('works with unwrapped single-root hierarchy and respects initial hidden parts', () => {
    const forum = makeNode({ name: 'forum', visible: true }, [makeMesh('m1', mat('stone'))]);
    const plan = makeNode({ name: 'plan', visible: false }, [makeMesh('m2', mat('stone'))]);
    const scene = makeNode({ name: 'Scene' }, [makeNode({ name: 'root' }, [forum, plan])]);

    const info = inspectModelScene(scene);
    expect(resolvePartNodes(scene)).toEqual([forum, plan]);

    const initialHidden = initialHiddenPartsOf(info.parts);
    const planPart = info.parts.find((p) => p.label === 'plan')!;
    expect(initialHidden).toEqual({ [planPart.id]: true });

    // 初期状態を適用
    applyPartVisibility(scene, info.parts, new Set(Object.keys(initialHidden)));
    expect(forum.visible).toBe(true);
    expect(plan.visible).toBe(false);

    // すべて表示で plan も表示される
    applyPartVisibility(scene, info.parts, new Set());
    expect(plan.visible).toBe(true);
  });
});

describe('generic attribute coloring', () => {
  it('detects arbitrary string attributes, prioritizes basis, and filters noise', () => {
    const m1 = makeMesh('bldg_1', mat('wood'), {
      basis: 'plan-position',
      period: '1912',
      use: 'shop',
      door: 1,
      id: 'obj-1',
      _internal: 'skip',
      note: 'x'.repeat(80),
      uniqueCode: 'code-1',
    });
    const m2 = makeMesh('bldg_2', mat('wood'), {
      basis: 'conjecture',
      period: '1912',
      use: 'residence',
      door: 2,
      id: 'obj-2',
      uniqueCode: 'code-2',
    });
    const m3 = makeMesh('bldg_3', mat('brick'), {
      basis: 'find',
      period: '1930',
      use: 'shop',
      door: 3,
      id: 'obj-3',
      uniqueCode: 'code-3',
    });
    const scene = makeNode({ name: 'Scene' }, [m1, m2, m3]);

    const info = inspectModelScene(scene);
    const attrKeys = (info.attributes ?? []).map((a) => a.key);
    expect(attrKeys[0]).toBe('basis');
    expect(attrKeys).toContain('period');
    expect(attrKeys).toContain('use');
    // 数値・内部キー・長文・全件バラバラな一意IDは除外される
    expect(attrKeys).not.toContain('door');
    expect(attrKeys).not.toContain('id');
    expect(attrKeys).not.toContain('_internal');
    expect(attrKeys).not.toContain('note');
    expect(attrKeys).not.toContain('uniqueCode');

    const basisAttr = info.attributes!.find((a) => a.key === 'basis')!;
    expect(basisAttr.values.map((v) => v.value)).toEqual(['plan-position', 'conjecture', 'find']);
    expect(basisAttr.values.find((v) => v.value === 'find')?.color).toBe(KNOWN_BASIS_COLORS.find);
  });

  it('inherits arbitrary attributes from parent groups and enables panel without basis', () => {
    const child = makeMesh('mesh_a', mat('stucco'));
    const group = makeNode({ name: 'block_a', userData: { period: '1912' } }, [child]);
    const scene = makeNode({ name: 'Scene' }, [group]);

    expect(resolveNodeAttribute(child, 'period')).toBe('1912');
    const info = inspectModelScene(scene);
    expect(info.basis).toEqual([]);
    expect(info.attributes?.map((a) => a.key)).toEqual(['period']);
    expect(hasModelFeatures(info)).toBe(true);
  });

  it('restores meshes that lack the newly selected attribute when switching axes A -> B -> null', () => {
    const origA = mat('orig-a');
    const origB = mat('orig-b');
    const origBoth = mat('orig-both');
    const mA = makeMesh('only_basis', origA, { basis: 'conjecture' });
    const mB = makeMesh('only_period', origB, { period: '1930' });
    const mBoth = makeMesh('both', origBoth, { basis: 'plan-position', period: '1912' });
    const scene = makeNode({ name: 'Scene' }, [mA, mB, mBoth]);

    const state = createBasisColorState<TestMaterial>();
    const cache = new Map<string, TestMaterial>();
    const getMat = (key: string, color: string): TestMaterial => {
      const hit = cache.get(key);
      if (hit) return hit;
      const created: TestMaterial = { id: `colored:${key}`, name: key, color };
      cache.set(key, created);
      return created;
    };

    // 1. basis で色分け: mA と mBoth が塗られ、mB は元のまま
    applyAttributeColoring(scene, 'basis', state, getMat);
    expect((mA.material as TestMaterial).id).toBe('colored:conjecture');
    expect((mBoth.material as TestMaterial).id).toBe('colored:plan-position');
    expect(mB.material).toBe(origB);

    // 2. period へ直接切替: mA は元に戻り、mB と mBoth が period の色に塗られる
    applyAttributeColoring(scene, 'period', state, getMat);
    expect(mA.material).toBe(origA);
    expect((mB.material as TestMaterial).id).toBe('colored:period:1930');
    expect((mBoth.material as TestMaterial).id).toBe('colored:period:1912');

    // 3. null（色分けなし）で全メッシュ復元
    applyAttributeColoring(scene, null, state, getMat);
    expect(mA.material).toBe(origA);
    expect(mB.material).toBe(origB);
    expect(mBoth.material).toBe(origBoth);
  });
});
