import {expect,test} from 'bun:test';
import {createServer} from 'node:net';
import {createBrowser} from '../lib/headless-shell.js';
import {microphoneGrant} from '../lib/audio/microphone.js';
import wasmpeg,{gpu} from '../vendor/wasmpeg/src/js/index.js';

function packet(channel,body) {
  const header=Buffer.alloc(20);
  header.writeUInt32BE(body.length);
  header.writeUInt32BE(channel,4);
  return Buffer.concat([header,body]);
}
function command(...args) {
  const body=Buffer.alloc(args.length*5);
  args.forEach((n,i)=>{body[i*5]=0x4c;body.writeUInt32BE(n,i*5+1);});
  return packet(0xffffffff,body);
}

// A private protocol v8 source. No test connects to a real microphone.
// Send the first samples together with the create reply, then split a
// sample across packets. A 900 Hz tone spans exactly 18 cycles per packet.
async function inputServer() {
  const state={opens:0,closes:0,fail:false};
  const pcm=Buffer.alloc(1920);
  for (let i=0;i<960;i++) pcm.writeInt16LE(Math.round(15000*Math.sin(2*Math.PI*900*i/48000)),i*2);
  const sockets=new Set();
  const server=createServer(socket=>{
    sockets.add(socket);
    let bytes=Buffer.alloc(0),timer;
    function stop() {
      if (!timer) return;
      clearInterval(timer);
      timer=null;
      state.closes++;
    }
    socket.on('close',()=>{sockets.delete(socket);stop();});
    socket.on('error',stop);
    socket.on('data',chunk=>{
      bytes=Buffer.concat([bytes,chunk]);
      while (bytes.length>=20 && bytes.length>=20+bytes.readUInt32BE(0)) {
        const length=bytes.readUInt32BE(0);
        const body=bytes.subarray(20,20+length);
        bytes=bytes.subarray(20+length);
        const op=body.readUInt32BE(1),tag=body.readUInt32BE(6);
        if (op===5) {
          if (state.fail) {socket.write(command(0,tag,4)); continue;}
          state.opens++;
          const spec=body.indexOf(0,11)+1;
          state.spec=[body[spec+1],body[spec+2],body.readUInt32BE(spec+3)];
          socket.write(Buffer.concat([command(2,tag,3,9),packet(3,pcm)]));
          timer=setInterval(()=>socket.write(Buffer.concat([packet(3,pcm.subarray(0,93)),packet(3,pcm.subarray(93))])),20);
        } else {
          if (op===6 && body.readUInt32BE(11)===3) stop();
          socket.write(command(2,tag));
        }
      }
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return Object.assign(state,{port:server.address().port,
    disconnect(){for (const socket of sockets) socket.destroy();},
    close(){state.disconnect();server.close();}});
}
async function verify(testCase) {
  const pulse=await inputServer();
  const web=Bun.serve({hostname:'127.0.0.1',port:0,fetch(request) {
    const headers={'content-type':'text/html'};
    if (new URL(request.url).pathname==='/blocked') headers['permissions-policy']='microphone=()';
    return new Response('<!doctype html><title>capture</title>',{headers});
  }});
  const origin=web.url.origin;
  const other=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response('<!doctype html>',{headers:{'content-type':'text/html'}})});
  let browser;
  try {
    browser=await createBrowser({microphoneOrigin:origin,microphonePort:pulse.port,spareRenderer:false,
      rendererTimeout:16000,persistent:false});
    const {context}=browser;
    await context.navigate(origin+'/');
    await testCase({context,pulse,origin,other:other.url.origin,run:code=>context.evaluate(code)});
  } finally {browser?.close();web.stop(true);other.stop(true);pulse.close();}
}
async function closed(pulse) {
  for (let i=0;i<100 && pulse.closes!==pulse.opens;i++) await Bun.sleep(10);
  expect(pulse.closes).toBe(pulse.opens);
}

test('microphone access accepts one trustworthy HTTP origin, never a wildcard, userinfo or a path',()=>{
  for (const v of ['*','http://example.org','https://*.test','file:///tmp','https://a.test/path',
    'https://a.test?token','https://user@a.test','https://a.test,https://b.test'])
    expect(()=>microphoneGrant(v)).toThrow(TypeError);
  expect(microphoneGrant('https://A.test:443/')).toBe('https://a.test');
  expect(microphoneGrant('http://127.0.0.1:8011')).toBe('http://127.0.0.1:8011');
  expect(microphoneGrant('')).toBeNull();
});

test('capture shares one input across clones and records contiguous non-silent Opus samples',()=>
  verify(async({run,pulse})=>{
    expect(pulse.opens).toBe(0);
    const result=await run(`(async()=>{
      const d=navigator.mediaDevices;
      const t=(await d.getUserMedia({audio:true})).getAudioTracks()[0];
      const clone=t.clone();
      t.stop();
      const r=new MediaRecorder(new MediaStream([clone]),{mimeType:'audio/webm;codecs=opus'});
      const chunks=[];
      r.ondataavailable=e=>chunks.push(e.data);
      const stopped=new Promise((resolve,reject)=>{r.onstop=resolve;r.onerror=reject;});
      r.start();
      await new Promise(resolve=>setTimeout(resolve,550));
      r.stop();await stopped;
      const config=clone.getSettings();
      clone.stop();
      return {rate:config.sampleRate,channels:config.channelCount,bytes:Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))};
    })()`);
    expect([result.rate,result.channels]).toEqual([48000,1]);
    expect(pulse.spec).toEqual([3,1,48000]);
    expect(pulse.opens).toBe(1);
    await closed(pulse);
    await wasmpeg.load();
    const decoder=gpu.createAudioDecoder(Uint8Array.from(result.bytes));
    let samples=0,re=0,im=0,pcm;
    try {
      while ((pcm=decoder.nextSamples())) for (let i=0;i<pcm.length;i+=decoder.channels) {
        const phase=2*Math.PI*900*samples++/decoder.sampleRate;
        re+=pcm[i]*Math.cos(phase);
        im+=pcm[i]*Math.sin(phase);
      }
    } finally {decoder.close();}
    expect(samples).toBeGreaterThan(4800);
    expect(2*Math.hypot(re,im)/samples).toBeGreaterThan(.3);
  }),30000);

test('capture respects policy, denial and navigation, and reports source failure and loss',()=>
  verify(async({context,run,pulse,origin,other})=>{
    const open=`(async()=>{
      try {
        const s=await navigator.mediaDevices.getUserMedia({audio:true});
        const track=s.getAudioTracks()[0];
        globalThis.ended=new Promise(r=>track.onended=e=>r([track.readyState,e.isTrusted]));
        return track.readyState;
      } catch (e) {return e.name;}
    })()`;
    const gum=opts=>'navigator.mediaDevices.getUserMedia('+opts+').catch(e=>e.name)';
    expect(await run(gum('{audio:true,video:true}'))).toBe('NotFoundError');
    expect(await run(gum('{audio:{channelCount:{exact:2}}}'))).toBe('OverconstrainedError');
    expect(pulse.opens).toBe(0);
    pulse.fail=true;
    expect(await run(open)).toBe('NotReadableError');
    pulse.fail=false;
    expect(await run(open)).toBe('live');
    pulse.disconnect();
    expect(await run('ended')).toEqual(['ended',true]);
    expect(await run(open)).toBe('live');
    context.setPermission({name:'microphone',state:'denied'});
    expect(await run('ended')).toEqual(['ended',true]);
    expect(await run(open)).toBe('NotAllowedError');
    await closed(pulse);
    context.setPermission({name:'microphone',state:'granted'});
    expect(await run(open)).toBe('live');
    await context.navigate(origin+'/blocked');
    await closed(pulse);
    expect(await run(open)).toBe('NotAllowedError');
    await context.navigate(other+'/');
    context.setPermission({name:'microphone',state:'granted'});
    expect(await run(open)).toBe('NotFoundError');
    await context.navigate('data:text/html,<title>untrusted</title>');
    expect(await run('typeof navigator.mediaDevices')).toBe('undefined');
    expect(pulse.opens).toBe(3);
  }),40000);
