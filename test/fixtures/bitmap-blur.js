import {strict as assert} from 'node:assert';
import {createPageRenderer} from '../../lib/renderer/page-renderer.js';

let hits = 0, damages = 0;
const renderer = await createPageRenderer({
  async fetchResource(url) {
    return {url, ok:true, body:new Uint8Array(await (await fetch(url)).arrayBuffer()), contentType:'image/png'};
  },
  trace(message) {
    if (message === 'filtered bitmap reused') hits++;
    if (message.includes(': paint damage ')) damages++;
  },
});
try {
  renderer.resize(320, 200, 1);
  renderer.setScripting("host");
  await renderer.loadDocument({url:'https://blur.test/',contentType:'text/html',source:`
    <style>body{margin:0;background:#8ca}section{margin:20px;width:200px;height:150px;isolation:isolate;overflow:hidden;border-radius:8px}
    img{display:block;width:230px;height:210px;transform:scale(1.2);opacity:0.3;filter:blur(24px)}
    i{position:absolute;left:48px;top:49px;width:15px;height:15px;background:red}</style>
    <section><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg=="></section><i></i>`});
  await renderer.whenLoaded();
  const capture = async color => {
    await renderer.evaluate(`document.body.style.background='${color}'`);
    return (await renderer.screenshot({format:'rgba'})).pixels.slice();
  };
  for (const scale of [1, 1.0947802197802199, 1.5]) {
    renderer.resize(320,200,scale);
    const original = await capture('red');
    const before = hits;
    assert(!Bun.deepEquals(original, await capture('blue')));
    assert(Bun.deepEquals(original, await capture('red')));
    assert(hits > before);
    const warmed = hits, previousDamage = damages;
    await renderer.evaluate("document.querySelector('i').style.background='green'");
    assert(!Bun.deepEquals(original, (await renderer.screenshot({format:'rgba'})).pixels));
    await renderer.evaluate("document.querySelector('i').style.background='red'");
    assert(Bun.deepEquals(original, (await renderer.screenshot({format:'rgba'})).pixels));
    assert(damages > previousDamage, 'the overlay must exercise a partial repaint');
    assert(hits > warmed, 'damage clipping must not invalidate a full blur snapshot');
  }
} finally { renderer.dispose(); }
