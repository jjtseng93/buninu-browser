import {strict as assert} from 'node:assert';
import {createPageRenderer, loadGraphics} from '../../lib/renderer/page-renderer.js';
import {StyleEngine} from '../../lib/style/computed-style.js';

const errors = [];
const original = StyleEngine.prototype.compute;
let incremental = 0, fullScoped = 0, retainedScopes = 0, rendererEngine = null;
StyleEngine.prototype.compute = function (...args) {
  rendererEngine ??= this;
  const result = original.apply(this, args);
  // Verification creates a fresh full-reference engine after incremental
  // passes. Count only the retained engine owned by the renderer.
  if (this === rendererEngine && args[5]?.size) {
    if (this.incremental) incremental++;
    else fullScoped++;
    if (args[6]?.reuseUnchangedShadowScopes && this.restyled < args[0].querySelectorAll('*').length / 2) retainedScopes++;
  }
  return result;
};
const renderer = await createPageRenderer({verifyStyle:true, reportError:error=>errors.push(String(error))});
const {CanvasKit:kit} = await loadGraphics();
const evaluate = source => renderer.evaluate(source);
const pixel = async (x,y) => {
  const image = kit.MakeImageFromEncoded(Buffer.from(await renderer.screenshot(), 'base64'));
  try {return [...image.readPixels(x,y,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB})];}
  finally {image.delete();}
};
try {
  renderer.resize(120,120,1);renderer.setScripting('host');
  await renderer.loadDocument({url:'https://shadow.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}#host{display:block;height:40px}#ordinary{height:40px;width:40px;background:red}#ordinary.blue{background:blue}</style><late-host id="host"><span slot="main">L</span><b>UNSLOTTED</b></late-host><main><div id="ordinary"></div></main><section>'+ '<span></span>'.repeat(200) + '</section>'});
  await renderer.whenLoaded();
  await evaluate(`globalThis.host=document.getElementById('host');globalThis.root=host.attachShadow({mode:'closed'});root.innerHTML='<style>:host{color:purple}.box{height:40px;width:40px;background:green}</style><div class="box"><slot name="main"><i>FALLBACK</i></slot></div>'`);
  assert.deepEqual(await pixel(30,10),[0,128,0,255]);
  assert.ok(retainedScopes>0,'attaching a closed root must preserve unrelated computed styles');
  assert.deepEqual(await pixel(10,50),[255,0,0,255]);
  incremental=0;
  assert.equal(await evaluate(`document.getElementById('ordinary').className='blue';getComputedStyle(document.getElementById('ordinary')).backgroundColor`),'rgb(0, 0, 255)');
  assert.deepEqual(await pixel(10,50),[0,0,255,255]);
  assert.ok(incremental>0,'ordinary updates beside a closed shadow root must use incremental style');
  assert.deepEqual(await pixel(30,10),[0,128,0,255]);
  await evaluate(`root.querySelector('.box').style.backgroundColor='red'`);
  assert.deepEqual(await pixel(30,10),[255,0,0,255]);
  assert.equal(await evaluate(`host.firstElementChild.removeAttribute('slot');root.querySelector('slot').textContent='NEW';getComputedStyle(host).color`),'rgb(128, 0, 128)');
  await renderer.screenshot();
  retainedScopes=0;
  // A scope edit and an ordinary mutation in the same batch must both survive
  // dirty-set collection, including synchronous computed-style reads.
  await evaluate(`root.querySelector('style').textContent+=':host{font-size:18px}';document.getElementById('ordinary').className='';getComputedStyle(host).fontSize`);
  assert.deepEqual(await pixel(10,50),[255,0,0,255]);
  assert.ok(retainedScopes>0,'scoped stylesheet edits must retain unrelated branches');
  await evaluate(`document.getElementById('ordinary').className='blue'`);
  // Definitions and hash changes without scoped selector dependencies must
  // not invalidate the document just because it contains a shadow root.
  incremental=0;fullScoped=0;
  await evaluate(`customElements.define('unused-definition',class extends HTMLElement{});getComputedStyle(host).color`);
  assert.equal(fullScoped,0,'unobserved definitions must not invalidate scoped style');
  await renderer.showFragment('https://shadow.test/#unrelated');
  assert.equal(fullScoped,0,'unobserved targets must not invalidate scoped style');
  // Only the upgraded element changes :defined. Neither registration nor
  // the state transition itself needs to produce a MutationRecord.
  await evaluate(`globalThis.scopeRules=root.querySelector('style').textContent;
    root.querySelector('style').textContent+=':host(:is(:defined)){color:orange}';getComputedStyle(host).color`);
  fullScoped=0;
  await evaluate(`customElements.define('second-unused-definition',class extends HTMLElement{});getComputedStyle(host).color`);
  assert.equal(fullScoped,0,'unused registrations leave scoped :defined selectors unchanged');
  assert.equal(await evaluate(`customElements.define('late-host',class extends HTMLElement{});getComputedStyle(host).color`),
    'rgb(255, 165, 0)');
  assert.ok(fullScoped>0,'real upgrades invalidate scoped style independently of document traits');
  await evaluate(`root.querySelector('style').textContent=scopeRules+':host:target{color:blue}'`);
  assert.equal(await evaluate(`getComputedStyle(host).color`),'rgb(128, 0, 128)');
  fullScoped=0;
  await renderer.showFragment('https://shadow.test/#unrelated');
  assert.equal(fullScoped,0,'unchanged fragment must not invalidate scoped style');
  await renderer.showFragment('https://shadow.test/#host');
  assert.equal(await evaluate(`getComputedStyle(host).color`),'rgb(0, 0, 255)');
  assert.ok(fullScoped>0,'a changed observed fragment requires scoped restyle');
  await evaluate(`root.querySelector('style').textContent=':host{color:purple}.box{height:40px;width:40px;background:green}';document.querySelector('style').textContent+='#ordinary:target{background:purple}';getComputedStyle(host).color`);
  // Leaving a host still conservatively restyles its scope; start the next
  // document-only transition at an unrelated fragment to test disjoint work.
  await renderer.showFragment('https://shadow.test/#unrelated');
  await renderer.screenshot();
  fullScoped=0;
  await evaluate(`customElements.define('third-unused-definition',class extends HTMLElement{});getComputedStyle(host).color`);
  assert.equal(fullScoped,0,'removing scoped state rules clears cached dependencies');
  await renderer.showFragment('https://shadow.test/#ordinary');
  assert.deepEqual(await pixel(10,50),[128,0,128,255]);
  assert.equal(fullScoped,0,'ordinary :target invalidation remains incremental beside unobserving shadow roots');
  await evaluate(`document.querySelector('style').textContent+='button{color:black}button:focus{color:red}';globalThis.button=document.createElement('button');button.textContent='FOCUS';document.getElementById('ordinary').append(button);getComputedStyle(button).color`);
  await renderer.screenshot();
  incremental=0;fullScoped=0;
  assert.equal(await evaluate(`button.focus();getComputedStyle(button).color`),'rgb(255, 0, 0)');
  assert.equal(fullScoped,0,'unchanged BODY/HTML focus-within ancestors must not restyle the whole scoped document');
  assert.ok(incremental>0,'focus still restyles its affected ordinary subject');
  assert.equal(await evaluate(`button.blur();getComputedStyle(button).color`),'rgb(0, 0, 0)');
  assert.equal(fullScoped,0,'blur retains the same ancestor self-check path');
  assert.deepEqual(errors,[],'verification compares ordinary, closed-shadow, and non-rendered light DOM correctly');
  process.stdout.write('shadow incremental rendering passed\n');
} finally {
  StyleEngine.prototype.compute=original;
  renderer.dispose();
}
