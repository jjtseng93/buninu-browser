import {expect, test} from 'bun:test';
import {supplementalEventInterfaces} from '../lib/renderer/legacy-event-interfaces.js';
import Window from '../vendor/happy-dom/packages/happy-dom/src/window/Window.ts';
import * as slots from '../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {createMediaStreamInterface} from '../lib/renderer/media-stream.js';

test('streams retain track identity across membership changes and clone tracks independently', () => {
  const window = new Window();
  try {
    const bindings = createMediaStreamInterface({window, realm:{inputValueIntrinsics:{TypeError, ArrayPrototype:Array.prototype}},
      eventTargets:{EventTarget, defineHandler(){}}});
    const native = new window.MediaStreamTrack(slots.illegalConstructor);
    native[slots.kind] = 'audio';
    const track = bindings.wrapTrack(native);
    const stream = new bindings.MediaStream([track, track]);
    const {constructors} = supplementalEventInterfaces({realm:{eventPrototypes:new Map()},
      Event, UIEvent:class extends Event {}, unwrap:event=>event});
    for (const type of ['addtrack','removetrack']) {
      let observed;
      stream.addEventListener(type, event => { observed = event.track; }, {once:true});
      stream.dispatchEvent(new constructors.MediaStreamTrackEvent(type, {track}));
      expect(observed).toBe(stream.getTrackById(track.id));
    }
    expect(stream.getAudioTracks()).toEqual([track]);
    expect(stream.getVideoTracks()).toEqual([]);
    expect(stream.getTrackById(track.id)).toBe(track);
    expect(stream.active).toBe(true);
    expect(track.contentHint).toBe('');
    track.contentHint = 'music';
    track.contentHint = 'motion';
    expect(track.contentHint).toBe('music');
    const copy = new bindings.MediaStream(stream);
    const clone = stream.clone();
    const clonedTrack = clone.getTracks()[0];
    expect(clonedTrack.id).not.toBe(track.id);
    expect(clonedTrack.contentHint).toBe('music');
    clonedTrack.contentHint = '';
    expect(track.contentHint).toBe('music');
    track.enabled = false;
    expect(clonedTrack.enabled).toBe(true);
    copy.removeTrack(track);
    expect(copy.active).toBe(false);
    copy.addTrack(track);
    expect(copy.getTracks()[0]).toBe(track);
    track.stop();
    expect(copy.active).toBe(false);
    expect(stream.active).toBe(false);
    expect(clone.active).toBe(true);
  } finally { window.close(); }
});

for (const mode of ['file','srcObject','blob','blobObject']) test(`captured ${mode} audio feeds Web Audio before element gain and honors track disable`, async () => {
  const child = Bun.spawn([process.execPath, new URL('./fixtures/media-capture-pcm.js',import.meta.url).pathname,mode],
    {stdout:'pipe',stderr:'pipe'});
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect({code,stderr}).toEqual({code:0,stderr:''});
});
