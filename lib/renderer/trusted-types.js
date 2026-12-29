/**
 * Trusted Types policy factories belong to the relevant realm. Values retain
 * their internal brands across same-process realms. Sink enforcement uses
 * the receiver's document policy and never calls author-overridden methods.
 */
import {platformObject} from './interfaces.js';
import {encodingString} from './encoding-string.js';

const HTML='http://www.w3.org/1999/xhtml',SVG='http://www.w3.org/2000/svg';
const MATH='http://www.w3.org/1998/Math/MathML',XLINK='http://www.w3.org/1999/xlink';
const methods={TrustedHTML:'createHTML',TrustedScript:'createScript',TrustedScriptURL:'createScriptURL'};
const values=new WeakMap();
const trustedParserOptions=new WeakMap();
const lower=value=>value.replace(/[A-Z]/g,c=>c.toLowerCase());

function attributeSink(tag,name,ns,attrNS,handlers) {
  if(ns===SVG&&tag==='script'&&name==='href'&&(!attrNS||attrNS===XLINK))
    return ['TrustedScriptURL','SVGScriptElement href'];
  if(attrNS)return null;
  if(ns===HTML){
    if(tag==='iframe'&&name==='srcdoc')return ['TrustedHTML','HTMLIFrameElement srcdoc'];
    if(tag==='script'&&name==='src')return ['TrustedScriptURL','HTMLScriptElement src'];
  }
  if((ns===HTML||ns===SVG||ns===MATH)&&name.startsWith('on')&&handlers.has(name.slice(2)))
    return ['TrustedScript','Element '+name];
  return null;
}

function propertyType(tag,name,ns) {
  if(name==='innerHTML'||name==='outerHTML')return 'TrustedHTML';
  if(ns===HTML){
    if(tag==='iframe'&&name==='srcdoc')return 'TrustedHTML';
    if(tag==='script'){
      if(name==='src')return 'TrustedScriptURL';
      if(name==='innerText'||name==='textContent'||name==='text')return 'TrustedScript';
    }
  }
  return null;
}

function checkName(csp,name,duplicate) {
  let blocked=false;
  for(const rule of csp.policies){
    const list=rule.directives.get('trusted-types');
    if(!list||!csp.active(rule))continue;
    const allowed=list.includes('*')||/^[a-zA-Z0-9#=_/@.%-]+$/.test(name)&&list.includes(name);
    if(!allowed||duplicate&&!list.some(s=>s.toLowerCase()==="'allow-duplicates'"))
      blocked=csp.violation(rule,'trusted-types','trusted-types-policy',name.slice(0,40))||blocked;
  }
  return !blocked;
}

export function trustedTypesApi(parent=Object.prototype,typeError=message=>new TypeError(message),csp=null,handlers=new Set(),sanitizers=null){
  const string=value=>encodingString(value,(_name,message)=>typeError(message));
  const kinds={};
  const names=new Set();
  for(const name of Object.keys(methods)){
    kinds[name]=platformObject(name,{
      toString(){return this.value},
      toJSON(){return this.value},
    },{parent,typeError});
  }
  const trusted=(kind,value)=>{
    const object=kinds[kind].create({value});
    values.set(object,{kind,value});
    return object;
  };
  const isKind=(kind,value)=>values.get(value)?.kind===kind;
  let defaultPolicy=null,defaultCallbacks=null;
  const policyMembers={get name(){return this.name}};
  const ParserOptions=sanitizers&&platformObject('TrustedHTMLParserOptions',{},{parent,typeError});
  const callbacks=Object.values(methods);
  if(ParserOptions){
    callbacks.push('createParserOptions');
    callbacks.sort();
    policyMembers.createParserOptions=function(options={},...args){
      const input=readOptions(options,false);
      const callback=this.options.createParserOptions;
      if(!callback)throw typeError('Policy '+this.name+' does not define createParserOptions');
      const approved=applyParserPolicy(callback,input,args);
      if(!approved)throw typeError('Parser options were rejected');
      const result=ParserOptions.create({});
      trustedParserOptions.set(result,approved);
      return result;
    };
  }
  for(const [kind,method] of Object.entries(methods)){
    policyMembers[method]=function(input,...args){
      if(!arguments.length)throw typeError('An input is required');
      const text=string(input);
      const callback=this.options[method];
      if(!callback)throw typeError('Policy '+this.name+' does not define '+method);
      const output=Reflect.apply(callback,undefined,[text,...args]);
      return trusted(kind,output==null?'':string(output));
    };
  }
  const Policy=platformObject('TrustedTypePolicy',policyMembers,{parent,typeError});
  const Factory=platformObject('TrustedTypePolicyFactory',{
    createPolicy(name,options={}){
      if(!arguments.length)throw typeError('A policy name is required');
      const policyName=string(name);
      if(options!=null&&typeof options!=='object'&&typeof options!=='function')
        throw typeError('Expected a policy options dictionary');
      const supplied=Object.create(null);
      for(const method of callbacks){
        const callback=options?.[method];
        if(callback===undefined)continue;
        if(typeof callback!=='function')throw typeError(method+' is not a function');
        supplied[method]=callback;
      }
      if(csp&&!checkName(csp,policyName,names.has(policyName)))throw typeError('Trusted Types policy blocked by Content Security Policy');
      if(policyName==='default'&&defaultPolicy)throw typeError('The default policy already exists');
      const policy=Policy.create({name:policyName,options:supplied});
      if(policyName==='default'){defaultPolicy=policy;defaultCallbacks=supplied}
      names.add(policyName);
      return policy;
    },
    isHTML(value){
      if(!arguments.length)throw typeError('An input is required');
      return isKind('TrustedHTML',value);
    },
    isScript(value){
      if(!arguments.length)throw typeError('An input is required');
      return isKind('TrustedScript',value);
    },
    isScriptURL(value){
      if(!arguments.length)throw typeError('An input is required');
      return isKind('TrustedScriptURL',value);
    },
    get emptyHTML(){return trusted('TrustedHTML','')},
    get emptyScript(){return trusted('TrustedScript','')},
    get defaultPolicy(){return defaultPolicy},
    getAttributeType(tagName,attribute,elementNS='',attrNS=''){
      if(arguments.length<2)throw typeError('A tag and attribute are required');
      const tag=lower(string(tagName)),name=lower(string(attribute));
      return attributeSink(tag,name,elementNS==null?HTML:string(elementNS)||HTML,
        attrNS==null?'':string(attrNS),handlers)?.[0]??null;
    },
    getPropertyType(tagName,property,elementNS=''){
      if(arguments.length<2)throw typeError('A tag and property are required');
      return propertyType(lower(string(tagName)),string(property),elementNS==null?HTML:string(elementNS)||HTML);
    },
  },{parent,typeError});

  function required(){
    return csp?.hasTrustedSinks&&csp.policies.some(rule=>rule.trustedSinks&&csp.active(rule));
  }
  function convert(kind,value,sink,failure=typeError){
    const entry=values.get(value);
    if(entry?.kind===kind)return entry.value;
    const text=typeof value==='string'?value:string(value);
    if(!required())return text;
    const callback=defaultCallbacks?.[methods[kind]];
    if(callback){
      const output=Reflect.apply(callback,undefined,[text,kind,sink]);
      if(output!=null)return string(output);
    }
    reportMismatch(kind,sink,text,failure);
    return text;
  }
  function reportMismatch(kind,sink,text,failure=typeError){
    let blocked=false;
    const sample=sink==='Function'?text.replace(/^(?:async )?function\*? anonymous/,''):text;
    for(const rule of csp.policies){
      if(!rule.trustedSinks||!csp.active(rule))continue;
      blocked=csp.violation(rule,'require-trusted-types-for','trusted-types-sink',sink+'|'+sample.slice(0,40))||blocked;
    }
    if(blocked)throw failure('This document requires '+kind+' for '+sink);
  }
  function readOptions(options,document){
    if(options!=null&&typeof options!=='object'&&typeof options!=='function')
      throw typeError('Options must be a dictionary');
    return {runScripts:!document&&!!options?.runScripts,sanitizer:sanitizers.capture(options?.sanitizer)};
  }
  function applyParserPolicy(callback,input,args){
    const argument=sanitizers.callbackArgument(input.sanitizer,input.runScripts);
    const result=Reflect.apply(callback,undefined,[argument,...args]);
    if(result==null)return null;
    const approved=readOptions(result,false);
    return {runScripts:approved.runScripts,sanitizer:sanitizers.compiled(approved.sanitizer)};
  }
  // Parser options are vetted before the string. An approved set of options
  // can sanitize raw input directly, including a sequence of stream chunks.
  // XML fragment sinks always require approval of the string itself.
  function htmlInput(value,options,sink,{document=false,stream=false,xml=false,authored=true,failure=typeError}={}){
    const branded=values.get(value);
    const markup=stream?'':branded?.kind==='TrustedHTML'?branded.value:string(value);
    let approved=trustedParserOptions.get(options),input;
    if(!approved){
      input=readOptions(options,document);
      if(!xml&&required()){
        const callback=defaultCallbacks?.createParserOptions;
        if(callback)approved=applyParserPolicy(callback,input,['TrustedHTMLParserOptions',sink]);
        if(!approved&&(callback||stream||authored&&(input.runScripts||input.sanitizer?.nonempty)))
          reportMismatch('TrustedHTMLParserOptions',sink,'',failure);
      }
    }
    const text=stream||approved&&!xml||branded?.kind==='TrustedHTML'?markup:convert('TrustedHTML',markup,sink,failure);
    return {markup:text,runScripts:!document&&(approved??input).runScripts,
      sanitizer:approved?approved.sanitizer:sanitizers.compiled(input.sanitizer)};
  }
  function attribute(node,name,ns,value,failure){
    const sink=attributeSink(node.localName,name,node.namespaceURI,ns,handlers);
    return sink?convert(sink[0],value,sink[1],failure):string(value);
  }
  return {
    interfaces:{
      TrustedHTML:kinds.TrustedHTML.Interface,TrustedScript:kinds.TrustedScript.Interface,
      TrustedScriptURL:kinds.TrustedScriptURL.Interface,TrustedTypePolicy:Policy.Interface,
      TrustedTypePolicyFactory:Factory.Interface,
      ...(ParserOptions&&{TrustedHTMLParserOptions:ParserOptions.Interface}),
    },
    trustedTypes:Factory.instance,
    scriptText:value=>isKind('TrustedScript',value)?values.get(value).value:undefined,
    required,convert,attribute,typeError,isHTML:value=>isKind('TrustedHTML',value),
    htmlInput:ParserOptions?htmlInput:null,
    hasParserPolicy:()=>!!defaultCallbacks?.createParserOptions&&required(),
  };
}

// CSP checks exactly the text the engine will compile. Unlike timers,
// eval and Function cannot use a rewritten default-policy result.
export function stringCompilation(trustedTypes,contentPolicy,EvalError){
  function check(code,trusted,sink){
    if(!trusted&&trustedTypes.required()){
      let result;
      try{result=trustedTypes.convert('TrustedScript',code,sink)}catch{}
      if(result!==code)throw new EvalError('String compilation blocked by Trusted Types');
    }
    if(!contentPolicy.allowEval(code))throw new EvalError('String compilation blocked by Content Security Policy');
  }
  function evalSource(value){
    const trusted=trustedTypes.scriptText(value);
    const code=trusted??(typeof value==='string'?value:undefined);
    if(code!==undefined)check(code,trusted!==undefined,'eval');
    return code;
  }
  return {scriptText:trustedTypes.scriptText,check,evalSource};
}
