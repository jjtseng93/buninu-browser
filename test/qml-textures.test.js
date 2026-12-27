import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { createBrowser } from '../lib/headless-shell.js';
import { loadGraphics } from '../lib/renderer/page-renderer.js';

test('ShaderEffectSource freezes, updates, hides sources and releases Loader references', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-textures-'));
  const browser = await createBrowser({ spareRenderer: false });
  const { CanvasKit: kit } = await loadGraphics();
  const white=[255,255,255,255], red=[255,0,0,255], blue=[0,0,255,255];
  // scheduledUpdateCompleted signals a canvas write. The compositor can
  // still serve the previous frame. Check all samples in one presented frame.
  async function expectFrame(...expected) {
    let actual;
    for(let i=0;i<50;i++){
      const image=kit.MakeImageFromEncoded(Buffer.from(await browser.context.screenshot({format:'png'}),'base64'));
      try {
        actual=expected.map((_,index)=>[...image.readPixels(5+80*index,5,{
          width:1,height:1,colorType:kit.ColorType.RGBA_8888,
          alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB
        })]);
      } finally { image.delete(); }
      if(Bun.deepEquals(actual,expected))break;
      await Bun.sleep(20);
    }
    expect(actual).toEqual(expected);
  }
  const run = code => browser.context.evaluate(code);
  async function until(fn) { for(let i=0;i<50;i++){if(await fn())return;await Bun.sleep(20);}throw Error(await run('document.body.innerText+JSON.stringify(errors)')); }
  try {
    await Bun.write(dir+'/main.qml', `import QtQuick
Rectangle {width:240;height:160;color:"white"
 property int frames:0
 Rectangle {id:source;width:60;height:40;color:"red"}
 Loader {id:layer;x:80;width:60;height:40;active:true
  sourceComponent:ShaderEffectSource {sourceItem:source;hideSource:true;live:false;onScheduledUpdateCompleted:frames+=1}}
 Loader {id:mirror;x:160;width:60;height:40;active:false;sourceComponent:ShaderEffectSource {sourceItem:source;hideSource:true;live:false}}
 Text {id:status;y:120;text:frames+":"+layer.active}
 Button {id:toggle;x:210;y:80;text:"hide";onClicked:layer.item.hideSource=!layer.item.hideSource}
 Button {id:blue;y:80;text:"blue";onClicked:source.color=source.color==="blue"?"red":"blue"}
 Button {id:update;x:70;y:80;text:"update";onClicked:layer.item.scheduleUpdate()}
 Button {id:live;x:140;y:80;text:"live";onClicked:layer.item.live=true}
 Button {id:mirrorOn;y:140;text:"mirror";onClicked:mirror.active=true}
 Button {id:clear;x:70;y:140;text:"clear";onClicked:mirror.item.sourceItem=null}
 Button {id:release;x:140;y:120;text:"release";onClicked:layer.active=false}
}`);
    await browser.context.addInitScript('globalThis.errors=[];addEventListener("error",e=>errors.push(String(e.error?.stack||e.message)))');
    await browser.context.navigate(Bun.pathToFileURL(dir+'/main.qml').href);
    await until(async()=> (await run('document.getElementById("status")?.textContent'))?.startsWith('1:'));
    // Samples are the source, frozen/live layer and mirror respectively.
    await expectFrame(white,red);
    await run('document.getElementById("toggle").click()');
    await expectFrame(red,red);
    await run('document.getElementById("toggle").click()');
    await expectFrame(white,red);
    await run('document.getElementById("blue").click()');
    // Show the changed source to prove the frozen texture is still red.
    await run('document.getElementById("toggle").click()');
    await expectFrame(blue,red);
    await run('document.getElementById("toggle").click()');
    await expectFrame(white,red);
    await run('document.getElementById("update").click()');
    await until(async()=> (await run('document.getElementById("status").textContent')).startsWith('2:'));
    await expectFrame(white,blue);
    await run('document.getElementById("live").click()');
    await until(async()=> (await run('document.getElementById("status").textContent')).startsWith('3:'));
    await run('document.getElementById("blue").click()');
    await until(async()=> (await run('document.getElementById("status").textContent')).startsWith('4:'));
    await expectFrame(white,red);
    await Bun.sleep(120);
    expect(await run('document.getElementById("status").textContent')).toBe('4:true');
    await run('document.getElementById("mirrorOn").click()');
    await expectFrame(white,red,red);
    await run('document.getElementById("release").click()');
    await expectFrame(white,white,red);
    await run('document.getElementById("clear").click()');
    await expectFrame(red,white,white);
    expect(await run('errors')).toEqual([]);
  } finally { browser.close();rmSync(dir,{recursive:true,force:true}); }
},30000);
