// The numeric snapshot belongs to the measurement, not the canvas state or
// the lifetime of a cached CanvasKit paragraph. Only editing APIs need to
// build a UTF-16 cluster index. SkParagraph reports UTF-8 byte offsets.
const measured=new WeakMap(), clusters=new WeakMap();
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const aligns=['left','center','right','start','end'];
const baselines=['alphabetic','hanging','ideographic','top','middle','bottom'];

function clusterIndex(record) {
  if(record.index)return record.index;
  const {text,shape}=record, starts=new Map(), graphemeAt=new Map();
  let byte=0;
  for(const {segment,index} of graphemes.segment(text)){
    for(const char of segment){
      graphemeAt.set(byte,index);
      const code=char.codePointAt(0);
      byte+=code<128?1:code<2048?2:code<65536?3:4;
    }
  }
  const visual=[];
  for(const run of shape.runs??[]){
    const {positions,offsets,boxes,scale,baseline}=run;
    const rtl=offsets[0]>=offsets[offsets.length-1];
    for(let i=0;i<offsets.length-1;i++){
      const start=graphemeAt.get(offsets[i]);
      if(start===undefined)continue;
      const x=positions[2*i], y=positions[2*i+1]-baseline, next=positions[2*i+2];
      let item=starts.get(start);
      if(!item){
        item={start,rtl,x,endX:next,left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};
        starts.set(start,item);visual.push(item);
      }
      item.x=Math.min(item.x,x,next);item.endX=Math.max(item.endX,x,next);
      const j=i*4;
      if(boxes[j]<boxes[j+2]&&boxes[j+1]<boxes[j+3]){
        item.left=Math.min(item.left,x+boxes[j]/scale);
        item.right=Math.max(item.right,x+boxes[j+2]/scale);
        item.top=Math.min(item.top,y+boxes[j+1]/scale);
        item.bottom=Math.max(item.bottom,y+boxes[j+3]/scale);
      }
    }
  }
  const logical=visual.slice().sort((a,b)=>a.start-b.start);
  for(let i=0;i<logical.length;i++)logical[i].end=logical[i+1]?.start??text.length;
  return record.index={visual,logical};
}

export function baselineOffset(metrics,baseline) {
  switch(baseline){
    case 'top':return metrics.emAscent;
    case 'middle':return (metrics.emAscent-metrics.emDescent)/2;
    case 'bottom':return -metrics.emDescent;
    case 'hanging':return metrics.hanging;
    case 'ideographic':return metrics.ideographic;
    default:return 0;
  }
}

function physical(align,rtl) {
  if(align==='start')return rtl?'right':'left';
  if(align==='end')return rtl?'left':'right';
  return align;
}

export function canvasTextMetrics({typeError,domError,arrayPrototype,createRect}){
  const array=values=>Object.setPrototypeOf(values,arrayPrototype());
  function brand(table,object) {
    const record=table.get(object);
    if(!record)throw typeError('Illegal invocation');
    return record;
  }
  function finite(value) {
    if(typeof value==='bigint'||typeof value==='symbol')throw typeError('Expected a number');
    const n=+value;
    if(!Number.isFinite(n))throw typeError('Expected a finite number');
    return n;
  }
  function index(value){
    const n=Math.trunc(finite(value));
    if(n<0||n>0xffffffff)throw typeError('Index out of range');
    return n;
  }
  function range(record,a,b,allowEnd=false){
    const start=index(a),end=index(b),n=record.text.length;
    if(start>n || start===n&&!allowEnd || end>n)throw domError('Invalid text range','IndexSizeError');
    return [start,end];
  }
  function options(input,defaults) {
    if(input!=null && typeof input!=='object' && typeof input!=='function')throw typeError('Expected TextClusterOptions');
    const {align,baseline,x,y}=input??{};
    const a=align===undefined?defaults.align:String(align),b=baseline===undefined?defaults.baseline:String(baseline);
    if(!aligns.includes(a)||!baselines.includes(b))throw typeError('Invalid text alignment or baseline');
    return {align:a,baseline:b,x:x===undefined?defaults.x:finite(x),y:y===undefined?defaults.y:finite(y)};
  }

  class TextCluster {
    constructor(){throw typeError('Illegal constructor')}
  }
  class TextMetrics {
    constructor(){throw typeError('Illegal constructor')}
    getIndexFromOffset(x) {
      const r=brand(measured,this);
      const pos=finite(x)+r.offset;
      if(pos<=0)return r.rtl?r.text.length:0;
      if(pos>=r.values.width)return r.rtl?0:r.text.length;
      const {visual}=clusterIndex(r);
      for(const c of visual)if(pos<=c.endX)
        return (pos>(c.x+c.endX)/2)!==c.rtl?c.end:c.start;
      return r.text.length;
    }
    getSelectionRects(start,end) {
      const r=brand(measured,this);
      [start,end]=range(r,start,end,true);
      const {visual,logical}=clusterIndex(r);
      const ranges=[];
      if(start>=end){
        const c=logical.find(c=>c.end>start)??logical.at(-1);
        const x=c?((start<c.end)!==c.rtl?c.x:c.endX):0;
        ranges.push({left:x,right:x});
      }else for(const c of visual) {
        if(c.end<=start||c.start>=end)continue;
        const last=ranges.at(-1);
        if(last&&last.rtl===c.rtl&&Math.abs(last.right-c.x)<0.01)last.right=c.endX;
        else ranges.push({left:c.x,right:c.endX,rtl:c.rtl});
      }
      const top=-r.values.fontBoundingBoxAscent,bottom=r.values.fontBoundingBoxDescent;
      return array(ranges.map(({left,right})=>createRect(left-r.offset,top,right-left,bottom-top)));
    }
    getActualBoundingBox(start,end) {
      const r=brand(measured,this);
      [start,end]=range(r,start,end);
      let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
      if(start<end)for(const c of clusterIndex(r).logical) {
        if(c.end<=start||c.start>=end)continue;
        x=Math.min(x,c.left);right=Math.max(right,c.right);
        y=Math.min(y,c.top);bottom=Math.max(bottom,c.bottom);
      }
      return x===Infinity?createRect(-r.offset,r.anchor,0,0):
        createRect(x-r.offset,y+r.anchor,right-x,bottom-y);
    }
    getTextClusters(...args) {
      const r=brand(measured,this);
      const [start,end]=args.length<2?[0,r.text.length]:range(r,args[0],args[1]);
      const {align,baseline}=options(args.length<2?args[0]:args[2],r);
      const position=physical(align,r.rtl);
      const y=r.anchor-baselineOffset(r.metrics,baseline),result=[];
      if(start<end)for(const c of clusterIndex(r).logical){
        if(c.start<start||c.start>=end)continue;
        const x=(position==='left'?c.x:position==='right'?c.endX:(c.x+c.endX)/2)-r.offset;
        const object=Object.create(TextCluster.prototype);
        clusters.set(object,{x,y,start:c.start,end:c.end,align,baseline,record:r});
        result.push(object);
      }
      return array(result);
    }
  }
  function expose(ctor,table,names){
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:ctor.name,configurable:true});
    for(const key of Object.getOwnPropertyNames(ctor.prototype)){
      if(key!=='constructor')Object.defineProperty(ctor.prototype,key,{enumerable:true});
    }
    for(const name of names)Object.defineProperty(ctor.prototype,name,{enumerable:true,configurable:true,get(){
      const record=brand(table,this);
      return (record.values??record)[name];
    }});
  }
  expose(TextCluster,clusters,['x','y','start','end','align','baseline']);
  expose(TextMetrics,measured,['width','actualBoundingBoxLeft','actualBoundingBoxRight',
    'fontBoundingBoxAscent','fontBoundingBoxDescent','actualBoundingBoxAscent','actualBoundingBoxDescent',
    'emHeightAscent','emHeightDescent','hangingBaseline','alphabeticBaseline','ideographicBaseline']);
  return {
    interfaces:{TextMetrics,TextCluster},
    expose(record){
      const object=Object.create(TextMetrics.prototype);
      measured.set(object,record);
      return object;
    },
    draw(args){
      const c=brand(clusters,args[0]);
      const x=finite(args[1]),y=finite(args[2]),opts=options(args[3],c);
      return {args:[c.record.text.slice(c.start,c.end),x+opts.x,y+opts.y],
        settings:{...c.record.settings,textAlign:opts.align,textBaseline:opts.baseline}};
    },
  };
}
