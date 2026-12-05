import {test,expect} from 'bun:test';
import {computedEasing,sampleEasing} from '../lib/style/easing-values.js';
import {normalizeAnimationEnum} from '../lib/style/animation-enum-values.js';
test('piecewise linear timing samples peaks, plateaus, duplicate inputs and extrapolation',()=>{
 const curve='linear(0, 1.5, 1)';
 expect([0,.25,.5,.75,1].map(x=>sampleEasing(x,curve))).toEqual([0,.75,1.5,1.25,1]);
 expect(sampleEasing(-.5,curve)).toBe(-1.5);expect(sampleEasing(1.5,curve)).toBe(.5);
 expect(sampleEasing(.2,'linear(.2 0% 20%, .4 20% 40%, 1 100%)')).toBe(.4);
 expect(sampleEasing(.3,'linear(.2 0% 20%, .4 20% 40%, 1 100%)')).toBe(.4);
 expect(sampleEasing(.5,'linear(1 50%, 2 50%)')).toBe(2);
});
test('linear timing expands omitted positions and clamps decreasing input positions',()=>{
 expect(computedEasing('linear(0, 1, 0, 1)')).toBe('linear(0 0%, 1 33.333333%, 0 66.666667%, 1 100%)');
 expect(computedEasing('linear(0, .1 -10%, 1)')).toBe('linear(0 0%, 0.1 0%, 1 100%)');
 expect(computedEasing('linear(0, .9 110%, 1)')).toBe('linear(0 0%, 0.9 110%, 1 110%)');
 expect(computedEasing('linear(0 0% 50%, 1 50% 100%)')).toBe('linear(0 0%, 0 50%, 1 50%, 1 100%)');
 expect(sampleEasing(.25,'linear(0 calc(50% - 50%), 1 calc(100%))')).toBe(.25);
});
test('linear timing requires two stops and contiguous optional percentages',()=>{
 for(const value of ['linear(0)','linear(0 0% 100%)','linear(0% 1 50%, 2)','linear(0,,1)'])expect(normalizeAnimationEnum('animation-timing-function',value)).toBeNull();
 expect(normalizeAnimationEnum('animation-timing-function','linear( 0 0%, 1 100% )')).toBe('linear(0 0%, 1 100%)');
 expect(sampleEasing(.5,'linear(0% 0, 100% 2)')).toBe(1);
 expect(normalizeAnimationEnum('animation-timing-function','linear(calc(0/0), 1)')).toBe('linear(0 0%, 1 100%)');
});
