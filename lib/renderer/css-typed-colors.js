import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {colorForRendering,serializeSpecifiedColor} from '../style/specified-color.js';
import {systemColor} from '../style/system-colors.js';
import {typedCSSNumericValue} from '../style/animation-numeric-values.js';
import {cssEscape} from '../style/css-escape.js';

// Keep the channel brands shared across realms, while every constructor,
// numeric conversion and exception uses the invoking interface's realm.
const records=new WeakMap();
const channels={
  CSSRGB:['rgb','rgb',['rgb','rgb','rgb']],
  CSSHSL:['hsl','hsl',['angle','percent','percent']],
  CSSHWB:['hwb','hwb',['hue','percent','percent']],
  CSSLab:['lab','lab',['percent','number','number']],
  CSSLCH:['lch','lch',['percent','percent','angle']],
  CSSOKLab:['oklab','lab',['percent','number','number']],
  CSSOKLCH:['oklch','lch',['percent','percent','angle']],
};
export function createTypedColors({CSSStyleValue,CSSUnitValue,CSSKeywordValue,token,global,fail,str,
  keywords,isNumeric,numericType,serializeNumber,pageArray,window}){
  const syntax=()=>{throw new (global().DOMException)('Invalid CSS color component','SyntaxError')};
  const record=(target,name)=>{
    const own=records.get(target);
    if(!own||name&&own.name!==name)fail('Illegal invocation');
    return own;
  };
  // A JS number denotes a fraction for percentage components, degrees for
  // angles and a plain number on Lab's Cartesian axes. Explicit numeric
  // objects retain their supplied units and calculation trees.
  function channel(value,kind){
    if(kind==='hue'&&!isNumeric(value))fail('Hue must be a CSSNumericValue');
    if(isNumeric(value)){
      const type=numericType(value),keys=Object.keys(type).filter(k=>type[k]);
      if(keys.length===0&&(kind==='rgb'||kind==='number'))return value;
      const dimension=keys[0];
      if(keys.length===1&&type[dimension]===1&&(dimension===kind||
        kind==='hue'&&dimension==='angle'||kind==='rgb'&&dimension==='percent'))return value;
      syntax();
    }
    if(typeof value==='number'){
      if(kind==='angle')return new CSSUnitValue(value,'deg');
      if(kind==='number')return new CSSUnitValue(value,'number');
      return new CSSUnitValue(value*100,'percent');
    }
    const keyword=keywords.get(value)??str(value);
    if(kind!=='angle'&&keyword.toLowerCase()!=='none')syntax();
    return keywords.has(value)?value:new CSSKeywordValue(keyword);
  }
  const componentText=value=>keywords.has(value)?cssEscape(keywords.get(value)):serializeNumber(value);
  function serialize(value){
    const own=record(value);
    const space=own.space?cssEscape(keywords.get(own.space))+' ':'';
    const alpha=componentText(own.alpha);
    return own.functionName+'('+space+Array.from(own.values,componentText).join(' ')+(alpha==='100%'?'':' / '+alpha)+')';
  }
  class CSSColorValue extends CSSStyleValue{
    constructor(key){
      if(key!==token)fail('Illegal constructor');
      super(token,'',null);
    }
    toString(){return serialize(this)}
  }
  const interfaces={CSSColorValue};
  function attribute(ctor,name,key,type,index){
    Object.defineProperty(ctor.prototype,key,{
      enumerable:true,configurable:true,
      get(){const own=record(this,name);return key==='alpha'?own.alpha:own.values[index]},
      set(value){
        const own=record(this,name),converted=channel(value,type);
        if(key==='alpha')own.alpha=converted;
        else own.values[index]=converted;
      },
    });
  }
  for(const [name,[functionName,fields,kinds]] of Object.entries(channels)){
    const ctor=class extends CSSColorValue{
      constructor(a,b,c,alpha=1){
        if(arguments.length<3)fail('Three color components required');
        super(token);
        const values=[a,b,c].map((value,i)=>channel(value,kinds[i]));
        records.set(this,{name,functionName,values,alpha:channel(alpha,'percent')});
      }
    };
    Object.defineProperty(ctor,'name',{value:name,configurable:true});
    for(let i=0;i<fields.length;i++)attribute(ctor,name,fields[i],kinds[i],i);
    attribute(ctor,name,'alpha','percent');
    interfaces[name]=ctor;
  }
  function space(value){
    const text=keywords.get(value)??str(value);
    const tokens=parseCSSComponentValues(text)?.tokens;
    if(tokens?.length!==1||tokens[0].kind!=='ident')syntax();
    return keywords.has(value)?value:new CSSKeywordValue(tokens[0].value);
  }
  function array(values){
    if(values==null||typeof values[Symbol.iterator]!=='function')fail('Expected a sequence of color channels');
    return new Proxy(pageArray(Array.from(values,item=>channel(item,'percent'))),{
      set(target,key,value){
        if(typeof key==='string'&&/^(?:0|[1-9]\d*)$/.test(key)){
          if(Number(key)>target.length)return false;
          value=channel(value,'percent');
        }else if(key==='length'&&value>target.length)return false;
        return Reflect.set(target,key,value);
      },
    });
  }
  class CSSColor extends CSSColorValue{
    constructor(colorSpace,values,alpha=1){
      if(arguments.length<2)fail('Color space and channels required');
      super(token);
      records.set(this,{name:'CSSColor',functionName:'color',space:space(colorSpace),values:array(values),alpha:channel(alpha,'percent')});
    }
    get colorSpace(){return record(this,'CSSColor').space}
    set colorSpace(value){record(this,'CSSColor').space=space(value)}
    get channels(){return record(this,'CSSColor').values}
    set channels(value){record(this,'CSSColor').values=array(value)}
  }
  attribute(CSSColor,'CSSColor','alpha','percent');
  interfaces.CSSColor=CSSColor;

  function parsedComponent(arg,kind,scale=1){
    if(arg.kind==='ident'&&arg.value.toLowerCase()==='none')return new CSSKeywordValue('none');
    const n=typedCSSNumericValue(arg);
    if(!n||!Number.isFinite(n.value))syntax();
    if(n.type.percent)return new CSSUnitValue(n.value,'percent');
    if(kind==='angle'||kind==='hue')return new CSSUnitValue(n.value,'deg');
    if(kind==='number'||kind==='rgb')return new CSSUnitValue(n.value,'number');
    return n.value/scale;
  }
  function parse(cssText){
    if(!arguments.length)fail('A color is required');
    const text=str(cssText),parsed=parseCSSComponentValues(text);
    if(!parsed||parsed.pending||parsed.tokens.length!==1)syntax();
    const [item]=parsed.tokens;
    if(item.kind==='ident'){
      const word=item.value.toLowerCase();
      if(word==='currentcolor'||systemColor(word))return new CSSKeywordValue(word);
    }
    const specified=serializeSpecifiedColor(text);
    if(!specified)syntax();
    if(item.kind==='function'){
      const fn=item.name.replace(/^(rgb|hsl)a$/,'$1');
      const args=item.args.filter(arg=>arg.kind!==','&&arg.kind!=='/');
      if(fn==='color'&&args[0]?.kind==='ident'&&args.length>=4){
        const components=args.slice(1,4).map(arg=>parsedComponent(arg,'percent'));
        return new CSSColor(args[0].value,components,args[4]?parsedComponent(args[4],'percent'):1);
      }
      for(const [name,[functionName,,kinds]] of Object.entries(channels)){
        if(fn!==functionName||args.length<3||args.length>4||args[0].kind==='ident'&&args[0].value==='from')continue;
        const scales=fn.startsWith('ok')?[1,.4,1]:[100,fn==='lch'?150:100,100];
        const values=args.slice(0,3).map((arg,i)=>parsedComponent(arg,kinds[i],scales[i]));
        return new interfaces[name](...values,args[3]?parsedComponent(args[3],'percent'):1);
      }
    }
    const rgba=colorForRendering(specified);
    const bytes=rgba&&Bun.color(rgba,'[rgba]');
    if(!bytes)syntax();
    return new interfaces.CSSRGB(...bytes.slice(0,3).map(n=>new CSSUnitValue(n,'number')),bytes[3]/255);
  }
  if(window)Object.defineProperty(CSSColorValue,'parse',{value:parse,enumerable:true,configurable:true,writable:true});
  return {interfaces,serialize:value=>records.has(value)?serialize(value):null};
}
