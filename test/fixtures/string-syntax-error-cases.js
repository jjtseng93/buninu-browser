(async()=>{
 const rows=[],run=(name,fn,realm=globalThis)=>{try{rows.push({name,value:fn()})}catch(error){rows.push({name,errorName:error.name,message:error.message,prototype:Object.getPrototypeOf(error)===realm.SyntaxError.prototype})}};
 const sources=["'abc",'"abc',"x='abc",'x="abc',"if(true){'abc","let x = 'a\nb'","let x = 'a\rb'","let x = 'a\\\n","function f(){ return 'abc","//prefix\n'x",'/*\'*/ "abc',"\"use strict\"; 'abc"];
 for(const [index,source]of sources.entries()){
  run('direct-'+index,()=>eval(source));run('indirect-'+index,()=>(0,eval)(source));
 }
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;const other=frame.contentWindow;
 run('foreign',()=>other.eval("x='"),other);
 for(const reason of [new SyntaxError('Unexpected EOF'),new other.SyntaxError('Unterminated string constant'),{message:'Unexpected EOF'},undefined]){
  try{eval('throw reason')}catch(error){rows.push({name:'authorThrow',same:error===reason})}
 }
 run('validEscapedQuote',()=>eval("'a\\\'b'"));
 run('validContinuation',()=>eval("'a\\\nb'"));
 frame.remove();window.probeResult=rows;
})()
