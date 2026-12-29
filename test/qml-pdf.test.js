import {expect,test} from 'bun:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBrowser} from '../lib/headless-shell.js';
import {pdfBytes} from './fixtures/pdf.js';

test('QtQuick.Pdf shares a local document, changes frames and drops stale images on unload or failure', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qml-pdf-'));
  const browser = await createBrowser({spareRenderer:false,rendererTimeout:30000});
  const page = browser.context;
  const run = code => page.evaluate(code);
  const click = id => run('document.getElementById('+JSON.stringify(id)+').click()');
  const status = () => run('document.getElementById("result").textContent');
  const wait = async expected => {
    for (let i=0;i<240;i++) {
      if (await status() === expected) return;
      await Bun.sleep(35);
    }
    expect(await status()).toBe(expected);
  };
  try {
    await Bun.write(join(dir,'測 試.pdf'),pdfBytes());
    await Bun.write(join(dir,'portrait.pdf'),pdfBytes(['new'],{rotated:true}));
    await Bun.write(join(dir,'broken.pdf'),'not a PDF');
    const path = join(dir,'main.qml');
    await Bun.write(path,`import QtQuick
      import QtQuick.Controls
      import QtQuick.Pdf
      Item {
        width:640; height:360
        PdfDocument { id: book; source: "測 試.pdf" }
        PdfPageImage {
          id: page
          document: book
          width: 300; height: 180
          sourceSize: Qt.size(160 * Screen.devicePixelRatio, 0)
          fillMode: Image.PreserveAspectFit
          retainWhileLoading: true
        }
        PdfPageImage {
          id: other; x:340; width:220; height:180
          document: book; currentFrame: 1
          sourceSize: Qt.size(0, 90)
        }
        Text {
          id: result; y:220
          text: [book.status, book.pageCount, page.status, other.status, page.frameCount,
            page.currentFrame, page.implicitWidth, other.implicitHeight, book.pagePointSize(0).width].join("/")
        }
        Button { id: flip; onClicked: page.currentFrame=1 }
        Button { id: race; onClicked: { page.currentFrame=2; page.currentFrame=1; page.currentFrame=0 } }
        Button { id: broken; onClicked: book.source="broken.pdf" }
        Button { id: portrait; onClicked: { book.source="missing.pdf"; book.source="portrait.pdf" } }
        Button { id: clear; onClicked: book.source="" }
        Button { id: remote; onClicked: book.source="https://invalid.test/remote.pdf" }
      }`);
    await page.resize(640,360,2);
    await page.navigate(Bun.pathToFileURL(path).href);
    await wait("2/3/1/1/3/0/320/90/320");
    expect(await run(`[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height])`)).toEqual([[320,240],[120,90]]);
    expect(await run(`document.querySelector('#page canvas').style.width`)).toBe("240px");
    const pixels = () => run("document.querySelector('#page canvas').toDataURL()");
    const first = await pixels();
    await click('flip');
    await wait("2/3/1/1/3/1/320/90/320");
    expect(await pixels()).not.toBe(first);
    await click('race');
    await wait("2/3/1/1/3/0/320/90/320");
    expect(await pixels()).toBe(first);
    await page.resize(640,360,1);
    await wait("2/3/1/1/3/0/160/90/320");
    await click('broken');
    await wait("4/0/3/3/0/0/0/0/0");
    expect(await run('document.querySelectorAll("canvas").length')).toBe(0);
    await click('portrait');
    await wait("2/1/1/1/1/0/160/90/220");
    await click('clear');
    await wait("0/0/0/0/0/0/0/0/0");
    expect(await run('document.querySelectorAll("canvas").length')).toBe(0);
    await click('remote');
    await wait("4/0/3/3/0/0/0/0/0");
  } finally {
    await browser.close();
    await rm(dir,{recursive:true,force:true});
  }
},60000);
