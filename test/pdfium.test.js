import {test,expect} from "bun:test";
import {createPdfSession} from "../lib/pdf/session.js";
import {pdfDocument, pdfChannel} from "../lib/pdf/channel.js";
import {checkPdfium} from "../tools/check-pdfium.js";
import {pdfBytes} from "./fixtures/pdf.js";

async function withPdf(bytes, fn) {
  const {request,close} = createPdfSession(bytes);
  try { return await fn(request, await request({type:"open"})); }
  finally { close(); }
}
const pixel = ({pixels,width},x,y) => [...pixels.slice((y*width+x)*4, (y*width+x)*4+4)];
const sheet = (index, turns=0, annotations=[]) => ({index,turns,annotations});
const mark = (kind, top) => ({kind,turns:0,points:[[.5,top],[.75,top+.1]],color:"#0000ff",width:4});
const stamp = () => ({...mark("text",0.72), text:"繁體中文 ❤️ 👍🏽 👩‍💻 🇹🇼",
  stamp:{width:8,height:8,pixels:new Uint8Array(8*8*4).map((_,i) => [9,180,50,255][i%4])}});

test("the shipped PDFium bindings, wasm and licenses match the pinned npm release", async () => {await checkPdfium();});

test("PDFium reads text, CJK fallback glyphs, geometry and opaque RGBA pages", async () => {
  await withPdf(pdfBytes(["Hello"],{cjk:true}), async (request,meta) => {
    expect(meta).toEqual({pages:[{width:320,height:240}],canEdit:true,canCopy:true});
    const {text,boxes} = await request({type:"text", index:0, geometry:true});
    expect(text).toContain("Hello");
    expect(text).toContain("繁體中文");
    expect(boxes.length).toBe(text.length*4);
    expect(boxes[0]).toBeCloseTo(0.07,1);
    const image = await request({type:"render",index:0,width:320});
    expect(pixel(image,30,200)[0]).toBeGreaterThan(210);
    expect(pixel(image,30,200)[2]).toBeLessThan(70);
    expect(pixel(image,300,221)).toEqual([255,255,255,255]);
    expect(image.pixels.slice(66*320*4,88*320*4).filter(v=>v<150).length).toBeGreaterThan(400);
    const rotated = await request({type:"render",index:0,turns:1,width:240});
    expect(rotated.height).toBe(320);
    expect(pixel(rotated,40,30)).toEqual(pixel(image,30,200));
  });
},20000);

test("saved annotations, reordering, deletion and rotation survive reopening without changing the source", async () => {
  const bytes = pdfBytes(), before = bytes.slice();
  const annotations = [mark("highlight",.1),mark("line",.25),mark("rect",.4),mark("pen",.55),stamp()];
  const pages = [sheet(2,1),sheet(0,0,annotations)];
  const edited = await withPdf(bytes,async request => {
    const data = await request({type:"save",pages});
    expect((await request({type:"text",index:1})).text).toContain("Page two");
    const source = await request({type:"render",index:0,width:320});
    expect(pixel(source,200,185)).toEqual([255,255,255,255]);
    const clean = await request({type:"save",pages:[sheet(0)]});
    expect(clean.byteLength).toBeLessThan(data.byteLength);
    return data;
  });
  expect(bytes).toEqual(before);
  await withPdf(edited,async (request,meta) => {
    expect(meta.pages).toEqual([{width:240,height:320},{width:320,height:240}]);
    expect((await request({type:"text",index:0})).text).toContain("Page three");
    expect((await request({type:"text",index:1})).text).toContain("Page one");
    const img = await request({type:"render",index:1,width:320});
    expect(pixel(img,200,36)[0]).toBeLessThan(210);
    expect(pixel(img,200,36)[2]).toBe(255);
    for (const y of [72,96,144]) expect(pixel(img,200,y)).toEqual([0,0,255,255]);
    expect(pixel(img,200,185)).toEqual([9,180,50,255]);
  });
  // PDF literal strings escape the 0x0d byte in U+200D as a backslash-r.
  const encoded = Buffer.from("\uFEFF"+stamp().text,"utf16le").swap16().toString("latin1").replaceAll("\r","\\r");
  expect(Buffer.from(edited).toString("latin1")).toContain("/Contents(" + encoded + ")");
},20000);

test("stamp geometry honors PDF crop, existing rotation and later turns", async () => {
  const bytes = pdfBytes(["Test"],{rotated:true});
  const edited = await withPdf(bytes,async (request,{pages}) => {
    expect(pages[0]).toEqual({width:220,height:300});
    return request({type:"save",pages:[sheet(0,3,[stamp()])]});
  });
  await withPdf(edited, async request => {
    const img = await request({type:"render",index:0,width:300});
    expect(img.height).toBe(220);
    expect(pixel(img,230,80)).toEqual([9,180,50,255]);
    expect(pixel(img,190,80)).toEqual([255,255,255,255]);
  });
},20000);

test("invalid PDFs, bad edits and stale IPC cannot corrupt an open session", async () => {
  const options = {type:"open"};
  const bad = createPdfSession(new TextEncoder().encode("%PDF-1.4\nno pages"));
  try { await expect(bad.request(options)).rejects.toThrow("Invalid"); } finally { bad.close(); }
  await withPdf(pdfBytes(),async request=>{
    for (const pages of [[],[sheet(0),sheet(0)],[sheet(9)],[sheet(0,4)],[sheet(0,0,[mark("pen",NaN)])]])
      await expect(request({type:"save",pages})).rejects.toThrow();
    const many = Array(2001).fill(mark("rect",.2));
    await expect(request({type:"save",pages:[sheet(0,0,many)]})).rejects.toThrow("Too many annotations");
    const image = {...stamp(),stamp:{width:1024,height:1024,pixels:new Uint8Array(4*1024*1024)}};
    await expect(request({type:"save",pages:[sheet(0,0,Array(9).fill(image))]})).rejects.toThrow("32 MiB");
    await expect(request({type:"render",index:-1,width:200})).rejects.toThrow();
    expect((await request({type:"text",index:0})).text).toContain("Page one");
  });
  const file = pdfDocument({name:"x.pdf",bytes:pdfBytes()},"https://test/x",null);
  await expect(file.request({type:"save"})).rejects.toThrow("disabled");
  file.close();
  let packet;
  const channel = pdfChannel(data=>packet=data);
  channel.reset(1);
  const pending = channel.request(options);
  channel.reset(2);
  await expect(pending).rejects.toThrow("closed");
  channel.receive({...packet,result:123});
},20000);
