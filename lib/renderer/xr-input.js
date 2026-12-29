import {indexedElement} from './indexed-element.js';

// The simulated device holds physical state. Sessions own separate wrappers,
// keep their source list live, and sample changes at frame boundaries.
export function xrInput(api,spaces,{Event,fire,affected,arm}){
  const {token,check,typeError,DOMException,freeze,attributes,sessions,geometry}=api;
  const {fromDevice}=geometry;
  const controllers=new WeakMap(),sources=new WeakMap(),lists=new WeakMap();
  const inputEvents=new WeakMap(),changes=new WeakMap(),pads=new WeakMap(),buttons=new WeakMap();
  const illegal=()=>{throw typeError('Illegal constructor');};
  class XRInputSourceArray {
    constructor(key){if(key!==token)illegal();}
    get length(){return check(lists,this).length;}
  }
  function list(){
    const values=[];
    const result=indexedElement(new XRInputSourceArray(token),{length:()=>values.length,get:i=>values[i]});
    lists.set(result,values);
    return result;
  }
  class XRInputSource {
    constructor(key){if(key!==token)illegal();}
  }
  attributes(XRInputSource,sources,['handedness','targetRayMode','targetRaySpace','gripSpace',
    'profiles','gamepad','skipRendering']);
  class XRInputSourcesChangeEvent extends Event {
    constructor(type,init){
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const session=init?.session;
      check(sessions,session);
      function sequence(values){
        if(!values?.[Symbol.iterator])throw typeError('Expected input sources');
        return freeze(Array.from(values,item=>{check(sources,item);return item;}));
      }
      changes.set(this,{session,added:sequence(init.added),removed:sequence(init.removed)});
    }
  }
  attributes(XRInputSourcesChangeEvent,changes,['session','added','removed']);
  class XRInputSourceEvent extends Event {
    constructor(type,init){
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const inputSource=init?.inputSource,frame=init?.frame;
      check(sources,inputSource);
      spaces.checkFrame(frame);
      inputEvents.set(this,{inputSource,frame});
    }
  }
  attributes(XRInputSourceEvent,inputEvents,['frame','inputSource']);

  class Gamepad {
    constructor(key){if(key!==token)illegal();}
  }
  class GamepadButton {
    constructor(key){if(key!==token)illegal();}
  }
  attributes(Gamepad,pads,['id','index','mapping','connected','axes','buttons','timestamp']);
  attributes(GamepadButton,buttons,['pressed','touched','value']);
  const slots=['trigger','grip','touchpad','thumbstick','optional-button','optional-button-2'];
  function button(info){
    const type=String(info.buttonType);
    if(!slots.includes(type))throw typeError('Invalid button type');
    const pressed=!!info.pressed,touched=!!info.touched||pressed;
    const value=+(info.pressedValue??info.value??+pressed),x=+(info.xValue??0),y=+(info.yValue??0);
    if(![value,x,y].every(Number.isFinite)||value<0||value>1||Math.abs(x)>1||Math.abs(y)>1)
      throw typeError('Invalid button value');
    return {type,pressed,touched,value,x,y};
  }
  function buttonMap(values){
    return new Map(Array.from(values,value=>{const item=button(value);return [item.type,item];}));
  }
  function createPad(input){
    if(!input.buttons.size)return null;
    const pad=new Gamepad(token);
    const count=1+Math.max(...[...input.buttons.keys()].map(k=>slots.indexOf(k)));
    const controls=Array.from({length:count},()=>new GamepadButton(token));
    pads.set(pad,{id:'',index:-1,connected:true,mapping:'xr-standard',controls,buttons:freeze(controls.slice())});
    return pad;
  }
  function samplePad(pad,input,time){
    const state=pads.get(pad);
    if(!state||state.version===input.version)return;
    state.timestamp=time;
    state.version=input.version;
    const axes=[];
    state.controls.forEach((control,i)=>{
      const item=input.buttons.get(slots[i]);
      const pressed=i===0?input.selecting:!!item?.pressed;
      buttons.set(control,{pressed,touched:pressed||!!item?.touched,value:item?.value??+pressed});
      if(i===2||i===3)axes.push(item?.x??0,item?.y??0);
    });
    state.axes=freeze(axes);
  }
  function notify(input,...actions){
    input.version++;
    for(const state of affected(input.device)){
      if(!state.immersive)continue;
      for(const action of actions)state.actions.push({input,action});
      state.inputsPending=true;
      arm(state);
    }
  }
  function field(value,allowed){
    if(!allowed.includes(value))throw typeError('Invalid input source property');
    return value;
  }
  const hand=value=>field(value,['none','left','right']);
  const ray=value=>field(value,['tracked-pointer','screen','gaze','transient-pointer']);
  function replace(controller,key,value){
    const input=check(controllers,controller);
    if(input[key]===value)return;
    input[key]=value;
    input.generation++;
    notify(input);
  }
  function select(controller,down){
    const input=check(controllers,controller);
    if(input.selecting===down)return;
    input.selecting=down;
    notify(input,down?'selectstart':'select');
  }
  class FakeXRInputController {
    constructor(key){if(key!==token)illegal();}
    setHandedness(value){replace(this,'handedness',hand(value));}
    setTargetRayMode(value){replace(this,'targetRayMode',ray(value));}
    setProfiles(values){replace(this,'profiles',Array.from(values,String));}
    setPointerOrigin(value,emulatedPosition=false){
      const input=check(controllers,this);
      input.pointer=fromDevice(value);
      input.pointerEmulated=!!emulatedPosition;
      notify(input);
    }
    setGripOrigin(value,emulatedPosition=false){
      const input=check(controllers,this);
      input.grip=fromDevice(value);
      input.gripEmulated=!!emulatedPosition;
      notify(input);
    }
    clearGripOrigin(){this.setGripOrigin(null);}
    setSupportedButtons(values){replace(this,'buttons',buttonMap(values));}
    updateButtonState(value){
      const input=check(controllers,this),item=button(value),old=input.buttons.get(item.type);
      if(!old)throw new DOMException('Button unavailable','InvalidStateError');
      input.buttons.set(item.type,item);
      if(item.type==='grip'&&old.pressed!==item.pressed)notify(input,item.pressed?'squeezestart':'squeeze');
      else if(item.type==='trigger'&&old.pressed!==item.pressed)select(this,item.pressed);
      else notify(input);
    }
    startSelection(){select(this,true);}
    endSelection(){select(this,false);}
    simulateSelect(){select(this,true);select(this,false);}
    disconnect(){
      const input=check(controllers,this);
      if(input.device.inputs.delete(input))notify(input);
    }
    reconnect(){
      const input=check(controllers,this);
      if(!input.device.inputs.has(input)){input.device.inputs.add(input);notify(input);}
    }
  }
  function connect(device,init){
    const result=new FakeXRInputController(token);
    const input={device,version:0,generation:0,handedness:hand(init.handedness),targetRayMode:ray(init.targetRayMode),
      profiles:Array.from(init.profiles??[],String),pointer:fromDevice(init.pointerOrigin),grip:fromDevice(init.gripOrigin),
      pointerEmulated:!!init.emulatedPosition,gripEmulated:!!init.emulatedPosition,
      buttons:buttonMap(init.supportedButtons??[]),selecting:false};
    controllers.set(result,input);
    device.inputs.add(input);
    notify(input);
    if(init.selectionClicked)result.simulateSelect();
    else if(init.selectionStarted)result.startSelection();
    return result;
  }
  function deviceSource(state,input){
    const source=new XRInputSource(token);
    const data={generation:input.generation,source,handedness:input.handedness,targetRayMode:input.targetRayMode,
      profiles:freeze(input.profiles.slice()),skipRendering:false,gamepad:createPad(input),held:new Set()};
    function space(name){
      const obj=spaces.newSpace(state,()=>data[name]);
      spaces.typeOf(obj).emulated=()=>data[name+'Emulated'];
      return obj;
    }
    data.targetRaySpace=space('pointer');
    data.gripSpace=data.targetRayMode==='tracked-pointer'?space('grip'):null;
    sources.set(source,data);
    return data;
  }
  function emit(state,source,action,time){
    const {frame,apiFrame}=spaces.makeFrame(state,time,false);
    try{fire(state.session,new XRInputSourceEvent(action,{frame:apiFrame,inputSource:source}));}
    finally{frame.active=false;}
  }
  function detach(state,record,time){
    for(const name of record.held){
      record.held.delete(name);
      emit(state,record.source,name+'end',time);
    }
    record.pointer=record.grip=null;
    if(record.gamepad)pads.get(record.gamepad).connected=false;
  }
  function sample(state,time){
    const actions=state.actions.splice(0);
    const current=state.inputs,removed=[],added=[];
    state.inputsPending=false;
    for(const [input,record] of current){
      if(!state.device.inputs.has(input)||record.generation!==input.generation){
        current.delete(input);
        removed.push(record.source);
        detach(state,record,time);
        if(state.ended)return;
      }
    }
    const values=lists.get(state.inputSources);
    values.length=0;
    for(const input of state.device.inputs){
      let record=current.get(input);
      if(!record){
        record=deviceSource(state,input);
        current.set(input,record);
        added.push(record.source);
      }
      values.push(record.source);
      record.grip=input.grip;
      record.pointer=input.pointer;
      record.gripEmulated=input.gripEmulated;
      record.pointerEmulated=input.pointerEmulated;
      samplePad(record.gamepad,input,time);
    }
    if(added.length||removed.length){
      const tracked=lists.get(state.trackedSources);
      tracked.length=0;
      for(const value of values)tracked.push(value);
      fire(state.session,new XRInputSourcesChangeEvent('inputsourceschange',{session:state.session,added,removed}));
    }
    for(const {input,action} of actions){
      if(state.ended)break;
      const record=current.get(input);
      if(!record)continue;
      if(action.endsWith('start')){
        record.held.add(action.slice(0,-5));
        emit(state,record.source,action,time);
      }else if(record.held.has(action)){
        emit(state,record.source,action,time);
        if(record.held.delete(action))emit(state,record.source,action+'end',time);
      }
    }
  }
  function dispose(s){
    for(const record of s.inputs.values())detach(s,record,s.timestamp??0);
    s.inputs.clear();
    s.actions.length=0;
    lists.get(s.inputSources).length=lists.get(s.trackedSources).length=0;
  }
  function initialize(global){
    for(const name of ['keys','entries','values','forEach',Symbol.iterator])
      Object.defineProperty(XRInputSourceArray.prototype,name,{value:global.Array.prototype[name],
        writable:true,configurable:true,enumerable:typeof name==='string'});
  }
  return {list,connect,sample,dispose,initialize,
    interfaces:{XRInputSourceArray,XRInputSource,XRInputSourcesChangeEvent,XRInputSourceEvent,
      FakeXRInputController,Gamepad,GamepadButton}};
}
