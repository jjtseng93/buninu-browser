import {expect,test} from 'bun:test';
import {createMediaCapabilities} from '../lib/renderer/media-capabilities.js';

function api(options={}) {
  class Navigator {}
  const navigator=new Navigator();
  const {initialize,MediaCapabilities}=createMediaCapabilities({secure:true,DOMException,...options});
  initialize(globalThis,navigator);
  return {navigator,MediaCapabilities};
}

test('media capability discovery distinguishes CPU playback, MSE, capture and real-time transports',async()=>{
  const {navigator,MediaCapabilities}=api();
  const caps=navigator.mediaCapabilities;
  expect(caps).toBe(navigator.mediaCapabilities);
  expect(caps).toBeInstanceOf(MediaCapabilities);
  expect(()=>new MediaCapabilities()).toThrow(TypeError);
  const video={contentType:'video/webm; codecs="vp8"',height:24,width:48,framerate:30,bitrate:80000};
  const audio={contentType:'audio/webm; codecs="opus"',channels:'2'};
  for(const type of ['file','media-source','record']){
    const result=await (type==='record'?caps.encodingInfo({type,video,audio}):caps.decodingInfo({type,video,audio}));
    expect(result.supported).toBe(true);
    expect(result.powerEfficient).toBe(false);
    expect(result.configuration).toEqual({type,video,audio});
    expect(result.configuration.video).not.toBe(video);
  }
  video.contentType='video/webm; codecs=vp9';
  expect((await caps.decodingInfo({type:'file',video})).supported).toBe(true);
  expect((await caps.encodingInfo({type:'record',video})).supported).toBe(false);
  expect((await caps.decodingInfo({type:'webrtc',video})).supported).toBe(false);
  expect((await caps.decodingInfo({type:'file',video,keySystemConfiguration:{keySystem:'unknown'}})).keySystemAccess).toBe(null);
});

test('invalid dictionaries, wrong receivers and insecure key-system access reject in a promise',async()=>{
  const {navigator}=api({secure:false}), caps=navigator.mediaCapabilities;
  const audio={contentType:'audio/webm;codecs=opus'};
  await expect(caps.encodingInfo.call({},{})).rejects.toBeInstanceOf(TypeError);
  await expect(caps.decodingInfo({type:'file',audio:{contentType:'audio/webm'}})).rejects.toBeInstanceOf(TypeError);
  await expect(caps.decodingInfo({type:'file',audio:{contentType:'audio/webm;codecs="vp8,opus"'}})).rejects.toBeInstanceOf(TypeError);
  const problem=new Error('author conversion');
  await expect(caps.encodingInfo({type:'record',audio:{get contentType(){throw problem}}})).rejects.toBe(problem);
  await expect(caps.decodingInfo({type:'file',audio,keySystemConfiguration:{keySystem:'demo'}})).rejects.toHaveProperty('name','SecurityError');
});
