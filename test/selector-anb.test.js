import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {RendererHost} from '../lib/renderer/host.js';

const source = "<!doctype html><style>p {color: red}</style><main><b id=a class=eligible>A</b><b id=b>B</b><i id=c>C</i><b id=d class=eligible>D</b><i id=e class=eligible>E</i></main>";

test('An+B selectors count full filtered lists and reject malformed tokens', () => {
  const {document,window} = parseHTMLDocument(source);
  try {
    const parent = document.querySelector('main');
    const ids = selector => Array.from(parent.querySelectorAll(selector), node=>node.id);
    expect(ids(':nth-child(+n+3)')).toEqual(['c','d','e']);
    expect(ids(':nth-child(-N + 3)')).toEqual(['a','b','c']);
    expect(ids(':nth-child(0n + 1)')).toEqual(['a']);
    expect(ids(':nth-of-type(-n+2)')).toEqual(['a','b','c','e']);
    expect(ids(':nth-child(odd OF main > .eligible, i)')).toEqual(['a','d']);
    expect(ids(':nth-last-child(2n+1 of main > .eligible, i)')).toEqual(['c','e']);
    expect(ids(':nth-last-child(2 of .eligible,i)')).toEqual(['d']);
    expect(ids(':nth-child(1 of :is(.eligible,:bogus))')).toEqual(['a']);
    expect(ids(String.raw`:nth-child(2\6e +1)`)).toEqual(['a','c','e']);
    for (const selector of [':nth-child(+ n)', ':nth-of-type(2 of i)', ':nth-child(2n--1)',
      ':nth-child(1 of b,:bogus)', ':nth-child(1 of ::before)', ':nth-last-of-type(1.0)',
      ':nth-child(2 n)', ':nth-child(n- -1)', ':nth-child(1 of)', ':nth-child(2e2)'])
      expect(() => ids(selector)).toThrow();
  } finally { window.happyDOM.close(); }
});

test('CSSOM serializes An+B terms and recomputes filtered siblings after mutations', async () => {
  const host = new RendererHost({timeout:18000});
  try {
    await host.call('loadDocument',{url:'https://selector.test/',source});
    expect(await host.call('evaluate',`(()=>{
      const parent=document.querySelector('main'),sheet=document.styleSheets[0];
      const read=()=>Array.from(parent.children,e=>parseInt(getComputedStyle(e).paddingLeft));
      sheet.insertRule('main > :nth-child(+2n + 1 of main > .eligible,i) { padding-left: 9px }',0);
      const rule=sheet.cssRules[0], before=[rule.selectorText,read()];
      parent.firstElementChild.className='';
      const after=read();
      rule.selectorText='main > :nth-last-child(-n+2 of i, main > .eligible)';
      const reverse=read();
      const text=['ODD','Even','0n - 1','1n + 0','-1n - 0','9999999999999999n-9999999999999999','+ n']
        .map(value=>{rule.selectorText=':nth-child('+value+')';return rule.selectorText;});
      return [before,after,reverse,text,CSS.supports('selector(:nth-child(2 n))')];
    })()`)).toEqual([['main > :nth-child(2n+1 of main > .eligible, i)',[9,0,0,9,0]],
      [0,0,9,0,9],[0,0,0,9,9],[':nth-child(2n+1)',':nth-child(2n)',':nth-child(-1)',':nth-child(n)',
        ':nth-child(-n)',':nth-child(2147483647n-2147483648)',':nth-child(2147483647n-2147483648)'],false]);
  } finally { host.close(); }
},20000);
