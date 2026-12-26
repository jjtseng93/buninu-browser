const maxFloat=3.4028234663852886e38;

// Each context owns one worklet global and processor registry. Keep the
// module map and any mutable globals separate from the document. The CPU
// audio graph calls process() directly once per render quantum.
export function audioWorkletFactory({loader,MessageChannel,DOMException,clone}) {
  const ports=new WeakMap();
  function create(rate){
    const registry=new Map(),channels=new Set();
    let frame=0,construction=null;
    class AudioWorkletProcessor {
      constructor(){
        if(!construction||new.target!==construction.Constructor)throw new TypeError('Illegal constructor');
        ports.set(this,construction.port);
        construction=null;
      }
      get port(){
        if(!ports.has(this))throw new TypeError('Illegal invocation');
        return ports.get(this);
      }
    }
    function registerProcessor(name,Constructor){
      name=String(name);
      if(!name||registry.has(name))throw new DOMException('Empty or duplicate processor name','NotSupportedError');
      if(typeof Constructor!=='function'||!Constructor.prototype)throw new TypeError('A processor constructor is required');
      const parameters=new Map();
      for(const field of Constructor.parameterDescriptors??[]){
        if(field.name===undefined)throw new TypeError('Missing parameter name');
        const key=String(field.name),value=Number(field.defaultValue??0),min=Number(field.minValue??-maxFloat),
          max=Number(field.maxValue??maxFloat),rate=String(field.automationRate??'a-rate');
        if(parameters.has(key)||!(min<=value&&value<=max))throw new DOMException('Invalid AudioParam descriptor','NotSupportedError');
        if(!['a-rate','k-rate'].includes(rate))throw new TypeError('Invalid automation rate');
        parameters.set(key,{value,min,max,rate});
      }
      registry.set(name,{Constructor,parameters});
    }
    const {api,dispose}=loader.createScope('audio',{AudioWorkletProcessor,registerProcessor},{
      sampleRate:{get:()=>rate},currentFrame:{get:()=>frame},currentTime:{get:()=>frame/rate},
    });
    return {
      api,
      instantiate(name,options){
        const entry=registry.get(name);
        if(!entry)throw new DOMException('Unknown audio processor','InvalidStateError');
        const data=clone(options);
        const {port1,port2}=new MessageChannel();
        let processor;
        try{
          construction={Constructor:entry.Constructor,port:port2};
          processor=new entry.Constructor(data);
          if(!ports.has(processor))throw new TypeError('Expected an AudioWorkletProcessor');
        }catch(error){port1.close();port2.close();throw error}
        finally{construction=null}
        channels.add(port2);
        return {port:port1,parameters:entry.parameters,process(at,inputs,outputs,parameters){
          frame=at;
          return processor.process(inputs,outputs,parameters);
        }};
      },
      dispose(){
        dispose();
        for(const port of channels)port.close();
        channels.clear();
        registry.clear();
      },
    };
  }
  return {create,Worklet:loader.Worklet,AudioWorklet:loader.AudioWorklet};
}
