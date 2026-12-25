import {dataTypes, floats, maxRank, sameShape, scalar, integer, sequence} from './types.js';

// An operator's validation and its advertised constraints use the same
// descriptor. Only checked primitives and operand indices enter the CPU plan.
const supported=new Map();
export const tensorLimit=(dataTypes,min=0,max=maxRank)=>({dataTypes,rankRange:{min,max}});
const all=tensorLimit(dataTypes),real=tensorLimit(floats),mask=tensorLimit(['uint8']);
const signed=tensorLimit([...floats,'int32','int64','int8']);
const numbers=tensorLimit([...floats,'int32','uint32','int8','uint8']);
const indices=tensorLimit(['int32','uint32','int64']);
function define(names,arity,limits,infer) {
  for (const name of names.split(' ')) supported.set(name,{arity,limits,infer});
}
export function operations(){return supported.entries()}
export const limits=()=>Object.fromEntries([...supported].map(([name,{limits}])=>[name,limits]));
function broadcast(a,b,fail) {
  const result=Array(Math.max(a.length,b.length));
  for (let d=1;d<=result.length;d++) {
    const x=a.at(-d)??1, y=b.at(-d)??1;
    if (x!==y && x!==1 && y!==1) fail('Incompatible broadcasting dimensions');
    result[result.length-d]=Math.max(x,y);
  }
  return result;
}
function expands(from,to,fail) {
  if (!sameShape(broadcast(from,to,fail),to)) fail('Cannot broadcast to requested shape');
}
function finite(value,fallback,fail) {
  if (value===undefined) return fallback;
  if (typeof value==='bigint'||typeof value==='symbol' || !Number.isFinite(value=+value))
    fail('Expected a finite number');
  return value;
}
function axisIndex(value,rank,fail) {
  const index=integer(value,fail);
  if (index>=rank) fail('Axis out of range');
  return index;
}
function axesList(value,rank,fail,first=0) {
  if (value===undefined) return Array.from({length:Math.max(0,rank-first)},(_,i)=>first+i);
  const list=sequence(value,n=>axisIndex(n,rank,fail),fail);
  if (new Set(list).size!==list.length) fail('Repeated axis');
  return list;
}
const one=(input,output=input)=>({input,output});
const two=(a,output=a)=>({a,b:a,output});
function unary({op,input,args,options:o,fail,string}) {
  const {dataType,shape}=input(args[0],op==='isNaN'||op==='isInfinite'||op==='logicalNot'?'a':'input');
  let type=dataType;
  const params={};
  switch (op) {
    case 'cast': type=string(args[1]); break;
    case 'isNaN':case 'isInfinite':case 'logicalNot':type='uint8';break;
    case 'linear':case 'hardSigmoid':case 'elu':case 'leakyRelu':
      params.alpha=finite(o.alpha,op==='hardSigmoid' ? 0.2 : op==='leakyRelu' ? 0.01 : 1,fail);
      if (op==='hardSigmoid'||op==='linear') params.beta=finite(o.beta,op==='linear'?0:.5,fail);
      break;
    case 'clamp': {
      const min=o.minValue,max=o.maxValue;
      if (min!==undefined) params.min=scalar(min,type,fail);
      if (max!==undefined) params.max=scalar(max,type,fail);
      if (params.min>params.max) fail('Invalid clamp range');
      break;
    }
  }
  return {shape,dataType:type,params};
}
define('identity clamp',1,one(all),unary);
define('cast',2,one(all),unary);
define('abs neg sign',1,one(signed),unary);
define('ceil cos erf exp floor log reciprocal roundEven sin sqrt tan elu gelu hardSigmoid hardSwish leakyRelu linear relu sigmoid softplus softsign tanh',1,one(real),unary);
define('isNaN isInfinite',1,{a:real,output:mask},unary);
define('logicalNot',1,{a:mask,output:mask},unary);

function binary({args,input,limits,fail}) {
  const a=input(args[0],'a'), b=input(args[1],'b',a.dataType);
  return {shape:broadcast(a.shape,b.shape,fail),dataType:limits.output===mask?'uint8':a.dataType};
}
define('add sub mul div max min pow',2,two(numbers),binary);
define('equal notEqual greater greaterOrEqual lesser lesserOrEqual',2,two(all,mask),binary);
define('logicalAnd logicalOr logicalXor',2,two(mask),binary);
define('prelu',2,{...one(real),slope:real},({args,input,fail})=>{
  const {shape,dataType}=input(args[0]);
  return {shape:broadcast(input(args[1],'slope',dataType).shape,shape,fail),dataType};
});
define('where',3,{condition:mask,trueValue:all,falseValue:all,output:all},({args,input,fail})=>{
  const condition=input(args[0],'condition'),a=input(args[1],'trueValue'),b=input(args[2],'falseValue',a.dataType);
  return {shape:broadcast(condition.shape,broadcast(a.shape,b.shape,fail),fail),dataType:a.dataType};
});

function reduction({op,input,args,options:o,fail,string}) {
  const a=input(args[0]), rank=a.shape.length, index=op==='argMin'||op==='argMax';
  const axes=index?[axisIndex(args[1],rank,fail)]:axesList(o.axes,rank,fail);
  const keep=!!o.keepDimensions;
  const shape=a.shape.flatMap((d,i)=>axes.includes(i)?(keep?[1]:[]):[d]);
  const dataType=index && o.outputDataType!==undefined?string(o.outputDataType):index?'int32':a.dataType;
  return {shape,dataType,params:{axes,keep}};
}
define('argMin argMax',2,one(tensorLimit(dataTypes,1),tensorLimit(['int32','int64'])),reduction);
define('reduceL1 reduceSum reduceSumSquare reduceMax reduceMin reduceProduct',1,one(numbers),reduction);
define('reduceL2 reduceMean reduceLogSum reduceLogSumExp',1,one(real),reduction);
function alongAxis({op,input,args,options,fail}) {
  const {shape,dataType}=input(args[0]);
  const params={axis:axisIndex(args[1],shape.length,fail)};
  if (op==='cumulativeSum') {
    params.exclusive=!!options.exclusive;
    params.reversed=!!options.reversed;
  }
  return {shape,dataType,params};
}
define('softmax',2,one(tensorLimit(floats,1)),alongAxis);
define('cumulativeSum',2,one(tensorLimit(numbers.dataTypes,1)),alongAxis);
