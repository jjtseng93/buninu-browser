import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine, resolveVariables} from '../lib/style/computed-style.js';

test('identical custom declarations share inheritance until an effective override', () => {
  const {window, document} = parseHTMLDocument('<main style="--tone:red;--size:10px"><div style="--tone:red"><span></span></div></main>');
  const parent = document.querySelector('main'), child = document.querySelector('div'), leaf = document.querySelector('span');
  const engine = new StyleEngine();
  const sheets = ['span{color:var(--tone);width:var(--size)}'];
  try {
    engine.compute(document, sheets);
    expect(engine.customPropertiesOf(child)).toBe(engine.customPropertiesOf(parent));
    expect(engine.customPropertiesOf(leaf)).toBe(engine.customPropertiesOf(parent));
    child.style.setProperty('--size', '20px');
    engine.compute(document, sheets, {}, new Set([child]));
    expect(engine.customPropertiesOf(child)).not.toBe(engine.customPropertiesOf(parent));
    expect(engine.customPropertiesOf(parent).get('--size')).toBe('10px');
    expect(engine.customPropertiesOf(leaf).get('--size')).toBe('20px');
    expect(engine.get(leaf).width).toBe(20);
    parent.style.setProperty('--tone', 'blue');
    engine.compute(document, sheets, {}, new Set([parent]));
    expect(engine.customPropertiesOf(child).get('--tone')).toBe('red');
    expect(engine.customPropertiesOf(parent).get('--tone')).toBe('blue');
    child.style.removeProperty('--tone');
    engine.compute(document, sheets, {}, new Set([child]));
    expect(engine.customPropertiesOf(leaf).get('--tone')).toBe('blue');
  } finally {window.happyDOM.close();}
});

test('variable resolution keeps caller cycle tracking and does not reuse mutable input maps', () => {
  const variables = new Map([['--x', 'var(--y, red)'], ['--y', 'var(--x, blue)']]);
  const seen = new Set(['--x']);
  expect(resolveVariables(' \t12px\n', variables)).toBe('12px');
  expect(resolveVariables('var(--x, green)', variables, seen)).toBe('green');
  expect([...seen]).toEqual(['--x']);
  expect(resolveVariables('var(--x)', variables)).toBe('blue');
  variables.set('--y', 'orange');
  expect(resolveVariables('var(--x)', variables)).toBe('orange');
  expect(resolveVariables('var(--missing, var(--x))', variables)).toBe('orange');
  // Keep explicit invalid arguments distinct from an omitted cycle set.
  expect(() => resolveVariables('var(--x)', variables, null)).toThrow();
});

test('repeated var expressions track only the fallback dependencies actually read', () => {
  const expression = '"var(--quoted)" var(--primary, var(--backup)) var(--unfinished';
  const variables = new Map([['--primary', 'red'], ['--backup', 'blue']]);
  const first = {}, second = {};
  expect(resolveVariables(expression, variables, undefined, first)).toBe('"var(--quoted)" red var(--unfinished');
  expect([...first.variableReads]).toEqual(['--primary']);

  variables.delete('--primary');
  expect(resolveVariables(expression, variables, undefined, second)).toBe('"var(--quoted)" blue var(--unfinished');
  expect([...second.variableReads]).toEqual(['--primary', '--backup']);
});

test('large inherited custom maps preserve siblings, order and incremental removal', () => {
  const {window, document} = parseHTMLDocument('<main><div id="override"><span></span></div><aside></aside></main>');
  const parent=document.querySelector('main'), child=document.querySelector('div');
  const leaf=document.querySelector('span'), sibling=document.querySelector('aside');
  const engine=new StyleEngine(), sheets=['span,aside {width:var(--v127)}'];
  try {
    for(let i=0;i<256;i++)parent.style.setProperty('--v'+i,i+'px');
    child.style.setProperty('--v127','999px');
    child.style.setProperty('--only-child','yes');
    engine.compute(document,sheets);
    const original=engine.customPropertiesOf(parent), copied=engine.customPropertiesOf(child);
    expect(copied).not.toBe(original);
    expect([...copied.keys()]).toEqual([...original.keys(),'--only-child']);
    expect(copied.get('--v255')).toBe('255px');
    expect(original.has('--only-child')).toBe(false);
    expect(engine.customPropertiesOf(sibling)).toBe(original);
    expect(engine.get(leaf).width).toBe(999);
    expect(engine.get(sibling).width).toBe(127);
    parent.style.setProperty('--v127','888px');
    engine.compute(document,sheets,{},new Set([parent]));
    expect(engine.get(leaf).width).toBe(999);
    expect(engine.get(sibling).width).toBe(888);
    expect(original.get('--v127')).toBe('127px');
    child.style.removeProperty('--v127');
    child.style.removeProperty('--only-child');
    engine.compute(document,sheets,{},new Set([child]));
    expect(engine.get(leaf).width).toBe(888);
    expect(engine.customPropertiesOf(child)).toBe(engine.customPropertiesOf(parent));
  } finally {window.happyDOM.close();}
});

test('isolated variable changes update inherited maps and restyle consumers', () => {
  const {window, document} = parseHTMLDocument('<main><section><b></b><i></i></section><aside><em></em></aside>'
    + '<span></span>'.repeat(200) + '</main>');
  const engine = new StyleEngine(), main = document.querySelector('main');
  const sheets = ['main{--alias:var(--missing,var(--tone));--tone:red}' +
    'b{color:var(--alias)} i::before{content:"x";color:var(--tone)}' +
    'aside{--tone:red} em{color:var(--tone)}'];
  try {
    engine.compute(document,sheets);
    for (const [name,value] of [['--tone','blue'],['--missing','green'],['--missing','']]) {
      main.style.setProperty(name,value);
      engine.compute(document,sheets,{},new Set(),new Set([main]));
      const full = new StyleEngine().compute(document,sheets);
      expect(engine.restyled).toBeLessThan(10);
      for (const node of [main,...main.querySelectorAll('*')]) {
        expect(engine.get(node)).toEqual(full.get(node));
        expect(engine.customPropertiesOf(node)).toEqual(full.customPropertiesOf(node));
        expect(engine.getPseudo(node,'before')).toEqual(full.getPseudo(node,'before'));
      }
    }
    main.style.setProperty('--tone','purple');
    const span=main.querySelector('span');
    span.style.color='orange';
    engine.compute(document,sheets,{},new Set(),new Set([main,span]));
    expect(engine.get(span).color).toBe(new StyleEngine().compute(document,sheets).get(span).color);
  } finally {window.happyDOM.close();}
});

test('reusing a large inheritance map preserves the order and values of sibling overrides', () => {
  const {window, document} = parseHTMLDocument('<main><b></b><b></b><i></i><em></em></main>');
  try {
    const parent = document.querySelector('main');
    parent.style.cssText = Array.from({length: 128}, (_, i) => '--v' + i + ':0').join(';');
    const [first, second, reordered, changed] = parent.children;
    first.style.cssText = second.style.cssText = '--a:1;--b:2';
    reordered.style.cssText = '--b:2;--a:1';
    changed.style.cssText = '--a:1;--b:3';
    const engine = new StyleEngine();
    engine.compute(document, []);
    const vars = element => engine.customPropertiesOf(element);
    expect(vars(first)).toBe(vars(second));
    expect([...vars(first).keys()].slice(-2)).toEqual(['--a', '--b']);
    expect([...vars(reordered).keys()].slice(-2)).toEqual(['--b', '--a']);
    expect(vars(changed).get('--b')).toBe('3');
    expect(vars(second).get('--b')).toBe('2');
    expect(vars(parent).has('--a')).toBe(false);
  } finally {window.happyDOM.close();}
});

test('root variable propagation preserves independently dirty descendants and the root rem basis', () => {
  const {document,window}=parseHTMLDocument('<main><section><b></b><i></i></section><em></em></main>' + '<span></span>'.repeat(160));
  const root=document.documentElement, b=document.querySelector('b'), em=document.querySelector('em');
  const sheets=['html{--tone:red} b{color:var(--tone)} i::before{content:"x";color:var(--tone)} em{width:2rem} .large{height:3rem}'];
  const engine=new StyleEngine();
  try {
    engine.compute(document,sheets);
    root.style.setProperty('--tone','blue');
    em.className='large';
    const check=()=>{
      const full=new StyleEngine().compute(document,sheets);
      for(const el of [root,...root.querySelectorAll('*')]){
        expect(engine.get(el)).toEqual(full.get(el));
        expect(engine.getPseudo(el,'before')).toEqual(full.getPseudo(el,'before'));
        expect(engine.customPropertiesOf(el)).toEqual(full.customPropertiesOf(el));
      }
    };
    engine.compute(document,sheets,{},new Set(),new Set([em,root,b]));
    expect(engine.restyled).toBeLessThan(16);
    check();
    root.style.cssText='--tone:green;font-size:20px';
    engine.compute(document,sheets,{},new Set(),new Set([root,em]));
    expect(engine.get(em).width).toBe(40);
    check();
  } finally { window.happyDOM.close(); }
});

test('empty custom values suppress fallback while initial and invalid aliases select it', () => {
  const {window,document} = parseHTMLDocument('<main><span></span></main>');
  try {
    const engine = new StyleEngine();
    engine.compute(document, ['main{--on: ;--off:initial;--alias:var(--missing)}span{width:var(--off,12px)var(--on,90px);height:var(--alias,36px)}']);
    const style = engine.get(document.querySelector('span'));
    expect(style.width).toBe(12);
    expect(style.height).toBe(36);
  } finally {window.happyDOM.close();}
});

test('children inherit a resolved alias even when they override its source', () => {
  const {window,document} = parseHTMLDocument('<main><span></span></main>');
  try {
    const engine = new StyleEngine();
    engine.compute(document, ['main{--size:var(--base);--base:12px}span{--base:48px;width:var(--size)}']);
    expect(engine.get(document.querySelector('span')).width).toBe(12);
  } finally {window.happyDOM.close();}
});

test('an unused fallback does not introduce a cycle between aliases', () => {
  const {window,document} = parseHTMLDocument('<main><span></span></main>');
  try {
    const engine = new StyleEngine();
    engine.compute(document, ['main{--base:1px;--a:var(--base,var(--b));--b:var(--a)}span{width:var(--a,21px);height:var(--b,32px)}']);
    expect(engine.get(document.querySelector('span'))).toMatchObject({width:1,height:1});
  } finally {window.happyDOM.close();}
});

test('empty substitution pieces preserve adjacent token boundaries and dependency reads', () => {
  const variables=new Map([['--empty',''],['--word','abc'],['--number','12']]);
  for(const [input,expected] of [
    ['var(--empty)',''],
    ['var(--empty, fallback)',''],
    ['var(--missing,)',''],
    ['var(--empty)var(--word)','abc'],
    ['var(--word)var(--empty)','abc'],
    ['var(--number)var(--empty)px','12 px'],
    ['#var(--empty)var(--word)','# abc'],
    ['var(--word)var(--empty)字','abc 字'],
    ['left var(--empty) right','left  right'],
  ])expect(resolveVariables(input,variables)).toBe(expected);
  const dependencies={};
  expect(resolveVariables('var(--empty,var(--word))',variables,undefined,dependencies)).toBe('');
  expect([...dependencies.variableReads]).toEqual(['--empty']);
});

test('successive inherited edits compare the full custom map when the previous differing key now matches', () => {
  const {window, document} = parseHTMLDocument('<main><span></span><span></span></main>');
  const parent = document.querySelector('main'), engine = new StyleEngine();
  const sheets = ['main{--x:10px;--y:20px}span{width:var(--x);height:var(--y)}'];
  try {
    engine.compute(document, sheets);
    for (const [name, value, width, height] of [['--y','24px',10,24],['--x','15px',15,24],['--y','20px',15,20]]) {
      parent.style.setProperty(name, value);
      engine.compute(document, sheets, {}, new Set([parent]));
      for (const child of parent.children) {
        expect(engine.customPropertiesOf(child)).toBe(engine.customPropertiesOf(parent));
        expect([engine.get(child).width, engine.get(child).height]).toEqual([width, height]);
      }
    }
  } finally { window.happyDOM.close(); }
});

test('siblings share registered defaults only while the registry and inheritance match', () => {
  const {window, document} = parseHTMLDocument('<main style="--reset:40px"><i></i><b></b><u style="--reset:9px"></u></main>');
  const engine = new StyleEngine();
  const parent = document.querySelector('main'), [a,b,c] = parent.children;
  try {
    for (const initial of ['3px','5px']) {
      engine.compute(document, ['@property --reset{syntax:"<length>";inherits:false;initial-value:' + initial + '}']);
      expect(engine.customPropertiesOf(a)).toBe(engine.customPropertiesOf(b));
      expect(engine.customPropertiesOf(a).get('--reset')).toBe(initial);
      expect(engine.customPropertiesOf(c).get('--reset')).toBe('9px');
      expect(engine.customPropertiesOf(parent).get('--reset')).toBe('40px');
    }
  } finally { window.happyDOM.close(); }
});

test('variable propagation resets registered defaults without recascading unrelated descendants', () => {
  const {document,window}=parseHTMLDocument('<main><section><b></b><i></i></section><em style="--reset:7px"></em>'+'<span></span>'.repeat(160)+'</main>');
  const parent=document.querySelector('main');
  const sheets=['@property --reset{syntax:"<length>";inherits:false;initial-value:3px} main{--x:10px} b,em{width:var(--x);height:var(--reset)} i::before{content:"x";width:var(--x)}'];
  const engine=new StyleEngine();
  try {
    engine.compute(document,sheets);
    for(const css of ['--x:20px','--reset:11px;--x:24px','--x:30px']) {
      parent.style.cssText=css;
      engine.compute(document,sheets,{},new Set(),new Set([parent]));
      const full=new StyleEngine().compute(document,sheets);
      for(const el of parent.querySelectorAll('*')){
        expect(engine.get(el)).toEqual(full.get(el));
        expect(engine.getPseudo(el,'before')).toEqual(full.getPseudo(el,'before'));
        expect(engine.customPropertiesOf(el)).toEqual(full.customPropertiesOf(el));
      }
      expect(engine.restyled).toBeLessThan(10);
    }
  } finally { window.happyDOM.close(); }
});
