import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('computed Typed OM follows stylesheet registrations while specified values stay unparsed', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://typed.test/', source:'<div id="box" style="--size:0"></div>'});
    expect(await host.call('evaluate', `(() => {
      const box=document.getElementById('box'), map=box.computedStyleMap();
      const result=[map.get('--size').constructor.name];
      const sheet=document.createElement('style');
      sheet.textContent='@property --size { syntax: "<length>"; inherits: false; initial-value: 10px; }';
      document.head.append(sheet);
      result.push(map.get('--size').constructor.name,map.get('--size').unit,map.get('--size').value);
      result.push(box.attributeStyleMap.get('--size').constructor.name);
      sheet.textContent='@property --size { syntax: "<integer>"; inherits: false; initial-value: 10; }';
      result.push(map.get('--size').unit);
      sheet.remove();
      result.push(map.get('--size').constructor.name);
      CSS.registerProperty({name:'--size',syntax:'<number>',inherits:false,initialValue:'7'});
      result.push(map.get('--size').unit);
      return result;
    })()`)).toEqual(['CSSUnparsedValue','CSSUnitValue','px',0,'CSSUnparsedValue','number','CSSUnparsedValue','number']);
  } finally { await host.close(); }
},30000);
