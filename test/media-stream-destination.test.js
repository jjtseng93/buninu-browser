import {expect, test} from 'bun:test';
import {createWebAudioScope} from '../lib/audio/web-audio.js';
import {createMediaStreamInterface} from '../lib/renderer/media-stream.js';
import Window from '../vendor/happy-dom/packages/happy-dom/src/window/Window.ts';

test('a capture destination gets PCM once per quantum without playing it to speakers', () => {
  const window = new Window();
  const streams = createMediaStreamInterface({window,
    realm:{inputValueIntrinsics:{TypeError, ArrayPrototype:Array.prototype, ObjectPrototype:Object.prototype}},
    eventTargets:{EventTarget, defineHandler(){}}});
  let request, speakers;
  const audio = createWebAudioScope({streamDestination:streams.audioDestination, streamReader:streams.audioReader,
    realtime:false, audio:{
      open(options, listener) { request = () => listener({event:'request', bytes:512}); return 1; },
      write(id, bytes) { speakers = bytes; },
      close() {},
    }});
  try {
    const ac = new audio.api.AudioContext({sampleRate:8000});
    const output = ac.createMediaStreamDestination(), tone = ac.createOscillator();
    const stream = output.stream, clone = stream.clone();
    expect(output).toBeInstanceOf(audio.api.MediaStreamAudioDestinationNode);
    expect(output.numberOfOutputs).toBe(0);
    expect(stream.getTracks()[0].getSettings()).toEqual({channelCount:2,sampleRate:8000});
    const read = streams.audioReader(stream), readClone = streams.audioReader(clone);
    tone.frequency.value = 500;
    tone.connect(output);
    tone.start();
    request();
    expect(speakers.every(x => x === 0)).toBe(true);
    const frames = read(8000,128);
    expect(frames.length).toBe(256);
    expect(frames[4]).toBeCloseTo(1);
    expect(frames[132]).toBeCloseTo(1);
    expect(read(8000,128)).toBe(null);
    expect(readClone(8000,128)).toEqual(frames);
    stream.getTracks()[0].stop();
    request();
    expect(read(8000,128)).toBe(null);
    const next = readClone(8000,128);
    expect(next.length).toBe(frames.length);
    for (let i = 0; i < next.length; i++) expect(next[i]).toBeCloseTo(frames[i], 6);
    clone.getTracks()[0].stop();
    request();
    expect(readClone(8000,128)).toBe(null);
    expect(() => new audio.api.MediaStreamAudioDestinationNode(new audio.api.OfflineAudioContext(1,128,8000))).toThrow(TypeError);
  } finally {
    audio.dispose();
    window.close();
  }
});
