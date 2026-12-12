export const FUNCTION_LITERAL_HELPER='$buninu$function';

// A function's lexical scope, receiver and identity remain native. These
// edits only initialize its document-owned prototypes when it is created.
export function functionLiteralEdits(program) {
  const edits=[];
  const initialize=(node,names)=>{
    if(!names.length)return;
    let at=node.type==='Program'?node.start:node.start+1;
    for(const statement of node.body){if(!statement.directive)break;at=statement.end;}
    const calls=names.map(name=>`${FUNCTION_LITERAL_HELPER}(${name})`).join(',');
    const text=node.type==='Program'?`void (${calls});`:`let $buninu$functions=(${calls});`;
    // Equal-position inserts are emitted in reverse rank order. A block or
    // program prologue must precede every wrapper on its first expression,
    // including when minification leaves no whitespace after the opening {.
    edits.push({start:at,end:at,text:`/*$buninu$finit*/;${text}/*$buninu$fend*/`,rank:1});
  };
  const visit=(node,parent,key)=>{
    if(!node||typeof node.type!=='string')return;
    if(node.type==='Program'||node.type==='BlockStatement')
      initialize(node,node.body.map(item=>item.type==='ExportNamedDeclaration'?item.declaration:item)
        .filter(item=>item?.type==='FunctionDeclaration'&&item.id).map(item=>item.id.name));
    if(node.type==='ClassBody')edits.push({start:node.start+1,end:node.start+1,
      text:`/*$buninu$finit*/static{${FUNCTION_LITERAL_HELPER}(this,"",3)}/*$buninu$fend*/`});
    if((node.type==='FunctionExpression'||node.type==='ArrowFunctionExpression')
      &&parent?.type!=='MethodDefinition'&&!(parent?.type==='Property'&&(parent.method||parent.kind!=='init'))){
      let name='',mode=0;
      if(!node.id){
        const binding=parent?.type==='VariableDeclarator'&&key==='init'?parent.id
          :(parent?.type==='AssignmentExpression'||parent?.type==='AssignmentPattern')&&key==='right'?parent.left:null;
        if(binding?.type==='Identifier'){name=binding.name;mode=1;}
        else if(parent?.type==='Property'&&key==='value'){
          if(!parent.computed&&parent.key.type==='Identifier'){name=parent.key.name;mode=1;}
          else if(parent.key.type==='Literal'){name=String(parent.key.value);mode=1;}
          else mode=2;
        }else if(parent?.type==='ExportDefaultDeclaration'){name='default';mode=1;}
      }
      edits.push({start:node.start,end:node.start,text:`(${FUNCTION_LITERAL_HELPER}(`,rank:-1});
      edits.push({start:node.end,end:node.end,text:`/*$buninu$function*/,"${encodeURIComponent(name)}",${mode}))`});
    }
    for(const field of Object.keys(node)){
      const value=node[field];
      if(Array.isArray(value)){for(const child of value)if(child?.type)visit(child,node,field);}
      else if(value?.type)visit(value,node,field);
    }
  };
  visit(program,null,null);return edits;
}

export function literalMethods(node) {
  const methods=[],seen=new Set(),data=new Set(),accessors=new Set();
  for(let index=node.properties.length-1;index>=0;index--){
    const property=node.properties[index];
    // A later spread/computed definition can replace any earlier method
    // with an unrelated callable. Only initialize proven literal methods.
    if(property.type!=='Property')break;
    const key=!property.computed&&property.key.type==='Identifier'?property.key.name
      :property.key.type==='Literal'?String(property.key.value):null;
    if(key===null)break;
    if(key==='__proto__'&&!property.computed&&!property.method&&property.kind==='init')continue;
    if(property.kind==='init'){
      if(property.method&&!seen.has(key))methods.push([key,property.kind]);
      data.add(key);
    }else{
      const slot=JSON.stringify([key,property.kind]);
      if(!data.has(key)&&!accessors.has(slot))methods.push([key,property.kind]);
      accessors.add(slot);
    }
    seen.add(key);
  }
  // Only mode 2 above needs the final property key. A spread can end
  // the method walk early, so check the entire literal independently.
  const inferNames=node.properties.some(p=>p.computed&&p.key.type!=='Literal'
    &&p.kind==='init'&&!p.method&&!p.value.id
    &&(p.value.type==='FunctionExpression'||p.value.type==='ArrowFunctionExpression'));
  return (inferNames?'!':'')+(methods.length?encodeURIComponent(JSON.stringify(methods)):'');
}
