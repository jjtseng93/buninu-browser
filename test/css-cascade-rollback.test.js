import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';

function fixture(sheet,run){
  const {document,window}=parseHTMLDocument('<!doctype html><main><div id="box" class="box"></div></main>');
  const engine=new StyleEngine(),box=document.querySelector('#box');
  try{
    const update=()=>engine.compute(document,[sheet]);
    update();
    run({box,update,style:()=>engine.get(box),custom:()=>engine.customPropertiesOf(box)});
  }finally{window.happyDOM.abort();}
}

test('revert-rule selects by priority and skips earlier declarations in the same rule',()=>{
  fixture(`
    #box#box { width:13px; width:revert-rule; }
    #box { width:23px; }
    .box { width:33px; }
    div { margin:1px 2px; }
    #box { margin-left:4px; margin:revert-rule; }
  `,({box,update,style})=>{
    expect(style().width).toBe(23);
    expect(style().margin).toEqual([1,2,1,2]);
    box.style.cssText='width:70px;width:revert-rule';
    expect(box.style.width).toBe('revert-rule');
    update();
    expect(style().width).toBe(23);
    box.style.width='49px';
    update();
    expect(style().width).toBe(49);
    box.style.width='revert-rule';
    update();
    expect(style().width).toBe(23);
  });
  expect(supportsDeclaration('margin','revert-rule')).toBe(true);
  expect(supportsDeclaration('missing-property','revert-rule')).toBe(false);
});

test('rollback after substitution keeps lower declarations live for registered and unregistered values',()=>{
  fixture(`
    @property --size { syntax:"<length>"; inherits:false; initial-value:2px }
    #box { --base:12px; --size:var(--base); --untyped:var(--base); padding:var(--size); width:var(--untyped); }
    #box { --size:var(--missing,revert-rule); --untyped:if(else:revert-rule);
           padding:var(--missing,revert-rule); width:attr(data-width type(*),revert-rule); }
  `,({box,update,style,custom})=>{
    expect(style().width).toBe(12);
    expect(style().padding).toEqual([12,12,12,12]);
    expect(custom().get('--size')).toBe('12px');
    box.style.setProperty('--base','17px');
    box.setAttribute('data-width','29px');
    update();
    expect(style().width).toBe(29);
    expect(style().padding).toEqual([17,17,17,17]);
    expect(custom().get('--untyped')).toBe('17px');
  });
});

test('mixed rule and layer rollback cycles compute to unset',()=>{
  fixture(`
    main { --shade:parent; }
    @layer base { div { --shade:base; margin-left:17px; } }
    @layer next { div { --shade:revert-rule!important; margin-left:revert-rule!important; } }
    @layer last { div { --shade:revert-layer; margin-left:revert-layer; } }
  `,({style,custom})=>{
    expect(custom().get('--shade')).toBe('parent');
    expect(style().margin[3]).toBe(0);
  });
});

test('all and nested declaration blocks each roll back at their own cascade level',()=>{
  fixture(`
    @layer earlier { div { width:11px; height:19px; } }
    @layer later { div { width:91px; height:99px; } div { all:revert-layer; } }
    main { div { margin-left:6px; .descendant {} margin-left:8px; margin-left:revert-rule; } }
  `,({style})=>{
    expect(style().width).toBe(11);
    expect(style().height).toBe(19);
    expect(style().margin[3]).toBe(6);
  });
});
