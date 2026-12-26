import {expect, test} from 'bun:test';
import {createViewportMediaMatcher, mediaQueryMatches, parseStyleSheet} from '../lib/style/computed-style.js';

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

test('repeated media conditions keep cascade order and re-evaluate on resize', () => {
  const source = '@media (min-width:500px){a{color:red}} @media (max-width:499px){b{color:green}}'
    + '@media (min-width:500px){c{color:blue}} @media (max-width:499px){d{color:red}}';
  const viewport = {width:600, height:300};
  const selectors = () => parseStyleSheet(source, viewport).map(rule => rule.selector);
  expect(selectors()).toEqual(['a','c']);
  viewport.width = 400;
  expect(selectors()).toEqual(['b','d']);
});

test('viewport media answers follow resize, orientation and input changes', () => {
  const matches = createViewportMediaMatcher();
  const viewport = {width:640, height:360, mobile:false};
  for (const update of [{}, {height:800}, {width:300}, {mobile:true}, {viewportWidth:900}, {mobile:false}]) {
    Object.assign(viewport, update);
    for (const query of ['', '(width >= 400px)', '(orientation: portrait)', '(pointer: coarse)', 'print']) {
      expect(matches(query, viewport)).toBe(mediaQueryMatches(query, viewport));
      expect(matches(query, viewport)).toBe(mediaQueryMatches(query, viewport));
    }
  }
});

test('media breakpoints evaluate CSS math using the query viewport and initial font', () => {
  const matches = createViewportMediaMatcher();
  const narrow = '(width <= calc(48rem - .02px))';
  expect(matches(narrow, {width:720, rootFontSize:12})).toBe(true);
  expect(matches(narrow, {width:768})).toBe(false);
  expect(matches('(min-height: calc(50vw + 1em))', {width:800, height:416})).toBe(true);
  expect(matches('(min-height: calc(50vw + 1em))', {width:810, height:416})).toBe(false);
  expect(matches('(min-width: calc(10% + 2px))', {width:720})).toBe(false);
});
