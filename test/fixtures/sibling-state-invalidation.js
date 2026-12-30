import {strict as assert} from 'node:assert';
import '../../vendor/ses/dist/ses.mjs';
import {createPageRenderer,loadGraphics} from '../../lib/renderer/page-renderer.js';
import {StyleEngine} from '../../lib/style/computed-style.js';

await loadGraphics();
lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});

const original=StyleEngine.prototype.compute;
let engine=null, passes=[];
StyleEngine.prototype.compute=function(...args) {
  engine??=this;
  const result=original.apply(this,args);
  if(this===engine) passes.push(this.restyled);
  return result;
};
const errors=[];
let renderer=null;
const run=source=>renderer.evaluate(source);
const red='rgb(255, 0, 0)', black='rgb(0, 0, 0)';
const read="getComputedStyle(reviewTarget).color";
const body='<main><input><div id="left" class="a">left</div><div id="right" class="b"><span id="target" class="target">target</span></div></main>';
async function load(selector,markup=body) {
  renderer?.dispose();engine=null;
  renderer=await createPageRenderer({verifyStyle:true,reportError:error=>errors.push(String(error))});
  renderer.resize(320,240,1);renderer.setScripting('ses');
  await renderer.loadDocument({url:'https://sibling-state.test/',contentType:'text/html',source:`<!doctype html><style>${selector}{color:red}</style>${markup}`});
  await renderer.whenLoaded();
  await run("globalThis.reviewAncestor=document.querySelector('main');globalThis.reviewLeft=document.getElementById('left');globalThis.reviewRight=document.getElementById('right');globalThis.reviewTarget=document.getElementById('target')");
}
try {
  for(const [prefix,on,off] of [
    ['.on',"reviewAncestor.className='on'","reviewAncestor.className=''"],
    ['#on',"reviewAncestor.id='on'","reviewAncestor.id=''"],
    ['[data-on]',"reviewAncestor.setAttribute('data-on','')","reviewAncestor.removeAttribute('data-on')"],
    ['[style]',"reviewAncestor.style.opacity='.9'","reviewAncestor.removeAttribute('style')"],
    ['main:focus-within',"reviewAncestor.querySelector('input').focus()","reviewAncestor.querySelector('input').blur()"],
  ]) {
    for(const combinator of ['+','~']) {
      await load(`${prefix} .a ${combinator} .b .target`);
      assert.equal(await run(read),black,prefix);
      assert.equal(await run(`${on};${read}`),red,prefix);
      assert.equal(await run(`reviewLeft.className='';${read}`),black,prefix+' left removal after enabling ancestor');
      assert.equal(await run(`reviewLeft.className='a';${read}`),red,prefix+' restoring left');
      assert.equal(await run(`${off};${read}`),black,prefix);
      assert.equal(await run(`reviewLeft.className='';${read}`),black,prefix+' left removal after disabling ancestor');
      assert.equal(await run(`${on};reviewLeft.className='a';${read}`),red,prefix+' same-batch ancestor first');
      assert.equal(await run(`reviewLeft.className='';${off};${read}`),black,prefix+' same-batch ancestor last');
      assert.equal(await run(`reviewLeft.className='a';${on};${read}`),red,prefix+' same-batch sibling first');
      assert.equal(await run(`reviewLeft.className='';${read}`),black,prefix+' after mixed batch');
    }
  }
  // The cached prefix's own class can change independently of its left sibling.
  await load('.a + .b .target',body.replace('class="b"','class=""'));
  assert.equal(await run(`reviewRight.className='b';${read}`),red);
  assert.equal(await run(`reviewLeft.className='';${read}`),black);
  // Ancestor :has(), structural state and an outer sibling relation also
  // invalidate a cached inner prefix without a direct attribute mutation.
  for(const [selector,markup,on] of [
    ['main:has(.flag) .a + .b .target',body,"reviewAncestor.querySelector('input').className='flag'"],
    ['main:first-child .a + .b .target','<aside></aside>'+body,"document.querySelector('aside').remove()"],
    ['.on + main .a + .b .target','<aside></aside>'+body,"document.querySelector('aside').className='on'"],
  ]) {
    await load(selector,markup);
    assert.equal(await run(`${on};${read}`),red,selector);
    assert.equal(await run(`reviewLeft.className='';${read}`),black,selector);
  }
  await load('.on .a + .b .target','<main><svg><g id="left" class="a"></g><g id="right" class="b"><text id="target" class="target">target</text></g></svg></main>');
  assert.equal(await run(`reviewAncestor.className='on';${read}`),red);
  assert.equal(await run(`reviewLeft.setAttribute('class','');${read}`),black);
  // Reparenting and added stylesheets must not make revision bookkeeping
  // outlive a fresh cache or forget a cached prefix retained across sheets.
  await load('.on .a + .b .target');
  assert.equal(await run(`reviewAncestor.className='on';${read}`),red);
  assert.equal(await run(`const style=document.createElement('style');style.textContent='.extra .a + .b .target{opacity:.5}';document.head.append(style);${read}`),red);
  assert.equal(await run(`reviewLeft.className='';${read}`),black);
  assert.equal(await run(`reviewLeft.className='a';reviewAncestor.removeChild(reviewRight);reviewAncestor.appendChild(reviewRight);${read}`),red);
  assert.equal(await run(`reviewLeft.className='';${read}`),black);
  // Ordinary unrelated style/attribute writes must not turn every following
  // sibling into a subtree restyle when the cached match stayed false.
  await load('.on .a + .b .target',body.replace('</span>','</span>'+ '<i>unrelated</i>'.repeat(200)));
  await run(`reviewAncestor.style.opacity='.9';reviewAncestor.title='unrelated';${read}`);
  passes=[];
  assert.equal(await run(`reviewLeft.className='';${read}`),black);
  assert.ok(passes.every(count=>count<10),'unrelated ancestor features must preserve narrow sibling invalidation');
  await run(`reviewAncestor.className='on';reviewLeft.className='a';${read}`);
  await run(`reviewAncestor.className='';${read}`);
  assert.equal(await run(`reviewLeft.className='';${read}`),black);
  passes=[];
  assert.equal(await run(`reviewLeft.className='a';${read}`),black);
  assert.ok(passes.every(count=>count<10),'one stale comparison must not permanently invalidate a sibling subtree');
  await load('main:last-child .target','<aside><div id="host"></div>'+'<i></i>'.repeat(200)+'</aside>'+body);
  await run(`document.getElementById('host').attachShadow({mode:'open'}).innerHTML='<style>b{color:green}</style><b>shadow</b>';
    globalThis.transient=document.createElement('a');transient.href='#target';transient.hidden=true`);
  assert.equal(await run(read),red);
  await renderer.screenshot();
  passes=[];
  assert.equal(await run('document.body.append(transient);'+read),black);
  assert.equal(await run('transient.remove();'+read),red);
  if(!passes.length || passes.some(count=>count>=50)) throw new Error('transient link restyled unrelated elements: '+passes);
  await load('.list > :last-child .target, .panel.panel > :last-child > .item', '<aside><div id="host"></div>'+'<i></i>'.repeat(200)+'</aside>'+body);
  await run(`document.getElementById('host').attachShadow({mode:'open'}).innerHTML='<style>b{color:green}</style><b>shadow</b>';
    globalThis.overlay=document.createElement('div');overlay.id='feedback';overlay.style.position='fixed'`);
  await renderer.screenshot();
  passes=[];
  assert.equal(await run('document.documentElement.append(overlay);'+read),black);
  assert.equal(await run('overlay.remove();'+read),black);
  if(!passes.length || passes.some(count=>count>=50)) throw new Error('overlay restyled unrelated elements: '+passes);
  assert.equal(await run("document.documentElement.className='list';"+read),red);
  assert.equal(await run('document.documentElement.append(overlay);'+read),black);
  assert.equal(await run('overlay.remove();'+read),red);
  // A sibling can respond to hover itself without the cached prefixes that
  // target its descendants observing hover. A prior class edit leaves those
  // prefixes stale until the next relevant change.
  await load('.peer:hover ~ .group { opacity:.5 } .other:hover ~ .group .target, * + .else .target, .peer:checked ~ .group .target, [data-valid] ~ div .target',
    '<main><input id="left" type="checkbox" class="peer"><div id="right"><span class="target" id="target">target</span>'+
    '<i>unrelated</i>'.repeat(200)+'</div></main>');
  await run("reviewRight.className='group'; reviewRight.offsetWidth");
  await renderer.screenshot();
  passes=[];
  const center=await run('(()=>{const b=reviewLeft.getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()');
  renderer.move(...center);
  assert.equal(await run('getComputedStyle(reviewRight).opacity'),'0.5');
  assert.equal(await run(read),black);
  if(!passes.length || passes.some(count=>count>=10)) throw new Error('unrelated hover refreshed a stale sibling subtree: '+passes);
  assert.equal(await run('reviewLeft.checked=true;'+read),red);
  assert.equal(await run('reviewLeft.checked=false;'+read),black);
  assert.equal(await run('reviewLeft.setAttribute("data-valid","");'+read),red);
  assert.equal(await run('reviewLeft.removeAttribute("data-valid");'+read),black);
  await load('.peer:hover ~ .group .target',
    '<main><input id="left" type="checkbox" class="peer"><div id="right" class="group"><span class="target" id="target">target</span></div></main>');
  renderer.move(...center);
  assert.equal(await run(read),red);
  renderer.move(280,210);
  assert.equal(await run(read),black);
  await load('.peer:hover + .group .target',
    '<main><input id="left" type="checkbox" class="peer"><div id="right" class="group"><span class="target" id="target">target</span></div></main>');
  renderer.move(...center);
  assert.equal(await run(read),red);
  renderer.move(280,210);
  assert.equal(await run(read),black);
  await load('.peer:hover + i + .target',
    '<main><input id="left" type="checkbox" class="peer"><i></i><span class="target" id="target">target</span></main>');
  renderer.move(...center);
  assert.equal(await run(read),red);
  renderer.move(280,210);
  assert.equal(await run(read),black);
  // Overlapping forward and backward ranges must each reach their own
  // boundary, including when a sibling moves between parents in the batch.
  await load('i:nth-child(3n), i:nth-last-child(4n)', '<main>' +
    ('<section>' + '<i></i>'.repeat(12) + '</section>').repeat(2) + '</main>');
  assert.equal(await run(`(() => {
    const [left, right] = document.querySelectorAll('section');
    left.children[2].before(document.createElement('b'));
    right.children[5].after(left.children[8]);
    left.children[4].remove();
    right.prepend(document.createElement('b'));
    return [left, right].every(parent => Array.from(parent.children).every((node, i) =>
      node.localName !== 'i' || (getComputedStyle(node).color === 'rgb(255, 0, 0)') ===
        ((i + 1) % 3 === 0 || (parent.children.length - i) % 4 === 0)));
  })()`), true);
  await load('main:has(>.flag) .target, .lead:has(+.on) + main .target',
    '<aside class="lead"></aside>'+body);
  for(const [change, expected] of [
    ["reviewLeft.innerHTML='<i class=flag></i>'",black],
    ["reviewLeft.className='a flag'",red],
    ["reviewLeft.className='a';reviewAncestor.classList.add('on')",red],
    ["reviewAncestor.classList.remove('on');reviewAncestor.append(reviewLeft.firstChild)",red],
    ["reviewAncestor.lastElementChild.remove()",black],
  ]) assert.equal(await run(change+';'+read),expected,change);
  assert.deepEqual(errors,[]);
  process.stdout.write('sibling state invalidation passed\n');
} finally {
  renderer?.dispose();StyleEngine.prototype.compute=original;
}
