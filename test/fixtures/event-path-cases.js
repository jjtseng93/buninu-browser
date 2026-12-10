export async function eventPathCases(){
  const out={};
  const label=n=>n===window?'window':n===document?'document':n.nodeType===11?(n.host?'shadow-'+n.host.id:'fragment'):n.nodeType===3?'text':n.id||n.localName||'target';
  const make=(mode)=>{
    const host=document.createElement('div');host.id='host-'+mode;document.body.append(host);
    const root=host.attachShadow({mode}),inner=document.createElement('button');inner.id='inner-'+mode;root.append(inner);
    return {host,root,inner};
  };
  for(const mode of ['open','closed'])for(const composed of [false,true]){
    const {host,root,inner}=make(mode),event=new Event('probe',{bubbles:true,composed}),seen=[];
    const watch=e=>seen.push([label(e.currentTarget),label(e.target),e.composedPath().map(label)]);
    for(const n of [inner,root,host,document,window])n.addEventListener('probe',watch);
    out[mode+'-'+composed+'-before']=event.composedPath().length;inner.dispatchEvent(event);
    out[mode+'-'+composed]=seen;out[mode+'-'+composed+'-after']=event.composedPath().length;
    for(const n of [inner,root,host,document,window])n.removeEventListener('probe',watch);
    host.remove();
  }
  const parent=document.createElement('div'),child=document.createElement('button');parent.id='parent';child.id='child';parent.append(child);document.body.append(parent);
  const event=new Event('move',{bubbles:true}),moves=[];
  parent.addEventListener('move',()=>{child.remove();moves.push(event.composedPath().map(label));},{capture:true});
  child.addEventListener('move',()=>moves.push(event.composedPath().map(label)));
  parent.addEventListener('move',()=>moves.push(event.composedPath().map(label)));
  child.dispatchEvent(event);out.mutation=moves;parent.remove();
  for(const mode of ['open','closed'])for(const composed of [false,true]){
    const {host,root,inner}=make(mode),slot=document.createElement('slot'),light=document.createElement('span');
    slot.id='slot';light.id='light';root.replaceChildren(slot);host.append(light);
    const seen=[],watch=e=>seen.push([label(e.currentTarget),label(e.target),e.composedPath().map(label)]);
    for(const n of [light,slot,root,host,document])n.addEventListener('slot-probe',watch);
    light.dispatchEvent(new Event('slot-probe',{bubbles:true,composed}));out['slot-'+mode+'-'+composed]=seen;
    document.removeEventListener('slot-probe',watch);host.remove();
  }
  const controller=new AbortController();let path;
  controller.signal.onabort=e=>path=e.composedPath();controller.abort();
  out.signal=[path.length,path[0]===controller.signal,Object.getPrototypeOf(path)===Array.prototype];
  const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.srcdoc='<!doctype html>';document.body.append(frame);await ready;
  const foreign=frame.contentWindow,target=new foreign.EventTarget(),foreignEvent=new foreign.Event('probe');let realm;
  target.addEventListener('probe',()=>{
    const a=Event.prototype.composedPath.call(foreignEvent),b=foreignEvent.composedPath();
    realm=[Object.getPrototypeOf(a)===Array.prototype,Object.getPrototypeOf(b)===foreign.Array.prototype,a[0]===target,b[0]===target];
  });target.dispatchEvent(foreignEvent);out.realm=realm;
  const crossNode=document.createElement('span');document.body.append(crossNode);
  const crossEvent=new foreign.Event('foreign-dom',{bubbles:true});let crossPath;
  crossNode.addEventListener('foreign-dom',e=>{
    const path=e.composedPath();crossPath=[e===crossEvent,path[0]===crossNode,path.at(-2)===document,path.at(-1)===window,Object.getPrototypeOf(path)===foreign.Array.prototype];
  });crossNode.dispatchEvent(crossEvent);out.foreignDOM=crossPath;crossNode.remove();
  const otherEvent=new Event('local-foreign-dom',{bubbles:true});
  foreign.document.body.addEventListener('local-foreign-dom',e=>{
    const path=e.composedPath();out.localForeignDOM=[e===otherEvent,path[0]===foreign.document.body,path.at(-2)===foreign.document,path.at(-1)===foreign,Object.getPrototypeOf(path)===Array.prototype];
  });foreign.document.body.dispatchEvent(otherEvent);
  out.relatedConstructors=[];
  for(const Constructor of [MouseEvent,PointerEvent,WheelEvent,FocusEvent,DragEvent]){
    const row=[];
    for(const relatedTarget of [document.body,window,new EventTarget(),new AbortController().signal,foreign.document.body,foreign])
      row.push(new Constructor('related',{relatedTarget}).relatedTarget===relatedTarget);
    for(const relatedTarget of [{},Object.create(EventTarget.prototype),new Proxy(document.body,{}),42]){
      try{new Constructor('related',{relatedTarget});row.push(false);}catch(e){row.push(e instanceof TypeError);}
    }
    let reads=0;const event=new Constructor('related',{get relatedTarget(){reads++;return null;}});row.push(reads,event.relatedTarget);
    out.relatedConstructors.push(row);
  }
  frame.remove();

  for(const outerMode of ['open','closed'])for(const innerMode of ['open','closed']){
    const outer=make(outerMode);outer.host.id='outer';outer.root.replaceChildren();
    const innerHost=document.createElement('section');innerHost.id='nested-host';outer.root.append(innerHost);
    const innerRoot=innerHost.attachShadow({mode:innerMode}),button=document.createElement('button');button.id='nested-button';innerRoot.append(button);
    const seen=[],watch=e=>seen.push([label(e.currentTarget),e.eventPhase,label(e.target),e.composedPath().map(label)]);
    for(const n of [outer.host,outer.root,innerHost,innerRoot,button]){
      n.addEventListener('nested',watch,true);n.addEventListener('nested',watch);
    }
    button.dispatchEvent(new Event('nested',{composed:true}));out['nested-'+outerMode+'-'+innerMode]=seen;outer.host.remove();
  }
  for(const manual of [false,true]){
    const host=document.createElement('div');host.id='manual-host';document.body.append(host);
    const root=host.attachShadow({mode:'closed',slotAssignment:manual?'manual':'named'}),slot=document.createElement('slot'),text=document.createTextNode('text');slot.id='text-slot';root.append(slot);host.append(text);
    if(manual)slot.assign(text);
    const seen=[],watch=e=>seen.push([label(e.currentTarget),e.composedPath().map(label)]);
    for(const n of [text,slot,root,host])n.addEventListener('manual',watch);
    text.dispatchEvent(new Event('manual',{bubbles:true}));out['manual-'+manual]=seen;host.remove();
  }
  const multiHost=document.createElement('div');multiHost.id='outer-slot-host';document.body.append(multiHost);
  const outerRoot=multiHost.attachShadow({mode:'closed'}),outerSlot=document.createElement('slot');outerSlot.id='outer-slot';outerRoot.append(outerSlot);
  const middle=document.createElement('div');middle.id='inner-slot-host';multiHost.append(middle);
  const innerRoot=middle.attachShadow({mode:'closed'}),innerSlot=document.createElement('slot');innerSlot.id='inner-slot';innerRoot.append(innerSlot);
  const leaf=document.createElement('span');leaf.id='slotted-leaf';middle.append(leaf);
  const multi=[];for(const n of [leaf,innerSlot,innerRoot,middle,outerSlot,outerRoot,multiHost])n.addEventListener('multi',e=>multi.push([label(e.currentTarget),e.composedPath().map(label)]));
  leaf.dispatchEvent(new Event('multi',{bubbles:true}));out.nestedSlots=multi;multiHost.remove();
  const relatedTree=make('closed'),sibling=document.createElement('button');sibling.id='sibling';relatedTree.root.append(sibling);
  for(const related of [sibling,relatedTree.host,relatedTree.inner]){
    const seen=[],watch=e=>seen.push([label(e.currentTarget),label(e.target),e.relatedTarget?label(e.relatedTarget):null,e.composedPath().map(label)]);
    for(const n of [relatedTree.inner,relatedTree.root,relatedTree.host,document])n.addEventListener('related',watch);
    const event=new MouseEvent('related',{bubbles:true,composed:true,relatedTarget:related});relatedTree.inner.dispatchEvent(event);
    out['related-'+label(related)]=[seen,event.target?label(event.target):null,event.relatedTarget?label(event.relatedTarget):null];
    for(const n of [relatedTree.inner,relatedTree.root,relatedTree.host,document])n.removeEventListener('related',watch);
  }
  const suppressed=new MouseEvent('suppressed',{bubbles:true,composed:true,relatedTarget:relatedTree.inner});let suppressedCalls=0;
  relatedTree.host.addEventListener('suppressed',()=>suppressedCalls++);
  relatedTree.host.dispatchEvent(suppressed);
  out.suppressedRelated=[suppressedCalls,suppressed.target?label(suppressed.target):null,suppressed.relatedTarget?label(suppressed.relatedTarget):null,suppressed.composedPath().length];
  relatedTree.host.remove();
  const movedTree=make('closed'),moved=[];
  const moveClosed=e=>{movedTree.inner.remove();document.body.append(movedTree.inner);moved.push([label(e.target),e.composedPath().map(label)]);};
  document.addEventListener('move-closed',moveClosed,true);
  for(const n of [movedTree.inner,movedTree.root,movedTree.host])n.addEventListener('move-closed',e=>moved.push([label(e.target),e.composedPath().map(label)]));
  const movedEvent=new Event('move-closed',{bubbles:true,composed:true});movedTree.inner.dispatchEvent(movedEvent);
  out.movedClosed=[moved,label(movedEvent.target),movedEvent.composedPath().length];
  document.removeEventListener('move-closed',moveClosed,true);movedTree.host.remove();movedTree.inner.remove();
  const fragment=document.createDocumentFragment(),fragmentChild=document.createElement('div');fragmentChild.id='fragment-child';fragment.append(fragmentChild);
  fragment.addEventListener('fragment',e=>out.fragment=e.composedPath().map(label));fragmentChild.dispatchEvent(new Event('fragment',{bubbles:true}));
  let windowLoads=0,documentPath;
  const observeLoad=e=>{if(e.target===document)windowLoads++;};
  window.addEventListener('load',observeLoad,true);document.addEventListener('load',e=>documentPath=e.composedPath().map(label),{once:true});
  document.dispatchEvent(new Event('load',{bubbles:true}));window.removeEventListener('load',observeLoad,true);out.documentLoad=[windowLoads,documentPath];
  const standalone=new EventTarget(),reuse=new Event('reuse');let first,second,microtask;
  standalone.addEventListener('reuse',()=>{
    first=reuse.composedPath();first.length=0;second=reuse.composedPath();Promise.resolve().then(()=>microtask=reuse.composedPath().length);
  });standalone.dispatchEvent(reuse);await Promise.resolve();out.fresh=[first!==second,second[0]===standalone,second.length,microtask,reuse.composedPath().length];
  out.workers=[];
  for(const type of ['classic','module']){
    const source=`const c=new AbortController(),seen=[];let event;
      c.signal.onabort=e=>{event=e;const p=e.composedPath();seen.push(p.length,p[0]===c.signal,Object.getPrototypeOf(p)===Array.prototype);};
      c.abort();seen.push(event.composedPath().length);
      const target=new EventTarget(),own=new Event('own');target.addEventListener('own',e=>{const p=e.composedPath();seen.push(p.length,p[0]===target,Object.getPrototypeOf(p)===Array.prototype);});
      target.dispatchEvent(own);postMessage(seen);`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
    try{out.workers.push(await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(e.message);}));}
    finally{worker.terminate();URL.revokeObjectURL(url);}
  }
  return out;
}
