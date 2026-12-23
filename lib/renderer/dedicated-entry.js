// Only this fixed engine bundle is loaded by Bun. Run all author code
// through the regular worker compiler inside its own locked-down realm.
import './page-binary.js';
import {preparePageErrorStackCapture} from './page-error-stacks.js';
import '../../vendor/ses/dist/ses.mjs';
import {createPageRealm} from './page-realm.js';
import {createInertWindow} from '../happy-dom/parser.js';
import {installChildThreads,threadClient} from './dedicated-thread.js';
import {threadSockets} from './thread-web-sockets.js';
import {threadBlobScope} from './thread-blobs.js';

const send=globalThis.postMessage.bind(globalThis);
const sockets=threadSockets(send);
let failure;
globalThis.onmessage=({data})=>{
  if(data.op==='failure')return failure?.(data);
  if(data.op==='ws-event')return sockets.receive(data);
  if(data.op!=='init'||failure)return;
  try{
    preparePageErrorStackCapture();
    lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});
    const {init,port}=data;
    failure=installChildThreads(send,init.capacity);
    const client=threadClient(port);
    const window=createInertWindow(init.creatorOrigin==='null'?'about:blank':init.creatorOrigin+'/');
    const hooks={...client.hooks,webSockets:sockets.transport,isolation:{isolated:true},touch(){},afterTask(){},
      dedicatedWorker:{secureContext:true,createBlobScope:()=>threadBlobScope(send)},
      userAgent:()=>init.userAgent,viewport:()=>({width:1,height:1,deviceScaleFactor:1})};
    const realm=createPageRealm({window,document:window.document,mode:'ses',hooks});
    client.attach(realm.startDedicatedWorker(init,client.events));
  }catch(error){send({op:'fatal',message:String(error)})}
};
