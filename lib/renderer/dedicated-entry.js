// Only this fixed engine bundle is loaded by Bun. Run all author code
// through the regular worker compiler inside its own locked-down realm.
import './page-binary.js';
import {notifyUnhandledRejection,notifyRejectionHandled} from './rejections.js';
import {preparePageErrorStackCapture} from './page-error-stacks.js';
import '../../vendor/ses/dist/ses.mjs';
import {createPageRealm} from './page-realm.js';
import {createInertWindow} from '../happy-dom/parser.js';
import {installChildThreads,threadClient} from './dedicated-thread.js';
import {threadSockets} from './thread-web-sockets.js';
import {threadBlobScope} from './thread-blobs.js';
import {permissionSource} from './permission-state.js';
import {installThreadBroadcasts} from './broadcast-channel.js';
import CanvasKitInit from '../../usr/lib/canvaskit/canvaskit.js';
import {canvasKit,canvasResource,deferCanvasKit} from './canvas-2d.js';
import {registerBundledFonts} from './bundled-fonts.js';
import {parseCanvasFont} from './canvas-text.js';
import {callRenderer} from './thread-call.js';

const send=globalThis.postMessage.bind(globalThis);
const logRejection=()=>send({op:'console',level:'error',text:'Unhandled promise rejection in Worker'});
process.on('unhandledRejection',(reason,promise)=>{
  if(!notifyUnhandledRejection(reason,promise,logRejection))logRejection();
});
process.on('rejectionHandled',notifyRejectionHandled);
const sockets=threadSockets(send);
let failure,permissions,client;
let bundledFonts;
function workerFontAssets(){
  if(!bundledFonts){
    const kit=canvasKit();
    const assets=callRenderer(send,{op:'fonts'});
    if(!assets)throw new DOMException('Worker fonts unavailable','InvalidStateError');
    bundledFonts=registerBundledFonts(kit,assets);
  }
  return bundledFonts;
}
globalThis.onmessage=({data})=>{
  if(data.op==='failure')return failure?.(data);
  if(data.op==='ws-event')return sockets.receive(data);
  if(data.op==='permissions')return permissions?.updatePermissions(data.values);
  if(data.op!=='init')return client?.receive(data);
  if(failure)return;
  try{
    preparePageErrorStackCapture();
    lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});
    const {init,port,graphics}=data;
    if(graphics)deferCanvasKit(()=>{
      // The precompiled path initializes the supplied object synchronously.
      const kit={wasmModule:graphics};
      CanvasKitInit(kit).catch(error=>send({op:'console',level:'error',text:String(error)}));
      return kit.calledRun?kit:null;
    });
    failure=installChildThreads(send,init.capacity);
    installThreadBroadcasts(send);
    const dedicatedWorker={
      secureContext:true,createBlobScope:()=>threadBlobScope(send),
      present:(id,frame)=>send({op:'canvas',id,frame},frame.pixels?[frame.pixels.buffer]:[]),
    };
    client=threadClient(port,send,()=>dedicatedWorker.flush?.());
    if(init.permissions)dedicatedWorker.permissions=permissions=permissionSource(init.permissions);
    const window=createInertWindow(init.creatorOrigin==='null'?'about:blank':init.creatorOrigin+'/');
    const hooks={...client.hooks,webSockets:sockets.transport,isolation:{isolated:true},touch(){},afterTask(){},
      canvasImage:node=>canvasResource(node),consoleMessage:(level,text)=>send({op:'console',level,text}),
      canvasFont:(_node,value)=>parseCanvasFont(value,10,10),workerFontAssets,
      dedicatedWorker,
      userAgent:()=>init.userAgent,viewport:()=>({width:1,height:1,deviceScaleFactor:1})};
    const realm=createPageRealm({window,document:window.document,mode:'ses',hooks});
    client.attach(realm.startDedicatedWorker(init,client.events));
  }catch(error){send({op:'fatal',message:String(error)})}
};
