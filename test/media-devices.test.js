import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withHost(virtual,run) {
  const host=new RendererHost({timeout:18000,memoryScope:Symbol('media'),
    args:virtual?['--buninu-virtual-media']:[]});
  try {
    await host.call('loadDocument',{url:'https://capture.test/',source:'<!doctype html><body>'});
    await run(host,code=>host.call('evaluate',code));
  } finally {host.close();}
}

test('a secure document has no physical capture source and insecure documents do not expose MediaDevices',()=>
  withHost(false,async(host,evaluate)=>{
    host.setPermission({name:'camera',state:'granted'});
    expect(await evaluate(`(async()=>{
      const d=navigator.mediaDevices, p=d.enumerateDevices(), a=await p;
      return [d instanceof MediaDevices,d===navigator.mediaDevices,p instanceof Promise,
        a instanceof Array,a.length,await d.getUserMedia({video:true}).catch(e=>e.name)];
    })()`)).toEqual([true,true,true,true,0,'NotFoundError']);
    await host.call('loadDocument',{url:'http://capture.test/',source:'<!doctype html><body>'});
    expect(await evaluate(`['mediaDevices' in navigator,typeof MediaDevices,typeof InputDeviceInfo]`))
      .toEqual([false,'undefined','undefined']);
  }),30000);

test('virtual capture requires permission, hides identifiers and ends all live clones on revocation',()=>
  withHost(true,async(host,evaluate)=>{
    expect(await evaluate(`(async()=>{
      globalThis.d=navigator.mediaDevices;
      const initial=await d.enumerateDevices();
      return [initial.map(v=>v.kind),initial.every(v=>v instanceof InputDeviceInfo && !v.label &&
        !v.deviceId && !v.groupId && !Object.keys(v.getCapabilities()).length),
        await d.getUserMedia({video:true}).catch(e=>e.name),
        await d.getUserMedia().catch(e=>e instanceof TypeError),
        await d.getUserMedia({video:{height:{max:-1}}}).catch(e=>[e.name,e.constraint])];
    })()`)).toEqual([['audioinput','videoinput'],true,'NotAllowedError',true,['OverconstrainedError','height']]);
    host.setPermission({name:'camera',state:'granted'});
    expect(await evaluate(`(async()=>{
      const stream=await d.getUserMedia({video:{width:{exact:96},height:48,advanced:[{width:200},{frameRate:10}]}});
      globalThis.track=stream.getVideoTracks()[0];
      globalThis.copy=track.clone();
      globalThis.ends=Promise.all([copy,track].map(t=>new Promise(r=>t.onended=e=>r(e.isTrusted))));
      const [mic,cam]=await d.enumerateDevices();
      const before=track.getSettings();
      const error=await track.applyConstraints({height:{min:3000}}).catch(e=>[e.name,e.constraint]);
      const after=track.getSettings();
      await copy.applyConstraints({width:72,height:36});
      return [before.width,before.frameRate,!!cam.deviceId,before.deviceId===cam.deviceId,
        !mic.label,cam.label===track.label,cam.getCapabilities().width.max>=96,
        copy.id!==track.id,copy.getSettings().width,track.getSettings().width,error,
        after.height,track.getConstraints().height,stream.active];
    })()`)).toEqual([96,10,true,true,true,true,true,true,72,96,['OverconstrainedError','height'],48,48,true]);
    host.setPermission({name:'camera',state:'denied'});
    expect(await evaluate(`(async()=>[await ends,track.readyState,copy.readyState,
      (await d.enumerateDevices()).some(x=>x.deviceId!==''),await d.getUserMedia({video:true}).catch(e=>e.name)])()`))
      .toEqual([[true,true],'ended','ended',false,'NotAllowedError']);
  }),30000);

test('virtual microphone constraints and frame access stay within the document permission',()=>
  withHost(true,async(host,evaluate)=>{
    host.setPermission({name:'microphone',state:'granted'});
    expect(await evaluate(`(async()=>{
      const d=navigator.mediaDevices;
      const denied=await d.getUserMedia({audio:true,video:true}).catch(e=>e.name);
      const hidden=(await d.enumerateDevices()).every(i=>!i.deviceId);
      const s=await d.getUserMedia({audio:{channelCount:2,echoCancellation:{exact:'remote-only'}}});
      const t=s.getAudioTracks()[0], c=t.getSettings();
      const limit=await t.applyConstraints({deviceId:{ideal:'a'.repeat(501)}}).catch(e=>e.name);
      t.stop();
      return [denied,hidden,c.channelCount,c.echoCancellation,c.sampleRate,limit,s.active];
    })()`)).toEqual(['NotAllowedError',true,2,'remote-only',48000,'OverconstrainedError',false]);
  }),30000);
