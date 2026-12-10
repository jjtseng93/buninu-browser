(()=>{
 const error=fn=>{try{return fn()}catch(e){return e.name}},d=Object.getOwnPropertyDescriptor(Error.prototype,'toString');
 const result={descriptor:[typeof d.value,typeof d.get,typeof d.set,d.writable,d.enumerable,d.configurable],
  function:[Error.prototype.toString.name,Error.prototype.toString.length,Object.getPrototypeOf(Error.prototype.toString)===Function.prototype,Object.hasOwn(Error.prototype.toString,'prototype'),Function.prototype.toString.call(Error.prototype.toString)],
  generic:[Error.prototype.toString.call({}),Error.prototype.toString.call({name:'A',message:'b'}),Error.prototype.toString.call({name:'',message:'b'}),error(()=>Error.prototype.toString.call(null)),error(()=>Error.prototype.toString.call(1)),error(()=>new Error.prototype.toString())],
  inheritance:[Object.hasOwn(TypeError.prototype,'toString'),Object.getPrototypeOf(TypeError.prototype)===Error.prototype],
  defaultValue:[new Error('m').toString(),new TypeError('m').toString()]};
 window.probeResult=result;
 const saved=Error.prototype.toString;Error.prototype.toString=function(){return 'changed'};result.override=[new Error().toString(),new TypeError().toString()];Error.prototype.toString=saved;
 const order=[];result.convert=Error.prototype.toString.call({get name(){order.push('name');return {toString(){order.push('name string');return 'N'}}},get message(){order.push('message');return {toString(){order.push('message string');return 'M'}}}});result.order=order;
 window.probeResult=result;
})()