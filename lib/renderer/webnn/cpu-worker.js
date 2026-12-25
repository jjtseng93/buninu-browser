// A private CPU execution queue. Commands contain only validated, topologically
// ordered instructions, numeric options, and immutable input snapshots.
const arrays={float32:Float32Array,float16:Float16Array,int32:Int32Array,uint32:Uint32Array,
  int64:BigInt64Array,uint64:BigUint64Array,int8:Int8Array,uint8:Uint8Array};
function size(shape) { return shape.reduce((n,d)=>n*d,1); }
function strides(shape) {
  let n=1;
  const steps=Array(shape.length);
  for (let i=shape.length-1;i>=0;i--) { steps[i]=n;n*=shape[i]; }
  return steps;
}
function offset(index,shape,steps) {
  let n=0;
  for (let i=shape.length-1;i>=0;i--) {
    n+=(index%shape[i])*steps[i];
    index=Math.floor(index/shape[i]);
  }
  return n;
}
function broadcast(input,shape) {
  const steps=strides(input);
  if (input.length===shape.length && input.every((d,i)=>d===shape[i])) return i=>i;
  if (!input.length) return ()=>0;
  const aligned=shape.map((_,i)=>{
    const j=i+input.length-shape.length;
    return j<0||input[j]===1?0:steps[j];
  });
  return i=>offset(i,shape,aligned);
}
function roundEven(n) {
  if (!Number.isFinite(n) || n===0) return n;
  const f=Math.floor(n);
  return n-f===.5 && f%2===0?f:Math.round(n);
}
// Positive series for exp(x^2) * erf(x) avoids cancellation near zero.
function erf(x) {
  if (Math.abs(x)>6) return Math.sign(x);
  const square=x*x;
  let sum=1,term=1;
  for (let n=1;n<140;n++) {
    term*=2*square/(2*n+1);
    sum+=term;
    if (term<sum*Number.EPSILON) break;
  }
  return 2/Math.sqrt(Math.PI)*x*Math.exp(-square)*sum;
}
function cast(x,type) {
  if (type==='int64'||type==='uint64') {
    const n=typeof x==='bigint'?x:Number.isFinite(x)?BigInt(Math.trunc(x)):0n;
    return n;
  }
  return Number(x);
}
const unary={
  abs:x=>x<0?-x:typeof x==='bigint'?x:Math.abs(x),ceil:Math.ceil,cos:Math.cos,erf,exp:Math.exp,
  floor:Math.floor,log:Math.log,neg:x=>-x,reciprocal:x=>1/x,roundEven,sin:Math.sin,
  sign:x=>typeof x==='bigint'?x>0n?1n:x<0n?-1n:0n:Math.sign(x),
  sqrt:Math.sqrt,tan:Math.tan,logicalNot:x=>+!x,isNaN:x=>+Number.isNaN(x),
  isInfinite:x=>+(Math.abs(x)===Infinity),
  elu:(x,p)=>x>=0?x:p.alpha*Math.expm1(x),gelu:x=>x*.5*(1+erf(x/Math.SQRT2)),
  hardSigmoid:(x,p)=>Math.max(0,Math.min(1,p.alpha*x+p.beta)),
  hardSwish:x=>x<=-3?0:x>=3?x:x*(x+3)/6,
  leakyRelu:(x,p)=>x>=0?x:p.alpha*x,linear:(x,p)=>p.alpha*x+p.beta,
  relu:x=>Math.max(0,x),sigmoid:x=>1/(1+Math.exp(-x)),
  softplus:x=>Math.max(x,0)+Math.log1p(Math.exp(-Math.abs(x))),
  softsign:x=>x/(1+Math.abs(x)),tanh:Math.tanh,
  clamp:(x,p)=>x<p.min?p.min:x>p.max?p.max:x,
};
const binary={
  add:(x,y)=>x+y,sub:(x,y)=>x-y,mul:(x,y,integer)=>integer?Math.imul(x,y):x*y,
  div:(x,y)=>x/y,max:Math.max,min:Math.min,pow:Math.pow,prelu:(x,y)=>x<0?x*y:x,
  equal:(x,y)=>+(x===y),notEqual:(x,y)=>+(x!==y),greater:(x,y)=>+(x>y),
  greaterOrEqual:(x,y)=>+(x>=y),lesser:(x,y)=>+(x<y),lesserOrEqual:(x,y)=>+(x<=y),
  logicalOr:(x,y)=>+(!!x||!!y),logicalAnd:(x,y)=>+(!!x&&!!y),logicalXor:(x,y)=>+(!!x!==!!y),
};
function reduce(op,x,shape,{axes},out) {
  let step=1;
  const steps=Array(shape.length);
  for (let i=shape.length-1;i>=0;i--) {
    if (axes.includes(i)) steps[i]=0;
    else { steps[i]=step;step*=shape[i]; }
  }
  if (op==='argMax'||op==='argMin') {
    // Compare the original values, including BigInts beyond 2^53. Strict
    // comparison keeps the first index when the extremum occurs twice.
    const step=strides(shape)[axes[0]],count=shape[axes[0]];
    for(let i=0;i<out.length;i++) {
      const base=Math.floor(i/step)*step*count+i%step;
      let best=0;
      for(let j=1;j<count;j++) {
        const candidate=x[base+j*step],previous=x[base+best*step];
        if (op==='argMin'?candidate<previous:candidate>previous) best=j;
      }
      out[i]=out instanceof BigInt64Array?BigInt(best):best;
    }
    return;
  }
  const values=new Float64Array(out.length);
  if (op==='reduceProduct') values.fill(1);
  if (op==='reduceMax') values.fill(-Infinity);
  if (op==='reduceMin') values.fill(Infinity);
  if (op!=='reduceLogSumExp') for (let i=0;i<x.length;i++) {
    const j=offset(i,shape,steps),v=x[i];
    switch (op) {
      case 'reduceMax':values[j]=Math.max(values[j],v);break;
      case 'reduceMin':values[j]=Math.min(values[j],v);break;
      case 'reduceL1':values[j]+=Math.abs(v);break;
      case 'reduceSumSquare':case 'reduceL2':values[j]+=v*v;break;
      case 'reduceProduct':values[j]*=v;break;
      default:values[j]+=v;
    }
  }
  if (op==='reduceLogSumExp') {
    const max=new Float64Array(out.length).fill(-Infinity);
    for(let i=0;i<x.length;i++){
      const j=offset(i,shape,steps);max[j]=Math.max(max[j],x[i]);
    }
    for(let i=0;i<x.length;i++){
      const j=offset(i,shape,steps);values[j]+=Math.exp(x[i]-max[j]);
    }
    for(let j=0;j<out.length;j++) out[j]=Number.isFinite(max[j])?max[j]+Math.log(values[j]):max[j];
    return;
  }
  for (let j=0;j<out.length;j++) {
    let n=values[j];
    if (op==='reduceL2') n=Math.sqrt(n);
    if (op==='reduceMean') n/=x.length/out.length;
    if (op==='reduceLogSum') n=Math.log(n);
    out[j]=n;
  }
}
function alongAxis(op,x,shape,{axis,exclusive,reversed},out) {
  const step=strides(shape)[axis],length=shape[axis],width=step*length;
  for(let start=0;start<x.length;start+=width) for(let i=start;i<start+step;i++) {
    let sum=0;
    if (op==='softmax') {
      let top=-Infinity;
      for(let j=i;j<i+width;j+=step) top=Math.max(top,x[j]);
      for(let j=i;j<i+width;j+=step) sum+=Math.exp(x[j]-top);
      for(let j=i;j<i+width;j+=step) out[j]=Math.exp(x[j]-top)/sum;
    } else {
      for(let k=0;k<length;k++){
        const j=i+step*(reversed?length-1-k:k);
        if (exclusive) out[j]=sum;
        sum+=x[j];
        if (!exclusive) out[j]=sum;
      }
    }
  }
}
function evaluate(node,sources,values) {
  const {op,dataType,shape,params:p}=node;
  const [x,y,z]=values;
  if (op==='identity' || op==='reshape') return x;
  if (op==='gru'||op==='gruCell'||op==='lstm'||op==='lstmCell')return recurrent(node,values);
  const out=new arrays[dataType](size(shape));
  if (op==='cast') {
    for(let i=0;i<x.length;i++) out[i]=cast(x[i],dataType);
  } else if (Object.hasOwn(unary,op)) {
    const apply=unary[op];
    for(let i=0;i<x.length;i++) out[i]=apply(x[i],p);
  } else if (Object.hasOwn(binary,op)) {
    const [a,b]=sources.map(s=>broadcast(s.shape,shape)),apply=binary[op];
    const integer=dataType[0]!=='f';
    for(let i=0;i<out.length;i++) out[i]=op==='mul'?apply(x[a(i)],y[b(i)],integer):apply(x[a(i)],y[b(i)]);
  } else if (op==='where') {
    const [a,b,c]=sources.map(s=>broadcast(s.shape,shape));
    for(let i=0;i<out.length;i++) out[i]=x[a(i)]?y[b(i)]:z[c(i)];
  } else if (op.startsWith('reduce')||op==='argMin'||op==='argMax') {
    reduce(op,x,sources[0].shape,p,out);
  } else if (op==='softmax' || op==='cumulativeSum') {
    alongAxis(op,x,shape,p,out);
  } else if (op.startsWith('scatter') || op.startsWith('gather')) {
    indexed(op,values,sources.map(s=>s.shape),p,out);
  } else if (op==='matmul'||op==='gemm') {
    matrixProduct(node,sources,values,out);
  } else if (op.endsWith('Normalization')) {
    normalization(node,values,out);
  } else if (op==='quantizeLinear'||op==='dequantizeLinear') {
    quantization(node,sources,values,out);
  } else if (op==='conv2d'||op==='convTranspose2d'||op.endsWith('Pool2d')) {
    spatial(node,sources,values,out);
  } else if (op==='resample2d') {
    resample(node,sources[0].shape,x,out);
  } else move(node,sources,values,out);
  return out;
}
globalThis.onmessage=({data:{id,nodes,inputs,outputs}})=>{
  try {
    const values=[];
    for (const node of nodes) {
      if (node.op==='input'||node.op==='constant') {
        const bytes=node.op==='constant'?node.value:inputs[node.slot];
        const Type=arrays[node.dataType];
        values.push(bytes?new Type(bytes.buffer,bytes.byteOffset,bytes.byteLength/Type.BYTES_PER_ELEMENT):new Type(size(node.shape)));
      } else {
        values.push(evaluate(node,node.inputs.map(i=>nodes[i]),node.inputs.map(i=>values[i])));
      }
    }
    const results=outputs.map(i=>new Uint8Array(values[i].buffer,values[i].byteOffset,values[i].byteLength));
    postMessage({id,results},[...new Set(results.map(r=>r.buffer).filter(b=>b instanceof ArrayBuffer))]);
  } catch { postMessage({id,failed:true}); }
};

// Bit-preserving element movement also handles half-precision subnormals,
// signed zero and NaN payloads. Index tensors keep their signedness.
function bits(view) {
  if (view instanceof Float16Array) return new Uint16Array(view.buffer,view.byteOffset,view.length);
  if (view instanceof Float32Array) return new Uint32Array(view.buffer,view.byteOffset,view.length);
  return view;
}
function subscript(value,length) {
  const i=Number(value);
  return Math.min(length-1,Math.max(0,i<0?i+length:i));
}
function indexed(op,values,shapes,{axis},result) {
  const [shape,dimensions]=shapes,x=bits(values[0]),indices=values[1],out=bits(result);
  const steps=strides(shape),scatter=op.startsWith('scatter');
  const updates=scatter?bits(values[2]):null;
  if (scatter) out.set(x);
  if (op.endsWith('ND')) {
    const depth=dimensions.at(-1),span=steps[depth-1];
    for(let i=0,flat=0;i<indices.length;i+=depth,flat+=span){
      let base=0;
      for(let j=0;j<depth;j++) base+=subscript(indices[i+j],shape[j])*steps[j];
      if(scatter)out.set(updates.subarray(flat,flat+span),base);
      else out.set(x.subarray(base,base+span),flat);
    }
    return;
  }
  const step=steps[axis],count=shape[axis];
  if (op==='gather') {
    let start=0;
    for(let i=0;i<x.length;i+=step*count) {
      for(let j=0;j<indices.length;j++) {
        const at=i+subscript(indices[j],count)*step;
        out.set(x.subarray(at,at+step),start);
        start+=step;
      }
    }
  } else {
    const block=step*dimensions[axis];
    for(let i=0;i<indices.length;i++) {
      const at=(Math.floor(i/block)*count+subscript(indices[i],count))*step+i%step;
      if (scatter) out[at]=updates[i];
      else out[i]=x[at];
    }
  }
}
function move(node,sources,values,result) {
  const {op,shape,params:p}=node;
  const original=sources[0].shape,steps=strides(original);
  const x=bits(values[0]),out=bits(result);
  switch(op) {
    case 'concat': {
      const step=strides(shape)[p.axis],width=step*shape[p.axis];
      let base=0;
      for(let k=0;k<values.length;k++){
        const src=bits(values[k]),span=sources[k].shape[p.axis]*step;
        for(let i=0,j=base;i<src.length;i+=span,j+=width) out.set(src.subarray(i,i+span),j);
        base+=span;
      }
      return;
    }
    case 'split': {
      const step=steps[p.axis],span=shape[p.axis]*step;
      for(let i=0,j=step*p.start;i<out.length;i+=span,j+=step*original[p.axis])
        out.set(x.subarray(j,j+span),i);
      return;
    }
    case 'expand': {
      const at=broadcast(original,shape);
      for(let i=0;i<out.length;i++) out[i]=x[at(i)];
      return;
    }
    case 'triangular': {
      const cols=shape.at(-1),rows=shape.at(-2);
      for(let i=0;i<out.length;i++){
        const diagonal=i%cols-Math.floor(i/cols)%rows;
        if (p.upper?diagonal>=p.diagonal:diagonal<=p.diagonal) out[i]=x[i];
      }
      return;
    }
    case 'transpose':case 'reverse':case 'slice': {
      let base=0;
      const mapping=steps.map((step,i)=>{
        if(op==='transpose')return steps[p.permutation[i]];
        if(op==='slice'){base+=p.start[i]*step;return step*p.strides[i]}
        if(!p.axes.includes(i))return step;
        base+=(shape[i]-1)*step;
        return -step;
      });
      for(let i=0;i<out.length;i++)out[i]=x[base+offset(i,shape,mapping)];
      return;
    }
    case 'tile':case 'pad': {
      outer:for(let i=0;i<out.length;i++){
        let j=i,at=0;
        for(let d=shape.length-1;d>=0;d--){
          const n=original[d];
          let k=j%shape[d];
          j=Math.floor(j/shape[d]);
          if(op==='tile')k%=n;
          else {
            k-=p.start[d];
            if(k<0||k>=n){
              if(p.mode==='constant'){result[i]=p.value;continue outer}
              if(p.mode==='reflection')k=k<0?-k:2*n-2-k;
              else k=k<0?0:n-1;
            }
          }
          at+=k*steps[d];
        }
        out[i]=x[at];
      }
      return;
    }
    default:throw new Error('Unknown WebNN operator');
  }
}

function matrixProduct(node,sources,values,out) {
  const {aTranspose,bTranspose,alpha,beta,k}=node.params;
  const [a,b,c]=values,m=node.shape.at(-2),n=node.shape.at(-1);
  const batch=node.shape.slice(0,-2);
  const indexA=broadcast(sources[0].shape.slice(0,-2),batch);
  const indexB=broadcast(sources[1].shape.slice(0,-2),batch);
  const indexC=c && broadcast(sources[2].shape,node.shape);
  let dest=0;
  for(let batchIndex=0;dest<out.length;batchIndex++){
    const offsetA=indexA(batchIndex)*m*k,offsetB=indexB(batchIndex)*n*k;
    for(let i=0;i<m;i++) for(let j=0;j<n;j++) {
      let x=offsetA+(aTranspose?i:i*k),y=offsetB+(bTranspose?j*k:j);
      let sum=0;
      for(let s=0;s<k;s++,x+=aTranspose?m:1,y+=bTranspose?1:n) sum+=a[x]*b[y];
      out[dest]=sum*alpha+(c?beta*c[indexC(dest)]:0);
      dest++;
    }
  }
}
function normalization({op,params:p,shape},values,out) {
  const x=values[0],batch=op==='batchNormalization';
  let next=batch?3:1;
  const scale=p.scale?values[next++]:null,bias=p.bias?values[next]:null;
  const axisSteps=strides(shape);
  const channel=i=>Math.floor(i/axisSteps[p.axis])%shape[p.axis];
  let group=channel,parameter=channel,mean=values[1],variance=values[2];
  if (!batch) {
    // Normalize arbitrary, possibly nonconsecutive axes. Compute variance
    // around the mean in a second pass so small differences survive.
    const groupSteps=Array(shape.length).fill(0),paramSteps=groupSteps.slice();
    let groups=1,width=1;
    for(let i=shape.length-1;i>=0;i--) if(!p.axes.includes(i)) {
      groupSteps[i]=groups;
      groups*=shape[i];
    }
    for(let i=p.axes.length-1;i>=0;i--){
      paramSteps[p.axes[i]]=width;
      width*=shape[p.axes[i]];
    }
    group=i=>offset(i,shape,groupSteps);
    if(op==='layerNormalization') parameter=i=>offset(i,shape,paramSteps);
    mean=new Float64Array(groups);variance=new Float64Array(groups);
    for(let i=0;i<x.length;i++) mean[group(i)]+=x[i];
    for(let i=0;i<groups;i++) mean[i]/=width;
    for(let i=0;i<x.length;i++){
      const n=group(i),delta=x[i]-mean[n];
      variance[n]+=delta*delta;
    }
    for(let i=0;i<groups;i++) variance[i]/=width;
  }
  for(let i=0;i<x.length;i++) {
    const n=group(i),j=scale||bias?parameter(i):0;
    const z=(x[i]-mean[n])/Math.sqrt(variance[n]+p.epsilon);
    out[i]=z*(scale?scale[j]:1)+(bias?bias[j]:0);
  }
}
function quantization({op,shape,dataType},sources,[x,scale,zero],out) {
  const dims=sources[1].shape,steps=strides(dims),block=shape.map((n,i)=>n/dims[i]);
  const min=dataType==='int32'?-2147483648:dataType==='int8'?-128:0;
  const max=dataType==='int32'?2147483647:dataType==='int8'?127:255;
  for(let i=0;i<x.length;i++){
    let index=0;
    for(let j=i,d=shape.length-1;d>=0;d--) {
      index+=Math.floor((j%shape[d])/block[d])*steps[d];
      j=Math.floor(j/shape[d]);
    }
    if(op==='dequantizeLinear')out[i]=(x[i]-zero[index])*scale[index];
    else {
      const v=roundEven(x[i]/scale[index])+zero[index];
      out[i]=Math.min(max,Math.max(min,v));
    }
  }
}

function spatial({op,shape,params:p},sources,[x,filter,bias],out) {
  const input=sources[0].shape,isPool=!filter,transpose=op==='convTranspose2d';
  const h=p.channelsLast?1:2,w=h+1,c=p.channelsLast?3:1;
  const xs=strides(input),ys=strides(shape),[kh,kw]=p.window;
  const [sy,sx]=p.strides,[dy,dx]=p.dilations,[top,,left]=p.padding;
  const groups=isPool?input[c]:p.groups,outs=shape[c]/groups;
  const fs=isPool?null:strides(sources[1].shape);
  const stride=key=>isPool?0:fs[p.format.indexOf(key)];
  const fsIn=stride('i'),fsOut=stride('o'),fsY=stride('h'),fsX=stride('w');
  for(let n=0;n<input[0];n++) for(let oc=0;oc<shape[c];oc++) {
    const group=Math.floor(oc/outs);
    const first=Math.floor(group*input[c]/groups),end=Math.floor((group+1)*input[c]/groups);
    const baseX=n*xs[0]+first*xs[c],baseY=n*ys[0]+oc*ys[c];
    const baseFilter=transpose?first*fsIn+(oc%outs)*fsOut:oc*fsOut;
    for(let i=0;i<shape[h];i++) for(let j=0;j<shape[w];j++) {
      let sum=op==='maxPool2d'?-Infinity:bias?bias[oc]:0,count=0;
      for(let ki=0;ki<kh;ki++){
        const row=transpose?(i+top-ki*dy)/sy:i*sy+ki*dy-top;
        if(!Number.isInteger(row)||row<0||row>=input[h])continue;
        for(let kj=0;kj<kw;kj++){
          const col=transpose?(j+left-kj*dx)/sx:j*sx+kj*dx-left;
          if(!Number.isInteger(col)||col<0||col>=input[w])continue;
          const pos=baseX+row*xs[h]+col*xs[w];
          if(isPool) {
            const value=x[pos];
            if(op==='maxPool2d') sum=Math.max(sum,value);
            else sum+=op==='l2Pool2d'?value*value:value;
            count++;
          } else {
            const f=baseFilter+ki*fsY+kj*fsX;
            for(let k=0;k<end-first;k++)sum+=x[pos+k*xs[c]]*filter[f+k*fsIn];
          }
        }
      }
      if(isPool && !count)sum=0;
      if(op==='l2Pool2d')sum=Math.sqrt(sum);
      if(op==='averagePool2d')sum=count?sum/count:0;
      out[baseY+i*ys[h]+j*ys[w]]=sum;
    }
  }
}
function resample({shape,params:{axes,mode,scales}},source,x,out) {
  const [a,b]=axes,steps=strides(source),resultSteps=strides(shape);
  const base=steps.slice();
  base[a]=base[b]=0;
  function coordinate(i,axis,scale) {
    const position=Math.floor(i/resultSteps[axis])%shape[axis];
    return Math.max(0,Math.min(source[axis]-1,(position+.5)/scale-.5));
  }
  for(let i=0;i<out.length;i++) {
    const pos=offset(i,shape,base);
    const y=coordinate(i,a,scales[0]),z=coordinate(i,b,scales[1]);
    if (mode==='nearest-neighbor') {
      out[i]=x[pos+Math.ceil(y-.5)*steps[a]+Math.ceil(z-.5)*steps[b]];
    } else {
      const y0=Math.floor(y),y1=Math.ceil(y),x0=Math.floor(z),x1=Math.ceil(z);
      const f=y-y0,g=z-x0,lo=pos+y0*steps[a],hi=pos+y1*steps[a];
      const top=x[lo+x0*steps[b]]*(1-g)+x[lo+x1*steps[b]]*g;
      const bottom=x[hi+x0*steps[b]]*(1-g)+x[hi+x1*steps[b]]*g;
      out[i]=top*(1-f)+bottom*f;
    }
  }
}

// A sequence produces several operands from the same cell evaluations. The
// settings object is shared only by outputs of that instruction and arrives
// as a fresh structured clone on every dispatch.
const recurrentResults=new WeakMap();
function recurrent(node,values) {
  const {settings:p,index}=node.params;
  const cached=recurrentResults.get(p);
  if (cached) return cached[index];
  const {steps,batch,hidden,width,count,direction,format,lstm}=p,span=batch*hidden;
  const Type=arrays[node.dataType],outputs=[new Type(count*span)];
  if(lstm)outputs.push(new Type(count*span));
  const sequence=p.sequence?new Type(steps*count*span):null;
  if(sequence)outputs.push(sequence);
  const [x,w,r]=values,bias=values[p.bias],rb=values[p.recurrentBias],peephole=values[p.peepholeWeight];
  const [gate,candidate,filter]=p.activations.map(name=>unary[name]);
  for(let dir=0;dir<count;dir++){
    const backward=direction==='backward'||dir===1;
    const base=dir*span,initial=values[p.initialHiddenState],cell=values[p.initialCellState];
    let h=new Type(span),next=new Type(span);
    if(initial) h.set(initial.subarray(base,base+span));
    const c=lstm?outputs[1].subarray(base,base+span):null;
    if(cell)c.set(cell.subarray(base,base+span));
    const reset=lstm?null:new Float64Array(hidden);
    for(let k=0;k<steps;k++) {
      const step=backward?steps-1-k:k;
      for(let b=0;b<batch;b++){
        const inputBase=(step*batch+b)*width,stateBase=b*hidden;
        function affine(key,j) {
          const row=(dir*format.length+format.indexOf(key))*hidden+j;
          let a=bias?bias[row]:0,y=rb?rb[row]:0;
          for(let i=0;i<width;i++) a+=x[inputBase+i]*w[row*width+i];
          for(let i=0;i<hidden;i++){
            const previous=h[stateBase+i];
            y+=(key==='n'&&!p.resetAfter?previous*reset[i]:previous)*r[row*hidden+i];
          }
          if(key==='n'&&p.resetAfter)y*=reset[j];
          return a+y;
        }
        if (!lstm) {
          for(let j=0;j<hidden;j++) reset[j]=gate(affine('r',j));
          for(let j=0;j<hidden;j++){
            const z=gate(affine('z',j)),value=candidate(affine('n',j));
            next[stateBase+j]=(1-z)*value+z*h[stateBase+j];
          }
        } else {
          for(let j=0;j<hidden;j++){
            const at=stateBase+j;
            const pass=key=>{
              // Peepholes are always packed i,o,f, even with IFGO weights.
              const ph=(dir*3+'iof'.indexOf(key))*hidden+j;
              return gate(affine(key,j)+(peephole?c[at]*peephole[ph]:0));
            };
            c[at]=pass('f')*c[at]+pass('i')*candidate(affine('g',j));
            next[at]=pass('o')*filter(c[at]);
          }
        }
      }
      [h,next]=[next,h];
      if(sequence)sequence.set(h,(step*count+dir)*span);
    }
    outputs[0].set(h,base);
  }
  recurrentResults.set(p,outputs);
  return outputs[index];
}
