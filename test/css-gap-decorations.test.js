import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
import {serializeResolvedColor} from '../lib/style/specified-color.js';
import {RendererHost} from '../lib/renderer/host.js';

test('gap decoration shorthand expansion respects endpoints, source order and axis-specific overrides',()=>{
  const f=parseHTMLDocument('<body>');
  try {
    const style=f.document.body.style;
    style.ruleInset='10px 20px / 0 overlap-join';
    expect(style.length).toBe(8);
    expect(style.ruleInset).toBe('10px 20px / 0px overlap-join');
    expect(style.rowRuleInsetCap).toBe('10px 20px');
    expect(style.columnRuleInsetJunctionEnd).toBe('overlap-join');
    expect(style.ruleInsetStart).toBe('');
    style.columnRuleInsetStart='-10%';
    expect(style.ruleInset).toBe('');
    expect(style.columnRuleInset).toBe('-10% 20px / -10% overlap-join');
    style.ruleInset='1em / 2em / 3em';
    expect(style.rowRuleInset).toBe('10px 20px / 0px overlap-join');
    expect(supportsDeclaration('rule-inset-cap','1px / 2px')).toBeFalse();
    expect(supportsDeclaration('rule-inset','-.5em overlap-join / 0')).toBeTrue();
    style.removeProperty('rule-inset');
    expect(style.length).toBe(0);
    style.cssText='rule-break:intersection !important;row-rule-break:none';
    expect(style.ruleBreak).toBe('intersection');
    expect(style.getPropertyPriority('column-rule-break')).toBe('important');
  }finally{f.window.happyDOM.close()}
});

test('computed gap decoration endpoints resolve lengths, shared variables, explicit inheritance and resets',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://gaps.test/',source:`<!doctype html>
      <style>body {rule-inset:2px;rule-break:intersection} div {font-size:20px;rule-inset:var(--ends);row-rule-inset-end:inherit;rule-visibility-items:around}</style>
      <div style="--ends:calc(1em + 2px) / -5%"></div>`});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(()=>{
      const div=document.querySelector('div'),css=getComputedStyle(div);
      const result=[css.columnRuleInset,css.rowRuleInset,css.ruleBreak,css.ruleVisibilityItems,css.ruleOverlap];
      div.style.setProperty('--ends','invalid');
      result.push(css.columnRuleInset,css.rowRuleInset);
      div.style.all='initial';
      result.push(css.ruleInset,css.ruleVisibilityItems);
      return result;
    })()`);
    expect(values).toEqual(['22px 22px / -5% -5%','22px 2px / -5% 2px','normal','around','row-over-column',
      '0px','0px 2px / 0px 2px','0px','normal']);
  }finally{host.close()}
},25000);

test('gap line lists preserve repeat groups, priorities, pending fallbacks and longhand structure',()=>{
  const f=parseHTMLDocument('<body>');
  try {
    const s=f.document.body.style;
    s.rule='repeat(auto, solid 1em red, 5px), double';
    expect(s.rule).toBe('repeat(auto, 1em solid red, 5px), double');
    expect(s.rowRuleColor).toBe('repeat(auto, red, currentcolor), currentcolor');
    s.rowRuleColor='red';
    expect(s.rule).toBe('');
    expect(s.rowRule).toBe('');
    expect(s.columnRuleWidth).toBe('repeat(auto, 1em, 5px), medium');
    s.rule='repeat(-1, 10px red)';
    expect(s.rowRuleColor).toBe('red');
    expect(supportsDeclaration('rule','repeat(auto, 1em), repeat(auto, 5px)')).toBeFalse();
    expect(supportsDeclaration('column-rule','var(--rule, dotted)')).toBeTrue();
    s.rule='var(--rule, dotted)';
    expect(s.rule).toBe('var(--rule, dotted)');
    expect(s.rowRuleWidth).toBe('');
    s.rule='inherit';
    expect(s.rule).toBe('inherit');
    s.removeProperty('rule');
    expect(s.length).toBe(0);
  }finally{f.window.happyDOM.close()}
});

test('computed gap rule lists retain unexpanded repeats and currentcolor in both axes',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://gaps.test/',source:`<!doctype html>
      <style>div {font-size:20px;color:lime;rule:var(--line, repeat(calc(1 + 1), .5em dashed, 3px solid red));rule-inset:var(--ends, 1em / 5px)}</style>
      <div></div>`});
    await host.call('whenLoaded');
    const values=await host.call('evaluate',`(()=>{
      const div=document.querySelector('div'),css=getComputedStyle(div);
      const result=[css.rule,css.ruleInset];
      div.style.setProperty('--line','1px dotted color-mix(in srgb, red 25%, blue)');
      result.push(css.rule,css.ruleWidth);
      div.style.setProperty('--line','invalid');
      result.push(css.rule);
      div.style.color='blue';result.push(css.rule);
      return result;
    })()`);
    expect(values).toEqual(['repeat(2, 10px dashed rgb(0, 255, 0), 3px solid rgb(255, 0, 0))','20px 20px / 5px 5px',
      '1px dotted color(srgb 0.25 0 0.75)','1px','3px rgb(0, 255, 0)','3px rgb(0, 0, 255)']);
  }finally{host.close()}
},25000);

test('sRGB mixtures serialize before byte quantization and round-trip through CSSOM',()=>{
  for(const [input,expected] of [
    ['color-mix(in srgb, red, blue)','color(srgb 0.5 0 0.5)'],
    ['color-mix(in srgb, red 25%, transparent 25%)','color(srgb 1 0 0 / 0.25)'],
    ['color-mix(in srgb, red 50%, currentcolor)','color(srgb 0.5 0.5 0)'],
    ['rgb(from blue r g b)','color(srgb 0 0 1)'],
  ]){
    expect(serializeResolvedColor(input,'lime')).toBe(expected);
    expect(serializeResolvedColor(expected,'red')).toBe(expected);
  }
});
