import {expect, test} from 'bun:test';
import {mediaQueryMatches} from '../lib/style/computed-style.js';

test('screen queries reflect the 8-bit sRGB output and default contrast settings', () => {
  for (const feature of ['color','color: 8','min-color: 8','max-color: 8','color-gamut',
    'color-gamut: srgb','forced-colors: none','prefers-contrast: no-preference']) {
    expect(mediaQueryMatches('('+feature+')')).toBe(true);
  }
  for (const feature of ['color: 0','color: 9','color: red','min-color: 12','max-color: 7',
    'color-gamut: p3','forced-colors','forced-colors: active','prefers-contrast: more']) {
    expect(mediaQueryMatches('('+feature+')')).toBe(false);
  }
});

test('viewport queries test nonzero dimensions and require units for nonzero lengths', () => {
  const viewport = {width:320, height:0};
  expect(mediaQueryMatches('(width)', viewport)).toBe(true);
  expect(mediaQueryMatches('(height)', viewport)).toBe(false);
  expect(mediaQueryMatches('(width: 20em)', viewport)).toBe(true);
  expect(mediaQueryMatches('(height: 0)', viewport)).toBe(true);
  expect(mediaQueryMatches('(min-width: 1)', viewport)).toBe(false);
  expect(mediaQueryMatches('(width > 1)', viewport)).toBe(false);
  expect(mediaQueryMatches('(min-width: 0)', viewport)).toBe(true);
});
