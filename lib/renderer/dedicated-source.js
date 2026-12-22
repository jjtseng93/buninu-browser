// Build only the fixed, trusted engine entry. Page source never reaches
// Bun's compiler or its module resolver. The renderer loads this from a blob.
let cached;
export function dedicatedWorkerSource(){
  return cached??=build().catch(error=>{cached=null;throw error});
}
async function build(){
  const entry=new URL('./dedicated-entry.js',import.meta.url);
  const result=await Bun.build({entrypoints:[Bun.fileURLToPath(entry)],target:'bun',format:'esm',write:false});
  if(!result.success||result.outputs.length!==1)throw Error('Could not bundle worker engine');
  return result.outputs[0].text();
}
