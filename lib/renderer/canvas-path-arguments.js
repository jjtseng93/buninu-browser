import {geometryNumber} from './geometry-number.js';

export const canvasPathArity=Object.freeze({moveTo:2,lineTo:2,quadraticCurveTo:4,bezierCurveTo:6,rect:4,arcTo:5,arc:5,ellipse:7});

// CanvasPath uses unrestricted doubles: finish every author's conversion
// before ignoring a non-finite coordinate or testing a negative radius.
// Both reusable paths and the context's current path share this boundary.
export function canvasPathNumbers(args,count,fail){
  let finite=true;
  for(let i=0;i<count;i++){
    const value=geometryNumber(args[i],fail);args[i]=value;
    if(!Number.isFinite(value))finite=false;
  }
  return finite;
}
