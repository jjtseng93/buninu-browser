import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';

function fixture(declarations,run,doctype='<!doctype html>'){
  const {window,document}=parseHTMLDocument(doctype+'<div data-token="ok"></div>');
  try{
    const engine=new StyleEngine(),element=document.querySelector('div');
    const sheets=['div{'+declarations+'}'];
    const update=(height=120)=>engine.compute(document,sheets,{height});
    update();
    run({element,update,style:()=>engine.get(element),values:()=>engine.customPropertiesOf(element)});
  }finally{window.happyDOM.abort();}
}

test('inline conditions select lazily and retain custom token boundaries',()=>{
  fixture(`
    --mode:compact; --size:if(style(--mode: compact): 6px; else:var(--size));
    --joined:if(else:f)if(else:oo); --space:if(else:token );
    --missing:if(style(--x:var(--x)):bad; else:ok);
    width:var(--size,11px);
    height:if((style(--mode: compact) or style(--y)) and supports(width:1px): 9px; else: 13px);
  `,({element,style,values,update})=>{
    expect(style().width).toBe(6);
    expect(style().height).toBe(9);
    expect(values().get('--joined')).toBe('f/**/oo');
    expect(values().get('--space')).toBe('token ');
    expect(values().get('--missing')).toBe('ok');
    element.style.setProperty('--mode','wide');
    update();
    expect(values().has('--size')).toBe(false);
    expect(style().width).toBe(11);
    expect(style().height).toBe(13);
  });
});

test('nested media ranges track viewport changes independently of CSS text',()=>{
  fixture('width:if(media((height < 90px) or ((height >= 150px) and (height < 200px))):7px; else: 20px)',
    ({style,update})=>{
      expect(style().width).toBe(20);
      update(180);
      expect(style().width).toBe(7);
      update(200);
      expect(style().width).toBe(20);
      update(80);
      expect(style().width).toBe(7);
    });
});

test('the condition itself can taint the selected URL',()=>{
  fixture(`--key:attr(data-token type(*));
    background-image:if(style(--key:ok):url("allowed.png");else:none)`,
    ({element,style,update})=>{
      expect(style().backgroundImage).toBeNull();
      element.style.setProperty('--key','ok');
      update();
      expect(style().backgroundImage).not.toBeNull();
    });
});

test('quirks feature queries and declaration parsing agree on unitless physical lengths',()=>{
  const declarations='width:12px;width:23;--test:if(supports(width:23):yes;else:no)';
  fixture(declarations,({style,values})=>{
    expect(style().width).toBe(12);
    expect(values().get('--test')).toBe('no');
  });
  fixture(declarations,({style,values})=>{
    expect(style().width).toBe(23);
    expect(values().get('--test')).toBe('yes');
  },'');
});

test('if() rejects malformed branch lists before displacing a declaration',()=>{
  for(const value of ['if()', 'if(:1px)', 'if(else 1px)', 'if(else:1px;;)', 'if(else:1px!important)'])
    expect(supportsDeclaration('width',value)).toBe(false);
  expect(supportsDeclaration('width','if(style(--v): 1px; else: var(--b))')).toBe(true);
  fixture('width:8px;width:if(else 4px)',({style})=>expect(style().width).toBe(8));
});
