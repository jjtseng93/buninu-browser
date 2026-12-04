export const origin='https://worker-origin.test';
export const workerSource=`postMessage({href:location.href,documentType:typeof document});`;
export function blankPage(url){return `new Promise((resolve,reject)=>{
 const frame=document.createElement('iframe');document.body.appendChild(frame);
 const timer=setTimeout(()=>{frame.remove();reject(Error('blank worker timeout'));},5000);
 const done=value=>{clearTimeout(timer);frame.remove();resolve(value);};
 try{
  const worker=new frame.contentWindow.Worker(${JSON.stringify(url)});
  worker.onmessage=e=>done({phase:'message',data:e.data});
  worker.onerror=e=>done({phase:'error',message:e.message});
 }catch(error){done({phase:'constructor',name:error.name});}
})`;}
export function srcdocPage(url,{sandbox=false}={}){
 const child=`try{
  const worker=new Worker(${JSON.stringify(url)});
  worker.onmessage=e=>{parent.postMessage({phase:'message',data:e.data},'*');worker.terminate();};
  worker.onerror=e=>{parent.postMessage({phase:'error',message:e.message},'*');worker.terminate();};
 }catch(error){parent.postMessage({phase:'constructor',name:error.name},'*');}`;
 return `new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe');
  const cleanup=()=>{clearTimeout(timer);removeEventListener('message',receive);frame.remove();};
  const receive=e=>{cleanup();resolve(e.data);};
  const timer=setTimeout(()=>{cleanup();reject(Error('srcdoc worker timeout'));},5000);
  addEventListener('message',receive);
  ${sandbox?"frame.setAttribute('sandbox','allow-scripts');":''}
  frame.srcdoc=${JSON.stringify('<script>'+child+'</script>')};document.body.appendChild(frame);
 })`;
}
