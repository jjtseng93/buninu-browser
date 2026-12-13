import {afterAll, beforeEach, expect, test} from "bun:test";
import {RendererHost} from "../lib/renderer/host.js";

const renderer = new RendererHost({timeout:15000});
const evaluate = source => renderer.call("evaluate", source);
beforeEach(async () => {
  await renderer.call("loadDocument", {url:"https://session.test/", source:'<!doctype html><base href="/album/"><body>'});
  await renderer.call("whenLoaded");
});
afterAll(() => renderer.close());

test("media metadata snapshots artwork and chapters in the document realm", async () => {
  expect(await evaluate(`(() => {
    const m = navigator.mediaSession;
    const image = {src:"cover.png"};
    const info = new MediaMetadata({title:12, artwork:[image], chapterInfo:[{startTime:3, title:"intro", artwork:[image]}]});
    m.metadata = info;
    image.src = "changed";
    const a = info.artwork, c = info.chapterInfo[0];
    return [m === navigator.mediaSession, m instanceof MediaSession, m.metadata === info,
      info.title, info.artist, info.album, a instanceof Array, a[0] instanceof Object,
      Object.isFrozen(a), Object.isFrozen(a[0]), a[0].src, a[0].sizes, a[0].type,
      c instanceof ChapterInformation, c.title, c.startTime, c.artwork[0].src,
      Object.isFrozen(info.chapterInfo), m.setActionHandler instanceof Function,
      Object.getOwnPropertyDescriptor(Navigator.prototype,"mediaSession").get instanceof Function];
  })()`)).toEqual([true,true,true,"12","","",true,true,true,true,"https://session.test/album/cover.png","","",
    true,"intro",3,"https://session.test/album/cover.png",true,true,true]);
});

test("media state validates data and receivers without replacing previous metadata", async () => {
  expect(await evaluate(`(async () => {
    const m = navigator.mediaSession;
    const result = [m.metadata, m.playbackState];
    m.playbackState = "playing";
    m.playbackState = "other";
    m.metadata = new MediaMetadata({artwork:[{src:"a"}]});
    m.setPositionState({duration:Infinity, position:2, playbackRate:-1});
    m.setPositionState({duration:0});
    m.setPositionState();
    await m.setCameraActive(false);
    await m.setMicrophoneActive(true);
    for (const fn of [()=>new MediaSession(), ()=>new ChapterInformation(), ()=>m.setPositionState({position:1}),
      ()=>m.setPositionState({duration:NaN}), ()=>m.setPositionState({duration:1,position:2}),
      ()=>m.setPositionState({duration:1,playbackRate:0}), ()=>m.setActionHandler("fake",null),
      ()=>m.setActionHandler("play",{}), ()=>m.metadata.artwork=[{src:"http://["}],
      ()=>m.metadata={}, ()=>m.setPositionState.call({}), ()=>new MediaMetadata({artwork:[{}]})]) {
      try { fn(); result.push(false); } catch(e) { result.push(e instanceof TypeError); }
    }
    return [...result,m.playbackState,m.metadata.artwork[0].src];
  })()`)).toEqual([null,"none",...Array(12).fill(true),"playing","https://session.test/album/a"]);
});

test("media keys honor playback state, cancellation and handler removal", async () => {
  await evaluate(`window.actions=[]; for (const key of ['play','pause','nexttrack'])
    navigator.mediaSession.setActionHandler(key, details=>actions.push([details.action,details instanceof Object]));`);
  await renderer.call("press", "MediaPlayPause");
  await evaluate('navigator.mediaSession.playbackState="playing"');
  await renderer.call("press", "MediaPlayPause");
  await evaluate('document.addEventListener("keydown", e=>e.preventDefault(), {once:true})');
  await renderer.call("press", "MediaTrackNext");
  await evaluate('navigator.mediaSession.setActionHandler("nexttrack",null)');
  await renderer.call("press", "MediaTrackNext");
  expect(await evaluate("actions")).toEqual([["play",true],["pause",true]]);
});
