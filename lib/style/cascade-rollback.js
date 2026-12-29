// Keep lower priorities on the element, never on the ranked rule records
// (which are immutable and shared by every element matching that selector).
// A normal, unlayered property only needs its winner until the first possible
// rollback. A named layer may be needed later even if its winner lost.
export function rememberCascade(result,declaration,previous,fromScope){
  const name=declaration.name;
  let list=result.rollback?.get(name);
  if(!list){
    if(!fromScope&&!declaration.mayRollback&&!Number.isFinite(declaration.layer))return;
    list=previous?[previous]:[];
    (result.rollback??=new Map()).set(name,list);
  }
  if(fromScope)for(const item of fromScope)list.push(item);
  else list.push(declaration);
}

// The layer comparison uses normal encapsulation and layer order even when
// the declaration that caused the rollback is important. An inline style
// occupies a higher position than rules in its own tree.
function earlierLayer(candidate,current){
  const depth=candidate.contextDepth??0,at=current.contextDepth??0;
  if(depth!==at)return depth>at;
  if((candidate.order===Infinity)!==(current.order===Infinity))return current.order===Infinity;
  return (candidate.layer??Infinity)<(current.layer??Infinity);
}

// A revert-rule step always decreases priority. A revert-layer step can
// return to a higher priority (an important rule in an earlier layer).
// Resolve iteratively, with cycles defaulting the property to unset.
function follow(list,index,compute){
  let visited;
  for(;;){
    if(index<0||index>=list.length)return;
    const item=list[index];
    if(visited?.has(item))return {...item,value:'unset'};
    const value=compute?compute(item):item.value;
    if(!/^revert-(?:rule|layer)$/i.test(value)){
      if(compute)return {...item,value};
      return item.mayRollback?{...item,rollback:{list,index}}:item;
    }
    (visited??=new Set()).add(item);
    if(/^revert-rule$/i.test(value)){
      index++;
      while(index<list.length&&list[index].order===item.order&&
        (list[index].contextDepth??0)===(item.contextDepth??0))index++;
    }else index=list.findIndex(candidate=>earlierLayer(candidate,item));
  }
}

export function finishCascade(result,compare){
  if(!result.rollback)return result;
  for(const [name,list] of result.rollback){
    if(!result.get(name)?.mayRollback)continue;
    list.sort((a,b)=>compare(b,a));
    const winner=follow(list,0);
    if(!winner){result.delete(name);continue;}
    result.set(name,winner);
    if(winner.rollback)(result.deferredRollbacks??=[]).push(name);
  }
  result.rollback=null;
  return result;
}

export function resolveRollback(declaration,compute){
  const {list,index}=declaration.rollback;
  return follow(list,index,compute);
}

export function customRollback(declaration,substitute,lookup,budget){
  const result=resolveRollback(declaration,item=>{
    budget.subject=item.attributeSubject;
    budget.keepTrailing=false;
    return substitute(item.value,lookup,undefined,undefined,budget);
  });
  return result?result.value:'revert';
}
