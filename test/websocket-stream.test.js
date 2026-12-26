import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function withServer(check,source='<body>'){
  const connections=[];
  const server=Bun.serve({hostname:'127.0.0.1',port:0,
    fetch(request,server){
      connections.push(request.headers.get('origin'));
      if(!server.upgrade(request))return new Response('failed',{status:400});
    },
    websocket:{message(socket,data){socket.send(data);}},
  });
  const host=new RendererHost({timeout:15000,network:new NetworkService({
    webSocket:(url,options)=>new WebSocket('ws://127.0.0.1:'+server.port+'/',options),
  })});
  try{
    await host.call('loadDocument',{url:'https://page.test/page',source:'<!doctype html>'+source});
    await host.call('whenLoaded');
    await check(script=>host.call('evaluate',script),connections);
  }finally{host.close();server.stop(true);}
}

test('WebSocketStream uses the document network, typed message boundaries and the peer handshake',async()=>{
  await withServer(async(evaluate,connections)=>{
    expect(await evaluate(`(async()=>{
      const controller=new AbortController();
      const ws=new WebSocketStream('/messages',{signal:controller.signal});
      const {readable,writable}=await ws.opened;
      controller.abort();
      const reader=readable.getReader(),writer=writable.getWriter();
      await writer.write('one');
      await writer.write(new Uint8Array([0,1,2,3]).subarray(1,3));
      const text=await reader.read(),binary=await reader.read();
      ws.close({closeCode:4001,reason:'好'});
      const {closeCode,reason}=await ws.closed;
      return [ws.url,ws.opened instanceof Promise,readable instanceof ReadableStream,
        writable instanceof WritableStream,text.value,binary.value instanceof Uint8Array,
        Array.from(binary.value),closeCode,reason,(await reader.read()).done];
    })()`)).toEqual(['wss://page.test/messages',true,true,true,'one',true,[1,2],4001,'好',true]);
    expect(connections).toEqual(['https://page.test']);
  });
},25000);

test('an already aborted stream never connects and connect-src also applies to streams',async()=>{
  await withServer(async(evaluate,connections)=>{
    expect(await evaluate(`(async()=>{
      const reason={};
      const first=new WebSocketStream('/before',{signal:AbortSignal.abort(reason)});
      const second=new WebSocketStream('/blocked');
      const [a,b,c,d]=await Promise.all([first.opened,first.closed,second.opened,second.closed].map(p=>p.catch(e=>e)));
      return [a===reason,b===reason,c===d,c instanceof WebSocketError,c instanceof DOMException,c.closeCode];
    })()`)).toEqual([true,true,true,true,true,1006]);
    expect(connections).toEqual([]);
  },'<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'">');
},25000);

test('stream close reasons use the WebSocketError brand and count UTF-8 bytes',async()=>{
  await withServer(async evaluate=>{
    expect(await evaluate(`(async()=>{
      let caught;
      try{new WebSocketError('',{reason:'界'.repeat(42)})}catch(e){caught=e.name}
      const ws=new WebSocketStream('/socket');
      const {readable}=await ws.opened;
      const error=new WebSocketError('end',{closeCode:4098,reason:'done'});
      await readable.cancel(error);
      const close=await ws.closed;
      return [caught,error.code,error.name,close.closeCode,close.reason];
    })()`)).toEqual(['SyntaxError',0,'WebSocketError',4098,'done']);
  });
},25000);
