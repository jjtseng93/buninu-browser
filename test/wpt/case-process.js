import {resolve} from 'node:path';
import {officialURL} from './official-url.js';

export function launchCase(item,resultPath,budget,root,stderr='ignore'){
  const shell=!!item.meta?.jsshell;
  const runner=resolve('test/wpt',shell?'shell-case.js':'official-case.js');
  const args=[process.execPath,runner,officialURL(item),resultPath,String(budget),root];
  const options={stdout:'ignore',stderr,detached:true};
  if(shell){
    args.push(JSON.stringify(item.meta.script_metadata??[]));
    options.env={...process.env,BUN_JSC_useWasmMemory64:process.env.BUNINU_WASM_MEMORY64==='0'?'0':'1'};
  }
  return Bun.spawn(args,options);
}
