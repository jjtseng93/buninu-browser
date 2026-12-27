import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {compileShadowSelector, shadowSelectorDependsOnOutside, shadowSelectorDependencies} from '../lib/style/shadow-selectors.js';
import {touchesShadowScope} from '../lib/style/shadow-invalidation.js';

function fixture(shadowSheet = ':host{color:purple}::slotted(.assigned){font-weight:bold}') {
  const {window, document} = parseHTMLDocument('<body><section id="outer"><div id="host"><span slot="main" class="assigned">LIGHT</span><b>HIDDEN</b></div></section><main id="ordinary"><div id="branch"><span>TEXT</span></div></main><aside id="sibling"></aside></body>');
  const get = id => document.getElementById(id);
  const host = get('host'), root = host.attachShadow({mode:'closed'});
  root.innerHTML = '<div class="inner"><slot name="main"><i>FALLBACK</i></slot></div>';
  const scopes = new Map([[root, [shadowSheet]]]);
  const sheets = ['.blue{color:blue}.blue span{font-size:24px}main::before{content:"B"}'];
  const engine = new StyleEngine({deferHidden:true}).compute(document, sheets, {}, null, null, scopes);
  const check = () => {
    const full = new StyleEngine().compute(document, sheets, {}, null, null, scopes);
    for (const element of [...document.querySelectorAll('*'), ...[...scopes.keys()].flatMap(scope => [...scope.querySelectorAll('*')])]) {
      expect(engine.get(element)).toEqual(full.get(element));
      expect(engine.customPropertiesOf(element)).toEqual(full.customPropertiesOf(element));
      expect(engine.getPseudo(element, 'before')).toEqual(full.getPseudo(element, 'before'));
    }
  };
  const compute = (roots = [], self = []) => engine.compute(document, sheets, {}, new Set(roots), new Set(self), scopes);
  return {window, document, get, host, root, scopes, sheets, engine, check, compute};
}

test('ordinary subtrees update incrementally alongside closed shadow roots', () => {
  const f = fixture();
  try {
    const branch = f.get('branch');
    branch.className = 'blue';
    f.compute([branch]);
    expect(f.engine.incremental).toBeTrue();expect(f.engine.restyled).toBe(2);f.check();
    branch.style.backgroundColor = 'red';
    f.compute([], [branch]);
    expect(f.engine.incremental).toBeTrue();expect(f.engine.restyled).toBe(1);f.check();
    branch.append(f.document.createElement('b'));
    f.compute([branch]);
    expect(f.engine.incremental).toBeTrue();expect(f.engine.restyled).toBe(3);f.check();
    branch.style.display = 'none';
    f.compute([], [branch]);
    expect(f.engine.incremental).toBeTrue();f.check();
    branch.style.color = 'green';
    f.compute([], [branch]);f.check();
  } finally {f.window.happyDOM.close();}
});

test('slot changes and shadow nodes retain coherent full traversal', () => {
  const f = fixture();
  try {
    const cases = [
      [f.host.firstElementChild, () => f.host.firstElementChild.removeAttribute('slot')],
      [f.root.firstElementChild, () => f.root.firstElementChild.style.color = 'red'],
    ];
    for (const [node, change] of cases) {
      change();f.compute([], [node]);expect(f.engine.incremental).toBeFalse();f.check();
    }
    expect(touchesShadowScope(f.root, [f.root])).toBeTrue();
    expect(touchesShadowScope(f.host.firstChild, [f.root])).toBeTrue();
    expect(touchesShadowScope(f.get('branch'), [f.root])).toBeFalse();
  } finally {f.window.happyDOM.close();}
});

test('ancestor focus self checks do not restyle unrelated shadow trees', () => {
  const f = fixture();
  try {
    const branch = f.get('branch');branch.tabIndex = 0;f.compute([branch]);
    const shadowStyle = f.engine.get(f.root.firstElementChild);
    const unfocused = f.engine.get(branch);
    branch.focus();
    f.compute([], [f.document.documentElement, f.document.body, f.get('ordinary'), branch]);
    expect(f.engine.incremental).toBeTrue();
    expect(f.engine.restyled).toBe(4);
    // The focused branch acquires its UA focus ring, not the shadow subtree.
    expect(f.engine.changedStyles).toBe(1);
    expect(f.engine.get(branch)).not.toEqual(unfocused);
    expect(f.engine.get(f.root.firstElementChild)).toBe(shadowStyle);f.check();
    // The exception is self-only: a dirty ancestor still invalidates its
    // descendants' selector matches and must use a coherent full traversal.
    f.compute([f.get('outer')]);expect(f.engine.incremental).toBeFalse();f.check();
  } finally {f.window.happyDOM.close();}
});

test('changed ancestor outputs propagate composed inheritance through hosts and slots', () => {
  const f = fixture('.inner,slot,::slotted(.assigned){width:inherit;background:var(--accent)}.inner{height:2rem}');
  try {
    const outer = f.get('outer'), inner = f.root.firstElementChild;
    f.sheets.push('#outer{width:120px;--accent:red}#host{width:inherit}');
    f.engine.compute(f.document, f.sheets, {}, null, null, f.scopes);
    expect(f.engine.get(inner).width).toBe(120);
    outer.style.width = '240px';f.compute([], [outer]);
    expect(f.engine.incremental).toBeTrue();
    expect(f.engine.get(f.host).width).toBe(240);
    expect(f.engine.get(inner).width).toBe(240);
    expect(f.engine.get(f.host.firstElementChild).width).toBe(240);f.check();
    outer.style.setProperty('--accent', 'green');f.compute([], [outer]);
    expect(f.engine.incremental).toBeTrue();f.check();
    outer.style.fontSize = '27px';f.compute([], [outer]);
    expect(f.engine.incremental).toBeTrue();expect(f.engine.get(inner).fontSize).toBe(27);f.check();
    f.document.documentElement.style.fontSize = '20px';
    f.compute([], [f.document.documentElement]);
    expect(f.engine.incremental).toBeTrue();expect(f.engine.get(inner).height).toBe(40);f.check();
  } finally {f.window.happyDOM.close();}
});

test('inherited ancestor selector state retains full scoped invalidation', () => {
  const f = fixture(':host(:lang(en)){color:green}.inner:lang(en){color:blue}');
  try {
    f.document.body.lang = 'en';f.compute([], [f.document.body]);
    expect(f.engine.incremental).toBeFalse();f.check();
    f.scopes.set(f.root, [':host(:read-write){color:green}.inner:read-write{color:blue}']);f.compute();
    f.get('outer').setAttribute('contenteditable', 'true');f.compute([], [f.get('outer')]);
    expect(f.engine.incremental).toBeFalse();f.check();
  } finally {f.window.happyDOM.close();}
});

test('scope replacement and scoped rule edits cannot reuse stale styles', () => {
  const f = fixture();
  try {
    f.scopes.set(f.root, [':host{color:green}']);
    f.compute();expect(f.engine.incremental).toBeFalse();f.check();
    const next = f.get('sibling').attachShadow({mode:'open'});
    next.innerHTML = '<em>NEW</em>';
    f.host.remove();f.scopes.delete(f.root);f.scopes.set(next, [':host{color:blue}']);
    f.compute();expect(f.engine.incremental).toBeFalse();f.check();
  } finally {f.window.happyDOM.close();}
});

test('document sheet changes that reach a host fall back before DOM-only traversal', () => {
  const f = fixture();
  try {
    const sheets = [...f.sheets, '#host{font-size:29px}'];
    f.engine.compute(f.document, sheets, {}, new Set(), null, f.scopes);
    expect(f.engine.incremental).toBeFalse();
    f.sheets.push(sheets.at(-1));f.check();
  } finally {f.window.happyDOM.close();}
});

test('invalid shadow selectors stay isolated from valid scoped rules', () => {
  const f = fixture(':host{color:green}.inner:unknown-pseudo(){font-size:99px}::slotted(.a .b){font-size:88px}.inner{font-size:21px}');
  try {
    expect(f.engine.get(f.root.firstElementChild).fontSize).toBe(21);
    f.get('branch').className = 'blue';
    expect(() => f.compute([f.get('branch')])).not.toThrow();f.check();
  } finally {f.window.happyDOM.close();}
});

test('nested shadow selector dependencies conservatively preserve outside invalidation', () => {
  const f = fixture();
  try {
    const depends = selector => shadowSelectorDependsOnOutside(f.host, compileShadowSelector(f.host, selector));
    for (const selector of [':host', ':host(.enabled)', ':host([open])', '.inner', ':is(:host,.inner)', '::slotted(.assigned)', ':host(:popover-open)', ':host(:is(.north,.south))', ':host(:where(:not(.disabled)))'])
      expect(depends(selector)).toBeFalse();
    for (const selector of [':host-context(.theme)', ':is(:host-context(.theme),.inner)', ':where(:not(:host-context(.theme)))', ':host(:has(+ .enabled))', ':host(:nth-child(2))', ':host:first-child', '.inner:has(.enabled)', ':host(:is(.first + .second))', ':host(:not(:has(+ .enabled)))', ':host:valid', ':host(:lang(en))', '.inner:dir(rtl)', '::slotted(:read-write)', ':host(:not(:is(:disabled)))', '.inner:enabled', ':host(:read-only)'])
      expect(depends(selector)).toBeTrue();
    f.scopes.set(f.root, [':host-context(body:has(.enabled)){color:red}']);
    f.compute();
    f.get('sibling').className = 'enabled';
    f.compute([], [f.get('sibling')]);
    expect(f.engine.incremental).toBeFalse();f.check();
    f.scopes.set(f.root, [':host(:has(+ .enabled)){font-size:31px}']);
    f.compute();
    f.host.after(f.get('sibling'));
    f.compute([], [f.get('sibling')]);
    expect(f.engine.incremental).toBeFalse();f.check();
  } finally {f.window.happyDOM.close();}
});

test('scoped global state dependencies follow parsed nested selectors and sheet changes', () => {
  const f = fixture();
  try {
    const dependencies = selector => shadowSelectorDependencies(f.host, compileShadowSelector(f.host, selector));
    for (const selector of [':host(:popover-open)', ':host(:is(.north,.south))', ':host([data-note=":defined :target"])'])
      expect(dependencies(selector)).toEqual({outside:false,defined:false,target:false});
    for (const selector of [':host(:defined)', ':host(:not(:is(:defined)))', '::slotted(:where(:defined))', '.box:has(.child:defined)', ':host-context(:is(:defined))', '.box:nth-last-child(2 of :is(:defined,.x))', '.box:nth-child(1 of .x, .parent > :defined)'])
      expect(dependencies(selector).defined).toBeTrue();
    for (const selector of [':host:target', ':host(:not(:where(:target)))', '::slotted(:is(:target))', '.box:has(+ .child:target)', ':host-context(:target)', ':host(:nth-child(1 of :target))'])
      expect(dependencies(selector).target).toBeTrue();
    for (const selector of ['button:hover + .tip', '.row:has(button:active)', ':host(:focus-within) .tip',
      '.inner:nth-child(1 of :is(:focus-visible,.x))'])
      expect(dependencies(selector).interaction).toBe('local');
    for (const selector of [':host-context(:hover) .tip', ':host(:has(:focus))', '::slotted(:active)',
      'slot:has-slotted(:hover)', ':host(:hover) ::slotted(span)', '.item::part(label):hover'])
      expect(dependencies(selector).interaction).toBe('external');
    expect(dependencies(':host-context(html:has(head link)) span').documentTree).toBeTrue();
    expect(dependencies('.inner:has(> link)').documentTree).toBeUndefined();
    expect(dependencies(':host-context([dir=rtl]) span').documentTree).toBeUndefined();
    expect(dependencies(':host(:dir(rtl)) span').documentTree).toBeUndefined();
    expect(dependencies(':host(:nth-child(odd)) span').documentTree).toBeTrue();
    expect(dependencies('.item:not(:defined) + span').externalDefined).toBeUndefined();
    for (const selector of [':host(:defined)', ':host-context(:defined) span',
      '::slotted(:not(:defined))', 'x-tag::part(label):defined', 'slot:has-slotted(:defined)'])
      expect(dependencies(selector).externalDefined).toBeTrue();
    const conservative={outside:true,defined:true,target:true,interaction:'external',documentTree:true,externalDefined:true};
    expect(shadowSelectorDependencies(f.host, undefined)).toEqual(conservative);
    expect(shadowSelectorDependencies(f.host, {compiled:undefined})).toEqual(conservative);
    expect(shadowSelectorDependencies(f.host, null)).toEqual({outside:false,defined:false,target:false});
    expect(f.engine.shadowObservesState('defined')).toBeFalse();
    expect(f.engine.shadowObservesState('target')).toBeFalse();
    f.scopes.set(f.root, [':host(:not(:defined)){color:red}:host:target{color:blue}']);
    f.compute();
    expect(f.engine.shadowObservesState('defined')).toBeTrue();
    expect(f.engine.shadowObservesState('target')).toBeTrue();
    f.scopes.set(f.root, [':host{color:red}']);f.compute();
    expect(f.engine.shadowObservesState('defined')).toBeFalse();
    expect(f.engine.shadowObservesState('target')).toBeFalse();
  } finally {f.window.happyDOM.close();}
});

test('shadow sheets can introduce and remove the only generated-content rule', () => {
  const f = fixture('.inner{color:green}');
  try {
    f.sheets.length = 0;
    const inner = f.root.firstElementChild;
    const update = sheet => {
      f.scopes.set(f.root, [sheet]);
      f.engine.compute(f.document, f.sheets, {}, null, null, f.scopes);
      return f.engine.getPseudo(inner, 'after');
    };
    expect(update('.inner{color:green}')).toBeNull();
    expect(update('.inner::after{content:"ready"}')).not.toBeNull();
    expect(update('.inner{color:green}')).toBeNull();
  } finally { f.window.happyDOM.close(); }
});
