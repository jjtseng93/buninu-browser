// Rigid transforms use right-handed coordinates and column-major matrices.
// Keep canonical position and orientation private. A page is allowed to edit
// or transfer the Float32Array it receives without changing the transform.
const identity={p:[0,0,0],q:[0,0,0,1]};
function rotate([x,y,z,w],[a,b,c]){
  const i=2*(y*c-z*b),j=2*(z*a-x*c),k=2*(x*b-y*a);
  return [a+w*i+y*k-z*j,b+w*j+z*i-x*k,c+w*k+x*j-y*i];
}
function multiply([a,b,c,d],[x,y,z,w]){
  return [d*x+a*w+b*z-c*y,d*y+b*w+c*x-a*z,d*z+c*w+a*y-b*x,d*w-a*x-b*y-c*z];
}
export function combine(left,right){
  if(!left||!right)return null;
  const p=rotate(left.q,right.p);
  for(let i=0;i<3;i++)p[i]+=left.p[i];
  return {p,q:multiply(left.q,right.q)};
}
export function inverse({p,q:[x,y,z,w]}){
  const q=[-x,-y,-z,w];
  return {p:rotate(q,[-p[0],-p[1],-p[2]]),q};
}
export function matrix({p,q:[x,y,z,w]}){
  return [
    1-2*y*y-2*z*z,2*x*y+2*z*w,2*x*z-2*y*w,0,
    2*x*y-2*z*w,1-2*x*x-2*z*z,2*y*z+2*x*w,0,
    2*x*z+2*y*w,2*y*z-2*x*w,1-2*x*x-2*y*y,0,
    ...p,1,
  ];
}

export function xrTransforms({typeError,DOMException,point,floats}){
  const data=new WeakMap();
  const get=self=>{
    const value=data.get(self);
    if(!value)throw typeError('Expected XRRigidTransform');
    return value;
  };
  function parse(p,q){
    if(!p.every(Number.isFinite)||!q.every(Number.isFinite))throw typeError('Coordinates must be finite');
    if(p[3]!==1)throw typeError('Position w must be 1');
    const norm=Math.sqrt(q.reduce((n,x)=>n+x*x,0));
    if(!norm||!Number.isFinite(norm))throw new DOMException('Invalid orientation','InvalidStateError');
    return {p:p.slice(0,3),q:q.map(x=>x/norm)};
  }
  const coords=value=>['x','y','z','w'].map((key,i)=>value?.[key]===undefined?+(i===3):+value[key]);
  function fromDevice(value){
    if(!value)return null;
    const p=Array.from(value.position??identity.p,Number),q=Array.from(value.orientation??identity.q,Number);
    if(p.length!==3||q.length!==4)throw typeError('Invalid device transform');
    return parse([...p,1],q);
  }
  function wrap(value){
    const transform=Object.create(XRRigidTransform.prototype);
    data.set(transform,{value});
    return transform;
  }
  class XRRigidTransform {
    constructor(position=undefined,orientation=undefined){
      data.set(this,{value:parse(coords(position),coords(orientation))});
    }
    get position(){const s=get(this);return s.position??=point(...s.value.p,1);}
    get orientation(){const s=get(this);return s.orientation??=point(...s.value.q);}
    get matrix(){
      const s=get(this);
      if(!s.matrix?.byteLength)s.matrix=floats(matrix(s.value));
      return s.matrix;
    }
    get inverse(){
      const s=get(this);
      if(!s.inverse){
        s.inverse=wrap(inverse(s.value));
        get(s.inverse).inverse=this;
      }
      return s.inverse;
    }
  }
  return {XRRigidTransform,raw:t=>get(t).value,wrap,fromDevice,identity};
}
