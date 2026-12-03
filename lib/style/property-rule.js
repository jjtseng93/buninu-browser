import {parseCSSComponentValues,decodeCssString} from './css-value-tokens.js';
import {PropertyRegistry} from './property-registry.js';

// Called by the stylesheet/CSSOM parsers after their existing declaration
// scanner. No selector matching or per-element descriptor parsing is needed.
export function compilePropertyRule(nameText, descriptors, options={}) {
  const nameTokens=parseCSSComponentValues(nameText)?.tokens;
  if(nameTokens?.length!==1||nameTokens[0].kind!=='ident')return null;
  const name=nameTokens[0].value;
  if(name.length<3||!name.startsWith('--'))return null;
  let syntax, inherits, initialValue;
  for(const descriptor of descriptors){
    if(descriptor.important)continue;
    const key=descriptor.name.toLowerCase(), value=descriptor.value;
    if(key==='syntax'){
      const tokens=parseCSSComponentValues(value)?.tokens;
      if(tokens?.length===1&&tokens[0].kind==='string')syntax=decodeCssString(tokens[0].source);
    }else if(key==='inherits'){
      const tokens=parseCSSComponentValues(value)?.tokens;
      if(tokens?.length===1&&tokens[0].kind==='ident'){
        const keyword=tokens[0].value.toLowerCase();
        if(keyword==='true'||keyword==='false')inherits=keyword==='true';
      }
    }else if(key==='initial-value')initialValue=value;
  }
  if(syntax===undefined||inherits===undefined)return null;
  try {
    // Reuse registration validation without publishing this definition into
    // the document's JS-registered set. Stylesheet definitions are replaceable.
    const compiled=new PropertyRegistry().register({name,syntax,inherits,initialValue},options);
    return Object.freeze({...compiled,syntaxText:syntax});
  }catch(error){
    if(error.name==='SyntaxError')return null;
    throw error;
  }
}
