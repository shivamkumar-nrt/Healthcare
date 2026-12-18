import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

import {
  PHARMACY_COLOUR_DEFAULTS,
  emptyPharmacyAppearance,
  normalizePharmacyAppearance,
  pharmacyAppearanceKeys,
  pharmacyAppearanceVariables,
  type PharmacyAppearance,
} from './pharmacyAppearance';

function withColours(colors: Partial<PharmacyAppearance['colors']>): PharmacyAppearance {
  const base = emptyPharmacyAppearance();
  return { ...base, colors: { ...base.colors, ...colors } };
}

describe('pharmacy appearance', () => {
  test('a clinic that chose nothing gets the design: navy sidebar, slate bar, blue, Inter', () => {
    const out = pharmacyAppearanceVariables(emptyPharmacyAppearance(), 'light');
    assert.equal(out.variables['--brand-primary'], PHARMACY_COLOUR_DEFAULTS.primary);
    assert.equal(out.variables['--background'], PHARMACY_COLOUR_DEFAULTS.background);
    assert.equal(out.variables['--pharmacy-sidebar-bg'], PHARMACY_COLOUR_DEFAULTS.sidebar);
    assert.equal(out.variables['--pharmacy-topbar-bg'], PHARMACY_COLOUR_DEFAULTS.topbar);
    assert.deepEqual(out.flags, { sidebar: true, topbar: true });
    assert.match(out.variables['--app-font-family'], /var\(--font-app-inter\)/);
    assert.equal(out.variables['--font-size'], '15.5px');
    assert.deepEqual(pharmacyAppearanceVariables(null, 'light'), out);
    // Dark mode keeps its own canvas and chrome.
    const dark = pharmacyAppearanceVariables(emptyPharmacyAppearance(), 'dark');
    assert.equal(dark.variables['--background'], undefined);
    assert.deepEqual(dark.flags, { sidebar: false, topbar: false });
  });

  test('the primary colour sets the brand tokens the whole app derives from', () => {
    const out = pharmacyAppearanceVariables(withColours({ primary: '#1d63ed' }), 'light');
    assert.equal(out.variables['--brand-primary'], '#1d63ed');
    assert.ok(out.variables['--brand-primary-hover']);
    assert.ok(out.variables['--primary-emphasis']);
  });

  test('a navy sidebar gets light text, a white one dark text', () => {
    const out = pharmacyAppearanceVariables(withColours({ sidebar: '#0b1f3a' }), 'light');
    assert.equal(out.flags.sidebar, true);
    assert.equal(out.variables['--pharmacy-sidebar-bg'], '#0b1f3a');
    assert.match(out.variables['--pharmacy-sidebar-fg'], /^#f|^#e|^#d|^#fff/i);
    const white = pharmacyAppearanceVariables(withColours({ sidebar: '#ffffff' }), 'light');
    assert.doesNotMatch(white.variables['--pharmacy-sidebar-fg'], /^#f|^#e|^#d/i);
  });

  test('canvas, text and bar colours are light-theme only; brand colours apply in dark too', () => {
    const out = pharmacyAppearanceVariables(
      withColours({ primary: '#1d63ed', background: '#f1f5f9', text: '#1e293b', sidebar: '#0b1f3a' }),
      'dark',
    );
    assert.equal(out.variables['--brand-primary'], '#1d63ed');
    assert.equal(out.variables['--background'], undefined);
    assert.equal(out.variables['--foreground'], undefined);
    assert.equal(out.flags.sidebar, false);
  });

  test('a chosen font is written as a self-hosted stack, with a fallback behind it', () => {
    const value = emptyPharmacyAppearance();
    value.typography.fontFamily = 'inter';
    value.typography.baseFontSize = 16;
    const out = pharmacyAppearanceVariables(value, 'light');
    assert.match(out.variables['--app-font-family'], /var\(--font-app-inter\)/);
    assert.match(out.variables['--app-font-family'], /system-ui/);
    assert.equal(out.variables['--font-size'], '16px');
  });

  test('bad colours from the server are dropped rather than painted', () => {
    const value = normalizePharmacyAppearance({
      colors: { primary: 'red', text: 'url(x)', sidebar: '#0B1F3A' },
      junk: true,
    });
    assert.equal(value.colors.primary, null);
    assert.equal(value.colors.text, null);
    assert.equal(value.colors.sidebar, '#0b1f3a');
  });

  test('every property it can write is known, so a reset can clear them all', () => {
    const keys = pharmacyAppearanceKeys();
    for (const key of ['--brand-primary', '--background', '--foreground', '--pharmacy-sidebar-bg', '--pharmacy-topbar-fg', '--app-font-family', '--font-size']) {
      assert.ok(keys.includes(key), key);
    }
  });
});
