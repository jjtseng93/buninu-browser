import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';

test('border image lists reset, round trip, respect priority and reject partial writes',()=>{
  const {document,window}=parseHTMLDocument('<div id=x></div>');
  const x=document.getElementById('x'),s=x.style;
  try{
    s.cssText='font-size:40px;border-image:round repeat fill 2 5% / auto 2 / calc(1em - 10px) url(image.png)';
    expect(s.borderImage).toBe('url("image.png") 2 5% fill / auto 2 / calc(1em - 10px) round repeat');
    const text=s.cssText;
    for(const invalid of ['fill','1 fill 2','1 / -2px','1 / / 2%','2 / 1px / auto','round repeat round']){
      expect(supportsDeclaration('border-image',invalid)).toBe(false);
      s.borderImage=invalid;
      expect(s.cssText).toBe(text);
    }
    s.cssText=text;
    expect(new StyleEngine().compute(document).get(x).borderImageOutset).toBe('30px');
    s.cssText='border-image-slice:12% !important;border:1px solid red';
    expect(s.borderImageSlice).toBe('12%');
    expect(s.borderImage).toBe('');
    s.border='2px dotted blue';
    expect([s.borderImageSource,s.borderImageSlice,s.borderImageWidth,s.borderImageOutset,s.borderImageRepeat])
      .toEqual(['none','100%','1','0','stretch']);
    s.cssText='--edge:10% / / 2;border-image:var(--edge)';
    expect(s.borderImage).toBe('var(--edge)');
    expect(s.borderImageSlice).toBe('');
    expect(new StyleEngine().compute(document).get(x).borderImageOutset).toBe('2');
  }finally{window.happyDOM.close();}
});

test('computed image URLs follow the document base and tuple-valued fields stay opaque in Typed OM',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://style.test/a/',source:'<!doctype html><base href="/b/"><div></div>'});
    const actual=await host.call('evaluate',`(()=>{
      const box=document.querySelector('div'),style=getComputedStyle(box),map=box.attributeStyleMap;
      box.style.borderImage='url(image.png) 1 / 2';
      const first=style.borderImageSource;
      document.querySelector('base').href='/c/';
      map.set('border-image-outset',CSS.px(-3));
      return [first,style.borderImageSource,style.borderImageOutset,
        map.get('border-image-outset').constructor.name,box.computedStyleMap().get('border-image-width').constructor.name];
    })()`);
    expect(actual).toEqual(['url("https://style.test/b/image.png")','url("https://style.test/c/image.png")','0px','CSSMathSum','CSSStyleValue']);
  }finally{host.close();}
},15000);
