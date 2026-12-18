import {supportsSelector} from "../happy-dom/selector-syntax.js";

// Shared CSS.supports()/@supports grammar. Unknown, balanced general-enclosed
// constructs are false; malformed syntax is distinct so `not` cannot enable it.
export function supportsCondition(source, declaration, allowBareDeclaration = false) {
  const text = String(source).replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
  function parse(text, depth = 0, bare = false) {
    if (!text || depth > 128) return null;
    const stack = [], operators = [];
    let quote = '', colon = -1;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\\') { if (++i >= text.length) return null; continue; }
      if (quote) { if (c === quote) quote = ''; else if (c === '\n' || c === '\r') return null; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if ('([{'.includes(c)) stack.push(c);
      else if (')]}'.includes(c)) { if (stack.pop() !== ({')':'(',']':'[','}':'{'})[c]) return null; }
      if (!stack.length) {
        if (c === ':' && colon < 0) colon = i;
        const op = /[aAoO]/.test(c) && i > 0 && /\s/.test(text[i-1]) ? /^(and|or)\s+/i.exec(text.slice(i)) : null;
        if (op && i > 0 && /\s/.test(text[i-1])) {
          operators.push({at:i,end:i+op[0].length,op:op[1].toLowerCase()});
          i += op[0].length-1;
        }
      }
    }
    if (quote || stack.length) return null;
    if (bare && colon >= 0) return declaration(text.slice(0,colon).trim(),text.slice(colon+1).trim());
    if (operators.length) {
      const op=operators[0].op;
      if (operators.some(item=>item.op!==op)) return null;
      let start=0;const values=[];
      for (const item of operators) { values.push(term(text.slice(start,item.at).trim(),depth+1));start=item.end; }
      values.push(term(text.slice(start).trim(),depth+1));
      if (values.includes(null)) return null;
      return op==='and' ? values.every(Boolean) : values.some(Boolean);
    }
    if (/^not\s+/i.test(text)) {
      const value=term(text.replace(/^not\s+/i,''),depth+1);
      return value===null ? null : !value;
    }
    return term(text,depth+1);
  }
  function term(text,depth) {
    if (depth>128) return null;
    if (text.startsWith('(') && text.endsWith(')')) {
      // Ensure these delimiters enclose the whole term, not adjacent terms.
      let level=0,quote='';
      for(let i=0;i<text.length;i++) {
        const c=text[i];if(c==='\\'){i++;continue;}
        if(quote){if(c===quote)quote='';continue;}
        if(c==='"'||c==="'"){quote=c;continue;}
        if(c==='(')level++;else if(c===')'&&--level===0&&i!==text.length-1)return null;
      }
      const inner=text.slice(1,-1).trim();
      if (!inner) return false;
      if (/^[\w-]+\s*:/.test(inner)) return parse(inner,depth+1,true);
      // An unknown identifier in parentheses is general-enclosed.
      if (/^[\w-]+(?:\s+[^()]*)?$/.test(inner) && !/^(not|and|or)\b/i.test(inner)) return false;
      return parse(inner,depth+1);
    }
    if (/^selector\([\s\S]*\)$/i.test(text)) return supportsSelector(text.slice(9,-1));
    if (/^[\w-]+\([\s\S]*\)$/.test(text)) return false;
    return null;
  }
  return parse(text,0,allowBareDeclaration) === true;
}

// Comment masking is cold: URL tokens and strings consume their own contents,
// so /* inside them is not a comment. Retain a separating space to avoid
// concatenating names across a removed comment. The ordinary validator below
// detects slash/star during its existing scan, with no whole-value pre-scan.
function withoutDeclarationComments(text) {
  const whitespace=c=>c===' '||c==='\t'||c==='\n'||c==='\r'||c==='\f';
  const nameChar=c=>c!==undefined&&/[\w\u0080-\uffff-]/.test(c);
  const validEscape=at=>text[at]==='\\'&&text[at+1]!=='\n'&&text[at+1]!=='\r'&&text[at+1]!=='\f';
  let at=0,last=0,parts=null;
  function escape(){
    at++;
    const hex=/^[\da-f]{1,6}/i.exec(text.slice(at,at+6));
    if(hex){const code=parseInt(hex[0],16);at+=hex[0].length;
      if(text[at]==='\r'&&text[at+1]==='\n')at++;
      if(whitespace(text[at]))at++;
      return String.fromCodePoint(!code||code>0x10ffff||code>=0xd800&&code<=0xdfff?0xfffd:code);
    }
    return at<text.length?text[at++]:'';
  }
  function name(){let value='';while(at<text.length){
    if(nameChar(text[at]))value+=text[at++];else if(validEscape(at))value+=escape();else break;
  }return value;}
  while(at<text.length){
    const c=text[at];
    if(c==='/'&&text[at+1]==='*'){
      const end=text.indexOf('*/',at+2);(parts??=[]).push(text.slice(last,at),' ');at=end<0?text.length:end+2;last=at;continue;
    }
    if(c==='"'||c==="'"){
      const quote=c;at++;while(at<text.length){const value=text[at++];if(value===quote)break;if(value==='\\'&&at<text.length){if(text[at]==='\r'&&text[at+1]==='\n')at++;at++;}}continue;
    }
    // At-keywords, hashes, dimensions and CDO/CDC must not manufacture a
    // separate url() token out of the tail of an existing token.
    if(text.startsWith('<!--',at)){at+=4;continue;}
    if(text.startsWith('-->',at)){at+=3;continue;}
    if((c==='@'||c==='#')&&(nameChar(text[at+1])||validEscape(at+1))){at++;name();continue;}
    if(nameChar(c)||validEscape(at)){
      const value=name();
      if(value.toLowerCase()==='url'&&text[at]==='('){
        let start=at+1;while(whitespace(text[start]))start++;
        if(text[start]!=='"'&&text[start]!=="'"){
          at=start;while(at<text.length){const value=text[at];if(value===')'){at++;break;}if(value==='\\')escape();else at++;}
        }
      }
      continue;
    }
    at++;
  }
  return parts?(parts.push(text.slice(last)),parts.join('')):text;
}

// Validate declaration balance in one pass. Literal characters pay only one
// delimiter dispatch; comments enter the token-aware cold path from '/' only.
export function declarationValueSyntax(text) {
  const stack=[];let quote='',variables=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='\\'){if(++i>=text.length)return null;continue;}
    if(quote){if(c===quote)quote='';else if(c==='\n'||c==='\r')return null;continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    switch(c){
      case '/':if(text[i+1]==='*')return declarationBalanceWithoutComments(withoutDeclarationComments(text));break;
      case ';':case '!':if(!stack.length)return null;break;
      case '(':
        if(/(?:^|[^\w-])var$/i.test(text.slice(Math.max(0,i-4),i))){
          if(!/^\s*--[\w-]+\s*(?:,|\))/.test(text.slice(i+1))){
            // Only a failed raw var() prefix needs a cold look-ahead: a
            // comment may separate the identifier from its delimiters.
            if(text.indexOf('/*',i+1)>=0)return declarationBalanceWithoutComments(withoutDeclarationComments(text));
            return null;
          }
          variables=true;
        }
        // fall through: all opening delimiters share the same depth limit.
      case '[':case '{':if(stack.length>=128)return null;stack.push(c);break;
      case ')':if(stack.pop()!=='(')return null;break;
      case ']':if(stack.pop()!=='[')return null;break;
      case '}':if(stack.pop()!=='{')return null;break;
    }
  }
  return quote||stack.length?null:{variables};
}

// The cold mask can preserve literal /* within URL tokens. Validate it with
// the exact pre-change loop so those URL bytes cannot recurse into masking.
// Validate component-value balance before accepting deferred var() syntax.
// Delimiters inside quoted strings are data, not declaration separators.
function declarationBalanceWithoutComments(text) {
  const stack=[];let quote='',variables=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='\\'){if(++i>=text.length)return null;continue;}
    if(quote){if(c===quote)quote='';else if(c==='\n'||c==='\r')return null;continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(!stack.length&&(c===';'||c==='!'))return null;
    if('([{'.includes(c)) {
      const isVar=c==='('&&/(?:^|[^\w-])var$/i.test(text.slice(Math.max(0,i-4),i));
      if(isVar) {
        if(!/^\s*--[\w-]+\s*(?:,|\))/.test(text.slice(i+1)))return null;
        variables=true;
      }
      if(stack.length>=128)return null;
      stack.push(c);
    }else if(')]}'.includes(c)&&stack.pop()!==({')':'(',']':'[','}':'{'})[c])return null;
  }
  return quote||stack.length ? null : {variables};
}
