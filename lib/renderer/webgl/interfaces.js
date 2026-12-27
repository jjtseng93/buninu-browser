import {s3tc} from './s3tc.js';
import {webGLConstants} from './context.js';
import {webGLMethods,webGL2Methods} from './interface-methods.js';
import {encodingString} from '../encoding-string.js';
import {uncloneableFacade} from '../uncloneable.js';

// Backend contexts and resources never become page objects. Each document
// owns mutable interface prototypes; the shared map permits branded methods
// to be borrowed across same-origin realms without trusting page properties.
const records=new WeakMap();
const resourceNames=['WebGLBuffer','WebGLShader','WebGLProgram','WebGLTexture',
  'WebGLFramebuffer','WebGLRenderbuffer','WebGLVertexArrayObject','WebGLQuery',
  'WebGLSampler','WebGLSync','WebGLTransformFeedback'];
const labels=new WeakMap();
const enumDescriptors=[];
function attribute(prototype,key,get,set) {
  Object.defineProperty(get,'name',{value:'get '+key,configurable:true});
  if(set)Object.defineProperty(set,'name',{value:'set '+key,configurable:true});
  Object.defineProperty(prototype,key,{configurable:true,enumerable:true,get,set});
}
const resultTypes={getActiveAttrib:'WebGLActiveInfo',getActiveUniform:'WebGLActiveInfo',
  getShaderPrecisionFormat:'WebGLShaderPrecisionFormat'};
const extensionNames=new Map([
  ['webgl_compressed_texture_s3tc','WebGLCompressedTextureS3TC'],
  ['webgl_debug_renderer_info','WebGLDebugRendererInfo'],
  ['oes_element_index_uint','OESElementIndexUint'],
]);
const extensionConstants=new Map([
  ['WebGLCompressedTextureS3TC',s3tc],
  ['WebGLDebugRendererInfo',{UNMASKED_VENDOR_WEBGL:0x9245,UNMASKED_RENDERER_WEBGL:0x9246}],
  ['OESElementIndexUint',{}],
]);

export function createWebGLInterfaces({typeError=message=>new TypeError(message),arrayPrototype=()=>Array.prototype,
  objectPrototype=()=>Object.prototype,isTextureSource}={}) {
  const interfaces={},wrappers=new WeakMap(),extensionPrototypes=new Map();
  const string=value=>encodingString(value,(_kind,message)=>typeError(message));
  function define(name,parent) {
    const Interface={[name]:function(){throw typeError('Illegal constructor');}}[name];
    if(parent){
      Object.setPrototypeOf(Interface,parent);
      Object.setPrototypeOf(Interface.prototype,parent.prototype);
    }
    Object.defineProperty(Interface,'prototype',{writable:false});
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
  const WebGLObject=define('WebGLObject');
  for(const name of resourceNames)define(name,WebGLObject);
  for(const name of ['WebGLUniformLocation','WebGLActiveInfo','WebGLShaderPrecisionFormat'])define(name);
  function resource(target) {
    const record=records.get(target);
    if(!record||!resourceNames.includes(record.name))throw typeError('Illegal invocation');
    return record.raw;
  }
  attribute(WebGLObject.prototype,'label',
    function(){return labels.get(resource(this))??'';},
    function(value){labels.set(resource(this),string(value).toWellFormed());});
  for(const [name,fields] of [
    ['WebGLActiveInfo',['name','size','type']],
    ['WebGLShaderPrecisionFormat',['rangeMin','rangeMax','precision']],
  ])for(const field of fields)attribute(interfaces[name].prototype,field,
    function(){return require(this,name).raw[field];});
  for(const version of [1,2]) {
    const name=version===1?'WebGLRenderingContext':'WebGL2RenderingContext',Interface=define(name);
    const descriptors=enumDescriptors[version]??=Object.getOwnPropertyDescriptors(webGLConstants(version===2));
    Object.defineProperties(Interface,descriptors);
    Object.defineProperties(Interface.prototype,descriptors);
    const methods=version===1?webGLMethods:{...webGLMethods,...webGL2Methods};
    for(const [method,arity] of Object.entries(methods)) {
      const call={[method](...args){
        const record=require(this,name);
        if(args.length<arity)throw typeError(`Not enough arguments for ${method}`);
        if(method==='texImage2D'||method==='texSubImage2D'){
          const count=method==='texImage2D'?6:7;
          if(args.length===count?isTextureSource&&!isTextureSource(args[count-1]):
             args.length<9||args[8]!=null&&!ArrayBuffer.isView(args[8])&&
              !(version===2&&(typeof args[8]==='number'||isTextureSource?.(args[8]))))
            throw typeError('Invalid texture source');
        }
        const values=method==='getExtension'
          ? [string(args[0])]
          : args.map(value=>records.get(value)?.raw??value);
        const result=Reflect.apply(record.raw[method],record.raw,values);
        if(method==='getAttachedShaders'&&result)return record.expose(result.map(shader=>record.expose(shader,'WebGLShader')));
        return record.expose(result,method==='getExtension'?extensionNames.get(values[0].toLowerCase()):resultTypes[method]);
      }}[method];
      Object.defineProperty(call,'length',{value:arity,configurable:true});
      Object.defineProperty(Interface.prototype,method,{value:call,writable:true,enumerable:true,configurable:true});
    }
    for(const property of ['canvas','drawingBufferWidth','drawingBufferHeight','drawingBufferFormat'])
      attribute(Interface.prototype,property,function(){return require(this,name).raw[property];});
    for(const property of ['drawingBufferColorSpace','unpackColorSpace'])
      attribute(Interface.prototype,property,function(){return require(this,name)[property]??'srgb';},
        function(value){
          const record=require(this,name),space=string(value);
          if(space==='srgb'||space==='display-p3')record[property]=space;
        });
    // The CPU display is SDR. Retain the requested mode across frames and
    // return a fresh dictionary on each call, even when no conversion is needed.
    const toneMapping={drawingBufferToneMapping(options=undefined){
      const record=require(this,name);
      if(options!==undefined){
        if(options!==null&&typeof options!=='object'&&typeof options!=='function')throw typeError('Expected a dictionary');
        const raw=options?.mode,mode=raw===undefined?'standard':string(raw);
        if(mode!=='standard'&&mode!=='extended')throw typeError('Invalid tone mapping mode');
        record.toneMapping=mode;
      }
      return Object.assign(Object.create(objectPrototype()),{mode:record.toneMapping??'standard'});
    }};
    Object.defineProperty(Interface.prototype,'drawingBufferToneMapping',{
      value:toneMapping.drawingBufferToneMapping,writable:true,configurable:true,enumerable:true
    });
  }
  return {interfaces,expose};
}
