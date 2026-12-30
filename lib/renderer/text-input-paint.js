import {inputRange} from './text-input.js';
import { actuallyDisabled } from '../happy-dom/form-disabled.js';
import { computeElementStyle } from '../style/computed-style.js';
import { caretColorForPaint } from '../style/border-values.js';
export const inputPresentation = new WeakMap();
export const inputOwner = new WeakMap();
export const defaultSelectionColors = Object.freeze({color:'rgba(255, 255, 255, 1)',backgroundColor:'rgba(56, 116, 242, 1)'});
const selectedColors = new WeakMap();

export function inputSelectionStyleChanged(element, styleEngine) {
  const previous=selectedColors.get(element);
  if (!previous) return false;
  const next=styleEngine.selectionColors(element)??defaultSelectionColors;
  return previous.color!==next.color || previous.backgroundColor!==next.backgroundColor;
}

const spans = new WeakMap();
const carets = new WeakMap();
const caretStyles = new WeakMap();
let caretSegments;

// Keep all shapes in the synthetic border so a blink still removes just
// that border. An equal negative margin preserves the inline advance.
function wideCaret(shape, text, at, style, height, color, measureText) {
  const next=text[at];
  let glyph='0';
  if (next && next!=='\n' && next!=='\r') {
    caretSegments??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
    glyph=caretSegments.segment(text).containing(at).segment;
  }
  const width=Math.max(1,measureText?.(glyph,style) || height/2);
  if (shape==='underscore') return `width:${width}px;height:${Math.max(0,height-1)}px;border-bottom:1px solid ${color};margin-right:-${width}px`;
  // A block can have the same currentcolor as the following text.
  // Blend it with the background to keep that character legible.
  return `width:0;height:${height}px;border-left:${width}px solid ${color};margin-right:-${width}px;opacity:0.48`;
}
export const inputCaretNode = element => carets.get(element);

// Form controls share native selection and caret presentation across frontends.
export function textInputSelection(element, text, style, make, styleEngine, controlStyle = style, measureText = null) {
  const options=inputPresentation.get(element)||{};
  const focused=element.ownerDocument.activeElement===element;
  const {text:value,start:fromIndex,end:toIndex,direction}=inputRange(element);
  const position=at=>element.type==='password'?[...value.slice(0,at)].length:at;
  const start=position(fromIndex),end=position(toIndex);
  const selected=(focused||options.persistent)&&end>start;
  const caretAt = (at, selected=false) => {
    let span=carets.get(element);
    if(!span){span=element.ownerDocument.createElement('span');carets.set(element,span);inputOwner.set(span,element);}
    const height=options.height||parseFloat(style.fontSize)||16;
    // A placeholder's gray text doesn't replace the control's currentcolor.
    const color=options.color||caretColorForPaint(controlStyle);
    const on=!selected&&options.visible!==false;
    const shape=controlStyle.inheritedKeywords?.caretShape;
    const ink=on?color:'transparent';
    const geometry=shape==='block'||shape==='underscore'
      ? wideCaret(shape,value?text:'',at,style,height,ink,measureText)
      : `width:0;height:${height}px;border-left:1px solid ${ink};margin-right:-1px`;
    const cssText=`display:inline-block;${geometry};vertical-align:text-bottom;pointer-events:none`;
    let previous = caretStyles.get(span);
    if (!previous || previous.parent !== style || previous.cssText !== cssText) {
      span.style.cssText = cssText;
      previous = {parent:style, cssText, computed:computeElementStyle(span,style)};
      caretStyles.set(span,previous);
    }
    return make('caret','inline-block',{tagName:'SPAN',style:previous.computed,children:Object.freeze([])},span);
  };
  if (!selected) {
    selectedColors.delete(element);
    if(!focused||actuallyDisabled(element)||options.visible===false)return null;
    const node=(part,text)=>make(part,'text',{text,style,valueStart:part==='after'?start:0,pseudo:'value',children:Object.freeze([])},element);
    return [node('before',text.slice(0,start)),caretAt(start),node('after',text.slice(start))];
  }
  const colors=styleEngine?.selectionColors?.(element)??defaultSelectionColors;
  selectedColors.set(element,colors);
  const background=options.background||colors.backgroundColor, color=options.selectedColor||colors.color;
  const from = Math.max(0, Math.min(text.length, start)),
    to = Math.max(from, Math.min(text.length, end));
  if (from === to) return null;
  const textNode = (part, text, textStyle = style, domNode = element) => make(part, 'text', {
    text, style: textStyle, valueStart:part==='selected'?from:part==='after'?to:0, pseudo: 'value', children: Object.freeze([]),
  }, domNode);
  let span = spans.get(element);
  if (!span) { span = element.ownerDocument.createElement('span'); spans.set(element, span); inputOwner.set(span,element); }
  span.style.pointerEvents = 'none';
  span.style.backgroundColor = background;
  span.style.color = color;
  const selectedStyle = computeElementStyle(span, style);
  const children = [];
  if (from) children.push(textNode('before', text.slice(0, from)));
  if(focused&&direction==='backward')children.push(caretAt(from,true));
  children.push(make('selection', 'inline', {
    tagName: 'SPAN', style: selectedStyle,
    children: Object.freeze([textNode('selected', text.slice(from, to), selectedStyle, span)]),
  }, span));
  if(focused&&direction!=='backward')children.push(caretAt(to,true));
  if (to < text.length) children.push(textNode('after', text.slice(to)));
  return children;
}
