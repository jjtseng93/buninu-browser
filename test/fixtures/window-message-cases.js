export async function windowMessageCases(){
  const out=[];
  async function run(target,own){
    const seen=[];let captured;
    const first=e=>{
      if(e.data!=='window-message-probe')return;
      captured=e;seen.push(['first',e instanceof own.MessageEvent,e.target===target,e.currentTarget===target,e.isTrusted,e.eventPhase,e.composedPath()[0]===target,e.source===window,e.origin===location.origin]);
      Promise.resolve().then(()=>seen.push(['microtask',e.currentTarget===target,e.eventPhase]));
    };
    const handler=e=>{if(e.data==='window-message-probe')seen.push(['handler']);};
    let last;
    target.addEventListener('message',first);target.onmessage=handler;
    try{
      await new Promise(resolve=>{
        last=e=>{if(e.data!=='window-message-probe')return;seen.push(['last']);setTimeout(resolve,0);};
        target.addEventListener('message',last);target.postMessage('window-message-probe','*');
      });
      seen.push(['after',captured.currentTarget===null,captured.eventPhase,captured.composedPath().length]);
    }finally{target.removeEventListener('message',first);target.removeEventListener('message',last);target.onmessage=null;}
    return seen;
  }
  out.push(await run(window,window));
  const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.srcdoc='<!doctype html>';document.body.append(frame);await ready;
  try{out.push(await run(frame.contentWindow,frame.contentWindow));}finally{frame.remove();}
  return out;
}
