import {test,expect} from 'bun:test';
import {interpolateMatrix2D} from '../lib/style/matrix-interpolation.js';
const m=(a=1,b=0,c=0,d=1,e=0,f=0)=>Object.freeze({a,b,c,d,e,f});
function close(actual,expected){expect(actual).not.toBeNull();for(const name of ['a','b','c','d','e','f'])expect(actual[name]).toBeCloseTo(expected[name],11);}
test('2D decomposition interpolates scale/translation and keeps exact immutable endpoints',()=>{
 const a=m(2,0,0,2,10,30),b=m(4,0,0,6,14,10);
 close(interpolateMatrix2D(a,b,.5),m(3,0,0,4,12,20));
 expect(interpolateMatrix2D(a,b,0)).toBe(a);expect(interpolateMatrix2D(a,b,1)).toBe(b);
 close(interpolateMatrix2D(undefined,b,.5),m(2.5,0,0,3.5,7,5));
 close(interpolateMatrix2D(m(1,0,0,1,1e308,0),m(1,0,0,1,-1e308,0),.5),m());
});
test('2D decomposition takes the shortest matrix rotation in both directions',()=>{
 const s=Math.sqrt(3)/2,a=m(-.5,s,-s,-.5),b=m(-.5,-s,s,-.5);
 close(interpolateMatrix2D(a,b,.5),m(-1,0,0,-1));
 close(interpolateMatrix2D(b,a,.5),m(-1,0,0,-1));
 close(interpolateMatrix2D(m(),m(0,1,-1,0),.5),m(Math.SQRT1_2,Math.SQRT1_2,-Math.SQRT1_2,Math.SQRT1_2));
 close(interpolateMatrix2D(m(),m(-1,0,0,-1),.5),m(0,-1,1,0));
});
test('2D decomposition separates shear from scale and rotation',()=>{
 close(interpolateMatrix2D(m(),m(1,0,2,1),.5),m(1,0,1,1));
 // Rotation(90) * skewX(2) * scale(2,3) -> [0,2,-3,6].
 const a=m(0,2,-3,6,10,20);
 close(interpolateMatrix2D(a,a,.5),a);
});
test('reflection interpolation may cross a singular midpoint without rejecting it',()=>{
 close(interpolateMatrix2D(m(1,0,0,1,100,150),m(-1,0,0,1,400,150),.5),m(0,0,0,1,250,150));
 close(interpolateMatrix2D(m(),m(1,0,0,-1),.5),m(1,0,0,0));
});
test('singular endpoints and nonfinite decomposition fail without publishing NaN',()=>{
 for(const value of [m(1,1,1,1),m(0,0,0,0),m(Infinity),m(1,0,0,1,NaN)]){
  expect(interpolateMatrix2D(value,m(),.25)).toBeNull();expect(interpolateMatrix2D(m(),value,.75)).toBeNull();
 }
});
test('matrix interpolation preserves overshooting easing progress',()=>{
 close(interpolateMatrix2D(m(2,0,0,2,10,30),m(4,0,0,6,14,10),1.5),m(5,0,0,8,16,0));
 close(interpolateMatrix2D(m(2,0,0,2,10,30),m(4,0,0,6,14,10),-.5),m(1,0,0,0,8,40));
});
