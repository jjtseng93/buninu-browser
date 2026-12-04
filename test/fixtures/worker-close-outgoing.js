// A real MessagePort task witnesses that the worker reached close(). Its
// following timer is a turn barrier, not a timeout accepted as a test pass.
export const closeMessagesSource=`onmessage=e=>{
 postMessage('first');postMessage('second');
 e.ports[0].postMessage('witness');
 close();
};`;
export const closeMessagesPage=`new Promise((resolve,reject)=>{
 const messages=[],channel=new MessageChannel();
 const worker=new Worker('/close.js');
 const timeout=setTimeout(()=>reject(Error('worker did not reach close witness')),5000);
 worker.onerror=e=>reject(Error(e.message));worker.onmessage=e=>messages.push(e.data);
 channel.port1.onmessage=e=>{
  if(e.data!=='witness'){reject(Error('invalid worker witness'));return;}
  setTimeout(()=>{clearTimeout(timeout);channel.port1.close();worker.terminate();resolve({witness:true,messages});},0);
 };
 worker.postMessage('start',[channel.port2]);
})`;
