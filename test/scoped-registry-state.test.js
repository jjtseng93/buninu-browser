import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {createDetachedDocument} from '../lib/renderer/document-constructor.js';
import {assignRegistry, registryForNode, registryForCreation, creationOptionsForRegistry,
  copyRegistryAssignment, initializeRegistryNodes, registryDescendants} from '../lib/happy-dom/custom-element-registry-state.js';
import {createCustomElementConstruction} from '../lib/renderer/custom-element-construction.js';

test('registry assignment distinguishes absent global, waiting null and scoped identities across tree moves', async () => {
  const {window, document} = parseHTMLDocument('<body><div></div><span></span></body>');
  try {
    const first = document.querySelector('div'), second = document.querySelector('span');
    const scoped = new window.CustomElementRegistry(window), root = first.attachShadow({mode:'closed'});
    assignRegistry(root, scoped);
    const global = document.createElement('x-global'), waiting = document.createElement('x-waiting'), local = document.createElement('x-local');
    assignRegistry(waiting, null); assignRegistry(local, scoped);
    expect(registryForNode(global)).toBe(window.customElements);
    root.append(global, waiting, local);
    expect(registryForNode(global)).toBe(window.customElements);
    expect(registryForNode(waiting)).toBeNull(); expect(registryForNode(local)).toBe(scoped);
    second.append(waiting, local);
    expect(registryForNode(waiting)).toBeNull(); expect(registryForNode(local)).toBe(scoped);
    const clone = waiting.cloneNode();copyRegistryAssignment(waiting, clone);
    expect(registryForNode(clone)).toBeNull();
    expect(registryForCreation(document, creationOptionsForRegistry(null))).toBeNull();
    expect(registryForCreation(document, creationOptionsForRegistry(scoped))).toBe(scoped);
    expect(registryForCreation(document)).toBe(window.customElements);
  } finally { await window.happyDOM.close(); }
});

test('initialize association stops at nested shadow boundaries and upgrade traversal preserves shadow-including order', async () => {
  const {window, document} = parseHTMLDocument('<body><div></div></body>');
  try {
    const registry = new window.CustomElementRegistry(window), other = new window.CustomElementRegistry(window);
    const root = document.querySelector('div').attachShadow({mode:'closed'});assignRegistry(root, null);
    root.innerHTML='<x-first></x-first><x-second></x-second>';
    const first = root.firstChild, second = root.lastChild;assignRegistry(first, null);assignRegistry(second, other);
    const nested = first.attachShadow({mode:'closed'});assignRegistry(nested, null);
    nested.innerHTML='<x-nested></x-nested>';assignRegistry(nested.firstChild, null);
    expect(initializeRegistryNodes(registry, root)).toEqual([first]);
    expect(registryForNode(root)).toBe(registry);expect(registryForNode(first)).toBe(registry);
    expect(registryForNode(second)).toBe(other);expect(registryForNode(nested)).toBeNull();expect(registryForNode(nested.firstChild)).toBeNull();
    expect(registryDescendants(root, true)).toEqual([root, first, nested, nested.firstChild, second]);
    expect(initializeRegistryNodes(registry, nested)).toEqual([nested.firstChild]);
  } finally { await window.happyDOM.close(); }
});

test('constructor coordination keeps registry-local definitions separate and restores reentrant or throwing construction', () => {
  const shared = function Shared(){}, globalOnly = function GlobalOnly(){}, scopedOnly = function ScopedOnly(){};
  const global = {name:'global-shared'}, a = {name:'scope-a'}, b = {name:'scope-b'}, other = {name:'global-only'};
  const definitions = new WeakMap([[shared,global],[globalOnly,other]]), active = createCustomElementConstruction(definitions);
  expect(active.definition(scopedOnly)).toBeUndefined();
  expect(active.definition(shared)).toBe(global);
  const foreign=createCustomElementConstruction(new WeakMap());
  active.run(shared,a,()=>{
    expect(foreign.definition(shared)).toBe(a);
    expect(active.definition(shared)).toBe(a);expect(active.definition(globalOnly)).toBe(other);
    active.run(shared,b,()=>expect(active.definition(shared)).toBe(b));
    expect(active.definition(shared)).toBe(a);
    try { active.run(shared,global,()=>{expect(active.definition(shared)).toBe(global);throw 0;}); }
    catch(error) { expect(error).toBe(0); }
    expect(active.definition(shared)).toBe(a);
    active.run(scopedOnly,b,()=>expect(active.definition(scopedOnly)).toBe(b));
    expect(active.definition(scopedOnly)).toBeUndefined();
  });
  expect(active.hasActiveConstruction()).toBe(false);expect(active.definition(shared)).toBe(global);expect(foreign.definition(shared)).toBeUndefined();
});


test('a scoped document default does not capture adopted global nodes, including clones',async()=>{
 const {window,document}=parseHTMLDocument('<body></body>');
 try {
  const registry=new window.CustomElementRegistry(window),target=createDetachedDocument(window,{contentType:'text/html'});
  initializeRegistryNodes(registry,target);
  expect(registryForNode(target)).toBe(registry);
  const before=document.createElement('div');target.appendChild(before);
  expect(registryForNode(before)).toBeNull();
  expect(registryForNode(before.cloneNode())).toBeNull();
  const created=target.createElement('section');expect(registryForNode(created)).toBe(registry);
  document.body.append(created);expect(registryForNode(created)).toBe(registry);
  const copy=target.cloneNode();expect(registryForNode(copy)).toBe(registry);
 }finally{await window.happyDOM.close();}
});
