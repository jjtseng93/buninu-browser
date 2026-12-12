import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('anchor visibility suppresses paint hits through intervening scroll clips and hidden anchors', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize', 320, 240, 1);
    await host.call('loadDocument', {url:'https://anchor.test/', contentType:'text/html', source:`
      <style>body{margin:0}#scroll{width:100px;height:80px;overflow:hidden}
      #anchor{anchor-name:--a;width:20px;height:20px;margin-top:20px}
      #popup{position:fixed;left:150px;top:20px;width:40px;height:30px;
      position-anchor:--a;position-visibility:anchors-visible;background:red}
      #spacer{height:200px}</style>
      <div id="scroll"><div id="anchor"></div><div id="spacer"></div></div>
      <div id="popup"><span style="visibility:visible">Popup</span></div>`});
    const hit = () => host.call('evaluate', "document.elementFromPoint(160,30)?.closest('#popup')?.id ?? null");
    expect(await host.call('evaluate', "CSS.supports('position-visibility','anchors-visible')")).toBe(true);
    expect(await hit()).toBe('popup');
    await host.call('evaluate', "document.getElementById('scroll').scrollTop=70");
    expect(await hit()).toBe(null);
    await host.call('evaluate', "document.getElementById('scroll').scrollTop=0");
    expect(await hit()).toBe('popup');
    await host.call('evaluate', "document.getElementById('anchor').style.visibility='hidden'");
    expect(await hit()).toBe(null);
    await host.call('evaluate', "document.getElementById('popup').style.positionVisibility='always'");
    expect(await hit()).toBe('popup');
    expect(await host.call('evaluate', `(()=>{
      const popup=document.getElementById('popup');
      const values=['always','anchors-visible','no-overflow','no-overflow anchors-visible','none','anchors-visible anchors-visible','always anchors-visible'];
      return values.map(value=>{popup.style.positionVisibility='always';popup.style.positionVisibility=value;return [CSS.supports('position-visibility',value),popup.style.positionVisibility,getComputedStyle(popup).positionVisibility]});
    })()`)).toEqual([[true,'always','always'],[true,'anchors-visible','anchors-visible'],[true,'no-overflow','no-overflow'],[true,'anchors-visible no-overflow','anchors-visible no-overflow'],[false,'always','always'],[false,'always','always'],[false,'always','always']]);
    await host.call('evaluate', "document.getElementById('popup').style.cssText+=';position-anchor:--missing;position-visibility:anchors-visible'");
    expect(await hit()).toBe('popup');
    await host.call('evaluate', "document.getElementById('popup').style.cssText+=';position-visibility:no-overflow;width:200px'");
    expect(await hit()).toBe(null);
    await host.call('evaluate', "document.getElementById('popup').style.width='40px'");
    expect(await hit()).toBe('popup');
  } finally { host.close(); }
}, 20000);

test('fixed anchor placement uses absolute and transformed anchor geometry inside shadow roots', async () => {
  const host = new RendererHost();
  try {
    await host.call('resize',320,240,1);
    await host.call('loadDocument',{url:'https://anchor.test/',contentType:'text/html',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const host=document.createElement('div');
      host.style.cssText='all:initial;position:fixed;inset:0;visibility:hidden;pointer-events:none';
      const root=host.attachShadow({mode:'closed'});
      const styles=[
        'position:absolute;left:23px;top:31px;width:10px;height:10px;anchor-name:--absolute',
        'position:fixed;left:anchor(--absolute left);top:anchor(--absolute bottom);width:10px;height:10px',
        'width:10px;height:10px;anchor-name:--probe;transform:translate(17px,19px)',
        'position:fixed;position-anchor:--probe;position-area:bottom;width:10px;height:10px'];
      const nodes=styles.map(style=>{const node=document.createElement('div');node.style.cssText=style;root.append(node);return node});
      document.documentElement.append(host);
      const rects=nodes.map(node=>{const r=node.getBoundingClientRect();return [r.left,r.top,r.width,r.height]});
      host.remove();return rects;
    })()`)).toEqual([[23,31,10,10],[23,41,10,10],[17,19,10,10],[17,29,10,10]]);
  } finally { host.close(); }
},20000);
