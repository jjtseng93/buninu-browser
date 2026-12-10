import {test,expect} from 'bun:test';
import {runPages} from './fixtures/message-port-transfer-atomicity.js';
test('Window and Worker reentrant port failures follow Chromium buffer finalization order',async()=>{
 const value={error:'DataCloneError',reads:1,bytes:0,contents:null};expect(await runPages()).toEqual({window:value,worker:value});
},40000);
