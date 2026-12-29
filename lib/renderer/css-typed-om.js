import {cssEscape} from '../style/css-escape.js';
import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';
import {decodeCssString,parseCSSComponentValues} from '../style/css-value-tokens.js';
import {canonicalCssProperty} from '../style/webkit-properties.js';
import {typedNumericBits,typedNumericPropertyMask} from './css-typed-property-types.js';
import {createTypedColors} from './css-typed-colors.js';

const units = new Map();
// When associated with a property, a typed numeric can be outside the
// property's literal range. Keep it in a calculation until computed-value
// time. A string assignment still goes through the normal CSS grammar.
const nonnegative=/^(?:(?:min-|max-)?(?:width|height|inline-size|block-size)|padding-.+|grid-auto-(?:columns|rows)|(?:row|column)-gap|border-.+-(?:radius|width)|border-image-(?:outset|slice)|outline-width|font-size(?:-adjust)?|flex-(?:basis|grow|shrink)|line-height|stroke-(?:width|miterlimit)|animation-(?:iteration-count|duration)|transition-duration|column-(?:width|height|rule-width)|shape-margin|scroll-padding-.+|r[xy]?)$/;
for (const [dimension, names] of Object.entries({
  length:'px cm mm q in pt pc em ex cap ch ic rem rex rcap rch ric lh rlh vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax',
  angle:'deg grad rad turn', time:'s ms', frequency:'hz khz', resolution:'dpi dpcm dppx', flex:'fr', percent:'percent',
})) for(const name of names.split(' '))units.set(name,dimension);
units.set('number',null);
const scales = new Map(Object.entries({px:1,cm:96/2.54,mm:96/25.4,q:96/101.6,in:96,pt:96/72,pc:16,deg:1,grad:.9,rad:180/Math.PI,turn:360,s:1,ms:.001,hz:1,khz:1000,dppx:1,dpi:1/96,dpcm:2.54/96}));
const token = Symbol('internal CSS value');
const mapIterators = new WeakMap();
// Image values can cross page realms. Keep their opaque data private while
// allowing a destination style map to retain the source URL's original base.
const imageValues = new WeakMap();
// A CSS value retains its platform identity when handed to another Window.
// Keep only private value records shared; constructors, prototypes, returned
// objects and exceptions still belong to the factory of the invoked method.
// Neither author prototypes nor Proxy traps participate in brand checks.
const keywords=new WeakMap(), numeric=new WeakMap(), raw=new WeakMap();
const math=new WeakMap(), fragments=new WeakMap(), references=new WeakMap();
const components=new WeakMap(), transforms=new WeakMap();
const numericArrays=new WeakMap();
// A direct Typed OM write can retain a primitive where the CSS text parser
// would produce a list, resolve a percentage or simplify an expression.
// Key by declaration, never by element or the caller's mutable JS object.
const typedSources=new WeakMap();
const ruleComponents=/^(?:column|row)-rule-(?:color|style|width)$/;
const cssWide=/^(?:initial|inherit|unset|revert|revert-layer)$/i;

// Reification depends on the property's grammar. A singleton list of font
// families, track sizes or rule components is not a keyword or a numeric
// primitive just because its serialization consists of a single token.
function opaqueValue(name,keyword,computed) {
  if(cssWide.test(keyword))return false;
  if(ruleComponents.test(name))return true;
  if(name==='color'||name.endsWith('-color'))return keyword!=='currentcolor'&&keyword!=='auto';
  switch(name){
    case 'font-family':case 'fill':case 'stroke':return true;
    case 'transition-property':return keyword!=='none'&&!(computed&&keyword);
    case 'will-change':return keyword!=='auto';
    // These computed values are pairs or quads even when CSSOM compresses
    // them to one component. Level 1 has no typed object for the tuple.
    case 'border-image-outset':case 'border-image-slice':case 'border-image-width':case 'border-image-repeat':
    case 'border-top-left-radius':case 'border-top-right-radius':case 'border-bottom-left-radius':case 'border-bottom-right-radius':
    case 'scroll-snap-align':return computed;
    case 'grid-template-columns':case 'grid-template-rows':return keyword!=='none';
    case 'grid-row-start':case 'grid-row-end':case 'grid-column-start':case 'grid-column-end':
      return !keyword;
    default:return false;
  }
}
// The private source reader and mutability travel with a map, independently
// of the realm whose method is borrowed. Never infer writability from its
// visible prototype; computed maps remain read-only after prototype changes.
const maps=new WeakMap();
const imageProperties = new Set(['background-image','mask-image','border-image-source','list-style-image','shape-outside']);
const imageProperty = name => imageProperties.has(canonicalCssProperty(name));
const cssURL = value => 'url("'+value.replace(/["\\\u0000-\u001f\u007f]/g,character=>
  character==='"'||character==='\\'?'\\'+character:'\\'+character.codePointAt(0).toString(16)+' ')+'")';
const propertyRank = name => name.startsWith('--')?2:name.startsWith('-')?1:0;
function compareComputedNames(a,b) {
  return propertyRank(a.name)-propertyRank(b.name)||(a.name<b.name?-1:a.name>b.name?1:0);
}
const repeated = new Set('animation-name animation-duration animation-delay animation-timing-function animation-iteration-count animation-direction animation-fill-mode animation-play-state animation-composition background-image background-position background-size background-repeat background-origin background-clip background-attachment transition-property transition-duration transition-delay transition-timing-function mask-image'.split(' '));
const repeatedProperty = name => repeated.has(canonicalCssProperty(name));

/** Interfaces are per-realm; neither host state nor raw style declarations escape. */
export function createTypedOM({global=()=>globalThis, supports, declaration, computed, pending=()=>undefined, inlineStyleRecord=()=>undefined, registration=()=>null, matrices,
  baseURL=element=>element?.baseURI??element?.parentStyleSheet?.href??global().document?.baseURI??global().location?.href??''}) {
  let intrinsics;
  const fail = message => {throw new (intrinsics?.TypeError??global().TypeError)(message);};
  const pageArray = values => Object.setPrototypeOf(values,intrinsics?.ArrayPrototype??global().Array.prototype);
  const pageObject = value => Object.setPrototypeOf(value,intrinsics?.ObjectPrototype??global().Object.prototype);
  const str = value => encodingString(value,(_name,message)=>fail(message)).toWellFormed();
  const number = value => geometryNumber(value,fail);
  const mapRecord=self=>maps.get(self)??fail('Illegal invocation');
  const writableMap=self=>{const own=mapRecord(self);if(!own.writable)fail('Illegal invocation');return own;};
  const get = (map,self) => {if(!map.has(self))fail('Illegal invocation');return map.get(self);};
  const property = value => {
    let name=str(value);if(!name.startsWith('--'))name=name.toLowerCase();
    if(!supports(name,'initial'))fail('Invalid CSS property');
    return name;
  };
  class CSSStyleValue {
    constructor(key, text, associated) {if(key!==token)fail('Illegal constructor');raw.set(this,{text,associated});}
    toString() {return get(raw,this).text;}
    static parse(name,value) {if(arguments.length<2)fail('Two arguments required');return parse(name,value)[0];}
    static parseAll(name,value) {if(arguments.length<2)fail('Two arguments required');return pageArray(parse(name,value));}
  }
  // CSSImageValue has no public constructor or resource-loading API. Creating
  // or reading this wrapper does not fetch or decode its image.
  class CSSImageValue extends CSSStyleValue {
    constructor(key,text,base,url){
      if(key!==token)fail('Illegal constructor');
      super(token,text,null);
      let absolute=text;
      if(url!=null&&url&&!url.startsWith('#'))try{absolute=cssURL(new URL(url,base).href);}catch{}
      imageValues.set(this,{text,base,absolute});
    }
  }
  Object.defineProperty(CSSImageValue,'length',{value:0});
  class CSSKeywordValue extends CSSStyleValue {
    constructor(value) {super(token,'',null);if(!arguments.length)fail('Value required');this.value=value;}
    get value(){return get(keywords,this);}
    set value(value){if(!raw.has(this))fail('Illegal invocation');value=str(value);if(!value)fail('Empty keyword');keywords.set(this,value);}
    toString(){return cssEscape(this.value);}
  }
  class CSSNumericValue extends CSSStyleValue {
    static parse(value){if(!arguments.length)fail('Value required');return parseNumericText(str(value));}
    constructor(key){super(key,'',null);}
    to(unit) {
      if(!numeric.has(this)&&!math.has(this))fail('Illegal invocation');
      if(!arguments.length)fail('Unit required');unit=requestedUnit(unit);
      const direct=numeric.get(this);if(direct?.unit===unit)return new CSSUnitValue(direct.value,unit);
      const terms=sumValue(this);if(terms.length!==1)fail('Value contains multiple units');
      const own=scalarTerm(terms[0]),factor=conversionFactor(own.unit,unit);if(factor===null)fail('Incompatible units');return new CSSUnitValue(own.value*factor,unit);
    }
    toSum(...requested){
      if(!numeric.has(this)&&!math.has(this))fail('Illegal invocation');
      const targets=requested.map(requestedUnit),terms=sumValue(this).map(scalarTerm);
      if(!targets.length)return new CSSMathSum(...terms.sort((a,b)=>a.unit<b.unit?-1:a.unit>b.unit?1:0).map(t=>new CSSUnitValue(t.value,t.unit)));
      const remaining=new Set(terms),values=targets.map(unit=>{let value=0;for(const term of remaining){const factor=conversionFactor(term.unit,unit);if(factor!==null){value+=term.value*factor;remaining.delete(term);}}return new CSSUnitValue(value,unit);});
      if(remaining.size)fail('Value contains unconverted units');return new CSSMathSum(...values);
    }
    type(){return pageObject(numericType(this));}
    equals(...values){numericType(this);return values.map(numericValue).every(value=>equalNumeric(this,value));}
    add(...values){return arithmetic(this,'sum',values);}
    sub(...values){return arithmetic(this,'sub',values);}
    mul(...values){return arithmetic(this,'product',values);}
    div(...values){return arithmetic(this,'div',values);}
    min(...values){return arithmetic(this,'min',values);}
    max(...values){return arithmetic(this,'max',values);}
  }
  class CSSUnitValue extends CSSNumericValue {
    constructor(value,unit){super(token);if(arguments.length<2)fail('Value and unit required');value=number(value);unit=str(unit).toLowerCase();if(!units.has(unit))fail('Invalid CSS unit');numeric.set(this,{value,unit});}
    get value(){return get(numeric,this).value;}
    set value(value){get(numeric,this).value=number(value);}
    get unit(){return get(numeric,this).unit;}
    toString(){const {value,unit}=get(numeric,this);const suffix=unit==='number'?'':unit==='percent'?'%':unit==='hz'?'Hz':unit==='khz'?'kHz':unit;
      if(!Number.isFinite(value))return `calc(${Number.isNaN(value)?'NaN':value<0?'-infinity':'infinity'}${suffix?' * 1'+suffix:''})`;
      return `${Object.is(value,-0)?0:value}${suffix}`;
    }
  }
  // Capture the builtin once; nested math must not read an author's
  // toString/call/apply override. Direct unit stringification stays unchanged.
  const serializeUnit=Function.prototype.call.bind(CSSUnitValue.prototype.toString);
  const dimensions=['length','angle','time','frequency','resolution','flex','percent'];
  const numericValue = value => numeric.has(value)||math.has(value)?value:new CSSUnitValue(number(value),'number');
  function numericType(value){
    if(math.has(value))return {...math.get(value).type};
    const own=get(numeric,value),dimension=units.get(own.unit);return dimension?{[dimension]:1}:{};
  }
  function applyHint(type,hint){
    const result={...type,percentHint:hint};
    if(result.percent){result[hint]=(result[hint]??0)+result.percent;delete result.percent;}
    return result;
  }
  function combineTypes(a,b,product=false){
    if(a.percentHint&&b.percentHint&&a.percentHint!==b.percentHint)fail('Incompatible percent hints');
    const hint=a.percentHint||b.percentHint;
    if(hint){a=applyHint(a,hint);b=applyHint(b,hint);}
    if(product){const result=hint?{percentHint:hint}:{};for(const key of dimensions){const n=(a[key]??0)+(b[key]??0);if(n)result[key]=n;}return result;}
    const same=(a,b)=>dimensions.every(key=>(a[key]??0)===(b[key]??0));
    if(same(a,b))return {...a};
    if(!hint&&(a.percent||b.percent))for(const key of dimensions.slice(0,-1)){
      const aa=applyHint(a,key),bb=applyHint(b,key);if(same(aa,bb))return aa;
    }
    fail('Incompatible numeric types');
  }
  class CSSNumericArray {
    constructor(key,values){if(key!==token)fail('Illegal constructor');
      for(let i=0;i<values.length;i++)Object.defineProperty(this,i,{value:values[i],enumerable:true,configurable:true});
      // WebIDL indexed getters expose configurable descriptors but reject
      // redefinition, deletion of supported indices and becoming non-extensible.
      // Ordinary expandos (including a shadowing length) remain permitted.
      const view=new Proxy(this,{
        defineProperty:(target,key,descriptor)=>index(key)!==null?false:Reflect.defineProperty(target,key,descriptor),
        deleteProperty:(target,key)=>index(key)!==null&&Number(key)<values.length?false:Reflect.deleteProperty(target,key),
        preventExtensions:()=>false,
      });
      numericArrays.set(view,values);return view;
    }
    get length(){return get(numericArrays,this).length;}
  }
  Object.defineProperty(CSSNumericArray,'length',{value:0});
  Object.defineProperty(CSSNumericArray.prototype,'length',{enumerable:true});
  function mathValues(self){
    const own=get(math,self);
    // Keep calculations on their private operand list. The public view is
    // created only on access, in the original value's realm even for a
    // borrowed getter, and never read back by the arithmetic implementation.
    return own.view??(own.view=new own.arrayType(token,own.values));
  }
  class CSSMathValue extends CSSNumericValue {
    constructor(key,operator,values){super(key);
      let type=numericType(values[0]);
      if(operator==='invert'){for(const k of dimensions)if(type[k])type[k]=-type[k];}
      if(operator!=='invert'&&operator!=='negate')for(let i=1;i<values.length;i++)type=combineTypes(type,numericType(values[i]),operator==='product');
      math.set(this,{operator,values,type,arrayType:CSSNumericArray,view:null});
    }
    get operator(){return get(math,this).operator;}
    toString(){return serializeMath(this,true);}
  }
  function variadic(values){if(!values.length)throw new (global().DOMException)('At least one value required','SyntaxError');return values.map(numericValue);}
  class CSSMathSum extends CSSMathValue {constructor(...values){super(token,'sum',variadic(values));}get values(){return mathValues(this);}}
  class CSSMathProduct extends CSSMathValue {constructor(...values){super(token,'product',variadic(values));}get values(){return mathValues(this);}}
  class CSSMathMin extends CSSMathValue {constructor(...values){super(token,'min',variadic(values));}get values(){return mathValues(this);}}
  class CSSMathMax extends CSSMathValue {constructor(...values){super(token,'max',variadic(values));}get values(){return mathValues(this);}}
  class CSSMathNegate extends CSSMathValue {constructor(value){if(!arguments.length)fail('Value required');super(token,'negate',[numericValue(value)]);}get value(){return get(math,this).values[0];}}
  class CSSMathInvert extends CSSMathValue {constructor(value){if(!arguments.length)fail('Value required');super(token,'invert',[numericValue(value)]);}get value(){return get(math,this).values[0];}}
  class CSSMathClamp extends CSSMathValue {
    constructor(lower,value,upper){if(arguments.length<3)fail('Three values required');super(token,'clamp',[lower,value,upper].map(numericValue));}
    get lower(){return get(math,this).values[0];}get value(){return get(math,this).values[1];}get upper(){return get(math,this).values[2];}
  }
  function serializeMath(value,top=false,bare=false){
    if(numeric.has(value))return serializeUnit(value);
    const {operator,values}=get(math,value);
    const nested=v=>serializeMath(v,false,false);
    let text;
    if(operator==='min'||operator==='max'||operator==='clamp')return `${operator}(${[...values].map(v=>serializeMath(v,false,true)).join(', ')})`;
    if(operator==='negate')text='-'+nested(values[0]);
    else if(operator==='invert')text='1 / '+nested(values[0]);
    else {
      text=nested(values[0]);
      for(let i=1;i<values.length;i++){
        const child=math.get(values[i]);
        if(operator==='sum'&&child?.operator==='negate')text+=' - '+nested(child.values[0]);
        else if(operator==='product'&&child?.operator==='invert')text+=' / '+nested(child.values[0]);
        else text+=(operator==='sum'?' + ':' * ')+nested(values[i]);
      }
    }
    return top?`calc(${text})`:bare?text:`(${text})`;
  }
  // A CSSMathValue's own stringifier preserves its expression structure. When
  // converted to a CSS value (for example inside a transform), serialize the
  // calculation tree instead: canonical units and numeric operands first.
  // https://drafts.csswg.org/css-values-4/#calc-serialize
  // This is only reached by explicit Typed OM access, never normal restyling.
  function calculationNode(value){
    const own=numeric.get(value);
    if(own){
      const unit=scales.has(own.unit)?canonical[units.get(own.unit)]:own.unit;
      return {unit,value:own.value*(scales.get(own.unit)??1)};
    }
    const {operator,values}=get(math,value),children=[...values].map(calculationNode);
    if(operator==='negate')return negativeCalculation(children[0]);
    if(operator==='invert'&&children[0].unit==='number'&&children[0].value!==0)return {unit:'number',value:1/children[0].value};
    return {operator,children};
  }
  function negativeCalculation(node){
    if(node.unit)return {...node,value:-node.value};
    if(node.operator==='sum')return {operator:'sum',children:node.children.map(negativeCalculation)};
    return {operator:'product',children:[{unit:'number',value:-1},node]};
  }
  function serializeCalculation(value){
    if(numeric.has(value))return CSSUnitValue.prototype.toString.call(value);
    const root=calculationNode(value);
    const text=calculationText(root,true);
    return ['min','max','clamp'].includes(root.operator)?text:`calc(${text})`;
  }
  function calculationText(node,bare=false){
    if(node.unit){
      const n=node.value,unit=node.unit,suffix=unit==='number'?'':unit==='percent'?'%':unit==='hz'?'Hz':unit==='khz'?'kHz':unit;
      if(!Number.isFinite(n)){const text=Number.isNaN(n)?'NaN':n<0?'-infinity':'infinity';return suffix?`(${text} * 1${suffix})`:text;}
      return `${Number(n.toPrecision(6))}${suffix}`;
    }
    const {operator,children}=node;
    if(['min','max','clamp'].includes(operator))return `${operator}(${children.map(child=>calculationText(child,true)).join(', ')})`;
    if(operator==='invert'){const text='1 / '+calculationText(children[0]);return bare?text:`(${text})`;}
    const terms=[];
    const collect=child=>{if(child.operator===operator)child.children.forEach(collect);else terms.push(child);};
    children.forEach(collect);
    const rank=child=>child.unit==='number'?'0':child.unit==='percent'?'1':child.unit?'2'+child.unit:'3';
    terms.sort((a,b)=>{const aa=rank(a),bb=rank(b);return aa<bb?-1:aa>bb?1:0;});
    let text=calculationText(terms[0]);
    for(let i=1;i<terms.length;i++){
      const child=terms[i];
      if(operator==='sum'&&child.unit&&child.value<0)text+=' - '+calculationText({...child,value:-child.value});
      else if(operator==='product'&&child.operator==='invert')text+=' / '+calculationText(child.children[0]);
      else text+=(operator==='sum'?' + ':' * ')+calculationText(child);
    }
    return bare?text:`(${text})`;
  }
  function negate(value){if(numeric.has(value)){const own=numeric.get(value);return new CSSUnitValue(-own.value,own.unit);}const own=math.get(value);return own?.operator==='negate'?own.values[0]:new CSSMathNegate(value);}
  function invert(value){if(numeric.has(value)&&numeric.get(value).unit==='number'){const n=numeric.get(value).value;if(n===0)throw new (global().RangeError)('Division by zero');return new CSSUnitValue(1/n,'number');}const own=math.get(value);return own?.operator==='invert'?own.values[0]:new CSSMathInvert(value);}
  function arithmetic(self,operation,args){
    numericType(self);if(!args.length)return self;
    const operator=operation==='sub'?'sum':operation==='div'?'product':operation;
    let values=[...args].map(numericValue);
    if(operation==='sub')values=values.map(negate);
    if(operation==='div')values=values.map(invert);
    const own=math.get(self);values=(own?.operator===operator?[...own.values]:[self]).concat(values);
    const allUnits=values.every(v=>numeric.has(v));
    if(allUnits){const records=values.map(v=>numeric.get(v));
      if(operator==='product'){
        const dimensional=records.filter(r=>r.unit!=='number');
        if(dimensional.length<=1)return new CSSUnitValue(records.reduce((v,r)=>v*r.value,1),dimensional[0]?.unit??'number');
      }else if(records.every(r=>r.unit===records[0].unit)){
        const nums=records.map(r=>r.value);
        return new CSSUnitValue(operator==='sum'?nums.reduce((a,b)=>a+b):operator==='min'?Math.min(...nums):Math.max(...nums),records[0].unit);
      }
    }
    const Ctor={sum:CSSMathSum,product:CSSMathProduct,min:CSSMathMin,max:CSSMathMax}[operator];return new Ctor(...values);
  }
  const canonical={length:'px',angle:'deg',time:'s',frequency:'hz',resolution:'dppx'};
  const unitKey = powers => Object.keys(powers).sort().map(key=>`${key}:${powers[key]}`).join(',');
  function combineTerms(terms){
    const result=new Map();for(const term of terms){const key=unitKey(term.powers);const old=result.get(key);if(old)old.value+=term.value;else result.set(key,{value:term.value,powers:term.powers});}return [...result.values()];
  }
  function sumValue(value){
    if(numeric.has(value)){
      const own=numeric.get(value),unit=scales.has(own.unit)?canonical[units.get(own.unit)]:own.unit;
      return [{value:own.value*(scales.get(own.unit)??1),powers:unit==='number'?{}:{[unit]:1}}];
    }
    const {operator,values}=get(math,value),terms=[...values].map(sumValue);
    if(operator==='sum')return combineTerms(terms.flat());
    if(operator==='negate')return terms[0].map(t=>({value:-t.value,powers:t.powers}));
    if(operator==='invert'){
      if(terms[0].length!==1)fail('Cannot invert a sum with different units');
      const own=terms[0][0];return [{value:1/own.value,powers:Object.fromEntries(Object.entries(own.powers).map(([key,power])=>[key,-power]))}];
    }
    if(operator==='product'){
      let result=[{value:1,powers:{}}];
      for(const list of terms){const next=[];for(const a of result)for(const b of list){const powers={...a.powers};for(const [key,power] of Object.entries(b.powers)){powers[key]=(powers[key]??0)+power;if(!powers[key])delete powers[key];}next.push({value:a.value*b.value,powers});}result=combineTerms(next);}return result;
    }
    if(terms.some(list=>list.length!==1)||terms.some(list=>unitKey(list[0].powers)!==unitKey(terms[0][0].powers)))fail('Cannot compare different units');
    const numbers=terms.map(list=>list[0].value);
    const result=operator==='min'?Math.min(...numbers):operator==='max'?Math.max(...numbers):Math.max(numbers[0],Math.min(numbers[1],numbers[2]));
    return [{value:result,powers:terms[0][0].powers}];
  }
  function requestedUnit(value){const unit=str(value).toLowerCase();if(!units.has(unit))throw new (global().DOMException)('Invalid unit','SyntaxError');return unit;}
  function scalarTerm(term){const entries=Object.entries(term.powers);if(entries.length>1||entries.length===1&&entries[0][1]!==1)fail('Compound units cannot be represented by CSSUnitValue');return {unit:entries[0]?.[0]??'number',value:term.value};}
  function conversionFactor(from,to){
    if(from===to)return 1;
    if(units.get(from)===units.get(to)&&scales.has(from)&&scales.has(to))return scales.get(from)/scales.get(to);
    return null;
  }
  function simplifyParsed(operator,values){
    values=values.flatMap(value=>math.get(value)?.operator===operator?[...math.get(value).values]:[value]);
    if(operator==='sum'){
      const combined=new Map(),out=[];
      for(const value of values){
        const neg=math.get(value)?.operator==='negate',leaf=neg?math.get(value).values[0]:value,own=numeric.get(leaf);
        if(!own){out.push(value);continue;}
        const unit=scales.has(own.unit)?canonical[units.get(own.unit)]:own.unit;
        const n=own.value*(scales.get(own.unit)??1)*(neg?-1:1);
        if(combined.has(unit)){const i=combined.get(unit);out[i]=new CSSUnitValue(n+(numeric.get(out[i])?.value??-numeric.get(math.get(out[i]).values[0]).value),unit);}
        else {combined.set(unit,out.length);out.push(neg?new CSSMathNegate(new CSSUnitValue(-n,unit)):new CSSUnitValue(n,unit));}
      }
      return new CSSMathSum(...out);
    }
    // Only literal factors collapse here. min/max and other expressions retain
    // their structure, rather than forcing layout-dependent unit conversion.
    if(values.every(v=>numeric.has(v))){const product=arithmetic(values[0],'product',values.slice(1));if(numeric.has(product))return product;}
    return new CSSMathProduct(...values);
  }
  function parseNumericText(text,preserve=false){
    const invalid=()=>{throw new (global().DOMException)('Invalid numeric CSS value','SyntaxError');};
    const parsed=parseCSSComponentValues(text);if(!parsed||parsed.tokens.length!==1)invalid();
    function atom(item){
      if(item?.kind==='number')return new CSSUnitValue(Number(item.value),'number');
      if(item?.kind==='dimension'){
        const unit=item.unit==='%'?'percent':item.unit.toLowerCase();
        if(!units.has(unit))invalid();
        // Property-associated calculations retain their operands in order,
        // but absolute leaves use canonical units. Keep standalone units.
        if(preserve&&parsed.tokens[0].kind==='function'&&scales.has(unit))
          return new CSSUnitValue(Number(item.value)*scales.get(unit),canonical[units.get(unit)]);
        return new CSSUnitValue(Number(item.value),unit);
      }
      if(item?.kind==='block'&&item.bracket==='(')return expression(item.args);
      if(item?.kind!=='function')invalid();
      if(item.name==='calc'){
        const value=expression(item.args);
        return numeric.has(value)?simplifyParsed('sum',[value]):value;
      }
      if(!['min','max','clamp'].includes(item.name))invalid();
      const lists=[[]];for(const t of item.args){if(t.kind===',')lists.push([]);else lists.at(-1).push(t);}
      const values=lists.map(expression);
      if(item.name==='clamp'){if(values.length!==3)invalid();return new CSSMathClamp(...values);}
      return new (item.name==='min'?CSSMathMin:CSSMathMax)(...values);
    }
    function expression(tokens){
      let at=0;
      function product(){if(at>=tokens.length)invalid();const values=[atom(tokens[at++])];
        while(tokens[at]?.kind==='*'||tokens[at]?.kind==='/'){
          const divide=tokens[at++].kind==='/';if(at>=tokens.length)invalid();const value=atom(tokens[at++]);values.push(divide?new CSSMathInvert(value):value);
        }
        return values.length===1?values[0]:preserve?new CSSMathProduct(...values):simplifyParsed('product',values);
      }
      const values=[product()];
      while(tokens[at]?.kind==='+'||tokens[at]?.kind==='-'){
        const op=tokens[at++];if(!op.spaced)invalid();const value=product();values.push(op.kind==='-'?new CSSMathNegate(value):value);
      }
      if(at!==tokens.length)invalid();return values.length===1?values[0]:preserve?new CSSMathSum(...values):simplifyParsed('sum',values);
    }
    try{return atom(parsed.tokens[0]);}catch(error){if(error instanceof global().TypeError)invalid();throw error;}
  }
  function equalNumeric(a,b){
    if(numeric.has(a)&&numeric.has(b)){const x=numeric.get(a),y=numeric.get(b);return x.unit===y.unit&&x.value===y.value;}
    const x=math.get(a),y=math.get(b);return !!x&&!!y&&x.operator===y.operator&&x.values.length===y.values.length&&[...x.values].every((v,i)=>equalNumeric(v,y.values[i]));
  }
  const fragment = value => references.has(value)?value:str(value);
  const index = key => typeof key==='string'&&/^(?:0|[1-9][0-9]*)$/.test(key)&&Number(key)<0xffffffff?Number(key):null;
  // Transform objects are used only through Typed OM. They share its numeric
  // algebra and the page's geometry implementation, never the layout hot path.
  function component(self,kind){const value=get(components,self);if(kind&&value.kind!==kind)fail('Illegal invocation');return value;}
  function typedNumber(value,dimension,percent=false,numberish=false){
    if(numberish&&!numeric.has(value)&&!math.has(value)){
      if(typeof value==='symbol')fail('A number is required');value=number(value);if(!Number.isFinite(value))fail('A finite number is required');value=new CSSUnitValue(value,'number');
    }
    if(!numeric.has(value)&&!math.has(value))fail('CSSNumericValue required');
    let type=numericType(value);
    if(percent){if(type.percentHint&&type.percentHint!=='length')fail('Incompatible percent hint');type=applyHint(type,'length');}
    if(type.percentHint&&(!percent||type.percentHint!=='length')
      ||dimensions.some(key=>(type[key]??0)!==(key===dimension?1:0)))fail('Incompatible transform units');
    return value;
  }
  const length=value=>typedNumber(value,'length');
  const lengthPercent=value=>typedNumber(value,'length',true);
  const angle=value=>typedNumber(value,'angle');
  const scalar=value=>typedNumber(value,null,false,true);
  function perspective(value){
    if(numeric.has(value)||math.has(value))return length(value);
    if(!keywords.has(value))value=new CSSKeywordValue(str(value));
    if(keywords.get(value).toLowerCase()!=='none')fail('Perspective requires a length or none');return value;
  }
  function matrixValue(value){if(!matrices?.isMatrix(value))fail('DOMMatrixReadOnly required');return value;}
  function converted(value,unit){
    const terms=sumValue(value);if(terms.length!==1)fail('Transform has unresolved units');
    const own=scalarTerm(terms[0]),factor=conversionFactor(own.unit,unit);if(factor===null)fail('Transform has unresolved units');return own.value*factor;
  }
  class CSSTransformComponent {
    constructor(key,record){if(key!==token)fail('Illegal constructor');components.set(this,record);}
    get is2D(){return component(this).is2D;}
    set is2D(value){const own=component(this);if(!['skew','skewX','skewY','perspective'].includes(own.kind))own.is2D=Boolean(value);}
    toString(){return serializeTransform(component(this));}
    toMatrix(){return transformMatrix(component(this));}
  }
  class CSSTranslate extends CSSTransformComponent {
    constructor(x,y,z=undefined){if(arguments.length<2)fail('Two coordinates required');super(token,{kind:'translate',x:lengthPercent(x),y:lengthPercent(y),z:z===undefined?new CSSUnitValue(0,'px'):length(z),is2D:z===undefined});}
  }
  class CSSRotate extends CSSTransformComponent {
    constructor(x,y,z,a){
      if(arguments.length===1)super(token,{kind:'rotate',x:new CSSUnitValue(0,'number'),y:new CSSUnitValue(0,'number'),z:new CSSUnitValue(1,'number'),angle:angle(x),is2D:true});
      else {if(arguments.length<4)fail('An angle or three coordinates and angle required');super(token,{kind:'rotate',x:scalar(x),y:scalar(y),z:scalar(z),angle:angle(a),is2D:false});}
    }
  }
  class CSSScale extends CSSTransformComponent {
    constructor(x,y,z=undefined){if(arguments.length<2)fail('Two coordinates required');super(token,{kind:'scale',x:scalar(x),y:scalar(y),z:z===undefined?new CSSUnitValue(1,'number'):scalar(z),is2D:z===undefined});}
  }
  class CSSSkew extends CSSTransformComponent {
    constructor(ax,ay){if(arguments.length<2)fail('Two angles required');super(token,{kind:'skew',ax:angle(ax),ay:angle(ay),is2D:true});}
  }
  class CSSSkewX extends CSSTransformComponent {
    constructor(ax){if(!arguments.length)fail('Angle required');super(token,{kind:'skewX',ax:angle(ax),is2D:true});}
  }
  class CSSSkewY extends CSSTransformComponent {
    constructor(ay){if(!arguments.length)fail('Angle required');super(token,{kind:'skewY',ay:angle(ay),is2D:true});}
  }
  class CSSPerspective extends CSSTransformComponent {
    constructor(value){if(!arguments.length)fail('Length required');super(token,{kind:'perspective',length:perspective(value),is2D:false});}
  }
  class CSSMatrixComponent extends CSSTransformComponent {
    constructor(matrix,options={}){
      matrixValue(matrix);if(options!=null&&typeof options!=='object'&&typeof options!=='function')fail('Options dictionary required');
      const requested=options?.is2D;
      super(token,{kind:'matrix',matrix,is2D:requested===undefined?matrices.snapshot(matrix).is2D:Boolean(requested)});
    }
  }
  Object.defineProperty(CSSRotate,'length',{value:1,configurable:true});
  for(const [ctor,kind,fields]of [
    [CSSTranslate,'translate',{x:lengthPercent,y:lengthPercent,z:length}],
    [CSSRotate,'rotate',{x:scalar,y:scalar,z:scalar,angle}],
    [CSSScale,'scale',{x:scalar,y:scalar,z:scalar}],
    [CSSSkew,'skew',{ax:angle,ay:angle}],[CSSSkewX,'skewX',{ax:angle}],[CSSSkewY,'skewY',{ay:angle}],
    [CSSPerspective,'perspective',{length:perspective}],[CSSMatrixComponent,'matrix',{matrix:matrixValue}],
  ])for(const [name,convert]of Object.entries(fields))Object.defineProperty(ctor.prototype,name,{
    get(){return component(this,kind)[name];},set(value){const own=component(this,kind),converted=convert(value);own[name]=converted;},enumerable:true,configurable:true,
  });
  function serializeTransform(own){
    const args=values=>values.map(serializeCalculation).join(', ');
    switch(own.kind){
      case 'translate':return `${own.is2D?'translate':'translate3d'}(${args(own.is2D?[own.x,own.y]:[own.x,own.y,own.z])})`;
      case 'scale':return `${own.is2D?'scale':'scale3d'}(${args(own.is2D?[own.x,own.y]:[own.x,own.y,own.z])})`;
      case 'rotate':return `${own.is2D?'rotate':'rotate3d'}(${args(own.is2D?[own.angle]:[own.x,own.y,own.z,own.angle])})`;
      case 'skew':return `skew(${args(numeric.get(own.ay)?.value===0?[own.ax]:[own.ax,own.ay])})`;
      case 'skewX':return `skewX(${args([own.ax])})`;
      case 'skewY':return `skewY(${args([own.ay])})`;
      case 'perspective':{
        let text=keywords.has(own.length)?CSSKeywordValue.prototype.toString.call(own.length):serializeCalculation(own.length);
        if(numeric.get(own.length)?.value<0)text=`calc(${text})`;
        return `perspective(${text})`;
      }
      case 'matrix':{const {values}=matrices.snapshot(own.matrix);return `${own.is2D?'matrix':'matrix3d'}(${(own.is2D?[values[0],values[1],values[4],values[5],values[12],values[13]]:values).join(', ')})`;}
    }
  }
  function transformMatrix(own){
    if(own.kind==='matrix'){
      const {values,is2D}=matrices.snapshot(own.matrix);
      // The component chooses CSS serialization; toMatrix only projects a
      // 3D matrix when explicitly requested, otherwise copying its dimension.
      if(own.is2D&&!is2D)return matrices.fromValues([values[0],values[1],values[4],values[5],values[12],values[13]],true);
      return matrices.fromValues(values,is2D);
    }
    const result=matrices.fromValues([1,0,0,1,0,0],own.is2D);
    switch(own.kind){
      case 'translate':result.translateSelf(converted(own.x,'px'),converted(own.y,'px'),own.is2D?0:converted(own.z,'px'));break;
      case 'scale':result.scaleSelf(converted(own.x,'number'),converted(own.y,'number'),own.is2D?1:converted(own.z,'number'));break;
      case 'rotate':{
        const a=converted(own.angle,'deg');
        if(own.is2D)result.rotateSelf(a);else result.rotateAxisAngleSelf(converted(own.x,'number'),converted(own.y,'number'),converted(own.z,'number'),a);break;
      }
      case 'skew':result.b=Math.tan(converted(own.ay,'rad'));result.c=Math.tan(converted(own.ax,'rad'));break;
      case 'skewX':result.skewXSelf(converted(own.ax,'deg'));break;
      case 'skewY':result.skewYSelf(converted(own.ay,'deg'));break;
      case 'perspective':if(!keywords.has(own.length))result.m34=-1/Math.max(1,converted(own.length,'px'));break;
    }
    return result;
  }
  const transformComponent=value=>{component(value);return value;};
  const transformHandler={
    get(target,key,receiver){const i=index(key);return i===null?Reflect.get(target,key,receiver):transforms.get(target)[i];},
    set(target,key,value,receiver){const i=index(key);if(i===null)return Reflect.set(target,key,value,receiver);
      const list=transforms.get(target);transformComponent(value);if(i>list.length)throw new (global().RangeError)('Index exceeds length');list[i]=value;return true;},
    has(target,key){const i=index(key);return i===null?Reflect.has(target,key):i<transforms.get(target).length;},
    ownKeys(target){return [...transforms.get(target).keys()].map(String).concat(Reflect.ownKeys(target));},
    getOwnPropertyDescriptor(target,key){const i=index(key);if(i!==null&&i<transforms.get(target).length)return {value:transforms.get(target)[i],writable:true,enumerable:true,configurable:true};return Reflect.getOwnPropertyDescriptor(target,key);},
    deleteProperty(target,key){const i=index(key);return i!==null&&i<transforms.get(target).length?false:Reflect.deleteProperty(target,key);},
  };
  class CSSTransformValue extends CSSStyleValue {
    constructor(values){super(token,'',null);if(!arguments.length||values==null||typeof values[Symbol.iterator]!=='function')fail('Iterable required');
      const list=Array.from(values,transformComponent);if(!list.length)fail('At least one transform required');
      const proxy=new Proxy(this,transformHandler);transforms.set(this,list);transforms.set(proxy,list);raw.set(proxy,raw.get(this));return proxy;
    }
    get length(){return get(transforms,this).length;}
    get is2D(){return get(transforms,this).every(value=>component(value).is2D);}
    toString(){return get(transforms,this).map(value=>serializeTransform(component(value))).join(' ');}
    toMatrix(){const list=get(transforms,this),result=matrices.fromValues([1,0,0,1,0,0],true);for(const value of list)result.multiplySelf(transformMatrix(component(value)));return result;}
  }
  function parseTransformList(tokens){
    const zero=unit=>new CSSUnitValue(0,unit),one=()=>new CSSUnitValue(1,'number');
    function read(item,unit){
      if(unit==='perspective'&&item?.kind==='ident'&&item.value.toLowerCase()==='none')return new CSSKeywordValue('none');
      const value=item.kind==='number'?new CSSUnitValue(Number(item.value),'number')
        :item.kind==='dimension'?new CSSUnitValue(Number(item.value),item.unit==='%'?'percent':item.unit)
        :parseNumericText(item.source??'');
      if(numeric.get(value)?.unit==='number'&&numeric.get(value).value===0&&unit!=='number')return zero(unit==='angle'?'deg':'px');
      if(unit==='number'&&numericType(value).percent===1)return new CSSUnitValue(converted(value,'percent')/100,'number');
      return value;
    }
    return new CSSTransformValue(tokens.map(item=>{
      if(item.kind!=='function'||!item.args.length||item.args.length%2!==1)fail('Invalid transform function');
      const input=[];for(let i=0;i<item.args.length;i++)if(i%2){if(item.args[i].kind!==',')fail('Invalid transform separator');}else input.push(item.args[i]);
      const name=item.name,n=input.length;
      const requireCount=(min,max=min)=>{if(n<min||n>max)fail('Invalid transform argument count');};
      const v=(i,unit)=>read(input[i],unit);
      switch(name){
        case 'matrix':case 'matrix3d':requireCount(name==='matrix'?6:16);return new CSSMatrixComponent(matrices.fromValues(input.map((_,i)=>converted(typedNumber(v(i,'number'),null),'number')),name==='matrix'));
        case 'translate':requireCount(1,2);return new CSSTranslate(v(0,'length'),n===2?v(1,'length'):zero('px'));
        case 'translatex':requireCount(1);return new CSSTranslate(v(0,'length'),zero('px'));
        case 'translatey':requireCount(1);return new CSSTranslate(zero('px'),v(0,'length'));
        case 'translatez':requireCount(1);return new CSSTranslate(zero('px'),zero('px'),v(0,'length'));
        case 'translate3d':requireCount(3);return new CSSTranslate(v(0,'length'),v(1,'length'),v(2,'length'));
        case 'scale':requireCount(1,2);{const x=v(0,'number');return new CSSScale(x,n===2?v(1,'number'):x);}
        case 'scalex':requireCount(1);return new CSSScale(v(0,'number'),one());
        case 'scaley':requireCount(1);return new CSSScale(one(),v(0,'number'));
        case 'scalez':requireCount(1);return new CSSScale(one(),one(),v(0,'number'));
        case 'scale3d':requireCount(3);return new CSSScale(v(0,'number'),v(1,'number'),v(2,'number'));
        case 'rotate':requireCount(1);return new CSSRotate(v(0,'angle'));
        case 'rotatex':case 'rotatey':case 'rotatez':requireCount(1);return new CSSRotate(name==='rotatex'?1:0,name==='rotatey'?1:0,name==='rotatez'?1:0,v(0,'angle'));
        case 'rotate3d':requireCount(4);return new CSSRotate(v(0,'number'),v(1,'number'),v(2,'number'),v(3,'angle'));
        case 'skew':requireCount(1,2);return new CSSSkew(v(0,'angle'),n===2?v(1,'angle'):zero('deg'));
        case 'skewx':requireCount(1);return new CSSSkewX(v(0,'angle'));
        case 'skewy':requireCount(1);return new CSSSkewY(v(0,'angle'));
        case 'perspective':requireCount(1);return new CSSPerspective(v(0,'perspective'));
        default:fail('Unknown transform function');
      }
    }));
  }
  matrices?.setTransformParser(text=>{
    const parsed=parseCSSComponentValues(text);if(!parsed||parsed.pending||!parsed.tokens.length)return null;
    const only=parsed.tokens.length===1?parsed.tokens[0]:null;
    // CSS keyword matching uses decoded tokens, including escapes/comments.
    if(only?.kind==='ident'&&only.value.toLowerCase()==='none')return matrices.fromValues([1,0,0,1,0,0],true);
    if(!supports('transform',text)||parsed.tokens.some(value=>value.kind!=='function'))return null;
    try{return parseTransformList(parsed.tokens).toMatrix();}catch(error){if(error instanceof global().TypeError||error instanceof global().DOMException)return null;throw error;}
  });
  class CSSVariableReferenceValue {
    constructor(variable,fallback=null){
      if(!arguments.length)fail('Variable required');
      if(fallback!==null&&!fragments.has(fallback))fail('CSSUnparsedValue required');
      references.set(this,{variable:'',fallback});this.variable=variable;
    }
    get variable(){return get(references,this).variable;}
    set variable(value){const own=get(references,this);value=str(value);if(!value.startsWith('--'))fail('Invalid custom property name');own.variable=value;}
    get fallback(){return get(references,this).fallback;}
  }
  const fragmentHandler={
    get(target,key,receiver){const i=index(key);return i===null?Reflect.get(target,key,receiver):fragments.get(target)[i];},
    set(target,key,value,receiver){const i=index(key);if(i===null)return Reflect.set(target,key,value,receiver);
      const list=fragments.get(target);value=fragment(value);if(i>list.length)throw new (global().RangeError)('Index exceeds length');list[i]=value;return true;},
    has(target,key){const i=index(key);return i===null?Reflect.has(target,key):i<fragments.get(target).length;},
    ownKeys(target){return [...fragments.get(target).keys()].map(String).concat(Reflect.ownKeys(target));},
    getOwnPropertyDescriptor(target,key){const i=index(key);if(i!==null&&i<fragments.get(target).length)return {value:fragments.get(target)[i],writable:true,enumerable:true,configurable:true};return Reflect.getOwnPropertyDescriptor(target,key);},
  };
  class CSSUnparsedValue extends CSSStyleValue {
    constructor(values){super(token,'',null);if(!arguments.length||values==null||typeof values[Symbol.iterator]!=='function')fail('Iterable required');
      const list=Array.from(values,fragment),proxy=new Proxy(this,fragmentHandler);
      fragments.set(this,list);fragments.set(proxy,list);raw.set(proxy,raw.get(this));return proxy;
    }
    get length(){return get(fragments,this).length;}
    toString(){return serializeFragments(this,new Set());}
  }
  function serializeFragments(value,seen){
    if(seen.has(value))fail('Cyclic CSSUnparsedValue');seen.add(value);
    let result='',previous='';
    for(const part of get(fragments,value)){
      let text;
      if(references.has(part)){const ref=references.get(part);text='var('+cssEscape(ref.variable)+(ref.fallback===null?'':','+serializeFragments(ref.fallback,seen))+')';}
      else text=part;
      // Preserve token boundaries when independently supplied strings meet.
      if(previous&&text&&/[\w\u0080-\uffff-]$/.test(previous)&&/^[\w\u0080-\uffff-]/.test(text))result+='/**/';
      result+=text;if(text)previous=text;
    }
    seen.delete(value);return result;
  }
  function unparsedParts(text,tokens=parseCSSComponentValues(text)?.tokens??[]){
    const parts=[];let cursor=0;
    const add=value=>{if(typeof value==='string'){if(!value)return;const last=parts.length-1;if(typeof parts[last]==='string')parts[last]+=value;else parts.push(value);}else parts.push(value);};
    for(const item of tokens){
      if(item.kind!=='function')continue;
      const at=text.indexOf(item.source,cursor);if(at<0)continue;
      add(text.slice(cursor,at));
      const open=item.source.indexOf('('),inside=item.source.slice(open+1,-1);
      if(item.name==='var'){
        const name=item.args[0];
        const after=inside.slice(inside.indexOf(name.source)+name.source.length).replace(/^(?:[\t\n\r\f ]|\/\*[\s\S]*?\*\/)*/,'');
        add(new CSSVariableReferenceValue(name.value,after.startsWith(',')?new CSSUnparsedValue(unparsedParts(after.slice(1))):null));
      }else{
        add(item.source.slice(0,open+1));for(const part of unparsedParts(inside,item.args))add(part);add(')');
      }
      cursor=at+item.source.length;
    }
    add(text.slice(cursor));return parts;
  }
  const shorthandCache=new Map();
  function isShorthand(name){
    if(name.startsWith('--'))return false;
    // The declaration backend may keep grid-template as a single entry.
    if(name==='grid-template')return true;
    if(shorthandCache.has(name))return shorthandCache.get(name);
    const style=declaration();style.setProperty(name,'initial');
    const result=style.length>1;shorthandCache.set(name,result);return result;
  }
  function reify(name,text,registered=false,imageBase,computed=false) {
    const parsed=parseCSSComponentValues(text);
    if(name.startsWith('--')&&!registered||parsed?.pending)return new CSSUnparsedValue(unparsedParts(text,parsed?.tokens));
    if(!name.startsWith('--')&&isShorthand(name))return new CSSStyleValue(token,text,name);
    const tokens=parsed?.tokens;
    const ident=tokens?.length===1&&tokens[0].kind==='ident'?tokens[0].value:null;
    if(!name.startsWith('--')&&opaqueValue(canonicalCssProperty(name),ident?.toLowerCase(),computed))
      return new CSSStyleValue(token,text,name);
    if(ident!=null)return new CSSKeywordValue(ident);
    if(imageProperty(name)&&tokens?.length===1&&tokens[0].kind==='function'){
      const item=tokens[0];
      if(item.name==='url'){
        const url=decodeCssString(item.source.slice(item.source.indexOf('(')+1,-1));
        return new CSSImageValue(token,cssURL(url),imageBase??baseURL(),url);
      }
      if(/^(?:repeating-)?(?:linear|radial|conic)-gradient$/.test(item.name))
        return new CSSImageValue(token,text,imageBase??baseURL(),null);
    }
    if(name==='transform'&&tokens?.length)return parseTransformList(tokens);
    if(tokens?.length===1&&tokens[0].kind==='function'&&['calc','min','max','clamp'].includes(tokens[0].name))return parseNumericText(text);
    const n=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?$/i.exec(text);
    if(n){
      const unit=n[2]==='%'?'percent':n[2]?.toLowerCase()??'number';
      if(units.has(unit)){
        const value=Number(n[1]);
        // A pure percentage can be clamped without a reference size.
        // A mixed calc() must keep all terms until its basis is known.
        const clamp=computed&&unit==='percent'&&nonnegative.test(canonicalCssProperty(name));
        return new CSSUnitValue(clamp?Math.max(0,value):value,unit);
      }
    }
    return new CSSStyleValue(token,text,name);
  }
  function reifyList(name,text,registered=false,imageBase,computed=false){
    if(name.startsWith('--'))return [reify(name,text,registered,imageBase,computed)];
    // A transition property list has no sequence of typed values. Keep
    // its commas so a get() followed by set() transfers the entire list.
    if(!repeatedProperty(name)||canonicalCssProperty(name)==='transition-property'||parseCSSComponentValues(text)?.pending)
      return [reify(name,text,false,imageBase,computed)];
    // Split only top-level commas; quoted names, escapes and function arguments
    // belong to a single item. This runs solely for explicit Typed OM access.
    const values=[];let start=0,depth=0,quote='';
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='\\'){i++;continue;}
      if(quote){if(c===quote)quote='';continue;}
      if(c==='"'||c==="'"){quote=c;continue;}
      if(c==='/'&&text[i+1]==='*'){const end=text.indexOf('*/',i+2);i=end<0?text.length:end+1;continue;}
      if('([{'.includes(c))depth++;
      else if(')]}'.includes(c))depth--;
      else if(c===','&&!depth){values.push(reify(name,text.slice(start,i).trim(),false,imageBase,computed));start=i+1;}
    }
    values.push(reify(name,text.slice(start).trim(),false,imageBase,computed));return values;
  }
  function parse(name,value){name=property(name);const text=str(value).trim();if(!text||!supports(name,text))fail('Invalid CSS value');
    // The CSS declaration parser handles normalization; complex values retain
    // their property association until represented by a specialized class.
    const style=declaration();style.setProperty(name,text);const normalized=style.getPropertyValue(name)||text;
    return reifyList(name,normalized,false,imageProperty(name)?baseURL():undefined);
  }
  function mapValueRecord(own,style,name){
    const text=style.getPropertyValue(name),source=!text&&pending(style,name);
    const registered=name.startsWith('--')&&own.computedElement&&registration(own.computedElement,name)?.syntax.universal===false;
    // An empty custom property's token stream is a value, not an absent entry.
    let present=Boolean(text||source);
    if(!present&&name.startsWith('--')){
      if(own.computedElement)present=style.hasProperty(name);
      else for(let i=0;i<style.length;i++)if(style.item(i)===name){present=true;break;}
    }
    const typed=own.writable&&own.hasTypedSources&&typedSources.get(inlineStyleRecord(style,name));
    return {name,text,source,registered,present,typed,computed:Boolean(own.computedElement),
      imageBase:text&&imageProperty(name)?baseURL(own.owner??own.computedElement):undefined};
  }
  function mapValues({name,text,source,registered,present,imageBase,typed,computed}){
    if(typed&&present)return pageArray([typed.keyword?new CSSKeywordValue(typed.keyword):parseNumericText(typed.numeric,true)]);
    return pageArray(source?[new CSSUnparsedValue(unparsedParts(source))]:present?reifyList(name,text,registered,imageBase,computed):[]);
  }
  function mapSnapshot(self,kind){
    const own=mapRecord(self),style=own.read(),pairs=[];
    for(let i=0;i<style.length;i++){const name=style.item(i);pairs.push(kind==='key'?{name}:mapValueRecord(own,style,name));}
    if(own.computedElement)pairs.sort(compareComputedNames);
    return pairs;
  }
  const mapIteratorPrototype={
    next(){
      const own=get(mapIterators,this),pair=own.pairs?.[own.index++];
      if(!pair){own.pairs=null;return own.result({value:undefined,done:true});}
      // A borrowed next() can come from another page. Only its entry pair is
      // new in that page; the snapshot's values retain their source realm.
      const value=own.kind==='key'?pair.name:own.kind==='value'?own.values(pair):pageArray([pair.name,own.values(pair)]);
      return own.result({value,done:false});
    },
  };
  Object.setPrototypeOf(mapIteratorPrototype,Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())));
  Object.defineProperty(mapIteratorPrototype,Symbol.toStringTag,{value:'StylePropertyMapReadOnly Iterator',configurable:true});
  function mapIterator(self,kind){
    // Declared/computed property maps expose one reified declaration snapshot
    // per traversal. Later writes must not mix new values into that snapshot.
    const pairs=mapSnapshot(self,kind),iterator=Object.create(mapIteratorPrototype);
    mapIterators.set(iterator,{pairs,index:0,kind,values:mapValues,result:pageObject});return iterator;
  }
  function readMapValues(self,name,count){
    // Brand validation precedes author conversion. Native get/has must not
    // dispatch through an author-replaced public getAll method.
    const own=mapRecord(self);
    if(!count)fail('Property required');
    name=property(name);return mapValues(mapValueRecord(own,own.read(),name));
  }
  class StylePropertyMapReadOnly {
    constructor(key,style){if(key!==token)fail('Illegal constructor');maps.set(this,{read:style,owner:null,computedElement:null,writable:false});}
    get(name){return readMapValues(this,name,arguments.length)[0];}
    getAll(name){return readMapValues(this,name,arguments.length);}
    has(name){return readMapValues(this,name,arguments.length).length>0;}
    get size(){return mapRecord(this).read().length;}
    keys(){return mapIterator(this,'key');}
    values(){return mapIterator(this,'value');}
    entries(){return mapIterator(this,'entry');}
    forEach(callback,thisArg=undefined){mapRecord(this);if(typeof callback!=='function')fail('Callback required');for(const value of mapSnapshot(this))Reflect.apply(callback,thisArg,[mapValues(value),value.name,this]);}
  }
  // WebIDL converts the whole variadic union before the setter algorithm.
  // A later string coercion may mutate an earlier numeric platform object.
  const typedInputs=values=>values.map(value=>raw.has(value)?value:str(value));
  class StylePropertyMap extends StylePropertyMapReadOnly {
    set(name,...values){const own=writableMap(this),nameText=str(name);values=typedInputs(values);name=property(nameText);if(!values.length)fail('At least one value required');if(values.length>1&&!repeatedProperty(name))fail('Property accepts one value');
      const texts=values.map(value=>styleValueText(own,name,value));
      for(const text of texts){if(!supports(name,text)||texts.length>1&&parseCSSComponentValues(text)?.pending)fail('Invalid CSS value');}
      const text=texts.join(', ');if(!supports(name,text))fail('Invalid CSS value');
      const style=own.read();
      style.setProperty(name,text);
      if(values.length===1){
        const item=values[0],property=canonicalCssProperty(name),rule=ruleComponents.test(property);
        const keyword=rule&&keywords.get(item)?.toLowerCase();
        const unit=numeric.get(item);
        // CSS text canonicalizes opacity percentages to numbers. Keep the
        // typed unit on the inline declaration only, never the mutable input.
        const keepUnit=unit&&(rule||unit.unit==='percent'&&/(^|-)opacity$/.test(property));
        if(keyword||keepUnit||math.has(item)&&!isShorthand(name)){
          const record=inlineStyleRecord(style,name);
          if(record){typedSources.set(record,keyword?{keyword}:{numeric:text});own.hasTypedSources=true;}
        }
      }
    }
    append(name,...values){const own=writableMap(this),nameText=str(name);values=typedInputs(values);name=property(nameText);if(!repeatedProperty(name))fail('Property does not accept a list');if(!values.length)return;
      const style=own.read(),old=style.getPropertyValue(name);
      if(pending(style,name)!==undefined)fail('Pending shorthand cannot be appended');
      for(const value of [...(old?[old]:[]),...values]){
        if(fragments.has(value))fail('Unparsed values cannot be appended');
        const text=styleValueText(own,name,value),parsed=parseCSSComponentValues(text);
        if(!supports(name,text)||parsed?.pending||/^(initial|inherit|unset|revert|revert-layer)$/i.test(text.trim()))fail('Invalid appended value');
      }
      setMapValue.call(this,name,...(old?[old]:[]),...values);
    }
    delete(name){const own=writableMap(this);if(!arguments.length)fail('Property required');name=property(name);own.read().removeProperty(name);}
    clear(){writableMap(this).read().cssText='';}
  }
  const setMapValue=StylePropertyMap.prototype.set;
  function typedNumericText(name,value){
    const type=numericType(value),keys=dimensions.filter(key=>type[key]);
    let bit=0;
    // Match Typed OM's numeric dimensions, not CSS text such as unitless zero.
    // A percentage hint does not match a plain length/number base type.
    if(keys.length===0&&!type.percentHint)bit=typedNumericBits.number;
    else if(keys.length===1&&type[keys[0]]===1&&(keys[0]==='percent'||!type.percentHint))bit=typedNumericBits[keys[0]];
    name=canonicalCssProperty(name);
    if(!(bit&typedNumericPropertyMask(name)))fail('Property does not accept this numeric type');
    // Native-style conversion reads private records, never author overrides
    // of type/value/unit/toString/Symbol.toPrimitive on a platform object.
    const unit=numeric.get(value);
    if(!unit)return serializeMath(value,true);
    const text=serializeUnit(value);
    if(unit.value<0&&nonnegative.test(name)||
       (name==='z-index'||name==='order')&&!Number.isInteger(unit.value)||
       ['widows','orphans','column-count','flex-line-count'].includes(name)&&
         (unit.value<1||!Number.isInteger(unit.value))||
       name==='font-weight'&&(unit.value<1||unit.value>1000))return 'calc('+text+')';
    return text;
  }
  function styleValueText(own,name,value){
    if(numeric.has(value)||math.has(value))return typedNumericText(name,value);
    const color=colors.serialize(value);
    if(color!==null)return color;
    const image=imageValues.get(value);
    if(image){
      if(!imageProperty(name))fail('Property does not accept an image');
      return baseURL(own.owner)===image.base?image.text:image.absolute;
    }
    if(keywords.has(value)){
      const text=keywords.get(value),keyword=text.toLowerCase(),property=canonicalCssProperty(name);
      // Named colors and property names inside transition lists are
      // represented by property-associated CSSStyleValues.
      if(!cssWide.test(keyword)&&!property.startsWith('--')&&(
        (property==='color'||property.endsWith('-color'))&&keyword!=='auto'&&keyword!=='currentcolor'||
        !ruleComponents.test(property)&&opaqueValue(property,keyword,false)
      ))fail('Property does not accept this keyword');
      return cssEscape(text);
    }
    if(raw.has(value)){const associated=raw.get(value).associated;if(associated&&associated!==name)fail('Value belongs to another property');return String(value);}
    return str(value);
  }
  const colors=createTypedColors({CSSStyleValue,CSSUnitValue,CSSKeywordValue,token,global,fail,str,keywords,
    isNumeric:value=>numeric.has(value)||math.has(value),numericType,serializeNumber:serializeCalculation,pageArray,window:!!supports});
  const interfaces={...colors.interfaces,CSSNumericArray,CSSMathValue,CSSMathSum,CSSMathProduct,CSSMathMin,CSSMathMax,CSSMathNegate,CSSMathInvert,CSSMathClamp,CSSStyleValue,CSSImageValue,CSSKeywordValue,CSSNumericValue,CSSUnitValue,CSSUnparsedValue,CSSVariableReferenceValue,CSSTransformComponent,CSSTransformValue,CSSTranslate,CSSRotate,CSSScale,CSSSkew,CSSSkewX,CSSSkewY,CSSPerspective,CSSMatrixComponent,StylePropertyMapReadOnly,StylePropertyMap};
  for(const [name,ctor] of Object.entries(interfaces)){
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
    for(const key of Object.getOwnPropertyNames(ctor.prototype))if(key!=='constructor')
      Object.defineProperty(ctor.prototype,key,{enumerable:true});
  }
  for(const ctor of [CSSStyleValue,StylePropertyMapReadOnly,CSSNumericValue,CSSMathValue,CSSTransformComponent,colors.interfaces.CSSColorValue])
    Object.defineProperty(ctor,'length',{value:0,configurable:true});
  for(const ctor of [CSSStyleValue,CSSNumericValue])
    Object.defineProperty(ctor,'parse',{enumerable:true});
  Object.defineProperty(CSSStyleValue,'parseAll',{enumerable:true});
  function setValueIteration(arrayPrototype){
    // WebIDL indexed value iterables use Array's generic operations directly:
    // iterators remain live, but forEach captures the initial length.
    for(const ctor of [CSSNumericArray,CSSUnparsedValue,CSSTransformValue])for(const key of ['entries','keys','values','forEach',Symbol.iterator])
      Object.defineProperty(ctor.prototype,key,{value:arrayPrototype[key===Symbol.iterator?'values':key],writable:true,enumerable:key!==Symbol.iterator,configurable:true});
  }
  setValueIteration(Array.prototype);
  Object.defineProperty(StylePropertyMapReadOnly.prototype,Symbol.iterator,{value:StylePropertyMapReadOnly.prototype.entries,writable:true,configurable:true});
  const factories={};for(const unit of units.keys()){const name=unit==='q'?'Q':unit==='hz'?'Hz':unit==='khz'?'kHz':unit;factories[name]=function(value){if(!arguments.length)fail('Value required');return new CSSUnitValue(value,unit);};}
  const inline=new WeakMap(),resolved=new WeakMap();
  return {interfaces,factories,
    // Host-private CSSNumberish conversion reads native records, not authored
    // value/unit/to hooks. Shared brands also accept values from another realm.
    // Convert CSSNumericValue to a detached length/percentage snapshot.
    // In particular, never consult the author's value or unit accessors.
    isNumericValue:value=>numeric.has(value)||math.has(value),
    timelineKeyword:value=>keywords.get(value),
    timelinePercent(value){
      if(!numeric.has(value)&&!math.has(value))return;
      const terms=sumValue(value);
      if(terms.length!==1)return;
      const one=scalarTerm(terms[0]);
      if(one.unit==='percent'&&Number.isFinite(one.value))return one.value;
    },
    timelineOffset(value){
      if(keywords.has(value))return keywords.get(value).toLowerCase()==='auto'?'auto':undefined;
      if(!numeric.has(value)&&!math.has(value))return undefined;
      let px=0,percent=0;
      for(const term of sumValue(value)){
        const own=scalarTerm(term);
        if(own.unit==='percent')percent+=own.value;
        else {
          const factor=conversionFactor(own.unit,'px');
          if(factor===null)return undefined;
          px+=own.value*factor;
        }
      }
      if(!Number.isFinite(px)||!Number.isFinite(percent))return undefined;
      return percent===0?px:px===0?{unit:'%',value:percent}:{unit:'math',kind:'calc',px,percent};
    },
    animationTime(value){
      if(!numeric.has(value)&&!math.has(value))return undefined;
      const terms=sumValue(value);if(terms.length!==1)fail('Animation time has incompatible units');
      const term=scalarTerm(terms[0]);if(term.unit==='number')return term.value;
      const factor=conversionFactor(term.unit,'ms');if(factor===null)fail('Animation time needs a number or time unit');
      return term.value*factor;
    },
    initialize(page){
      if(intrinsics)return;
      intrinsics={TypeError:page.TypeError,ArrayPrototype:page.Array.prototype,ObjectPrototype:page.Object.prototype};
      setValueIteration(intrinsics.ArrayPrototype);
      const arrayIterator=Reflect.apply(page.Array.prototype.values,[],[]);
      Object.setPrototypeOf(mapIteratorPrototype,Object.getPrototypeOf(Object.getPrototypeOf(arrayIterator)));
      Object.setPrototypeOf(mapIteratorPrototype.next,page.Function.prototype);
      // Route only our own functions through this page; inherited Array
      // builtins are shared intrinsics and must never be modified here.
      for(const object of [StylePropertyMapReadOnly,StylePropertyMapReadOnly.prototype])for(const key of Reflect.ownKeys(object)){
        const descriptor=Object.getOwnPropertyDescriptor(object,key);
        for(const fn of [descriptor.value,descriptor.get,descriptor.set])if(typeof fn==='function')Object.setPrototypeOf(fn,page.Function.prototype);
      }
    },
    inline(element){if(!inline.has(element)){
      const map=new StylePropertyMap(token,()=>element.style);
      const own=maps.get(map);own.writable=true;own.owner=element;inline.set(element,map);
    }return inline.get(element);},
    computed(element){if(!resolved.has(element)){
      const map=new StylePropertyMapReadOnly(token,()=>computed(element));
      maps.get(map).computedElement=element;resolved.set(element,map);
    }return resolved.get(element);},
  };
}
