import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('UI event constructors and legacy initializers retain branded views', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://events.test/',source:'<!doctype html><body>'});
    expect(await host.call('evaluate', `(() => {
      for (const C of [UIEvent, MouseEvent, DragEvent, PointerEvent, FocusEvent, InputEvent, WheelEvent, KeyboardEvent]) {
        const order = [];
        const e = new C("test", {
          get detail() { order.push("detail"); return 4.9; },
          get view() { order.push("view"); return window; }
        });
        if (e.view !== window || e.detail !== 4 || order.join() !== "detail,view") return C.name;
        try { new C("test",{view:{}}); return "accepted invalid view"; }
        catch (error) { if (!(error instanceof TypeError)) return "wrong realm"; }
      }
      const mouse = new MouseEvent("test");
      mouse.initMouseEvent("click",true,true,window,2);
      if (mouse.view !== window || mouse.detail !== 2) return "mouse";
      mouse.initUIEvent("test",false,false,null,3);
      return mouse.view === null && mouse.detail === 3;
    })()`)).toBe(true);
  } finally { host.close(); }
});

test('programmatic clicks have the document view and no physical pointer', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://events.test/',source:'<!doctype html><button></button>'});
    expect(await host.call('evaluate', `(() => {
      const b = document.querySelector("button");
      let result;
      b.onclick = e => result = [e.isTrusted, e.view === window, e.pointerId, e.pointerType, e.detail];
      b.click();
      return result;
    })()`)).toEqual([false,true,-1,"",0]);
  } finally { host.close(); }
});
