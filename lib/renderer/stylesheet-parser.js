import {compilePropertyRule} from '../style/property-rule.js';
import {keyframesName} from '../style/animation-values.js';
import {parseDeclarationText} from '../happy-dom/css-text-parser.js';
import {supportsDeclaration} from '../style/computed-style.js';
import {cssEscape,serializeCssString} from '../style/css-escape.js';
import * as symbols from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {pendingOverflowDeclarations,overflowSheetSource} from '../happy-dom/css-overflow.js';
import {pendingBorderDeclarations,borderSheetSource} from '../happy-dom/css-border-pending.js';
import {cssDeclarationRevision} from '../happy-dom/css-declaration-mutations.js';
import {parseCSSComponentValues,stripCSSComments as stripComments} from '../style/css-value-tokens.js';
import {mediaText} from '../style/media-list.js';
import {containerConditions} from '../style/container-queries.js';
import {namespaceDeclaration} from '../happy-dom/selector-namespaces.js';
import {styleSelectorList} from '../happy-dom/stylesheet-selectors.js';
import {splitSelectorList,serializeIdentifierPseudos} from '../style/shadow-parts.js';

// Keep rule boundaries independent of braces/semicolons in CSS strings, URLs,
// comments and escapes. The existing declaration parser still parses properties.
function chunks(source, single = false, declarations = false) {
  const result=[];let start=0,open=-1,depth=0,paren=0,bracket=0,quote='',customBlock=false;
  for(let i=0;i<source.length;i++) {
    const c=source[i];
    if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='/'&&source[i+1]==='*'){const end=source.indexOf('*/',i+2);if(end<0)break;i=end+1;continue;}
    if(c==='(')paren++;else if(c===')')paren=Math.max(0,paren-1);
    if(c==='[')bracket++;else if(c===']')bracket=Math.max(0,bracket-1);
    if(paren||bracket)continue;
    if(c==='{'){
      if(depth++===0){
        open=i;
        customBlock=declarations&&/^\s*--[^:]+:/.test(source.slice(start,i));
      }
    }
    else if(c==='}'&&depth&&--depth===0){
      if(customBlock){open=-1;continue;}
      result.push({prelude:source.slice(start,open).trim(),body:source.slice(open+1,i)});start=i+1;open=-1;}
    else if(c===';'&&!depth){result.push({prelude:source.slice(start,i).trim(),body:null});start=i+1;}
  }
  if(open>=0&&!quote)result.push({prelude:source.slice(start,open).trim(),body:source.slice(open+1)});
  if(!single && open<0 && !quote && start<source.length) {
    const tail=stripComments(source.slice(start)).trim();
    if (declarations||/^@(import|namespace|layer)\b/i.test(tail)) result.push({prelude:tail,body:null});
  }
  if (single && (result.length !== 1 || open < 0 && stripComments(source.slice(start)).trim())) return [];
  return result;
}

// Scope boundaries select elements. Inspect top-level component values so
// combinators and colons in attribute strings or functional pseudos stay local.
function validScopeBound(selector, relative) {
  const tokens=parseCSSComponentValues(selector)?.tokens;
  if(!tokens?.length)return false;
  let branchStart=true, needsCompound=false;
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i], previous=tokens[i-1];
    if(token.kind===','){
      if(branchStart||needsCompound)return false;
      branchStart=true;
      continue;
    }
    if(['>','+','~'].includes(token.kind)){
      if(needsCompound||(branchStart&&!relative))return false;
      needsCompound=true;
    }else{
      if(token.kind==='<' || (token.kind==='function'&&previous?.kind!==':'))return false;
      if(previous?.kind===':' && (token.kind===':' || token.kind==='ident' &&
        ['before','after','first-letter','first-line'].includes(token.value.toLowerCase())))return false;
      needsCompound=false;
    }
    branchStart=false;
  }
  return !branchStart&&!needsCompound;
}

// A scope prelude has at most two parenthesized selector lists. Parentheses
// inside a function or quoted attribute value belong to the selector itself.
function scopeBounds(source) {
  let rest=source.trim();
  function takeBound() {
    if(!rest.startsWith('('))return null;
    let depth=1,quote='';
    for(let i=1;i<rest.length;i++){
      const c=rest[i];
      if(c==='\\'){i++;continue;}
      if(quote){if(c===quote)quote='';continue;}
      if(c==='"'||c==="'"){quote=c;continue;}
      if(c==='(')depth++;
      if(c===')'&&--depth===0){
        const selector=rest.slice(1,i).trim();
        rest=rest.slice(i+1).trimStart();
        return selector;
      }
    }
    return null;
  }
  let start=null,end=null;
  if(rest.startsWith('(')){start=takeBound();if(!start||!validScopeBound(start,false))return null;}
  if(rest){
    // "to(" is a function token, whereas the grammar requires an ident.
    if(!/^to\s+/i.test(rest))return null;
    rest=rest.slice(2).trimStart();
    end=takeBound();
    if(!end||rest||!validScopeBound(end,true))return null;
  }
  return {start,end};
}

export function keyframeSelectorText(source) {
  const selectors = [];
  for (const part of stripComments(source).split(',')) {
    const key = part.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '').toLowerCase();
    if (key === 'from' || key === 'to') {
      selectors.push(key === 'from' ? '0%' : '100%');
      continue;
    }
    const match = /^(?:(entry|exit|cover|contain|entry-crossing|exit-crossing)[\t\n\f\r ]+)?([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)%$/.exec(key);
    if (!match) return null;
    const percentage = Number(match[2]);
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return null;
    selectors.push((match[1] ? match[1] + ' ' : '') + percentage + '%');
  }
  return selectors.join(', ');
}

export function parseKeyframeRule(window, text, sheet, parent) {
  if (!chunks(text, true).length) return null;
  const [frame] = parseCSSOMRules(window, text, sheet, parent);
  return frame?.type === 8 ? frame : null;
}

export function sheetNamespaces(sheet) {
  let namespaces;
  for (const rule of sheet.cssRules) {
    if (rule.type === 10) (namespaces ??= new Map()).set(rule.prefix,rule.namespaceURI || null);
    else if (rule.type !== 3 && rule.type !== 17) break;
  }
  return namespaces;
}

// Only a group inside a style rule accepts runs of declarations. At the
// start of a style block they belong to the rule's own style instead.
function nestingContext(parent){
  for(let rule=parent;rule;rule=rule[symbols.parentRule]){
    if(rule.type===1||rule.type===19)return rule.type;
  }
  return null;
}

function groupedText(prelude,children,initial=''){
  let body=initial?'\n  '+initial:'';
  for(const child of children){
    const serialized=child.cssText;
    if(serialized)body+='\n  '+serialized;
  }
  return prelude+' {'+body+'\n}';
}

function nestedDeclarations(window,text,sheet,parent){
  const style=window.document.createElement('span').style;
  style.cssText=text;
  if(!style.length)return null;
  const initial=cssDeclarationRevision(style);
  return {type:21,style,[symbols.parentStyleSheet]:sheet,[symbols.parentRule]:parent,
    get cssText(){return style.cssText;},
    get renderUsesCSSOM(){return cssDeclarationRevision(style)!==initial;},
    get renderBody(){return this.renderUsesCSSOM?style.cssText:text;}};
}

const nestingToken=/\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|&/g;
function nestedSelector(prelude,namespaces,scope){
  const parts=splitSelectorList(prelude);
  const selectors=[];
  for(const part of parts){
    let source=part.trim(),explicit=false;
    if(!source)return null;
    let check=source.replace(nestingToken,token=>{
      if(token!=='&')return token;
      explicit=true;
      return ':scope';
    });
    if(!explicit&&!scope)source='& '+source;
    if(/^[>~+]/.test(check))check=':scope '+check;
    if(!styleSelectorList(check,namespaces))return null;
    selectors.push(source);
  }
  return selectors.join(', ');
}

export function parseCSSOMRules(window, text, sheet, parent=null, depth=0, namespaces, leading=null) {
  if(depth>128)return [];
  // CSS Syntax preprocessing takes place before tokenizing selectors.
  if(depth===0)text=String(text).toWellFormed().replace(/\r\n?|\f/g,'\n').replaceAll('\0','\ufffd');
  const rules=[];
  let importsAllowed=!parent, namespacesAllowed=!parent;
  const nesting=nestingContext(parent);
  let declarations='';
  function flush(){
    if(!declarations)return;
    if(leading&&!rules.length)leading.text+=declarations;
    else{
      const rule=nestedDeclarations(window,declarations,sheet,parent);
      if(rule)rules.push(rule);
    }
    declarations='';
  }
  for(let {prelude:original,body} of chunks(String(text),false,!!nesting)) {
    let prelude=stripComments(original).trim();
    if(nesting){
      if(body===null&&!prelude.startsWith('@')){
        if(prelude)declarations+=original+';';
        continue;
      }
      flush();
    }
    if(!prelude)continue;
    const at=/^@([\w-]+)\b\s*([\s\S]*)$/.exec(prelude);
    const name=at?.[1].toLowerCase(),condition=at?.[2]??'';
    const type=at ? ({media:4,supports:12,layer:body===null?17:16,'font-face':5,page:6,keyframes:7,'-webkit-keyframes':7,import:3,namespace:10,property:18,scope:19,container:20})[name] : parent?.type===7?8:1;
    if(type===undefined || (body===null && ![3,10,17].includes(type)))continue;
    const raw={type,conditionText:condition,[symbols.parentStyleSheet]:sheet,[symbols.parentRule]:parent};
    if(type===10) {
      if (!namespacesAllowed || body!==null) continue;
      const entry=namespaceDeclaration(prelude);
      if (!entry) continue;
      raw.prefix=entry[0]; raw.namespaceURI=entry[1]??'';
      (namespaces??=new Map()).set(...entry);
      raw.cssText='@namespace '+(raw.prefix?cssEscape(raw.prefix)+' ':'')+'url('+serializeCssString(raw.namespaceURI)+');';
    }else if(type===3) {
      if (!importsAllowed || body!==null || !/^(?:url\(|["'])/i.test(condition)) continue;
      raw.cssText=prelude+';';
    }else if(type===18) {
      const definition=compilePropertyRule(condition,parseDeclarationText(body,true).rules,
        {supports:supportsDeclaration,baseURL:sheet.href??window.document.baseURI});
      if(!definition)continue;
      raw.name=definition.name;raw.syntax=definition.syntaxText;
      raw.inherits=definition.inherits;raw.initialValue=definition.initialSource??null;
      const syntax=serializeCssString(raw.syntax);
      raw.cssText=`@property ${cssEscape(raw.name)} { syntax: ${syntax}; inherits: ${raw.inherits};${raw.initialValue===null?'':` initial-value: ${raw.initialValue};`} }`;
    }else if([4,12,16,7,19,20].includes(type)) {
      if(type===7){
        raw.conditionText=keyframesName(condition);
        if(raw.conditionText===null)continue;
      }
      if(type===20) {
        raw.conditions=containerConditions(condition,true);
        if(!raw.conditions)continue;
        raw.conditionText=raw.conditions.map(({name,query})=>[name,query].filter(Boolean).join(' ')).join(', ');
      }
      if(type===19) {
        const bounds=scopeBounds(condition);
        if(!bounds)continue;
        raw.start=bounds.start;
        raw.end=bounds.end;
      }
      if(type===4)raw.conditionText=mediaText(condition);
      raw.renderPrelude=type===20?'@container '+raw.conditionText:type===4?'@media '+raw.conditionText:prelude;
      raw.cssRules=parseCSSOMRules(window,body,sheet,raw,depth+1,namespaces);
      Object.defineProperty(raw,'cssText',{get:()=>type===19
        ? `@scope${raw.start?' ('+raw.start+')':''}${raw.end?' to ('+raw.end+')':''} {${raw.cssRules.map(r=>'\n  '+r.cssText).join('')}\n}`
        : type===20||type===4||type===12 ? groupedText(raw.renderPrelude,raw.cssRules)
        : `${raw.renderPrelude} { ${raw.cssRules.map(r=>r.cssText).join(' ')} }`});
      Object.defineProperty(raw,'renderText',{get:()=>`${raw.renderPrelude} { ${raw.cssRules.map(renderRuleText).join(' ')} }`});
    }else if([1,5,6,8].includes(type)) {
      if(type===1&&nesting){
        prelude=nestedSelector(prelude,namespaces,nesting===19);
        if(!prelude)continue;
      }else if(type===1 && (prelude.includes('|') || prelude.includes('{') || prelude.includes('}'))){
        if (!styleSelectorList(prelude,namespaces)) continue;
      }else if(type===1){
        const probe=new window.CSSStyleSheet();
        try {
          probe.replaceSync(`${prelude} {}`);
        } catch (error) {
          if (error.name === 'SyntaxError') continue;
          throw error;
        }
        if(probe.cssRules.length!==1||probe.cssRules[0].type!==1)continue;
      }
      if(type===1){
        if(body.includes('{')){
          const own={text:''};
          raw.cssRules=parseCSSOMRules(window,body,sheet,raw,depth+1,namespaces,own);
          if(raw.cssRules.length)body=own.text;
        }else raw.cssRules=[];
      }
      raw[symbols.selectorText]=type===1?serializeIdentifierPseudos(prelude,namespaces):type===8?keyframeSelectorText(prelude):prelude;
      if (raw[symbols.selectorText] === null) continue;
      Object.defineProperty(raw,'selectorText',{get:()=>raw[symbols.selectorText]});
      // Rendering uses the original declaration block until a CSSOM write.
      // Large constructed sheets often never expose even one rule's style.
      let style, initialRevision;
      Object.defineProperty(raw,'style',{get(){
        if (!style) {
          const declaration=window.document.createElement('span').style;
          declaration.cssText=body;
          initialRevision=cssDeclarationRevision(declaration);
          style=declaration;
        }
        return style;
      }});
      Object.defineProperty(raw,'cssText',{get:()=>{
        const selector=raw[symbols.selectorText],text=raw.style.cssText;
        if(raw.cssRules?.length)return groupedText(selector,raw.cssRules,text);
        return selector+' { '+(text?text+' ':'')+'}';
      }});
      // Preserve declarations the renderer understands but the DOM parser does not.
      Object.defineProperty(raw,'renderUsesCSSOM',{get:()=>!!style&&cssDeclarationRevision(style)!==initialRevision});
      Object.defineProperty(raw,'renderBody',{get:()=>raw.renderUsesCSSOM?raw.style.cssText:body});
      Object.defineProperty(raw,'renderText',{get:()=>`${raw[symbols.selectorText]} { ${raw.renderBody} }`});
    }else {
      Object.defineProperty(raw,'cssText',{get:()=>body===null?`${prelude};`:`${prelude} { ${body} }`});
    }
    if (type!==3 && type!==17) importsAllowed=false;
    if (type!==3 && type!==10 && type!==17) namespacesAllowed=false;
    rules.push(raw);
  }
  if(nesting)flush();
  return rules;
}

export function renderRuleText(rule) { return rule.renderText ?? rule.cssText; }

/** Preserve non-serializable pending declarations in changed CSSOM rules. */
export function renderStyleSheet(rules) {
  let text='';const snapshots=new Map(),borderSnapshots=new Map();
  const append=value=>{text+=stripComments(value);};
  function write(rule) {
    if(rule.renderPrelude!==undefined) {
      append(`${rule.renderPrelude} {`);for(const child of rule.cssRules)write(child);append('}');
    }else if(rule.renderBody!==undefined) {
      if(rule.type!==21)append(`${rule[symbols.selectorText]} {`);
      // An untouched block still has its original tokens. Only CSSOM
      // serialization can lose the pending longhands we need to restore.
      if(rule.renderUsesCSSOM) {
        const snapshot=pendingOverflowDeclarations(rule.style);if(snapshot)snapshots.set(text.length,snapshot);
        const border=pendingBorderDeclarations(rule.style);if(border)borderSnapshots.set(text.length,border);
      }
      append(rule.renderBody);
      if(rule.cssRules?.length){
        if(rule.renderBody&&!/;\s*$/.test(rule.renderBody))append(';');
        for(const child of rule.cssRules)write(child);
      }
      if(rule.type!==21)append('}');
    }else append(renderRuleText(rule));
    append('\n');
  }
  for(const rule of rules)write(rule);
  return borderSheetSource(overflowSheetSource(text,snapshots),borderSnapshots);
}
