import {test,expect} from 'bun:test';
import {runPages} from './fixtures/message-port-transfer-atomicity.js';
test('Window and Worker mixed transfers remain atomic when message getters move a listed port',async()=>{
 const value={error:'DataCloneError',reads:1,bytes:4,contents:[1,2,3,4]};expect(await runPages()).toEqual({window:value,worker:value});
},40000);
