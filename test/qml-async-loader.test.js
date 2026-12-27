import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBrowser} from '../lib/headless-shell.js';

const component = 'import QtQuick\nText { required property string label; text:label }';

test('asynchronous Loader publishes complete items, cancels stale work and can be forced to finish',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'async-loader-'));
  const browser=await createBrowser({spareRenderer:false});
  try {
    await Bun.write(join(dir,'Child.qml'),component);
    await Bun.write(join(dir,'Slow.qml'),component);
    await Bun.write(join(dir,'main.qml'),`import QtQuick
      Item {
        id: root
        property string label: "first"
        property string log: ""
        Loader {
          id: view
          asynchronous: true
          onLoaded: root.log += item.label + ";"
        }
        Loader { id: other; asynchronous:true; onLoaded: root.log += "peer;" }
        Component { id: local; Text { property string label: "inline"; text:label } }
        Text { text: root.log + "/" + view.status + "/" + view.progress }
        Button { id: start; onClicked: {
          view.setSource("Slow.qml",{label:"stale"})
          view.setSource("Child.qml",{label:Qt.binding(function(){return root.label})})
          other.setSource("Child.qml",{label:"second"})
          root.log += (view.status === Loader.Loading && view.item === null && !view.progress) ? "pending;" : "early;"
        } }
        Button { id: rename; onClicked: root.label="changed" }
        Button { id: force; onClicked: {
          view.setSource("Slow.qml",{label:"now"})
          view.asynchronous=false
          root.log += (view.item && view.item.label === "now" && view.status === Loader.Ready) ? "sync;" : "late;"
        } }
        Button { id: cancel; onClicked: {
          view.asynchronous=true
          view.setSource("Child.qml",{label:"cancelled"})
          view.active=false
        } }
        Button { id: inlineLoad; onClicked: {
          view.source=""
          view.sourceComponent=local
          view.active=true
          root.log += view.item === null ? "deferred;" : "immediate;"
        } }
        Button { id: fail; onClicked: {
          view.sourceComponent=null
          view.setSource("Missing.qml")
        } }
      }`);
    const page=browser.context;
    await page.navigate(Bun.pathToFileURL(join(dir,'main.qml')).href);
    const text=()=>page.evaluate('document.body.innerText');
    const click=id=>page.evaluate('document.getElementById('+JSON.stringify(id)+').click()');
    async function until(value) {
      for(let i=0;i<100;i++) {
        if((await text()).includes(value))return;
        await Bun.sleep(20);
      }
      expect(await text()).toContain(value);
    }
    await click('start');
    await until('/1/1');
    await until('peer;');
    expect(await text()).toMatch(/pending;(first;peer;|peer;first;)\/1\/1/);
    await click('rename');
    await until('changed');
    await click('force');
    await until('now;sync;/1/1');
    await click('cancel');
    await until('now;sync;/0/0');
    await click('inlineLoad');
    await until('deferred;inline;/1/1');
    await click('fail');
    await until('/3/0');
    const result=await text();
    expect(result).not.toMatch(/stale|early|cancelled|immediate|late/);
    expect(result.match(/now;/g)).toHaveLength(1);
  } finally {
    browser.close();
    rmSync(dir,{recursive:true,force:true});
  }
},15000);

test('background component compilation reuses cache entries and invalidates imported files',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'async-compile-'));
  const root=Bun.pathToFileURL(join(dir,'main.qml')).href;
  const previous=process.env.BUNINU_QML_CACHE;
  process.env.BUNINU_QML_CACHE='js';
  const browser=await createBrowser({spareRenderer:false});
  try {
    await Bun.write(join(dir,'main.qml'),'import QtQuick\nItem { Loader { asynchronous:true; source:"Child.qml" } }');
    await Bun.write(join(dir,'Child.qml'),'import QtQuick\nItem { LabelItem {} }');
    const child=join(dir,'LabelItem.qml');
    await Bun.write(child,'import QtQuick\nText { text:"one" }');
    for (const [round,label] of ['one','one','changed'].entries()) {
      if (round===2) await Bun.write(child,'import QtQuick\nText { text:"changed" }');
      if (!round) await browser.context.navigate(root);
      else await browser.context.reload();
      for(let i=0;i<100;i++) {
        if((await browser.context.evaluate('document.body.innerText')).includes(label))break;
        await Bun.sleep(20);
      }
      expect(await browser.context.evaluate('document.body.innerText')).toContain(label);
      const {hits,misses,rebuilds}=await browser.context.evaluate('navigator.buninu.qmlCache');
      expect([hits,misses,rebuilds]).toEqual(round===1?[1,0,0]:[0,1,1]);
    }
  } finally {
    browser.close();
    if(previous===undefined)delete process.env.BUNINU_QML_CACHE;
    else process.env.BUNINU_QML_CACHE=previous;
    rmSync(dir,{recursive:true,force:true});
  }
},20000);
