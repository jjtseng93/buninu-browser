import {test,expect} from 'bun:test';

test('class selector fast path agrees with the unmodified matcher across every attribute mutation path',async()=>{
  // A fresh process captures the vendor reference before parser adapters are
  // installed, independently of which other suites have imported the parser.
  const child=Bun.spawn([process.execPath,new URL('./fixtures/selector-class-adapter.js',import.meta.url).pathname],
    {stdout:'pipe',stderr:'pipe'});
  const [code,stderr]=await Promise.all([child.exited,new Response(child.stderr).text()]);
  expect(stderr).toBe('');
  expect(code).toBe(0);
},10000);

test('class token edges retain non-ASCII spaces through matching and mutation', async () => {
  const {parseHTMLDocument} = await import('../lib/happy-dom/parser.js');
  const {document} = parseHTMLDocument('<body><div></div></body>');
  const e = document.querySelector('div');
  for (const edge of ['\u00a0','\ufeff','\u2028','\v']) {
    e.className = ' ' + edge + 'abc  abc' + edge + '\t';
    expect(Array.from(e.classList)).toEqual([edge+'abc','abc'+edge]);
    expect(e.matches('.abc')).toBe(false);
    expect(document.querySelectorAll('.abc').length).toBe(0);
    e.classList.add('abc');
    expect(e.matches('.abc')).toBe(true);
  }
});

test('literal Unicode spaces in class selectors are identifier characters', async () => {
  const {parseHTMLDocument} = await import('../lib/happy-dom/parser.js');
  const {document} = parseHTMLDocument('<body><div></div></body>');
  const e = document.querySelector('div');
  for (const edge of ['\u00a0','\ufeff','\u2028']) {
    e.className = edge + 'abc  abc' + edge;
    expect(e.matches('.'+edge+'abc')).toBe(true);
    expect(e.matches('.abc'+edge)).toBe(true);
    expect(document.querySelector('body > .abc'+edge+' ')).toBe(e);
    expect(e.matches('.abc')).toBe(false);
  }
});
