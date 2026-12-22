import {encodingString} from './encoding-string.js';
import {uncloneableFacade} from './uncloneable.js';

// Headless notifications cannot present a prompt or an OS surface. The
// constructor still validates its options and serializes data for storage
// synchronously before permission is checked in a later task.
export function notificationInterface({global,baseURL,targets,Event,queueTask,clone,worker=false,service=false}) {
  const records=new WeakMap();
  const invalid=message=>new (global().TypeError)(message);
  const string=value=>encodingString(value,(_name,message)=>invalid(message));
  const resource=value=>{
    if(value===undefined)return '';
    const href=string(value);
    try{return new URL(href,baseURL()).href}catch{return ''}
  };
  const state=value=>{
    const data=records.get(value);
    if(!data)throw invalid('Illegal invocation');
    return data;
  };
  class Notification extends targets.EventTarget {
    constructor(title,options={}){
      super();
      if(service||!arguments.length)throw invalid('Notification requires a title and a non-service-worker context');
      title=string(title);
      if(options!=null&&typeof options!=='object'&&typeof options!=='function')throw invalid('Expected a dictionary');
      options??={};
      const actions=Array.from(options.actions??[]);
      const badge=resource(options.badge),body=string(options.body??''),value=options.data;
      const dir=string(options.dir??'auto'),icon=resource(options.icon),image=resource(options.image);
      const lang=string(options.lang??''),navigate=resource(options.navigate);
      const renotify=!!options.renotify,requireInteraction=!!options.requireInteraction,silent=options.silent;
      const tag=string(options.tag??''),timestamp=Number(options.timestamp??Date.now()),vibrate=options.vibrate;
      if(!['auto','ltr','rtl'].includes(dir)||actions.length||renotify&&!tag||silent&&vibrate!==undefined)
        throw invalid('Invalid notification options');
      const data=value===undefined?null:clone(value);
      records.set(this,{title,badge,body,dir,icon,image,lang,navigate,renotify,requireInteraction,tag,timestamp,
        silent:silent==null?null:!!silent,data,actions:Object.freeze(new (global().Array)()),closed:false});
      uncloneableFacade(this);
      queueTask(()=>{
        if(!state(this).closed)targets.dispatchTaskEvent(this,new Event('error'));
      });
    }
    static get permission(){return global().isSecureContext?'default':'denied'}
    static get maxActions(){return 0}
    close(){state(this).closed=true}
  }
  if(!worker)Object.defineProperty(Notification,'requestPermission',{
    configurable:true,enumerable:true,writable:true,value:{requestPermission(callback=undefined){
      return new (global().Promise)((resolve,reject)=>{
        if(callback!==undefined&&typeof callback!=='function'){reject(invalid('Invalid callback'));return}
        queueTask(()=>{
          const permission=Notification.permission;
          resolve(permission);
          callback?.(permission);
        });
      });
    }}.requestPermission,
  });
  for(const name of ['title','dir','lang','body','navigate','tag','image','icon','badge','timestamp','renotify',
    'silent','requireInteraction','data','actions']){
    const get=Object.getOwnPropertyDescriptor({get [name](){return state(this)[name]}},name).get;
    Object.defineProperty(Notification.prototype,name,{configurable:true,enumerable:true,get});
  }
  Object.defineProperty(Notification.prototype,Symbol.toStringTag,{value:'Notification',configurable:true});
  for(const type of ['click','show','error','close'])targets.defineHandler(Notification.prototype,type);
  return Notification;
}
