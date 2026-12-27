// Homogeneous clipping preserves attributes before perspective division.
export function clipTriangles(vertices, indices, stride, flatComponents=[]) {
 const count=vertices.length/stride, codes=new Uint8Array(count);
 let allInside=true, common=63;
 for(let i=0;i<count;i++){
  const at=i*stride,w=vertices[at+3];let code=0;
  for(let c=0;c<3;c++){
   const v=vertices[at+c];
   if(v < -w)code|=1<<(2*c);
   if(v > w)code|=2<<(2*c);
  }
  for(let c=0;c<4;c++)if(!Number.isFinite(vertices[at+c])){code=64;break;}
  codes[i]=code;common&=code;if(code)allInside=false;
 }
 if(allInside)return {vertices,indices};
 if(common)return {vertices,indices:[]};
 const outIndices=[],remap=new Int32Array(count).fill(-1);
 let output=new Float32Array(0),used=0;
 function reserve(extra){
  if(used+extra<=output.length)return;
  const capacity=Math.max(used+extra,Math.min(1024*stride,vertices.length),2*output.length);
  const next=new Float32Array(capacity);next.set(output);output=next;
 }
 function original(i){
  if(remap[i]<0){
   reserve(stride);remap[i]=used/stride;
   for(let c=0;c<stride;c++)output[used++]=vertices[i*stride+c];
  }
  return remap[i];
 }
 // Intersecting a convex triangle with each plane adds at most one vertex.
 // Keep two scratch polygons per draw; only final vertices round to float32.
 let polygon,scratch;
 for(let t=0;t+2<indices.length;t+=3){
  const a=indices[t],b=indices[t+1],c=indices[t+2];
  const ca=codes[a],cb=codes[b],cc=codes[c],planes=ca|cb|cc;
  if(planes&64||ca&cb&cc)continue;
  if(!planes){outIndices.push(original(a),original(b),original(c));continue;}
  if(!polygon){polygon=new Float64Array(9*stride);scratch=new Float64Array(9*stride);}
  let length=3;
  for(let i=0;i<3;i++){
   const offset=indices[t+i]*stride;
   for(let j=0;j<stride;j++)polygon[i*stride+j]=vertices[offset+j];
  }
  for(let plane=0;plane<6&&length;plane++){
   if(!(planes&(1<<plane)))continue;
   // Leave room for one intersection per edge even for degenerate input
   // whose coordinates lie within roundoff of several clipping planes.
   if(2*length*stride>scratch.length)scratch=new Float64Array(2*length*stride);
   const axis=plane>>1,sign=plane&1?-1:1;
   let prev=(length-1)*stride,da=polygon[prev+3]+sign*polygon[prev+axis],end=0;
   for(let pos=0;pos<length*stride;pos+=stride){
    const db=polygon[pos+3]+sign*polygon[pos+axis];
    if((da>=0)!==(db>=0)){
     const w=da/(da-db);
     for(let j=0;j<stride;j++)scratch[end++]=polygon[prev+j]+(polygon[pos+j]-polygon[prev+j])*w;
    }
    if(db>=0)for(let j=0;j<stride;j++)scratch[end++]=polygon[pos+j];
    prev=pos;da=db;
   }
   length=end/stride;
   const swapped=polygon;polygon=scratch;scratch=swapped;
  }
  if(length<3)continue;
  reserve(length*stride);
  const first=used/stride;
  for(let v=0;v<length;v++){
   const start=used;
   for(let j=0;j<stride;j++)output[used++]=polygon[v*stride+j];
   // Triangulating a clipped polygon changes which vertex is last. Flat
   // inputs still come from the original primitive's provoking vertex.
   for(const component of flatComponents)output[start+component]=vertices[c*stride+component];
  }
  for(let i=1;i+1<length;i++)outIndices.push(first,first+i,first+i+1);
 }
 return {vertices:output.subarray(0,used),indices:outIndices};
}

// Point primitives are clipped by their center. Expand the surviving centers
// in viewport pixels, preserving all shader outputs at the four corners.
export function pointQuads(vertices,indices,stride,viewport,sizeIndex) {
 const width=viewport[2],height=viewport[3];
 if(!width||!height)return {vertices,indices:[]};
 const points=new Float32Array(indices.length*4*stride);
 const triangles=new Uint32Array(indices.length*6);
 let count=0;
 for(const index of indices){
  const start=index*stride,w=vertices[start+3];
  if(!(w>0&&Math.abs(vertices[start])<=w&&Math.abs(vertices[start+1])<=w&&Math.abs(vertices[start+2])<=w))continue;
  const size=sizeIndex<0?1:Math.min(256,Math.max(1,vertices[start+sizeIndex]));
  const data=vertices.subarray(start,start+stride),base=count*4;
  for(let i=0;i<4;i++){
   const at=(base+i)*stride;
   points.set(data,at);
   points[at]+=(i&1?1:-1)*w*size/width;
   points[at+1]+=(i&2?1:-1)*w*size/height;
  }
  const j=count++*6;
  triangles[j]=base;triangles[j+1]=base+1;triangles[j+2]=base+2;
  triangles[j+3]=base+1;triangles[j+4]=base+3;triangles[j+5]=base+2;
 }
 return {vertices:points.subarray(0,count*4*stride),indices:triangles.subarray(0,count*6)};
}
