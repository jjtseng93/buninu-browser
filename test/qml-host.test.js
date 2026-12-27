import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrowser } from '../lib/headless-shell.js';
import { createQmlHost } from '../lib/qml/host.js';
const root = new URL('./fixtures/qml/flea-theme/', import.meta.url);
const delay = () => Bun.sleep(60);
async function until(fn) {
  for (let i = 0; i < 40; i++) {
    if (await fn()) return;
    await delay();
  }
  throw Error('condition did not settle');
}
test('local QML has a fresh host process; same-directory HTML and HTTP QML stay isolated', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-host-'));
  await Bun.write(join(dir, 'main.qml'), 'import QtQuick\nText {text: "host"}');
  await Bun.write(join(dir, 'plain.html'), '<title>plain</title>');
  const b = await createBrowser();
  try {
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'main.qml')).href);
    const pid = await b.context.evaluate('process.pid');
    expect(typeof pid).toBe('number');
    // Ordinary web spares cannot serve QML and must not compete with startup.
    await Bun.sleep(1200);
    expect(b.sparePid).toBe(null);
    expect(await b.context.evaluate('typeof __qmlHost.read')).toBe('function');
    await b.context.reload();
    expect(await b.context.evaluate('process.pid')).not.toBe(pid);
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'plain.html')).href);
    expect(await b.context.evaluate('typeof Bun')).toBe('undefined');
    expect(await b.context.evaluate('typeof __qmlHost')).toBe('undefined');
    expect(await b.context.evaluate('document.title')).toBe('plain');
  } finally {
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
test('a QML host keeps window[id] lookups, and their Proxy, out of the global prototype chain', async () => {
  // Bun 1.4.5's JavaScriptCore refuses to load a new module while a Proxy is in that chain, which
  // made every cached QML component fail to load. Web pages still need the lookups.
  const proxyInChain = `(() => { const { types } = process.getBuiltinModule('node:util'); for (let o = globalThis; o; o = Object.getPrototypeOf(o)) if (types.isProxy(o)) return true; return false; })()`;
  const dir = mkdtempSync(join(tmpdir(), 'qml-host-chain-'));
  await Bun.write(join(dir, 'main.qml'), 'import QtQuick\nText {id: label; text: "host"}');
  await Bun.write(join(dir, 'plain.html'), '<title>plain</title><div id="box">named</div>');
  const b = await createBrowser();
  try {
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'main.qml')).href);
    expect(await b.context.evaluate('typeof __qmlHost.read')).toBe('function');
    expect(await b.context.evaluate(proxyInChain)).toBe(false);
    // A module that was never loaded before still loads, as the QML cache needs.
    await Bun.write(join(dir, 'fresh.cjs'), 'module.exports = () => 42;');
    expect(await b.context.evaluate(`process.getBuiltinModule('node:module').createRequire(${JSON.stringify(join(dir, 'x.cjs'))})(${JSON.stringify(join(dir, 'fresh.cjs'))})()`)).toBe(42);
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'plain.html')).href);
    expect(await b.context.evaluate('window.box && window.box.textContent')).toBe('named');
    expect(await b.context.evaluate('typeof box')).toBe('object');
  } finally {
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 40000);
test('real upstream Theme resolves palette, Commons typography and watches theme changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-theme-')),
    oldHome = process.env.HOME,
    oldRoots = process.env.QML_IMPORT_PATH;
  const current = join(dir, '.local/state/omarchy/current');
  mkdirSync(join(current, 'theme'), { recursive: true });
  await Bun.write(
    join(current, 'theme/colors.toml'),
    'background = "#101315"\nforeground = "#eeeeee"\naccent = "#70e1e8"\nred = "#ff3333"\n',
  );
  await Bun.write(
    join(current, 'theme/shell.toml'),
    '[font]\nbase-size = 14\n',
  );
  await Bun.write(join(current, 'theme.name'), 'first');
  process.env.HOME = dir;
  process.env.QML_IMPORT_PATH = Bun.fileURLToPath(new URL('imports/', root));
  const b = await createBrowser({ spareRenderer: false });
  try {
    await b.context.navigate(new URL('demo.qml', root).href);
    const text = () => b.context.evaluate('document.body.innerText');
    await until(async () =>
      String(await text()).includes('Palette ready: true'),
    );
    expect(await text()).toContain('baseSize=14');
    expect(await text()).not.toContain('NaN');
    expect(await text()).not.toContain('undefined');
    const background = () =>
      b.context.evaluate(
        'document.querySelector("[data-qml-type=FloatingWindow]").style.backgroundColor',
      );
    const before = await background();
    await b.context.evaluate('document.querySelector("button").click()');
    expect(await background()).not.toBe(before);
    await b.context.evaluate('document.querySelector("button").click()');
    expect(await background()).toBe(before);
    await Bun.write(
      join(current, 'theme/shell.toml'),
      '[font]\nbase-size = 18\n',
    );
    await Bun.write(join(current, 'theme.name'), 'second');
    await until(async () => String(await text()).includes('baseSize=18'));
    await Bun.write(
      join(tmpdir(), 'browser-real-flea-theme.png'),
      Buffer.from(await b.context.screenshot({ format: 'png' }), 'base64'),
    );
  } finally {
    b.close();
    if (oldHome === undefined) delete process.env.HOME;
    else process.env.HOME = oldHome;
    if (oldRoots === undefined) delete process.env.QML_IMPORT_PATH;
    else process.env.QML_IMPORT_PATH = oldRoots;
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
test('host disposal stops a running process and invalidates file access', async () => {
  const host = createQmlHost('file:///tmp/test.qml');
  let replied = false;
  host.run([process.execPath, '-e', 'setTimeout(()=>{},10000)'], () => {
    replied = true;
  });
  host.dispose();
  expect(() => host.read('/tmp/test.qml')).toThrow('closed');
  await delay();
  expect(replied).toBe(false);
});
test('navigating away from a QML Process terminates its child, not just its callbacks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-process-')),
    marker = join(dir, 'pid');
  const command = [
    process.execPath,
    '-e',
    `await Bun.write(${JSON.stringify(marker)},String(process.pid));setInterval(()=>{},1000)`,
  ];
  await Bun.write(
    join(dir, 'process.qml'),
    `import QtQuick\nimport Quickshell.Io\nItem {Process { running: true; command: ${JSON.stringify(command)} }} `,
  );
  await Bun.write(join(dir, 'plain.html'), '<p>plain</p>');
  const b = await createBrowser({ spareRenderer: false });
  let pid;
  try {
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'process.qml')).href);
    await until(() => Bun.file(marker).exists());
    pid = Number(await Bun.file(marker).text());
    process.kill(pid, 0);
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'plain.html')).href);
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    });
    expect(await b.context.evaluate('typeof __qmlHost')).toBe('undefined');
  } finally {
    b.close();
    if (pid)
      try {
        process.kill(pid);
      } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
test('QML Process stdout and exit signal reach reactive DOM', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-stdout-'));
  const command = [process.execPath, '-e', 'process.stdout.write("42")'];
  await Bun.write(
    join(dir, 'main.qml'),
    `import QtQuick\nimport Quickshell.Io\nText {id: root; property int code: -1; text: collector.text + ":" + code; Process {running: true; command: ${JSON.stringify(command)}; stdout: StdioCollector {id: collector; waitForEnd: true}; onExited: function(exitCode,exitStatus) {root.code=exitCode} }}`,
  );
  const b = await createBrowser({ spareRenderer: false });
  try {
    await b.context.navigate(Bun.pathToFileURL(join(dir, 'main.qml')).href);
    await until(
      async () =>
        (await b.context.evaluate('document.body.innerText')) === '42:0',
    );
    expect(await b.context.evaluate('document.body.innerText')).toBe('42:0');
  } finally {
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

test('upstream SettingsRuler changes shared Theme, disables taps and follows the system again', async () => {
  const dir=mkdtempSync(join(tmpdir(),'qml-settings-')),oldHome=process.env.HOME,oldRoots=process.env.QML_IMPORT_PATH;
  const theme=join(dir,'.local/state/omarchy/current/theme');
  mkdirSync(theme,{recursive:true});
  await Bun.write(join(theme,'shell.toml'),'[font]\nbase-size = 14\n');
  process.env.HOME=dir;
  process.env.QML_IMPORT_PATH=Bun.fileURLToPath(new URL('imports/',root));
  const b=await createBrowser({spareRenderer:false});
  try {
    await b.context.navigate(new URL('settings.qml',root).href);
    const status=()=>b.context.evaluate('document.getElementById("status").textContent');
    await until(async()=>await status()==='Size: 14 / clicks: 0');
    const font=()=>b.context.evaluate('document.getElementById("sample").style.fontSize');
    expect(await font()).toBe('14px');
    const tap=async size=>{
      const point=JSON.parse(await b.context.evaluate(`JSON.stringify((()=>{const e=[...document.querySelectorAll("[data-qml-type=Text]")].find(e=>e.textContent===${JSON.stringify(String(size))}).parentElement;const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})())`));
      await b.context.click(...point);
    };
    await tap(20);
    expect(await status()).toBe('Size: 20 / clicks: 1');
    expect(await font()).toBe('20px');
    await b.context.evaluate('document.getElementById("toggle").click()');
    await tap(9);
    expect(await status()).toBe('Size: 20 / clicks: 1');
    await b.context.evaluate('document.getElementById("toggle").click()');
    await tap(9);
    expect(await status()).toBe('Size: 9 / clicks: 2');
    expect(await font()).toBe('9px');
    await b.context.evaluate('document.getElementById("reset").click()');
    expect(await status()).toBe('Size: 14 / clicks: 2');
    expect(await font()).toBe('14px');
    await Bun.write(join(tmpdir(), 'browser-flea-settings.png'),Buffer.from(await b.context.screenshot({format:'png'}),'base64'));
  } finally {
    b.close();
    if(oldHome===undefined)delete process.env.HOME;else process.env.HOME=oldHome;
    if(oldRoots===undefined)delete process.env.QML_IMPORT_PATH;else process.env.QML_IMPORT_PATH=oldRoots;
    rmSync(dir,{recursive:true,force:true});
  }
},30000);

test('StdioCollector exposes original bytes separately from decoded text',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'qml-stdio-bytes-'));let browser;
 try{
  const command=[process.execPath,'-e','process.stdout.write(Buffer.from([0,255,228,184,173]))'];
  await Bun.write(join(dir,'main.qml'),`import QtQuick
import Quickshell.Io
Text {id:root;text:"waiting"
 Process {running:true;command:${JSON.stringify(command)}
  stdout:StdioCollector {waitForEnd:true;onStreamFinished:root.text=Array.from(new Uint8Array(this.data)).join(",")+"|"+this.text.length}
 }
}`);
  browser=await createBrowser({spareRenderer:false});await browser.context.navigate(Bun.pathToFileURL(join(dir,'main.qml')).href);
  await until(async()=>(await browser.context.evaluate('document.body.innerText'))!=='waiting');
  expect(await browser.context.evaluate('document.body.innerText')).toBe('0,255,228,184,173|3');
 }finally{browser?.close();rmSync(dir,{recursive:true,force:true});}
},30000);

test('Markdown soft breaks collapse while hard breaks and code lines survive with matching line boxes', async () => {
  const markdown = '中文第一行\n第二行\n\nthird  \nfourth\n\n```\ncode one\ncode two\n```';
  const dir = mkdtempSync(join(tmpdir(), "qml-markdown-"));
  const b = await createBrowser({spareRenderer:false});
  try {
  await Bun.write(join(dir, "main.qml"), `import QtQuick
Item {width:500;height:400
 Text {id:md;width:450;text:${JSON.stringify(markdown)};textFormat:Text.MarkdownText;font.pixelSize:16}
 Text {id:status;y:350;text:md.contentHeight+":"+md.lineCount}
}`);
    await b.context.navigate(Bun.pathToFileURL(join(dir, "main.qml")).href);
    const result = JSON.parse(await b.context.evaluate( `JSON.stringify({text:document.getElementById('md').textContent,code:document.getElementById('md').querySelector('pre').textContent,br:document.getElementById('md').querySelectorAll('br').length,bottom:document.getElementById('md').querySelector('pre').getBoundingClientRect().bottom-document.getElementById('md').getBoundingClientRect().top,metrics:document.getElementById('status').textContent})`));
    expect(result.text).toContain('中文第一行 第二行');
    expect(result.code).toBe('code one\ncode two\n');
    expect(result.br).toBe(1);
    const [height, count] = result.metrics.split(':').map(Number);
    expect(count).toBe(5);
    expect(height).toBeCloseTo(result.bottom, 4);
  } finally { b.close(); rmSync(dir, {recursive:true,force:true}); }
}, 30000);

test('dynamic compilation retains the original shell root outside the component directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-shell-root-'));
  const host = createQmlHost(Bun.pathToFileURL(join(dir, 'boot/shell.qml')).href);
  try {
    await Bun.write(join(dir, 'boot/Commons/qmldir'), 'module qs.Commons\nTheme 1.0 Theme.qml');
    await Bun.write(join(dir, 'boot/Commons/Theme.qml'), 'import QtQuick\nText { text: "shell-root-marker" }');
    const component = join(dir, 'pages/Page.qml');
    await Bun.write(component, 'import QtQuick\nimport qs.Commons\nTheme {}');
    expect(host.compile(Bun.pathToFileURL(component).href)).toContain('shell-root-marker');
  } finally { host.dispose(); rmSync(dir, { recursive: true, force: true }); }
});

test('QML host supplies missing HOME and preserves an explicit value', async () => {
  const module = new URL('../lib/qml/host.js', import.meta.url).href;
  for (const home of [undefined, '', '/explicit/home']) {
    const env = { ...process.env, BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0' };
    if (home === undefined) delete env.HOME; else env.HOME = home;
    const proc = Bun.spawn([process.execPath, '-e', `
      import {createQmlHost} from ${JSON.stringify(module)};
      import {homedir} from 'node:os';
      const host=createQmlHost('file:///tmp/home-test.qml');
      let expected=process.env.HOME ?? null;
      if (!expected) { try { expected=homedir(); } catch {} }
      console.log(JSON.stringify({actual:host.env('HOME'),expected}));
      host.dispose();
    `], {env, stdout:'pipe', stderr:'pipe'});
    const output = await new Response(proc.stdout).text();
    const error = await new Response(proc.stderr).text();
    expect(await proc.exited, error).toBe(0);
    const {actual,expected} = JSON.parse(output);
    expect(actual).toBe(expected);
    if (home) expect(actual).toBe(home);
  }
});

test('QML host import does not query HOME and tolerates missing account metadata', async () => {
  const module = new URL('../lib/qml/host.js', import.meta.url).href;
  const env = { ...process.env, BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0' };
  delete env.HOME;
  const proc = Bun.spawn([process.execPath, '-e', `
    import {mock} from 'bun:test';
    import * as os from 'node:os';
    let calls=0;
    mock.module('node:os',()=>({...os,homedir(){calls++;throw Object.assign(new Error('uv_os_homedir'),{code:'ENOENT'});}}));
    const {createQmlHost}=await import(${JSON.stringify(module)});
    const importCalls=calls;
    const host=createQmlHost('file:///tmp/home-test.qml');
    console.log(JSON.stringify({importCalls,calls,home:host.env('HOME')}));
    host.dispose();
  `], {env, stdout:'pipe', stderr:'pipe'});
  const output = await new Response(proc.stdout).text();
  const error = await new Response(proc.stderr).text();
  expect(await proc.exited, error).toBe(0);
  expect(JSON.parse(output)).toEqual({importCalls:0,calls:1,home:null});
});

test.skipIf(process.platform !== 'win32')('Windows QML host disposal terminates descendants too', async () => {
  const host = createQmlHost(Bun.pathToFileURL(join(tmpdir(), 'process-tree.qml')).href);
  let output = '';
  const code = 'const p=Bun.spawn([process.execPath,"-e","setInterval(()=>{},1000)"],{stdin:"ignore",stdout:"ignore",stderr:"ignore"});console.log(p.pid);setInterval(()=>{},1000)';
  const stop = host.run([process.execPath, '-e', code], () => {}, {stdout: text => output += text});
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  let descendant;
  try {
    await until(() => /^\d+\s*$/.test(output));
    descendant = Number(output.trim());
    expect(alive(descendant)).toBe(true);
    host.dispose();
    await until(() => !alive(stop.processId) && !alive(descendant));
  } finally {
    host.dispose();
    if (descendant && alive(descendant)) process.kill(descendant);
  }
});

test('QML bounds speculative WebView startup and releases failed, expired and unclaimed controllers',async()=>{
 const host=createQmlHost('file:///tmp/prepare-view.qml'),views=[],messages=[];
 host.webview=(frame,state)=>{
  const view={frame,state,closed:0,dispose(){this.closed++;}};
  views.push(view);return view;
 };
 try{
  const first=host.prepareWebView();
  expect(host.prepareWebView()).toBeUndefined();
  views[0].state({error:'failed startup'});
  expect(first.claim(()=>{},()=>{})).toBeUndefined();
  expect(views[0].closed).toBe(1);
  const next=host.prepareWebView(),record=value=>messages.push(value);
  expect(next.claim(record,record)).toBe(views[1]);
  expect(next.claim(record,record)).toBeUndefined();
  views[1].frame('frame');views[1].state('state');next.cancel();
  expect(messages).toEqual(['frame','state']);
  expect(views[1].closed).toBe(0);
  const expired=host.prepareWebView();
  await Bun.sleep(3050);
  expect(expired.claim(record,record)).toBeUndefined();
  expect(views[2].closed).toBe(1);
  const unused=host.prepareWebView();unused.cancel();unused.cancel();
  host.prepareWebView();
 }finally{host.dispose();}
 expect(views.map(v=>v.closed)).toEqual([1,0,1,1,1]);
},10000);
test('local rich text measures nested, wrapped content without inserting live layout probes',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'qml-rich-'));
  const url=join(dir,'main.qml');
  await Bun.write(url,`import QtQuick
Item {
  width: 460; height: 300
  Text { id: rich; textFormat: Text.RichText; font.pixelSize: 15; width: 130; wrapMode: Text.Wrap; text: "initial" }
  Component.onCompleted: globalThis.rich = rich
}`);
  const b=await createBrowser();
  try{
    await b.context.navigate(Bun.pathToFileURL(url).href);
    const read=async(width,fallback=false)=>{
      await b.context.evaluate(`(()=>{
        if(${fallback}) document.head.appendChild(document.createElement("style")).textContent="p { background-color: transparent }";
        globalThis.probes=0;
        const observer=new MutationObserver(records=>{
          for (const r of records) for(const n of r.addedNodes)
            if(n.style?.visibility==='hidden'&&n.style?.position==='absolute')probes++;
        });
        observer.observe(document.body,{childList:true});
        globalThis.stopWatching=()=>observer.disconnect();
        rich.width=${width};
        rich.text='<h2>Heading</h2><p>Some <b>bold</b> text, several words to break over lines</p><p>last</p>';
      })()`);
      return b.context.evaluate(`(()=>{
        stopWatching();
        const el=__qmlRuntime.element(rich);
        return {probes, width:rich.contentWidth,natural:rich.implicitWidth,height:rich.contentHeight,
          painted:el.querySelectorAll("p")[1].getBoundingClientRect().bottom-el.getBoundingClientRect().top};
      })()`);
    };
    const narrow=await read(130),wide=await read(300),reference=await read(130,true);
    expect(narrow.probes).toBe(0);
    expect(wide.probes).toBe(0);
    expect(reference.probes).toBeGreaterThan(0);
    expect(narrow).toEqual({...reference,probes:0});
    expect(narrow.width).toBe(130);
    expect(narrow.natural).toBeCloseTo(wide.natural,3);
    expect(narrow.height).toBeGreaterThan(wide.height);
    for(const sample of [narrow,wide])expect(sample.height).toBeCloseTo(sample.painted,2);
  } finally {b.close();rmSync(dir,{recursive:true,force:true});}
},30000);

test('local FontMetrics advances match full canvas shaping and leave bounds measurable',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'qml-advances-'));
  const b=await createBrowser({spareRenderer:false});
  try {
    const file=join(dir,'main.qml');
    await Bun.write(file,`import QtQuick
Item {
  id: root
  property string label: "initial"
  FontMetrics { id: metrics; font.pixelSize:13; font.family:"sans-serif"; font.bold:true }
  TextMetrics { id: bounds; font.pixelSize:13; font.family:"sans-serif"; font.bold:true; text:root.label }
  Button { id:measure; onClicked:{
    var widths=[]
    for(var s of globalThis.strings) widths.push(metrics.advanceWidth(s))
    globalThis.testWidths=widths
    root.label=globalThis.strings[0]
  } }
  Button { id:read; onClicked:globalThis.testBounds=[bounds.advanceWidth,bounds.ascent,bounds.descent] }
}`);
    await b.context.navigate(Bun.pathToFileURL(file).href);
    const result=await b.context.evaluate(`(()=>{
      globalThis.strings=['fi مرحبا 世界 🤸', '', ' ', 'A', 'x\\t0', 'ffi', 'नमस्ते', 'e\\u0301', 'x\\u0000y'];
      document.getElementById('measure').click();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.font='bold 13px sans-serif';
      const full=strings.map(s=>ctx.measureText(s));
      return [testWidths,full.map(m=>m.width),[full[0].width,full[0].fontBoundingBoxAscent,full[0].fontBoundingBoxDescent]];
    })()`);
    expect(result[0]).toEqual(result[1]);
    expect(await b.context.evaluate("document.getElementById('read').click();globalThis.testBounds")).toEqual(result[2]);
  } finally {
    b.close();
    rmSync(dir,{recursive:true,force:true});
  }
},15000);
