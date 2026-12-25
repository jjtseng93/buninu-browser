import {dataTypes, floats, maxRank, sameShape, scalar, integer, sequence, elements, object, checkDescriptor} from './types.js';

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

const nonScalar=tensorLimit(dataTypes,1);
const list=(value,fail)=>sequence(value,n=>integer(n,fail),fail);
function rearrange({op,input,args,options:o,fail,string}) {
  const {shape:source,dataType}=input(args[0]),rank=source.length;
  let shape=source;
  const params={};
  switch(op) {
    case 'reshape':
      shape=list(args[1],fail);
      if (elements(shape)!==elements(source)) fail('Reshape changes the element count');
      break;
    case 'expand':
      shape=list(args[1],fail);
      expands(source,shape,fail);
      break;
    case 'transpose': {
      const order=o.permutation;
      const permutation=order===undefined?axesList(undefined,rank,fail).reverse():axesList(order,rank,fail);
      if (permutation.length!==rank) fail('Invalid permutation length');
      params.permutation=permutation;
      shape=permutation.map(i=>source[i]);
      break;
    }
    case 'reverse': params.axes=axesList(o.axes,rank,fail);break;
    case 'tile': {
      const repetitions=list(args[1],fail);
      if (repetitions.length!==rank) fail('Repetitions must match the input rank');
      shape=source.map((d,i)=>d*repetitions[i]);
      break;
    }
    case 'slice': {
      const start=list(args[1],fail),sizes=list(args[2],fail),steps=o.strides;
      const strides=steps===undefined?source.map(()=>1):list(steps,fail);
      if ([start,sizes,strides].some(s=>s.length!==rank)) fail('Slice parameters must match the input rank');
      shape=sizes.map((n,i)=>{
        if (strides[i]<1 || strides[i]>n || start[i]+n>source[i]) fail('Slice exceeds input bounds');
        return Math.ceil(n/strides[i]);
      });
      params.start=start;params.strides=strides;
      break;
    }
    case 'triangular': {
      const diagonal=o.diagonal,upper=o.upper;
      params.diagonal=diagonal===undefined?0:integer(diagonal,fail,true);
      params.upper=upper===undefined||!!upper;
      break;
    }
    case 'pad': {
      const start=list(args[1],fail),end=list(args[2],fail);
      if (start.length!==rank||end.length!==rank) fail('Padding must match the input rank');
      const mode=o.mode,value=o.value;
      params.start=start;
      params.mode=mode===undefined?'constant':string(mode);
      if (!['constant','reflection','edge'].includes(params.mode)) fail('Invalid padding mode');
      params.value=scalar(value===undefined?0:value,dataType,fail);
      shape=source.map((n,i)=>{
        if (params.mode==='reflection' && (start[i]>=n || end[i]>=n)) fail('Reflection exceeds the dimension');
        return start[i]+n+end[i];
      });
    }
  }
  return {shape,dataType,params};
}
define('reshape expand tile',2,one(all),rearrange);
define('reverse transpose',1,one(all),rearrange);
define('slice pad',3,one(all),rearrange);
define('triangular',1,one(tensorLimit(dataTypes,2)),rearrange);
define('concat',2,{inputs:nonScalar,output:nonScalar},({input,args,fail})=>{
  const values=sequence(args[0],v=>input(v,'inputs'),fail,65536);
  if (!values.length) fail('Expected at least one operand');
  const {dataType,shape:first}=values[0];
  const axis=axisIndex(args[1],first.length,fail),shape=first.slice();
  shape[axis]=0;
  for (const item of values) {
    if (item.dataType!==dataType || item.shape.length!==first.length ||
        item.shape.some((n,i)=>i!==axis && n!==first[i])) fail('Incompatible concatenation inputs');
    shape[axis]+=item.shape[axis];
  }
  return {shape,dataType,params:{axis}};
});
define('split',2,{input:nonScalar,outputs:nonScalar},({input,args,options,fail})=>{
  const {shape,dataType}=input(args[0]),splits=args[1];
  const axis=axisIndex(options.axis??0,shape.length,fail),n=shape[axis];
  let sizes;
  if (object(splits)) sizes=sequence(splits,v=>integer(v,fail),fail,8192);
  else {
    const count=integer(splits,fail);
    if (!count || count>8192 || n%count) fail('Cannot divide the axis evenly');
    sizes=Array(count).fill(n/count);
  }
  if (sizes.reduce((a,b)=>a+b,0)!==n) fail('Split sizes must cover the entire axis');
  let start=0;
  return sizes.map(length=>{
    const dims=shape.slice(),params={axis,start};
    dims[axis]=length;start+=length;
    return {shape:dims,dataType,params};
  });
});

function indexing({op,input,args,options,fail}) {
  const {shape:source,dataType}=input(args[0]),rank=source.length;
  const {shape:indices}=input(args[1],'indices');
  const scatter=op.startsWith('scatter'),params={};
  let shape;
  if (op.endsWith('ND')) {
    const depth=indices.at(-1);
    if (depth>rank) fail('Index depth exceeds the input rank');
    shape=[...indices.slice(0,-1),...source.slice(depth)];
  } else {
    const axis=params.axis=axisIndex(options.axis??0,rank,fail);
    if (op==='gather') shape=[...source.slice(0,axis),...indices,...source.slice(axis+1)];
    else {
      if (indices.length!==rank || indices.some((n,i)=>i!==axis && n!==source[i]))
        fail('Index dimensions must match the non-indexed axes');
      shape=indices;
    }
  }
  if (scatter) {
    const updates=input(args[2],'updates',dataType);
    if (!sameShape(updates.shape,shape)) fail('Invalid update shape');
    shape=source;
  }
  return {shape,dataType,params};
}
const indexArray=tensorLimit(indices.dataTypes,1);
define('gather',2,{input:nonScalar,indices,output:all},indexing);
define('gatherND',2,{input:nonScalar,indices:indexArray,output:all},indexing);
define('gatherElements',2,{input:nonScalar,indices:indexArray,output:nonScalar},indexing);
define('scatterElements',3,{input:nonScalar,indices:indexArray,updates:nonScalar,output:nonScalar},indexing);
define('scatterND',3,{input:nonScalar,indices:indexArray,updates:all,output:nonScalar},indexing);

const matrices=tensorLimit(floats,2),matrix=tensorLimit(floats,2,2);
function matrixProduct({op,args,input,options:o,fail}) {
  const a=input(args[0],'a'), b=input(args[1],'b',a.dataType);
  const gemm=op==='gemm';
  const aTranspose=gemm&&!!o.aTranspose,bTranspose=gemm&&!!o.bTranspose;
  const m=a.shape.at(aTranspose?-1:-2),n=b.shape.at(bTranspose?-2:-1),k=a.shape.at(aTranspose?-2:-1);
  if (k!==b.shape.at(bTranspose?-1:-2)) fail('Inner dimensions do not match');
  const shape=broadcast(a.shape.slice(0,-2),b.shape.slice(0,-2),fail);
  shape.push(m,n);
  const params={aTranspose,bTranspose,k,alpha:1,beta:1};
  if (gemm) {
    params.alpha=finite(o.alpha,1,fail);
    params.beta=finite(o.beta,1,fail);
    const c=o.c;
    if (c!==undefined) expands(input(c,'c',a.dataType).shape,shape,fail);
  }
  return {shape,dataType:a.dataType,params};
}
define('matmul',2,two(matrices),matrixProduct);
define('gemm',2,{...two(matrix),c:tensorLimit(floats,0,2)},matrixProduct);

const vector=tensorLimit(floats,1,1),image=tensorLimit(floats,4,4);
function layout(value,string,fail) {
  const name=value===undefined?'nchw':string(value);
  if (name!=='nchw'&&name!=='nhwc') fail('Invalid tensor layout');
  return name;
}
function normalization({op,args,input,options:o,string,fail}) {
  const {dataType,shape}=input(args[0]);
  const params={epsilon:finite(o.epsilon,1e-5,fail)};
  if (params.epsilon<0) fail('Expected nonnegative epsilon');
  let dims;
  if(op==='layerNormalization') {
    params.axes=axesList(o.axes,shape.length,fail,1);
    dims=params.axes.map(i=>shape[i]);
  } else {
    const batch=op==='batchNormalization';
    const axis=batch?axisIndex(o.axis===undefined?1:o.axis,shape.length,fail):
      layout(o.layout,string,fail)==='nchw'?1:3;
    params.axis=axis;
    dims=[shape[axis]];
    if (batch) {
      if (!sameShape(input(args[1],'mean',dataType).shape,dims) ||
          !sameShape(input(args[2],'variance',dataType).shape,dims)) fail('Incorrect mean or variance shape');
    } else params.axes=axis===1?[2,3]:[1,2];
  }
  const scale=o.scale,bias=o.bias;
  params.scale=scale!==undefined;
  params.bias=bias!==undefined;
  if (params.scale&&!sameShape(input(scale,'scale',dataType).shape,dims)) fail('Wrong scale shape');
  if (params.bias&&!sameShape(input(bias,'bias',dataType).shape,dims)) fail('Wrong bias shape');
  return {shape,dataType,params};
}
define('batchNormalization',3,{...one(tensorLimit(floats,1)),mean:vector,variance:vector,scale:vector,bias:vector},normalization);
define('instanceNormalization',1,{...one(image),scale:vector,bias:vector},normalization);
define('layerNormalization',1,{...one(real),scale:real,bias:real},normalization);

const quantized=tensorLimit(['int32','int8','uint8']);
function quantization({op,args,input,fail}) {
  const source=input(args[0]),quantize=op==='quantizeLinear';
  const scale=input(args[1],'scale',quantize?source.dataType:undefined);
  const zero=input(args[2],'zeroPoint',quantize?undefined:source.dataType);
  if (!sameShape(zero.shape,scale.shape) || scale.shape.length!==source.shape.length ||
      scale.shape.some((n,i)=>source.shape[i]%n)) fail('Invalid quantization block dimensions');
  return {shape:source.shape,dataType:quantize?zero.dataType:scale.dataType};
}
define('quantizeLinear',3,{input:real,scale:real,zeroPoint:quantized,output:quantized},quantization);
define('dequantizeLinear',3,{input:quantized,scale:real,zeroPoint:quantized,output:real},quantization);

function pair(value,fallback,fail,positive=true) {
  if(value===undefined)return fallback;
  const values=list(value,fail);
  if (values.length!==2 || positive && values.some(v=>v===0)) fail('Invalid spatial dimensions');
  return values;
}
function spatial({op,input,args,options:o,string,fail}) {
  const {shape:source,dataType}=input(args[0]);
  const pool=op.endsWith('Pool2d'),transpose=op==='convTranspose2d';
  const channelsLast=layout(pool?o.layout:o.inputLayout,string,fail)==='nhwc';
  const [height,width]=channelsLast?[1,2]:[2,3],channel=channelsLast?3:1;
  const params={channelsLast};
  const padding=o.padding;
  const pad=params.padding=padding===undefined?[0,0,0,0]:list(padding,fail);
  if(pad.length!==4)fail('Expected four padding values');
  const strides=params.strides=pair(o.strides,[1,1],fail);
  const dilations=params.dilations=pair(o.dilations,[1,1],fail);
  const spatial=[source[height],source[width]],shape=source.slice();
  let rounding,sizes,extra;
  if(pool){
    params.window=pair(o.windowDimensions,spatial,fail);
    if(elements(params.window)>0xffffffff)fail('Pooling window is too large');
    const roundingValue=o.outputShapeRounding;
    rounding=roundingValue===undefined?'floor':string(roundingValue);
    if(!['floor','ceil'].includes(rounding))fail('Invalid output rounding');
    sizes=pair(o.outputSizes,null,fail);
  } else {
    const filter=input(args[1],'filter',dataType);
    const groupsOption=o.groups,layoutOption=o.filterLayout;
    const groups=params.groups=groupsOption===undefined?1:integer(groupsOption,fail);
    const format=params.format=layoutOption===undefined?(transpose?'iohw':'oihw'):string(layoutOption);
    const formats=transpose?['iohw','hwoi','ohwi']:['oihw','hwio','ohwi','ihwo'];
    if (!formats.includes(format)) fail('Invalid convolution kernel layout');
    const dimension=name=>filter.shape[format.indexOf(name)];
    params.window=[dimension('h'),dimension('w')];
    if (!groups || dimension('i')!==(transpose?source[channel]:source[channel]/groups))
      fail('Invalid filter input channels or groups');
    shape[channel]=dimension('o')*(transpose?groups:1);
    if (shape[channel]%groups) fail('Invalid output channel count');
    const bias=o.bias;
    if (bias!==undefined && input(bias,'bias',dataType).shape[0]!==shape[channel]) fail('Invalid bias shape');
    if (transpose) {
      extra=pair(o.outputPadding,[0,0],fail,false);
      sizes=pair(o.outputSizes,null,fail);
    }
  }
  const padded=source.slice();
  for(let i=0;i<2;i++){
    const axis=i?width:height,n=spatial[i],step=strides[i],d=dilations[i];
    const total=pad[2*i]+pad[2*i+1],window=(params.window[i]-1)*d+1;
    if(window>0xffffffff || total>0xffffffff)fail('Tensor dimensions overflow');
    if(transpose){
      const base=step*(n-1)+window-total;
      const increase=sizes?sizes[i]-base:extra[i];
      if(base<1 || increase<0 || increase>=step || base+increase>0xffffffff)
        fail('Transposed convolution output dimension is invalid');
      shape[axis]=base+increase;
      if (step>shape[axis] || d>shape[axis]+total)fail('Stride or dilation exceeds output');
    } else {
      const available=padded[axis]=n+total;
      if (step>available || d>available || window>available) fail('Window, dilation or stride exceeds padded input');
      const size=(available-window)/step+1;
      if(sizes && sizes[i]!==Math.floor(size) && sizes[i]!==Math.ceil(size)) fail('Invalid pooling output size');
      shape[axis]=sizes?sizes[i]:rounding==='ceil'?Math.ceil(size):Math.floor(size);
    }
  }
  if(!transpose)checkDescriptor(dataType,padded,fail);
  return {shape,dataType,params};
}
define('conv2d convTranspose2d',2,{...one(image),filter:image,bias:vector},spatial);
define('averagePool2d l2Pool2d',1,one(image),spatial);
define('maxPool2d',1,one(tensorLimit(numbers.dataTypes,4,4)),spatial);
define('resample2d',1,one(image),({input,args,options:o,string,fail})=>{
  const {dataType,shape:source}=input(args[0]);
  const axisOption=o.axes,modeOption=o.mode,scaleOption=o.scales;
  const axes=axisOption===undefined?[2,3]:axesList(axisOption,4,fail);
  const mode=modeOption===undefined?'nearest-neighbor':string(modeOption);
  if(axes.length!==2 || !['nearest-neighbor','linear'].includes(mode)) fail('Invalid resampling axes or mode');
  const scales=scaleOption===undefined?[1,1]:sequence(scaleOption,n=>Math.fround(finite(n,NaN,fail)),fail);
  const sizes=pair(o.sizes,null,fail);
  if (scales.length!==2 || scales.some(s=>!(s>0)||!Number.isFinite(s))) fail('Invalid resampling scale');
  const shape=source.slice();
  for(let i=0;i<2;i++){
    const axis=axes[i];
    shape[axis]=sizes?sizes[i]:Math.floor(source[axis]*scales[i]);
    // Pixel centers follow the final integer output grid.
    scales[i]=shape[axis]/source[axis];
  }
  return {shape,dataType,params:{axes,scales,mode}};
});

const volume=tensorLimit(floats,3,3);
function recurrent({op,input,args,options:o,fail,string}) {
  const lstm=op.startsWith('lstm'),cell=op.endsWith('Cell');
  const {shape,dataType}=input(args[0]);
  const width=shape.at(-1),batch=shape.at(-2);
  const steps=cell?1:integer(args[3],fail);
  const hidden=integer(args[cell&&lstm?5:4],fail);
  if (!steps || !hidden || (!cell && steps!==shape[0])) fail('Invalid step count or hidden size');
  const gates=lstm?4:3;
  const direction=cell||o.direction===undefined?'forward':string(o.direction);
  const format=o.layout===undefined?(lstm?'iofg':'zrn'):string(o.layout);
  if (!['forward','backward','both'].includes(direction) ||
      !(lstm?['iofg','ifgo']:['zrn','rzn']).includes(format)) fail('Invalid recurrent configuration');
  const count=direction==='both'?2:1,prefix=cell?[]:[count],state=[...prefix,batch,hidden];
  // Limit the unrolled recurrence even for a caller keeping only its final state.
  if (!cell) checkDescriptor(dataType,[steps,...state],fail);
  const acts=o.activations,defaultActs=lstm?['sigmoid','tanh','tanh']:['sigmoid','tanh'];
  const activations=acts===undefined?defaultActs:sequence(acts,string,fail);
  if (activations.length!==defaultActs.length || activations.some(x=>!['sigmoid','relu','tanh'].includes(x)))
    fail('Invalid recurrent activations');
  const settings={lstm,steps,batch,hidden,width,format,direction,count,activations,
    resetAfter:!lstm && (o.resetAfter===undefined||!!o.resetAfter),sequence:!cell&&!!o.returnSequence};
  let slot=1;
  function operand(value,name,dims,key=name) {
    if (!sameShape(input(value,name,dataType).shape,dims)) fail('Invalid '+name+' shape');
    settings[key]=slot++;
  }
  operand(args[1],'weight',[...prefix,gates*hidden,width]);
  operand(args[2],'recurrentWeight',[...prefix,gates*hidden,hidden]);
  if (cell) {
    operand(args[3],'hiddenState',state,'initialHiddenState');
    if (lstm) operand(args[4],'cellState',state,'initialCellState');
  }
  function optional(name,dims) {
    const value=o[name];
    if (value!==undefined) operand(value,name,dims);
  }
  optional('bias',[...prefix,gates*hidden]);
  optional('recurrentBias',[...prefix,gates*hidden]);
  if (lstm) optional('peepholeWeight',[...prefix,3*hidden]);
  if (!cell) {
    optional('initialHiddenState',state);
    if(lstm)optional('initialCellState',state);
  }
  const result=(shape,index)=>({shape,dataType,params:{settings,index}});
  const first=result(state,0);
  if (cell&&!lstm) return first;
  const outputs=[first];
  if (lstm) outputs.push(result(state,1));
  if (settings.sequence) outputs.push(result([steps,...state],outputs.length));
  return outputs;
}
const cellLimits={input:matrix,weight:matrix,recurrentWeight:matrix,bias:vector,recurrentBias:vector,hiddenState:matrix};
const sequenceLimits={input:volume,weight:volume,recurrentWeight:volume,bias:matrix,recurrentBias:matrix,initialHiddenState:volume,output0:volume};
define('gruCell',5,{...cellLimits,output:matrix},recurrent);
define('lstmCell',6,{...cellLimits,cellState:matrix,peepholeWeight:vector,output0:matrix,output1:matrix},recurrent);
define('gru',5,{...sequenceLimits,output1:image},recurrent);
define('lstm',5,{...sequenceLimits,initialCellState:volume,peepholeWeight:matrix,output1:volume,output2:image},recurrent);
