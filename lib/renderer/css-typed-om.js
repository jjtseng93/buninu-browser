import {cssEscape} from '../style/css-escape.js';
import {encodingString} from './encoding-string.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';

const units = new Map();
for (const [dimension, names] of Object.entries({
  length:'px cm mm q in pt pc em ex cap ch ic rem rex rcap rch ric lh rlh vw vh vi vb vmin vmax svw svh svi svb svmin svmax lvw lvh lvi lvb lvmin lvmax dvw dvh dvi dvb dvmin dvmax cqw cqh cqi cqb cqmin cqmax',
  angle:'deg grad rad turn', time:'s ms', frequency:'hz khz', resolution:'dpi dpcm dppx', flex:'fr', percent:'percent',
})) for(const name of names.split(' '))units.set(name,dimension);
units.set('number',null);
const scales = new Map(Object.entries({px:1,cm:96/2.54,mm:96/25.4,q:96/101.6,in:96,pt:96/72,pc:16,deg:1,grad:.9,rad:180/Math.PI,turn:360,s:1,ms:.001,hz:1,khz:1000,dppx:1,dpi:1/96,dpcm:2.54/96}));
const token = Symbol('internal CSS value');
const repeated = new Set('animation-name animation-duration animation-delay animation-timing-function animation-iteration-count animation-direction animation-fill-mode animation-play-state background-image background-position background-size background-repeat background-origin background-clip background-attachment transition-property transition-duration transition-delay transition-timing-function mask-image'.split(' '));

/** Values are per-realm; neither host state nor raw style declarations escape. */
export function createTypedOM({global=()=>globalThis, supports, declaration, computed, pending=()=>undefined, registration=()=>null}) {
  const fail = message => {throw new (global().TypeError)(message);};
  const str = value => encodingString(value,(_name,message)=>fail(message)).toWellFormed();
  const number = value => { if(typeof value==='bigint')fail('A number is required'); return +value; };
  const computedElements=new WeakMap();
  const keywords=new WeakMap(), numeric=new WeakMap(), raw=new WeakMap(), maps=new WeakMap();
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
    static parseAll(name,value) {if(arguments.length<2)fail('Two arguments required');return parse(name,value);}
  }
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
      if(!arguments.length)fail('Unit required');unit=requestedUnit(unit);
      const direct=numeric.get(this);if(direct?.unit===unit)return new CSSUnitValue(direct.value,unit);
      const terms=sumValue(this);if(terms.length!==1)fail('Value contains multiple units');
      const own=scalarTerm(terms[0]),factor=conversionFactor(own.unit,unit);if(factor===null)fail('Incompatible units');return new CSSUnitValue(own.value*factor,unit);
    }
    toSum(...requested){
      const targets=requested.map(requestedUnit),terms=sumValue(this).map(scalarTerm);
      if(!targets.length)return new CSSMathSum(...terms.sort((a,b)=>a.unit<b.unit?-1:a.unit>b.unit?1:0).map(t=>new CSSUnitValue(t.value,t.unit)));
      const remaining=new Set(terms),values=targets.map(unit=>{let value=0;for(const term of remaining){const factor=conversionFactor(term.unit,unit);if(factor!==null){value+=term.value*factor;remaining.delete(term);}}return new CSSUnitValue(value,unit);});
      if(remaining.size)fail('Value contains unconverted units');return new CSSMathSum(...values);
    }
    type(){return numericType(this);}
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
  const math=new WeakMap();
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
      for(let i=0;i<values.length;i++)Object.defineProperty(this,i,{value:values[i],enumerable:true});
      Object.defineProperty(this,'length',{value:values.length});
    }
    *values(){for(let i=0;i<this.length;i++)yield this[i];}
    *keys(){for(let i=0;i<this.length;i++)yield i;}
    *entries(){for(let i=0;i<this.length;i++)yield [i,this[i]];}
    [Symbol.iterator](){return this.values();}
    forEach(callback,thisArg){if(typeof callback!=='function')fail('Callback required');for(let i=0;i<this.length;i++)callback.call(thisArg,this[i],i,this);}
  }
  class CSSMathValue extends CSSNumericValue {
    constructor(key,operator,values){super(key);
      let type=numericType(values[0]);
      if(operator==='invert'){for(const k of dimensions)if(type[k])type[k]=-type[k];}
      if(operator!=='invert'&&operator!=='negate')for(let i=1;i<values.length;i++)type=combineTypes(type,numericType(values[i]),operator==='product');
      math.set(this,{operator,values:new CSSNumericArray(token,values),type});
    }
    get operator(){return get(math,this).operator;}
    toString(){return serializeMath(this,true);}
  }
  function variadic(values){if(!values.length)throw new (global().DOMException)('At least one value required','SyntaxError');return values.map(numericValue);}
  class CSSMathSum extends CSSMathValue {constructor(...values){super(token,'sum',variadic(values));}get values(){return get(math,this).values;}}
  class CSSMathProduct extends CSSMathValue {constructor(...values){super(token,'product',variadic(values));}get values(){return get(math,this).values;}}
  class CSSMathMin extends CSSMathValue {constructor(...values){super(token,'min',variadic(values));}get values(){return get(math,this).values;}}
  class CSSMathMax extends CSSMathValue {constructor(...values){super(token,'max',variadic(values));}get values(){return get(math,this).values;}}
  class CSSMathNegate extends CSSMathValue {constructor(value){if(!arguments.length)fail('Value required');super(token,'negate',[numericValue(value)]);}get value(){return get(math,this).values[0];}}
  class CSSMathInvert extends CSSMathValue {constructor(value){if(!arguments.length)fail('Value required');super(token,'invert',[numericValue(value)]);}get value(){return get(math,this).values[0];}}
  class CSSMathClamp extends CSSMathValue {
    constructor(lower,value,upper){if(arguments.length<3)fail('Three values required');super(token,'clamp',[lower,value,upper].map(numericValue));}
    get lower(){return get(math,this).values[0];}get value(){return get(math,this).values[1];}get upper(){return get(math,this).values[2];}
  }
  function serializeMath(value,top=false,bare=false){
    if(numeric.has(value))return value.toString();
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
  function parseNumericText(text){
    const invalid=()=>{throw new (global().DOMException)('Invalid numeric CSS value','SyntaxError');};
    const parsed=parseCSSComponentValues(text);if(!parsed||parsed.tokens.length!==1)invalid();
    function atom(item){
      if(item?.kind==='number')return new CSSUnitValue(Number(item.value),'number');
      if(item?.kind==='dimension'){const unit=item.unit==='%'?'percent':item.unit.toLowerCase();if(!units.has(unit))invalid();return new CSSUnitValue(Number(item.value),unit);}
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
        return values.length===1?values[0]:simplifyParsed('product',values);
      }
      const values=[product()];
      while(tokens[at]?.kind==='+'||tokens[at]?.kind==='-'){
        const op=tokens[at++];if(!op.spaced)invalid();const value=product();values.push(op.kind==='-'?new CSSMathNegate(value):value);
      }
      if(at!==tokens.length)invalid();return values.length===1?values[0]:simplifyParsed('sum',values);
    }
    try{return atom(parsed.tokens[0]);}catch(error){if(error instanceof global().TypeError)invalid();throw error;}
  }
  function equalNumeric(a,b){
    if(numeric.has(a)&&numeric.has(b)){const x=numeric.get(a),y=numeric.get(b);return x.unit===y.unit&&x.value===y.value;}
    const x=math.get(a),y=math.get(b);return !!x&&!!y&&x.operator===y.operator&&x.values.length===y.values.length&&[...x.values].every((v,i)=>equalNumeric(v,y.values[i]));
  }
  const fragments=new WeakMap(), references=new WeakMap();
  const fragment = value => references.has(value)?value:str(value);
  const index = key => typeof key==='string'&&/^(?:0|[1-9][0-9]*)$/.test(key)&&Number(key)<0xffffffff?Number(key):null;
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
    *values(){const list=get(fragments,this);for(let i=0;i<list.length;i++)yield list[i];}
    *keys(){const list=get(fragments,this);for(let i=0;i<list.length;i++)yield i;}
    *entries(){const list=get(fragments,this);for(let i=0;i<list.length;i++)yield [i,list[i]];}
    [Symbol.iterator](){return this.values();}
    forEach(callback,thisArg){if(typeof callback!=='function')fail('Callback required');for(const [i,value] of this.entries())callback.call(thisArg,value,i,this);}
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
    if(shorthandCache.has(name))return shorthandCache.get(name);
    const style=declaration();style.setProperty(name,'initial');
    const result=style.length>1;shorthandCache.set(name,result);return result;
  }
  function reify(name,text,registered=false) {
    const parsed=parseCSSComponentValues(text);
    if(name.startsWith('--')&&!registered||parsed?.pending)return new CSSUnparsedValue(unparsedParts(text,parsed?.tokens));
    if(!name.startsWith('--')&&isShorthand(name))return new CSSStyleValue(token,text,name);
    const tokens=parsed?.tokens;
    if(tokens?.length===1&&tokens[0].kind==='ident')return new CSSKeywordValue(tokens[0].value);
    if(tokens?.length===1&&tokens[0].kind==='function'&&['calc','min','max','clamp'].includes(tokens[0].name))return parseNumericText(text);
    const n=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?$/i.exec(text);
    if(n){const unit=n[2]==='%'?'percent':n[2]?.toLowerCase()??'number';if(units.has(unit))return new CSSUnitValue(Number(n[1]),unit);}
    return new CSSStyleValue(token,text,name);
  }
  function reifyList(name,text,registered=false){
    if(name.startsWith('--'))return [reify(name,text,registered)];
    if(!repeated.has(name)||parseCSSComponentValues(text)?.pending)return [reify(name,text)];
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
      else if(c===','&&!depth){values.push(reify(name,text.slice(start,i).trim()));start=i+1;}
    }
    values.push(reify(name,text.slice(start).trim()));return values;
  }
  function parse(name,value){name=property(name);const text=str(value).trim();if(!text||!supports(name,text))fail('Invalid CSS value');
    // The CSS declaration parser handles normalization; complex values retain
    // their property association until represented by a specialized class.
    const style=declaration();style.setProperty(name,text);const normalized=style.getPropertyValue(name)||text;
    return reifyList(name,normalized);
  }
  class StylePropertyMapReadOnly {
    constructor(key,style){if(key!==token)fail('Illegal constructor');maps.set(this,style);}
    get(name){if(!arguments.length)fail('Property required');return this.getAll(name)[0];}
    getAll(name){if(!arguments.length)fail('Property required');name=property(name);const style=get(maps,this)();const text=style.getPropertyValue(name),source=!text&&pending(style,name);return source?[new CSSUnparsedValue(unparsedParts(source))]:text?reifyList(name,text,name.startsWith('--')&&computedElements.has(this)&&registration(computedElements.get(this),name)?.syntax.universal===false):[];}
    has(name){if(!arguments.length)fail('Property required');return this.getAll(name).length>0;}
    get size(){return get(maps,this)().length;}
    *keys(){const style=get(maps,this)();for(let i=0;i<style.length;i++)yield style.item(i);}
    *values(){for(const name of this.keys())yield this.getAll(name);}
    *entries(){for(const name of this.keys())yield [name,this.getAll(name)];}
    [Symbol.iterator](){return this.entries();}
    forEach(callback,thisArg){if(typeof callback!=='function')fail('Callback required');for(const [name,value] of this)callback.call(thisArg,value,name,this);}
  }
  class StylePropertyMap extends StylePropertyMapReadOnly {
    set(name,...values){name=property(name);get(maps,this);if(!values.length)fail('At least one value required');if(values.length>1&&!repeated.has(name))fail('Property accepts one value');
      const texts=values.map(value=>{if(raw.has(value)){const associated=raw.get(value).associated;if(associated&&associated!==name)fail('Value belongs to another property');return String(value);}return str(value);});
      for(const text of texts){if(!supports(name,text)||texts.length>1&&parseCSSComponentValues(text)?.pending)fail('Invalid CSS value');}
      const text=texts.join(', ');if(!supports(name,text))fail('Invalid CSS value');get(maps,this)().setProperty(name,text);
    }
    append(name,...values){name=property(name);get(maps,this);if(!repeated.has(name))fail('Property does not accept a list');if(!values.length)return;
      const style=get(maps,this)(),old=style.getPropertyValue(name);
      if(pending(style,name)!==undefined)fail('Pending shorthand cannot be appended');
      for(const value of [...(old?[old]:[]),...values]){
        if(fragments.has(value))fail('Unparsed values cannot be appended');
        const text=str(value),parsed=parseCSSComponentValues(text);
        if(!supports(name,text)||parsed?.pending||/^(initial|inherit|unset|revert|revert-layer)$/i.test(text.trim()))fail('Invalid appended value');
      }
      this.set(name,...(old?[old]:[]),...values);
    }
    delete(name){if(!arguments.length)fail('Property required');name=property(name);get(maps,this)().removeProperty(name);}
    clear(){get(maps,this)().cssText='';}
  }
  const interfaces={CSSNumericArray,CSSMathValue,CSSMathSum,CSSMathProduct,CSSMathMin,CSSMathMax,CSSMathNegate,CSSMathInvert,CSSMathClamp,CSSStyleValue,CSSKeywordValue,CSSNumericValue,CSSUnitValue,CSSUnparsedValue,CSSVariableReferenceValue,StylePropertyMapReadOnly,StylePropertyMap};
  for(const [name,ctor] of Object.entries(interfaces))Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:name,configurable:true});
  const factories={};for(const unit of units.keys()){const name=unit==='q'?'Q':unit==='hz'?'Hz':unit==='khz'?'kHz':unit;factories[name]=function(value){if(!arguments.length)fail('Value required');return new CSSUnitValue(value,unit);};}
  const inline=new WeakMap(),resolved=new WeakMap();
  return {interfaces,factories,
    inline(element){if(!inline.has(element))inline.set(element,new StylePropertyMap(token,()=>element.style));return inline.get(element);},
    computed(element){if(!resolved.has(element)){
      const map=new StylePropertyMapReadOnly(token,()=>computed(element));
      computedElements.set(map,element);resolved.set(element,map);
    }return resolved.get(element);},
  };
}
