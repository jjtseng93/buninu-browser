import {expect, test} from 'bun:test';

// SES freezes intrinsics, so keep the test runner outside its realm.
test('SES import prefilter preserves rejection and explicit loader routing', () => {
  const bundle = new URL('../vendor/ses/dist/ses.mjs', import.meta.url).href;
  const child = Bun.spawnSync([process.execPath, '-e', `
    await import(${JSON.stringify(bundle)});
    lockdown({errorTaming:'unsafe'});
    const c = new Compartment({__import__: name => 'routed:' + name});
    const imports = ['import("x")', 'import\\u2028("x")',
      'import\\u2029("x")', 'import/*comment*/("x")', 'import //comment\\n("x")'];
    const result = imports.map(source => {
      let rejected = false;
      try { c.evaluate(source); }
      catch (e) { rejected = e.name === 'SyntaxError' && e.message.includes('SES_IMPORT_REJECTED'); }
      return [rejected, c.evaluate(source, {__evadeImportExpressionTest__:true})];
    });
    result.push(c.evaluate('1+2'));
    result.push(c.evaluate('"important"', {__evadeImportExpressionTest__:true}));
    result.push(c.evaluate('"IMPORT"', {__evadeImportExpressionTest__:true}));
    console.log(JSON.stringify(result));
  `], {stdout:'pipe', stderr:'pipe'});
  expect(child.exitCode).toBe(0);
  expect(JSON.parse(child.stdout.toString())).toEqual([
    ...Array.from({length:5}, () => [true, 'routed:x']), 3, 'important', 'IMPORT',
  ]);
});

test('SES keyword prefilter never omits a legacy import match across UTF-16 boundaries', async () => {
  // Exercise the actual private helper in the vendored bundle without adding
  // an export to SES. The legacy regexp is the independent compatibility oracle.
  const source = await Bun.file(new URL('../vendor/ses/dist/ses.mjs', import.meta.url)).text();
  const start = source.indexOf('const importCandidatePattern =');
  const end = source.indexOf('\n/**', start);
  expect(start).toBeGreaterThan(0); expect(end).toBeGreaterThan(start);
  const candidate = new Function('sealRegexp', 'FERAL_REG_EXP', 'stringIndexOf', 'regexpExec',
    source.slice(start, end) + '\nreturn mayMatchImport;')(
      x => x, RegExp, Function.call.bind(String.prototype.indexOf), Function.call.bind(RegExp.prototype.exec));
  const legacy = /(^|[^.]|\.\.\.)\bimport(\s*(?:\(|\/[/*]))/g;
  function check(input) {
    legacy.lastIndex = 0;
    if (legacy.test(input) && !candidate(input)) throw Error('Missed import: ' + JSON.stringify(input));
  }
  for (let code = 0; code <= 0xffff; code++) {
    const char = String.fromCharCode(code);
    check(char + 'import("x")'); check('import' + char + '("x")');
    check('...import' + char + '/*'); check('import(import' + char + '("x"))');
  }
  const fragments = ['', '.', '..', '...', 'a', '_', '$', 'é', '\n', '\u2028', '/', '*', 'import', 'import(', 'import/*'];
  for (const a of fragments) for (const b of fragments) for (const c of fragments) check(a + b + c + 'import(import("x"))');
  check('obj.import(1);'.repeat(1000) + ';import("x")');
  expect(candidate('const plain = 1')).toBe(false);
});
