import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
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
