import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBrowser } from "../lib/headless-shell.js";

const pulseAvailable = await new Promise((resolve) => {
  const socket = connect({ host: "127.0.0.1", port: 4713 });
  const finish = (available) => { clearTimeout(timer); socket.destroy(); resolve(available); };
  const timer = setTimeout(() => finish(false), 1000);
  socket.once("connect", () => finish(true));
  socket.once("error", () => finish(false));
});

let directory, browser, server, videoURL, audioURL;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "buninu-local-media-"));
  videoURL = Bun.pathToFileURL(join(directory, "影片 空白.mp4")).href;
  audioURL = Bun.pathToFileURL(join(directory, "音訊 空白.mp3")).href;
  await Bun.write(Bun.fileURLToPath(videoURL), Bun.file(new URL("./fixtures/long-video.mp4", import.meta.url)));
  await Bun.write(Bun.fileURLToPath(audioURL), Bun.file(new URL("./fixtures/tone.mp3", import.meta.url)));
  server = Bun.serve({ port: 0, fetch: () => new Response(
    `<!doctype html><video src="${videoURL}"></video>`, { headers: { "content-type": "text/html" } },
  ) });
  browser = await createBrowser({ spareRenderer: false });
});
afterAll(async () => {
  browser?.close();
  server?.stop(true);
  if (directory) await rm(directory, { recursive: true, force: true });
});

const evaluate = (source) => browser.context.evaluate(source);
async function until(expression) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return;
    await Bun.sleep(25);
  }
  expect(await evaluate(expression)).toBe(true);
}

test("a standalone file video with spaces and Unicode in its URL decodes and plays", async () => {
  await browser.context.navigate(videoURL);
  expect(await evaluate("document.querySelector('video').src")).toBe(videoURL);
  await evaluate("document.querySelector('video').play()");
  await until("(() => { const v = document.querySelector('video'); return v.readyState >= 2 && v.currentTime > 0.1; })()");
  expect(await evaluate("document.querySelector('video').error")).toBe(null);
  expect(await evaluate("document.querySelector('video').duration")).toBeGreaterThan(1);
  await evaluate("document.querySelector('video').pause()");
  await evaluate("window.v=document.querySelector('video');window.snapshot=v.played");
  expect(await evaluate(`(() => {
    if (!(snapshot instanceof TimeRanges) || !(v.buffered instanceof TimeRanges)) return false;
    try { snapshot.start(); } catch (error) { return error instanceof TypeError; }
    return false;
  })()`)).toBe(true);
  expect(await evaluate("snapshot.length===1 && snapshot.start(0)===0 && snapshot.end(0)>0")).toBe(true);
  expect(await evaluate(`[typeof v.fastSeek, typeof document.createElement("audio").fastSeek]`)).toEqual(["function", "function"]);
  expect(await evaluate(`[undefined, Infinity, 1n].every(value => {
    try { v.fastSeek(value); } catch (error) { return error instanceof TypeError; }
    return false;
  })`)).toBe(true);
  expect(await evaluate("v.seekable instanceof TimeRanges && v.seekable.start(0)===0 && v.seekable.end(0)===v.duration")).toBe(true);
  await evaluate("v.fastSeek(0.9)");
  await until("v.currentTime>=0.89");
  await evaluate("v.play()");
  await until("v.currentTime>1");
  await evaluate("v.pause()");
  expect(await evaluate("v.played.length===2 && v.played.start(1)>=0.89 && snapshot.length===1")).toBe(true);
});

test("inline loadedmetadata receives local video dimensions before playback", async () => {
  const file = join(directory, "metadata.html");
  await Bun.write(file, `<!doctype html><video id="clip"
    ondurationchange="this.dataset.events=event.type"
    onresize="this.dataset.events+=','+event.type"
    onloadedmetadata="this.dataset.events+=','+event.type;window.info=[event.target===this,this.videoWidth,this.videoHeight,this.paused,this.clientWidth,this.clientHeight]"
    src="${videoURL}"></video>`);
  await browser.context.navigate(Bun.pathToFileURL(file).href);
  await evaluate("document.getElementById('clip').load()");
  await until("Array.isArray(window.info)");
  expect(await evaluate("window.info")).toEqual([true, 32, 24, true, 32, 24]);
  expect(await evaluate("document.getElementById('clip').dataset.events")).toBe("durationchange,resize,loadedmetadata");
  expect(await evaluate(`(() => {
    const v = document.getElementById("clip");
    v.removeAttribute("src");
    v.load();
    return [v.currentSrc, v.videoWidth, v.videoHeight, v.clientWidth, v.clientHeight];
  })()`)).toEqual(["", 0, 0, 300, 150]);
});

test("one explicit video dimension follows the loaded aspect ratio only while metadata exists", async () => {
  const file = join(directory, "video-aspect.html");
  await Bun.write(file, `<video width="120"></video><video height="80"></video>`);
  await browser.context.navigate(Bun.pathToFileURL(file).href);
  await evaluate("window.clips=Array.from(document.querySelectorAll('video'))");
  const boxes = "clips.map(v => [v.clientWidth, v.clientHeight])";
  expect(await evaluate(boxes)).toEqual([[120,150],[300,80]]);
  await evaluate(`for (const v of clips) { v.src=${JSON.stringify(videoURL)}; v.load(); }`);
  await until("clips.every(v => v.videoWidth === 32)");
  expect(await evaluate(boxes)).toEqual([[120,90],[107,80]]);
  await evaluate("for (const v of clips) { v.removeAttribute('src'); v.load(); }");
  expect(await evaluate(boxes)).toEqual([[120,150],[300,80]]);
  await evaluate("clips[0].width=60; clips[1].height=40");
  expect(await evaluate(boxes)).toEqual([[60,150],[300,40]]);
});

test("a standalone file audio document decodes and seeks without requiring an output server", async () => {
  await browser.context.navigate(audioURL);
  expect(await evaluate("document.querySelector('audio').src")).toBe(audioURL);
  await evaluate("document.querySelector('audio').currentTime = 0.1");
  await until("document.querySelector('audio').readyState >= 2");
  expect(await evaluate("document.querySelector('audio').error")).toBe(null);
  expect(await evaluate("document.querySelector('audio').duration")).toBeGreaterThan(0.5);
  expect(await evaluate("document.querySelector('audio').currentTime")).toBeCloseTo(0.1);
  // Local rendering permission does not grant JavaScript file fetch access.
  expect(await evaluate(`fetch(${JSON.stringify(audioURL)}).then(() => 'read', () => 'blocked')`)).toBe("blocked");
});

test.skipIf(!pulseAvailable)("a standalone file audio document advances playback with an output server", async () => {
  await browser.context.navigate(audioURL);
  await evaluate("document.querySelector('audio').play()");
  await until("(() => { const a = document.querySelector('audio'); return a.readyState >= 2 && a.currentTime > 0.1; })()");
  expect(await evaluate("document.querySelector('audio').error")).toBe(null);
  await evaluate("document.querySelector('audio').pause()");
});

test("HTTP and data documents cannot load file media or fetch local bytes after local navigation", async () => {
  const html = `<!doctype html><video src="${videoURL}"></video>`;
  for (const url of [`http://127.0.0.1:${server.port}/`, `data:text/html,${encodeURIComponent(html)}`]) {
    await browser.context.navigate(url);
    await evaluate("document.querySelector('video').play()");
    await until("document.querySelector('video').error !== null");
    expect(await evaluate("document.querySelector('video').error.message")).toBe("blocked video request for file:");
    expect(await evaluate("document.querySelector('video').readyState")).toBe(0);
    expect(await evaluate(`fetch(${JSON.stringify(audioURL)}).then(() => 'read', () => 'blocked')`)).toBe("blocked");
  }
});

test("source candidates report their own errors, load once and stay paused", async () => {
  const file = join(directory, "candidates.html");
  await Bun.write(file, `<!doctype html><script>window.events=[]</script>
    <video id="v" onloadstart="events.push(event.type)" onerror="events.push('video error')"
      onloadedmetadata="events.push(event.type)" onloadeddata="events.push(event.type)"
      oncanplay="events.push(event.type)">
      <source type="application/pdf" src="skip.pdf" onerror="events.push('unsupported')">
      <source src="missing.mp4" onerror="events.push('missing')">
      <source src="${videoURL}">
    </video>`);
  await browser.context.navigate(Bun.pathToFileURL(file).href);
  await until('events.includes("canplay")');
  await evaluate('window.v=document.querySelector("video"); v.style.width="99px"; void v.offsetWidth');
  expect(await evaluate("[events, v.currentSrc, v.paused, v.error, v.readyState]")).toEqual([
    ["loadstart", "unsupported", "missing", "loadedmetadata", "loadeddata", "canplay"], videoURL, true, null, 4,
  ]);
});

test("preload none suspends selection and changing it resumes the same resource", async () => {
  const file = join(directory, "preload.html");
  await Bun.write(file, "<!doctype html><body>");
  await browser.context.navigate(Bun.pathToFileURL(file).href);
  await evaluate(`window.v=document.createElement("video"); window.events=[];
    v.preload="none"; v.src=${JSON.stringify(videoURL)};
    for (const type of ["loadstart","suspend","loadeddata"]) v.addEventListener(type, () => events.push(type));`);
  await until('events.includes("suspend")');
  expect(await evaluate("[v.readyState, v.networkState, v.currentSrc]")).toEqual([0, 1, videoURL]);
  await evaluate("v.preload='auto'");
  await until('events.includes("loadeddata")');
  expect(await evaluate("events")).toEqual(["loadstart", "suspend", "suspend", "loadeddata"]);
});

test("pause interrupts a pending play before and inside its play event", async () => {
  const file = join(directory, "pause.html");
  await Bun.write(file, "<!doctype html><body>");
  await browser.context.navigate(Bun.pathToFileURL(file).href);
  for (const immediate of [true, false]) {
    expect(await evaluate(`(async () => {
      const v = document.createElement("video");
      v.src = ${JSON.stringify(videoURL)};
      const request = v.play();
      if (${immediate}) v.pause();
      else v.onplay = () => v.pause();
      try { await request; return false; }
      catch (e) { return e instanceof DOMException && e.name === "AbortError" && v.paused; }
    })()`)).toBe(true);
  }
});

test("a pending media start overrides the fragment and seeking exposes the latest target in event order", async () => {
  await browser.context.navigate(audioURL);
  await evaluate(`{
    const clip = window.seekClip = document.createElement("audio");
    window.seekLog = [];
    for (const type of ["seeking", "timeupdate", "seeked"]) clip.addEventListener(type, () => {
      seekLog.push([type, clip.seeking, clip.currentTime]);
    });
    clip.currentTime = 0.2;
    window.beforeSource = [clip.currentTime, clip.seeking];
    clip.src = ${JSON.stringify(audioURL + "#t=npt:00:00:00.3")};
  }`);
  expect(await evaluate("beforeSource")).toEqual([0.2, false]);
  await until("seekLog.some(e => e[0] === 'seeked')");
  expect(await evaluate("seekLog")).toEqual([["seeking", true, 0.2], ["timeupdate", false, 0.2], ["seeked", false, 0.2]]);
  expect(await evaluate(`seekLog.length = 0; seekClip.currentTime = 0.1; seekClip.currentTime = -1;
    [seekClip.seeking, seekClip.currentTime]`)).toEqual([true, 0]);
  await until("seekLog.some(e => e[0] === 'seeked')");
  expect(await evaluate("seekLog")).toEqual([["seeking", true, 0], ["timeupdate", false, 0], ["seeked", false, 0]]);
});
