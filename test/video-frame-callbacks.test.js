import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('only a new picture delivers video callbacks, before rAF and with independent metadata',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://video.test/',source:'<!doctype html><body>'});
    const result=await host.call('evaluate',`(async()=>{
      const video=document.createElement('video'),canvas=document.createElement('canvas');
      canvas.width=4;canvas.height=2;
      const ctx=canvas.getContext('2d'),stream=canvas.captureStream(0);
      video.srcObject=stream;
      const errors=[];
      for(const run of [()=>video.requestVideoFrameCallback(),()=>video.cancelVideoFrameCallback(),
          ()=>video.requestVideoFrameCallback.call(canvas,()=>{})]){
        try{run();}catch(error){errors.push(error instanceof TypeError);}
      }
      let cancel,first,second,sameFrame;
      const calls=[];
      const ready=new Promise(resolve=>{
        video.requestVideoFrameCallback((time,metadata)=>{
          calls.push('first');metadata.width=0;
          video.cancelVideoFrameCallback(cancel);
          video.requestVideoFrameCallback((_,next)=>{second=next;calls.push('next');});
          requestAnimationFrame(now=>{sameFrame=now===time;calls.push('raf');resolve();});
        });
        cancel=video.requestVideoFrameCallback(()=>calls.push('cancelled'));
        video.requestVideoFrameCallback((_,metadata)=>{first=metadata;calls.push('other');});
      });
      const starting=video.play();
      ctx.fillStyle='lime';ctx.fillRect(0,0,4,2);
      await starting;await ready;
      const frame=new VideoFrame(video);
      const out=new Uint8Array(frame.allocationSize());await frame.copyTo(out);
      const again=new Promise(resolve=>video.requestVideoFrameCallback(()=>resolve()));
      stream.getVideoTracks()[0].requestFrame();
      ctx.fillRect(1,1,1,1);
      await again;
      video.pause();
      return [errors,calls,sameFrame,first.width,first.height,first.presentedFrames,
        second.presentedFrames,first.expectedDisplayTime>=first.presentationTime,
        Object.getPrototypeOf(first)===Object.prototype,frame.timestamp,[...out.slice(0,4)]];
    })()`);
    expect(result).toEqual([[true,true,true],['first','other','raf','next'],true,4,2,1,2,true,true,0,[0,255,0,255]]);
  } finally {host.close();}
},30000);
