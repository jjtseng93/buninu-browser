import {composedParentElement,renderedChildren} from '../happy-dom/shadow-tree.js';
import {animationLists} from '../style/animation-values.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';

// Resolve names after the full cascade. A scope can make a later sibling's
// timeline visible to an animation whose target was already styled.
function scopeIncludes(style,name){
  const scope=style?.timelines?.['timeline-scope'];
  return scope==='all'||!!scope&&animationLists(scope).includes(name);
}

function definition(element,style,name){
  if(!style?.timelines||style.display==='none')return null;
  for(const type of ['scroll','view']){
    const prefix=type+'-timeline-';
    const names=style.timelines[prefix+'name'];
    if(!names)continue;
    const index=animationLists(names).lastIndexOf(name);
    if(index<0)continue;
    const axes=animationLists(style.timelines[prefix+'axis']??'block');
    const insets=animationLists(style.timelines[prefix+'inset']??'auto');
    return {element,type,name,axis:axes[index%axes.length],inset:insets[index%insets.length]};
  }
  return null;
}

function scopedDefinition(root,name,styleOf){
  // Search in flat-tree order, cutting off inner scopes for this
  // name. Slotted and shadow children use the same tree as scroll geometry.
  const stack=[root];
  let result=null;
  while(stack.length){
    const node=stack.pop();
    const style=styleOf(node);
    if(!style||style.display==='none'||node!==root&&scopeIncludes(style,name))continue;
    result=definition(node,style,name)??result;
    const children=renderedChildren(node);
    for(let i=children.length-1;i>=0;i--)if(children[i].nodeType===1)stack.push(children[i]);
  }
  return result;
}

function namedTimeline(target,name,styleOf){
  for(let node=target;node;node=composedParentElement(node)){
    const style=styleOf(node);
    const direct=definition(node,style,name);
    if(direct)return direct;
    if(scopeIncludes(style,name))return scopedDefinition(node,name,styleOf);
  }
  return null;
}

// CSS values here have already been parsed and computed. Keep a separate
// instance per anonymous animation, and share named instances between all
// references to the defining element, including through timeline-scope.
export function createStyleTimelines(create){
  const named=new WeakMap();
  function resolve(state,styleOf){
    const name=state.config.timeline;
    if(name.startsWith('--')){
      const spec=namedTimeline(state.element,name,styleOf);
      if(!spec)return null;
      let list=named.get(spec.element);
      if(!list)named.set(spec.element,list=new Map());
      const prior=list.get(name);
      if(prior&&prior.axis===spec.axis&&prior.type===spec.type&&prior.inset===spec.inset)
        return prior.timeline;
      const timeline=create(spec);
      list.set(name,{axis:spec.axis,type:spec.type,inset:spec.inset,timeline});
      return timeline;
    }
    if(name===state.anonymous?.name)return state.anonymous.timeline;
    const token=parseCSSComponentValues(name)?.tokens?.[0];
    if(token?.kind!=='function')return null;
    const args=token.args.slice();
    const scroller=token.name==='scroll'&&['root','self','nearest'].includes(args[0]?.value)
      ?args.shift().value:'nearest';
    const axis=['x','y','inline','block'].includes(args[0]?.value)?args.shift().value:'block';
    const inset=args.map(t=>t.source??t.value+t.unit).join(' ')||'auto';
    const timeline=create({element:state.element,pseudo:state.pseudo,type:token.name,axis,scroller,inset});
    state.anonymous={name,timeline};
    return timeline;
  }
  return resolve;
}
