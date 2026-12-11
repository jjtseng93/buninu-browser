import {webGLConstants} from './context.js';
import {webGLMethods,webGL2Methods} from './interface-methods.js';
import {encodingString} from '../encoding-string.js';
import {uncloneableFacade} from '../uncloneable.js';

// Backend contexts and resources never become page objects. Each document
// owns mutable interface prototypes; the shared map permits branded methods
// to be borrowed across same-origin realms without trusting page properties.
const records=new WeakMap();
const resourceNames=['WebGLBuffer','WebGLShader','WebGLProgram','WebGLUniformLocation',
  'WebGLTexture','WebGLFramebuffer','WebGLRenderbuffer','WebGLVertexArrayObject',
  'WebGLActiveInfo','WebGLShaderPrecisionFormat'];
const resultTypes={getActiveAttrib:'WebGLActiveInfo',getActiveUniform:'WebGLActiveInfo',
  getShaderPrecisionFormat:'WebGLShaderPrecisionFormat'};
const extensionNames=new Map([
  ['webgl_debug_renderer_info','WebGLDebugRendererInfo'],
  ['oes_element_index_uint','OESElementIndexUint'],
]);
const extensionConstants=new Map([
  ['WebGLDebugRendererInfo',{UNMASKED_VENDOR_WEBGL:0x9245,UNMASKED_RENDERER_WEBGL:0x9246}],
  ['OESElementIndexUint',{}],
]);

export function createWebGLInterfaces({typeError=message=>new TypeError(message),arrayPrototype=()=>Array.prototype,
  objectPrototype=()=>Object.prototype}={}) {
  const interfaces={},wrappers=new WeakMap(),extensionPrototypes=new Map();
  function define(name) {
    const Interface={[name]:function(){throw typeError('Illegal constructor');}}[name];
    Object.defineProperty(Interface.prototype,Symbol.toStringTag,{value:name,configurable:true});
    interfaces[name]=Interface;
    return Interface;
  }
  function require(value,name) {
    const record=records.get(value);
    if(record?.name!==name)throw typeError('Illegal invocation');
    return record;
  }
  function expose(value,name) {
    if(value===null||typeof value!=='object')return value;
    const prior=records.get(value);
    if(prior)value=prior.raw;
    if(Array.isArray(value))return Object.setPrototypeOf(value,arrayPrototype());
    name??=Object.getOwnPropertyDescriptor(value,Symbol.toStringTag)?.value;
    const extension=extensionConstants.has(name);
    if(!extension&&!Object.hasOwn(interfaces,name))return value;
    let result=wrappers.get(value);
    if(!result){
      let prototype=interfaces[name]?.prototype;
      if(extension){
        prototype=extensionPrototypes.get(name);
        if(!prototype){
          // LegacyNoInterfaceObject: each realm has the interface prototype,
          // without an exposed constructor or an own constructor property.
          prototype=Object.create(objectPrototype());
          for(const [key,constant] of Object.entries(extensionConstants.get(name)))
            Object.defineProperty(prototype,key,{value:constant,enumerable:true});
          Object.defineProperty(prototype,Symbol.toStringTag,{value:name,configurable:true});
          extensionPrototypes.set(name,prototype);
        }
      }
      result=Object.create(prototype);
      if(extension)result=uncloneableFacade(result);
      records.set(result,{raw:value,name,expose});
      wrappers.set(value,result);
    }
    return result;
  }
  for(const name of resourceNames)define(name);
  for(const [name,fields] of [
    ['WebGLActiveInfo',['name','size','type']],
    ['WebGLShaderPrecisionFormat',['rangeMin','rangeMax','precision']],
  ])for(const field of fields)Object.defineProperty(interfaces[name].prototype,field,{
    configurable:true,enumerable:true,get(){return require(this,name).raw[field];},
  });
  for(const version of [1,2]) {
    const name=version===1?'WebGLRenderingContext':'WebGL2RenderingContext',Interface=define(name);
    for(const [key,value] of Object.entries(webGLConstants(version===2)))
      for(const target of [Interface,Interface.prototype])Object.defineProperty(target,key,{value,enumerable:true});
    const methods=version===1?webGLMethods:{...webGLMethods,...webGL2Methods};
    for(const [method,arity] of Object.entries(methods)) {
      const call={[method](...args){
        const record=require(this,name);
        if(args.length<arity)throw typeError(`Not enough arguments for ${method}`);
        const values=method==='getExtension'
          ? [encodingString(args[0],(_kind,message)=>typeError(message))]
          : args.map(value=>records.get(value)?.raw??value);
        const result=Reflect.apply(record.raw[method],record.raw,values);
        return record.expose(result,method==='getExtension'?extensionNames.get(values[0].toLowerCase()):resultTypes[method]);
      }}[method];
      Object.defineProperty(call,'length',{value:arity,configurable:true});
      Object.defineProperty(Interface.prototype,method,{value:call,writable:true,enumerable:true,configurable:true});
    }
    for(const property of ['canvas','drawingBufferWidth','drawingBufferHeight'])
      Object.defineProperty(Interface.prototype,property,{
        enumerable:true,configurable:true,get(){return require(this,name).raw[property];},
      });
  }
  return {interfaces,expose};
}
