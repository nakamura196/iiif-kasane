import { describe, expect, it } from 'vitest';
import { PANEL_IDS } from '../../panels/registry';
import { hasBuiltinPanelIcon, panelIcon } from './panelIcons';

describe('panelIcon', () => {
  it('provides a dedicated built-in icon for every registered panel id', () => {
    for (const id of PANEL_IDS) {
      expect(hasBuiltinPanelIcon(id), `Missing built-in icon for panel "${id}"`).toBe(true);
      expect(panelIcon(id)).toBeTruthy();
    }
  });

  it('prefers a custom icon when supplied', () => {
    const custom = 'custom-icon-node';
    expect(panelIcon('metadata', custom)).toBe(custom);
  });

  it('returns a fallback icon for unknown panel ids', () => {
    expect(hasBuiltinPanelIcon('custom-extra-panel')).toBe(false);
    expect(panelIcon('custom-extra-panel')).toBeTruthy();
  });
});
