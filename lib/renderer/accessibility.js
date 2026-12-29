import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {headingLevel} from '../happy-dom/heading-level.js';
import {menuAsList,menuOwner} from '../happy-dom/menu-elements.js';
import {ariaAssociatedElements} from '../happy-dom/aria-element-references.js';
import {resolveReference} from '../happy-dom/shadow-reference-target.js';
import {labelCollectionQuery,isLabelable} from '../happy-dom/label-associations.js';

// Computed semantics for browser clients. Read native nodes and the current
// cascade on demand. Nothing is installed on author globals or in page DOM.
const html='http://www.w3.org/1999/xhtml',svg='http://www.w3.org/2000/svg';
const words=text=>text?.match(/[^\t\n\f\r ]+/g)??[];
const flat=text=>String(text??'').replace(/[\t\n\f\r ]+/g,' ').trim();
const concrete=new Set(words(`
  alert alertdialog application article associationlist associationlistitemkey associationlistitemvalue
  banner blockquote button caption cell checkbox code columnheader combobox comment complementary
  contentinfo definition deletion dialog document emphasis feed figure form generic grid gridcell group
  heading image insertion link list listbox listitem log main mark marquee math menu menubar menuitem
  menuitemcheckbox menuitemradio meter navigation none note option paragraph progressbar radio radiogroup
  region row rowgroup rowheader scrollbar search searchbox sectionfooter sectionheader separator slider
  spinbutton status strong subscript suggestion superscript switch tab table tablist tabpanel term
  textbox time timer toolbar tooltip tree treegrid treeitem
  graphics-document graphics-object graphics-symbol
  doc-abstract doc-acknowledgments doc-afterword doc-appendix doc-backlink doc-biblioentry
  doc-bibliography doc-biblioref doc-chapter doc-colophon doc-conclusion doc-cover doc-credit doc-credits
  doc-dedication doc-endnote doc-endnotes doc-epigraph doc-epilogue doc-errata doc-example doc-footnote
  doc-foreword doc-glossary doc-glossref doc-index doc-introduction doc-noteref doc-notice doc-pagebreak
  doc-pagefooter doc-pageheader doc-pagelist doc-part doc-preface doc-prologue doc-pullquote doc-qna
  doc-subtitle doc-tip doc-toc
`));
const aliases=new Map([['img','image'],['directory','list'],['presentation','none']]);
const globalAria=new Set(words(`atomic braillelabel brailleroledescription busy controls current describedby
  description details disabled dropeffect errormessage flowto grabbed haspopup hidden invalid keyshortcuts
  label labelledby live owns relevant roledescription`).map(value=>'aria-'+value));
const implicit=new Map(Object.entries({
  address:'group',article:'article',blockquote:'blockquote',button:'button',caption:'caption',code:'code',
  datalist:'listbox',dd:'definition',del:'deletion',details:'group',dfn:'term',dialog:'dialog',dir:'list',
  dt:'term',em:'emphasis',fieldset:'group',figure:'figure',hgroup:'group',hr:'separator',html:'document',
  ins:'insertion',li:'listitem',main:'main',mark:'mark',menu:'list',meter:'meter',nav:'navigation',
  ol:'list',optgroup:'group',option:'option',output:'status',p:'paragraph',progress:'progressbar',s:'deletion',
  search:'search',strong:'strong',sub:'subscript',sup:'superscript',table:'table',tbody:'rowgroup',textarea:'textbox',
  tfoot:'rowgroup',thead:'rowgroup',time:'time',tr:'row',ul:'list',
}));
const typeRoles=new Map(Object.entries({
  button:'button',reset:'button',submit:'button',image:'button',radio:'radio',range:'slider',
  number:'spinbutton',hidden:'none',search:'searchbox',email:'textbox',text:'textbox',tel:'textbox',url:'textbox',
}));
const flatParent=el=>el.assignedSlot??el.parentElement??el.parentNode?.host;
const ancestors=function*(el){
  for(let p=flatParent(el);p;p=flatParent(p))yield p;
};
function landmarkAncestor(el,includeMain){
  for(const p of ancestors(el)){
    if(p.namespaceURI===html&&(/^(?:article|aside|nav|section)$/.test(p.localName)||includeMain&&p.localName==='main'))return true;
    const role=words(p.getAttribute('role'))[0]?.toLowerCase();
    if(['article','complementary','navigation','region'].includes(role)||includeMain&&role==='main')return true;
  }
  return false;
}
function conflicts(el){
  if(el.getAttributeNames().some(name=>globalAria.has(name)))return true;
  if(el.disabled||el.type==='hidden'||el.hasAttribute('inert'))return false;
  return el.tabIndex>=0||/^[+-]?\d+/.test(el.getAttribute('tabindex')?.trim()??'')||
    el.hasAttribute('contenteditable')&&el.getAttribute('contenteditable')!=='false';
}
function listOwner(el){
  // A list can own an out-of-tree item via aria-owns. Avoid recursing through
  // author-supplied ownership cycles when checking the required parent role.
  const list=parent=>{
    const role=words(parent.getAttribute('role')?.toLowerCase()).find(r=>aliases.has(r)||concrete.has(r));
    if(role==='list'||role==='directory')return true;
    const native=parent.namespaceURI===html&&implicit.get(parent.localName)==='list';
    return native&&(!role||['none','presentation'].includes(role)&&conflicts(parent));
  };
  if(el.id||el.isConnected){
    for(const parent of el.getRootNode().querySelectorAll('[aria-owns]'))
      if(list(parent)&&ariaAssociatedElements(parent,'aria-owns')?.includes(el))return parent;
  }
  for(const p of ancestors(el)){
    if(list(p))return p;
    if(implicit.get(p.localName)==='list'||p.hasAttribute('role')&&!/^(?:generic|none|presentation)$/i.test(p.role??p.getAttribute('role')))break;
  }
}
function nativeRole(el,named,ariaName){
  const tag=el.localName;
  if(el.namespaceURI===svg){
    if(tag==='a')return el.hasAttribute('href')||el.hasAttributeNS('http://www.w3.org/1999/xlink','href')?'link':'generic';
    if(tag==='svg')return 'graphics-document';
    if(tag==='image')return 'image';
    if(!named()&&!el.hasAttribute('tabindex')&&!el.getAttributeNames().some(name=>globalAria.has(name))&&
      ![...el.children].some(c=>['title','desc'].includes(c.localName)&&flat(c.textContent)))return 'generic';
    if(tag==='g')return 'group';
    if(['path','rect','polygon','polyline','line','ellipse','circle'].includes(tag))return 'graphics-symbol';
    return 'generic';
  }
  if(el.namespaceURI!==html)return tag==='math'?'math':'generic';
  if(/^h[1-6]$/.test(tag))return 'heading';
  if(['td','th','tr','tbody','thead','tfoot','caption'].includes(tag)){
    const table=el.closest('table');
    if(table&&/^(?:none|presentation)$/i.test(table.getAttribute('role')?.trim())&&!conflicts(table))return 'generic';
  }
  switch(tag){
    case 'menulist':case 'menubar':return menuAsList(el)?'list':tag==='menulist'?'menu':'menubar';
    case 'menuitem':case 'menuitemcheckbox':case 'menuitemradio':
      if(!menuAsList(menuOwner(el)))return tag;
      return tag==='menuitem'?'listitem':tag==='menuitemcheckbox'?'checkbox':'radio';
    case 'li':return listOwner(el)?'listitem':'generic';
    case 'iframe':return 'html-iframe';
    case 'a':case 'area':return el.hasAttribute('href')?'link':'generic';
    case 'input':{
      const type=el.type;
      if(type==='checkbox')return el.hasAttribute('switch')?'switch':'checkbox';
      if(['email','search','tel','text','url'].includes(type)&&el.list)return 'combobox';
      return typeRoles.get(type)??'html-input-'+type;
    }
    case 'select':return el.multiple||el.size>1?'listbox':'combobox';
    case 'img':{
      const alt=el.getAttribute('alt');
      if(alt!==null&&!flat(alt)&&!ariaName()&&el.tabIndex<0)return 'none';
      if(!flat(alt)&&!named()&&!flat(el.getAttribute('src'))&&!flat(el.getAttribute('srcset')))return 'generic';
      return 'image';
    }
    case 'summary':return el.parentElement?.localName==='details'&&
      [...el.parentElement.children].find(child=>child.localName==='summary')===el?'button':'generic';
    case 'aside':return !landmarkAncestor(el,false)||named()?'complementary':'generic';
    case 'section':return named()?'region':'generic';
    case 'form':return named()?'form':'generic';
    case 'header':return landmarkAncestor(el,true)?'sectionheader':'banner';
    case 'footer':return landmarkAncestor(el,true)?'sectionfooter':'contentinfo';
    case 'td':{
      const table=el.closest('table');
      return /^(?:grid|treegrid)$/i.test(table?.getAttribute('role')??'')?'gridcell':'cell';
    }
    case 'th':{
      const scope=el.getAttribute('scope')?.toLowerCase();
      if(scope==='row'||scope==='rowgroup')return 'rowheader';
      if(scope==='col'||scope==='colgroup')return 'columnheader';
      return el.parentElement?.querySelector('td')?'rowheader':'columnheader';
    }
  }
  return implicit.get(tag)??'generic';
}

function references(el,defaults){
  const nodes=ariaAssociatedElements(el,'aria-labelledby')??defaults?.(el,'ariaLabelledByElements');
  return nodes?nodes.map(resolveReference).filter(Boolean):[];
}
export function computedRole(el,defaults){
  const attr=(name,key)=>el.getAttribute(name)??defaults?.(el,key);
  const ariaName=()=>!!flat(attr('aria-label','ariaLabel'))||
    references(el,defaults).some(node=>flat(node.textContent)||flat(node.getAttribute('aria-label')));
  const named=()=>ariaName()||!!flat(el.getAttribute('title'));
  for(const word of words(attr('role','role')?.toLowerCase())){
    const role=aliases.get(word)??word;
    if(!concrete.has(role))continue;
    if(role==='none'&&conflicts(el))break;
    if((role==='region'||role==='form')&&!named())continue;
    return role;
  }
  return nativeRole(el,named,ariaName);
}

const fromContent=new Set(words(`button cell checkbox columnheader gridcell heading link menuitem
  menuitemcheckbox menuitemradio option radio row rowheader switch tab tooltip treeitem`));
const prohibited=new Set(words(`caption code deletion emphasis generic insertion mark none paragraph
  presentation strong subscript superscript term time`));
const sectionText=new Map([['fieldset','legend'],['table','caption']]);
const excluded=new Set(['script','style','template','noscript']);
function contents(el){
  if(el.localName==='slot'){
    const assigned=el.assignedNodes?.({flatten:true});
    if(assigned?.length)return assigned;
  }
  return (el[S.shadowRoot]??el).childNodes;
}

function excludedNode(el,style){
  if(el.getAttribute('aria-hidden')?.toLowerCase()==='true'||el.hasAttribute('inert'))return true;
  const css=style(el);
  return css?css.display==='none'||css.visibility==='hidden'||css.visibility==='collapse'||
    css.contentVisibility==='hidden':el.hasAttribute('hidden');
}

export function announcementFor(node,announcement,priority,style){
  const el=node.nodeType===9?node.documentElement:node;
  if(!el)return;
  let lang;
  for(let p=el;p;p=flatParent(p)){
    if(excludedNode(p,style))return;
    lang??=p.getAttribute('lang')??p.getAttributeNS('http://www.w3.org/XML/1998/namespace','lang');
  }
  return {announcement,priority,lang:lang??'',dir:style(el)?.direction==='rtl'?'rtl':'ltr'};
}

// AccName text alternatives. A traversal via labelledby may include an
// explicitly hidden root. Ordinary descendant walks skip hidden content.
export function accessibleName(element,{style=()=>null,defaults,pseudo}={}){
  const stack=new Set();
  const invisible=el=>excludedNode(el,style);
  const hidden=el=>{
    if(invisible(el))return true;
    for(const parent of ancestors(el))if(invisible(parent))return true;
    return false;
  };
  function text(el,descend,referenced,includeHidden){
    if(stack.size>=128||excluded.has(el.localName))return '';
    if(!includeHidden&&(descend?invisible(el):hidden(el)))return '';
    const role=computedRole(el,defaults);
    if(!descend&&!referenced&&(role==='none'||prohibited.has(role)&&el.hasAttribute('role')))return '';
    const selfReference=stack.has(el);
    if(selfReference&&!referenced)return '';
    if(!selfReference)stack.add(el);
    try{
      if(!referenced){
        const refs=references(el,defaults);
        if(refs.length){
          const result=flat([...new Set(refs)].map(node=>text(node,true,true,hidden(node))).join(' '));
          if(result)return result;
        }
      }
      const tag=el.localName;
      if(descend&&!selfReference&&el!==element){
        if(tag==='textarea'||tag==='input'&&['textbox','searchbox','spinbutton'].includes(role))
          return el.value;
        if(tag==='select')return [...el.options].filter(option=>option.selected).map(o=>o.textContent).join(' ');
        if(['slider','spinbutton','progressbar','meter','scrollbar'].includes(role))
          return el.getAttribute('aria-valuetext')??el.getAttribute('aria-valuenow')??el.value??'';
      }
      const label=flat(el.getAttribute('aria-label')??defaults?.(el,'ariaLabel'));
      if(label)return label;
      if(el.namespaceURI===svg){
        const title=[...el.children].find(c=>c.localName==='title');
        if(title&&flat(title.textContent))return title.textContent;
        if(tag==='a'){
          const linkTitle=el.getAttributeNS('http://www.w3.org/1999/xlink','title')??el.getAttribute('xlink:title');
          if(flat(linkTitle))return linkTitle;
        }
      }
      if(isLabelable(el)&&!selfReference){
        const labels=labelCollectionQuery(el)?.()??[];
        const value=flat(labels.filter(node=>!hidden(node)).map(node=>text(node,true,false,false)).join(' '));
        if(value)return value;
      }
      if(tag==='img'||tag==='area'||tag==='input'&&el.type==='image'){
        const alt=el.getAttribute('alt');
        if(flat(alt)||tag==='img'&&alt!==null)return alt;
      }
      if((tag==='optgroup'||tag==='option')&&flat(el.getAttribute('label')))return el.getAttribute('label');
      if(tag==='input'&&['button','submit','reset'].includes(el.type)){
        if(el.hasAttribute('value'))return el.value;
        if(el.type==='submit')return 'Submit';
        if(el.type==='reset')return 'Reset';
      }
      if(sectionText.has(tag)){
        const child=[...el.children].find(c=>c.localName===sectionText.get(tag)&&!hidden(c));
        if(child){
          const name=text(child,true,referenced,includeHidden);
          if(flat(name))return name;
        }
      }
      if(descend||referenced||fromContent.has(role)){
        let value=pseudo?.(el,'before')??'';
        const actions=ariaAssociatedElements(el,'aria-actions')??defaults?.(el,'ariaActionsElements');
        for(const node of contents(el)){
          if(node.nodeType===3){value+=node.data;continue}
          if(node.nodeType!==1||stack.has(node)||excluded.has(node.localName)||actions?.includes(node))continue;
          if(node.localName==='br'){value+=' ';continue}
          const part=text(node,true,referenced,includeHidden);
          if(part==='')continue;
          const display=style(node)?.display??'inline';
          value+=display==='inline'||display==='contents'?part:' '+part+' ';
        }
        value+=pseudo?.(el,'after')??'';
        if(flat(value))return value;
      }
      const title=flat(el.getAttribute('title'));
      if(title)return title;
      if(tag==='img'&&!el.hasAttribute('title')&&!el.hasAttribute('alt')){
        const figure=el.closest('figure');
        const caption=figure&&[...figure.children].find(c=>c.localName==='figcaption');
        if(caption&&[...figure.childNodes].every(node=>node===el||node===caption||
          (node.nodeType===3?!flat(node.data):node.nodeType!==1)))return text(caption,true,referenced,includeHidden);
      }
      if(tag==='textarea'||tag==='input'&&['text','email','tel','search','url','password','number'].includes(el.type))
        return flat(el.getAttribute('placeholder'))||el.getAttribute('aria-placeholder')||'';
      if(tag==='input'&&el.type==='image')return 'Submit Query';
      return '';
    }finally{if(!selfReference)stack.delete(el)}
  }
  return flat(text(element,false,false,false));
}

function toggle(el,kind,allowMixed){
  const state=el.getAttribute('aria-'+kind)?.toLowerCase();
  if(state==='mixed')return allowMixed?'mixed':'false';
  if(state==='true'||state==='false')return state;
}
function properties(el,role){
  const result={};
  if(['checkbox','menuitemcheckbox','radio','menuitemradio','switch'].includes(role)){
    const mixed=role==='checkbox'||role==='menuitemcheckbox';
    result.checked=el.localName==='input'&&['checkbox','radio'].includes(el.type)?
      mixed&&el.indeterminate?'mixed':String(el.checked):toggle(el,'checked',mixed)??'false';
  }
  if(role==='button')result.pressed=toggle(el,'pressed',true);
  if(role==='heading')result.level=Number(el.getAttribute('aria-level'))||headingLevel(el)||2;
  return result;
}

export function createAccessibility(document,options){
  const ids=new WeakMap(),nodes=new Map();
  let next=1;
  function id(el){
    if(!el)return null;
    if(!ids.has(el)){
      const value=String(next++);
      ids.set(el,value);
      nodes.set(value,new WeakRef(el));
    }
    return ids.get(el);
  }
  function resolve(target){
    if(typeof target==='string')return document.querySelector(target);
    if(typeof target?.accessibilityId==='string')return nodes.get(target.accessibilityId)?.deref();
    if(!Array.isArray(target?.path)||target.path.length>256)return;
    let node=document;
    for(const index of target.path){
      if(!Number.isSafeInteger(index)||!node)return;
      node=index===-1?node[S.shadowRoot]:node.children?.[index];
    }
    return node;
  }
  return (target,property)=>{
    const el=resolve(target);
    if(!el?.isConnected||el.nodeType!==1||el.ownerDocument!==document)throw Error('Stale element reference');
    const role=computedRole(el,options.defaults);
    if(property==='role')return role;
    const label=accessibleName(el,options);
    if(property==='label')return label;
    const children=[];
    for(const child of contents(el))if(child.nodeType===1&&!excluded.has(child.localName)&&
      !excludedNode(child,options.style))children.push(id(child));
    return {role,label,accessibilityId:id(el),parent:id(el.assignedSlot??el.parentElement??el.parentNode?.host),
      children,...properties(el,role)};
  };
}
