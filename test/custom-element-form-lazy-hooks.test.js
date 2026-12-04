import {test, expect} from 'bun:test';

test('FACE installs native hooks only for the first real host and retains intervening hook wrappers', () => {
  // The normal test process may already have constructed a FACE. A fresh
  // process verifies that ordinary pages keep the exact original hot functions.
  const source = `
    const {parseHTMLDocument} = await import('./lib/happy-dom/parser.js');
    const {default:Node} = await import('./vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts');
    const {default:Element} = await import('./vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts');
    const {default:HTMLElement} = await import('./vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts');
    const S = await import('./vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts');
    const {customElementStates} = await import('./lib/happy-dom/custom-element-state.js');
    const properties = [[Node,S.connectedToNode],[Node,S.disconnectedFromNode],
      [Node,S.reportMutation],[Element,S.reportMutation],[Element,S.onSetAttribute],
      [Element,S.onRemoveAttribute],[HTMLElement,S.onSetAttribute],[HTMLElement,S.onRemoveAttribute]];
    const original = properties.map(([Type,key]) => Type.prototype[key]);
    const {initializeCustomElementForm} = await import('./lib/happy-dom/custom-element-form-association.js');
    const {window,document:d} = parseHTMLDocument('<form id=f><div></div></form>');
    try {
      const ordinary=d.querySelector('div');ordinary.id='ordinary';ordinary.remove();d.body.append(ordinary);
      initializeCustomElementForm(ordinary);
      const unchanged=properties.every(([Type,key],i) => Type.prototype[key]===original[i]);
      // Another subsystem can wrap a hook between importing the FACE module
      // and constructing its first host. Lazy installation must capture that.
      const before=Node.prototype[S.connectedToNode];let connectCalls=0;
      Node.prototype[S.connectedToNode]=function(){connectCalls++;return before.call(this)};
      const field=d.createElement('x-field'),events=[];
      customElementStates.set(field,{state:'custom',autonomous:true,definition:{formAssociated:true,
        enqueueFormReaction(_element,name,args){events.push([name,...args.map(x=>x?.id??x)])}}});
      initializeCustomElementForm(field);
      const installed=properties.every(([Type,key],i) => Type.prototype[key]!==original[i]);
      const hooks=properties.map(([Type,key])=>Type.prototype[key]);
      initializeCustomElementForm(field);
      const once=properties.every(([Type,key],i)=>Type.prototype[key]===hooks[i]);
      d.getElementById('f').append(field);field.setAttribute('disabled','');field.remove();
      console.log(JSON.stringify({unchanged,installed,once,connectCalls,events}));
    } finally {window.happyDOM.close();}
  `;
  const result = Bun.spawnSync([process.execPath, '-e', source], {cwd:import.meta.dir+'/..', stdout:'pipe', stderr:'pipe'});
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(new TextDecoder().decode(result.stdout))).toEqual({unchanged:true,installed:true,once:true,connectCalls:1,
    events:[['formAssociatedCallback','f'],['formDisabledCallback',true],['formAssociatedCallback',null]]});
});
