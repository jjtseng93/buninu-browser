import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {BindingRealm,ruleStyleBinding} from '../lib/renderer/bindings.js';
import {cssDeclarationRevision} from '../lib/happy-dom/css-declaration-mutations.js';
import Manager from '../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import * as S from '../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

function fixture(run) {
  const window=createInertWindow(),element=window.document.createElement('div');
  window.document.body.append(element);
  try{return run({window,element});}finally{window.happyDOM.close();}
}

test('serialization reads only the shorthands that can cover the next run of declarations',()=>{
  function serialize(cssText) {
    const manager=new Manager({cssText}),reads=[],get=manager.get;
    manager.get=function(name){reads.push(name);return get.call(this,name);};
    const text=manager.toString();
    expect(manager.toString()).toBe(text);
    return {text,reads};
  }
  const corners='border-bottom-right-radius:3px;border-bottom-left-radius:4px;'+
    'border-top-right-radius:2px;border-top-left-radius:1px';
  expect(serialize(corners)).toEqual({text:'border-radius: 1px 2px 3px 4px;',reads:['border-radius']});
  expect(serialize(corners.replace(';border-top',';color:red;border-top'))).toEqual({
    text:'border-bottom-radius: 4px 3px; color: red; border-top-radius: 1px 2px;',
    reads:['border-bottom-radius','border-top-radius'],
  });
  expect(serialize(corners.replace('2px','2px!important').replace('3px','3px!important'))).toEqual({
    text:'border-bottom-right-radius: 3px !important; border-bottom-left-radius: 4px; '+
      'border-top-right-radius: 2px !important; border-top-left-radius: 1px;',
    reads:[],
  });
});

test('a representable border still consumes image resets across an intervening declaration',()=>{
  const style=new Manager({cssText:'border:1px solid red;color:blue;border-left-color:red'});
  expect(style.toString()).toBe('border: 1px solid red; color: blue;');
  style.set('border-left-color','green',false);
  const text='border-width: 1px; border-style: solid; border-color: red red red green; border-image: none; color: blue;';
  expect(style.toString()).toBe(text);
  const restored=new Manager({cssText:text});
  for(const key of Object.keys(style.properties))expect(restored.get(key)?.value).toBe(style.get(key)?.value);
});

test('repeated style writes reuse serialization without losing real changes or mutation old values',()=>fixture(({window,element})=>{
  let notifications=0,clones=0;
  const realm=new BindingRealm(window,{touch(){notifications++;}}),s=realm.wrap(element).style;
  s.cssText='position:absolute;left:0px;border:2px solid red;padding:4px;margin:0px';
  // Let the first assignment settle declaration order before testing no-ops.
  s.left='0px';s.cssText;notifications=0;
  const observer=new window.MutationObserver(()=>{});
  observer.observe(element,{attributes:true,attributeOldValue:true});
  const original=Manager.prototype.clone;
  Manager.prototype.clone=function(){clones++;return original.call(this);};
  try {
    for(let i=0;i<100;i++) {s.left='0px';s.getPropertyValue('left');s.cssText;}
    expect(clones).toBe(0);
    expect(notifications).toBe(0);
    expect(observer.takeRecords()).toHaveLength(0);
    const old=element.getAttribute('style');
    s.left='5px';
    expect(s.left).toBe('5px');expect(notifications).toBe(1);
    expect(observer.takeRecords().map(record=>record.oldValue)).toEqual([old]);
    expect(s.cssText).toContain('left: 5px;');
    s.removeProperty('unknown-property');expect(notifications).toBe(1);
    s.removeProperty('left');expect(notifications).toBe(2);expect(s.left).toBe('');
  }finally{Manager.prototype.clone=original;observer.disconnect();}
}));

test('identical inline CSS reuses parsing but never shares declarations or pending state',()=>fixture(({window,element})=>{
  const other=window.document.createElement('div');
  const source='position:absolute;width:45px;overflow:var(--flow);border:var(--edge);border-left-width:5px';
  const a=element.style,b=other.style;
  a.cssText=source;
  const original=a.cssText;
  a.width='9px';a.overflow='hidden';a.removeProperty('border');
  const set=Manager.prototype.set;
  let writes=0;
  Manager.prototype.set=function(...args){writes++;return set.apply(this,args);};
  try{b.cssText=source;}finally{Manager.prototype.set=set;}
  expect(writes).toBe(0);
  expect(b.cssText).toBe(original);
  expect(b.width).toBe('45px');
  expect(b.overflow).toBe('var(--flow)');
  const m=b[S.getPropertyManager]();
  m.properties.width.value='25px';
  b.removeProperty('overflow');
  expect(b.width).toBe('25px');
  a.cssText=source;
  expect(a.cssText).toBe(original);
  expect(a.width).toBe('45px');
  expect(a.overflow).toBe('var(--flow)');
  expect(b.overflow).toBe('');
}));

test('cached serialization observes direct record edits and independent clone mutations',()=>{
  const manager=new Manager({cssText:'left:1px;border:2px solid red;padding:3px;overflow:var(--flow)'});
  const compare=()=>expect(manager.toString()).toBe(manager.clone().toString());
  compare();
  manager.properties.left.value='8px';compare();expect(manager.toString()).toContain('left: 8px;');
  manager.properties.left.important=true;compare();expect(manager.toString()).toContain('left: 8px !important;');
  manager.properties['overflow-x'].overflowSource='var(--other)';compare();
  manager.properties['overflow-y'].overflowSource='var(--other)';compare();
  expect(manager.toString()).toContain('overflow: var(--other);');
  manager.properties.left.declarationOrder=10000;compare();
  const before=manager.toString(),clone=manager.clone();
  clone.toString();clone.properties.left.value='19px';
  expect(clone.toString()).toContain('left: 19px !important;');expect(manager.toString()).toBe(before);
  const p=manager.properties.left;delete manager.properties.left;manager.properties.left=p;compare();
});

test('cache keeps cascade order, pending provenance and direct style-attribute reparsing',()=>fixture(({element})=>{
  const s=element.style;
  for(const source of [
    'padding:1px;all:initial;padding-left:2px;margin-inline:3px;margin-left:4px',
    'border:var(--edge);border-left-width:5px;overflow:var(--flow);overflow-x:clip',
    'font:italic 12px serif;background:red;border-radius:3px;place-items:center',
  ]) {
    s.cssText=source;
    const manager=s[S.getPropertyManager]();
    for(const [name,value,priority] of [['padding-left','9px','important'],['border-color','blue',''],['margin-inline','7px',''],['left','3px','']]) {
      s.cssText; s.setProperty(name,value,priority);
      expect(s.cssText).toBe(manager.clone().toString());
      s.removeProperty(name);expect(s.cssText).toBe(manager.clone().toString());
    }
  }
  s.cssText='border:var(--first);border-left-width:5px';
  const revision=cssDeclarationRevision(s),before=s.cssText;
  s.border='var(--second)';s.borderLeftWidth='5px';
  expect(s.cssText).toBe(before);expect(cssDeclarationRevision(s)).toBeGreaterThan(revision);
  const manager=s[S.getPropertyManager]();
  element.setAttribute('style',s.cssText);
  expect(s[S.getPropertyManager]()).not.toBe(manager);
  expect(Object.values(s[S.getPropertyManager]().properties).some(p=>p.pendingBorder)).toBe(false);
}));

test('rule notifications and reentrant value conversion use the shared CSSOM revision',()=>fixture(({window,element})=>{
  const realm=new BindingRealm(window,{touch(){}});
  let changes=0;
  const s=ruleStyleBinding(element.style,realm,{},()=>changes++);
  s.cssText='left:0px;border:var(--first);border-left-width:5px';
  const before=s.cssText;
  s.border='var(--second)';s.borderLeftWidth='5px';
  expect(s.cssText).toBe(before);expect(changes).toBe(3);
  s.left={toString(){s.setProperty('color','red');return '5px';}};
  expect(s.left).toBe('5px');expect(s.color).toBe('red');expect(changes).toBe(5);
  s.removeProperty('missing');expect(changes).toBe(5);
  expect(()=>{s.left={toString(){throw Error('conversion');}};}).toThrow('conversion');
  expect(s.left).toBe('5px');expect(changes).toBe(5);
}));

test('changing inline styles serialize without cloning a whole declaration',()=>fixture(({element})=>{
  const s=element.style;
  s.cssText='position:absolute;left:0px;border:2px solid red;padding:4px;margin:0px;font:italic 14px serif;border-radius:4px';
  const original=Manager.prototype.clone;
  let clones=0;
  Manager.prototype.clone=function(){clones++;return original.call(this);};
  try {
    for(let i=1;i<=50;i++) {
      s.left=i+'px';
      expect(s.cssText).toContain(`left: ${i}px;`);
      expect(s.cssText).toContain('border-radius: 4px;');
      expect(s.cssText).toContain('font: italic 14px serif;');
    }
    expect(clones).toBe(0);
  }finally{Manager.prototype.clone=original;}
}));

test('border image shorthand selection preserves border reset and declaration order',()=>fixture(({element})=>{
  const s=element.style;
  s.cssText='border:2px solid red;all:initial;border-image:initial';
  // The reset supersedes the earlier edges, and the later image longhands
  // are identical to the reset. Chromium serializes this as just all.
  expect(s.cssText).toBe('all: initial;');
  expect(s.getPropertyValue('border-top-width')).toBe('initial');
  s.cssText='padding:2px;border-image:initial';
  expect(s.cssText).toBe('padding: 2px; border-image: initial;');
}));

test('ordinary longhand writes retain their slot while conflicting logical declarations move',()=>fixture(({window,element})=>{
  const s=element.style;
  s.cssText='left:18px;top:18px;width:9px;height:18px;line-height:18px;z-index:-5';
  const o=new window.MutationObserver(()=>{});
  o.observe(element,{attributes:true,attributeOldValue:true});
  const original=s.cssText;
  for(const [name,value] of [['left','27px'],['top','18px'],['width','9px'],['height','18px'],['line-height','18px'],['z-index','-5']])
    s.setProperty(name,value);
  expect(o.takeRecords().map(r=>r.oldValue)).toEqual([original]);
  expect(s.cssText).toBe(original.replace('left: 18px','left: 27px'));
  expect(s.item(0)).toBe('left');
  s.cssText='padding-top:2px;padding-bottom:3px;padding-block-start:4px';
  s.paddingTop='2px';
  expect(Array.from(s)).toEqual(['padding-bottom','padding-block-start','padding-top']);
  expect(s.cssText).toBe('padding-bottom: 3px; padding-block-start: 4px; padding-top: 2px;');
  s.padding='2px 4px 3px';
  expect(s.item(0)).toBe('padding-block-start');
  expect(s.cssText).toBe('padding-block-start: 4px; padding: 2px 4px 3px;');
  s.cssText='width:20px;inline-size:4px;top:5px';
  s.width='20px';
  expect(s.item(2)).toBe('width');
  s.inlineSize='4px';
  expect(s.item(2)).toBe('inline-size');
  o.disconnect();
}));

test('all applies to supported declarations, preserving custom properties and bidi controls',()=>fixture(({element})=>{
  const s=element.style;
  s.cssText='--tone: lime; width:10px!important; height:25px; direction:rtl; unicode-bidi:plaintext; all:inherit';
  expect(s.width).toBe('10px');
  expect(s.height).toBe('inherit');
  expect(s.getPropertyValue('all')).toBe('');
  expect(s.getPropertyValue('made-up-property')).toBe('');
  expect(s.getPropertyValue('margin')).toBe('inherit');
  expect(s.getPropertyValue('unicode-bidi')).toBe('plaintext');
  s.setProperty('all','revert');
  expect(s.width).toBe('revert');
  expect(s.getPropertyPriority('width')).toBe('');
  s.marginTop='9px';
  expect(s.margin).toBe('');
  expect(s.marginRight).toBe('revert');
  s.setProperty('all','not-a-reset');
  expect(s.marginTop).toBe('9px');
  s.removeProperty('all');
  expect(s.cssText).toBe('--tone: lime; direction: rtl; unicode-bidi: plaintext;');
  s.cssText='all: inherit!important; width:3px; color: blue';
  expect(s.getPropertyValue('all')).toBe('inherit');
  expect(s.getPropertyPriority('color')).toBe('important');
  expect(s.cssText).toBe('all: inherit !important;');
}));

test('physical border serialization keeps priorities, logical edges and independent substitutions',()=>{
  const serialize=cssText=>new Manager({cssText}).toString();
  expect(serialize('border:1px; border-top:1px!important')).toBe(
    'border-right: 1px; border-bottom: 1px; border-left: 1px; border-image: none; border-top: 1px !important;');
  expect(serialize('border:solid; border-style:dotted')).toBe('border: dotted;');
  expect(serialize('border:2px; border-top-color:red')).toBe(
    'border-width: 2px; border-style: none; border-color: red currentcolor currentcolor; border-image: none;');
  const mixed=serialize('border:1px; border-inline-start:4px; border-left:2px');
  expect(mixed).not.toContain('border-width:');
  expect(mixed.indexOf('border-inline-start:')).toBeGreaterThan(0);
  expect(mixed.indexOf('border-left:')).toBeGreaterThan(mixed.indexOf('border-inline-start:'));
  const split=serialize('border: 1px; border-left-width: var(--size)');
  expect(split).toContain('border-left-width: var(--size);');
  expect(split).not.toContain('border-width:');
});
