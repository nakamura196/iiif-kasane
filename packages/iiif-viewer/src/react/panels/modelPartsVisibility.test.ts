import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai';
import type { ContainerInfo, ModelInspection } from '../../core';
import { colorByBasisAtom, hiddenModelPartsAtom, modelInspectionAtom } from '../atoms';
import { modelPartsPanel } from './ModelPartsPanel';

const container = (kind: ContainerInfo['kind']): ContainerInfo =>
  ({ id: 'c', kind, label: {}, painting: [], supplementing: [] }) as ContainerInfo;

const withBasisOnly: ModelInspection = {
  basis: [{ key: 'plan-position', meshCount: 2, color: '#7f9bb3' }],
  parts: [{ id: 'node:walls', label: 'walls', nodeIndices: [0], nodeNames: ['walls'], count: 1, defaultVisible: true, basis: 'plan-position' }],
};

const withMultiplePartsOnly: ModelInspection = {
  basis: [],
  parts: [
    { id: 'node:forum', label: 'forum', nodeIndices: [0], nodeNames: ['forum'], count: 1, defaultVisible: true, basis: null },
    { id: 'node:plan', label: 'plan', nodeIndices: [1], nodeNames: ['plan'], count: 1, defaultVisible: true, basis: null },
  ],
};

const singlePlainMesh: ModelInspection = {
  basis: [],
  parts: [{ id: 'node:Node', label: 'Node', nodeIndices: [0], nodeNames: ['Node'], count: 1, defaultVisible: true, basis: null }],
};

describe('modelPartsPanel visibility', () => {
  it('shows the tab for a Scene with basis or multiple parts', () => {
    expect(modelPartsPanel.available({ container: container('Scene'), modelInspection: withBasisOnly })).toBe(true);
    expect(modelPartsPanel.available({ container: container('Scene'), modelInspection: withMultiplePartsOnly })).toBe(true);
  });

  it('hides the tab when the model has neither basis nor multiple parts, or is not loaded yet', () => {
    expect(modelPartsPanel.available({ container: container('Scene'), modelInspection: singlePlainMesh })).toBe(false);
    expect(modelPartsPanel.available({ container: container('Scene'), modelInspection: null })).toBe(false);
    expect(modelPartsPanel.available({ container: container('Scene') })).toBe(false);
  });

  it('hides the tab on a 2D Canvas even if inspection data were present', () => {
    expect(modelPartsPanel.available({ container: container('Canvas'), modelInspection: withBasisOnly })).toBe(false);
  });

  it('isolates model inspection / basis / hidden parts state per viewer jotai store', () => {
    const storeA = createStore();
    const storeB = createStore();

    storeA.set(modelInspectionAtom, withBasisOnly);
    storeA.set(colorByBasisAtom, true);
    storeA.set(hiddenModelPartsAtom, { 'node:walls': true });

    expect(storeB.get(modelInspectionAtom)).toBeNull();
    expect(storeB.get(colorByBasisAtom)).toBe(false);
    expect(storeB.get(hiddenModelPartsAtom)).toEqual({});
  });
});
