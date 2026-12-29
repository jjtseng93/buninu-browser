// Test-runner transport only: never imported by the shipping browser.
// Keyboard, mouse and wheel actions enter the same trusted input path as CDP/terminal frontends.
export const keyboardActionPath = '/__buninu_wpt__/key-actions';
const specials = new Map([
  ['\uE003',['Backspace','Backspace']], ['\uE004',['Tab','Tab']],
  ['\uE006',['Enter','Enter']], ['\uE007',['Enter','NumpadEnter']], ['\uE008',['Shift','ShiftLeft',8]],
  ['\uE009',['Control','ControlLeft',2]], ['\uE00A',['Alt','AltLeft',1]],
  ['\uE00C',['Escape','Escape']], ['\uE00D',[' ','Space']],
  ['\uE00E',['PageUp','PageUp']], ['\uE00F',['PageDown','PageDown']],
  ['\uE010',['End','End']], ['\uE011',['Home','Home']],
  ['\uE012',['ArrowLeft','ArrowLeft']], ['\uE013',['ArrowUp','ArrowUp']],
  ['\uE014',['ArrowRight','ArrowRight']], ['\uE015',['ArrowDown','ArrowDown']],
  ['\uE016',['Insert','Insert']], ['\uE017',['Delete','Delete']],
  ['\uE03D',['Meta','MetaLeft',4]],
  ['\uE050',['Shift','ShiftRight',8]], ['\uE051',['Control','ControlRight',2]],
  ['\uE052',['Alt','AltRight',1]], ['\uE053',['Meta','MetaRight',4]],
]);
const asciiCodes = new Map([
  [' ','Space'], ['`','Backquote'], ['~','Backquote'], ['-','Minus'], ['_','Minus'],
  ['=','Equal'], ['+','Equal'], ['[','BracketLeft'], ['{','BracketLeft'],
  [']','BracketRight'], ['}','BracketRight'], ['\\','Backslash'], ['|','Backslash'],
  [';','Semicolon'], [':','Semicolon'], ["'",'Quote'], ['"','Quote'],
  [',','Comma'], ['<','Comma'], ['.','Period'], ['>','Period'], ['/','Slash'], ['?','Slash'],
  ...[...')!@#$%^&*('].map((key,index)=>[key,'Digit'+index]),
]);
function keyDescriptor(value) {
  if (typeof value !== 'string' || [...value].length !== 1)
    throw new Error('action_sequence: only single-codepoint keys are supported');
  if (specials.has(value)) return specials.get(value);
  const point=value.codePointAt(0);
  if (point < 32 || point === 127 || point >= 0xE000 && point <= 0xF8FF)
    throw new Error('action_sequence: unsupported WebDriver key '+point.toString(16));
  return [value, /^[a-z]$/i.test(value) ? 'Key'+value.toUpperCase()
    : /^[0-9]$/.test(value) ? 'Digit'+value : asciiCodes.get(value) ?? '', 0];
}

const pointerProperties = ['width','height','pressure','tangentialPressure','tiltX','tiltY','twist','altitudeAngle','azimuthAngle'];
function pointerAction(source,action) {
  const type = action?.type;
  const properties={};
  for(const key of pointerProperties){
    const value=action?.[key];
    if(value===undefined)continue;
    const range={pressure:[0,1],tangentialPressure:[-1,1],tiltX:[-90,90],tiltY:[-90,90],
      twist:[0,359],altitudeAngle:[0,Math.PI/2],azimuthAngle:[0,2*Math.PI]}[key]??[0,Infinity];
    if(!Number.isFinite(value)||value<range[0]||value>range[1]||
        (['tiltX','tiltY','twist'].includes(key)&&!Number.isInteger(value)))
      throw new Error('action_sequence: invalid pointer property');
    properties[key]=value;
  }
  if (source.type==='pointer' && (type==='pointerDown'||type==='pointerUp')) {
    if (![0,1,2].includes(action.button)) throw new Error('action_sequence: unsupported mouse button');
    return {type,button:action.button,properties};
  }
  const wheel=source.type==='wheel';
  if (type!==(wheel?'scroll':'pointerMove')) throw new Error('action_sequence: unsupported pointer action');
  const {origin='viewport',duration=0,x,y,deltaX,deltaY}=action;
  if (!Number.isFinite(x)||!Number.isFinite(y)||!Number.isSafeInteger(duration)||duration<0 ||
      (origin!=='viewport' && (wheel || origin!=='pointer')) ||
      (wheel && (!Number.isFinite(deltaX)||!Number.isFinite(deltaY))))
    throw new Error('action_sequence: invalid pointer coordinates or duration');
  return {type,origin,duration,x,y,deltaX,deltaY,properties};
}

// Run the same input methods as the front end. A duration moves through
// intermediate hit tests so a drag can cross several independent targets.
async function motion(input,state,action,modifiers,sleep) {
  const {x,y,duration,origin}=action;
  const wheel=action.type==='scroll';
  const startX=wheel?0:state.x, startY=wheel?0:state.y;
  const endX=wheel?action.deltaX:origin==='pointer'?startX+x:x;
  const endY=wheel?action.deltaY:origin==='pointer'?startY+y:y;
  const began=performance.now();
  let dx=0,dy=0;
  const steps=Math.max(1,Math.min(120,Math.ceil(duration/16)));
  for(let i=1;i<=steps;i++) {
    const wait=duration*i/steps-(performance.now()-began);
    if(wait>0)await sleep(wait);
    const nextX=startX+(endX-startX)*i/steps, nextY=startY+(endY-startY)*i/steps;
    if(wheel) {
      await input.scroll(nextX-dx,nextY-dy,{x,y},{modifiers});
      dx=nextX;dy=nextY;
    } else {
      await input.move(nextX,nextY,{modifiers,...state.options,...action.properties});
      state.x=nextX;state.y=nextY;
    }
  }
}

export function createKeyboardActionDriver(press, sleep=ms=>Bun.sleep(ms), input=null) {
  const sources=new Map();
  // The browser has a single physical mouse. A new Actions builder may
  // assign it another source id between a press and the matching release.
  let nextPointer=2;
  const mouseState={type:'pointer',pressed:new Map(),x:0,y:0};
  let tail=Promise.resolve();
  function validate(actions) {
    if (!Array.isArray(actions)) throw new Error('action_sequence: expected an array');
    const ids=new Set();
    let mouse=false;
    return actions.map(source=>{
      if (!source || !['key','none'].includes(source.type) && !(input && ['pointer','wheel'].includes(source.type)) || typeof source.id !== 'string'
        || ids.has(source.id) || !Array.isArray(source.actions))
        throw new Error('action_sequence: unsupported or duplicate input source');
      const pointerType=source.parameters?.pointerType??'mouse';
      if(source.type==='pointer'){
        if(!['mouse','pen','touch'].includes(pointerType)||mouse&&pointerType==='mouse')
          throw new Error('action_sequence: invalid pointer type or duplicate mouse');
        if(pointerType==='mouse')mouse=true;
        // An Actions builder may reuse an idle device name. Do not let
        // a replacement steal a pressed button or an active contact.
        const previous=sources.get(source.id);
        if(previous?.pressed.size&&(previous.options?.pointerType??'mouse')!==pointerType)
          throw new Error('action_sequence: pointer type changed');
      }
      ids.add(source.id);
      if (sources.has(source.id) && sources.get(source.id).type !== source.type)
        throw new Error('action_sequence: input source type changed');
      return {id:source.id,type:source.type,pointerType,actions:source.actions.map(action=>{
        if (action?.type === 'pause') {
          const duration=action.duration ?? 0;
          if (!Number.isSafeInteger(duration) || duration < 0)
            throw new Error('action_sequence: invalid pause duration');
          return {type:'pause',duration};
        }
        if (source.type==='pointer' || source.type==='wheel') return pointerAction(source,action);
        if (source.type !== 'key' || !['keyDown','keyUp'].includes(action?.type))
          throw new Error('action_sequence: unsupported action');
        return {type:action.type,key:keyDescriptor(action.value)};
      })};
    });
  }
  async function execute(actions) {
    // Validate the entire payload before sending any input or mutating state.
    const plan=validate(actions);
    for (const source of plan) if (!sources.has(source.id) || source.type==='pointer'&&
        (sources.get(source.id).options?.pointerType??'mouse')!==source.pointerType)
      sources.set(source.id,source.type!=='pointer'?{type:source.type,pressed:new Map()}:
        source.pointerType==='mouse'?mouseState:{type:'pointer',pressed:new Map(),x:0,y:0,
          options:{pointerType:source.pointerType,pointerId:nextPointer++}});
    const modifiers=()=>{
      let mask=0;
      for (const source of sources.values()) for (const bit of source.pressed.values()) mask|=bit;
      return mask;
    };
    const ticks=Math.max(0,...plan.map(source=>source.actions.length));
    for(let index=0;index<ticks;index++) {
      let duration=0;
      const began=performance.now();
      for(const source of plan) {
        const action=source.actions[index];
        if (!action) continue;
        if (action.type === 'pause') {duration=Math.max(duration,action.duration);continue;}
        const state=sources.get(source.id), pressed=state.pressed;
        if (action.type==='pointerMove'||action.type==='scroll') {
          await motion(input,state,action,modifiers(),sleep);
          continue;
        }
        if (action.type==='pointerDown'||action.type==='pointerUp') {
          const down=action.type==='pointerDown';
          if (pressed.has(action.button)===down) continue;
          if(down)pressed.set(action.button,0);else pressed.delete(action.button);
          await input.click(state.x,state.y,{phase:down?'down':'up',button:action.button,modifiers:modifiers(),...state.options,...action.properties});
          continue;
        }
        const [key,code,bit=0]=action.key, down=action.type==='keyDown',repeat=pressed.has(key);
        if (!down && !repeat) continue;
        if (down) pressed.set(key,bit); else pressed.delete(key);
        await press(key,{eventType:down?'keydown':'keyup',code,modifiers:modifiers(),repeat:down&&repeat});
      }
      const remaining=duration-(performance.now()-began);
      if (remaining>0) await sleep(remaining);
    }
  }
  return actions=>{
    const operation=tail.then(()=>execute(actions));
    tail=operation.catch(()=>{});
    return operation;
  };
}

// Executed in the test document, where the WebDriver element references
// exist. Only normalised input data is sent to the test controller.
function installInputDriver(path) {
  const internal=globalThis.test_driver_internal;
  if(!internal)return;
  const {action_sequence,click,send_keys,set_permission,delete_all_cookies}=internal;
  const send=actions=>fetch(path,{method:'POST',body:JSON.stringify(actions)})
    .then(response=>response.json()).then(({result,error})=>{if(error)throw new Error(error);return result;});
  // Window commands operate on the browser's actual top-level viewport.
  // An auxiliary document can issue them without scripting its opener.
  for(const name of ['minimize_window','get_window_rect','set_window_rect']){
    const unsupported=internal[name];
    internal[name]=function(...args){
      const set=name==='set_window_rect',context=args[set?1:0];
      if(context!=null&&context!==globalThis)return unsupported.apply(this,args);
      return send({command:'window',action:name,rect:set?args[0]:undefined,href:location.href});
    };
  }
  // Resolve a WebDriver reference without adding observable ids or attributes.
  const elementReference=element=>{
    if(!element?.isConnected||element.ownerDocument!==document)throw Error('Stale element reference');
    const path=[];
    for(let node=element;node!==document;){
      if(node.parentNode){
        path.push(Array.prototype.indexOf.call(node.parentNode.children,node));
        node=node.parentNode;
      }else if(node.host){path.push(-1);node=node.host}
      else throw Error('Stale element reference');
    }
    return {path:path.reverse()};
  };
  const accessibility=async(target,property)=>{
    const response=await fetch(path,{method:'POST',body:JSON.stringify({
      command:'accessibility',href:location.href,target,property,
    })});
    const {result,error}=await response.json();
    if(error)throw Error(error);
    return result;
  };
  internal.get_computed_role=async element=>accessibility(elementReference(element),'role');
  internal.get_computed_label=async element=>accessibility(elementReference(element),'label');
  internal.get_accessibility_properties_for_element=async element=>accessibility(elementReference(element));
  internal.get_accessibility_properties_for_accessibility_node=async accessibilityId=>accessibility({accessibilityId});
  // A reference obtained through a same-origin frame belongs to that
  // viewport. Route the pointer through each embedding box so real hit
  // testing, clipping, focus and activation still happen in the browser.
  function toTopPoint(element, x, y) {
    if (globalThis !== globalThis.top) return null;
    let owner = element?.ownerDocument;
    while (owner && owner !== document) {
      const frame = owner.defaultView?.frameElement;
      if (!frame || !frame.isConnected || frame.contentDocument !== owner) return null;
      const rect = frame.getBoundingClientRect();
      const style = frame.ownerDocument.defaultView.getComputedStyle(frame);
      const sx = rect.width / frame.offsetWidth, sy = rect.height / frame.offsetHeight;
      if (!sx || !sy) return null;
      x = rect.left + (frame.clientLeft + (parseFloat(style.paddingLeft)||0) + x) * sx;
      y = rect.top + (frame.clientTop + (parseFloat(style.paddingTop)||0) + y) * sy;
      owner = frame.ownerDocument;
    }
    return owner === document ? {x,y} : null;
  }
  for(const name of ['get_all_cookies','get_named_cookie']){
    const unsupported=internal[name];
    const named=name==='get_named_cookie';
    internal[name]=function(...args){
      const context=args[named?1:0];
      if(context!=null&&context!==globalThis)return unsupported.apply(this,args);
      return send({command:'get-cookies',href:location.href,name:named?String(args[0]):undefined});
    };
  }
  internal.delete_all_cookies=function(context=null){
    if(context!==null&&context!==globalThis)return delete_all_cookies.apply(this,arguments);
    return send({command:'delete-cookies',href:location.href});
  };
  internal.set_permission=function({descriptor,state},context=null){
    if((context!==null && context!==globalThis) || !['storage-access','persistent-storage','fullscreen','window-management','camera','microphone'].includes(descriptor?.name)
      || (descriptor?.name === 'fullscreen' && !descriptor.allowWithoutGesture))
      return set_permission.apply(this,arguments);
    return send({command:'permission',href:location.href,name:descriptor.name,state});
  };
  let pending=Promise.resolve();
  internal.action_sequence=function(actions,context=null){
    if(globalThis!==globalThis.top || (context!==null && context!==globalThis))
      return action_sequence.apply(this,arguments);
    // Resolve element origins at the start of their tick. A prior action
    // may reveal, move or remove a later target. Split every source at the
    // same tick so pauses, held buttons and modifiers stay synchronized.
    const ticks=new Set([0]);
    for(const source of actions) {
      for(let i=0;i<source.actions.length;i++) {
        const element=source.actions[i].origin;
        if(!element || typeof element==='string')continue;
        if (!element.ownerDocument?.defaultView) return action_sequence.apply(this,arguments);
        ticks.add(i);
      }
    }
    const offsets=[...ticks].sort((a,b)=>a-b);
    const run=async()=>{
      for(let i=0;i<offsets.length;i++){
        const sources=[];
        for(const source of actions) {
          const entries=source.actions.slice(offsets[i],offsets[i+1]);
          const item=entries[0],element=item?.origin;
          if(element && typeof element!=='string'){
            const view=element.ownerDocument?.defaultView;
            const rect=element.getClientRects()[0];
            if(!view||!rect||!element.isConnected)throw new Error('element not interactable');
            const x=Math.floor((Math.max(0,rect.left)+Math.min(view.innerWidth,rect.right))/2);
            const y=Math.floor((Math.max(0,rect.top)+Math.min(view.innerHeight,rect.bottom))/2);
            const point=toTopPoint(element,x+item.x,y+item.y);
            if(!point) {
              if(i===0)return action_sequence.apply(this,arguments);
              throw new Error('element not interactable');
            }
            entries[0]={...item,origin:'viewport',...point};
          }
          sources.push({...source,actions:entries});
        }
        await send(sources);
      }
    };
    const result=pending.then(run);
    pending=result.catch(()=>{});
    return result;
  };
  internal.click=function(element,point) {
    if(element?.ownerDocument===document && (globalThis!==globalThis.top || globalThis.opener))
      return send({command:'document-click',href:location.href,x:point.x,y:point.y});
    point = toTopPoint(element,point.x,point.y);
    if(!point)return click.apply(this,arguments);
    return send([{type:'pointer',id:'webdriver-click',actions:[
      {type:'pointerMove',x:point.x,y:point.y},{type:'pointerDown',button:0},{type:'pointerUp',button:0},
    ]}]);
  };
  internal.send_keys=function(element,keys) {
    const owner=element?.ownerDocument;
    if(!owner?.defaultView||!element.isConnected)return send_keys.apply(this,arguments);
    // Key events enter through the focused frame. Walk the same-origin
    // embedding chain, refusing stale documents and unrelated windows.
    for(let doc=owner;doc.defaultView!==globalThis.top;){
      const frame=doc.defaultView?.frameElement;
      if(!frame?.isConnected||frame.contentDocument!==doc)return send_keys.apply(this,arguments);
      doc=frame.ownerDocument;
    }
    if(element.localName==='input' && element.type==='file'){
      if(owner.defaultView!==globalThis.top)return send_keys.apply(this,arguments);
      const index=Array.from(document.querySelectorAll('input')).indexOf(element);
      const paths=String(keys).split('\n');
      if(index<0 || !element.multiple && paths.length>1)return Promise.reject(new Error('Invalid file selection'));
      return send({command:'files',index,paths});
    }
    // Element Send Keys targets the requested element, unlike key actions.
    // ChromeDriver blurs the previous active element even when the root or
    // body accepts keys on behalf of the viewport without itself taking focus.
    if(owner.defaultView!==globalThis.top)owner.defaultView.focus();
    if(element===owner.documentElement || element===owner.body) {
      const previous=owner.activeElement;
      if(previous!==element)previous?.blur();
      if(element.hasAttribute('tabindex')||element.isContentEditable)element.focus({preventScroll:true});
    } else if(owner.activeElement!==element) {
      element.focus({preventScroll:true});
      if(owner.activeElement!==element && !element.isContentEditable)
        return Promise.reject(new Error('element not keyboard-interactable'));
      if(typeof element.selectionStart==='number' && element.selectionStart===element.selectionEnd)
        element.setSelectionRange(element.value.length,element.value.length);
    }
    const actions=[], held=new Set();
    function release() {
      for (const value of [...held].reverse())actions.push({type:'keyUp',value});
      held.clear();
    }
    for(const value of keys) {
      if(value==='\uE000'){release();continue;}
      if(['\uE008','\uE009','\uE00A','\uE03D'].includes(value)) {
        if(held.delete(value))actions.push({type:'keyUp',value});
        else {held.add(value);actions.push({type:'keyDown',value});}
      } else {
        actions.push({type:'keyDown',value},{type:'keyUp',value});
      }
    }
    release();
    return send([{type:'key',id:'webdriver-send-keys',actions}]);
  };
}
export const keyboardDriverScript = ';('+installInputDriver.toString()+')('+JSON.stringify(keyboardActionPath)+');';
