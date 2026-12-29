// Only a document participating in tool discovery needs to observe its forms.
// The live form controls (including external controls) remain authoritative.
import {clearCache,proxy} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {formControls} from '../happy-dom/form-association.js';
import {actuallyDisabled,optionDisabled} from '../happy-dom/form-disabled.js';
import {isEventDispatching} from '../happy-dom/event-state.js';
import {addAbortAlgorithm} from './abort-signal-state.js';
import {activeToolForms,activeToolButtons} from '../happy-dom/tool-form-state.js';

const attr=(el,name)=>el.getAttributeNS(null,name);
const optionsOf=select=>Array.from(select.options).filter(option=>!optionDisabled(option));
const fieldAttributes=['toolname','tooltitle','tooldescription','toolparamdescription','toolautosubmit',
  'name','type','id','form','multiple','value','disabled','readonly','required','min','max','step','pattern'];
function parameters(form){
  const fields=new Map(),buttons=[];
  for(const control of formControls(form,{includeImages:true})){
    if(actuallyDisabled(control))continue;
    const {localName:tag,type}=control;
    if((tag==='button'||tag==='input')&&(type==='submit'||type==='image')){
      buttons.push(control);
      continue;
    }
    if(!['input','textarea','select'].includes(tag)||control.readOnly||
       tag==='input'&&['button','reset','hidden','file','password'].includes(type))continue;
    const key=attr(control,'name');
    if(!key)continue;
    if(!fields.has(key))fields.set(key,[]);
    fields.get(key).push(control);
  }
  return {fields,buttons};
}
function schema(fields){
  const properties=Object.create(null),required=[];
  for(const [key,group] of fields){
    const el=group[0],{type}=el;
    let prop={type:'string'};
    if(type==='number'||type==='range'){
      prop.type='number';
      for(const [attrName,name] of [['min','minimum'],['max','maximum']]){
        const value=attr(el,attrName);
        if(value&&Number.isFinite(Number(value)))prop[name]=Number(value);
      }
      const step=attr(el,'step');
      if(step!=='any')prop.multipleOf=Number(step)>0?Number(step):1;
    }else if(type==='checkbox'&&group.length===1)prop.type='boolean';
    else if(type==='radio'||type==='checkbox'||el.localName==='select'){
      const options=el.localName==='select'?optionsOf(el):group;
      prop.enum=options.map(option=>option.value);
      if(type==='checkbox'||el.multiple)prop={type:'array',items:prop,uniqueItems:true};
    }else if(el.pattern)prop.pattern=el.pattern;
    const description=attr(el,'toolparamdescription');
    if(description)prop.description=description;
    properties[key]=prop;
    if(group.some(control=>control.required))required.push(key);
  }
  return JSON.stringify({type:'object',properties,required});
}

export function observeForms(owner,realm,validName,change){
  const document=realm.window.document;
  const registered=new Map(),rejected=new Map();
  const observer=new realm.window.MutationObserver(records=>sync(records));
  observer.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:fieldAttributes});
  function sync(records=observer.takeRecords(),initial=false){
    if(!owner.active()||!initial&&!records.length)return;
    const candidates=new Map();
    for(const form of document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml','form')){
      const name=attr(form,'toolname'),description=attr(form,'tooldescription');
      if(!name||!validName(name)||!description)continue;
      candidates.set(form,{name,description,title:(attr(form,'tooltitle')??'').toWellFormed(),
        autosubmit:form.hasAttributeNS(null,'toolautosubmit'),input:schema(parameters(form).fields)});
    }
    let changed=false;
    const abort=[];
    for(const [form,entry] of registered){
      const next=candidates.get(form);
      if(next&&next.name===entry.name){
        if(Object.keys(next).some(key=>next[key]!==entry[key])){
          Object.assign(entry,next);
          changed=true;
        }
        candidates.delete(form);
        continue;
      }
      if(owner.entries.get(entry.name)===entry)owner.entries.delete(entry.name);
      registered.delete(form);
      if(entry.pending)abort.push(entry.pending);
      changed=true;
    }
    for(const form of rejected.keys())if(!candidates.has(form))rejected.delete(form);
    for(const [form,info] of candidates){
      // A conflicting form retries on its next mutation. It never removes or
      // silently takes over the registration of a different form or script.
      if(rejected.get(form)===info.name&&!records.some(r=>form===(r.target[proxy]??r.target)||form.contains(r.target)))continue;
      if(owner.entries.has(info.name)){rejected.set(form,info.name);continue;}
      rejected.delete(form);
      const item={...info,form,owner,origins:new Set(),annotations:null,output:null};
      registered.set(form,item);
      owner.entries.set(info.name,item);
      changed=true;
    }
    for(const cancel of abort)cancel();
    if(changed&&!initial)change();
  }
  sync([],true);
  return {sync,dispose(){observer.disconnect();registered.clear();rejected.clear();}};
}

// Prepare an entire value set before firing any events, so a bad parameter
// cannot cause a partial update. Never accept file paths or populate secrets.
function currentValue(control){
  if(control.localName==='select')return Array.from(control.options,opt=>Number(opt.selected)).join('');
  if(control.type==='checkbox'||control.type==='radio')return control.checked;
  return control.value;
}
function assignments(fields,input){
  if(!input||Array.isArray(input)||typeof input!=='object')return;
  const actions=[];
  for(const [key,value] of Object.entries(input)){
    const group=fields.get(key);
    if(!group)return;
    const el=group[0],{type}=el;
    if(value===null||typeof value==='object'&&!Array.isArray(value))return;
    if(type==='checkbox'&&group.length===1){
      const val=String(value);
      if(Array.isArray(value)||!['true','false','1','0'].includes(val))return;
      actions.push([el,()=>{el.checked=val==='true'||val==='1';}]);
    }else if(el.localName==='select'||type==='radio'||type==='checkbox'){
      const multiple=el.multiple||type==='checkbox';
      if(!multiple&&Array.isArray(value))return;
      const array=Array.isArray(value)?value:[value];
      if(array.some(v=>typeof v==='object'))return;
      const selected=new Set(array.map(String));
      const options=el.localName==='select'?optionsOf(el):group;
      for(const wanted of selected)if(!options.some(option=>option.value===wanted))return;
      if(type==='radio'){
        const checked=group.find(control=>selected.has(control.value));
        actions.push([checked,()=>{checked.checked=true;}]);
      }else if(type==='checkbox'){
        for(const item of group)actions.push([item,()=>{item.checked=selected.has(item.value);}]);
      }else if(multiple){
        actions.push([el,()=>{for(const option of options)option.selected=selected.has(option.value);}]);
      }else actions.push([el,()=>{el.value=String(value);}]);
    }else{
      if(Array.isArray(value))return;
      actions.push([el,()=>{el.value=String(value);}]);
    }
  }
  return actions;
}

// Private completion values distinguish navigation, invalid parameters and
// application errors without passing author exceptions between realms.
export const invalidParameters=Symbol('invalid tool parameters');

export function formInvocation({realm,SubmitEvent,exception,typeError,scriptEvent}){
  const submissions=new WeakMap(),invoked=new WeakSet(),running=new WeakMap();
  function nativeEvent(self){
    const event=realm.unwrapEvent(self);
    if(!(event instanceof realm.window.SubmitEvent))throw typeError('Illegal invocation');
    return event;
  }
  Object.defineProperties(SubmitEvent.prototype,{
    agentInvoked:{enumerable:true,configurable:true,get(){return invoked.has(nativeEvent(this));}},
    respondWith:{configurable:true,enumerable:true,writable:true,value:function respondWith(result){
      const event=nativeEvent(this),state=submissions.get(event);
      if(!arguments.length)throw typeError('A response is required');
      if(!state||state.response||!event.defaultPrevented||!isEventDispatching(event)||scriptEvent(event))
        throw exception('InvalidStateError');
      state.response=Promise.resolve(result);
    }},
  });

  function run(item,input,signal,cancel){
    const {form,owner,autosubmit}=item;
    const {fields,buttons}=parameters(form);
    const actions=assignments(fields,input);
    if(!actions)throw invalidParameters;
    if(!form.isConnected||running.has(form))throw exception('OperationError');
    const {promise,resolve,reject}=Promise.withResolvers();
    const state={response:null,navigated:false};
    const {window}=realm;
    const nodeState=(node,set,enabled,pseudo)=>{
      node=node[proxy]??node;
      if(enabled)set.add(node);else set.delete(node);
      node[clearCache]();
      realm.hooks.touch(node,[pseudo]);
    };
    function activate(enabled){
      nodeState(form,activeToolForms,enabled,':tool-form-active');
      for(const button of buttons)nodeState(button,activeToolButtons,enabled,':tool-submit-active');
    }
    let pending=true,submitted=false;
    function cleanup(){
      if(!pending)return;
      pending=false;
      if(item.pending===cancel)item.pending=null;
      running.delete(form);
      form.removeEventListener('reset',reset,true);
      form.removeEventListener('submit',manual,true);
      unfollow();
      activate(false);
    }
    function reset(event){
      if(!submitted&&!scriptEvent(event))queueMicrotask(()=>{if(pending&&!event.defaultPrevented)cancel();});
    }
    function begin(event){
      submitted=true;
      item.pending=null;
      submissions.set(event,state);
      invoked.add(event);
    }
    function finish(event){
      submissions.delete(event);
      cleanup();
      if(state.response){
        state.response.then(value=>typeof value==='string'?value:JSON.stringify(value)??'').then(resolve,reject);
      }else if(!event.defaultPrevented||state.navigated)resolve(null);
      else reject(exception('OperationError'));
    }
    function manual(event){
      if(submitted||scriptEvent(event))return;
      begin(event);
      queueMicrotask(()=>{
        if(!event.submitter&&!form.isConnected){
          state.response?.catch(()=>{});
          cancel();
        }
        finish(event);
      });
    }
    const unfollow=addAbortAlgorithm(signal,()=>{cleanup();reject(exception('AbortError'));});
    running.set(form,state);
    item.pending=cancel;
    form.addEventListener('reset',reset,true);
    try{
      activate(true);
      const live=()=>pending&&owner.active()&&form.isConnected&&form.ownerDocument===window.document;
      for(const [control,assign] of actions){
        if(!live()||control.form!==form){cancel();return promise;}
        const previous=currentValue(control);
        assign();
        if(previous===currentValue(control))continue;
        for(const type of ['input','change']){
          const event=new window.Event(type,{bubbles:true,composed:type==='input'});
          realm.markTrusted(event);
          control.dispatchEvent(event);
          if(!live()){cancel();return promise;}
        }
      }
      if(!autosubmit){
        if(!buttons.length)throw exception('OperationError');
        form.addEventListener('submit',manual,true);
        buttons[0]?.focus();
      }
      if(!live()){cancel();return promise;}
      owner.event('toolactivated',item.name);
      if(!live()){cancel();return promise;}
      if(autosubmit){
        const submitter=buttons[0]??null;
        if(!form.noValidate&&!submitter?.formNoValidate&&!form.checkValidity())throw exception('OperationError');
        if(!live()){cancel();return promise;}
        const event=new window.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter});
        begin(event);
        realm.markTrusted(event);
        form.dispatchEvent(event);
        if(!event.defaultPrevented&&live())realm.hooks.submitForm?.(form,submitter);
        finish(event);
      }
    }catch(error){cleanup();reject(error);}
    return promise;
  }
  return {run,submitting(form){
    const state=running.get(form);
    if(state)state.navigated=true;
  }};
}
