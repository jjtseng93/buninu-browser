import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('only unnamespaced SVG presentation attributes feed the cascade', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://svg.test/', source:
      '<!doctype html><style>.override{opacity:.9}</style><svg><path d="M0 0h10v10z"/></svg>'});
    expect(await host.call('evaluate', `(() => {
      const path = document.querySelector('path'), values = [];
      function record() {
        const style = getComputedStyle(path);
        values.push([style.opacity, style.fill, path.getAttribute('opacity')]);
      }
      path.setAttributeNS('urn:custom','opacity','0.2');
      path.setAttributeNS('urn:custom','fill','red');
      record();
      path.setAttributeNS(null,'opacity','0.4');
      record();
      path.setAttribute('class','override');
      record();
      path.removeAttribute('class');
      path.removeAttributeNS(null,'opacity');
      record();
      return values;
    })()`)).toEqual(['1','0.4','0.9','1'].map(opacity => [opacity,'rgb(0, 0, 0)','0.2']));
  } finally { host.close(); }
});

test('SVG paint computes inherited lengths and resolves the dash pattern against each local viewBox',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://paint.test/doc/',source:`<!doctype html>
      <svg width="200" height="200" viewBox="0 0 200 200">
        <g stroke="blue" fill="none" stroke-width="10%" stroke-dasharray="10% 5%" stroke-linecap="butt">
          <path id="outer" d="M 0 50 H 100"/>
          <svg width="100" height="100" viewBox="0 0 100 100"><path id="inner" d="M 0 50 H 100"/></svg>
        </g>
      </svg>`});
    expect(await host.call('evaluate',`(()=>{
      const path=document.getElementById('outer'),inner=document.getElementById('inner');
      const hit=(node,x,y)=>node.isPointInStroke({x,y});
      const out=[hit(path,5,57),hit(inner,5,57),hit(path,12,50),hit(inner,12,50)];
      const style=path.style;
      style.strokeDasharray='10px 20% calc(5px + 1em)';
      style.strokeDasharray='-1px, 3px';
      style.fontSize='12px';
      style.strokeDashoffset='calc(10px - 1em)';
      style.paintOrder='stroke fill markers';
      style.marker='url("m.svg#start")';
      const css=getComputedStyle(path);
      out.push(css.strokeWidth,css.strokeDasharray,css.strokeDashoffset,css.paintOrder,css.marker);
      style.markerEnd='none';
      out.push(getComputedStyle(path).marker,style.marker);
      style.removeProperty('marker');
      out.push(style.markerStart,style.markerMid,style.markerEnd);
      return out;
    })()`)).toEqual([true,false,true,false,'10%','10px, 20%, 17px','-2px','stroke',
      'url("https://paint.test/doc/m.svg#start")','','','','','']);
  }finally{host.close()}
},30000);
