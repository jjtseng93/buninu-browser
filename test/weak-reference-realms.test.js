import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {weakCases} from './fixtures/weak-realm-cases.js';
import expected from './fixtures/weak-realm-results.json' with {type:'json'};

test('weak reference intrinsics match Chromium document identity, validation and cross-frame operations',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://weak.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${weakCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);
