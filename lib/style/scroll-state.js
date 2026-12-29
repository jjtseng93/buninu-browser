// Scroll state is captured after layout. Keep physical sides in the snapshot:
// changing the query container's writing mode reinterprets the same positions.
const LEFT=1, RIGHT=2, TOP=4, BOTTOM=8, X=LEFT|RIGHT, Y=TOP|BOTTOM;
const side={left:LEFT,right:RIGHT,top:TOP,bottom:BOTTOM,x:X,y:Y};
const edges=['top','right','bottom','left','inline-start','inline-end','block-start','block-end'];
const axes=['x','y','inline','block'];
const directions=new Set(['none',...edges,...axes]);
const values=new Map([
  ['scrollable',directions],['scrolled',directions],
  ['stuck',new Set(['none',...edges])],['snapped',new Set(['none','both',...axes])],
]);

export function scrollFeature(tokens) {
  const [name,colon,token]=tokens;
  const scroll=name?.kind==='ident'&&name.value.toLowerCase();
  if(!values.has(scroll))return null;
  if(tokens.length===1)return {scroll};
  if(tokens.length!==3||colon.kind!==':')return null;
  if(token.kind==='function'&&token.name==='var')return {scroll,variable:token.source};
  const value=token.kind==='ident'&&token.value.toLowerCase();
  return values.get(scroll).has(value)?{scroll,value}:null;
}

function physicalMask(value,style) {
  if(Object.hasOwn(side,value))return side[value];
  const mode=style.writingMode, vertical=mode!=='horizontal-tb';
  if(value==='block')return vertical?X:Y;
  if(value==='inline')return vertical?Y:X;
  const end=value.endsWith('-end');
  if(value.startsWith('block-')){
    if(!vertical)return end?BOTTOM:TOP;
    return end!==mode.endsWith('-rl')?RIGHT:LEFT;
  }
  const forward=end!==(style.direction==='rtl');
  return vertical?(forward!==(mode==='sideways-lr')?BOTTOM:TOP):forward?RIGHT:LEFT;
}

export function matchesScrollState(test,container,style,ctx) {
  const {scroll,variable}=test;
  let value=test.value;
  if(variable){
    value=ctx.resolveVariables(variable,ctx.custom(container)).toLowerCase();
    if(!values.get(scroll).has(value))return null;
  }
  const mask=ctx.scrollStates?.observe(container)?.[scroll]??0;
  if(!value)return !!mask;
  if(value==='none')return !mask;
  if(value==='both')return !!(mask&X)&&!!(mask&Y);
  return !!(mask&physicalMask(value,style));
}

// Only sampled containers are retained. The renderer supplies geometry for
// one completed layout, then restyles changed subtrees in a separate pass.
export class ScrollStateQueries {
  #states=new Map();
  #directions=new WeakMap();
  get active(){return this.#states.size!==0}
  observe(element) {
    let state=this.#states.get(element);
    if(!state)this.#states.set(element,state={scrollable:0,stuck:0,snapped:0,scrolled:0});
    return state;
  }
  moved(element,dx,dy) {
    // Absolute scrolls are ignored. A relative scroll on one axis preserves
    // the last direction on the other, even across separate frames.
    const old=this.#directions.get(element)??0;
    this.#directions.set(element,(dx?(dx>0?RIGHT:LEFT):old&X)|(dy?(dy>0?BOTTOM:TOP):old&Y));
  }
  snapshot(read,invalidate) {
    let changed=false;
    for(const [element,state] of this.#states){
      const sample=element.isConnected&&read(element);
      if(!sample){this.#states.delete(element);continue}
      const {geometry,reverseX,reverseY,sticky,snappedX,snappedY}=sample;
      let scrollable=0;
      if(geometry){
        const {x,y,minX=0,minY=0,maxX,maxY,user}=geometry;
        if(user.x){
          if(x>minX)scrollable|=reverseX?RIGHT:LEFT;
          if(x<maxX)scrollable|=reverseX?LEFT:RIGHT;
        }
        if(user.y){
          if(y>minY)scrollable|=reverseY?BOTTOM:TOP;
          if(y<maxY)scrollable|=reverseY?TOP:BOTTOM;
        }
      }
      const scrolled=this.#directions.get(element)??0;
      const stuck=(sticky?.e>0?LEFT:sticky?.e<0?RIGHT:0)|(sticky?.f>0?TOP:sticky?.f<0?BOTTOM:0);
      const snapped=(snappedX?X:0)|(snappedY?Y:0);
      if(scrollable===state.scrollable&&scrolled===state.scrolled&&stuck===state.stuck&&snapped===state.snapped)continue;
      Object.assign(state,{scrollable,scrolled,stuck,snapped});
      invalidate(element);
      changed=true;
    }
    return changed;
  }
}
