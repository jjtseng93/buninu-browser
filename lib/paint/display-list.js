import {imageChoices} from '../style/image-functions.js';
import {topLayer} from '../renderer/popovers.js';
import {blendModes} from '../style/blend-modes.js';
import {computedFilterOperations} from '../style/color-filter.js';
import {containsLayoutOrPaint} from '../style/will-change.js';
import {imageSnapshot} from '../renderer/animated-image.js';
import {svgImageInstances} from '../render-tree/svg.js';
import {rotationMatrix3D,multiplyRotation3D} from '../style/transform.js';
import {transformLength,resolveAffine,parallelPlane,multiplyTransform as composeTransforms} from '../style/transform.js';
/**
 * Converts layout output into an immutable, serializable display list.
 *
 * Paint order follows CSS 2 Appendix E for in-flow, non-positioned content:
 * block and inline box decorations in tree order (outer box-shadow,
 * background color, gradient layers bottom-up, per-side borders), then inline content
 * (text and replaced images). `background-clip: text` moves an element's
 * gradient onto its text instead of its box. Positioned boxes form paint
 * layers painted after in-flow content in (z-index, tree order); negative
 * z-index layers paint beneath it.
 *
 * Coordinates are document CSS pixels; scrolling, device scale, and culling
 * belong to the rasterizer. The optional device scale only accounts for
 * raster rounding when conservatively bounding shadow pixels.
 *
 * Image resources are referenced by index into the non-enumerable `images`
 * array so `JSON.stringify(displayList)` stays a plain debug/reftest dump.
 */
import { backgroundLayers, gradientLayers, isGradient, resolveGradient, splitTopLevel } from "./gradient.js";
import {paintInput} from './input.js';
import { insetRadii, mapRadii, resolveCornerRadii as cornerRadii, scaleRadii } from "./rounded-rect.js";
import {resolveLength, reversedOverflowAxis, textSpacing} from '../layout/text-layout.js';

const TRANSPARENT = "rgba(0, 0, 0, 0)";
const CSS_URL = /^url\(\s*(["']?)(.*?)\1\s*\)$/is;
const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(px|%|em|rem)?$/;
const FONT_STYLE_FIELDS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch"];
const textFonts = new WeakMap();

// Layers commonly keep the same CSS gradient and positioning area while an
// unrelated control repaints. Keep one resolved tile per source and style.
const resolvedGradients = new WeakMap();
function paintGradient(source, rect, style, rootFontSize) {
  let layers = resolvedGradients.get(style);
  const old = layers?.get(source);
  const {x,y,width,height} = rect;
  if (old && old.x === x && old.y === y && old.width === width && old.height === height &&
      old.fontSize === style.fontSize && old.rootFontSize === rootFontSize) return old.gradient;
  const gradient = resolveGradient(source, rect, style.fontSize, rootFontSize, style);
  if (Object.isFrozen(style)) {
    if (!layers) resolvedGradients.set(style,layers = new Map());
    layers.set(source,{x,y,width,height,fontSize:style.fontSize,rootFontSize,gradient});
  }
  return gradient;
}

function hiddenVisibility(style) {
  return style?.visibility === 'hidden' || style?.visibility === 'collapse';
}

function fittedPictureRect(box, resource, style, defaultFit) {
  const fit=style?.objectFit ?? defaultFit, position=style?.objectPosition;
  if (fit==='fill' && !position || !(resource?.width>0 && resource.height>0)) return box;
  let {width,height}=box;
  if (fit!=='fill') {
    const sx=box.width/resource.width, sy=box.height/resource.height;
    let scale=fit==='cover'||fit==='cover scale-down' ? Math.max(sx,sy) : Math.min(sx,sy);
    if (fit==='none') scale=1;
    if (fit==='scale-down'||fit==='cover scale-down') scale=Math.min(1,scale);
    width=resource.width*scale;
    height=resource.height*scale;
  }
  // Percentages resolve against the remaining space, negative for cropping.
  const dx=box.width-width, dy=box.height-height;
  const x=position ? resolveLength(position[0],dx) : dx/2;
  const y=position ? resolveLength(position[1],dy) : dy/2;
  return !x&&!y&&!dx&&!dy ? box : {x:box.x+x,y:box.y+y,width,height};
}

/** Computed styles are immutable and often paint many runs in successive lists. */
function textFont(style) {
  const cached = style && textFonts.get(style);
  // External styles can omit this field or supply it through an accessor.
  const letterSpacing = textSpacing(style?.letterSpacing,style?.fontSize) || undefined;
  const wordSpacing = textSpacing(style?.wordSpacing,style?.fontSize) || undefined;
  if (cached && cached.letterSpacing === letterSpacing && cached.wordSpacing === wordSpacing) return cached;
  const font = {
    family: style?.fontFamily ?? ["sans-serif"],
    size: style?.fontSize ?? 16,
    weight: style?.fontWeight ?? 400,
    style: style?.fontStyle ?? "normal",
    stretch: style?.fontStretch ?? 100,
  };
  if (letterSpacing !== undefined) font.letterSpacing = letterSpacing;
  if (wordSpacing !== undefined) font.wordSpacing = wordSpacing;
  if (style?.fontOptions)font.options=style.fontOptions;
  // A frozen wrapper can still expose mutable inherited fields or accessors.
  // Only ordinary frozen data properties qualify; external mutable layout
  // styles keep the original per-run descriptor and final deep-freeze path.
  if (style && Object.isFrozen(style) && Object.isFrozen(font.family)
    && FONT_STYLE_FIELDS.every(name => Object.hasOwn(Object.getOwnPropertyDescriptor(style, name) ?? {}, "value"))) {
    deepFreeze(font);
    textFonts.set(style, font);
  }
  return font;
}

/**
 * @param layout the layout result
 * @param tree the render tree it was laid out from; without it, visibility,
 *   opacity and overflow clipping of ancestors are not applied.
 */
/**
 * @param backgroundResource(url) the decoded image a background url() names,
 *   or null while it has not arrived (it paints nothing until then)
 */
export function buildDisplayList(layout, tree = null, resources = null, backgroundResource = null, scrollOffsetOf = null, deviceScaleFactor = 1, hiddenCaret = null, viewport = null, selectionActive = false, trackTextPaint = false) {
  let omittedSelectionText = false;
  const rasterScale = Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0 ? deviceScaleFactor : 1;
  const items = [];
  const images = [];
  // Every box and run in paint order, painted or not: what a point hits (see hitTarget).
  const hits = [];
  let hiddenValueRuns;
  // How far each scroll container's content reaches (its scrollable overflow),
  // unscrolled: all of it, and the in-flow part, which alone gets the end
  // padding (CSS Overflow 3 §2.2); absolutely positioned boxes count as they are.
  const scrollers = new Map();
  const reach = (effect, rect) => {
    // Content of a nested scroll container counts for that one only.
    const id = effect.scrollers?.[0];
    if (id == null) return;
    const extent = scrollers.get(id) ?? emptyScrollExtent();
    extendScrollExtent(extent, rect.x, rect.y, rect.x + rect.width, rect.y + rect.height, effect.outOfFlow);
    scrollers.set(id, extent);
  };
  const effects = paintEffects(layout, tree, scrollOffsetOf, backgroundResource, images, viewport, rasterScale);
  // Text styled with background-clip:text takes its gradient from the owning box.
  const textGradients = new Map();
  for (const box of layout.boxes) {
    const style = box.style;
    if (style?.backgroundClip !== "text" || textGradients.has(style)) continue;
    const gradient = gradientLayers(style.backgroundImage)
      .map((source) => paintGradient(source, box, style, tree?.rootFontSize))
      .filter(Boolean)
      .at(-1);
    if (gradient) textGradients.set(style, gradient);
  }

  // Layers are identified by their creation order; the root layer is order 0.
  // Stacking contexts form a tree (CSS 2 Appendix E): own background, then
  // negative-z children, in-flow content, and z >= 0 children (auto counts
  // as 0), with each child group sorted by z then tree order.
  const layers = new Map([[0, { z: 0, order: 0, context: true, parent: null }]]);
  const boxesByLayer = new Map();
  const fragmentsByLayer = new Map();
  const add = (map, entry) => {
    const order = entry.layer?.order ?? 0;
    if (entry.layer) layers.set(order, entry.layer);
    let list = map.get(order);
    if (!list) map.set(order, list = []);
    list.push(entry);
  };
  for (const box of layout.boxes) add(boxesByLayer, box);
  for (const fragment of layout.fragments) add(fragmentsByLayer, fragment);
  const children = new Map();
  for (const layer of layers.values()) {
    if (layer.order === 0) continue;
    const parent = layer.parent?.order ?? 0;
    let list = children.get(parent);
    if (!list) children.set(parent, list = []);
    list.push(layer);
  }
  const paintOutlines = layer => {
    for (const box of boxesByLayer.get(layer.order) ?? []) {
      const style = box.style, width = style?.outlineWidth ?? 0;
      if (!(width > 0) || !style?.outlineStyle || ['none','hidden'].includes(style.outlineStyle)) continue;
      const effect = effects(box.nodeId, 'box');
      if (!effect || effect.hidden || effect.opacity <= 0) continue;
      const offset = style.outlineOffset==='inset'?-width:style.outlineOffset??0;
      // CSS UI 4 clamps the outside of each dimension to two line widths.
      const growX=Math.max(offset+width,width-box.width/2),growY=Math.max(offset+width,width-box.height/2);
      const rect = {x:box.x-growX,y:box.y-growY,width:box.width+2*growX,height:box.height+2*growY};
      const start = items.length;
      items.push({op:'border',nodeId:box.nodeId,rect,bounds:rect,radii:cornerRadii(style,rect),
        widths:[width,width,width,width], colors:Array(4).fill(style.outlineColor==='auto'?style.color:style.outlineColor??style.color),
        styles:Array(4).fill(style.outlineStyle === 'auto' ? 'solid' : style.outlineStyle)});
      applyEffect(items,start,effect,rasterScale);
    }
  };
  const paintLayerContent = (layer, skipOwner = false) => {
    for (const box of boxesByLayer.get(layer.order) ?? []) if (!skipOwner || box.nodeId !== layer.nodeId) paintBox(box);
    for (const fragment of fragmentsByLayer.get(layer.order) ?? []) paintFragment(fragment);
  };
  // Absolute layout is deferred until its containing block's dimensions are
  // known. Its allocation order is therefore not CSS tree/paint order.
  let treeOrder;
  function layerTreeOrder(layer) {
    if (!tree?.root) return layer.order;
    if (!treeOrder) {
      treeOrder = new Map();
      const visit = node => {
        treeOrder.set(node.id, treeOrder.size);
        let list = node.children;
        if (!list?.length) return;
        const display = node.style?.display;
        if ((display==='flex' || display==='inline-flex' || display==='grid' || display==='inline-grid')
            && list.some(child=>child.style?.order)) {
          list = list.toSorted((a,b)=>(a.style?.order??0)-(b.style?.order??0));
        }
        for (const child of list) visit(child);
      };
      visit(tree.root);
    }
    return treeOrder.get(layer.nodeId) ?? layer.order;
  }
  const modals=topLayer(tree?.root?.domNode?.ownerDocument);
  const modalOrder=layer=>{
    const node=tree?.nodesById.get(layer.nodeId);
    return modals.indexOf(node?.picker ?? node?.domNode);
  };
  const paintContext = (context) => {
    const members = (children.get(context.order) ?? []).sort((left, right) => (modals.length && modalOrder(left)-modalOrder(right)) || left.z - right.z || layerTreeOrder(left) - layerTreeOrder(right));
    // A context's own background lies below its negative-z descendants.
    const backdrop = modals.length && tree.nodesById.get(context.nodeId)?.style?.backdrop;
    if (backdrop && backdrop.display !== 'none' && !hiddenVisibility(backdrop) && layout.viewport) {
      const rect = layout.viewport;
      if (backdrop.backgroundColor !== TRANSPARENT && backdrop.opacity > 0) {
        items.push({op:'fillRect',nodeId:context.nodeId,rect,bounds:rect,color:backdrop.backgroundColor,
          opacity:backdrop.opacity,fixed:true,radii:{x:0,y:0}});
      }
      if (backdrop.pointerEvents !== 'none') hits.push({nodeId:context.nodeId,rect,fixed:true,backdrop:true});
    }
    const ownBackground = context.nodeId != null;
    if (ownBackground) for (const box of boxesByLayer.get(context.order) ?? []) if (box.nodeId === context.nodeId) paintBox(box);
    for (const layer of members) if (layer.z < 0 && (!modals.length || modalOrder(layer)<0)) paintMember(layer);
    paintLayerContent(context, ownBackground);
    for (const layer of members) if (layer.z >= 0 || (modals.length && modalOrder(layer)>=0)) paintMember(layer);
    paintOutlines(context);
  };
  const paintMember = (layer) => { if (layer.context) paintContext(layer); else { paintLayerContent(layer); paintOutlines(layer); } };
  paintContext(layers.get(0));

  function drawBackgroundLayer(box,rect,anchor,layer,index,clip,backgroundBlend,density=1) {
    const style=box.style;
    layer=asPaintImage(layer);
    if (isGradient(layer)) {
      const placed = backgroundTile(style, anchor, index, null);
      if (!placed) return;
      const tile = placed.tile;
      const gradient = paintGradient(layer, tile, style, tree?.rootFontSize);
      const tiled = tile.x !== rect.x || tile.y !== rect.y || tile.width !== rect.width || tile.height !== rect.height;
      if (gradient) items.push({ op: "fillRect", nodeId: box.nodeId, ...clip, gradient, backgroundBlend, ...(tiled ? placed : {}), bounds: intersectRects(clip.rect, placed.bounds) });
      return;
    }
    const url = CSS_URL.exec(layer)?.[2];
    const resource = url && backgroundResource?.(url);
    if (!resource?.image) return;
    const placed = backgroundTile(style, anchor, index, resource, density);
    if (!placed) return;
    const paintRect = intersectRects(clip.rect, placed.bounds);
    images.push(imageSnapshot(resource));
    items.push({ op: "drawBackgroundImage", imageRendering:style.imageRendering, nodeId: box.nodeId, image: images.length - 1, ...clip, backgroundBlend, ...placed, paintRect, bounds: paintRect });
  }

  function paintBox(box, cell = null) {
    const style = box.style;
    if (!style) return;
    if (box.tableCells && !cell) {
      // Paint rows and columns in layer order, clipped to their cells.
      // Resolve the boxes at paint time so translations and paint-only
      // style updates never leave stale geometry or colors behind.
      if ((!style.backgroundColor || style.backgroundColor === TRANSPARENT)
        && (!style.backgroundImage || style.backgroundImage === 'none')) return;
      const cells = firstBlockBoxes(layout.boxes);
      for (const id of box.tableCells) {
        const target = cells.get(id);
        if (target) paintBox(box, target);
      }
      return;
    }
    const effect = effects(box.nodeId, "box");
    if (!effect) return;
    const start = items.length;
    const area = cell ?? box;
    const rect = { x: area.x, y: area.y, width: area.width, height: area.height };
    // Invisible boxes still contribute to scrollable layout overflow.
    reach(effect, rect);
    if (effect.hidden) return;
    const cut=box.cut&&style.localKeywords?.boxDecorationBreak!=='clone'?box.cut:0;
    const radii = cornerRadii(style, rect,cut);
    if (!cell) hits.push({
      nodeId: box.nodeId, localRect:rect, transform:effect.transform, rect: effect.transform ? transformRect(effect.transform, rect) : rect, clipRect: effect.clipRect, roundedClips: effect.roundedClips, fixed: effect.fixed,
      transparent: effect.opacity <= 0, radii: radii.x && radii.y ? radii : null,
    });
    if (effect.opacity <= 0) return;
    const widths = style.borderWidths;
    const visibleBorder = !cell && widths?.some((width, index) => width > 0 && style.borderColors[index] !== TRANSPARENT);
    const hasImage = style.backgroundImage && style.backgroundImage !== 'none';
    const hasColor = style.backgroundColor && style.backgroundColor !== TRANSPARENT;
    const node=style.appearance==="auto" ? tree?.nodesById.get(box.nodeId) : null;
    const input=node?.tagName==="INPUT" && !node.pseudo ? node.domNode : null;
    if (!input && !visibleBorder && !hasImage && !hasColor && !style.boxShadow?.length &&
        (!style.backdropFilter || style.backdropFilter === 'none')) return;
    for (const shadow of cell ? [] : style.boxShadow ?? []) {
      if (shadow.inset || shadow.color === TRANSPARENT) continue;
      const shadowRect = {
        x: rect.x + shadow.x - shadow.spread,
        y: rect.y + shadow.y - shadow.spread,
        width: rect.width + shadow.spread * 2,
        height: rect.height + shadow.spread * 2,
      };
      // Negative spread can shrink the casting shape away. Such a shadow has
      // no pixels, and must not leave inverted bounds in culling/damage code.
      if (!(shadowRect.width > 0 && shadowRect.height > 0)) continue;
      items.push({
        op: "drawShadow",
        nodeId: box.nodeId,
        rect: shadowRect,
        radii: mapRadii(radii, (x, y) => x > 0 || y > 0
          ? [Math.max(0, x + shadow.spread), Math.max(0, y + shadow.spread)] : [x, y]),
        blur: shadow.blur,
        color: shadow.color,
        // The shadow is clipped out of the casting box's own border box.
        clip: rect,
        clipRadii: radii,
        bounds: shadowBounds(shadowRect, shadow.blur, rasterScale),
      });
    }
    if (!cell && style.backdropFilter && style.backdropFilter !== "none") {
      items.push({op: "backdropFilter", nodeId: box.nodeId, rect, radii, bounds: rect,
        operations: computedFilterOperations(style.backdropFilter)});
    }
    const backgroundStart = items.length;
    let isolateBackground = false, mixes;
    if (style.backgroundClip !== "text") {
      const layers = hasImage ? backgroundLayers(style.backgroundImage) : [];
      const clips = style.backgroundClip && style.backgroundClip !== 'border-box' ? style.backgroundClip.split(', ') : null;
      const borderBox = {rect, radii};
      const clipFor = index => {
        const clip = clips?.[index % clips.length];
        if (clip === 'text') return null;
        return clip === 'content-box' || clip === 'padding-box' ? backgroundBox(style, rect, radii, clip) : borderBox;
      };
      if (style.backgroundColor && style.backgroundColor !== TRANSPARENT) {
        const clip = clipFor(Math.max(0, layers.length - 1));
        if (clip) items.push({op:"fillRect", nodeId:box.nodeId, ...clip, color:style.backgroundColor, bounds:clip.rect});
      }
      const modes = layers.length && style.backgroundBlendMode !== 'normal'
        ? style.backgroundBlendMode?.split(', ') : undefined;
      for (let index = layers.length - 1; index >= 0; index--) {
        const clip = clipFor(index);
        if (!clip) continue;
        const layer = layers[index];
        const backgroundBlend = modes && blendModes.get(modes[index % modes.length]);
        if (backgroundBlend) isolateBackground = true;
        const choices=imageChoices(layer,rasterScale);
        if(!choices){
          drawBackgroundLayer(box,rect,cell ? box : rect,layer,index,clip,backgroundBlend);
          continue;
        }
        let group;
        for(const {source,weight,density} of choices){
          const before=items.length;
          drawBackgroundLayer(box,rect,cell ? box : rect,source,index,clip,weight<1?undefined:backgroundBlend,density);
          if(items.length===before||weight===1)continue;
          // Add premultiplied contributions in a transparent layer. Painting
          // with source-over twice would attenuate the first image again.
          group??={id:'crossfade:'+box.nodeId+':'+index,operations:[],isolated:true,opacity:1,blend:backgroundBlend};
          const part={id:group.id+':'+before,operations:[],blend:'Plus',opacity:weight};
          (mixes??=[]).push({item:items[before],group,part});
        }
      }
    }
    const backgroundEnd = items.length;
    if(input)paintInput(input,style,rect,box.nodeId,items);
    if (visibleBorder && (!hiddenCaret || tree?.nodesById.get(box.nodeId)?.domNode !== hiddenCaret)) {
      items.push({
        op: "border",
        nodeId: box.nodeId,
        rect,
        radii,
        widths: cut?widths.map((v,i)=>cut&(1<<i)?0:v):[...widths],
        colors: [...style.borderColors],
        styles: [...style.borderStyles],
        bounds: rect,
      });
    }
    applyEffect(items, start, effect, rasterScale);
    if (isolateBackground) {
      const group = {id:'background:' + box.nodeId, operations:[], isolated:true, opacity:1};
      for (let i=backgroundStart; i<backgroundEnd; i++) {
        items[i].filters = [...(items[i].filters ?? []), group];
      }
    }
    if(mixes)for(const {item,group,part} of mixes)
      item.filters=[...(item.filters??[]),group,part];
  }

  function paintFragment(fragment) {
    for (const run of fragment.runs) {
      if (run.type === "atomic") continue;
      const effect = effects(run.nodeId, run.type === "image" ? "box" : "text");
      if (!effect) continue;
      const start = items.length;
      const hitRect = {
        x: run.x,
        y: run.type === "image" || run.vertical ? run.y ?? fragment.y : fragment.y,
        width: run.width,
        height: run.type === "image" || run.vertical ? run.height : fragment.height,
      };
      reach(effect, hitRect);
      if (effect.hidden) {
        // Value ranges need the layout of visibility:hidden controls without
        // making them candidates for hit testing or drawing.
        if (run.type !== 'image' && tree?.nodesById.get(run.nodeId)?.pseudo === 'value') {
          (hiddenValueRuns ??= []).push({nodeId:run.nodeId, localRect:hitRect,
            transform:effect.transform, fixed:effect.fixed, textRun:run});
        }
        continue;
      }
      hits.push({
        nodeId: run.nodeId, localRect:hitRect, transform:effect.transform,
        rect: effect.transform ? transformRect(effect.transform, hitRect) : hitRect,
        clipRect: effect.clipRect, roundedClips: effect.roundedClips,
        fixed: effect.fixed,
        transparent: effect.opacity <= 0,
        // Preserve text geometry for form-control caret hit testing, including
        // whitespace runs which intentionally have no painted glyphs.
        ...(run.type !== 'image'?{textRun:run,transform:effect.transform}:{}),
      });
      if (effect.opacity <= 0) continue;
      if (run.mathScaleY) {
        // MathML stretches the glyph in its own coordinates, before any
        // enclosing CSS transforms. Hits already use the stretched bounds.
        const scale = {a:1,b:0,c:0,d:run.mathScaleY,e:0,f:run.y * (1 - run.mathScaleY)};
        paintRun({y:fragment.y,height:fragment.height/run.mathScaleY}, run);
        const transform = effect.transform ? composeTransforms(effect.transform, scale) : scale;
        applyEffect(items, start, { ...effect, transform }, rasterScale);
        continue;
      }
      if (run.sideways) {
        // Paint the shaped text in its horizontal coordinate space. Rotate
        // before the ancestor transforms. Hits already use physical bounds.
        const turn = {a:0,b:1,c:-1,d:0,e:run.x + run.width,f:run.y};
        paintRun({ y:0, height:run.width }, { ...run, x:0, y:run.textOffset, width:run.height });
        const transform = effect.transform ? composeTransforms(effect.transform, turn) : turn;
        applyEffect(items, start, { ...effect, transform }, rasterScale);
        continue;
      }
      if (run.vertical) {
        const size = run.style?.fontSize ?? 16;
        paintRun(run, { ...run, x:run.x + (run.width - size) / 2, width:size });
      } else paintRun(fragment, run);
      applyEffect(items, start, effect, rasterScale);
    }
  }

  function paintRun(fragment, run) {
    {
      const y = run.y ?? fragment.y;
      if (run.type === "image" && run.svg) {
        const rect = { x: run.x, y, width: run.width, height: run.height };
        if (run.svg.shapes.length) {
          const item={op:'drawSvg',nodeId:run.nodeId,rect,svg:run.svg,bounds:rect};
          const embedded=svgImageInstances(run.svg);
          if(embedded)item.svgImages=Object.freeze(embedded.map(({resource})=>images.push(imageSnapshot(resource))-1));
          items.push(item);
        }
        return;
      }
      if (run.type === "image") {
        const node = tree?.nodesById.get(run.nodeId);
        if (node?.generatedImage && isGradient(node.style.contentImage)) {
          const rect = {x:run.x, y, width:run.width, height:run.height};
          const gradient = paintGradient(node.style.contentImage,rect,node.style,tree.rootFontSize);
          if (gradient) items.push({op:'fillRect', nodeId:run.nodeId, rect, gradient,
            radii:cornerRadii(node.style,rect), bounds:rect});
          return;
        }
        const currentResource = resources && node && !node.generatedImage
          ? resources.get(node.domNode) ?? run.resource
          : run.resource;
        if (run.video || run.audio) {
          const rect = { x: run.x, y, width: run.width, height: run.height };
          images.push(imageSnapshot(currentResource));
          const controls = Boolean(tree?.nodesById.get(run.nodeId)?.domNode?.hasAttribute("controls"));
          const pictureRect = run.video ? fittedPictureRect(rect, currentResource?.poster ?? currentResource, run.style, 'contain') : rect;
          items.push({ ...(pictureRect !== rect && {pictureRect}), op: run.video ? "drawVideo" : "drawAudio", nodeId: run.nodeId, image: images.length - 1, rect, bounds: rect, controls });
          return;
        }
        if (!currentResource?.image) return;
        const rect = { x: run.x, y, width: run.width, height: run.height };
        const pictureRect=fittedPictureRect(rect,currentResource,run.style,'fill');
        images.push(imageSnapshot(currentResource));
        items.push({
          ...(pictureRect !== rect && {pictureRect}),
          op: "drawImage", canvas:!node?.generatedImage && node?.domNode?.tagName === "CANVAS", imageRendering:run.style?.imageRendering, nodeId: run.nodeId, image: images.length - 1, rect, radii: cornerRadii(run.style, rect), bounds: rect,
        });
        return;
      }
      const blank = !run.text.trim();
      if (blank && !selectionActive) {
        if (run.width > 0) omittedSelectionText = true;
        return;
      }
      const gradient = textGradients.get(run.style) ?? null;
      const fill = run.style?.webkitTextFillColor;
      const color = fill && fill !== "currentcolor" ? fill : run.style?.color ?? "rgba(0, 0, 0, 1)";
      const strokeColor = run.style?.webkitTextStrokeColor === "currentcolor" ? run.style.color : run.style?.webkitTextStrokeColor;
      const strokeWidth = strokeColor !== TRANSPARENT ? run.style?.webkitTextStrokeWidth : 0;
      // A normally empty run can still have selection ink or a background.
      // Keep it out of the ordinary list until a real selection is painted.
      const selectionOnly = blank || (!gradient && !strokeWidth && color === TRANSPARENT);
      // A transparent glyph run still qualifies for first contentful paint.
      // Retain its transformed bounds until FCP, without drawing glyphs.
      if (selectionOnly && !selectionActive && !trackTextPaint) {
        if (run.width > 0) omittedSelectionText = true;
        return;
      }
      items.push({
        op: "drawText",
        ...(selectionOnly ? {selectionOnly:true} : {}),
        nodeId: run.nodeId,
        text: run.text,
        textWidth: run.width,
        ...(strokeWidth > 0 ? {strokeWidth, strokeColor} : {}),
        sourceStart: run.sourceStart ?? 0,
        ...(run.collapsedSource ? {collapsedSource:run.collapsedSource} : {}),
        x: run.x,
        y,
        font: textFont(run.style),
        color,
        ...(run.style?.textDecorations ? { decoration: run.style.textDecorations } : {}),
        ...(gradient ? { gradient } : {}),
        bounds: { x: run.x, y: fragment.y, width: run.width, height: fragment.height },
      });
    }
  }

  // Items clipped away entirely paint nothing.
  const kept = items.filter((item) => !item.clipRect || (item.bounds.width > 0 && item.bounds.height > 0));
  const displayList = {
    generation: layout.generation,
    width: layout.width,
    height: layout.height,
    items: Object.freeze(kept.map(deepFreeze)),
  };
  if (omittedSelectionText) Object.defineProperty(displayList, "omittedSelectionText", {value:true});
  Object.defineProperty(displayList, "images", { value: Object.freeze(images), enumerable: false });
  Object.defineProperty(displayList, "hits", { value: Object.freeze(hits), enumerable: false });
  if (hiddenValueRuns) Object.defineProperty(displayList, "hiddenValueRuns", {value:Object.freeze(hiddenValueRuns)});
  Object.defineProperty(displayList, "scrollers", { value: scrollers, enumerable: false });
  if(effects.stickyOffsets)Object.defineProperty(displayList, "stickyOffsets", {value:effects.stickyOffsets});
  // How far the page's content reaches (its scrollable overflow, CSS Overflow 3 §2.2):
  // every box and run, cut to the clips around it; fixed content does not count.
  let right = 0;
  let bottom = 0;
  for (const { rect, clipRect, fixed } of hits) {
    if (fixed) continue;
    const reached = clipRect ? intersectRects(rect, clipRect) : rect;
    if (!(reached.width > 0 && reached.height > 0)) continue;
    right = Math.max(right, reached.x + reached.width);
    bottom = Math.max(bottom, reached.y + reached.height);
  }
  Object.defineProperty(displayList, "extent", { value: Object.freeze({ width: right, height: bottom }), enumerable: false });
  return Object.freeze(displayList);
}

// Partial opacity changes inside existing compositing groups leave the
// stacking order, hits and geometry intact. Rebuild on either endpoint:
// zero omits items and one may remove a layer.
export function refreshGroupOpacity(list, changes, generation) {
  for (const {before,after,paint} of changes.values()) {
    if (!(before.opacity>0 && before.opacity<1 && after.opacity>0 && after.opacity<1)
        || !Object.hasOwn(paint,'opacity') || Object.keys(paint).length!==1) return null;
  }
  const groups=new Map(), paths=new Map(), items=list.items.slice();
  for (let i=0;i<items.length;i++) {
    const item=items[i], path=item.filters;
    if (!path) continue;
    let effect=paths.get(path);
    if (effect===undefined) {
      let filters, opacity=1;
      for (let j=path.length-1;j>=0;j--) {
        let group=path[j];
        const change=changes.get(group.id);
        if (change) {
          if (group.opacity!==change.before.opacity) return null;
          let updated=groups.get(group.id);
          if (!updated) {
            updated=Object.freeze({...group,opacity:change.after.opacity});
            groups.set(group.id,updated);
          }
          (filters??=path.slice())[j]=group=updated;
        }
        opacity*=group.opacity;
      }
      if (filters && !(opacity>0)) return null;
      effect=filters?{filters:Object.freeze(filters),opacity}:null;
      paths.set(path,effect);
    }
    if (effect) items[i]=Object.freeze({...item,...effect});
  }
  if (groups.size!==changes.size) return null;
  const descriptors=Object.getOwnPropertyDescriptors(list);
  descriptors.items.value=Object.freeze(items);
  descriptors.generation.value=generation;
  return Object.freeze(Object.defineProperties({},descriptors));
}

/** Advance animated and canvas pixels without rebuilding geometry or hit data. */
export function refreshImageSnapshots(list, previous, current) {
  if (!previous && !list?.images?.some(resource => resource.animation)) return list;
  const images = list.images.map(resource => resource === previous ? current : imageSnapshot(resource));
  if (images.every((resource, index) => resource === list.images[index])) return list;
  const descriptors = Object.getOwnPropertyDescriptors(list);
  descriptors.images = { ...descriptors.images, value: Object.freeze(images) };
  return Object.freeze(Object.defineProperties({}, descriptors));
}

/**
 * The render node id of the topmost box or run at a viewport point, in paint
 * order, or null. `skip(nodeId)` passes over nodes that take no pointer
 * events. Fixed content stays put as the page scrolls.
 */
function outsideRoundedCorner(hit, x, y, rect = hit.rect) {
  const {radii} = hit;
  for (let i = 0; i < 4; i++) {
    const dx = i === 0 || i === 3 ? x - rect.x : rect.x + rect.width - x;
    const dy = i < 2 ? y - rect.y : rect.y + rect.height - y;
    const rx = radii.corners?.[i][0] ?? radii.x;
    const ry = radii.corners?.[i][1] ?? radii.y;
    if (rx > 0 && ry > 0 && dx < rx && dy < ry && (1 - dx / rx) ** 2 + (1 - dy / ry) ** 2 > 1) return true;
  }
  return false;
}

export function hitTarget(displayList, x, y, scroll, skip = () => false) {
  const hits = displayList?.hits ?? [];
  for (let index = hits.length - 1; index >= 0; index--) {
    const { nodeId, rect, clipRect, fixed } = hits[index];
    const pointX = fixed ? x : x + scroll.x;
    const pointY = fixed ? y : y + scroll.y;
    if (pointX < rect.x || pointX >= rect.x + rect.width || pointY < rect.y || pointY >= rect.y + rect.height) continue;
    if (clipRect && (pointX < clipRect.x || pointX >= clipRect.x + clipRect.width
      || pointY < clipRect.y || pointY >= clipRect.y + clipRect.height)) continue;
    if (hits[index].roundedClips?.some(clip => outsideRoundedCorner(clip, pointX, pointY))) continue;
    // Overflow clips descendants. The box itself always excludes points
    // outside its outer rounded border, including a transparent scroller.
    const hit = hits[index], {transform,localRect}=hit;
    if(transform&&localRect){
      const p=inverseTransformPoint(transform,pointX,pointY);
      if(p.x<localRect.x||p.x>=localRect.x+localRect.width||p.y<localRect.y||p.y>=localRect.y+localRect.height)continue;
      if(hit.radii&&outsideRoundedCorner(hit,p.x,p.y,localRect))continue;
    }else if(hit.radii&&outsideRoundedCorner(hit,pointX,pointY))continue;
    if (skip(nodeId, hits[index])) continue;
    return nodeId;
  }
  return null;
}

function emptyScrollExtent(){
  return {left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity,
    flowLeft:Infinity,flowTop:Infinity,flowRight:-Infinity,flowBottom:-Infinity};
}
function extendScrollExtent(extent, left, top, right, bottom, outOfFlow) {
  extent.left = Math.min(extent.left, left);
  extent.top = Math.min(extent.top, top);
  extent.right = Math.max(extent.right, right);
  extent.bottom = Math.max(extent.bottom, bottom);
  if (!outOfFlow) {
    extent.flowLeft = Math.min(extent.flowLeft, left);
    extent.flowTop = Math.min(extent.flowTop, top);
    extent.flowRight = Math.max(extent.flowRight, right);
    extent.flowBottom = Math.max(extent.flowBottom, bottom);
  }
}

// A synchronous geometry query can precede paint. Only boxes and fragment
// runs in this container's subtree can contribute to its scrollable extent.
export function scrollExtentFor(layout, tree, container) {
  const ids = new Set();
  function visit(node) {
    ids.add(node.id);
    for (const child of node.children ?? []) visit(child);
  }
  visit(container);
  const effects = paintEffects(layout, tree, null, null, []);
  let extent = null;
  function include(id, kind, left, top, right, bottom) {
    const effect = effects(id, kind);
    if (effect?.scrollers?.[0] !== container.id) return;
    extent ??= emptyScrollExtent();
    extendScrollExtent(extent, left, top, right, bottom, effect.outOfFlow);
  }
  for (const box of layout.boxes) {
    if (box.style && ids.has(box.nodeId)) include(box.nodeId, "box", box.x, box.y, box.x + box.width, box.y + box.height);
  }
  for (const fragment of layout.fragments) for (const run of fragment.runs) {
    if (!ids.has(run.nodeId) || run.type === "atomic") continue;
    const image = run.type === "image";
    const y = image || run.vertical ? run.y ?? fragment.y : fragment.y;
    include(run.nodeId, image ? "box" : "text", run.x, y, run.x + run.width,
      y + (image || run.vertical ? run.height : fragment.height));
  }
  return extent;
}

// Non-scrolling boxes also expose their content size through CSSOM View.
// Measure on demand, without adding every element to the paint-time list of
// scrollers or treating its contents as a separate scrolling coordinate space.
const overflowByLayout = new WeakMap();

function includeBounds(bounds, x, y, right, bottom) {
  bounds.x = Math.min(bounds.x, x);
  bounds.y = Math.min(bounds.y, y);
  bounds.right = Math.max(bounds.right, right);
  bounds.bottom = Math.max(bounds.bottom, bottom);
}

function emptyBounds() {
  return {x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity};
}

function inlineOverflow(layout) {
  const runs = new Map();
  for (const fragment of layout.fragments) for (const run of fragment.runs) {
    if (run.type === "atomic") continue;
    let bounds = runs.get(run.nodeId);
    if (!bounds) runs.set(run.nodeId, bounds = emptyBounds());
    const ownHeight = run.vertical || run.type === "image" && run.y != null;
    const y = ownHeight ? run.y : fragment.y;
    includeBounds(bounds, run.x, y, run.x + run.width, y + (ownHeight ? run.height : fragment.height));
  }
  return runs;
}

function contentOverflow(index, node) {
  let bounds = index.bounds.get(node.id);
  if (bounds) return bounds;
  bounds = emptyBounds();
  const box = index.boxes.get(node.id);
  function include(child) {
    const childBox = index.boxes.get(child.id);
    if (!childBox) {
      // Inline and display:contents nodes pass their boxes through to the
      // enclosing block. Only build a fragment index for actual inline runs.
      if (child.type === "text" || child.type === "image") {
        const run = (index.runs ??= inlineOverflow(index.layout)).get(child.id);
        if (run) includeBounds(bounds, run.x, run.y, run.right, run.bottom);
      }
      for (const descendant of child.children ?? []) include(descendant);
      return;
    }
    const style = child.style;
    if ((style.position === "absolute" && !box.absoluteContainingBlock) ||
        (style.position === "fixed" && !box.fixedContainingBlock)) {
      (bounds.escaping ??= []).push(child);
      return;
    }
    let {x, y} = childBox, right = x + childBox.width, bottom = y + childBox.height;
    if (child.children?.length && !containsLayoutOrPaint(child, false, childBox.fixedContainingBlock)) {
      const clipX = style.overflowX === "clip", clipY = style.overflowY === "clip";
      if (!clipX || !clipY || !childBox.absoluteContainingBlock) {
        const inner = contentOverflow(index, child);
        if (!clipX) { x = Math.min(x, inner.x); right = Math.max(right, inner.right); }
        if (!clipY) { y = Math.min(y, inner.y); bottom = Math.max(bottom, inner.bottom); }
        if (inner.escaping) for (const positioned of inner.escaping) include(positioned);
      }
    }
    const matrix = style.transform && boxTransform(child, childBox, box);
    if (matrix) {
      const rect = transformRect(matrix, {x, y, width:right - x, height:bottom - y});
      includeBounds(bounds, rect.x, rect.y, rect.x + rect.width, rect.y + rect.height);
    } else includeBounds(bounds, x, y, right, bottom);
  }
  for (const child of node.children ?? []) include(child);
  index.bounds.set(node.id, bounds);
  return bounds;
}

function overflowIndex(layout, tree) {
  let index = overflowByLayout.get(layout);
  if (index?.tree !== tree) {
    index = {tree, layout, boxes:firstBlockBoxes(layout.boxes), bounds:new Map()};
    overflowByLayout.set(layout, index);
  }
  return index;
}

export function nonScrollingSize(layout, tree, node, box) {
  const extent = contentOverflow(overflowIndex(layout, tree), node);
  if (extent.size) return extent.size;
  const style = node.style;
  const [top, right, bottom, left] = style.borderWidths ?? [0, 0, 0, 0];
  const x = box.x + left, y = box.y + top;
  const width = Math.max(0, box.width - left - right), height = Math.max(0, box.height - top - bottom);
  return extent.size = {
    scrollWidth: Math.max(width, reversedOverflowAxis(style, false) ? x + width - extent.x : extent.right - x),
    scrollHeight: Math.max(height, reversedOverflowAxis(style, true) ? y + height - extent.y : extent.bottom - y),
  };
}

// Geometry reads and painting can inspect the same immutable snapshots.
const parentsByTree = new WeakMap();
const blockBoxesByArray = new WeakMap();

function renderParents(tree) {
  const cached = parentsByTree.get(tree);
  if (cached) return cached;
  const parents = new Map();
  (function walk(node) {
    for (const child of node.children ?? []) {
      parents.set(child.id, node);
      walk(child);
    }
  })(tree.root);
  if (Object.isFrozen(tree)) parentsByTree.set(tree, parents);
  return parents;
}

// Shared read-only index for paint effects, transforms and DOM geometry.
export function firstBlockBoxes(records) {
  const cached = blockBoxesByArray.get(records);
  if (cached) return cached;
  const boxes = new Map();
  for (const box of records) if (!box.inline && !boxes.has(box.nodeId)) boxes.set(box.nodeId, box);
  if (Object.isFrozen(records)) blockBoxesByArray.set(records, boxes);
  return boxes;
}

function boxTransform(node, box, parent) {
  const flat = flatBoxTransform(node, box);
  if (!box || parent?.style?.perspective == null || !node.style?.transform) return flat;
  const z = parallelPlane(node.style.transform)?.depth;
  if (!z) return flat;
  // CSS Transforms 2 clamps the used distance to 1px. A plane entirely
  // behind the viewer has no painted area and cannot receive hits.
  const distance = Math.max(1, parent.style.perspective);
  const ratio = z >= distance ? 0 : distance / (distance - z);
  const origin = transformOrigin(parent.style.perspectiveOrigin, parent);
  const projection = {a:ratio, d:ratio, e:origin.x*(1-ratio), f:origin.y*(1-ratio)};
  return flat ? composeTransforms(projection, flat) : projection;
}

function flatBoxTransform(node, box) {
  const transform = node.style?.transform;
  if (!box || !transform || (!transform.affine && (transform.scaleX == null || (transform.scaleX === 1 && transform.scaleY === 1)))) return null;
  if (transform.affine) {
    const {a,b,c,d,e,f}=resolveAffine(transform.affine,box.width,box.height), origin=transformOrigin(node.style.transformOrigin,box);
    return {a,b,c,d,e:origin.x*(1-a)-c*origin.y+e,f:origin.y*(1-d)-b*origin.x+f};
  }
  const origin = transformOrigin(node.style.transformOrigin, box);
  return {
    a: transform.scaleX,
    d: transform.scaleY,
    e: origin.x * (1 - transform.scaleX),
    f: origin.y * (1 - transform.scaleY),
  };
}

// DOM geometry reads at zero scroll only need the CSS transforms. Compute
// them from the same border boxes and origins as painting, without creating
// any paint commands, clips, image snapshots or hit-test entries.
export function unscrolledBoxTransforms(tree, layout) {
  const matrices = new Map();
  let boxes;
  function visit(node, inherited, parent) {
    let matrix = inherited;
    if (node.style?.transform) {
      boxes ??= firstBlockBoxes(layout.boxes);
      const own = boxTransform(node, boxes.get(node.id), parent && boxes.get(parent.id));
      if (own) matrix = inherited ? composeTransforms(inherited, own) : own;
    }
    if (matrix) matrices.set(node.id, matrix);
    for (const child of node.children ?? []) visit(child, matrix, node);
  }
  visit(tree.root, null);
  return matrices;
}

// A CSS image() with only a fallback color is a constant image without
// intrinsic dimensions. Share the gradient tile and clipping machinery.
function asPaintImage(source){
  if(!source.startsWith('image('))return source;
  const color=source.slice(6,-1);
  return 'linear-gradient('+color+', '+color+')';
}

/**
 * Painting effects of ancestors (CSS Visual Effects / Overflow): visibility,
 * group opacity (approximated per item), and clipping by overflow, clip and
 * clip-path rectangles. Returns effects(nodeId, "box" | "text") → null when
 * the item is suppressed, else its effects. Visibility-hidden items retain
 * geometry with hidden:true so callers can account for scrollable overflow.
 */
function paintEffects(layout, tree, scrollOffsetOf, backgroundResource, images, viewport, rasterScale=1) {
  const none = { opacity: 1, clipRect: null, fixed: false, transform: null, scrollers: null, outOfFlow: false };
  if (!tree?.root) return () => none;
  const parents = renderParents(tree);
  const boxes = firstBlockBoxes(layout.boxes);
  const boxEffects = new Map(), textEffects = new Map();
  const contentEffects = new Map();
  // Each element's own clips, worked out once for all the items below it.
  const memo = (compute) => {
    const results = new Map();
    return (node) => {
      const cached = results.get(node);
      if (cached !== undefined) return cached;
      const result = compute(node);
      results.set(node, result === null ? null : Object.freeze(result));
      return result;
    };
  };

  // The clip an element applies to its descendants (and, for clip/clip-path, to itself).
  const overflowClip = memo((node) => {
    const style = node.style;
    const box = boxes.get(node.id);
    if (!style || !box || node === tree.root) return null;
    const contained = containsLayoutOrPaint(node, true, box.fixedContainingBlock);
    const clipX = contained || style.overflowX === "clip";
    const clipY = contained || style.overflowY === "clip";
    if (!clipX && !clipY) return null;
    const [top, right, bottom, left] = style.borderWidths ?? [0, 0, 0, 0];
    const rect = { x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom };
    if (!clipX || !clipY) {
      // overflow: clip can leave the other axis visible. Span the whole
      // document and its overflow on that axis, including negative offsets.
      const extent = contentOverflow(overflowIndex(layout, tree), node);
      if (!clipX) {
        rect.x = Math.min(0, box.x, extent.x);
        rect.width = Math.max(layout.width, box.x + box.width, extent.right) - rect.x;
      } else {
        rect.y = Math.min(0, box.y, extent.y);
        rect.height = Math.max(layout.height, box.y + box.height, extent.bottom) - rect.y;
      }
    }
    return rect;
  });
  const shapeClip = memo((node) => {
    const style = node.style;
    const box = boxes.get(node.id);
    if (!style || !box) return null;
    let rect = null;
    if (style.clipPath?.empty) rect = { x: box.x, y: box.y, width: 0, height: 0 };
    else if (style.clipPath?.inset) {
      const [top, right, bottom, left] = style.clipPath.inset.map((edge, index) =>
        resolveLength(edge, index % 2 ? box.width : box.height));
      rect = { x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom };
    }
    if (style.clip && (style.position === "absolute" || style.position === "fixed")) {
      const [top, right, bottom, left] = style.clip;
      const x0 = left === "auto" ? box.x : box.x + left;
      const y0 = top === "auto" ? box.y : box.y + top;
      const x1 = right === "auto" ? box.x + box.width : box.x + right;
      const y1 = bottom === "auto" ? box.y + box.height : box.y + bottom;
      rect = intersectRects(rect, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
    }
    return rect;
  });
  // A scale an element's transform applies to itself and its contents, about its transform-origin.
  const filterGroups = new Map();
  const ownTransform = memo(node => {
    if (!node.style?.transform) return null;
    const parent = parents.get(node.id);
    return boxTransform(node, boxes.get(node.id), parent?.style?.perspective != null && boxes.get(parent.id));
  });
  const stickyOffset = memo(node => {
    const box = boxes.get(node.id), style = node.style;
    if (style?.position !== 'sticky' || !box || !viewport) return null;
    let parent = parents.get(node.id);
    while (parent && !boxes.has(parent.id)) parent = parents.get(parent.id);
    const containing = parent && boxes.get(parent.id);
    if (!containing) return null;
    let scroller = parents.get(node.id);
    while (scroller && (scroller === tree.root || !isScroller(scroller.style))) scroller = parents.get(scroller.id);
    const scrollBox = scroller && boxes.get(scroller.id);
    const border = scroller?.style?.borderWidths ?? [0,0,0,0];
    const scroll = scroller ? scrollOffsetOf?.(scroller.domNode) ?? {x:0,y:0} : viewport;
    const port = scrollBox ? {x:scrollBox.x+border[3], y:scrollBox.y+border[0],
      width:scrollBox.width-border[1]-border[3], height:scrollBox.height-border[0]-border[2]} :
      {x:0,y:0,width:viewport.width,height:viewport.height};
    const inset = (style.inset ?? ['auto','auto','auto','auto']).map((v,i) => v === 'auto' ? null : resolveLength(v,i%2 ? port.width : port.height));
    const axis = (position,size,start,end,origin,extent,offset,min,max) => {
      // A sticky box retains its flow slot and may move only within its container.
      // Reduce the end inset when the sticky view rectangle cannot contain it.
      const effectiveEnd = Math.min(end ?? 0, extent-(start ?? 0)-size);
      let delta = 0;
      if (end !== null) delta = Math.max(Math.min(0,origin+offset+extent-effectiveEnd-position-size),Math.min(0,min-position));
      if (start !== null && origin+offset+start > position) delta = Math.max(delta,Math.min(origin+offset+start-position,Math.max(0,max-position-size)));
      return delta;
    };
    let ancestorX=0, ancestorY=0;
    for (let ancestor=parent; ancestor && ancestor!==scroller; ancestor=parents.get(ancestor.id)) {
      const offset=stickyOffset(ancestor);
      ancestorX+=offset?.e ?? 0; ancestorY+=offset?.f ?? 0;
    }
    const cbBorder=parent.style?.borderWidths ?? [0,0,0,0];
    const padding=containing.style?.padding ?? [0,0,0,0];
    const margin=box.style?.margin ?? [0,0,0,0];
    const edge=i=>(Number(cbBorder[i])||0)+(Number(padding[i])||0)+(Number(margin[i])||0);
    const e=axis(box.x+ancestorX,box.width,inset[3],inset[1],port.x,port.width,scroll.x,
      containing.x+ancestorX+edge(3),containing.x+ancestorX+containing.width-edge(1));
    const f=axis(box.y+ancestorY,box.height,inset[0],inset[2],port.y,port.height,scroll.y,
      containing.y+ancestorY+edge(0),containing.y+ancestorY+containing.height-edge(2));
    if(!e&&!f)return null;
    const offset={a:1,d:1,e,f};
    // Capture only this element's displacement. Ancestor transforms and
    // scrolling change paint coordinates without changing its stuck state.
    if(node.domNode&&style.containerType?.endsWith('scroll-state'))
      (effects.stickyOffsets??=new WeakMap()).set(node.domNode,offset);
    return offset;
  });

  // Conditional hiding is sampled per display list so scrolling updates paint
  // and hit targets together without changing the positioned box's geometry.
  // Descendants cannot override this suppression with visibility:visible.
  const positionHidden = new Map();
  const hiddenByPosition = node => {
    const box = boxes.get(node.id), value = node.style?.positionVisibility ?? 'anchors-visible';
    // Without an anchor or an overflow condition there is nothing to resolve.
    if (!box || box.anchorNodeId == null && (value === 'anchors-visible' || !box.positionOverflows) ||
        value === 'always' || !['absolute', 'fixed'].includes(node.style?.position)) return false;
    const cached = positionHidden.get(node);
    if (cached !== undefined) return cached;
    positionHidden.set(node, false);
    let hidden = value.includes('no-overflow') && box.positionOverflows;
    const anchor = tree.nodesById.get(box.anchorNodeId), anchorBox = boxes.get(box.anchorNodeId);
    if (!hidden && value.includes('anchors-visible') && anchor && anchorBox) {
      const effect = effects(anchor.id, 'box');
      hidden = hiddenVisibility(anchor.style);
      for (let parent = anchor; parent && !hidden; parent = parents.get(parent.id)) hidden = hiddenByPosition(parent);
      // The containing block's own clip is shared by the positioned box.
      // Only clips between the anchor and that block affect this condition.
      let rect = effect?.transform ? transformRect(effect.transform, anchorBox) : anchorBox;
      for (let parent = parents.get(anchor.id); parent && parent.id !== box.anchorContainingNodeId && !hidden; parent = parents.get(parent.id)) {
        const clip = intersectRects(overflowClip(parent), shapeClip(parent));
        if (!clip) continue;
        const parentEffect = effects(parent.id, 'box');
        const transformedClip = parentEffect?.transform ? transformRect(parentEffect.transform, clip) : clip;
        rect = intersectRects(rect, transformedClip);
        hidden = rect.width <= 0 || rect.height <= 0;
      }
    }
    positionHidden.set(node, Boolean(hidden));
    return Boolean(hidden);
  };

  function remember(owner, kind, cache, key, effect) {
    cache.set(key, effect);
    if (owner) {
      if (kind === 'text' || !overflowClip(owner) && !(isScroller(owner.style) && boxes.has(owner.id))) {
        contentEffects.set(owner, effect);
      } else if (!contentEffects.has(owner)) {
        // The border box is known, but its contents scroll or clip separately.
        // Build that chain just once, on the first child that can share it.
        contentEffects.set(owner, null);
      }
    }
    return effect;
  }
  const effects = (nodeId, kind) => {
    const self = tree.nodesById?.get(nodeId);
    // DOM text nodes belong to their parent. MathML token runs (and other
    // element-owned text) already identify the element that paints them;
    // skipping that element loses its own opacity, visibility and clips.
    const owner = kind === "text" && self?.type === "text" ? parents.get(nodeId) : self;
    // All text nodes belonging to one owner traverse the same effect chain.
    // Its box shares that chain too unless its own overflow clips or scrolls
    // the content: backgrounds stay outside those two content-only effects.
    // Keep this cache local to one build, so scroll offsets and new layout
    // geometry are always sampled again for the next display list.
    const cacheKind = kind === "text" && owner && !overflowClip(owner)
      && !(isScroller(owner.style) && boxes.has(owner.id)) ? "box" : kind;
    const cache = cacheKind === 'box' ? boxEffects : textEffects;
    const key = owner?.id ?? nodeId;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const parent = owner && parents.get(owner.id);
    const inherited = contentEffects.get(parent);
    const style = owner?.style;
    // An ordinary child's border box occupies its parent's content coordinate
    // system. Reuse its clips, scroll offsets and filter groups within this paint.
    if (inherited !== undefined && cacheKind === 'box' && style && !style.transform && !style.clip && !style.clipPath &&
        (!style.filter || style.filter === "none") && (!style.maskImage || style.maskImage === "none") &&
        (style.opacity ?? 1) === 1 && !blendModes.has(style.mixBlendMode) && style.isolation !== "isolate" &&
        style.backfaceVisibility !== "hidden" && style.position !== "fixed" && style.position !== "sticky" &&
        hiddenVisibility(style) === hiddenVisibility(parent.style) &&
        (style.position !== "absolute" || boxes.get(parent.id)?.absoluteContainingBlock && !hiddenByPosition(owner))) {
      // With the immediate parent as containing block no clips or scroll
      // offsets are skipped. Preserve the distinction used by scroll anchoring
      // for positioned descendants of a scroll container.
      const content = inherited ?? effects(parent.id, 'text');
      const effect = style.position === 'absolute' && content.scrollers && !content.outOfFlow
        ? {...content, outOfFlow:true} : content;
      return remember(owner, kind, cache, key, effect);
    }
    let result = none;
    {
      let opacity = 1, filters, filterOutset = 0;
      let clipRect = null;
      let fixed = false;
      // Overflow clipping skips ancestors that are not in the containing-block
      // chain of an absolutely positioned box; fixed boxes escape entirely.
      let escaping = null;
      // Clips by the element that applies them: a scaled ancestor moves them too.
      const clips = [];
      const chain = [];
      let stickyNodes;
      let needsTransforms = false;
      let hasHiddenBackface = false;
      let positionInvisible = false;
      // Scroll containers this content scrolls with: those whose clip applies to it.
      const scrolledBy = new Set();
      // Whether an absolutely positioned box lies between the content and
      // its innermost scroll container.
      let positionedOut = false;
      let outOfFlow = false;
      for (let node = owner; node; node = parents.get(node.id)) {
        chain.push(node);
        positionInvisible ||= hiddenByPosition(node);
        const style = node.style;
        if (!style) continue;
        // A fixed descendant resumes ordinary clipping and scrolling at the
        // ancestor that established its fixed-position containing block.
        if (escaping === "fixed" && boxes.get(node.id)?.fixedContainingBlock) {
          escaping = null;
          fixed = false;
        }
        if (style.position === "fixed") fixed = true;
        if (style.position === 'sticky' && escaping !== 'fixed') (stickyNodes ??= new Set()).add(node);
        const hasFilter = style.filter && style.filter !== 'none';
        const blend = blendModes.get(style.mixBlendMode);
        const isolated = style.isolation === 'isolate';
        const masked = style.maskImage && style.maskImage !== 'none';
        if (style.transform || masked || style.position === 'sticky') needsTransforms = true;
        if (style.backfaceVisibility === 'hidden') hasHiddenBackface = true;
        if (masked || hasFilter || style.opacity < 1 || blend || isolated) {
          let group = filterGroups.get(node.id);
          if (!group) {
            const operations = hasFilter ? computedFilterOperations(style.filter) : [];
            let outset = 0;
            for (const op of operations) {
              if (op.name === 'blur') outset += Math.ceil(3 * op.amount);
              if (op.name === 'drop-shadow') outset += Math.ceil(Math.max(Math.abs(op.x), Math.abs(op.y)) + 3 * op.blur);
            }
            group = {id:node.id, value:style.filter, operations, outset, blend, isolated, opacity:style.opacity ?? 1};
            if (masked) {
              const box = boxes.get(node.id);
              if (box) {
                const rect = {x:box.x, y:box.y, width:box.width, height:box.height};
                const placement = {backgroundOrigin:(style.maskOrigin ?? 'border-box')
                    .replaceAll('fill-box','content-box').replace(/stroke-box|view-box/g,'border-box'),
                  borderWidths:style.borderWidths, padding:style.padding, backgroundSizeValues:style.maskSize,
                  backgroundPositionXValues:style.maskPosition?.[0], backgroundPositionYValues:style.maskPosition?.[1],
                  backgroundRepeat:style.maskRepeat, fontSize:style.fontSize};
                const clips = (style.maskClip ?? 'border-box').split(', ');
                const radii = cornerRadii(style, box);
                const modes = (style.maskMode ?? 'match-source').split(', ');
                const operators = (style.maskComposite ?? 'add').split(', ');
                const layers = [];
                for (const [index, image] of backgroundLayers(style.maskImage).entries()) {
                  const luminance = modes[index % modes.length] === 'luminance';
                  const geometry = clips[index % clips.length];
                  const clip = geometry === 'no-clip' ? null
                    : ['content-box','fill-box','padding-box'].includes(geometry)
                      ? backgroundBox(style, rect, radii, geometry === 'fill-box' ? 'content-box' : geometry)
                      : {rect, radii};
                  const layer = {clip, luminance, composite:operators[index % operators.length]};
                  layers.push(layer);
                  const choices=imageChoices(image,rasterScale);
                  if(!choices)placeMask(layer,image,1);
                  else for(const {source,density,weight} of choices){
                    if(weight===1)placeMask(layer,source,density);
                    else {
                      const part={clip,weight};
                      placeMask(part,source,density);
                      (layer.parts??=[]).push(part);
                    }
                  }

                  function placeMask(layer,source,density) {
                    const image=asPaintImage(source);
                    const url = CSS_URL.exec(image)?.[2];
                    const resource = url && backgroundResource?.(url);
                    if (!resource?.image && !isGradient(image)) return;
                    const placed = backgroundTile(placement, rect, index, resource, density);
                    if (!placed) return;
                    if (resource?.image) {
                      const paintRect = intersectRects(rect, placed.bounds);
                      if (paintRect || !clip) Object.assign(layer, {op:'drawBackgroundImage', rect, paintRect, ...placed,
                        image:images.push(imageSnapshot(resource)) - 1, imageRendering:style.imageRendering});
                    } else {
                      const gradient = paintGradient(image, placed.tile, style, tree?.rootFontSize);
                      if (gradient) Object.assign(layer, {gradient, ...placed});
                    }
                  }
                }
                group.mask = {rect, layers};
              }
            }
            filterGroups.set(node.id, group);
          }
          (filters ??= []).unshift(group);
          filterOutset += group.outset;
        }
        opacity *= style.opacity ?? 1;
        const shape = shapeClip(node);
        if (shape) clips.push([node, shape]);
        const ownContent = kind === "text" || node !== owner;
        if (ownContent && escaping !== "fixed") {
          const containing = boxes.get(node.id)?.absoluteContainingBlock;
          if (!escaping || containing) {
            const clip = overflowClip(node);
            const rounded = clip && (style.overflowX === style.overflowY || containsLayoutOrPaint(node, true, boxes.get(node.id).fixedContainingBlock));
            let radii = rounded ? cornerRadii(style, boxes.get(node.id)) : null;
            if (radii) {
              radii = insetRadii(radii, style.borderWidths ?? [0, 0, 0, 0]);
            }
            if (clip) clips.push([node, clip, radii]);
            if (isScroller(style) && boxes.has(node.id)) {
              if (!scrolledBy.size) outOfFlow = positionedOut;
              scrolledBy.add(node);
            }
            escaping = null;
          }
        }
        if (style.position === "absolute" || style.position === "fixed") positionedOut = true;
        if (style.position === "fixed") escaping = "fixed";
        else if (style.position === "absolute" && escaping !== "fixed") escaping = "absolute";
      }
      // The transforms from the root down to each element: scales, and the
      // scroll offsets of the scroll containers it is the content of.
      let transform = null;
      // Plain ancestor chains leave every clip and box in document coordinates.
      const transforms = needsTransforms || scrolledBy.size ? new Map() : null;
      for (let index = transforms ? chain.length - 1 : -1; index >= 0; index--) {
        const node = chain[index];
        const sticky = stickyNodes?.has(node) ? stickyOffset(node) : null;
        if (sticky) transform = transform ? composeTransforms(transform, sticky) : sticky;
        const own = ownTransform(node);
        if (own) transform = transform ? composeTransforms(transform, own) : own;
        if (transform) transforms.set(node, transform);
        if (node.style?.maskImage && node.style.maskImage !== "none") {
          const mask = filterGroups.get(node.id)?.mask;
          if (mask) mask.transform = transform;
        }
        const offset = scrolledBy.has(node) ? scrollOffsetOf?.(node.domNode) : null;
        if (offset && (offset.x || offset.y)) {
          const scrolled = { a: 1, d: 1, e: 0 - offset.x, f: 0 - offset.y };
          transform = transform ? composeTransforms(transform, scrolled) : scrolled;
        }
      }
      // Backface-hidden descendants share their ancestor's rotation only
      // inside preserve-3d. Flattened groups begin a new local 3D context.
      if (hasHiddenBackface) {
        const identity=[1,0,0,0,1,0,0,0,1];let rotation=identity;
        for(let index=chain.length-1;index>=0;index--){
          const style=chain[index].style;
          rotation=multiplyRotation3D(rotation,rotationMatrix3D(style?.transform));
          if(style?.backfaceVisibility==='hidden'&&rotation[8]<-1e-10){cache.set(key,null);return null;}
          if(style?.transformStyle!=='preserve-3d')rotation=identity;
        }
      }
      const roundedClips = [];
      for (const [node, clip, radii] of clips) {
        const matrix = transforms?.get(node);
        const rect = clip && matrix ? transformRect(matrix, clip) : clip;
        clipRect = intersectRects(clipRect, rect);
        if (rect && radii && (radii.x > 0 || radii.y > 0)) {
          roundedClips.push({ rect, radii: matrix ? scaleRadii(radii, matrix.a, matrix.d) : radii });
        }
      }
      // The owner's own box moves with every scroll container above it, not with its own.
      transform = kind === "text" ? transform : transforms?.get(owner) ?? null;
      const scrollers = scrolledBy.size ? [...scrolledBy].map((node) => node.id) : null;
      // Opacity affects compositing, not hit testing or scrollable overflow.
      result = { opacity, filters, filterOutset, clipRect, roundedClips, fixed, transform, scrollers, outOfFlow, hidden: positionInvisible || hiddenVisibility(owner?.style) };
    }
    return remember(owner, kind, cache, key, result);
  };
  return effects;
}

/** Whether a box is a scroll container (CSS Overflow 3 §3), by script or by the user. */
function isScroller(style) {
  return Boolean(style?.overflowScrollX || style?.overflowScrollY);
}

function intersectRects(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/** The resolved transform-origin of a border box (CSS Transforms 1 §5); 50% 50% by default. */
function transformOrigin(value, box) {
  return {x: box.x + transformLength(value[0], box.width), y: box.y + transformLength(value[1], box.height)};
}

/** `outer` after `inner`: x -> outer(inner(x)), for scales with translation. */
export function inverseTransformPoint(matrix,x,y) {
  const {a,b=0,c=0,d,e,f}=matrix,det=a*d-b*c;
  if(!det)return {x:Infinity,y:Infinity};
  x-=e;y-=f;return {x:(d*x-c*y)/det,y:(a*y-b*x)/det};
}

export function transformRect(matrix, rect) {
  const {a,b=0,c=0,d,e,f}=matrix;
  const left = rect.x, right = left + rect.width;
  const top = rect.y, bottom = top + rect.height;
  // Each affine coordinate is the sum of two independent axis terms.
  // Their extrema give the same four-corner bounds without allocating points.
  const axLeft = a * left, axRight = a * right, cyTop = c * top, cyBottom = c * bottom;
  const bxLeft = b * left, bxRight = b * right, dyTop = d * top, dyBottom = d * bottom;
  const x = Math.min(axLeft, axRight) + Math.min(cyTop, cyBottom) + e;
  const y = Math.min(bxLeft, bxRight) + Math.min(dyTop, dyBottom) + f;
  return {x, y, width: Math.max(axLeft, axRight) + Math.max(cyTop, cyBottom) + e - x,
    height: Math.max(bxLeft, bxRight) + Math.max(dyTop, dyBottom) + f - y};
}

function applyEffect(items, start, effect, rasterScale) {
  if (!effect.filters && effect.opacity === 1 && !effect.clipRect && !effect.fixed && !effect.transform) return;
  for (let index = start; index < items.length; index++) {
    const item = items[index];
    if (effect.filters) item.filters = effect.filters;
    if (effect.fixed) item.fixed = true;
    if (effect.opacity < 1) item.opacity = effect.opacity;
    // Drawn through the transform; its bounds are where it lands.
    if (effect.transform) {
      item.transform = effect.transform;
      item.bounds = item.op === "drawShadow"
        ? shadowBounds(item.rect, item.blur, rasterScale, effect.transform)
        : transformRect(effect.transform, item.bounds);
    }
    if (effect.filterOutset) {
      const pad = effect.filterOutset, b = item.bounds;
      item.bounds = {x:b.x-pad, y:b.y-pad, width:b.width+2*pad, height:b.height+2*pad};
    }
    if (effect.clipRect) {
      item.clipRect = effect.clipRect;
      item.bounds = intersectRects(item.bounds, effect.clipRect);
    }
    if (effect.roundedClips?.length) item.roundedClips = effect.roundedClips;
  }
}

/** Returns display items whose bounds intersect the given document-space rect. */
export function visibleItems(displayList, rect, fixedOffset = { x: 0, y: 0 }, dirtyView = null) {
  return displayList.items.filter(({ op, bounds, fixed }) => {
    const x = bounds.x + (fixed ? fixedOffset.x : 0);
    const y = bounds.y + (fixed ? fixedOffset.y : 0);
    return x < rect.x + rect.width && x + bounds.width > rect.x
      && y < rect.y + rect.height && y + bounds.height > rect.y
      // Shadow blur can extend beyond the display item's nominal bounds.
      && (!dirtyView || op === "drawShadow" || (x < dirtyView.x + dirtyView.width && x + bounds.width > dirtyView.x
        && y < dirtyView.y + dirtyView.height && y + bounds.height > dirtyView.y));
  });
}

const solidFillKeys = new Set(['op', 'nodeId', 'rect', 'radii', 'color', 'bounds']);

function fillsTile(item, tile) {
  if (item.op !== 'fillRect' || !item.color || item.radii?.x || item.radii?.y ||
      !Object.keys(item).every(key => solidFillKeys.has(key))) return false;
  // Match deviceRect: origin and size are rounded separately before Skia
  // converts the endpoints to float32. Reject coordinates outside exact range.
  const left = Math.round((item.rect.x - tile.x) * tile.scale);
  const top = Math.round((item.rect.y - tile.y) * tile.scale);
  const right = left + Math.round(item.rect.width * tile.scale);
  const bottom = top + Math.round(item.rect.height * tile.scale);
  return left >= -0xffffff && top >= -0xffffff && right <= 0xffffff && bottom <= 0xffffff &&
    left <= 0 && top <= 0 && right >= tile.pixelWidth && bottom >= tile.pixelHeight;
}

// Media resources are mutable even when the list and its image array are
// unchanged. A paused control-free frame depends only on the immutable
// bitmap and its source dimensions. Captions and controls have their own
// time-dependent paint state, so leave those on the regular repaint path.
export function staticVideoFrame(item, resource) {
  return !item.controls && resource && !resource.playing && !resource.captions?.length;
}

export function snapshotVideoFrames(list) {
  let frames;
  for (const item of list.items) {
    if (item.op !== 'drawVideo') continue;
    const resource = list.images[item.image];
    if (!staticVideoFrame(item, resource)) continue;
    (frames ??= new Map()).set(resource, {
      image: resource.image, width: resource.bitmapWidth ?? resource.width,
      height: resource.bitmapHeight ?? resource.height,
    });
  }
  return frames;
}

/** Compare the inputs actually painted into the retained tile, including its prepaint margins. */
export function sameVisiblePaint(before, after, tile, viewport, sameImages, frames) {
  const previous = visibleItems(before, tile, viewport);
  const current = visibleItems(after, tile, viewport);
  if (previous.length !== current.length) return false;
  for (let i = 0; i < current.length; i++) {
    const a = previous[i], b = current[i];
    // Video surfaces can advance without a change to their display item.
    if (b.op === 'drawVideo' && !tile.videoLayer) {
      const resource = after.images?.[b.image];
      const frame = frames?.get(resource);
      if (!frame || !staticVideoFrame(b, resource) || frame.image !== resource.image ||
          frame.width !== (resource.bitmapWidth ?? resource.width) ||
          frame.height !== (resource.bitmapHeight ?? resource.height)) return false;
    }
    // Mask groups can reference additional images independently of the item.
    if (!sameImages && (a.filters?.some(group => group.mask) ||
        a.svgImages?.some((slot,i)=>before.images[slot]!==after.images[b.svgImages?.[i]]) ||
        (a.image !== undefined && before.images[a.image] !== after.images[b.image]))) return false;
    if (Bun.deepEquals(a, b)) continue;
    // Off-tile images can shift every subsequent resource index. Only the
    // resolved image and the other paint inputs affect this item.
    if (a.image !== undefined && b.image !== undefined && a.image !== b.image &&
        before.images[a.image] === after.images[b.image] && Bun.deepEquals({...a, image:b.image}, b)) continue;
    if (a.color !== b.color || !fillsTile(a, tile) || !fillsTile(b, tile)) return false;
  }
  return true;
}

/**
 * Where one background image layer's tiles go (CSS Backgrounds 3 §3): sized
 * and positioned in the padding box, repeated per background-repeat, painted
 * within the border box. Null when it has no area.
 */
function backgroundBox(style, rect, radii, origin) {
  const border = style.borderWidths ?? [0, 0, 0, 0];
  const insets = origin === 'content-box'
    ? border.map((width, side) => width + (style.padding?.[side] ?? 0)) : border;
  const area = {
    x: rect.x + insets[3], y: rect.y + insets[0],
    width: Math.max(0, rect.width - insets[1] - insets[3]),
    height: Math.max(0, rect.height - insets[0] - insets[2]),
  };
  return {rect:area, radii: radii && insetRadii(radii, insets)};
}

function backgroundTile(style, rect, index, resource, density=1) {
  const pick = (list, fallback) => {
    if (!list) return fallback;
    const entries = splitTopLevel(list, ",");
    return entries.length ? entries[index % entries.length] : fallback;
  };
  const origin = pick(style.backgroundOrigin, 'padding-box');
  const area = origin === 'border-box' ? rect : backgroundBox(style, rect, null, origin).rect;
  const length = (token, reference) => {
    const match = LENGTH.exec(token);
    if (!match) return null;
    const value = Number(match[1]);
    if (match[2] === "%") return reference * value / 100;
    if (match[2] === "em") return value * (style.fontSize ?? 16);
    if (match[2] === "rem") return value * 16;
    return match[2] || value === 0 ? value : null;
  };

  // background-size
  const ratio = resource && resource.width / resource.height;
  let width;
  let height;
  // Style computation preserves math and percentages as typed values. Resolve
  // percentages against this layer's positioning area, not the viewport or
  // remaining space after the tile (the latter belongs to background-position).
  const sizes = style.backgroundSizeValues;
  const typedSize = sizes?.[index % sizes.length];
  const size = typeof typedSize === 'string' ? [typedSize] : typedSize ?? pick(style.backgroundSize, "auto").split(/\s+/);
  const sizeLength = (value, reference) => typedSize ? resolveLength(value, reference) : length(value, reference);
  if (size[0] === "cover" || size[0] === "contain") {
    const fit = !resource ? 1 : size[0] === "cover"
      ? Math.max(area.width / resource.width, area.height / resource.height)
      : Math.min(area.width / resource.width, area.height / resource.height);
    width = (resource?.width ?? area.width) * fit;
    height = (resource?.height ?? area.height) * fit;
  } else {
    width = size[0] === "auto" ? null : sizeLength(size[0], area.width);
    height = (size[1] ?? "auto") === "auto" ? null : sizeLength(size[1], area.height);
    if (!resource) {
      width ??= area.width;
      height ??= area.height;
    } else if (width == null && height == null) [width, height] = [resource.width/density, resource.height/density];
    else if (width == null) width = height * ratio;
    else if (height == null) height = width / ratio;
  }
  if (!(width > 0 && height > 0)) return null;

  const repeat = pick(style.backgroundRepeat, "repeat").split(/\s+/);
  const positioningWidth = width, positioningHeight = height;
  const roundX = repeat[0] === "round";
  const roundY = (repeat[1] ?? repeat[0]) === "round";
  if (roundX) width = area.width / Math.max(1, Math.round(area.width / width));
  if (roundY) height = area.height / Math.max(1, Math.round(area.height / height));
  if (ratio && roundX !== roundY && size[0] !== 'cover' && size[0] !== 'contain') {
    if (roundX && (size[1] ?? 'auto') === 'auto') height = width / ratio;
    if (roundY && size[0] === 'auto') width = height * ratio;
  }
  if (!(width > 0 && height > 0)) return null;

  // background-position: keywords, offsets from the top left, or from an edge.
  const tokens = pick(style.backgroundPosition, "0% 0%").split(/\s+/);
  const horizontalKeyword = (token) => token === "left" || token === "right";
  const verticalKeyword = (token) => token === "top" || token === "bottom";
  let horizontal = ["left", null];
  let vertical = ["top", null];
  if (tokens.length === 1) {
    // One value: the other is center.
    horizontal = verticalKeyword(tokens[0]) ? ["center", null] : [tokens[0], null];
    vertical = verticalKeyword(tokens[0]) ? [tokens[0], null] : ["center", null];
  } else if (tokens.length === 2) {
    const [first, second] = verticalKeyword(tokens[0]) || horizontalKeyword(tokens[1]) ? [tokens[1], tokens[0]] : tokens;
    horizontal = [first, null];
    vertical = [second, null];
  } else {
    // Three or four values: edge keywords, each optionally followed by an
    // offset; center takes an axis no edge keyword named.
    const pairs = [];
    for (let at = 0; at < tokens.length; at++) {
      const keyword = tokens[at];
      const offset = at + 1 < tokens.length && LENGTH.test(tokens[at + 1]) ? tokens[++at] : null;
      pairs.push([keyword, offset]);
    }
    const named = { horizontal: false, vertical: false };
    for (const pair of pairs) {
      if (horizontalKeyword(pair[0])) [horizontal, named.horizontal] = [pair, true];
      else if (verticalKeyword(pair[0])) [vertical, named.vertical] = [pair, true];
    }
    for (const pair of pairs) {
      if (pair[0] !== "center") continue;
      if (!named.horizontal) [horizontal, named.horizontal] = [pair, true];
      else if (!named.vertical) [vertical, named.vertical] = [pair, true];
    }
  }
  const place = ([keyword, offset], start, extent, tile) => {
    const free = extent - tile;
    const fraction = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 }[keyword];
    if (fraction == null) return start + (length(keyword, free) ?? 0);
    const distance = offset == null ? 0 : length(offset, free) ?? 0;
    return start + free * fraction + (fraction === 1 ? -distance : distance);
  };
  const tile = {
    x: style.backgroundPositionXValues?.length ? area.x + resolveLength(style.backgroundPositionXValues[index % style.backgroundPositionXValues.length],area.width-positioningWidth) : place(horizontal, area.x, area.width, positioningWidth),
    y: style.backgroundPositionYValues?.length ? area.y + resolveLength(style.backgroundPositionYValues[index % style.backgroundPositionYValues.length],area.height-positioningHeight) : place(vertical, area.y, area.height, positioningHeight),
    width,
    height,
  };

  // background-repeat
  const repeats = (value) => value !== "no-repeat";
  let [repeatX, repeatY] = repeat[0] === "repeat-x" ? [true, false]
    : repeat[0] === "repeat-y" ? [false, true]
      : [repeats(repeat[0]), repeats(repeat[1] ?? repeat[0])];
  let gapX = 0, gapY = 0;
  if (repeat[0] === 'space') {
    const count = Math.floor(area.width / width);
    repeatX = count >= 2;
    if (repeatX) { tile.x = area.x; gapX = (area.width - count * width) / (count - 1); }
  }
  if ((repeat[1] ?? repeat[0]) === 'space') {
    const count = Math.floor(area.height / height);
    repeatY = count >= 2;
    if (repeatY) { tile.y = area.y; gapY = (area.height - count * height) / (count - 1); }
  }
  // Only the part of the border box the tiles reach paints.
  const left = repeatX ? rect.x : Math.max(rect.x, tile.x);
  const right = repeatX ? rect.x + rect.width : Math.min(rect.x + rect.width, tile.x + width);
  const top = repeatY ? rect.y : Math.max(rect.y, tile.y);
  const bottom = repeatY ? rect.y + rect.height : Math.min(rect.y + rect.height, tile.y + height);
  if (right <= left || bottom <= top) return null;
  return { tile, repeatX, repeatY, ...(gapX || gapY ? {gapX, gapY} : {}), bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

function shadowBounds(rect, blur, scale, transform = null) {
  // Match the painter's round(blur * DPR) / 2 sigma. Skia's fast bounds
  // extend to 3 sigma; blur CSS pixels alone miss the faint outer tail.
  // Its CPU mask path maps sigma through CTM.mapRadius (the geometric mean
  // of the transformed unit axes), rather than squeezing that halo into the
  // transformed rectangle. Also cover locally blurred/transformed masks.
  // See SkBlurMaskFilterImpl::computeFastBounds/computeXformedDeviceSigma.
  const {a = 1, b = 0, c = 0, d = 1} = transform ?? {};
  const axisX = Math.abs(a) + Math.abs(c), axisY = Math.abs(b) + Math.abs(d);
  const radiusScale = Math.sqrt(Math.hypot(a, b) * Math.hypot(c, d));
  const radius = 3 * Math.max(0, Math.round(blur * scale)) / 2;
  // The painter rounds each position and size before transforming, then
  // Skia rounds the mask/antialiased edge. Keep that device-pixel allowance
  // even at fractional DPR, before ancestor clipping is applied.
  const padX = (Math.ceil(radius * Math.max(radiusScale, axisX)) + axisX + 1) / scale;
  const padY = (Math.ceil(radius * Math.max(radiusScale, axisY)) + axisY + 1) / scale;
  const bounds = transform ? transformRect(transform, rect) : rect;
  return { x: bounds.x - padX, y: bounds.y - padY,
    width: bounds.width + padX * 2, height: bounds.height + padY * 2 };
}

/** Freezes an item and what it holds; frozen values (shared clips, style data) are already done. */
function deepFreeze(value) {
  if (Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") deepFreeze(child);
  }
  return Object.freeze(value);
}
