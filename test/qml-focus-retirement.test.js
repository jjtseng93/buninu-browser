import {test,expect} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBrowser} from '../lib/headless-shell.js';

test('retiring a focused QML editor returns keys to its live scope without stealing another editor',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'qml-focus-retire-'));
 const path=join(dir,'main.qml');
 await Bun.write(path,`import QtQuick
Rectangle { width:400; height:300
 FocusScope { id: scope; anchors.fill:parent; focus:true
  property int moves:0
  property int presses:0
  PointHandler { onActiveChanged: if(active) scope.presses++ }
  Keys.onPressed: event => { if(event.key===Qt.Key_Down){moves++;event.accepted=true} }
  TextInput { id: editor; width:100;height:30;focus:true;text:"name" }
  TextInput { id: other; y:50;width:100;height:30;text:"other" }
  Loader { id: loader; y:100;sourceComponent: Component { TextInput {width:100;height:30;text:"loaded"} } }
  Component.onCompleted: {globalThis.fixture={scope:scope,editor:editor,other:other,loader:loader}}
 }
}`);
 const browser=await createBrowser({spareRenderer:false});const c=browser.context;
 const wait=async expr=>{for(let i=0;i<80;i++){if(await c.evaluate(expr))return;await Bun.sleep(20)}throw Error('focus did not settle: '+expr)};
 try{
  await c.navigate(Bun.pathToFileURL(path).href);
  await c.evaluate('fixture.editor.forceActiveFocus();fixture.editor.visible=false');
  await wait('fixture.scope.activeFocus && document.activeElement.tagName!=="BODY"');
  await c.press('ArrowDown');expect(await c.evaluate('fixture.scope.moves')).toBe(1);
  await c.evaluate('fixture.loader.item.forceActiveFocus();fixture.loader.active=false');
  await wait('fixture.scope.activeFocus && document.activeElement.tagName!=="BODY"');
  await c.press('ArrowDown');expect(await c.evaluate('fixture.scope.moves')).toBe(2);
  await c.evaluate('fixture.editor.visible=true;fixture.editor.forceActiveFocus();fixture.editor.visible=false;fixture.other.forceActiveFocus()');
  await wait('fixture.other.activeFocus');await Bun.sleep(40);
  expect(await c.evaluate('fixture.other.activeFocus')).toBe(true);
  await c.evaluate('__qmlRuntime.element(fixture.other).addEventListener("mousedown",e=>e.stopPropagation())');
  await c.click(20,60);
  expect(await c.evaluate('fixture.scope.presses')).toBe(1);
  expect(await c.evaluate('fixture.other.activeFocus')).toBe(true);
 }finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
},30000);

test('showing a panel and requesting focus in one action delivers keys immediately', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qml-focus-open-'));
  const path = join(dir, 'main.qml');
  await Bun.write(path, `import QtQuick
Rectangle { width:400; height:300
  TextInput { id: editor; focus:true; text:"before" }
  Item { id: panel
    property bool opened: false
    visible: opened
    enabled: opened
    Item { id: keys
      Keys.onPressed: event => {
        if (event.key === Qt.Key_Escape) {
          panel.opened=false
          editor.forceActiveFocus()
          event.accepted=true
        }
      }
    }
    function show() { opened=true; keys.forceActiveFocus(); return keys.activeFocus }
  }
  Component.onCompleted: {globalThis.fixture={editor:editor,panel:panel,keys:keys}}
}`);
  const browser = await createBrowser({ spareRenderer:false });
  const page = browser.context;
  try {
    await page.navigate(Bun.pathToFileURL(path).href);
    expect(await page.evaluate('fixture.keys.forceActiveFocus();fixture.editor.activeFocus')).toBe(true);
    expect(await page.evaluate('fixture.panel.show()')).toBe(true);
    await page.press('Escape', { code:'Escape' });
    expect(await page.evaluate('!fixture.panel.opened && fixture.editor.activeFocus')).toBe(true);
    expect(await page.evaluate('fixture.editor.visible=false;fixture.panel.show()')).toBe(true);
    expect(await page.evaluate('fixture.editor.visible=true;fixture.editor.forceActiveFocus();fixture.editor.activeFocus')).toBe(true);
  } finally {
    await browser.close();
    rmSync(dir, {recursive:true, force:true});
  }
}, 30000);
