import {encodingString} from './encoding-string.js';

const html='http://www.w3.org/1999/xhtml',svg='http://www.w3.org/2000/svg';
const math='http://www.w3.org/1998/Math/MathML',xlink='http://www.w3.org/1999/xlink';
const configurations=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
// A namespace may contain any DOMString, including our separator.
const key=(namespace,name)=>namespace===null?':'+name:namespace.length+':'+namespace+name;
const id=item=>key(item.namespace,item.name);
const data=attr=>attr.namespace===null&&attr.name.startsWith('data-');
const roots=new Set([key(html,'html'),key(svg,'svg'),key(math,'math')]);
const scriptable=[
  ...['base','embed','frame','iframe','object','script'].map(name=>({name,namespace:html})),
  {name:'script',namespace:svg},{name:'use',namespace:svg},
];
const words=text=>text?text.split(' '):[];

// HTML §8.6.5. Keep the names grouped by namespace and write only the
// exceptions to the shared global attribute list here.
let preset;
function defaultPreset() {
  if(preset)return preset;
  const elements=[];
  function group(namespace,names,local) {
    for(const name of words(names))elements.push({namespace,name,attributes:words(local[name])});
  }
  group(html,'a abbr address article aside b bdi bdo blockquote body br caption cite code col colgroup data dd del dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 head header hgroup hr html i ins kbd li main mark menu nav ol p pre q rp rt ruby s samp search section small span strong sub sup table tbody td tfoot th thead time title tr u ul var wbr',{
    a:'href hreflang type',blockquote:'cite',col:'span',colgroup:'span',data:'value',del:'cite datetime',
    ins:'cite datetime',li:'value',ol:'reversed start type',td:'colspan headers rowspan',
    th:'abbr colspan headers rowspan scope',time:'datetime',
  });
  group(math,'a math merror mfrac mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover semantics',{
    a:'href hreflang type',mo:'fence form largeop lspace maxsize minsize movablelimits rspace separator stretchy symmetric',
    mover:'accent',mpadded:'depth height lspace voffset width',mspace:'depth height width',
    mtd:'columnspan rowspan',munder:'accentunder',munderover:'accent accentunder',
  });
  group(svg,'a circle defs desc ellipse foreignObject g line marker metadata path polygon polyline rect svg text textPath title tspan',{
    a:'href hreflang type',circle:'cx cy pathLength r',ellipse:'cx cy pathLength rx ry',foreignObject:'height width x y',
    line:'pathLength x1 x2 y1 y2',marker:'markerHeight markerUnits markerWidth orient preserveAspectRatio refX refY viewBox',
    path:'d pathLength',polygon:'pathLength points',polyline:'pathLength points',rect:'height pathLength rx ry width x y',
    svg:'height preserveAspectRatio viewBox width x y',text:'dx dy lengthAdjust rotate textLength x y',
    textPath:'lengthAdjust method path side spacing startOffset textLength',tspan:'dx dy lengthAdjust rotate textLength x y',
  });
  const attributes=words('dir lang title alignment-baseline baseline-shift clip-path clip-rule color color-interpolation cursor direction display displaystyle dominant-baseline fill fill-opacity fill-rule font-family font-size font-size-adjust font-stretch font-style font-variant font-weight letter-spacing marker-end marker-mid marker-start mathbackground mathcolor mathsize opacity paint-order pointer-events scriptlevel shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-overflow text-rendering transform transform-origin unicode-bidi vector-effect visibility white-space word-spacing writing-mode');
  return preset={elements,attributes,processingInstructions:[],comments:false,dataAttributes:false,javascriptURLs:false};
}

function add(list,item,name=id(item)){
  if(list.has(name))return false;
  list.set(name,item);
  return true;
}
function removeElement(config,item){
  const name=id(item);
  const erased=config.replaceWithChildrenElements?.delete(name);
  return (config.elements?config.elements.delete(name):add(config.removeElements,item,name))||!!erased;
}
function removeAttribute(config,item){
  const name=id(item);
  let changed=config.attributes?config.attributes.delete(name):add(config.removeAttributes,item,name);
  if(config.elements)for(const element of config.elements.values()){
    if(element.attributes?.delete(name))changed=true;
    if(element.removeAttributes?.delete(name))changed=true;
  }
  return changed;
}
function same(a,b){
  if(a===b)return true;
  if(!a||!b||a.size!==b.size)return false;
  for(const name of a.keys())if(!b.has(name))return false;
  return true;
}
function allowElement(config,item){
  const name=id(item);
  if(!config.elements){
    if(item.attributes||item.removeAttributes?.size)return false;
    return !!(config.replaceWithChildrenElements?.delete(name)||config.removeElements.delete(name));
  }
  const erased=config.replaceWithChildrenElements?.delete(name);
  const keep=config.attributes,global=keep??config.removeAttributes;
  if(item.attributes){
    for(const [index,attr] of item.attributes){
      if(global.has(index)||(keep?config.dataAttributes&&data(attr):item.removeAttributes?.has(index)))item.attributes.delete(index);
    }
    if(!keep)delete item.removeAttributes;
  }
  if(item.removeAttributes)for(const index of item.removeAttributes.keys())
    if(keep?!global.has(index):global.has(index))item.removeAttributes.delete(index);
  const old=config.elements.get(name);
  if(old&&same(old.attributes,item.attributes)&&same(old.removeAttributes,item.removeAttributes))return !!erased;
  config.elements.set(name,item);
  return true;
}

function safeURL(tag,ns,name,namespace,value) {
  if(ns===svg&&namespace===null&&name==='attributeName'&&(tag==='animate'||tag==='animateTransform'||tag==='set'))
    return value!=='href'&&value!=='xlink:href';
  const navigating=ns===html&&namespace===null&&(
    (tag==='a'||tag==='area')&&name==='href'||tag==='form'&&name==='action'||(tag==='button'||tag==='input')&&name==='formaction'
    ||tag==='iframe'&&name==='src')
    ||(ns===math||ns===svg&&tag==='a')&&name==='href'&&(namespace===null||namespace===xlink);
  return !navigating||URL.parse(value)?.protocol!=='javascript:';
}

// The parser receives only an immutable snapshot of compiled lookups. It
// never calls a page-visible Sanitizer method or a getter on a page object.
function compile(config) {
  const {elements,removeElements,replaceWithChildrenElements,attributes,removeAttributes}=config;
  return {
    comments:config.comments,
    processingInstruction(target){
      return config.processingInstructions?config.processingInstructions.has(target):!config.removeProcessingInstructions.has(target);
    },
    action(tag,ns){
      const name=key(ns,tag);
      if(replaceWithChildrenElements?.has(name))return 'unwrap';
      return (elements?!elements.has(name):removeElements.has(name))?'remove':'keep';
    },
    attributes(tag,ns,attrs){
      if(!attrs.length)return attrs;
      const local=elements?.get(key(ns,tag));
      return attrs.filter(attr=>{
        const namespace=attr.namespace??null,name=key(namespace,attr.name);
        if(local?.removeAttributes?.has(name))return false;
        if(attributes){
          if(!attributes.has(name)&&!local?.attributes?.has(name)
            &&!(config.dataAttributes&&namespace===null&&attr.name.startsWith('data-')))return false;
        }else if(removeAttributes.has(name)||local?.attributes&&!local.attributes.has(name))return false;
        return config.javascriptURLs||safeURL(tag,ns,attr.name,namespace,attr.value);
      });
    },
  };
}

function compare(a,b){
  if(a.namespace!==b.namespace)return a.namespace===null||b.namespace!==null&&a.namespace<b.namespace?-1:1;
  const x=a.name??a.target,y=b.name??b.target;
  return x===y?0:x<y?-1:1;
}
function snapshot(config){
  const copy={};
  for(const [field,value] of Object.entries(config))copy[field]=value instanceof Map?new Map(value):value;
  if(copy.elements)for(const [name,item] of copy.elements){
    const local={...item};
    if(item.attributes)local.attributes=new Map(item.attributes);
    if(item.removeAttributes)local.removeAttributes=new Map(item.removeAttributes);
    copy.elements.set(name,local);
  }
  return copy;
}

export function htmlSanitizerAPI(realm,events){
  const error=message=>new realm.inputValueIntrinsics.TypeError(message);
  const string=value=>encodingString(value,(_name,message)=>error(message));
  function invalid(){throw error('Invalid sanitizer configuration');}
  function named(input,namespace){
    if(!object(input))return {name:string(input),namespace};
    const raw=input.name;
    if(raw===undefined)throw error('A sanitizer name is required');
    const name=string(raw),ns=input.namespace;
    return {name,namespace:ns===undefined?namespace:ns===null?null:string(ns)||null};
  }
  const element=input=>named(input,html);
  const attribute=input=>named(input,null);
  function instruction(input){
    if(!object(input))return {target:string(input)};
    const target=input.target;
    if(target===undefined)throw error('A processing instruction target is required');
    return {target:string(target)};
  }
  function sequence(value,convert,unique=true){
    if(!object(value))throw error('Expected a sequence');
    const iterator=value[Symbol.iterator];
    if(typeof iterator!=='function')throw error('Expected an iterable sequence');
    const list=new Map();
    for(const input of {[Symbol.iterator]:()=>Reflect.apply(iterator,value,[])}){
      const item=convert(input),name=item.target??id(item);
      if(!add(list,item,name)&&unique)invalid();
    }
    return list;
  }
  function local(input,unique=true){
    const item=element(input);
    if(object(input)){
      const keep=input.attributes;
      if(keep!==undefined)item.attributes=sequence(keep,attribute,unique);
      const remove=input.removeAttributes;
      if(remove!==undefined)item.removeAttributes=sequence(remove,attribute,unique);
    }
    if(!item.attributes&&!item.removeAttributes)item.removeAttributes=new Map();
    return item;
  }
  const fields={attributes:attribute,comments:null,dataAttributes:null,elements:local,javascriptURLs:null,
    processingInstructions:instruction,removeAttributes:attribute,removeElements:element,
    removeProcessingInstructions:instruction,replaceWithChildrenElements:element};
  function configure(input,permissive,record=null){
    if(input==null)input={};
    if(!object(input)){
      if(string(input)!=='default')throw error('Unknown sanitizer preset');
      input=defaultPreset();
    }
    const config={};
    for(const [field,convert] of Object.entries(fields)){
      const value=input[field];
      if(value!==undefined)config[field]=convert?sequence(value,convert):!!value;
    }
    if(record)record.nonempty=Object.keys(config).length!==0;
    const {elements,attributes,processingInstructions}=config;
    if(elements&&config.removeElements||attributes&&config.removeAttributes
      ||processingInstructions&&config.removeProcessingInstructions)invalid();
    if(!elements)config.removeElements??=new Map();
    if(!attributes){
      if(config.dataAttributes!==undefined)invalid();
      config.removeAttributes??=new Map();
    }else config.dataAttributes??=permissive;
    if(!processingInstructions&&!config.removeProcessingInstructions)
      config[permissive?'removeProcessingInstructions':'processingInstructions']=new Map();
    config.comments??=permissive;
    config.javascriptURLs??=permissive;
    if(config.replaceWithChildrenElements)for(const name of config.replaceWithChildrenElements.keys())
      if(roots.has(name)||(elements??config.removeElements).has(name))invalid();
    if(config.dataAttributes)for(const attr of attributes.values())if(data(attr))invalid();
    if(elements)for(const item of elements.values()){
      if(!attributes&&item.attributes&&item.removeAttributes)invalid();
      const global=attributes??config.removeAttributes;
      if(item.attributes)for(const [name,attr] of item.attributes)
        if(global.has(name)||config.dataAttributes&&data(attr))invalid();
      if(item.removeAttributes)for(const name of item.removeAttributes.keys())
        if(global.has(name)!==!!attributes)invalid();
    }
    return config;
  }
  function removeUnsafe(config){
    let changed=config.javascriptURLs;
    config.javascriptURLs=false;
    for(const element of scriptable)if(removeElement(config,element))changed=true;
    for(const event of events)if(removeAttribute(config,{name:'on'+event,namespace:null}))changed=true;
    return changed;
  }
  function state(receiver,count=1){
    const config=configurations.get(receiver);
    if(!config)throw error('Illegal invocation');
    if(!count)throw error('An argument is required');
    return config;
  }
  function output(config){
    const {ObjectPrototype,ArrayPrototype}=realm.inputValueIntrinsics;
    const result={};
    for(const [field,value] of Object.entries(config))result[field]=value instanceof Map
      ?Object.setPrototypeOf(Array.from(value.values()).sort(compare).map(output),ArrayPrototype):value;
    return Object.setPrototypeOf(result,ObjectPrototype);
  }
  function flag(config,field,allow){
    if(config[field]===!!allow)return false;
    config[field]=!!allow;
    return true;
  }
  class Sanitizer {
    constructor(configuration='default'){configurations.set(this,configure(configuration,true));}
    get(){return output(state(this));}
    allowElement(value){return allowElement(state(this,arguments.length),local(value,false));}
    removeElement(value){return removeElement(state(this,arguments.length),element(value));}
    replaceElementWithChildren(value){
      const config=state(this,arguments.length),item=element(value),name=id(item);
      if(roots.has(name))return false;
      (config.elements??config.removeElements).delete(name);
      return add(config.replaceWithChildrenElements??=new Map(),item,name);
    }
    allowAttribute(value){
      const config=state(this,arguments.length),item=attribute(value),name=id(item);
      if(!config.attributes)return config.removeAttributes.delete(name);
      if(config.dataAttributes&&data(item)||!add(config.attributes,item,name))return false;
      if(config.elements)for(const element of config.elements.values())element.attributes?.delete(name);
      return true;
    }
    removeAttribute(value){return removeAttribute(state(this,arguments.length),attribute(value));}
    allowProcessingInstruction(value){
      const config=state(this,arguments.length),item=instruction(value);
      return config.processingInstructions?add(config.processingInstructions,item,item.target):
        config.removeProcessingInstructions.delete(item.target);
    }
    removeProcessingInstruction(value){
      const config=state(this,arguments.length),item=instruction(value);
      return config.processingInstructions?config.processingInstructions.delete(item.target):
        add(config.removeProcessingInstructions,item,item.target);
    }
    setComments(value){return flag(state(this,arguments.length),'comments',value);}
    setJavascriptURLs(value){return flag(state(this,arguments.length),'javascriptURLs',value);}
    setDataAttributes(value){
      const config=state(this,arguments.length);
      if(!config.attributes||!flag(config,'dataAttributes',value))return false;
      if(value){
        const clean=list=>{if(list)for(const [name,attr] of list)if(data(attr))list.delete(name);};
        clean(config.attributes);
        if(config.elements)for(const item of config.elements.values())clean(item.attributes);
      }
      return true;
    }
    removeUnsafe(){return removeUnsafe(state(this));}
    get [Symbol.toStringTag](){return 'Sanitizer';}
  }
  let defaults;
  function options(input,safe){
    if(input===undefined&&!safe)return null;
    if(input===undefined||input==='default')return defaults??=compile(configure('default',false));
    const supplied=configurations.get(input);
    const config=supplied?snapshot(supplied):configure(input,!safe);
    if(safe)removeUnsafe(config);
    return compile(config);
  }
  // A Trusted Types policy receives a separate, mutable Sanitizer. Neither
  // mutations inside that callback nor later edits by the caller may affect
  // the independently captured input or the resulting trusted options.
  function capture(input){
    if(input===undefined)return null;
    const supplied=configurations.get(input);
    const record={nonempty:true};
    record.config=supplied?snapshot(supplied):configure(input,true,record);
    return record;
  }
  function callbackArgument(captured,runScripts){
    const argument={runScripts};
    if(captured){
      argument.sanitizer=Object.create(Sanitizer.prototype);
      configurations.set(argument.sanitizer,snapshot(captured.config));
    }
    return Object.setPrototypeOf(argument,realm.inputValueIntrinsics.ObjectPrototype);
  }
  return {Sanitizer,options,capture,callbackArgument,compiled:record=>record?compile(record.config):null};
}
