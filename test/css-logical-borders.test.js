import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine, supportsDeclaration} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';

test('logical widths and styles honor direction and writing mode regardless of declaration order', () => {
  const {window, document} = parseHTMLDocument('<div></div>');
  try {
    const box = document.querySelector('div');
    for (const [mode, dir, widths] of [
      ['horizontal-tb', 'ltr', [1,4,2,3]],
      ['horizontal-tb', 'rtl', [1,3,2,4]],
      ['vertical-rl', 'ltr', [3,1,4,2]],
      ['vertical-lr', 'rtl', [4,2,3,1]],
    ]) {
      box.style.cssText = 'border:5px solid; border-block-width:1px 2px; border-inline-width:3px 4px;' +
        'writing-mode:' + mode + ';direction:' + dir;
      expect(new StyleEngine().compute(document).get(box).borderWidths).toEqual(widths);
    }
    expect(supportsDeclaration('border-block','none')).toBeTrue();
    expect(supportsDeclaration('border-inline','1px dotted red')).toBeTrue();
    expect(supportsDeclaration('border-block-width','1px 2px 3px')).toBeFalse();
    expect(supportsDeclaration('border-inline-end-style','solid double')).toBeFalse();
    expect(supportsDeclaration('border-block','none solid')).toBeFalse();
  } finally { window.happyDOM.close(); }
});

test('logical shorthands resolve variables before mapping to physical borders, with CSSOM updates', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://borders.test/', contentType:'text/html',
      source:'<!doctype html><style>div {width:50px;height:20px;border:3px solid red;--rule:none;border-block:var(--rule);border-bottom:2px solid blue}</style><div></div>'});
    await host.call('whenLoaded');
    const run = code => host.call('evaluate',code);
    await run(`window.box=document.querySelector('div');window.s=getComputedStyle(box);`);
    expect(await run('[s.borderTopStyle,s.borderBlockStartWidth,s.borderBlockEndColor,s.borderBlockWidth,box.offsetHeight]'))
      .toEqual(['none','0px','rgb(0, 0, 255)','0px 2px',22]);
    await run("box.style.borderBlock='4px solid green'");
    expect(await run('[box.style.borderBlock,s.borderBlock,s.borderInlineWidth,box.offsetHeight]'))
      .toEqual(['4px solid green','4px solid rgb(0, 128, 0)','3px',28]);
    await run("box.style.borderTopWidth='1px';box.style.cssText=box.style.cssText");
    expect(await run('[s.borderBlockWidth,s.borderTopWidth,box.offsetHeight]')).toEqual(['1px 4px','1px',25]);
    await run("box.style.removeProperty('border-block')");
    expect(await run('[box.style.borderTopWidth,s.borderTopWidth,s.borderBottomWidth]')).toEqual(['1px','0px','2px']);
    await run("box.style.cssText='border-inline-start: none !important; border-left: 7px solid black'");
    expect(await run('[s.borderLeftWidth,s.borderRightWidth]')).toEqual(['0px','3px']);
    await run("box.dir='rtl'");
    expect(await run('[s.borderLeftWidth,s.borderRightWidth]')).toEqual(['7px','0px']);
  } finally { await host.close(); }
});

test('logical border longhands have sorted CSSOM indexes and follow the snapshot writing mode in both APIs', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://borders.test/', contentType:'text/html',
      source:'<!doctype html><div style="border:solid red;border-width:1px 2px 3px 4px"></div>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(() => {
      const box = document.querySelector('div'), s = getComputedStyle(box), map = box.computedStyleMap();
      const aliases = [...s].filter(name=>/^border-(block|inline)/.test(name));
      if(!('borderBlock' in s)||!('border-inline' in s))throw Error('missing shorthand getters');
      const read = () => [s.borderBlockWidth, s.borderInline, s.getPropertyValue('border-inline-start-width'),
        String(map.get('border-inline-start-width')), s.borderInlineStyle];
      const initial = read(), old = map.entries();
      box.style.writingMode = 'vertical-rl';
      box.dir = 'rtl';
      const vertical = read(), previous = String(new Map(old).get('border-inline-start-width')[0]);
      box.remove();
      return [aliases, initial, vertical, previous, s.borderInlineWidth];
    })()`);
    const names = ['block','inline'].flatMap(axis => ['-width','-style','-color'].flatMap(part =>
      ['-start','-end'].map(edge => 'border-' + axis + edge + part))).sort();
    expect(result).toEqual([names, ['1px 3px', '', '4px', '4px', 'solid'],
      ['2px 4px', '', '3px', '3px', 'solid'], '4px', '']);
  } finally { await host.close(); }
});
