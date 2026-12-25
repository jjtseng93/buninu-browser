import {svgShapeGeometry,shapePath,parseTransform,multiply} from '../render-tree/svg.js';
import {viewportMatrix} from '../render-tree/svg-viewport.js';

const identity=[1,0,0,1,0,0];
export function svgCoordinateMatrix(svg,element,rect){
  const matrix=svgShapeGeometry(svg,element)?.matrix??parseTransform(element.getAttribute('transform'));
  const view=svg.viewBox?viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio):identity;
  return multiply(view,matrix);
}

export function svgLocalBounds(kit,paths,svg,styleEngine,element,options){
  const builder=new kit.PathBuilder();
  let visited=0;
  function walk(node,matrix,depth){
    if(++visited>10000||depth>128||node.namespaceURI!=='http://www.w3.org/2000/svg')return;
    const style=styleEngine.get(node);
    if((style?.display??node.getAttribute('display'))==='none')return;
    const name=node.localName;
    if(depth)matrix=multiply(matrix,parseTransform(node.getAttribute('transform')));
    if(name==='g'||name==='a'||name==='svg'||name==='switch'){
      for(const child of node.children)walk(child,matrix,depth+1);
      return;
    }
    const viewport=svg?.viewBox?.slice(2)??[svg?.width??300,svg?.height??150];
    const d=svgShapeGeometry(svg,node)?.d??shapePath(name==='image'||name==='foreignObject'?'rect':name,node,viewport,style);
    if(!d)return;
    const path=paths.parse(kit,d);
    if(!path)return;
    const [a,b,c,d0,e,f]=matrix,transform=[a,c,e,b,d0,f,0,0,1];
    try{
      if(options.fill)builder.addPath(path,transform);
      if(options.stroke&&style?.stroke&&style.stroke!=='none'&&style.strokeWidth>0){
        const stroke=path.makeStroked({width:style.strokeWidth,miter_limit:style.strokeMiterlimit,
          cap:{round:kit.StrokeCap.Round,square:kit.StrokeCap.Square}[style.strokeLinecap]??kit.StrokeCap.Butt,
          join:{round:kit.StrokeJoin.Round,bevel:kit.StrokeJoin.Bevel}[style.strokeLinejoin]??kit.StrokeJoin.Miter});
        try{if(stroke)builder.addPath(stroke,transform);}finally{stroke?.delete();}
      }
    }finally{path.delete();}
  }
  let result;
  try{
    walk(element,identity,0);
    if(builder.isEmpty())return [0,0,0,0];
    result=builder.detach();
    const [x,y,right,bottom]=result.computeTightBounds();
    return [x,y,right-x,bottom-y];
  }finally{result?.delete();builder.delete();}
}
