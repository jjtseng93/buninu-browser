import {createPortTransport} from './port-transport.js';
import {discardPortTransfers} from './messaging.js';
import {permissionSource} from './permission-state.js';
import {createMicrophoneInput} from './microphone.js';

const uuid=crypto.randomUUID.bind(crypto);
const later=globalThis.setImmediate??globalThis.setTimeout;

// Renderer-local handles have no direct access to a remote global. One
// transport per pair keeps transferred ports separate from other windows.
export function createContextChannel(send){
  const remotes=new Map();
  const permissions=permissionSource();
  let generation,info,self,parent,opener,activeRealm,closed=false,microphone;
  function transmit(packet){
    if(!info)return false;
    try{send({type:'context',generation,...packet});return true}catch{return false}
  }
  function retire(entry){
    if(entry.closed)return;
    entry.closed=true;
    entry.loads?.clear();
    entry.idles?.clear();
    remotes.delete(entry.id);
    entry.transport?.close();
    entry.finish?.();
  }
  function closePopup(){
    if(!info?.popup||closed)return;
    closed=true;
    const epoch=generation;
    // Let the current task finish first. A pagehide or visibilitychange
    // listener can post a final message while its opener is still connected.
    later(()=>{
      if(epoch!==generation)return;
      const realm=activeRealm?.();
      try{
        realm?.beforeUnload();
        realm?.hideDocument();
      }finally{
        later(()=>{if(generation===epoch)transmit({op:'close-self'})});
      }
    });
  }
  function pipe(entry){
    if(!entry.transport){
      const transport=entry.transport=createPortTransport((slot,bytes,modules)=>transmit({
        op:'packet',id:entry.id,slot,bytes,modules,wanted:entry.wanted,opaque:entry.opaque,
      }),info.id<entry.id?1:-1);
      transport.endpoint.forward=packet=>{
        const receiver=entry.local??self;
        if(!receiver||receiver.closed())return discardPortTransfers(packet.ports);
        receiver.post({...packet,source:entry.handle,origin:entry.senderOrigin,opaqueKey:entry.opaqueKey});
      };
    }
    return entry.transport;
  }
  function remote(id){
    let entry=remotes.get(id);
    if(entry)return entry;
    entry={id,origin:'null',closed:false,name:''};
    const handle=entry.handle={
      remote:true,
      origin:()=>entry.origin,url:()=>entry.url??(entry.origin==='null'?'about:blank':entry.origin+'/'),
      observePopupLoad(callback){
        if(!entry.owner||entry.parent||entry.closed)return false;
        (entry.loads??=new Set()).add(callback);
        return true;
      },
      revision:()=>entry.revision??0,
      historyLength:()=>entry.length??1,
      requestIdle(callback,timeout){
        const pending=entry.idles??=new Map();
        let ticket=entry.lastIdle??0;
        do{ticket=(ticket+1)>>>0||1}while(pending.has(ticket));
        entry.lastIdle=ticket;
        if(!entry.closed&&transmit({op:'popup-idle',id,ticket,timeout,revision:entry.revision}))
          pending.set(ticket,callback);
        return ticket;
      },
      cancelIdle(ticket){
        if(entry.idles?.delete(ticket))transmit({op:'popup-cancel',id,ticket,revision:entry.revision});
      },
      traverse:delta=>transmit({op:'popup-traverse',id,delta,revision:entry.revision}),
      name:()=>entry.name,setName:name=>{entry.name=name},
      closed:()=>entry.closed||!!entry.closing,
      top:()=>entry.parent?.top()??handle,
      parent:()=>entry.parent??null,opener:()=>entry.opener??null,
      children:()=>entry.frames?.filter(frame=>!frame.closed())??[],
      container:()=>null,document:()=>null,global:()=>null,permissionsPolicy:()=>'',
      post(packet){
        if(entry.closed)return discardPortTransfers(packet.ports);
        entry.wanted=packet.wanted;
        entry.opaque=packet.origin==='null';
        pipe(entry).endpoint.peer?.enqueue(packet);
      },
      navigate(url,replace){
        return entry.owner&&!entry.closed&&transmit({op:'navigate',id,url,replace});
      },
      close(){
        if(!entry.owner||entry.parent||entry.closed||entry.closing)return;
        // Keep the same WindowProxy for messages from the closing document.
        entry.closing=true;
        if(!transmit({op:'close',id}))retire(entry);
      },
    };
    remotes.set(id,entry);
    return entry;
  }
  function frameList(entry,frames){
    entry.frames=frames.map(({id,origin})=>{
      if(id===info.id)return self;
      const child=remote(id);
      child.origin=origin;
      child.parent=entry.handle;
      return child.handle;
    });
  }
  function related(record){
    if(!record)return null;
    if(record.id===info.id)return self;
    const entry=remote(record.id);
    entry.origin=record.origin;
    entry.parent=related(record.parent);
    entry.opener=related(record.opener);
    if(record.frames)frameList(entry,record.frames);
    return entry.handle;
  }
  function open(local,request,handlers={}){
    if(!info||closed)return null;
    if(info.tabbed&&!request.frame&&request.name&&!request.noopener&&!handlers.resource){
      for(const entry of remotes.values()){
        if(!entry.owner||entry.parent||entry.closed||entry.closing||entry.name!==request.name)continue;
        transmit({op:'navigate',id:entry.id,url:request.url,activate:true});
        return {handle:entry.handle};
      }
    }
    const id=uuid();
    if(handlers.resource){
      const epoch=generation;
      handlers.resource.then(blob=>{
        if(closed||generation!==epoch||!request.noopener&&!remotes.has(id))return;
        if(!transmit({op:'open',id,...request,blob}))throw Error('Failed to send popup');
      }).catch(()=>{const entry=remotes.get(id);if(entry)retire(entry)});
    }else if(!transmit({op:'open',id,...request}))return null;
    if(request.noopener)return null;
    const entry=remote(id);
    entry.local=local;
    entry.name=request.name;
    entry.owner=true;
    entry.parent=request.frame?local:null;
    entry.opener=request.frame?null:local;
    entry.origin=new URL(request.url).origin;
    if(!request.frame)entry.url='about:blank';
    const loaded=new Promise(resolve=>{entry.finish=resolve});
    entry.handlers=handlers;
    return {
      handle:entry.handle,loaded,
      resize:size=>!entry.closed&&transmit({op:'resize',id,size}),
      press(key,options){
        if(!entry.closed)transmit({op:'press',id,key,options:{
          eventType:options?.eventType,code:options?.code,modifiers:options?.modifiers,
          repeat:options?.repeat,keyCode:options?.windowsVirtualKeyCode??options?.keyCode,
        }});
        return {x:0,y:0};
      },
      type(text){if(!entry.closed)transmit({op:'type',id,text})},
      move(x,y,options){if(!entry.closed)transmit({op:'move',id,x,y,options})},
      click(x,y,options){
        if(!entry.closed)transmit({op:'click',id,x,y,
          options:{phase:options?.phase,button:options?.button,modifiers:options?.modifiers,clickCount:options?.clickCount}});
      },
      wheel(x,y,dx,dy,options){
        if(!entry.closed)transmit({op:'wheel',id,x,y,dx,dy,options});
        return {x:0,y:0};
      },
      dispose(){
        if(!entry.closed)transmit({op:'close',id});
        retire(entry);
      },
    };
  }
  return {
    bind(handle,realm){self=handle;activeRealm=realm},
    reset(epoch,context){
      microphone?.dispose();
      microphone=context?.microphoneOrigin?createMicrophoneInput(transmit):null;
      permissions.resetPermissions(context?.permissions);
      for(const entry of remotes.values())retire(entry);
      info=context;
      generation=epoch;
      closed=false;
      parent=related(info?.parent);
      opener=related(info?.opener);
      self?.setName(info?.name??'');
    },
    parent:()=>parent,opener:()=>opener,closed:()=>closed,
    tabbed:()=>info?.tabbed===true,
    storageAccessAllowed:()=>info?.storageAccessAllowed!==false,
    inheritedFeature:feature=>info?.inheritedFeatures?.[feature]===true,
    partitioned:()=>info?.partitioned===true,
    microphone:origin=>origin===info?.microphoneOrigin?microphone:null,
    permission:permissions.permission,
    permissionSnapshot:permissions.permissionSnapshot,
    subscribePermissions:permissions.subscribePermissions,
    length:()=>info?.historyLength??1,
    speculate:(rules,policy)=>transmit({op:'speculate',rules,policy}),
    traverse:delta=>transmit({op:'traverse',delta}),
    evict:()=>transmit({op:'evict'}),
    disown(){opener=null;transmit({op:'disown'})},
    close:closePopup,
    open,
    paint(width,height,pixels){transmit({op:'paint',width,height,pixels})},
    handle(message){
      if(!info||message.generation!==generation)return;
      const {op,id,slot,from,bytes}=message;
      if(op==='microphone')return microphone?.receive(message);
      if(op==='close-popup'){closePopup();return}
      if(op==='tabbed'){info.tabbed=true;return}
      if(op==='permissions'){
        permissions.updatePermissions(message.values);
        return;
      }
      if(op==='popup-idle'||op==='popup-cancel'){
        const epoch=generation;
        const {ticket,revision,timeout}=message;
        if(op==='popup-cancel')activeRealm?.()?.cancelPopupIdle(ticket);
        else activeRealm?.()?.requestPopupIdle(ticket,timeout,({didTimeout,timeRemaining})=>{
          if(epoch===generation&&!closed)
            transmit({op:'popup-ready',revision,ticket,didTimeout,
              until:performance.timeOrigin+performance.now()+timeRemaining()});
        });
        return;
      }
      if(op==='packet'){
        related(from);
        const entry=remotes.get(from.id);
        if(!entry)return;
        entry.senderOrigin=message.origin;
        if(message.origin==='null')entry.opaqueKey??=Symbol();
        pipe(entry).receive(slot,bytes,message.allowModules===true);
        return;
      }
      const entry=remotes.get(id);
      if(!entry)return;
      if(op==='popup-ready'&&message.revision===entry.revision){
        const task=entry.idles?.get(message.ticket);
        if(task){
          entry.idles.delete(message.ticket);
          const until=message.until-performance.timeOrigin;
          task({didTimeout:message.didTimeout,timeRemaining:()=>message.didTimeout?0:
            Math.max(0,Math.floor((until-performance.now())*10)/10)});
        }
      }else if(op==='frames')frameList(entry,message.frames);
      else if(op==='commit'){
        if(entry.revision&&entry.loads)for(const notify of entry.loads)notify('pagehide');
        entry.idles?.clear();
        entry.revision=message.revision;
        entry.length=message.length;
        entry.opaqueKey=undefined;
        entry.origin=message.origin;
        entry.url=message.url;
        entry.transport?.close();
        entry.transport=null;
      }else if(op==='location'){
        entry.url=message.url;
        entry.length=message.length;
      }
      else if(op==='paint')entry.handlers?.paint?.(message);
      else if(op==='embedded-image')entry.handlers?.image?.(message.bytes);
      else if(op==='object-violation')entry.handlers?.violation?.(message.index);
      else if(op==='load'){
        entry.finish?.();
        entry.handlers?.load?.();
        if(message.length)entry.length=message.length;
        if(entry.loads)for(const notify of entry.loads)notify('load');
      }else if(op==='closed'){
        retire(entry);
        entry.handlers?.closed?.();
      }
    },
  };
}
