// Keep the native aggregation algorithm and its jobs/iterator closing. Its
// newly allocated results cross into the document at the capability resolve
// call, before a custom constructor can observe them. No extra .then reaction
// is installed, so rejection ownership and microtask ordering stay native.
export function installPromiseAggregates(Local,Base,{arrayPrototype,objectPrototype,functionPrototype}) {
  for(const name of ['all','allSettled']) {
    const operation=Base[name];
    const expose=values=>{
      Object.setPrototypeOf(values,arrayPrototype);
      if(name==='allSettled')for(let index=0;index<values.length;index++)
        Object.setPrototypeOf(values[index],objectPrototype);
    };
    // For the document's intrinsic constructor the capability executor is
    // private. Share this adapter across calls and keep each resolve pair
    // in its own closure. The author can still replace Promise.resolve,
    // which must be read once per operation with the original receiver.
    class LocalCapability extends null {
      constructor(executor) {
        return new Local((resolve,reject) => executor(values => {
          expose(values);
          return resolve(values);
        }, reject));
      }
      static get resolve() {
        const method = Local.resolve;
        return typeof method === 'function' ? value => Reflect.apply(method, Local, [value]) : method;
      }
    }
    const method={[name](iterable){
      const Constructor=this;
      if(Constructor===Local)return Reflect.apply(operation,LocalCapability,[iterable]);
      if(typeof Constructor!=='function')return Reflect.apply(operation,Constructor,[iterable]);
      // A separate target avoids Proxy invariants on an author's frozen
      // C.resolve property. Only the native algorithm sees this adapter.
      const adapter=new Proxy(function(){},{
        construct(_target,args){
          const executor=args[0];
          // The native aggregation operation has just created this executor.
          Object.setPrototypeOf(executor,functionPrototype);
          const forwarded=new Proxy(executor,{
            apply(target,receiver,callbacks){
              const resolve=callbacks[0];
              if(typeof resolve==='function')callbacks[0]=new Proxy(resolve,{
                apply(target,receiver,values){
                  expose(values[0]);
                  return Reflect.apply(target,receiver,values);
                },
              });
              return Reflect.apply(target,receiver,callbacks);
            },
          });
          // Preserve the actual newTarget and the executor's call shape.
          return Reflect.construct(Constructor,[forwarded],Constructor);
        },
        get(_target,key){
          const value=Reflect.get(Constructor,key,Constructor);
          if(key!=='resolve'||typeof value!=='function')return value;
          return new Proxy(value,{apply(target,_receiver,args){return Reflect.apply(target,Constructor,args);}});
        },
      });
      return Reflect.apply(operation,adapter,[iterable]);
    }}[name];
    Object.defineProperty(Local,name,{value:method,writable:true,configurable:true});
  }
}
