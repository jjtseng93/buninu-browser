import {animationLists} from '../style/animation-values.js';

const milliseconds=value=>parseFloat(value)*(String(value).endsWith('ms')?1:1000)||0;

// CSS applies its timing function to each interval between keyframes. The
// effect as a whole uses linear easing, including after a seek from script.
export function cssEffectOptions(config){
  return {duration:config.duration==='auto'&&config.timeline&&config.timeline!=='auto'?'auto':
    Math.max(0,milliseconds(config.duration)),delay:milliseconds(config.delay),
    iterations:config.iterationCount==='infinite'?Infinity:Math.max(0,Number(config.iterationCount)||0),
    direction:config.direction,fill:config.fillMode,composite:config.composition??'replace'};
}

function propertyName(name){
  if(name.startsWith('--'))return name;
  if(name==='float')return 'cssFloat';
  if(name==='offset')return 'cssOffset';
  return name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
}

// Reuse parsed declarations for sampling. This is a private KeyframeEffect
// record, so converting the source through author-controlled iterators or
// reparsing the CSS as JavaScript keyframe input would lose information.
export function cssEffectFrames(source,config){
  const frames=source.map(({offset,declarations})=>{
    const values=[];
    for(const [name,declaration] of declarations){
      if(declaration.important||/^(?:animation|transition)(?:-|$)/.test(name))continue;
      values.push([propertyName(name),declaration.value]);
    }
    const timing=declarations.get('animation-timing-function'),composition=declarations.get('animation-composition');
    const easing=timing&&!timing.important?animationLists(timing.value)[0]:config.timingFunction;
    const composite=composition&&!composition.important?animationLists(composition.value)[0]:'auto';
    return {specifiedOffset:offset,offset,declarations,values,easing,composite};
  });
  frames.effectComposite=config.composition??'replace';
  return frames;
}

// Match names starting at the end of both lists. A repeated name consumes
// the last remaining animation with that name, preserving its playback time.
export function matchCSSAnimations(configs,previous){
  const matches=new Array(configs.length);
  for(let index=configs.length-1;index>=0;index--){
    const name=configs[index].name;
    for(let old=previous.length-1;old>=0;old--){
      if(previous[old].config.name!==name)continue;
      matches[index]=previous.splice(old,1)[0];break;
    }
  }
  return matches;
}
