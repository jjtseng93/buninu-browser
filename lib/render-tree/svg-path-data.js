// SVG Path Data grammar. Attribute parsing keeps the valid prefix, whereas
// CSS path() rejects the entire declaration on a syntax error.
const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
const number=/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const space=c=>c===' '||c==='\n'||c==='\r'||c==='\t';

export function parsePathData(input,strict=false){
  const text=input??'',list=[];
  const invalid=()=>strict?null:list;
  let at=0,type;
  function skip(){while(space(text[at]))at++;}
  function comma(){skip();if(text[at]===','){at++;skip();return true;}return false;}
  skip();
  while(at<text.length){
    const explicit=Object.hasOwn(arity,text[at].toUpperCase());
    if(explicit){type=text[at++];skip();}
    else if(!type)return invalid();
    let key=type.toUpperCase();
    if(!list.length&&key!=='M')return invalid();
    if(key==='Z'){
      list.push({type:'Z',values:[]});
      type=null;
      continue;
    }
    const values=[];
    for(let i=0;i<arity[key];i++){
      if(i)comma();
      if(key==='A'&&(i===3||i===4)){
        if(text[at]!=='0'&&text[at]!=='1')return invalid();
        values.push(Number(text[at++]));
      }else{
        number.lastIndex=at;
        const match=number.exec(text);
        if(!match||!Number.isFinite(+match[0]))return invalid();
        values.push(+match[0]);
        at=number.lastIndex;
      }
    }
    list.push({type,values});
    if(key==='M')type=type==='M'?'L':'l';
    if(comma()&&(at===text.length||Object.hasOwn(arity,text[at].toUpperCase())))return invalid();
  }
  return list;
}
export function serializePathData(segments){
  const output=[];
  for(const {type,values} of segments){
    const key=type.toUpperCase();
    if(type.length!==1||!Object.hasOwn(arity,key)||!output.length&&key!=='M'||
       arity[key]!==values.length||!values.every(Number.isFinite))break;
    const args=key==='A'?values.map((n,i)=>i===3||i===4?Number(!!n):n):values;
    output.push(key==='Z'?'Z':type+' '+args.join(' '));
  }
  return output.join(' ');
}

// Convert coordinates independently of command shape (SMIL matches H with h,
// but must keep a horizontal segment distinct from an arbitrary line).
export function absoluteSegments(list){
  let x=0,y=0,startX=0,startY=0;
  return list.map(({type,values})=>{
    const key=type.toUpperCase(),v=values.slice();
    if(type!==key){
      if(key==='H')v[0]+=x;
      else if(key==='V')v[0]+=y;
      else for(let i=key==='A'?5:0;i<v.length;i+=2){v[i]+=x;v[i+1]+=y;}
    }
    if(key==='H')x=v[0];
    else if(key==='V')y=v[0];
    else if(key==='Z'){x=startX;y=startY;}
    else{
      x=v.at(-2);y=v.at(-1);
      if(key==='M'){startX=x;startY=y;}
    }
    return {type:key,values:v};
  });
}

// Express a control polygon in the coordinate mode of the destination.
// A closepath resets the origin for a following relative moveto.
export function matchingCoordinates(list,destination){
  let x=0,y=0,sx=0,sy=0;
  return absoluteSegments(list).map(({type:key,values:v},i)=>{
    const type=destination[i].type,values=v.slice();
    if(type!==key){
      if(key==='H')values[0]-=x;
      else if(key==='V')values[0]-=y;
      else for(let j=key==='A'?5:0;j<values.length;j+=2){values[j]-=x;values[j+1]-=y;}
    }
    if(key==='H')x=v[0];
    else if(key==='V')y=v[0];
    else if(key==='Z'){x=sx;y=sy;}
    else{
      x=v.at(-2);y=v.at(-1);
      if(key==='M'){sx=x;sy=y;}
    }
    return {type,values};
  });
}

// Endpoint-to-center conversion in ellipse space, followed by cubic pieces
// spanning at most a quarter turn each.
function arc(x,y,[rx,ry,angle,large,sweep,ex,ey],emit){
  if(x===ex&&y===ey)return;
  if(!rx||!ry){emit('L',[ex,ey]);return;}
  rx=Math.abs(rx);ry=Math.abs(ry);
  const phi=angle*Math.PI/180,c=Math.cos(phi),s=Math.sin(phi);
  let u=(c*(x-ex)+s*(y-ey))/(2*rx),v=(c*(y-ey)-s*(x-ex))/(2*ry);
  const scale=Math.hypot(u,v);
  if(scale>1){rx*=scale;ry*=scale;u/=scale;v/=scale;}
  const h=(large===sweep?-1:1)*Math.sqrt(Math.max(0,1/(u*u+v*v)-1));
  const a=h*v,b=-h*u;
  const cx=(x+ex)/2+c*rx*a-s*ry*b,cy=(y+ey)/2+s*rx*a+c*ry*b;
  let t=Math.atan2(v-b,u-a),delta=Math.atan2(-v-b,-u-a)-t;
  if(sweep&&delta<0)delta+=2*Math.PI;
  if(!sweep&&delta>0)delta-=2*Math.PI;
  const pieces=Math.ceil(Math.abs(delta)*2/Math.PI-1e-10);
  const step=delta/pieces,k=4/3*Math.tan(step/4);
  function point(t,f){
    const dx=rx*(Math.cos(t)-f*Math.sin(t)),dy=ry*(Math.sin(t)+f*Math.cos(t));
    return [cx+c*dx-s*dy,cy+s*dx+c*dy];
  }
  for(let i=1;i<=pieces;i++,t+=step){
    const end=i===pieces?[ex,ey]:point(t+step,0);
    emit('C',[...point(t,k),...point(t+step,-k),...end]);
  }
}

export function normalizedPathData(list){
  const output=[];
  let x=0,y=0,sx=0,sy=0,control,previous,index=-1;
  const emit=(type,values)=>{
    output.push({type,values,index});
    if(type==='Z'){x=sx;y=sy;}
    else{x=values.at(-2);y=values.at(-1);}
    if(type==='M'){sx=x;sy=y;}
  };
  for(const {type,values:v} of absoluteSegments(list)){
    ++index;
    switch(type){
      case 'H':emit('L',[v[0],y]);break;
      case 'V':emit('L',[x,v[0]]);break;
      case 'C':case 'S':{
        const first=type==='C'?v.slice(0,2):previous==='C'||previous==='S'?[2*x-control[0],2*y-control[1]]:[x,y];
        control=v.slice(-4,-2);
        emit('C',[...first,...v.slice(-4)]);
        break;
      }
      case 'Q':case 'T':{
        const [ex,ey]=v.slice(-2);
        control=type==='Q'?v.slice(0,2):previous==='Q'||previous==='T'?[2*x-control[0],2*y-control[1]]:[x,y];
        const [a,b]=control;
        emit('C',[(x+2*a)/3,(y+2*b)/3,(ex+2*a)/3,(ey+2*b)/3,ex,ey]);
        break;
      }
      case 'A':arc(x,y,v,emit);break;
      default:emit(type,v);
    }
    previous=type;
  }
  return output;
}

// Bound the length of a cubic by its chord and its control polygon. Subdivide
// until the two agree, tracking the original index even for a split arc.
function cubicLength(x,y,a,b,c,d,u,v,depth=0){
  const chord=Math.hypot(u-x,v-y);
  const polygon=Math.hypot(a-x,b-y)+Math.hypot(c-a,d-b)+Math.hypot(u-c,v-d);
  if(depth===10||polygon-chord<=1e-5*Math.max(polygon,1))return (chord+polygon)/2;
  const x1=(x+a)/2,y1=(y+b)/2,x2=(c+u)/2,y2=(d+v)/2;
  const x3=(x1+(a+c)/2)/2,y3=(y1+(b+d)/2)/2,x4=(x2+(a+c)/2)/2,y4=(y2+(b+d)/2)/2;
  const xm=(x3+x4)/2,ym=(y3+y4)/2;
  return cubicLength(x,y,x1,y1,x3,y3,xm,ym,depth+1)+cubicLength(xm,ym,x4,y4,x2,y2,u,v,depth+1);
}
export function segmentAtLength(list,distance){
  if(!list.length)return null;
  if(distance<=0)return list[0];
  let x=0,y=0,sx=0,sy=0;
  for(const {type,values:v,index} of normalizedPathData(list)){
    const [ex,ey]=type==='Z'?[sx,sy]:v.slice(-2);
    if(type==='M'){sx=ex;sy=ey;}
    else distance-=type==='C'?cubicLength(x,y,...v):Math.hypot(ex-x,ey-y);
    if(distance<=0)return list[index];
    x=ex;y=ey;
  }
  return list.at(-1);
}
