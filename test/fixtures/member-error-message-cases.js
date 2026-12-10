(async()=>{
 const rows=[],run=(name,fn)=>{try{rows.push({name,value:fn()})}catch(error){rows.push({name,errorName:error.name,message:error.message})}};
 run('functionReceiver',()=>Function.prototype.toString.call(null));
 run('syntax',()=>eval("x='"));
 run('undefinedMember',()=>{var z9p3;return z9p3.y});
 run('nullMember',()=>null.x);
 run('arrayLength',()=>new Array(-1));
 run('missingReference',()=>eval("z8p1.p8='x'"));
 run('numberRadix',()=>(1).toString(0));
 let hooks=0;const obj={[Symbol.toPrimitive](){hooks++;throw 1}},func=function sample(){},proxy=new Proxy({},{get(){hooks++;throw 2}});
 for(const [label,key]of [['word','name'],['quote',"a'b"],['doubleQuote','a"b'],['newline','a\nb'],['empty',''],['number',1],['negativeZero',-0],['undefined',undefined],['null',null],['boolean',false],['bigint',2n],['symbol',Symbol('key')],['object',obj],['function',func],['proxy',proxy]]){
  for(const [base,receiver]of [['null',null],['undefined',undefined]])run(base+'-'+label,()=>receiver[key]);
 }
 rows.push({name:'coercionHooks',value:hooks});
 run('callMember',()=>null.value());run('optional',()=>null?.value());
 for(const [name,receiver]of [['object',{}],['number',1],['symbol',Symbol()],['proxy',proxy]])run('function-'+name,()=>Function.prototype.toString.call(receiver));
 rows.push({name:'finalHooks',value:hooks});
 window.probeResult=rows.filter(row=>!['syntax','functionReceiver','function-object','function-number','function-symbol','function-proxy'].includes(row.name)).map(row=>/^(null|undefined)-(object|function|proxy)$/.test(row.name)?{name:row.name,errorName:row.errorName}:row);
})()
