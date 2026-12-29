import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,computeElementStyle,supportsDeclaration} from '../lib/style/computed-style.js';
import {isAttributeTainted} from '../lib/style/attribute-values.js';

function fixture(markup,sheet,run){
  const {window,document}=parseHTMLDocument(markup);
  try{
    const engine=new StyleEngine();
    const update=node=>engine.compute(document,[sheet],{},node?new Set([node]):null);
    update();
    run({document,engine,update});
  }finally{window.happyDOM.abort();}
}

test('typed attributes retain specified units, use only null-namespace attributes and follow mutations',()=>{
  fixture('<div data-size="3EM" data-label="var(--size)"><span></span></div>',`
    div { --key:data-size; --size:attr(var(--key) type(<length>), 2px); --label:attr(data-label); }
    span { font-size:12px; width:calc(var(--size) + 5px); height:attr(data-size px, 4px) }
  `,({document,engine,update})=>{
    const parent=document.querySelector('div'),child=parent.firstElementChild;
    expect(engine.queriedAttributes.has(parent)).toBe(true);
    expect(engine.customPropertiesOf(parent).get('--size')).toBe('3em');
    expect(engine.customPropertiesOf(parent).get('--label')).toBe('"var(--size)"');
    expect(engine.get(child).width).toBe(41);
    parent.setAttribute('data-size','bad');
    update(parent);
    expect(engine.get(child).width).toBe(7);
    child.setAttributeNS('urn:test','data-size','9');
    update(child);
    expect(engine.get(child).height).toBe(4);
    child.style.setProperty('height','attr(data-size px)');
    child.setAttributeNS(null,'data-size','9');
    expect(computeElementStyle(child).height).toBe(9);
  });
});

test('form control text pseudo-elements update with their originating control attributes',()=>{
  fixture('<input placeholder="label" data-size="19"><input type="file" data-size="25">',
    'input::placeholder,input::file-selector-button{font-size:attr(data-size px)}',({document,engine,update})=>{
      const [text,file]=document.querySelectorAll('input');
      expect(engine.getPseudo(text,'placeholder').fontSize).toBe(19);
      expect(engine.getPseudo(file,'file-selector-button').fontSize).toBe(25);
      file.setAttribute('data-size','31');
      update(file);
      expect(engine.getPseudo(file,'file-selector-button').fontSize).toBe(31);
    });
});

test('unknown units fall back, and rollback values restore user agent declarations',()=>{
  fixture('<em data-slant="revert" data-width="12"></em><h1 data-weight="revert"></h1>',`
    em{font-style:attr(data-slant type(*));width:attr(data-width unknown,3px)}
    h1{font-weight:attr(data-weight type(*))}
  `,({document,engine})=>{
    const emphasis=engine.get(document.querySelector('em'));
    expect(emphasis.width).toBe(3);
    expect(emphasis.fontStyle).toBe('italic');
    expect(engine.get(document.querySelector('h1')).fontWeight).toBe(700);
  });
});

test('cyclic attributes fall back at the outer read while cyclic custom properties stay invalid',()=>{
  fixture('<div data-a="attr(data-b type(*), inner)" data-b="attr(data-a type(*))" data-c="var(--x)"></div>',
    'div{--v:attr(data-a type(*), outer);--x:attr(data-c type(*), rescued);--w:var(--x, second)}',({document,engine})=>{
      const values=engine.customPropertiesOf(document.querySelector('div'));
      expect(values.get('--v')).toBe('outer');
      expect(values.has('--x')).toBe(false);
      expect(values.get('--w')).toBe('second');
    });
  expect(supportsDeclaration('width','attr(data-x type(<length>))')).toBe(true);
  expect(supportsDeclaration('width','attr(data-x type(<url>))')).toBe(false);
  expect(supportsDeclaration('width','attr(data-x type(<length> |), 3px)')).toBe(false);
});

test('attribute data cannot supply an image URL, even through inherited aliases with equal serialization',()=>{
  fixture(`<main data-image='url("a.png")' style="--src:attr(data-image type(*))"><div></div></main>`,
    'div{--alias:var(--src);background-image:var(--alias)}',({document,engine,update})=>{
      const parent=document.querySelector('main'),child=parent.firstElementChild;
      expect(engine.customPropertiesOf(child).get('--alias')).toBe('url("a.png")');
      expect(isAttributeTainted(engine.customPropertiesOf(child),'--alias')).toBe(true);
      expect(engine.get(child).backgroundImage).toBeNull();
      parent.style.setProperty('--src','url("a.png")');
      update(parent);
      expect(isAttributeTainted(engine.customPropertiesOf(child),'--alias')).toBe(false);
      expect(engine.get(child).backgroundImage).not.toBeNull();
      parent.style.setProperty('--src','attr(data-image type(*))');
      update(parent);
      expect(engine.get(child).backgroundImage).toBeNull();
    });
});
