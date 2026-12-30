import {parseGridAreas} from './grid-tracks.js';
import {gridShorthandLonghands,expandGridShorthand} from './grid-shorthand.js';
import {parseCueSelector} from '../happy-dom/selector-syntax.js';
import {svgAnimatedValues} from '../render-tree/svg-animated-values.js';
import { gridPlacementLonghands, expandGridPlacement, parseGridLine } from './grid-placement.js';
import {styleSelectorList} from '../happy-dom/stylesheet-selectors.js';
import {namespaceDeclaration,selectorWithoutPrefixes} from '../happy-dom/selector-namespaces.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {isPopoverOpen} from '../renderer/popovers.js';
import {isFullscreenElement} from '../renderer/fullscreen-state.js';
import {modalDialogs} from '../renderer/modal-dialogs.js';
import {fontHints, legacyColor, tableAlignment} from './html-presentation.js';
import {hiddenState} from '../happy-dom/hidden-state.js';
import {elementDirectionality} from '../happy-dom/directionality.js';
import {computedPropertyInitials} from './computed-property-initials.js';
import {parseDeclarationText} from '../happy-dom/css-text-parser.js';
import {compilePropertyRule} from './property-rule.js';
import {transformMixOperands} from './registered-transform.js';
import {resolveAffine} from './transform.js';
import {interpolateMatrix2D} from './matrix-interpolation.js';
import {colorForRendering} from './specified-color.js';
import {propertyRegistryFor} from './property-registry.js';
import {registeredCustomProperties} from './registered-custom-properties.js';
import {registeredPropertyValue} from './registered-property-values.js';
import {registeredValueTokens} from './registered-value-tokens.js';
import {attributeInURL,copyAttributeTaint,isAttributeTainted,sameAttributeTaint,setAttributeTaint,substituteAttribute} from './attribute-values.js';
import {typedCSSNumericValue as gridNumericValue} from './animation-numeric-values.js';
import {matchesInteraction} from '../happy-dom/interaction-state.js';
import { activeElement, elementArray, attributes as nativeAttributes, itemsByNamespaceURI } from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {decodeCssString} from './css-value-tokens.js';
import {expandTransition} from './transition-values.js';
import {serializeComputedColor} from './cssom-color.js';
import {parseColorFilter} from './color-filter.js';
import {expandListStyle,listStyleLonghands} from './list-style-values.js';
import {listTypeHint} from '../happy-dom/list-attributes.js';
import {TreeCounting} from './tree-counting.js';
import {counterIdentifier,normalizeCounter} from './counter-values.js';
import {initialTransformOrigin, normalizeTransformOrigin, normalizePerspective} from './transform-origin.js';
import {canonicalCssProperty} from "./webkit-properties.js";
import '../happy-dom/css-font-family.js';
import {computedFontFamilies,parseFontFamily,normalizeFontFamily,fontShorthandTokens} from './font-family-values.js';
import {normalizeFontWeight,fontWeightComponent,computedFontWeight,fontWeightRange} from './font-weight-values.js';
import {alignmentLonghands,normalizeAlignment,expandAlignment,computedAlignment} from './alignment-values.js';
import {trimCSSWhitespace,parseCSSComponentValues,stripCSSComments} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {normalizeWillChange} from './will-change.js';
import {normalizeOutline,expandOutline} from './outline-values.js';
import {ruleLonghands,ruleProperties,applyRule,expandRule} from './gap-decoration-values.js';
import {gapProperty,gapLonghands,normalizeGap,expandGap,supportsGap} from './gap-values.js';
import {normalizePadding,paddingLonghands,expandPadding,supportsPadding} from './padding-values.js';
import {anchorInsetValue,computedArea,normalizeAnchorProperty} from './anchor-position.js';
import {normalizeInset,insetLonghands,expandInset,supportsInset} from './inset-values.js';
import {normalizeMargin,marginLonghands,expandMargin} from './margin-values.js';
import {computedBorderImageValue,normalizeBorderImage} from './border-image-values.js';
import {normalizeAccentColor, normalizeCaretColor, caretColorParts, normalizeBorderValue, computedBorderWidth, expandBorderValue, borderAxisSides, logicalCorner} from './border-values.js';
import {normalizeBorderRadius,radiusCorners,radiusSides} from './border-radius-values.js';
import {normalizeBackgroundSize,computedBackgroundSizes,INITIAL_BACKGROUND_SIZES} from './background-size-values.js';
import {resolveImageScheme} from './image-functions.js';
import {backgroundImageToken,expandMask,expandBackgroundValue,backgroundLonghands,INITIAL_BACKGROUND_POSITIONS,computedBackgroundPositions,joinBackgroundPositions} from './background-values.js';
import {inlinePendingBorder,restoreBorderDeclarations,borderSheetSnapshots} from '../happy-dom/css-border-pending.js';
import {anchorSize, normalizeSizingValue, computedSizingValue} from './sizing-values.js';
import {normalizeTableValue, supportsTableValue, supportsLengthUnits, computedTableSpacing} from './table-values.js';
import {fontOptions,resolveFontWidth,normalizeFontStyle,stretchKeywords as FONT_STRETCH_KEYWORDS} from './typography-values.js';
import {keywordProperties,applyKeywordProperty,pageBreakAliases,expandPageBreak} from './keyword-properties.js';
import {expandFlow,flowShorthands,whiteSpaceValue,fontResets} from './flow-shorthands.js';
import {applyTimeline,expandTimeline,timelineProperties,timelineShorthands} from './animation-timeline-values.js';
import {applyScroll,expandScroll,scrollProperties,scrollShorthands} from './scroll-values.js';
import {normalizeOverflow, resolveOverflow} from './overflow-values.js';
import {inlinePendingOverflow, restoreOverflowDeclarations, overflowSheetSnapshots} from '../happy-dom/css-overflow.js';
import {normalizeShapeValue, computedShape} from './shape-values.js';
import {normalizeOpacity, computedOpacity} from './opacity-values.js';
import {normalizeBoxShadow, computedBoxShadows,shadowLonghands,applyShadowList} from './box-shadow-values.js';
import {normalizeFlexFactor, computedFlexFactor, expandFlex} from './flex-factor-values.js';
import {normalizeLayoutKeyword, tableDisplays, textSizeAdjust} from './css-layout-keywords.js';
import {cursorValue} from './cursor.js';
import {computedDashArray,computedStrokeLength,svgNumber,svgPaintFields} from './svg-paint-values.js';
import {normalizeTextWrapping, textWrappingProperty} from './css-text-values.js';
import {normalizeDecoration,expandDecoration} from './text-decoration-values.js';
import {normalizeAnimationEnum, animationEnumValue, computedAnimationNumericValue} from './animation-enum-values.js';
import {supportsCondition, declarationValueSyntax} from './supports-condition.js';
import {compileContainer,ContainerQueries,expandContainer,inlineStyleCondition} from './container-queries.js';
import {conditionalValue,mediaCondition} from './conditional-values.js';
import {rememberCascade,finishCascade,resolveRollback,customRollback} from './cascade-rollback.js';
import {ScrollStateQueries} from './scroll-state.js';
import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import {animationProperty, animationLists, expandAnimation, keyframesName} from './animation-values.js';
/**
 * Initial style model informed by TermDOM's UA/cascade tests and UA element
 * categories (bikeshaving/termdom, MIT, pinned in Architecture.md). The data
 * model and parser here are project-owned and intentionally cover only the
 * properties the current pixel renderer consumes.
 */
import { compileSelector, matchesCompiled, selectorAttributeNames } from "../happy-dom/selector-matcher.js";
import {asciiLower, inQuirksMode} from '../happy-dom/document-mode.js';
import {selectorClassEntry} from "../happy-dom/selector-class-adapter.js";
import { selectorKeys, selectorSubjectKeys } from "./selector-keys.js";
import {scanStyleSheet} from "./css-scanner.js";
import {shadowRootFor, renderedChildren, composedParentElement} from '../happy-dom/shadow-tree.js';
import {assignedSlot} from '../renderer/slot-assignment.js';
import {compileShadowSelector, matchesShadowSelector, shadowSelectorDependencies} from './shadow-selectors.js';
import {parsePartSelector, exposedParts, splitSelectorList} from './shadow-parts.js';
import {touchesShadowScope} from './shadow-invalidation.js';
import { engineGlobal } from "../renderer/engine-globals.js";


const SYSTEM_FONT_VALUES=new Set(['caption','icon','menu','message-box','small-caption','status-bar']);

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CENTER", "DD", "DETAILS", "DIV", "DL", "DT",
  "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6",
  "HEADER", "HGROUP", "HR", "HTML", "LI", "LISTING", "MAIN", "MENU", "NAV", "OL", "P", "PRE", "SEARCH", "SECTION", "UL",
]);
const NONE_TAGS = new Set(["AREA", "DATALIST", "HEAD", "LINK", "META", "NOFRAMES", "RP", "SCRIPT", "STYLE", "TEMPLATE", "TITLE"]);
const HIDDEN_EAGER_TAGS = new Set(["HTML", "BODY", "BASE", "BASEFONT", "BGSOUND", "NOSCRIPT", "BR", "IMG", "CANVAS", "VIDEO", "AUDIO", "IFRAME", "OBJECT", "EMBED", "INPUT", "TEXTAREA", "SELECT"]);
const INHERITED = new Set([
  "text-align-last", "text-indent", "word-spacing", "cursor",
  "-webkit-tap-highlight-color", "-webkit-font-smoothing", "text-size-adjust", "image-rendering", "quotes", "-webkit-text-stroke-width", "-webkit-text-stroke-color", "-webkit-text-fill-color", "accent-color", "caret-color", "color", "color-scheme", "font-family", "font-size", "font-weight", "font-style", "font-stretch", "letter-spacing", "text-shadow", "line-height", "list-style-type", "list-style-image", "text-align", "text-transform", "white-space",
  "visibility", "overflow-wrap", "word-break", "line-break", "border-spacing", "border-collapse", "pointer-events", "direction", "writing-mode", "text-orientation",
  "fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "fill-rule",
  "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
  ...svgPaintFields.keys(),
]);
// CSS property names and their computed-style fields.
const INHERITED_FIELDS = new Map([
  ...svgPaintFields,
  ["text-align-last", "textAlignLast"],
  ["-webkit-tap-highlight-color", "webkitTapHighlightColor"], ["-webkit-font-smoothing", "webkitFontSmoothing"], ["text-size-adjust", "textSizeAdjust"], ["image-rendering", "imageRendering"], ["quotes", "quotes"], ["-webkit-text-stroke-width", "webkitTextStrokeWidth"], ["-webkit-text-stroke-color", "webkitTextStrokeColor"], ["-webkit-text-fill-color", "webkitTextFillColor"], ["accent-color", "accentColor"], ["caret-color", "caretColor"], ["color", "color"], ["font-family", "fontFamily"], ["font-size", "fontSize"], ["font-weight", "fontWeight"],
  ["font-style", "fontStyle"], ["letter-spacing", "letterSpacing"], ["word-spacing", "wordSpacing"], ["text-shadow", "textShadow"],
  ["font-stretch", "fontStretch"],
  ["list-style-type", "listStyleType"], ["list-style-image", "listStyleImage"], ["text-align", "textAlign"], ["text-indent", "textIndent"], ["writing-mode", "writingMode"], ["text-orientation", "textOrientation"], ["text-transform", "textTransform"], ["white-space", "whiteSpace"],
  ["visibility", "visibility"], ["overflow-wrap", "overflowWrap"], ["word-break", "wordBreak"], ["line-break", "lineBreak"],
  ["border-spacing", "borderSpacing"], ["border-collapse", "borderCollapse"], ["pointer-events", "pointerEvents"], ["cursor", "cursor"],
  ["direction", "direction"],
  ["fill", "fill"], ["stroke", "stroke"], ["stroke-width", "strokeWidth"],
  ["fill-opacity", "fillOpacity"], ["stroke-opacity", "strokeOpacity"], ["fill-rule", "fillRule"],
  ["stroke-linecap", "strokeLinecap"], ["stroke-linejoin", "strokeLinejoin"],
  ["stroke-miterlimit", "strokeMiterlimit"], ["stroke-dasharray", "strokeDasharray"], ["stroke-dashoffset", "strokeDashoffset"],
]);
const DISPLAYS = new Set([
  "-webkit-box", "-webkit-inline-box",
  "none", "contents", "block", "flow-root", "flex", "grid", "inline", "inline-block", "inline-flex", "inline-grid", "list-item",
  ...tableDisplays,
]);
/** CSS Fonts 4 §2.5 absolute-size keywords (medium = 16px). */
const FONT_SIZE_KEYWORDS = Object.freeze({
  "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32, "xxx-large": 48,
});
/** HTML §15.3.8 table elements and their display types. */
const TABLE_DISPLAYS = new Map(Object.entries({
  TABLE: "table", CAPTION: "table-caption", COLGROUP: "table-column-group", COL: "table-column",
  THEAD: "table-header-group", TBODY: "table-row-group", TFOOT: "table-footer-group", TR: "table-row",
  TD: "table-cell", TH: "table-cell",
}));
const VERTICAL_ALIGNS = new Set(["baseline", "top", "middle", "bottom", "text-top", "text-bottom", "sub", "super"]);
const AUTO_TRACK = Object.freeze({ min: "auto", max: "auto" });
const GRADIENT = /^\s*(?:repeating-)?(?:linear|radial|conic)-gradient\(/i;
// A background layer's image: a URL or a gradient.
const BACKGROUND_IMAGE = /^(?:url\(|image\(|image-set\(|-webkit-cross-fade\(|(?:repeating-)?(?:linear|radial|conic)-gradient\()/i;
const BOX_SIDES = Object.freeze(["top", "right", "bottom", "left"]);
const sideProperties = new Map();
for (const [index, side] of BOX_SIDES.entries()) {
  for (const box of ["margin", "padding"]) sideProperties.set(box + "-" + side, {index, box});
  for (const part of ["width", "style", "color"]) sideProperties.set("border-" + side + "-" + part, {index, part});
}
const CORNER_FIELDS = Object.freeze(["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"]);
const ZERO_RADIUS = Object.freeze([0, 0]);
const WHITE_SPACES = new Set(["normal", "nowrap", "pre", "pre-wrap", "pre-line", "break-spaces"]);
// CSS Cascade 4 §7.3 CSS-wide keywords.
const CSS_WIDE_KEYWORDS = new Set(["inherit", "initial", "unset", "revert", "revert-layer", "revert-rule"]);
// Computed-style fields a shorthand (or a property not named after its field) covers.
const PROPERTY_FIELDS = Object.freeze({
  "clip-path": ["clipPath", "clipPathValue"],
  "-webkit-line-clamp": ["webkitLineClamp"],
  "-webkit-box-orient": ["webkitBoxOrient"],
  overflow: ["overflowValueX", "overflowValueY"],
  "overflow-x": ["overflowValueX"],
  "overflow-y": ["overflowValueY"],
  background: ["backgroundColor", "backgroundImage", "backgroundPosition", "backgroundPositionX", "backgroundPositionY", "backgroundPositionXValues", "backgroundPositionYValues", "backgroundSize", "backgroundSizeValues", "backgroundRepeat", "backgroundAttachment", "backgroundOrigin", "backgroundClip"],
  "background-position": ["backgroundPosition", "backgroundPositionX", "backgroundPositionY", "backgroundPositionXValues", "backgroundPositionYValues"],
  "background-position-x": ["backgroundPositionX", "backgroundPositionXValues"],
  "background-position-y": ["backgroundPositionY", "backgroundPositionYValues"],
  "background-size": ["backgroundSize", "backgroundSizeValues"],
  font: ["fontSize", "fontFamily", "fontWeight", "fontStyle", "fontStretch", "lineHeight", "lineHeightFactor"],
  "font-width": ["fontStretch"],
  "font-parts": ["lineHeight", "lineHeightFactor"],
  flex: ["flexGrow", "flexShrink", "flexBasis"],
  "flex-flow": ["flexDirection", "flexWrap"],
  gap: ["rowGap", "columnGap", "gap", "rowGapNormal", "columnGapNormal"],
  "grid-gap": ["rowGap", "columnGap", "gap", "rowGapNormal", "columnGapNormal"],
  "row-gap": ["rowGap", "rowGapNormal"],
  "column-gap": ["columnGap", "columnGapNormal"],
  "grid-row-gap": ["rowGap", "rowGapNormal"],
  "grid-column-gap": ["columnGap", "columnGapNormal"],
  "grid-area": ["gridRowStart", "gridColumnStart", "gridRowEnd", "gridColumnEnd"],
  "grid-row": ["gridRowStart", "gridRowEnd"],
  "grid-column": ["gridColumnStart", "gridColumnEnd"],
  "grid": ["gridTemplateColumns", "gridTemplateRows", "gridTemplateAreas", "gridAutoColumns", "gridAutoRows", "gridAutoFlow"],
  "grid-template": ["gridTemplateColumns", "gridTemplateRows", "gridTemplateAreas"],
  "place-content": ["alignContent", "justifyContent"],
  "place-items": ["alignItems", "justifyItems"],
  "place-self": ["alignSelf", "justifySelf"],
  "line-height": ["lineHeight", "lineHeightFactor"],
  "list-style": ["listStyleType", "listStyleImage"],
  "border-radius": ["borderRadius", ...CORNER_FIELDS],
  outline: ["outlineWidth", "outlineStyle", "outlineColor"],
  "text-decoration": ["textDecorationLine", "textDecorationColor", "textDecorationStyle", "textDecorationThickness"],
  "text-decoration-line": ["textDecorationLine"],
  "text-decoration-color": ["textDecorationColor"],
  "text-decoration-style": ["textDecorationStyle"],
  top: ["inset"], right: ["inset"], bottom: ["inset"], left: ["inset"],
});
const BORDER_FIELDS = Object.freeze(["borderSpecifiedWidths", "borderStyles", "borderColors", "borderWidths"]);
// Inputs read from a parent even without an explicit `inherit` declaration.
// Display affects flex/grid item floats; text decorations propagate separately
// from the ordinary inherited properties. Legacy justify-items reads this
// specific parent value, not every parent property. Root font changes affect rem.
// Propagation metadata is per element: equal computed values can have
// different sources (an inherited value and a local override, for example).
const INHERITS_EXPLICITLY = 1, LOCAL_POINTER_EVENTS = 2, INHERITS_CURSOR = 4, INHERITS_POINTER_EVENTS = 8;
const INHERITED_STYLE_FIELDS = [...INHERITED].flatMap(name => PROPERTY_FIELDS[name]
  ?? [INHERITED_FIELDS.get(name) ?? name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())]);
INHERITED_STYLE_FIELDS.push('inheritedKeywords');
const CHILD_STYLE_INPUTS = [...new Set([...INHERITED_STYLE_FIELDS, "display", "contentsParentDisplay", "textDecorations", "justifyItems", "tableCellPadding", "baseSelect"])];

const INITIAL = Object.freeze({
  display: "inline",
  direction: "ltr",
  // text-decoration: this element's own lines ("none" or an array) and color
  // (null = currentColor); textDecorations adds what ancestors propagate.
  textDecorationLine: "none",
  textDecorationColor: null,
  textDecorationStyle: "solid",
  textDecorationThickness: "auto",
  textDecorationInset: Object.freeze([0]),
  textDecorations: null,
  color: "rgba(0, 0, 0, 1)",
  cx: 0, cy: 0, x: 0, y: 0, r: 0, rx: "auto", ry: "auto",
  vectorEffect: "none",
  fill: "rgba(0, 0, 0, 1)",
  stroke: "none",
  strokeWidth: 1,
  d: "", pathLength: "none",
  markerStart: "none", markerMid: "none", markerEnd: "none", paintOrder: "normal",
  shapeRendering: "auto", textRendering: "auto", colorInterpolation: "srgb",
  strokeLinecap: "butt", strokeLinejoin: "miter", strokeMiterlimit: 4,
  strokeDasharray: "none", strokeDashoffset: 0, stopColor: "black", stopOpacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  fillRule: "nonzero",
  accentColor: "auto",
  caretColor: "auto",
  webkitTextStrokeWidth: 0,
  webkitTextStrokeColor: "currentcolor",
  webkitTapHighlightColor: "rgba(0, 0, 0, 0.18)",
  webkitTextFillColor: "currentcolor",
  colorScheme: "light",
  backgroundColor: "rgba(0, 0, 0, 0)",
  imageRendering: "auto",
  objectFit: "fill",
  objectPosition: null,
  webkitFontSmoothing: "auto",
  textSizeAdjust: "auto",
  transitionProperty: "all", transitionDuration: "0s", transitionDelay: "0s", transitionTimingFunction: "ease", transitionBehavior: "normal",
  backgroundImage: null,
  backgroundBlendMode: "normal",
  // Comma-separated, one entry per background-image layer (repeated as needed); null is the initial value.
  backgroundPosition: null,
  backgroundPositionX: '0%',
  backgroundPositionY: '0%',
  backgroundPositionXValues: INITIAL_BACKGROUND_POSITIONS,
  backgroundPositionYValues: INITIAL_BACKGROUND_POSITIONS,
  maskComposite: "add",
  maskMode: "match-source",
  maskClip: "border-box",
  maskOrigin: "border-box",
  maskPosition: Object.freeze([INITIAL_BACKGROUND_POSITIONS, INITIAL_BACKGROUND_POSITIONS]),
  maskImage: "none",
  maskRepeat: "repeat",
  maskSize: INITIAL_BACKGROUND_SIZES,
  backgroundSize: null,
  backgroundSizeValues: INITIAL_BACKGROUND_SIZES,
  backgroundRepeat: null,
  backgroundAttachment: 'scroll',
  backgroundOrigin: 'padding-box',
  backgroundClip: "border-box",
  boxShadow: null,
  fontFamily: Object.freeze(["sans-serif"]),
  fontSize: 16,
  fontWeight: 400,
  fontStyle: "normal",
  fontStretch: 100,
  // null means `line-height: normal`, which layout resolves from font metrics.
  lineHeight: null,
  lineHeightFactor: null,
  textAlign: "start",
  textAlignLast: "auto",
  textIndent: 0,
  writingMode: "horizontal-tb",
  textOrientation: "mixed",
  textTransform: "none",
  letterSpacing: "normal",
  wordSpacing: 0,
  textShadow: null,
  whiteSpace: "normal",
  interestDelayStart:'normal', interestDelayEnd:'normal',
  webkitLineClamp: null,
  webkitBoxOrient: "horizontal",
  listStyleType: "disc",
  listStyleImage: "none",
  margin: Object.freeze([0, 0, 0, 0]),
  padding: Object.freeze([0, 0, 0, 0]),
  width: "auto",
  height: "auto",
  minWidth: "auto",
  maxWidth: "none",
  minHeight: "auto",
  maxHeight: "none",
  boxSizing: "content-box",
  aspectRatio: null,
  // Used border widths (0 where border-style is none/hidden), top/right/bottom/left.
  borderWidths: Object.freeze([0, 0, 0, 0]),
  borderColors: Object.freeze([null, null, null, null]),
  borderStyles: Object.freeze(["none", "none", "none", "none"]),
  borderSpecifiedWidths: Object.freeze([3, 3, 3, 3]),
  outlineWidth: 3,
  outlineStyle: "none",
  outlineColor: 'auto',
  outlineOffset: 0,
  borderImageSource: "none",
  borderImageWidth: "1",
  borderImageOutset: "0",
  borderImageSlice: "100%",
  borderImageRepeat: "stretch",
  borderRadius: 0,
  borderTopLeftRadius: ZERO_RADIUS,
  borderTopRightRadius: ZERO_RADIUS,
  borderBottomRightRadius: ZERO_RADIUS,
  borderBottomLeftRadius: ZERO_RADIUS,
  flexDirection: "row",
  flexWrap: "nowrap",
  justifyContent: "normal",
  alignContent: "normal",
  alignItems: "normal",
  alignSelf: "auto",
  gap: 0,
  rowGap: 0,
  columnGap: 0,
  // Layout uses zero for normal in flex/grid, but CSSOM must distinguish it
  // from an explicitly specified zero length.
  rowGapNormal: true,
  columnGapNormal: true,
  flexGrow: 0,
  flexShrink: 1,
  flexBasis: "auto",
  content: null,
  position: "static",
  anchorName: "none", positionAnchor: "normal", positionArea: "none", positionTryFallbacks: "none", positionVisibility: "anchors-visible",
  willChange: "auto",
  // top/right/bottom/left: "auto", px, or a percentage of the containing block.
  inset: Object.freeze(["auto", "auto", "auto", "auto"]),
  zIndex: "auto",
  order: 0,
  readingFlow: "normal",
  readingOrder: 0,
  transform: null,
  translate: null,
  transformOrigin: initialTransformOrigin,
  perspective: null,
  perspectiveOrigin: initialTransformOrigin,
  justifyItems: "legacy",
  justifySelf: "auto",
  gridTemplateColumns: null,
  gridTemplateRows: null,
  gridTemplateAreas: null,
  gridAutoColumns: Object.freeze([AUTO_TRACK]),
  gridAutoRows: Object.freeze([AUTO_TRACK]),
  gridAutoFlow: Object.freeze({ column: false, dense: false }),
  gridColumnStart: "auto",
  gridColumnEnd: "auto",
  gridRowStart: "auto",
  gridRowEnd: "auto",
  // Painting only: visibility (inherited), group opacity, overflow clipping
  // ("visible" or "clip"), and clip / clip-path rectangles.
  float: "none",
  // Tables: spacing [horizontal, vertical] (inherited), collapse, and cell alignment.
  borderSpacing: Object.freeze([0, 0]),
  borderCollapse: "separate",
  tableLayout: "auto",
  verticalAlign: "baseline",
  visibility: "visible",
  quotes: "auto",
  contentVisibility: "visible",
  contain: "none",
  containIntrinsicWidth: null,
  containIntrinsicHeight: null,
  containerName: "none",
  containerType: "normal",
  filter: "none",
  backdropFilter: "none",
  isolation: "auto",
  mixBlendMode: "normal",
  counterReset: "none", counterIncrement: "none", counterSet: "none",
  appearance: "none",
  // Hit testing only (inherited): "none" lets clicks pass through.
  pointerEvents: "auto",
  cursor: "auto",
  touchAction: "auto",
  userSelect: "auto",
  // Breaking inside words (CSS Text 3 §5): only with these set.
  overflowWrap: "normal",
  wordBreak: "normal",
  lineBreak: "auto",
  opacity: 1,
  backfaceVisibility: "visible",
  transformStyle: "flat",
  overflowX: "visible",
  overflowY: "visible",
  overflowValueX: "visible",
  overflowValueY: "visible",
  // Scroll containers (CSS Overflow 3 §3): "auto" for auto/scroll/overlay,
  // which the user scrolls; "hidden", which only scripts scroll; else null.
  overflowScrollX: null,
  overflowScrollY: null,
  textOverflow: "clip",
  clip: null,
  clipPath: null,
  clipPathValue: "none",
  shapeOutside: "none",
  shapeInside: "auto",
  shapeSubtract: "auto",
  shapeImageThreshold: 0,
  shapeMargin: "0px",
});

// Canonical CSS spellings for the finite set of computed-style slots.
export const initialComputedField = field => INITIAL[field];

// Substitution needs the actual subject. Never put a sibling index into a
// cached specified declaration or a shared animation track.
export function resolveTreeValue(value,contextDepth) {
  if (typeof value!=='string' || value.length<15 || !environment.engine || !/sibling-(?:index|count)\(/i.test(value)) return value;
  const tree = environment.engine.treeCounting ??= new TreeCounting();
  return tree.resolve(value,environment.subject,contextDepth,environment);
}

// Resolve nontrivial numeric keyframes with the same unit conversions and
// property-specific syntax as ordinary declarations. Only scalar slots
// requested by the animation sampler are written on this scratch style.
export function computedAnimationField(style,name,field,raw,parentStyle){
  // A rule/layer rollback in a keyframe targets the live underlying style.
  if(/^revert-(?:rule|layer)$/i.test(raw)){
    if(field==='borderColors')return style.borderColors?.[sideProperties.get(name).index]??style.color;
    if(field==='lineHeight'&&style.lineHeightFactor!=null)return {unit:'number',value:style.lineHeightFactor};
    return style[field];
  }
  if (field === 'borderColors') {
    if (raw === 'inherit') return parentStyle?.borderColors?.[sideProperties.get(name).index] ?? parentStyle?.color ?? INITIAL.color;
    if (raw === 'initial' || raw === 'unset') return style.color;
    const value = borderColor(resolveTreeValue(raw), style.colorScheme);
    return value === null ? style.color : value;
  }
  let sample;
  if(raw==='inherit'||raw==='unset'&&INHERITED.has(name))sample=parentStyle??INITIAL;
  else if(raw==='initial'||raw==='unset')sample=INITIAL;
  else{
    sample={...style,[field]:undefined};
    setProperty(sample,name,resolveTreeValue(raw),parentStyle??INITIAL);
  }
  if(field==='lineHeight'&&sample.lineHeightFactor!=null)return {unit:'number',value:sample.lineHeightFactor};
  return sample[field];
}
const fieldForProperty = new Map(Object.keys(INITIAL).map(field => [
  // Renderer slots start with lowercase webkit; their CSS names still have
  // a leading hyphen, including when copying inherit/initial or resetting all.
  (field.startsWith('webkit') ? '-' : '') + field.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase()), field,
]));

// `all` excludes direction, unicode-bidi and custom properties. Derived
// rendering fields are recomputed from their owners.
const RESET_EXCLUDED_FIELDS = new Set([
  "direction", "textDecorations", "lineHeightFactor", "borderWidths", "borderSpecifiedWidths",
  "borderStyles", "borderColors", "inset", "overflowScrollX", "overflowScrollY", "overflowValueX", "overflowValueY",
  "rowGapNormal", "columnGapNormal",
  "backgroundSizeValues", "backgroundPositionXValues", "backgroundPositionYValues",
]);
const ALL_PROPERTIES = Object.freeze([...fieldForProperty]
  .filter(([property, field]) => property !== 'white-space' && !RESET_EXCLUDED_FIELDS.has(field))
  .map(([property]) => property)
  .concat(["border-width", "border-style", "border-color", "top", "right", "bottom", "left", ...Array.from(keywordProperties.keys()).filter(name=>name!=='unicode-bidi'), ...ruleProperties.keys()]));

// A built-in declaration has the same cascade rank for every element.
function userAgentDeclarations(source) {
  return Array.from(parseDeclarations(source).values(), declaration =>
    Object.freeze({ ...declaration, specificity: -1, order: -1, layer: -Infinity }));
}

function addUserAgentDefaults(declarations, defaults) {
  for (const declaration of defaults) {
    const current=declarations.get(declaration.name);
    if (!current || /^revert$/i.test(current.value)) declarations.set(declaration.name, declaration);
    else if(!current.originFallback&&/(?:var|env|attr|if)\(/i.test(current.value))
      declarations.set(declaration.name,{...current,originFallback:declaration});
  }
}

/**
 * User-agent defaults from the HTML Standard's suggested rendering rules
 * (WHATWG HTML §15.3, CC BY 4.0) for the elements the renderer lays out.
 */
const UA_DECLARATIONS = new Map(Object.entries({
  BODY: "margin: 8px",
  P: "margin: 1em 0",
  H1: "font-size: 2em; font-weight: bold; margin: 0.67em 0",
  H2: "font-size: 1.5em; font-weight: bold; margin: 0.83em 0",
  H3: "font-size: 1.17em; font-weight: bold; margin: 1em 0",
  H4: "font-weight: bold; margin: 1.33em 0",
  H5: "font-size: 0.83em; font-weight: bold; margin: 1.67em 0",
  H6: "font-size: 0.67em; font-weight: bold; margin: 2.33em 0",
  UL: "margin: 1em 0; padding-left: 40px; list-style-type: disc",
  MENU: "margin: 1em 0; padding-inline-start: 40px; list-style-type: disc",
  OL: "margin: 1em 0; padding-left: 40px; list-style-type: decimal",
  DL: "margin: 1em 0",
  DD: "margin-left: 40px",
  BLOCKQUOTE: "margin: 1em 40px",
  FIGURE: "margin: 1em 40px",
  PRE: "margin: 1em 0; font-family: monospace",
  LISTING: "margin: 1em 0; font-family: monospace",
  MARK: "background-color: yellow; color: black",
  CODE: "font-family: monospace",
  IFRAME: "border: 2px inset",
  VIDEO: "object-fit: contain",
  KBD: "font-family: monospace",
  SAMP: "font-family: monospace",
  TT: "font-family: monospace",
  HR: "margin: 0.5em 0; border: 1px solid gray",
  // HTML §15.3.8 tables (vertical-align of rows and groups is inherited by cells).
  TABLE: "border-spacing: 2px; border-collapse: separate",
  THEAD: "vertical-align: middle",
  TBODY: "vertical-align: middle",
  TFOOT: "vertical-align: middle",
  TR: "vertical-align: inherit",
  TD: "padding: 1px; vertical-align: inherit",
  TH: "padding: 1px; vertical-align: inherit; font-weight: bold; text-align: center",
  CAPTION: "text-align: center",
  // HTML §15.3.6 phrasing: B, STRONG, I and EM take their weight and style from the tag itself below.
  SUB: "vertical-align: sub; font-size: smaller",
  SUP: "vertical-align: super; font-size: smaller",
  SMALL: "font-size: smaller",
  BIG: "font-size: larger",
  U: "text-decoration: underline",
  INS: "text-decoration: underline",
  S: "text-decoration: line-through",
  STRIKE: "text-decoration: line-through",
  DEL: "text-decoration: line-through",
  // MathML elements keep their lower-case tag names, so these never match HTML elements.
  // From Chromium's third_party/blink/renderer/core/css/mathml.css (BSD-2-Clause,
  // Copyright (C) 2014 Google Inc., LICENSES/chromium-mathml-css.txt); math-depth,
  // math-style and math-shift are applied
  // by lib/layout/mathml.js instead of the cascade.
  math: "direction: ltr; text-indent: 0; letter-spacing: normal; line-height: normal; word-spacing: normal; font-style: normal; font-weight: normal",
  mtd: "padding: 0.5ex 0.4em; text-align: center",
  mfrac: "padding-left: 1px; padding-right: 1px",
  merror: "border: 1px solid red; background-color: lightyellow",
  mphantom: "visibility: hidden",
  // SVG 2 Appendix D's user-agent style sheet: an embedded svg (never the root here) clips its
  // content to its box, unless a page says overflow: visible (MathJax does, for its glyphs).
  svg: "overflow: hidden",
}).map(([tag, source]) => [tag, userAgentDeclarations(source)]));
/**
 * Form controls (HTML §15.5 describes their rendering only loosely): a 1px
 * gray border, white field background and the 13.33px system font, close to
 * what browsers draw. Checkboxes and radios are 13px boxes; the render tree
 * fills them in when checked.
 */
const CONTROL_FONT = "appearance: auto; font-size: 13.333px; font-family: sans-serif";
const FIELD = `${CONTROL_FONT}; color: black; border: 1px solid #767676; background-color: white`;
const BUTTON_LIKE = `${CONTROL_FONT}; color: black; border: 1px solid #767676; border-radius: 2px; padding: 1px 6px; background-color: #efefef; text-align: center`;
const INPUT_DECORATION_SPACE = userAgentDeclarations("padding-right:18px");
const DISABLED_FIELD = userAgentDeclarations("color:#777; background-color:#f2f2f2; border-color:#bbb");
const DISABLED_INK = userAgentDeclarations("color:#888");
const TIME_FIELDS = {date:124, month:154, week:146, time:99, "datetime-local":206};
const UA_CONTROL_DECLARATIONS = Object.freeze({
  textarea: userAgentDeclarations(`${FIELD}; font-family: monospace; padding: 2px; white-space: pre-wrap; overflow-wrap: break-word; overflow: auto`),
  text: userAgentDeclarations(`${FIELD}; padding: 1px 2px; white-space: pre`),
  checkbox: userAgentDeclarations("appearance: auto; width: 13px; height: 13px; margin: 3px 3px 3px 4px; border: 1px solid #767676; border-radius: 2px; background-color: white; box-sizing: border-box"),
  radio: userAgentDeclarations("appearance: auto; width: 13px; height: 13px; margin: 3px 3px 0 5px; border: 1px solid #767676; border-radius: 50%; background-color: white; box-sizing: border-box"),
  range: userAgentDeclarations(`${CONTROL_FONT};width:129px;height:16px;margin:2px;box-sizing:border-box;vertical-align:middle`),
  color: userAgentDeclarations(`${BUTTON_LIKE};width:50px;height:27px;box-sizing:border-box;vertical-align:middle`),
  file: userAgentDeclarations(`${CONTROL_FONT};width:253px;height:21px;white-space:pre;color:black`),
  ...Object.fromEntries(Object.entries(TIME_FIELDS).map(([type,width])=>[type,
    userAgentDeclarations(`${FIELD};padding:1px 19px 1px 3px;white-space:pre;overflow:hidden;box-sizing:border-box;width:${width}px;height:${type==='time'?24:21}px`)])),
  image: userAgentDeclarations(CONTROL_FONT),
  button: userAgentDeclarations(`${BUTTON_LIKE}; white-space: pre; box-sizing: border-box`),
  select: userAgentDeclarations(`${FIELD}; border-radius: 2px; padding: 0 4px; white-space: pre`),
});
// HTML §15.5. The select and its picker opt in separately. Keep these at UA
// origin so that author longhands can replace individual parts of the face.
const SELECT_FACE = userAgentDeclarations('border:1px solid currentcolor; border-radius:.5em; padding:.25em .5em; gap:.5em; user-select:none; text-align:start; text-transform:none; text-indent:0; min-width:24px; min-height:24px; box-sizing:border-box; cursor:default');
const SELECT_DISABLED = userAgentDeclarations('cursor:not-allowed');
const DEFAULT_CURSOR = userAgentDeclarations('cursor:default');
const TEXT_CURSOR = userAgentDeclarations('cursor:text');
const LINK_CURSOR = userAgentDeclarations('cursor:pointer');
const MENU_BAR = userAgentDeclarations('display:inline-flex; gap:.5em; width:max-content; padding:.25em; border:1px solid currentcolor; border-radius:.25em');
const MENU_LIST = userAgentDeclarations('position:fixed; margin:0; inset:auto; width:max-content; position-area:block-end span-inline-end');
const MENU_NESTED = userAgentDeclarations('position-area:inline-end span-block-end');
const MENU_ITEM = userAgentDeclarations('align-items:center; user-select:none; gap:.5em; min-width:24px; min-height:24px; padding-inline:.5em');
const SELECT_LIST = userAgentDeclarations('overflow:auto; white-space:normal; user-select:none');
const SELECT_OPTION = userAgentDeclarations('min-width:24px; min-height:24px; padding-inline:.5em; gap:.5em; align-items:center; white-space:nowrap');
const PLAIN_OPTION = userAgentDeclarations('padding:0 2px; white-space:nowrap');
const SELECT_LEGEND = userAgentDeclarations('padding-inline:.5em; unicode-bidi:isolate');
const SELECT_PARTS = new Map([
  ['::picker(select)',userAgentDeclarations('appearance:auto; display:block; position:fixed; position-area:self-end span-self-end; position-try-fallbacks:self-start span-self-end, self-end span-self-start, self-start span-self-start; min-width:anchor-size(width); width:fit-content; max-height:50vh; box-sizing:border-box; overflow:auto; border:1px solid CanvasText; background-color:Canvas; color:CanvasText')],
  ['::picker-icon',userAgentDeclarations('display:block; margin-inline-start:auto; content:counter(fake-counter-name, disclosure-open)')],
  ['::checkmark',userAgentDeclarations('content:"✓" / ""')],
]);
const BUTTON_INPUTS = new Set(["button", "submit", "reset"]);
const SVG_PRESENTATION_PROPERTIES = new Set(["font-family", "font-style", "font-size", "font-weight", "text-anchor", "dominant-baseline", "text-orientation", "writing-mode", "vector-effect", "pointer-events", "fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity", "fill-rule", "color", "opacity", "display", "visibility", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "stop-color", "stop-opacity", "cx", "cy", "x", "y", "r", "rx", "ry", "width", "height"]);
for(const name of svgPaintFields.keys())SVG_PRESENTATION_PROPERTIES.add(name);
SVG_PRESENTATION_PROPERTIES.add('marker');
SVG_PRESENTATION_PROPERTIES.add('image-rendering');
// Only geometry attributes on the shapes that define them are presentation
// attributes. Text coordinates, filter regions and nested SVG viewports have
// their own syntax. A number in an attribute is a length in user units.
function svgPresentation(element,name,raw) {
  const tag=element.localName;
  switch(name){
    case 'font-size':break;
    case 'writing-mode': return ({tb:'vertical-rl','tb-rl':'vertical-rl',lr:'horizontal-tb','lr-tb':'horizontal-tb',rl:'horizontal-tb','rl-tb':'horizontal-tb'})[raw]??raw;
    case 'r': if(tag!=='circle')return null;break;
    case 'rx':case 'ry': if(tag!=='rect'&&tag!=='ellipse')return null;break;
    case 'cx':case 'cy': if(tag!=='circle'&&tag!=='ellipse')return null;break;
    case 'x':case 'y':case 'width':case 'height':
      if(tag!=='rect'&&tag!=='use'&&tag!=='image'&&tag!=='foreignObject')return null;
      break;
    default:return raw;
  }
  const text=raw.trim();
  return /^[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?$/i.test(text)?text+'px':text;
}

function normalizeBorderOrGlyphStyle(name, value, allowPending = true) {
  if(name.startsWith('outline'))return normalizeOutline(name,value,allowPending);
  if(name.startsWith('border-image'))return normalizeBorderImage(name,value,allowPending);
  if (name === "-webkit-tap-highlight-color" || name === "-webkit-text-fill-color" || name === "-webkit-text-stroke-color") name = "border-top-color";
  if (name === "-webkit-text-stroke-width") name = "border-top-width";
  return normalizeBorderValue(name, value, allowPending);
}

/** Which UA control defaults an element gets, or null. */
export function controlKind(element) {
  switch (element.tagName) {
    case "TEXTAREA": return "textarea";
    case "SELECT": return "select";
    case "BUTTON": return "button";
    case "INPUT": {
      const type = String(element.getAttribute("type") ?? "text").toLowerCase();
      if (type === "hidden" || type === "image") return type;
      if (type === "range" || type === "color" || type === "file" || Object.hasOwn(TIME_FIELDS,type)) return type;
      if (type === "checkbox" || type === "radio") return type;
      return BUTTON_INPUTS.has(type) ? "button" : "text";
    }
    default: return null;
  }
}

const UA_FOCUS_RING = userAgentDeclarations("outline: 1px auto CanvasText");
// <iframe frameborder="0"> (or "no"): no border in place of the default one.
const UA_FRAMELESS_DECLARATIONS = userAgentDeclarations("border: none");
/** HTML §15.3.4: :link (visited links are not tracked). */
const UA_LINK_DECLARATIONS = userAgentDeclarations("color: #0000EE; text-decoration: underline; cursor: pointer");
const UA_ABBREVIATION = userAgentDeclarations("text-decoration-line: underline; text-decoration-style: dotted");
const UA_PLACEHOLDER = userAgentDeclarations("color: rgb(117, 117, 117)");

const DEFAULT_ENVIRONMENT = Object.freeze({ viewportWidth: 800, viewportHeight: 600, rootFontSize: 16 });
let environment = DEFAULT_ENVIRONMENT;

export class StyleEngine {
  #measureText;
  #inkMetrics;
  #fontMetrics;
  #sampleStyle;
  #samplePseudo;
  #hasPseudoAnimation;
  #finishPseudoAnimations;
  #hasCustomAnimation;
  #canRetainSample;
  #onChanged;
  #variableReads = new WeakMap();
  #deferHidden;
  #hiddenRoots = new WeakSet();
  #hiddenAncestors = new WeakMap();
  #ensured = null;
  #queryContext = null;
  treeCounting = null;
  #usesFontMetrics = false;
  #containerAncestors = null;
  queriedAttributes = new WeakSet();
  scrollStates = new ScrollStateQueries();
  #styles = new WeakMap();
  #customProperties = new WeakMap();
  #customComparison = { key: null };
  #pseudoStyles = new WeakMap();
  #parentDependencies = new WeakMap();
  #document = null;
  #propertyRegistry = null;
  #effectivePropertyRegistry = null;
  #propertyRegistryVersion = 0;
  #sheetProperties = null;
  #propertyContext = null;
  #customValues = null;
  #sheetChanges = null;
  /** Elements computed by the last compute(), and whether it was incremental. */
  restyled = 0;
  // Computation work and changed output are different: a selector can be
  // rechecked while retaining the exact immutable style and pseudo styles.
  changedStyles = 0;
  incremental = false;
  // Parsed and indexed rules for the last style sheet list and viewport:
  // restyles after script changes reuse them instead of re-parsing.
  #ruleCache = { styleSheets: null, key: "", index: null };
  // Parsed rules by sheet text, for the viewport in #parsedSheetsKey.
  #parsedSheets = new Map();
  #parsedSheetsKey = "";
  #shadowRuleCache = new WeakMap();
  #shadowIndexes = new WeakMap();
  #scopeDepths = new WeakMap();
  #hasShadowScopes = false;
  #hasPartRules = false;
  #hasSlottedRules = false;
  #generatedPseudos = new Set();
  #hasMarkerRules = false;
  #hasSelectionRules = false;
  #selectionCache = null;
  #shadowHiddenBoundaries = new WeakSet();
  #shadowScopeRoots = [];
  #shadowHosts = new Set();
  #shadowScopeSignature = [];
  #shadowOutsideDependencies = false;
  #shadowGlobalStates = {defined:false, externalDefined:false, target:false};
  #externalInteractionHosts = [];
  #documentTreeHosts = [];

  // Renderers may defer invisible descendants; standalone callers remain eager.
  constructor({ measureText = null, inkMetrics = null, fontMetrics = null, deferHidden = false, sampleStyle = null, samplePseudo = null, hasPseudoAnimation = null, finishPseudoAnimations = null, hasCustomAnimation = null, canRetainSample = null, onChanged = null } = {}) {
    this.#sampleStyle = sampleStyle;
    this.#samplePseudo = samplePseudo;
    this.#hasPseudoAnimation = hasPseudoAnimation;
    this.#finishPseudoAnimations = finishPseudoAnimations;
    this.#hasCustomAnimation = hasCustomAnimation;
    this.#canRetainSample = canRetainSample;
    this.#onChanged = onChanged;
    this.#inkMetrics = inkMetrics && ((text, style) => {
      this.#usesFontMetrics = true;
      return inkMetrics(text, style);
    });
    this.#fontMetrics = fontMetrics && (style => {
      this.#usesFontMetrics = true;
      return fontMetrics(style);
    });
    this.#deferHidden = deferHidden;
    this.#measureText = measureText && ((text, style) => {
      this.#usesFontMetrics = true;
      return measureText(text, style);
    });
  }

  // Font-relative computed lengths (currently ch) depend on loaded typefaces.
  // Keep this conservative across incremental passes, including var()/pseudo
  // values and a root font-size which can change descendants' rem lengths.
  get usesFontMetrics() { return this.#usesFontMetrics; }

  // Track only ancestors actually consulted by a query or a relative unit.
  // Reading the current maps directly also avoids starting a second hidden
  // subtree traversal while computing a descendant of display:none.
  containerContext(viewport) {
    const observed=this.#containerAncestors??=new WeakSet();
    return new ContainerQueries(viewport,queryLength,element=>{
      observed.add(element);
      return this.#ensured?.styles.get(element)??this.#styles.get(element);
    },element=>this.#ensured?.customProperties.get(element)??this.#customProperties.get(element)??EMPTY_MAP,{
      scrollStates:this.scrollStates,resolveVariables,substitute:substituteVariables,supports:supportsDeclaration,
      registration:name=>this.registeredProperty(name),
    });
  }

  /** Subtree updates still need a full composed traversal at shadow boundaries.
   * An ordinary ancestor's own style can be checked first: unchanged output
   * leaves its shadow descendants intact, changed output propagates below.
   */
  shadowChangesRequireFull(node, selfOnly = false) {
    if (!this.#hasShadowScopes) return false;
    if (this.#shadowOutsideDependencies) return true;
    // For a self-only invalidation in the document, a host or its
    // light-DOM descendants cross a scope. An ordinary ancestor does not.
    if (selfOnly && node?.nodeType === 1 && !node.getRootNode().host) {
      for (let ancestor = node; ancestor; ancestor = ancestor.parentElement)
        if (this.#shadowHosts.has(ancestor)) return true;
      return false;
    }
    return touchesShadowScope(node, this.#shadowScopeRoots);
  }

  #ordinaryShadowAncestor(node) {
    if (node?.nodeType !== 1 || node.getRootNode().host) return false;
    let ancestor = false;
    for (const root of this.#shadowScopeRoots) {
      const host = root.host;
      if (node === host || host.contains(node)) return false;
      ancestor ||= node.contains(host);
    }
    return ancestor;
  }

  /** Cached scoped-selector dependencies for state changes without mutations. */
  shadowObservesState(name) { return Boolean(this.#shadowGlobalStates[name]); }

  definitionCrossesScopes() {
    return this.#shadowGlobalStates.externalDefined ||
      this.#ruleCache.index?.hasPartDependency(this.#document.documentElement, 'defined');
  }

  scopeObservesDefinitions(root) {
    return this.#shadowIndexes.get(root)?.definedDependency;
  }

  collectDocumentTreeHosts(roots) {
    for (const host of this.#documentTreeHosts) roots.add(host);
  }

  // A document ::part selector with structural dependencies can change a
  // subject beyond the renderer's ordinary document invalidation sets.
  canBoundShadowMutations() {
    return this.#shadowOutsideDependencies &&
      !this.#ruleCache.index?.hasPartDependency(this.#document.documentElement, 'documentTree');
  }

  /** Pointer and focus changes preserve slot assignments. Recheck subjects
   * in each affected DOM scope, propagating through slots and nested hosts
   * only when their computed output changes. Cross-scope selectors still
   * require their entire composed subtree, even on an unrelated path. */
  collectShadowInteractions(changed, roots, self) {
    if (this.#ruleCache.index?.hasPartDependency(this.#document.documentElement, 'interaction')) return false;
    for (const host of this.#externalInteractionHosts) roots.add(host);
    const scopes = new Set();
    for (const element of changed) {
      const scope = element.getRootNode();
      if (scope.host) scopes.add(scope);
      const inner = shadowRootFor(element);
      if (inner) scopes.add(inner);
    }
    for (const scope of scopes) {
      if (roots.has(scope.host) || !this.#shadowIndexes.get(scope)?.interaction) continue;
      self.add(scope.host);
      for (const element of scope.querySelectorAll('*')) self.add(element);
    }
    return true;
  }

  /**
   * Computes the document's styles. With `dirty` (elements whose subtree's
   * styles may have changed), only those subtrees are restyled and every
   * other element keeps the style it had: unchanged rules and viewport, the
   * same document, and a styled root are required, else it restyles fully.
   * `restyled` counts computed elements; `changedStyles` counts elements
   * whose computed style or generated pseudo styles actually changed.
   * With explicit `options.reuseUnchangedShadowScopes`, scoped stylesheet
   * changes may retain unrelated styles during a full composed traversal.
   * Both dirty sets must be supplied and contain every ordinary invalidation;
   * a sampler also requires `options.sampleStyleDirty` with every element
   * whose previously sampled style needs a new sample from its base values.
   * Known DOM-only mutations inside existing scopes may additionally supply
   * `options.scopedMutationHosts`: connected outermost hosts whose complete
   * composed subtrees need restyling, even when their stylesheets are unchanged.
   * `options.unchangedOutside` certifies a scope update without mutations
   * or state changes observable by selectors in the other scopes.
   */
  compute(document, styleSheets = [], viewport = {}, dirty = null, selfOnly = null, shadowStyleSheets = null, options = null) {
    if(this.#document&&this.#document!==document)this.scrollStates=new ScrollStateQueries();
    if (this.#document !== document) {this.treeCounting = null;this.#usesFontMetrics = false;this.#containerAncestors=null;}
    const previous = environment;
    environment = {
      engine: this,
      quirks: inQuirksMode(document),
      ancestorMatches: null,
      subject: null,
      pseudo: false,
      queries: null,
      deviceScaleFactor: Number.isFinite(viewport.deviceScaleFactor)&&viewport.deviceScaleFactor>0?viewport.deviceScaleFactor:1,
      viewportWidth: viewport.width ?? DEFAULT_ENVIRONMENT.viewportWidth,
      viewportHeight: viewport.height ?? DEFAULT_ENVIRONMENT.viewportHeight,
      rootFontSize: DEFAULT_ENVIRONMENT.rootFontSize,
      rootLineHeightStyle: INITIAL,
      mobile: viewport.mobile === true,
      measureText: this.#measureText,
      inkMetrics: this.#inkMetrics,
      fontMetrics: this.#fontMetrics,
    };
    this.restyled = 0;
    this.changedStyles = 0;
    let queryRules = null, failed = false;
    if (this.#deferHidden) {
      this.#hiddenAncestors = new WeakMap();
      this.#ensured = { styles: new WeakMap(), customProperties: new WeakMap(),
        pseudoStyles: new WeakMap(), pending: new WeakSet() };
      this.#queryContext = null;
    }
    try {
      const before = this.#ruleCache.index;
      const rules = queryRules = this.#rulesFor(styleSheets);
      const jsRegistry = propertyRegistryFor(document) ?? null;
      const definitions = rules.properties ?? null;
      const propertyContext = (jsRegistry?.size || definitions?.size)
        ? `${environment.viewportWidth}x${environment.viewportHeight}:${document.baseURI}` : null;
      const sameRegistrations = jsRegistry === this.#propertyRegistry
        && (jsRegistry?.version ?? 0) === this.#propertyRegistryVersion
        && definitions === this.#sheetProperties && this.#document === document;
      if (!sameRegistrations || propertyContext !== this.#propertyContext) {
        this.#propertyRegistry = jsRegistry;
        this.#sheetProperties = definitions;
        this.#propertyContext = propertyContext;
        this.#propertyRegistryVersion = jsRegistry?.version ?? 0;
        let registry = jsRegistry;
        if (definitions?.size) {
          registry = new Map();
          for (const definition of definitions.values()) {
            const compiled = compilePropertyRule(definition.nameText, definition.descriptors,
              {supports:supportsDeclaration,baseURL:document.baseURI});
            if (compiled) registry.set(compiled.name, compiled);
          }
          if (jsRegistry) for (const entry of jsRegistry.values()) registry.set(entry.name, entry);
        }
        registry = computedPropertyInitials(registry, propertyContext, {
          supports:supportsDeclaration,baseURL:document.baseURI,
          resolveRelative:value=>computedNumericLength(value,INITIAL),
        });
        const reuseValues = sameRegistrations && canReusePropertyValues(this.#effectivePropertyRegistry, registry);
        this.#effectivePropertyRegistry = registry;
        if (!reuseValues) dirty = null;
        // Without local variables only the registry's computed defaults
        // and the immutable parent map determine the result. In particular,
        // siblings can share a copy that resets non-inheriting properties.
        const defaults = registry?.size ? new WeakMap() : null;
        this.#customValues = registry?.size ? (inherited, declarations, parentStyle) => {
          const defaultsOnly = declarations.hasCustomProperties === false;
          if (defaultsOnly) {
            const cached = defaults.get(inherited);
            if (cached) return cached;
          }
          let fontContext, lineContext;
          function fontFor(lookup) {
            if (fontContext) return fontContext;
            const size = declarations.get('font-size'), font = declarations.get('font');
            const winner = font && (!size || compareDeclarations(font,size)>0) ? font : size;
            fontContext = lookup.dependency('font-size', () => {
              const context = {...(parentStyle ?? INITIAL)};
              if (winner === font && font) {
                const value = resolvedFontValue(font.value,lookup), parsed = parseFontShorthand(value);
                if (CSS_WIDE_KEYWORDS.has(value)) setProperty(context,'font-size',value,parentStyle);
                else if (parsed) setProperty(context,'font-size',parsed.size,parentStyle);
              } else if (size) applyDeclaration(context,size,lookup,parentStyle);
              return context;
            });
            if (!fontContext) {
              fontContext = {...(parentStyle ?? INITIAL)};
              // Only this element's cascaded copy changes; never mutate the
              // author's CSSOM or shared cached declaration records.
              if (winner) declarations.set(winner.name,{...winner,value:'unset'});
            }
            return fontContext;
          }
          function lineFor(lookup) {
            if (lineContext) return lineContext;
            // lh has both native dependencies, including a fixed px height.
            // Root rlh follows the same graph, unlike descendants' root units.
            const font = fontFor(lookup),winner = lineHeightDeclaration(declarations);
            lineContext = lookup.dependency('line-height', () => {
              const context = {...font};
              applyRegisteredFontTraits(context,declarations,lookup,parentStyle);
              applyCascadedLineHeight(context,declarations,lookup,parentStyle);
              return context;
            });
            if (!lineContext) {
              lineContext = {...font};
              copyProperty(lineContext,'line-height',parentStyle ?? INITIAL);
              if (winner) declarations.set(winner.name,{...winner,value:'unset'});
            }
            return lineContext;
          }
          const result = registeredCustomProperties(inherited, declarations, registry, substituteVariables, {
            supports:supportsDeclaration, currentColor:parentStyle?.color,baseURL:document.baseURI,
            resolveScheme(lookup){
              const declaration=declarations.get('color-scheme');
              if(!declaration)return parentStyle?.colorScheme??INITIAL.colorScheme;
              const style={colorScheme:parentStyle?.colorScheme??INITIAL.colorScheme};
              applyDeclaration(style,declaration,lookup,parentStyle);
              return style.colorScheme;
            },
            resolveRelative(value, lookup) {
              const rootRem = !parentStyle && value === '1rem';
              if (value === '1lh' || !parentStyle && value === '1rlh')
                return computedLineHeight(lineFor(lookup));
              // Viewport units and a descendant's rem/rlh do not depend on
              // this element's font. Resolve local native values only on use.
              if (!rootRem && !/^1(?:em|ex|ch)$/.test(value))
                return computedNumericLength(value,parentStyle ?? INITIAL);
              const font = fontFor(lookup);
              return rootRem ? font.fontSize : computedNumericLength(value,font);
            },
          });
          if (defaultsOnly) defaults.set(inherited, result);
          return result;
        } : null;
      }

      // The renderer has verified both the composed structure and the sheet
      // lists. Keep rule indexes, slot boundaries and scoped metadata intact.
      if (options?.stableComposition && before === rules && this.#document === document &&
          dirty instanceof Set && selfOnly instanceof Set && options.sampleStyleDirty instanceof Set &&
          this.#styles.has(document.documentElement)) {
        this.#selectionCache = null;
        this.#visitStableComposition(document.documentElement, rules, dirty, selfOnly, options.sampleStyleDirty);
        return this;
      }
      this.#generatedPseudos = new Set(rules.generatedPseudos);
      this.#hasMarkerRules = rules.hasPseudo('marker');
      this.#hasSelectionRules = rules.hasPseudo('selection');
      this.#selectionCache = null;
      if (!this.#deferHidden) this.#queryContext = null;
      const previousShadowSignature = this.#shadowScopeSignature;
      const previousShadowOutside = this.#shadowOutsideDependencies;
      const mutationHosts = options?.scopedMutationHosts;
      const mutationScopesRequested = mutationHosts !== undefined;
      const knownMutationHosts = !mutationScopesRequested || mutationHosts instanceof Set
        && [...mutationHosts].every(host => {
          if (host?.nodeType !== 1 || !host.isConnected || host.ownerDocument !== document
            || host.getRootNode() !== document || !shadowRootFor(host)
            || !shadowStyleSheets?.has(shadowRootFor(host))) return false;
          // Both nested shadow trees and light-DOM hosts must be represented by
          // their outermost host so slot membership changes stay within it.
          for (let ancestor = host.parentElement; ancestor; ancestor = ancestor.parentElement)
            if (shadowRootFor(ancestor)) return false;
          return true;
        });
      // A renderer may distinguish a scoped stylesheet/structure change from
      // an unknown full invalidation. Only explicit, complete dirty sets let
      // the full composed traversal retain unaffected computed styles.
      const reuseCandidate = options?.reuseUnchangedShadowScopes === true
        && dirty instanceof Set && selfOnly instanceof Set
        && knownMutationHosts
        && this.#document === document && (before === rules || this.#sheetChanges !== null)
        && (!this.#sampleStyle || options.sampleStyleDirty instanceof Set);
      const changedRoots = reuseCandidate ? new Set(dirty) : null;
      this.#shadowIndexes = new WeakMap();
      this.#scopeDepths = new WeakMap();
      const hadShadowScopes = this.#hasShadowScopes;
      this.#hasShadowScopes = Boolean(shadowStyleSheets?.size);
      this.#shadowHiddenBoundaries = new WeakSet();
      this.#shadowScopeRoots = [...shadowStyleSheets?.keys() ?? []];
      this.#shadowHosts = new Set(this.#shadowScopeRoots.map(root => root.host));
      this.#shadowOutsideDependencies = false;
      this.#hasPartRules = rules.hasParts;
      this.#hasSlottedRules = false;
      this.#shadowGlobalStates = {defined:false, externalDefined:false, target:false};
      this.#externalInteractionHosts = [];
      this.#documentTreeHosts = [];
      const shadowSignature = [];
      if (hadShadowScopes !== this.#hasShadowScopes) dirty = null;
      if (this.#hasShadowScopes) {
        const key = this.#ruleCache.key;
        // A single insertion may instantiate hundreds of components with
        // identical sheets. Share only the ordered rule buckets. Matching
        // still receives a distinct scope, including for :host and slots.
        const indexes = new Map();
        for (const [scope, sheets] of shadowStyleSheets) {
          if (this.#deferHidden) {
            // Hidden queries currently follow DOM parents. Keep composed-tree
            // crossings eager, without disabling deferral in unrelated DOM
            // subtrees merely because the page contains a custom element.
            for (let node = scope.host; node; node = node.parentElement)
              this.#shadowHiddenBoundaries.add(node);
            for (const node of scope.host.querySelectorAll('*'))
              this.#shadowHiddenBoundaries.add(node);
          }
          let cached = this.#shadowRuleCache.get(scope);
          if (!cached || cached.key !== key || cached.sheets.length !== sheets.length
            || sheets.some((sheet, index) => sheet !== cached.sheets[index])) {
            let branch = indexes;
            for (const sheet of sheets) {
              if (!branch.has(sheet)) branch.set(sheet, new Map());
              branch = branch.get(sheet);
            }
            let index;
            if (branch.index) index = new RuleIndex([], scope, branch.index);
            else {
              const parsed = this.#parseSheets(sheets, key, true);
              index = new RuleIndex(parsed.flat(), scope);
              index.positionTries = parsed.positionTries;
              branch.index = index;
            }
            cached = {sheets: [...sheets], key, index};
            this.#shadowRuleCache.set(scope, cached);
          }
          for (const pseudo of cached.index.generatedPseudos) this.#generatedPseudos.add(pseudo);
          this.#hasMarkerRules ||= cached.index.hasPseudo('marker');
          this.#hasSelectionRules ||= cached.index.hasPseudo('selection');
          this.#shadowIndexes.set(scope, cached.index);
          this.#hasPartRules ||= cached.index.hasParts;
          this.#hasSlottedRules ||= cached.index.hasSlotted;
          shadowSignature.push(scope, cached.index);
          this.#shadowOutsideDependencies ||= cached.index.outsideDependencies;
          this.#shadowGlobalStates.defined ||= cached.index.definedDependency;
          this.#shadowGlobalStates.externalDefined ||= cached.index.externalDefined;
          this.#shadowGlobalStates.target ||= cached.index.targetDependency;
          if (cached.index.interaction === 'external') this.#externalInteractionHosts.push(scope.host);
          if (cached.index.documentTree) this.#documentTreeHosts.push(scope.host);
        }
      }
      const shadowChanged = shadowSignature.length !== previousShadowSignature.length
        || shadowSignature.some((value, index) => value !== previousShadowSignature[index]);
      // DOM changes can alter composed membership without changing a sheet.
      // Always rebuild the maps for this explicit structural request, including
      // malformed metadata: it must never fall through to an empty dirty pass.
      if (shadowChanged || mutationScopesRequested) dirty = null;
      this.#shadowScopeSignature = shadowSignature;
      const root = document.documentElement;
      let scopedReuse = null;
      if (reuseCandidate && (shadowChanged || mutationHosts?.size > 0 || options.unchangedOutside === true)
        && root && this.#styles.has(root)
        && (!previousShadowOutside && !this.#shadowOutsideDependencies ||
          options.unchangedOutside === true && !mutationHosts?.size)) {
        // A newly added ordinary document sheet can arrive with a component's
        // first shadow root. Restyle its matching subjects and descendants as
        // well as the changed scopes. Global or ambiguous sheet changes still
        // require a full cascade, including definitions without selectors.
        const sheetRoots = before === rules ? [] : this.#elementsForSheetChanges(document);
        if (sheetRoots) for (const node of sheetRoots) changedRoots.add(node);
        if (mutationHosts) for (const host of mutationHosts) changedRoots.add(host);
        const previousScopes = new Map();
        for (let index = 0; index < previousShadowSignature.length; index += 2)
          previousScopes.set(previousShadowSignature[index], previousShadowSignature[index + 1]);
        for (let index = 0; index < shadowSignature.length; index += 2) {
          const scope = shadowSignature[index];
          if (previousScopes.get(scope) !== shadowSignature[index + 1]) changedRoots.add(scope.host);
          previousScopes.delete(scope);
        }
        for (const scope of previousScopes.keys()) changedRoots.add(scope.host);
        // Mutation records can refer to a ShadowRoot rather than its host.
        // Its composed children are reached through the host, never by visiting
        // the root object itself. Other non-element inputs lack a safe boundary.
        let knownRoots = sheetRoots !== null;
        for (const node of [...changedRoots, ...selfOnly]) {
          if (node?.nodeType === 1) continue;
          if (node?.host?.nodeType === 1) { changedRoots.delete(node); changedRoots.add(node.host); }
          else { knownRoots = false; break; }
        }
        if (knownRoots) scopedReuse = {roots: changedRoots, self: selfOnly, samples: options.sampleStyleDirty};
      }
      // Stable composed tree and no change to external shadow dependencies.
      // Keep the ordinary selector invalidation sets. Propagate changed
      // outputs through composed children just like scoped mutation reuse.
      if (options?.samplesOnly && dirty?.size === 0 && !shadowChanged && !mutationScopesRequested &&
          before === rules && dirty instanceof Set && selfOnly instanceof Set &&
          options.sampleStyleDirty instanceof Set && this.#document === document &&
          root && this.#styles.has(root)) {
        this.#visitStableComposition(root, rules, dirty, selfOnly, options.sampleStyleDirty);
        return this;
      }
      if (dirty !== null && rules !== before) {
        const affected = this.#elementsForSheetChanges(document);
        dirty = affected ? new Set([...dirty, ...affected]) : null;
      }
      // Changed subtrees must stay disjoint from shadow boundaries. Ordinary
      // ancestor self checks (often focus-within) may stay incremental when
      // scoped selectors cannot observe non-style ancestor state. They use
      // composed child traversal below if any computed output changes.
      if (dirty !== null && ([...dirty].some(node => this.shadowChangesRequireFull(node))
        || [...selfOnly ?? []].some(node => this.shadowChangesRequireFull(node, true)))) dirty = null;
      const incremental = dirty !== null && this.#document === document
        && Boolean(root) && this.#styles.has(root) && !dirty.has(root);
      this.incremental = incremental;
      if (!incremental) {
        // Recompute every element into fresh maps so detached nodes lose their
        // styles. On the same document, the prior pass can supply equal immutable
        // identities for render/layout reuse. Keep this fallback local to the
        // traversal, including when a callback starts another compute().
        const previousMaps = this.#document === document ? {
          styles: this.#styles, customProperties: this.#customProperties, pseudoStyles: this.#pseudoStyles,
          parentDependencies: this.#parentDependencies,
        } : null;
        this.#styles = new WeakMap();
        this.#customProperties = new WeakMap();
        this.#pseudoStyles = new WeakMap();
        this.#parentDependencies = new WeakMap();
        if (this.#deferHidden) this.#hiddenRoots = new WeakSet();
        this.#document = document;
        if (root) {
          if (scopedReuse) this.#visitWithScopedReuse(root, null, null, rules, previousMaps, scopedReuse);
          else this.#visit(root, null, null, rules, undefined, previousMaps);
        }
        return this;
      }
      // rem units resolve against the root's font size, which is unchanged.
      environment = { ...environment, rootFontSize: this.#styles.get(root).fontSize,
        rootLineHeightStyle: this.#styles.get(root) };
      // Restyle from the nearest ancestor that has a style (new subtrees have
      // none); many roots inside one new subtree share that start.
      const dirtyRoots = topmostConnected(dirty, root);
      let promoted = false;
      for (let index = 0; index < dirtyRoots.length; index++) {
        const element = dirtyRoots[index];
        let start = element;
        while (start !== root && !this.#styles.has(start.parentElement)) start = start.parentElement;
        if (start !== element) {
          dirtyRoots[index] = start;
          promoted = true;
        }
      }
      if (dirtyRoots.includes(root)) {
        this.#visit(root, null, null, rules);
        return this;
      }
      if (selfOnly?.has(root)) {
        // A root-only selector/attribute change may leave its computed values
        // unchanged. Check it like other self-only elements before cascading
        // through the document; other dirty subtrees still need their pass.
        // The root's own font-size rem units use the initial font size, not
        // the previous generation's root size. #styleOne then sets the basis
        // used by descendants, including a necessary full subtree restyle.
        environment = { ...environment, rootFontSize: DEFAULT_ENVIRONMENT.rootFontSize, rootLineHeightStyle: INITIAL };
        // With stable rules and only self invalidations, propagate variable
        // reads selectively. The loop below still checks each dirty subject.
        if (this.#restyleSelf(root, rules, undefined, before === rules && dirty.size === 0)) return this;
      }
      const topmost = promoted ? topmostConnected(new Set(dirtyRoots), root) : dirtyRoots;
      const siblings = {};
      for (const start of topmost) {
        const parent = start.parentElement;
        if (this.#deferHidden && this.#hiddenBoundary(parent)) continue;
        const ancestors = this.#ancestorsOf(start, siblings);
        this.#visit(start, this.#styles.get(parent), this.#customProperties.get(parent) ?? EMPTY_MAP, rules, ancestors);
      }
      // Elements whose own matches may have changed (:empty, :first-child,
      // ...) and that no restyled subtree covered.
      const covered = new Set(topmost);
      for (const element of selfOnly ?? []) {
        if (!element || element.nodeType !== 1 || !root.contains(element) || !this.#styles.has(element.parentElement)) continue;
        let inside = false;
        if (covered.size) {
          for (let node = element; node && !inside; node = node.parentElement) inside = covered.has(node);
        }
        if (!inside) this.#restyleSelf(element, rules, undefined, dirty.size === 0 && selfOnly.size === 1 && before === rules, siblings);
      }
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Never keep per-pass :has() answers in a deferred query environment.
      environment.ancestorMatches=undefined;
      if ((this.#deferHidden || this.#hasSelectionRules) && !failed && this.#document === document) {
        this.#queryContext = { rules: queryRules, environment: { ...environment,
          rootFontSize: this.#styles.get(document.documentElement)?.fontSize ?? DEFAULT_ENVIRONMENT.rootFontSize,
          rootLineHeightStyle: this.#styles.get(document.documentElement) ?? INITIAL } };
      }
      environment = previous;
    }
    return this;
  }

  #rulesFor(styleSheets) {
    const key = `${environment.viewportWidth}x${environment.viewportHeight}${environment.mobile ? ":mobile" : ""}${environment.quirks ? ":quirks" : ""}`;
    const cache = this.#ruleCache;
    this.#sheetChanges = null;
    if (cache.styleSheets !== styleSheets || cache.key !== key || cache.length !== styleSheets.length
      || styleSheets.some((source, index) => source !== cache.sources[index])) {
      const perSheet = this.#parseSheets(styleSheets, key);
      // A newly appended sheet cannot change earlier bucket membership when
      // its prefix still uses exactly the same rule arrays in cascade order.
      const append = cache.index && cache.key === key && perSheet.length > cache.perSheet.length
        && cache.perSheet.every((rules, i) => rules === perSheet[i]);
      const rules = (append ? perSheet.slice(cache.perSheet.length) : perSheet).flat();
      // Only ordinary additions can be located from the current DOM. Removed
      // rules may no longer match after a simultaneous class/structure change;
      // definitions and reordered rules may affect unrelated elements too.
      if (cache.index && cache.key === key) this.#sheetChanges = diffSheets(cache, styleSheets, perSheet, this.#parsedSheets);
      this.#ruleCache = { styleSheets, sources: [...styleSheets], key, length: styleSheets.length,
        index: new RuleIndex(rules, null, append ? cache.index : null), perSheet };
      this.#ruleCache.index.positionTries = perSheet.positionTries;
      this.#ruleCache.index.properties = perSheet.properties;
    }
    return this.#ruleCache.index;
  }

  /**
   * Each sheet's rules, in cascade order. A sheet is parsed once per text
   * (and viewport) with layers of its own; putting a list together only
   * renumbers the rules and merges the sheets' layer trees in order, so a
   * script adding one <style> does not re-parse every other sheet. Of
   * identical sheets only the last copy's rules are kept, as each beats the
   * same rule of an earlier copy (the earlier copy still declares its layers
   * first); a sheet with anonymous layers is kept in every copy, since under
   * !important an earlier anonymous layer wins.
   */
  #parseSheets(styleSheets, key, copyRules = false) {
    if (this.#parsedSheetsKey !== key) {
      this.#parsedSheets = new Map();
      this.#parsedSheetsKey = key;
    }
    const parsed = this.#parsedSheets;
    const entries = styleSheets.map((source) => {
      let entry = parsed.get(source);
      if (entry) parsed.delete(source);
      else {
        const counter = { order: 0 };
        const rules = parseStyleSheet(source, environment, counter);
        entry = { rules, properties:counter.properties, positionTries:counter.positionTries, layers: counter.layers.children.size ? counter.layers : null,
          localCascadeOnly: counter.localCascadeOnly === true };
        entry.anonymousLayers = entry.layers !== null && hasAnonymousLayer(entry.layers);
      }
      parsed.set(source, entry); // most recently used last
      return entry;
    });
    for (const source of parsed.keys()) {
      if (parsed.size <= MAX_PARSED_SHEETS + styleSheets.length) break;
      parsed.delete(source);
    }
    const last = new Map();
    entries.forEach((entry, index) => last.set(entry, index));
    const root = newLayer(null);
    const layerOf = new Map();
    let order = 0;
    const perSheet = entries.map((entry, index) => {
      if (entry.layers) mergeLayers(entry.layers, root, layerOf);
      const lastCopy = last.get(entry) === index;
      if (!lastCopy && !entry.anonymousLayers) return [];
      // Each kept copy but the last gets rule objects of its own.
      const rules = lastCopy && !copyRules ? entry.rules : entry.rules.map((rule) => rule.copy());
      for (const rule of rules) {
        rule.order = order++;
        rule.layer = rule.layerNode ? layerOf.get(rule.layerNode) : Infinity;
      }
      return rules;
    });
    if (root.children.size) {
      rankLayerTree(root);
      for (const rules of perSheet) for (const rule of rules) if (rule.layerNode) rule.layer = rule.layer.rank;
    }
    for (const entry of entries) if (entry.properties) {
      perSheet.properties ??= new Map();
      for (const definition of entry.properties) {
        const rank = definition.layer ? layerOf.get(definition.layer).rank : Infinity;
        const previous = perSheet.properties.get(definition.name);
        if (!previous || rank >= previous.rank) perSheet.properties.set(definition.name, {...definition,rank});
      }
    }
    // Ordinary sheet additions do not change already parsed @property rules.
    // Preserve the merged registry identity so compute() can retain its
    // compiled registrations and selector-only invalidation.
    const priorProperties = this.#ruleCache.index?.properties;
    if (samePropertyDefinitions(priorProperties, perSheet.properties)) perSheet.properties = priorProperties;
    for (const entry of entries) if (entry.positionTries) {
      perSheet.positionTries ??= new Map();
      for (const [name, block] of entry.positionTries) perSheet.positionTries.set(name,block);
    }
    return perSheet;
  }

  /** Subjects of safely added document rules, or null when their effects are unknown. */
  #elementsForSheetChanges(document) {
    const changes = this.#sheetChanges;
    if (!changes) return null;
    const elements = new Set();
    if (!changes.rules.length || !document.documentElement) return elements;
    let ordinary = changes.rules;
    if (ordinary.some(rule => rule.partSelector)) {
      // A document ::part() can only see a part exposed by a host in this
      // document tree. Match the same host prefix as the cascade. Invalidate
      // its whole composed subtree, including parts forwarded by inner hosts.
      const hosts = [];
      try {
        for (const rule of ordinary) if (rule.partSelector) {
          if (hosts.length >= MAX_SHEET_CHANGE_RULES) return null;
          const selector = rule.shadowCompiled ?? compileShadowSelector(document.documentElement, rule.selector);
          if (!selector?.part) return null;
          hosts.push({compiled:selector.compiled});
        }
        for (const host of this.#shadowHosts)
          if (host.getRootNode() === document && hosts.some(selector => matchesShadowSelector(host, selector, null)))
            elements.add(host);
      } catch { return null; }
      ordinary = ordinary.filter(rule => !rule.partSelector);
      if (!ordinary.length) return elements;
    }
    let matchesSubject;
    // For a large addition, collect possible subjects in a single DOM walk.
    // The cascade already established these necessary keys. Extra candidates
    // are safe: the normal restyle will evaluate their complete selectors.
    if (ordinary.length > MAX_SHEET_CHANGE_RULES) {
      const keys = { id: new Set(), class: new Set(), tag: new Set(), attr: new Set() };
      for (const rule of ordinary) {
        if (!rule.subjectKeys?.length) return null;
        for (const { kind, name } of rule.subjectKeys) keys[kind].add(name);
      }
      matchesSubject = element => keys.id.size && keys.id.has(elementIdKey(element))
        || keys.tag.size && keys.tag.has(element.localName?.toLowerCase())
        || keys.class.size && selectorClassEntry(element).tokens.some(name => keys.class.has(name))
        || keys.attr.size && selectorAttributeNames(element).some(name => keys.attr.has(name));
    } else {
      const rules = [...new Map(ordinary.map(rule => [rule.selector, rule])).values()];
      // Use the cascade's exact matcher for :scope and pseudo-element origins.
      matchesSubject = element => rules.some(rule => matchesSelector(element, rule));
    }
    const pending = [document.documentElement];
    while (pending.length) {
      const element = pending.pop();
      if (matchesSubject(element)) elements.add(element);
      // Document sheets do not cross shadow roots. A matching host is a dirty
      // subtree, so its inherited values still reach every composed descendant.
      for (const child of element.children) pending.push(child);
    }
    return elements;
  }

  get(element) {
    // Connected nodes excluded from the flat tree (unslotted light children
    // and inactive fallback content) have no resolved CSSOM declaration.
    return (this.#ensureHidden(element)?.styles ?? this.#styles).get(element) ?? (this.#hasShadowScopes ? null : INITIAL);
  }

  // SVG DOM lengths need the same font metrics and root/viewport sizes as
  // CSS, even when accessed between a style mutation and the next layout.
  unitSize(element,unit) {
    const style=element?this.get(element):INITIAL,context=this.#queryContext;
    if(!style||!context)return NaN;
    const previous=environment;
    environment=context.environment;
    try{return computedLength('1'+unit,style);}
    finally{environment=previous;}
  }

  /** Effective stylesheet and script registration after the last style update. */
  registeredProperty(name) {
    return this.#effectivePropertyRegistry?.get(name);
  }

  /** An element's custom properties (--*), name to value text, inherited ones included. */
  customPropertiesOf(element) {
    return (this.#ensureHidden(element)?.customProperties ?? this.#customProperties).get(element) ?? EMPTY_MAP;
  }

  /** Generated box styles and the resolved highlight for explicit CSSOM reads. */
  getPseudo(element, pseudo) {
    if (pseudo==='selection') {
      const style=this.get(element);
      if (!style) return null;
      const record=this.#selectionRecord(element),paint=record?.paint;
      return {...style,...record?.text,color:paint?.color??style.color,backgroundColor:paint?.backgroundColor??INITIAL.backgroundColor};
    }
    return this.pseudoStylesOf(element)?.[pseudo] ?? null;
  }

  // Highlights inherit both colors from the parent's highlight, but
  // currentColor and custom properties use the originating element. Resolve
  // only queried/selected branches, keeping ::selection out of normal layout.
  get hasSelectionRules() { return this.#hasSelectionRules; }
  selectionColors(element) {
    return this.#hasSelectionRules && element ? this.#selectionRecord(element)?.paint ?? null : null;
  }
  #selectionRecord(element) {
    const context=this.#queryContext;
    if (!this.#hasSelectionRules || !context) return null;
    const cache=this.#selectionCache??=new WeakMap();
    if (cache.has(element)) return cache.get(element);
    const path=[];
    let ancestor=element;
    while (ancestor && !cache.has(ancestor)) {
      path.push(ancestor);
      ancestor=this.#hasShadowScopes ? composedParentElement(ancestor) : ancestor.parentElement;
    }
    let inherited=cache.get(ancestor);
    const previous=environment;
    environment={...context.environment,pseudo:true};
    try {
      for (let i=path.length-1;i>=0;i--) {
        const node=path[i],style=this.get(node);
        if (!style) continue;
        environment.subject=node;
        const declarations=this.#declarationsFor(node,context.rules,'selection',elementKeys(node),this.#ancestorsOf(node));
        const base=this.customPropertiesOf(node);
        const custom=this.#customValues ? this.#customValues(base,declarations,style) : withCustomProperties(base,declarations);
        const foreground=declarations.get('color'),background=declarations.get('background-color');
        const color=highlightColor(foreground,custom,style,inherited?.color??'currentcolor',INITIAL.color);
        const backgroundColor=highlightColor(background,custom,style,inherited?.backgroundColor??INITIAL.backgroundColor,INITIAL.backgroundColor);
        // UA highlight colors are paired. Supplying either color disables
        // both defaults, including for descendants that inherit the pair.
        const ink=usedHighlightColor(color,style,style.color);
        const paint=foreground || background || inherited?.paint ? {
          color:ink, backgroundColor:usedHighlightColor(backgroundColor,style,ink),
        } : null;
        const text=highlightTextStyle(declarations,custom,style,inherited?.text);
        inherited={color,backgroundColor,paint,custom,text};
        cache.set(node,inherited);
      }
    } finally { environment=previous; }
    return inherited;
  }

  // Only active captions need a WebVTT cascade. The media element
  // matches the outer selector, individual cue nodes match the argument.
  cueStyler(element) {
    const context=this.#queryContext;
    if (!context || !element) return null;
    const rules=this.#hasShadowScopes && element.getRootNode().host
      ? this.#shadowIndexes.get(element.getRootNode()) : context.rules;
    if (!rules?.hasPseudo('cue')) return null;
    const keys=elementKeys(element), ancestors=this.#ancestorsOf(element);
    const custom=this.customPropertiesOf(element), scheme=this.get(element)?.colorScheme;
    return (node, root, inherited) => {
      const previous=environment;
      environment={...context.environment,subject:element,pseudo:true};
      try {
        const declarations=this.#declarationsFor(element,context.rules,'cue',{...keys,node,root},ancestors);
        if (!declarations.size) return inherited;
        const value=name=>{
          const raw=declarations.get(name)?.value;
          return raw && substituteVariables(raw,custom);
        };
        const style={...inherited};
        const color=value('color'), background=value('background-color');
        if(color)style.color=resolvedColor(color,scheme,style.color)??style.color;
        if(background)style.background=resolvedColor(background,scheme,style.color)??style.background;
        const weight=value('font-weight'), slant=value('font-style');
        if(weight)style.bold=weight==='bold'||Number(weight)>=600;
        if(slant)style.italic=slant==='italic'||slant==='oblique';
        return style;
      } finally {environment=previous;}
    };
  }
  // Compute text pseudo styles only on explicit reads, never during ordinary layout.
  hasTextPseudoRules() {
    const rules = this.#queryContext?.rules;
    return rules?.hasPseudo("first-line") || rules?.hasPseudo("first-letter");
  }
  getResolvedPseudo(element, pseudo) {
    return this.getPseudo(element,pseudo)??this.#queryPseudo(element,pseudo)?.style??null;
  }
  customPropertiesOfPseudo(element,pseudo) {
    if(pseudo==='selection')return this.#selectionRecord(element)?.custom??this.customPropertiesOf(element);
    return this.#queryPseudo(element,pseudo)?.custom??EMPTY_MAP;
  }
  #queryPseudo(element,pseudo) {
    const context=this.#queryContext,style=this.get(element);
    if(!context||!style||!['before','after','backdrop','first-letter','first-line','marker','placeholder','file-selector-button','details-content','picker(select)','picker-icon','checkmark'].includes(pseudo))return null;
    const previous=environment;environment={...context.environment,subject:element,pseudo:true};
    try {
      const declarations=this.#declarationsFor(element,context.rules,pseudo,elementKeys(element),this.#ancestorsOf(element));
      return this.#computePseudo(element,pseudo,style,declarations,this.customPropertiesOf(element),{inheritsParent:false,variableReads:null},true,true);
    }finally{environment=previous;}
  }
  #computePseudo(element,pseudo,parentStyle,declarations,parentCustom,dependencies,sample=true,includeCustom=false,baseStyle=null,baseCustom=null) {
    let custom=baseCustom??(this.#customValues?this.#customValues(parentCustom,declarations,parentStyle):withCustomProperties(parentCustom,declarations));
    const node=pseudoElement(pseudo);
    if (pseudo === 'backdrop' && isFullscreenElement(element)) node.fullscreenBackdrop = true;
    let style=baseStyle??computeElementStyle(node,parentStyle,declarations,custom,dependencies,false,true);
    if(sample&&this.#samplePseudo&&(style.cssAnimationLonghands?.name||!this.#hasPseudoAnimation||this.#hasPseudoAnimation(element))) {
      let context=null;
      if(this.#hasCustomAnimation?.(element,style,'::'+pseudo)) {
        const underlying=custom,registry=this.#effectivePropertyRegistry;
        const options={supports:supportsDeclaration,currentColor:style.color,baseURL:this.#document.baseURI,
          resolveRelative:value=>computedNumericLength(value,style)};
        context={underlying,declarations,registration:name=>registry?.get(name),protected:name=>Boolean(declarations.get(name)?.important),
          keyframe:(declaration,cache)=>keyframeValue(declaration,custom,dependencies,cache),
          resolve(name,raw,provenance){
            return resolveCustomKeyframe(name,raw,provenance,underlying,parentCustom,registry?.get(name),options);
          },
          apply:(values,transitions,fontSize)=>{
            const animated=new Map(declarations);animated.hasCustomProperties=true;
            for(const [name,value]of values)if(!declarations.get(name)?.important)animated.set(name,{name,value:value??'initial',important:false,attributeTainted:isAttributeTainted(values,name)});
            if(fontSize!==undefined) animated.set('font-size',{
              name:'font-size',value:fontSize+'px',specificity:Infinity,order:Infinity,important:false,
            });
            custom=this.#customValues?this.#customValues(parentCustom,animated,parentStyle):withCustomProperties(parentCustom,animated);
            return computeElementStyle(node,parentStyle,animated,custom,dependencies,false,true);
          }};
      }
      style=this.#samplePseudo(element,pseudo,style,context,parentStyle,declarations);
    }
    return includeCustom?{style,custom}:style;
  }

  /** Read generated styles together when both pseudos will be rendered. */
  pseudoStylesOf(element) {
    return (this.#ensureHidden(element)?.pseudoStyles ?? this.#pseudoStyles).get(element) ?? null;
  }

  // Only descendants are deferred: the boundary itself must remain styled so
  // its display/inherited/custom values can be observed or reveal its children.
  #canDefer(element, style) {
    return style.display === "none" && element.namespaceURI === "http://www.w3.org/1999/xhtml"
      && (!this.#hasShadowScopes || !this.#shadowHiddenBoundaries.has(element) && !element.getRootNode().host)
      && element !== this.#document.documentElement && element !== this.#document.body
      && !NONE_TAGS.has(element.tagName)
      && !HIDDEN_EAGER_TAGS.has(element.tagName);
  }

  // Inclusive outermost hidden boundary. Nested old boundaries can have stale
  // base styles after their ancestor hides, so queries begin at the outermost.
  // Cache ancestor paths per compute pass;
  // changing a boundary clears them before any later traversal/query can use it.
  #hiddenBoundary(element) {
    if (!element) return null;
    let boundary = this.#hiddenAncestors.get(element);
    if (boundary !== undefined) return boundary;
    const path = [element];
    for (let node = element.parentElement; node; node = node.parentElement) {
      boundary = this.#hiddenAncestors.get(node);
      if (boundary !== undefined) break;
      path.push(node);
    }
    boundary ??= null;
    for (let index = path.length - 1; index >= 0; index--) {
      const current = path[index];
      if (!boundary && this.#hiddenRoots.has(current)) boundary = current;
      this.#hiddenAncestors.set(current, boundary);
    }
    return boundary;
  }

  #ensureHidden(element) {
    if (!this.#deferHidden || !this.#queryContext || !element?.isConnected
      || element.ownerDocument !== this.#document) return null;
    const boundary = this.#hiddenBoundary(element.parentElement);
    if (!boundary) return null;
    const target = this.#ensured, context = this.#queryContext;
    // Font measurement may synchronously read styles. Do not restart an
    // unfinished chain. During pseudo computation the principal style is
    // already available, while pseudo reads still see the prior generation.
    if (target.pending.has(element)) return target.styles.has(element)
      ? { styles: target.styles, customProperties: target.customProperties, pseudoStyles: this.#pseudoStyles }
      : null;
    if (target.styles.has(element)) return target;
    const chain = [];
    let parent = element;
    while (parent && parent !== boundary && !target.styles.has(parent)) {
      if (target.pending.has(parent)) return null;
      chain.push(parent); parent = parent.parentElement;
    }
    if (!parent || target.pending.has(parent)) return null;
    const parentMaps = parent === boundary ? { styles: this.#styles, customProperties: this.#customProperties } : target;
    let style = parentMaps.styles.get(parent), custom = parentMaps.customProperties.get(parent) ?? EMPTY_MAP;
    for (const node of chain) target.pending.add(node);
    const previous = environment;
    environment = context.environment;
    try {
      const ancestors = this.#ancestorsOf(chain.at(-1));
      const previousMaps = { styles: this.#styles, customProperties: this.#customProperties, pseudoStyles: this.#pseudoStyles };
      for (let index = chain.length - 1; index >= 0; index--) {
        const node = chain[index], keys = elementKeys(node);
        try {
          const result = this.#styleOne(node, style, custom, context.rules, keys, ancestors, previousMaps, target);
          style = result.style; custom = result.customProperties;
        } catch (error) {
          // A pseudo can fail after principal values were stored. Retain only
          // complete ancestors; the failed node must be recomputed on retry.
          target.styles.delete(node); target.customProperties.delete(node); target.pseudoStyles.delete(node);
          throw error;
        } finally { target.pending.delete(node); }
        ancestors.push(keys);
      }
    } finally {
      for (const node of chain) target.pending.delete(node);
      environment = previous;
    }
    return target;
  }

  /** Computes and stores one element's style and ::before/::after styles. */
  #styleOne(element, parentStyle, parentCustomProperties, rules, keys, ancestors, previousMaps = null, target = null) {
    environment.subject=element;
    environment.pseudo=false;
    const styles = target?.styles ?? this.#styles, customMap = target?.customProperties ?? this.#customProperties;
    const pseudoMap = target?.pseudoStyles ?? this.#pseudoStyles;
    const previousStyle = styles.get(element) ?? previousMaps?.styles.get(element);
    const previousCustom = customMap.get(element) ?? previousMaps?.customProperties.get(element);
    const previousPseudo = pseudoMap.get(element) ?? previousMaps?.pseudoStyles.get(element);
    // Inline style takes part in the cascade before custom properties are
    // resolved: style="--x: ..." must win over stylesheet values of --x.
    const declarations = this.#declarationsFor(element, rules, null, keys, ancestors);
    let customProperties = this.#customValues
      ? this.#customValues(parentCustomProperties ?? EMPTY_MAP, declarations, parentStyle)
      : withCustomProperties(parentCustomProperties ?? EMPTY_MAP, declarations);
    const dependencies = { inheritsParent: false, variableReads: null };
    // Children without overrides use the registry defaults during propagation.
    let directInheritance = declarations.hasCustomProperties === false;
    let style = plainElementStyle(element, parentStyle, declarations)
      ?? computeElementStyle(element, parentStyle, declarations, customProperties, dependencies, true, true);
    if (style.positionTryFallbacks?.includes('--')) {
      const index = this.#shadowIndexes.get(element.getRootNode()) ?? rules;
      const variants = Object.create(null);
      for (const option of style.positionTryFallbacks.split(', ')) {
        const [name] = option.split(' '), block = index.positionTries?.get(name);
        if (!block || variants[name]) continue;
        const variant = {...style};
        for (const declaration of block.list) {
          if (/^(?:position-(?:area|anchor)|(?:align|justify)-self|(?:min-|max-)?(?:width|height|inline-size|block-size)|top|right|bottom|left|(?:inset|margin)(?:-[a-z-]+)?)$/.test(declaration.name))
            applyDeclaration(variant,declaration,customProperties,parentStyle,dependencies);
        }
        variants[name] = Object.freeze(variant);
      }
      style = Object.freeze({...style, positionTryStyles:Object.freeze(variants)});
    }
    if (this.#sampleStyle && !target) {
      let customContext = null;
      // Ordinary animations keep the existing sampler with no context,
      // cloned declarations or registry traversal. Only custom-property
      // tracks or references enter the variable-resolution path.
      if (this.#hasCustomAnimation?.(element,style,null,customProperties)) {
        const baseStyle=style,baseCustom=customProperties,registry=this.#effectivePropertyRegistry;
        const options={supports:supportsDeclaration,currentColor:baseStyle.color,baseURL:this.#document.baseURI,
          resolveRelative:value=>computedNumericLength(value,baseStyle)};
        customContext={
          underlying:baseCustom,previous:previousCustom,
          keyframe:(declaration,cache)=>keyframeValue(declaration,customProperties,dependencies,cache),
          registration:name=>registry?.get(name),
          protected:name=>Boolean(declarations.get(name)?.important),
          resolve(name,raw,provenance){
            return resolveCustomKeyframe(name,raw,provenance,baseCustom,parentCustomProperties,registry?.get(name),options);
          },
          declarations,
          apply:(values,transitions,fontSize)=>{
            const animated=new Map(declarations);
            animated.hasCustomProperties=true;
            for(const [name,value]of values)if(transitions?.has(name)||!declarations.get(name)?.important)
              animated.set(name,{name,value:value??'initial',important:false,attributeTainted:isAttributeTainted(values,name)});
            if(fontSize!==undefined) animated.set('font-size',{
              name:'font-size',value:fontSize+'px',specificity:Infinity,order:Infinity,important:false,
            });
            customProperties=this.#customValues
              ?this.#customValues(parentCustomProperties??EMPTY_MAP,animated,parentStyle)
              :withCustomProperties(parentCustomProperties??EMPTY_MAP,animated);
            directInheritance=false;
            const computed=computeElementStyle(element,parentStyle,animated,customProperties,dependencies,true,true);
            return baseStyle.positionTryStyles ? Object.freeze({...computed,positionTryStyles:baseStyle.positionTryStyles}) : computed;
          },
        };
      }
      style = this.#sampleStyle(element,style,customContext,parentStyle,declarations);
    }
    // A descendant may be visited because an ancestor's selector state
    // changed even though its final computed values did not. Preserve the
    // immutable identities so retained render and layout subtrees survive.
    if (sameValue(previousStyle, style)) style = previousStyle;
    if (sameCustom(previousCustom, customProperties, this.#customComparison)) customProperties = previousCustom;
    // rem units resolve against the root element's computed font size.
    if (!parentStyle) environment = { ...environment, rootFontSize: style.fontSize, rootLineHeightStyle: style };
    styles.set(element, style);
    customMap.set(element, customProperties);
    environment.pseudo=true;
    let pseudoStyles = {};
    for (const pseudo of this.#generatedPseudos) {
      const pseudoDeclarations = this.#declarationsFor(element, rules, pseudo, keys, ancestors);
      if (!pseudoDeclarations.has("content")) continue;
      directInheritance &&= pseudoDeclarations.hasCustomProperties === false;
      const pseudoCustom = this.#customValues
        ? this.#customValues(customProperties,pseudoDeclarations,style)
        : withCustomProperties(customProperties,pseudoDeclarations);
      let pseudoStyle = computeElementStyle(pseudoElement(pseudo),style,pseudoDeclarations,pseudoCustom,dependencies,false,true);
      if(!target&&this.#samplePseudo&&(pseudoStyle.cssAnimationLonghands?.name||!this.#hasPseudoAnimation||this.#hasPseudoAnimation(element)))
        pseudoStyle=this.#computePseudo(element,pseudo,style,pseudoDeclarations,customProperties,dependencies,true,false,pseudoStyle,pseudoCustom);
      // `content: none | normal` generates no box (CSS Pseudo 4 §2.3).
      if ((pseudoStyle.content != null || pseudoStyle.contentImage) && pseudoStyle.display !== "none") pseudoStyles[pseudo] = pseudoStyle;
    }
    if (element.tagName === 'DIALOG' && element.hasAttribute('open') || isFullscreenElement(element)) {
      const declarations = this.#declarationsFor(element, rules, 'backdrop', keys, ancestors);
      directInheritance &&= declarations.hasCustomProperties === false;
      pseudoStyles.backdrop = this.#computePseudo(element,'backdrop',style,declarations,customProperties,dependencies,!target);
    }
    if (style.display === 'list-item' && (this.#hasMarkerRules || this.#hasPseudoAnimation?.(element))) {
      const declarations = this.#declarationsFor(element, rules, 'marker', keys, ancestors);
      if (declarations.size || this.#hasPseudoAnimation?.(element)) {
        directInheritance &&= declarations.hasCustomProperties === false;
        pseudoStyles.marker = this.#computePseudo(element,'marker',style,declarations,customProperties,dependencies,!target);
      }
    }
    if (element.tagName === 'SELECT') {
      const declarations = this.#declarationsFor(element, rules, 'picker(select)', keys, ancestors);
      directInheritance &&= declarations.hasCustomProperties === false;
      pseudoStyles['picker(select)'] = this.#computePseudo(element,'picker(select)',style,declarations,customProperties,dependencies,!target);
    }
    const controlPseudo=element.tagName==='TEXTAREA'?'placeholder':
      element.tagName==='INPUT'?(element.type==='file'?'file-selector-button':'placeholder'):null;
    if(controlPseudo&&(rules?.hasPseudo(controlPseudo)||this.#hasShadowScopes)){
      const declarations=this.#declarationsFor(element,rules,controlPseudo,keys,ancestors);
      if(declarations.size){
        if(controlPseudo==='placeholder')addUserAgentDefaults(declarations,UA_PLACEHOLDER);
        directInheritance&&=declarations.hasCustomProperties===false;
        pseudoStyles[controlPseudo]=this.#computePseudo(element,controlPseudo,style,declarations,customProperties,dependencies,!target);
      }
    }
    const hasPseudo = pseudoStyles.before || pseudoStyles.after || pseudoStyles.backdrop || pseudoStyles.marker ||
      pseudoStyles['picker(select)'] || controlPseudo && pseudoStyles[controlPseudo];
    if(!target&&this.#hasPseudoAnimation?.(element))this.#finishPseudoAnimations?.(element,pseudoStyles);
    const pseudoUnchanged = sameValue(previousPseudo ?? null, hasPseudo ? pseudoStyles : null);
    if (pseudoUnchanged) {
      pseudoStyles = previousPseudo ?? {};
    }
    if (hasPseudo) pseudoMap.set(element, pseudoStyles);
    else pseudoMap.delete(element);
    // Dependencies can change without changing computed values, for example
    // width:100px -> width:inherit while the parent is already 100px wide.
    if (!target) {
      if (directInheritance) this.#variableReads.set(element, dependencies.variableReads);
      else this.#variableReads.delete(element);
      const pointer = declarations.get('pointer-events')?.value;
      const localPointer = (pointer === 'auto' || pointer === 'none') && !declarations.has('all');
      this.#parentDependencies.set(element, (dependencies.inheritsParent ? INHERITS_EXPLICITLY : 0)
        | (localPointer ? LOCAL_POINTER_EVENTS : 0)
        | (!declarations.has('pointer-events') && !declarations.has('all') ? INHERITS_POINTER_EVENTS : 0)
        | (!declarations.has('cursor') && !declarations.has('all') &&
          (element.tagName === 'DIV' || element.tagName === 'SPAN' || element.localName === 'svg' ||
           element.localName === 'g' || element.localName === 'path') ? INHERITS_CURSOR : 0));
      if (this.#deferHidden) {
        const hidden = this.#canDefer(element, style);
        if (hidden !== this.#hiddenRoots.has(element)) {
          if (hidden) this.#hiddenRoots.add(element); else this.#hiddenRoots.delete(element);
          this.#hiddenAncestors = new WeakMap();
        }
      }
      this.restyled++;
      if (style !== previousStyle || !pseudoUnchanged) {
        this.changedStyles++;
        this.#onChanged?.(element);
      }
    }
    return { style, customProperties };
  }

  #visit(element, parentStyle, parentCustomProperties, rules, ancestors = new AncestorFilter(), previousMaps = null) {
    const keys = elementKeys(element);
    const { style, customProperties } = this.#styleOne(element, parentStyle, parentCustomProperties, rules, keys, ancestors, previousMaps);
    this.#visitChildren(element, keys, style, customProperties, rules, ancestors, previousMaps);
  }

  #visitStableComposition(root, rules, dirty, selfOnly, samples) {
    const paths = new Set();
    const markPath = element => {
      for (let node = element; node && !paths.has(node); node = composedParentElement(node))
        paths.add(node);
    };
    for (const element of dirty) markPath(element);
    for (const element of selfOnly) markPath(element);
    for (const element of samples) markPath(element);
    this.incremental = true;
    this.#visitWithScopedReuse(root, null, null, rules, {
      styles:this.#styles, customProperties:this.#customProperties,
      pseudoStyles:this.#pseudoStyles, parentDependencies:this.#parentDependencies,
    }, {roots:dirty, self:selfOnly, samples, paths});
  }

  // Scope changes still require a complete traversal into fresh maps: a newly
  // attached root can hide light children, expose slot fallbacks, or change
  // hidden-query boundaries without changing the host's own computed style.
  // Keep ordinary incremental traversal separate from this structural pass.
  #visitWithScopedReuse(element, parentStyle, parentCustomProperties, rules, previousMaps, reuse,
    ancestors = new AncestorFilter(), force = false) {
    const keys = elementKeys(element);
    const previousStyle = previousMaps.styles.get(element);
    const previousCustom = previousMaps.customProperties.get(element);
    const previousPseudo = previousMaps.pseudoStyles.get(element);
    force ||= reuse.roots.has(element) || !previousStyle || !previousCustom
      || !previousMaps.parentDependencies.has(element);
    let style, customProperties;
    if (force || reuse.self.has(element) || reuse.samples?.has(element)) {
      ({style, customProperties} = this.#styleOne(element, parentStyle, parentCustomProperties,
        rules, keys, ancestors, previousMaps));
      // Self changes may affect explicit inheritance, custom properties, rem
      // lengths or scoped descendants. Conservatively propagate any changed
      // output across the entire composed subtree.
      force ||= style !== previousStyle || customProperties !== previousCustom
        || this.#pseudoStyles.get(element) !== previousPseudo;
    } else {
      style = previousStyle; customProperties = previousCustom;
      if (!reuse.paths) {
        this.#styles.set(element, style);
        this.#customProperties.set(element, customProperties);
        if (previousPseudo) this.#pseudoStyles.set(element, previousPseudo);
        this.#parentDependencies.set(element, previousMaps.parentDependencies.get(element));
      }
      if (!parentStyle) environment = {...environment, rootFontSize: style.fontSize, rootLineHeightStyle: style};
      if (this.#deferHidden && this.#canDefer(element, style)) this.#hiddenRoots.add(element);
      // Prior styles already contain sampled animation values. Sampling them
      // again would treat that output as the new base style. Active samples
      // must instead arrive in reuse.samples and take #styleOne above.
    }
    if (this.#deferHidden && this.#hiddenRoots.has(element)) return;
    const children = this.#hasShadowScopes ? renderedChildren(element) : (element[elementArray] ?? element.children);
    if (children.length === 0) return;
    const own = ancestors.push(keys);
    try {
      for (const child of children) if (child.nodeType === 1 && (force || !reuse.paths || reuse.paths.has(child)))
        this.#visitWithScopedReuse(child, style, customProperties, rules, previousMaps, reuse, ancestors, force);
    } finally { ancestors.pop(own); }
  }

  #visitChildren(element, keys, style, customProperties, rules, ancestors, previousMaps = null) {
    if (this.#deferHidden && this.#hiddenRoots.has(element)) return;
    const children = this.#hasShadowScopes ? renderedChildren(element) : (element[elementArray] ?? element.children);
    if (children.length === 0) return;
    const own = ancestors.push(keys);
    if (this.#hasShadowScopes) {
      for (const child of children) if (child.nodeType === 1)
        this.#visit(child, style, customProperties, rules, ancestors, previousMaps);
    } else for (const child of children) this.#visit(child, style, customProperties, rules, ancestors, previousMaps);
    ancestors.pop(own);
  }

  #scopeDepth(scope) {
    if (!scope?.host) return 0;
    let depth = this.#scopeDepths.get(scope);
    if (depth === undefined) {
      depth = 1 + this.#scopeDepth(scope.host.getRootNode());
      this.#scopeDepths.set(scope, depth);
    }
    return depth;
  }

  #declarationsFor(element, documentRules, pseudo, keys, ancestors) {
    const declarations=this.#matchedDeclarations(element,documentRules,pseudo,keys,ancestors);
    if(!pseudo)withInlineStyle(element,declarations,this.#scopeDepth(element.getRootNode?.()));
    return finishCascade(declarations,compareDeclarations);
  }

  #matchedDeclarations(element, documentRules, pseudo, keys, ancestors) {
    if (!this.#hasShadowScopes) return cascadeDeclarations(element, documentRules, pseudo, keys, ancestors);
    const scope = element.getRootNode();
    const rules = scope.host ? this.#shadowIndexes.get(scope) : documentRules;
    const depth = this.#scopeDepth(scope);
    const result = rules ? cascadeDeclarations(element, rules, pseudo, keys, ancestors, depth) : new Map();
    if (this.#hasPartRules && scope.host && element.hasAttributeNS(null,'part')) {
      const merge = (index,context) => {
        if (!index?.hasParts) return;
        mergeScopedDeclarations(result, cascadeDeclarations(element, index, pseudo, keys, ancestors,
          this.#scopeDepth(context), index.partCandidates(pseudo)));
      };
      // :host::part() has its own tree's encapsulation depth. Other part
      // rules come only from exposing ancestor scopes, following exportparts.
      merge(rules,scope);
      for(const exposure of exposedParts(element))
        merge(exposure.scope.host?this.#shadowIndexes.get(exposure.scope):documentRules,exposure.scope);
    }
    // A host and an assigned element can also match rules from an inner tree
    // scope. Encapsulation precedes specificity/layers: outer normal styles
    // win, while inner !important styles protect the component's invariants.
    let innerDepth = depth;
    // A forwarding slot is replaced by its assigned nodes for ::slotted.
    // Match those nodes in every receiving scope, against that scope's slot.
    // An ordinary <slot> in the document is itself a slottable element.
    if (this.#hasSlottedRules && !(scope.host && element.localName === 'slot')) {
      for (let slot = assignedSlot(element); slot; slot = assignedSlot(slot)) {
        innerDepth++;
        const index = this.#shadowIndexes.get(slot.getRootNode());
        const candidates = index?.slottedCandidates(pseudo);
        if (candidates) mergeScopedDeclarations(result,
          cascadeDeclarations(element, index, pseudo, keys, ancestors, innerDepth, candidates, slot));
      }
    }
    // The element's own shadow tree follows all receiving trees in cascade
    // order, even when its DOM depth equals that of the first slot's tree.
    const shadow = shadowRootFor(element);
    const hostIndex = shadow && this.#shadowIndexes.get(shadow);
    if (hostIndex) mergeScopedDeclarations(result,
      cascadeDeclarations(element, hostIndex, pseudo, keys, ancestors, innerDepth + 1));
    return result;
  }

  /** Ancestor filter counts for the elements above `element`. */
  #ancestorsOf(element, siblings) {
    // Descendant traversal balances its pushes and pops. Siblings in one
    // synchronous restyle can therefore share their parent's filter.
    const parent = element.parentElement;
    if (siblings?.filter && siblings.parent === parent) return siblings.filter;
    const ancestors = new AncestorFilter();
    for (let node = parent; node; node = node.parentElement) ancestors.push(elementKeys(node));
    if (siblings) { siblings.parent = parent; siblings.filter = ancestors; }
    return ancestors;
  }

  /**
   * Restyles one element and propagates changed parent inputs. Returns true
   * only when every descendant was visited, so a root-only update cannot
   * swallow independently dirty subtrees after a partial propagation.
   */
  #restyleSelf(element, rules, ancestors, allowVariableReuse = false, siblings) {
    const parent = element.parentElement;
    if (this.#deferHidden && this.#hiddenBoundary(parent)) return false;
    ancestors ??= this.#ancestorsOf(element, siblings);
    const before = { style: this.#styles.get(element), pseudo: this.#pseudoStyles.get(element), custom: this.#customProperties.get(element) };
    const keys = elementKeys(element);
    const { style, customProperties } = this.#styleOne(element, this.#styles.get(parent), this.#customProperties.get(parent) ?? EMPTY_MAP, rules, keys, ancestors);
    if (this.#deferHidden && this.#hiddenRoots.has(element)) return true;
    const pseudo = this.#pseudoStyles.get(element);
    // #styleOne retains all three identities on equality. A different object
    // has already failed its structural comparison, so don't repeat it here.
    if (before.style === style && before.pseudo === pseudo && before.custom === customProperties) return false;
    // Update inherited custom properties even where no selector rematch is
    // needed. Independently dirty subjects retain their own invalidations.
    const sameInputs = !this.#containerAncestors?.has(element) &&
      (before.style === style || sameChildStyleInputs(before.style, style));
    if (allowVariableReuse && (!this.#sampleStyle || this.#canRetainSample) && before.custom && before.custom !== customProperties
      && sameInputs && !this.shadowChangesRequireFull(element)) {
      this.#propagateVariables(element, before.custom, customProperties, before.style !== style, rules);
      return false;
    }
    // A pointer-events change often toggles an entire group. Stop at
    // children with a literal override, even if the old value happened to
    // match the inherited value. Independently dirty elements are processed
    // by the outer pass. Keep container queries and composed trees intact.
    const cursorChanged = before.style && before.style.cursor !== style.cursor;
    const pointerChanged = !sameInputs && !this.#hasShadowScopes && before.custom === customProperties &&
      before.style && (cursorChanged || before.style.pointerEvents !== style.pointerEvents) && !this.#containerAncestors?.has(element) &&
      CHILD_STYLE_INPUTS.every(field => field === 'pointerEvents' || field === 'cursor' || sameValue(before.style[field], style[field]));
    if ((!sameInputs && !pointerChanged) || before.custom !== customProperties || this.#ordinaryShadowAncestor(element)) {
      // The selective explicit-inheritance loop below follows DOM parents.
      // At an ancestor of a host, use the coherent composed traversal instead
      // so inherited lengths/custom properties cross hosts and slots correctly.
      this.#visitChildren(element, keys, style, customProperties, rules, ancestors);
      return true;
    }
    // With stable inherited inputs, only children that explicitly inherit
    // other properties can observe the change.
    const own = ancestors.push(keys);
    try {
      for (const child of element.children) {
        const dependencies = this.#parentDependencies.get(child);
        if (!this.#styles.has(child) || dependencies === undefined) {
          this.#visit(child, style, customProperties, rules, ancestors);
          continue;
        }
        if (before.style === style) continue;
        const inheritsPointer = pointerChanged && before.style.pointerEvents !== style.pointerEvents && (!(dependencies & LOCAL_POINTER_EVENTS) ||
          this.#sampleStyle && !this.#canRetainSample?.(child, this.#styles.get(child), true));
        if (dependencies & INHERITS_EXPLICITLY) this.#restyleSelf(child, rules, ancestors);
        else if (cursorChanged || inheritsPointer) this.#inheritPointerStyle(child, style, rules, inheritsPointer);
      }
    } finally { ancestors.pop(own); }
    return false;
  }

  // These inputs affect hit testing, not geometry. An explicit pointer-events
  // override stops just that property, while a cursor can still pass through.
  #inheritPointerStyle(element, parent, rules, pointerChanged) {
    const style = this.#styles.get(element);
    const flags = this.#parentDependencies.get(element);
    if (!style || !(flags & INHERITS_CURSOR) || flags & INHERITS_EXPLICITLY ||
        pointerChanged && !(flags & (LOCAL_POINTER_EVENTS | INHERITS_POINTER_EVENTS)) ||
        this.#pseudoStyles.has(element) || this.#containerAncestors?.has(element) ||
        style.positionTryFallbacks !== 'none' || style.transitionDuration !== '0s' || style.transitionDelay !== '0s' ||
        this.#sampleStyle && !this.#canRetainSample?.(element, style, true)) {
      this.#restyleSelf(element, rules);
      return;
    }
    const pointerEvents = pointerChanged && (flags & INHERITS_POINTER_EVENTS) ? parent.pointerEvents : style.pointerEvents;
    if (style.cursor === parent.cursor && style.pointerEvents === pointerEvents) return;
    const next = {...style, cursor:parent.cursor, pointerEvents};
    this.#styles.set(element, next);
    this.changedStyles++;
    this.#onChanged?.(element);
    if (this.#deferHidden && this.#hiddenRoots.has(element)) return;
    for (const child of element.children) this.#inheritPointerStyle(child, next, rules, style.pointerEvents !== pointerEvents);
  }

  // Missing metadata means this child may override a variable, even with
  // the same value it formerly inherited. Recompute it to preserve the override.
  #propagateVariables(parent, oldMap, newMap, parentStyleChanged, rules) {
    // Match the same cached child maps as #styleOne. A non-inheriting
    // registration resets here even if its previous value matched the parent.
    if (this.#customValues && parent.children.length) {
      oldMap = this.#customValues(oldMap, EMPTY_DECLARATIONS);
      newMap = this.#customValues(newMap, EMPTY_DECLARATIONS);
    }
    for (const child of parent.children) {
      const style = this.#styles.get(child);
      const reads = this.#variableReads.get(child);
      if (reads === undefined || this.#customProperties.get(child) !== oldMap
        || parentStyleChanged && (this.#parentDependencies.get(child) & INHERITS_EXPLICITLY)
        || this.#sampleStyle && !this.#canRetainSample?.(child, style)
        || reads && [...reads].some(name => oldMap.get(name) !== newMap.get(name)
          || isAttributeTainted(oldMap,name)!==isAttributeTainted(newMap,name))) {
        this.#restyleSelf(child, rules, undefined, true);
        continue;
      }
      this.#customProperties.set(child, newMap);
      if (!this.#deferHidden || !this.#hiddenRoots.has(child))
        this.#propagateVariables(child, oldMap, newMap, false, rules);
    }
  }

}

function sameChildStyleInputs(before, after) {
  return Boolean(before && after) && CHILD_STYLE_INPUTS.every(field => sameValue(before[field], after[field]));
}

// These computed fields are parser-owned dense value arrays without extra keys.
// Other arrays (notably Grid tracks with lineNames) need complete key comparison.
const DENSE_STYLE_ARRAY_FIELDS = new Set(['margin', 'padding', 'inset', 'borderWidths',
  'borderColors', 'borderStyles', 'borderSpecifiedWidths', 'borderTopLeftRadius',
  'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius', 'fontFamily']);
function sameStyleArray(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i] && !sameValue(left[i], right[i])) return false;
  }
  return true;
}
/** Structural equality of computed style values (frozen objects and arrays). */
function sameValue(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index], a = left[key], b = right[key];
    if (a !== b && !(DENSE_STYLE_ARRAY_FIELDS.has(key) && Array.isArray(a) && Array.isArray(b)
      ? sameStyleArray(a, b) : sameValue(a, b))) return false;
  }
  return true;
}

function sameCustom(left, right, hint) {
  if (left === right) return true;
  if (!left || !right || left.size !== right.size || !sameAttributeTaint(left,right)) return false;
  // Descendants often inherit the same change from an ancestor. Probe
  // that key first, but never infer equality from the hint alone.
  if (hint.key !== null && left.get(hint.key) !== right.get(hint.key)) return false;
  for (const [name, value] of left) if (right.get(name) !== value) {
    hint.key = name;
    return false;
  }
  return true;
}

const EMPTY_MAP = new Map();
const EMPTY_DECLARATIONS = Object.assign(new Map(), {hasCustomProperties: false});
const MAX_SHEET_CHANGE_RULES = 300;
// Parsed sheets kept for reuse beyond those in use (sheets that come and go).
const MAX_PARSED_SHEETS = 64;

// The registrations and document are unchanged, but their context changed.
// Even with a constant initial value, a local declaration can contain a URL
// that was absolutized against the previous base during computation.
function canReusePropertyValues(previous, next) {
  if (previous === next && !next?.size) return true;
  if (!previous || !next || previous.size !== next.size) return false;
  for (const entry of next.values()) {
    const old = previous.get(entry.name);
    if (!old || old.initial !== entry.initial) return false;
    if (entry.syntax.components.some(({type}) => type === 'url' || type === 'image')) return false;
  }
  return true;
}

function samePropertyDefinitions(previous, next) {
  if (previous === next) return true;
  if (!previous || !next || previous.size !== next.size) return false;
  for (const [name, definition] of next) {
    const old = previous.get(name);
    if (!old || old.nameText !== definition.nameText || old.descriptors !== definition.descriptors
      || old.layer !== definition.layer || old.rank !== definition.rank) return false;
  }
  return true;
}

/**
 * Rules from newly added ordinary sheets, or null for changes whose complete
 * effects cannot be found by matching their selectors against the current DOM.
 * Existing sheets must remain present in their original relative order.
 */
function diffSheets(previous, styleSheets, perSheet, parsedSheets) {
  const remaining = new Map();
  previous.sources.forEach((source, index) => {
    const list = remaining.get(source);
    if (list) list.entries.push(index); else remaining.set(source, { entries: [index], next: 0 });
  });
  const rules = [];
  let lastMatchedIndex = -1;
  for (let index = 0; index < styleSheets.length; index++) {
    const source = styleSheets[index];
    const list = remaining.get(source);
    if (list && list.next < list.entries.length) {
      const matched = list.entries[list.next++];
      // Equal sheet text does not imply equal cascade order. Reordering existing
      // sheets must invalidate matches even when no rule was added or removed.
      if (matched < lastMatchedIndex) return null;
      lastMatchedIndex = matched;
      continue;
    }
    // The existing parser proves whether the added rules can be invalidated by
    // their subjects. Font faces have separate resource invalidation. Other
    // definitions and unknown constructs retain the full-cascade fallback.
    if (typeof source !== 'string' || parsedSheets.get(source)?.localCascadeOnly !== true) return null;
    rules.push(...perSheet[index]);
  }
  for (const lists of remaining.values()) if (lists.next !== lists.entries.length) return null;
  return { rules };
}

/** The connected elements of `elements` that are not inside another of them. */
export function topmostConnected(elements, root) {
  const result = [];
  for (const element of elements) {
    if (!element || element.nodeType !== 1 || !root.contains(element)) continue;
    let covered = false;
    for (let node = element.parentElement; node && !covered; node = node.parentElement) covered = elements.has(node);
    if (!covered) result.push(element);
  }
  return result;
}

/** The cascaded declarations with the element's style attribute applied on top. */
function withInlineStyle(element, declarations, contextDepth = 0) {
  const inline = element.getAttributeNS?.(null, "style");
  if (!inline) {
    inlineDeclarationSyntax.delete(element);
    return declarations;
  }
  for (const declaration of inlineDeclarations(element, inline).values()) {
    const current = declarations.get(declaration.name);
    const entry={...declaration,specificity:1_000_000,order:Infinity,contextDepth};
    if(declarations.rollback||entry.mayRollback)rememberCascade(declarations,entry,current);
    if ((!current?.important || declaration.important)
      && !(current?.important && declaration.important && (current.contextDepth ?? 0) > contextDepth)
      && !(!current?.important && !declaration.important && (current?.contextDepth ?? contextDepth) < contextDepth)) {
      declarations.set(declaration.name,entry);
      if (declaration.name.startsWith("--")) declarations.hasCustomProperties = true;
    }
  }
  return declarations;
}

// Retain only the latest attribute's parsed syntax per element. The text is
// independent of viewport, inherited values and custom-property substitution.
// CSSOM's pending shorthand metadata is not: two stores can serialize to the
// same text while retaining different declaration provenance, so read and
// restore that metadata on every call rather than caching the restored result.
const inlineDeclarationSyntax = new WeakMap();
const MAX_CACHED_INLINE_SOURCE = 64 * 1024;
// Many elements share a declaration block but inherit different values.
// Intern only the parsed syntax in this document. Cascading, variable
// substitution and restoration of pending values stay per element.
const inlineSyntaxPools=new WeakMap();
function sharedInlineSyntax(element,source) {
  if(source.length<48||source.length>1024)return parseDeclarations(source);
  const document=element.ownerDocument;
  if(!document)return parseDeclarations(source);
  let pool=inlineSyntaxPools.get(document);
  if(!pool)inlineSyntaxPools.set(document,pool=new Map());
  let parsed=pool.get(source);
  if(!parsed){
    parsed=parseDeclarations(source);
    if(pool.size>=256)pool.delete(pool.keys().next().value);
    pool.set(source,parsed);
  }
  return parsed;
}
function inlineDeclarations(element, source) {
  let parsed;
  if (typeof source === 'string' && source.length > 0 && source.length <= MAX_CACHED_INLINE_SOURCE) {
    const cached = inlineDeclarationSyntax.get(element);
    if (cached?.source === source) parsed = cached.parsed;
    else {
      parsed = sharedInlineSyntax(element,source);
      inlineDeclarationSyntax.set(element, {source, parsed});
    }
  } else {
    inlineDeclarationSyntax.delete(element);
    parsed = parseDeclarations(source);
  }
  const overflow = inlinePendingOverflow(element);
  // Overflow restoration edits both the Map and existing declaration records.
  // Clone both levels so a later metadata-free read sees the original syntax.
  if (overflow) parsed = new Map([...parsed].map(([name, declaration]) => [name, {...declaration}]));
  return restoreBorderDeclarations(restoreOverflowDeclarations(parsed, overflow), inlinePendingBorder(element));
}

// Recently used overrides of a large inherited variable map. Both the parent
// and derived maps can be collected when their styled elements disappear.
function resolveCustomKeyframe(name,raw,provenance={},underlying,inherited,registration,options) {
  const budget={calls:0,custom:true};
  const value=substituteVariables(raw,underlying,undefined,undefined,budget);
  if(value==null||budget.unsafeURL&&registration&&!registration.syntax.universal)return null;
  provenance.tainted=!!budget.taint;
  if(/^revert(?:-layer|-rule)?$/i.test(value)){
    provenance.tainted||=isAttributeTainted(underlying,name);
    return underlying.get(name);
  }
  if(/^inherit$/i.test(value)||/^unset$/i.test(value)&&(!registration||registration.inherits)){
    provenance.tainted||=isAttributeTainted(inherited,name);
    return inherited?.get(name)??registration?.initial??undefined;
  }
  if(/^initial$/i.test(value)||/^unset$/i.test(value))return registration?.initial??undefined;
  return registration?registeredPropertyValue(registration.syntax,value,options):value;
}

const recentCustomOverrides = new WeakMap();

/**
 * Custom properties after an element's declarations. Most elements declare
 * none and share their parent's map; a copy is made only when one is set.
 * (Copying a Map per element is slow once SES lockdown() has frozen the
 * Map intrinsics, which disables JSC's fast paths for them.)
 */
function withCustomProperties(inherited, declarations) {
  if (declarations.hasCustomProperties === false) return inherited;
  let overrides;
  for (const declaration of declarations.values()) {
    const {name, value} = declaration;
    if (!name.startsWith("--") || inherited.get(name) === value && inherited.has(name) &&
        !!declaration.attributeTainted===isAttributeTainted(inherited,name)) continue;
    (overrides ??= []).push(name, value);
  }
  if (!overrides) return inherited;
  // Order matters for newly declared properties. Match the whole ordered
  // sequence before reusing a result, including when only one value differs.
  let recent;
  if (!declarations.deferredRollbacks && inherited.size >= 128 && overrides.length <= 32 &&
      !overrides.some((name,i)=>!(i%2)&&declarations.get(name)?.attributeTainted) &&
      !overrides.some((value,i)=>i%2&&/(?:attr|if)\(/i.test(value))) {
    recent = recentCustomOverrides.get(inherited);
    if (!recent) recentCustomOverrides.set(inherited, recent = []);
    for (const entry of recent) {
      if (entry.overrides.length !== overrides.length ||
          !entry.overrides.every((part, i) => part === overrides[i])) continue;
      const cached = entry.result.deref();
      if (cached) return cached;
    }
  }
  const result = new Map();
  inherited.forEach((value, name) => result.set(name, value));
  copyAttributeTaint(inherited,result);
  for (let i = 0; i < overrides.length; i += 2) {
    const name = overrides[i], value = overrides[i + 1];
    if (/^(?:inherit|unset)$/i.test(value)) continue;
    setAttributeTaint(result,name,declarations.get(name)?.attributeTainted);
    if (/^initial$/i.test(value)) result.delete(name);
    else result.set(name, value);
  }
  // Resolve dependencies on the declaring element before inheritance. Nested
  // fallback dependencies are read only when the primary reference is invalid.
  const active = new Set(), invalid = new Set(), resolved = new Set();
  function resolveDeclared(name) {
    const raw = result.get(name);
    if (!raw || !/(?:var|env|attr|if)\(|^revert(?:-layer)?$/i.test(raw) ||
        resolved.has(name) || !declarations.has(name)) return raw;
    if (active.has(name)) {
      let cyclic = false;
      for (const ancestor of active) {
        cyclic ||= ancestor === name;
        if (cyclic) invalid.add(ancestor);
      }
      return;
    }
    if (active.size >= 256) { result.delete(name); return; }
    active.add(name);
    const winner=declarations.get(name);
    const budget={calls:0,custom:true,subject:winner.attributeSubject,inherited};
    let value=winner.rollback?customRollback(winner,substituteVariables,lookup,budget)
      :substituteVariables(raw,lookup,undefined,undefined,budget);
    if(value!=null&&!budget.keepTrailing)value=trimCSSWhitespace(value);
    active.delete(name);
    if (/^(?:inherit|unset|revert|revert-layer)$/i.test(value)) {
      value = inherited.get(name);
      if(isAttributeTainted(inherited,name))budget.taint=1;
    }
    else if (/^initial$/i.test(value)) value = null;
    if (invalid.has(name) || value == null) { result.delete(name); return null; }
    setAttributeTaint(result,name,budget.taint||declarations.get(name)?.attributeTainted);
    resolved.add(name);
    result.set(name, value);
    return value;
  }
  const lookup = {get:resolveDeclared,isTainted:name=>isAttributeTainted(result,name)};
  for (let i = 0; i < overrides.length; i += 2) resolveDeclared(overrides[i]);
  if (recent) {
    if (recent.length === 4) recent.shift();
    recent.push({overrides, result:new WeakRef(result)});
  }
  return result;
}

let lastCurrentColorBorders;
function resolvedBorderColors(colors, currentColor) {
  if (colors !== INITIAL.borderColors || typeof currentColor !== "string")
    return Object.freeze(colors.map(color => color ?? currentColor));
  if (lastCurrentColorBorders?.[0] !== currentColor)
    lastCurrentColorBorders = Object.freeze([currentColor, currentColor, currentColor, currentColor]);
  return lastCurrentColorBorders;
}

// A plain generic HTML box has no local inputs beyond its default display.
// The inherited values (including decorations and currentColor) are already
// immutable. Scope, stylesheet and DOM changes still resolve the cascade
// before checking this fast path.
const plainStyles = new WeakMap();
function plainElementStyle(element, parent, declarations) {
  if (!parent || element.namespaceURI !== "http://www.w3.org/1999/xhtml" || element.ownerDocument?.[activeElement] === element) return null;
  const tag = element.tagName;
  if (tag !== "DIV" && tag !== "SPAN" && !tag.includes("-")) return null;
  if (element.hasAttributeNS(null, "hidden") || element.hasAttributeNS(null, "dir") || element.hasAttributeNS(null, "popover")) return null;
  let index = tag === "DIV" ? 0 : 1;
  if (declarations.size) {
    // A universal box-sizing rule is common in CSS resets. Only literal
    // values are independent of variables, inheritance and the viewport.
    const sizing = declarations.get("box-sizing");
    if (sizing) {
      if (sizing.value === "border-box") index += 2;
      else if (sizing.value !== "content-box") return null;
    }
    if (declarations.size > (sizing ? 1 : 0)) {
      if (!declarations.hasCustomProperties) return null;
      for (const name of declarations.keys())
        if (name !== "box-sizing" && !name.startsWith("--")) return null;
    }
  }
  let styles = plainStyles.get(parent);
  if (!styles) plainStyles.set(parent, styles = []);
  return styles[index] ??= computeElementStyle(element, parent, declarations, EMPTY_MAP, null, true, true);
}

const FONT_CASCADE_PROPERTIES = new Set(["font-family", "font-weight", "font-style", "font-stretch", "font-width"]);
const EARLY_CASCADE_PROPERTIES = new Set(["font", "font-size", "font-family", "font-weight", "font-style", "font-stretch", "font-width", "line-height", "color-scheme", "direction", "writing-mode"]);

export function computeElementStyle(element, parentStyle = null, authorDeclarations = null, customProperties = new Map(), dependencies = null, inlineCascaded = false, ownedDeclarations = false) {
  const previousEnvironment = environment;
  // Root font-affecting properties use the initial rlh basis; its other
  // lengths use this pass's completed line-height. Keep standalone callers
  // and nested style computations from retaining a previous root's basis.
  if (!parentStyle) environment = {...environment,rootLineHeightStyle:INITIAL,subject:element};
  else if(!environment.engine&&environment.subject!==element)environment={...environment,subject:element};
  try {
  const values = { ...INITIAL };
  // A pending shorthand survives the cascade as independent longhands. Share
  // only its resolved syntax expansion during this element's computation;
  // relative lengths, currentcolor and inheritance still resolve per property.
  let pendingShorthands;
  if (parentStyle) {
    // lineHeightFactor stays numeric and is resolved against the child's
    // final font size below. A fixed lineHeight is already a computed length.
    for (const field of INHERITED_STYLE_FIELDS) values[field] = parentStyle[field];
  }
  // vertical-align is not inherited, except through the table UA rules' "inherit".
  values.verticalAlign = "baseline";
  const tag = element.tagName;
  const hidden = hiddenState(element.getAttributeNS?.(null, 'hidden') ?? null);
  if (hidden === 'until-found') values.contentVisibility = 'hidden';
  if (NONE_TAGS.has(tag) || hidden === true) values.display = "none";
  else if (TABLE_DISPLAYS.has(tag)) values.display = TABLE_DISPLAYS.get(tag);
  else if (BLOCK_TAGS.has(tag)) values.display = tag === "LI" ? "list-item" : "block";
  else if (["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(tag)) values.display = "inline-block";
  else if (tag === 'SLOT') values.display = 'contents';
  if (["B", "STRONG"].includes(tag)) values.fontWeight = 700;
  if (["I", "EM", "CITE", "DFN", "VAR", "ADDRESS"].includes(tag)) values.fontStyle = "italic";
  if (tag === '::backdrop') values.backgroundColor = element.fullscreenBackdrop ? 'rgba(0, 0, 0, 1)' : 'rgba(0, 0, 0, 0.1)';
  const fullscreen = isFullscreenElement(element) && element !== element.ownerDocument.documentElement;
  if (fullscreen) values.objectFit = "contain";
  if (tag === "PRE" || tag === "LISTING") {
    values.inheritedKeywords=Object.freeze({...values.inheritedKeywords,
      whiteSpaceCollapse:'preserve',textWrapMode:'nowrap',whiteSpaceTrim:'none'});
  }
  let topLayer = false;
  if (tag === "DIALOG" && element.namespaceURI === "http://www.w3.org/1999/xhtml") {
    const modal = modalDialogs(element.ownerDocument).includes(element);
    topLayer = modal;
    values.display = hidden !== true && element.hasAttribute("open") ? "block" : "none";
    values.position = modal ? "fixed" : "absolute";
    values.inset = modal ? [0,0,0,0] : values.writingMode.startsWith("vertical") ? [0,"auto",0,"auto"] : ["auto",0,"auto",0];
    values.width = values.height = "fit-content";
    values.margin = Array(4).fill("auto");
    values.borderStyles = Array(4).fill("solid");
    values.padding = Array(4).fill(values.fontSize);
    values.color = INITIAL.color;
    values.backgroundColor = "rgba(255, 255, 255, 1)";
    if (modal) {
      values.overflowX = values.overflowY = "auto";
      // HTML's modal size limit leaves 2em of padding and two medium borders.
      values.maxWidth = values.maxHeight = Object.freeze({unit:"math",kind:"calc",
        percent:100, px:-6-2*values.fontSize, nonNegative:true});
    }
  }
  if (element.namespaceURI === "http://www.w3.org/1999/xhtml" && (tag === "MENULIST" || element.hasAttributeNS(null, "popover"))
    && !(tag === "DIALOG" && element.hasAttribute("open"))) {
    topLayer = isPopoverOpen(element);
    values.display = hidden !== true && topLayer ? "block" : "none";
    values.position = "fixed";
    values.inset = [0, 0, 0, 0];
    values.margin = ["auto", "auto", "auto", "auto"];
    values.width = values.height = "fit-content";
    values.borderStyles = ["solid", "solid", "solid", "solid"];
    values.padding = Array(4).fill(values.fontSize * 0.25);
    values.color = INITIAL.color;
    values.overflowX = values.overflowY = "auto";
    values.backgroundColor = "rgba(255, 255, 255, 1)";
  }
  if (tag === "SUMMARY") {
    const details = element.parentElement;
    const principal = details?.tagName === "DETAILS"
      && [...details.children].find((child) => child.tagName === "SUMMARY") === element;
    values.display = principal ? "list-item" : "block";
    if (principal) values.listStyleType = details.hasAttribute("open") ? "disclosure-open" : "disclosure-closed";
  }
  if (element.namespaceURI === "http://www.w3.org/1999/xhtml") {
    if (tag === "CENTER") values.textAlign = "-webkit-center";
    const direction = element.getAttributeNS(null,"dir")?.toLowerCase();
    if (direction === "ltr" || direction === "rtl") values.direction = direction;
    else if (direction === "auto" || tag === "BDI" || tag === "INPUT" && element.type === "tel")
      values.direction = elementDirectionality(element);
  }

  // The engine has already resolved custom properties and owns its cascade
  // map for this element. Reuse it when every declaration is ordinary.
  // Public callers retain their original iterable, including its entries.
  let declarations;
  if (!ownedDeclarations) declarations = new Map(authorDeclarations ?? []);
  else if (authorDeclarations?.hasCustomProperties === false) declarations = authorDeclarations;
  else {
    declarations = new Map();
    authorDeclarations?.forEach((value, name) => {
      if (!name.startsWith("--")) declarations.set(name, value);
    });
  }
  // Resolve rollbacks exposed by a substitution before applying UA defaults
  // and before computing the font and other prerequisites for relative units.
  if(authorDeclarations?.deferredRollbacks)for(const name of authorDeclarations.deferredRollbacks){
    if(name.startsWith('--'))continue;
    const declaration=declarations.get(name);
    if(!declaration?.rollback)continue;
    const result=resolveRollback(declaration,item=>resolveVariables(item.value,customProperties,undefined,dependencies,item.attributeSubject,values));
    if(result)declarations.set(name,result);
    else declarations.delete(name);
  }
  if (tag === "FONT" && element.namespaceURI === "http://www.w3.org/1999/xhtml") fontHints(element, declarations);
  if ((tag === "OL" || tag === "UL" || tag === "LI") && element.namespaceURI === "http://www.w3.org/1999/xhtml"
      && !declarations.has('list-style-type') && !declarations.has('list-style')) {
    const value = listTypeHint(element);
    if (value) declarations.set('list-style-type', {name:'list-style-type', value, specificity:0, order:-1, layer:-Infinity});
  }
  if (["TD", "TH", "TR", "THEAD", "TBODY", "TFOOT"].includes(tag)
    && element.namespaceURI === "http://www.w3.org/1999/xhtml" && !declarations.has("text-align")) {
    const align = tableAlignment(element);
    if (align) declarations.set("text-align", {name:"text-align", value:align, specificity:0, order:-1, layer:-Infinity});
    else if (tag === "TH" && parentStyle?.textAlign?.startsWith("-webkit-"))
      declarations.set("text-align", {name:"text-align", value:"inherit", specificity:-1, order:-1, layer:-Infinity});
  }
  // HTML dimension attributes are presentational hints, below author CSS.
  // Percentages are supported by the legacy dimension parsing rules, even
  // though the modern authoring syntax normally uses non-negative integers.
  const tableColumn = tag === "COL" || tag === "COLGROUP";
  if (tag === "TABLE") {
    const spacing = /^[\t\n\f\r ]*(\d+)/.exec(element.getAttributeNS(null, "cellspacing") ?? "");
    if (spacing && !declarations.has("border-spacing"))
      declarations.set("border-spacing", {name:"border-spacing", value:spacing[1]+"px", specificity:0, order:-1, layer:-Infinity});
    const padding = /^[\t\n\f\r ]*(\d+)/.exec(element.getAttributeNS(null, "cellpadding") ?? "");
    if (padding) values.tableCellPadding = padding[1]+"px";
  } else if (parentStyle?.tableCellPadding != null) {
    if (tag === "TR" || tag === "TBODY" || tag === "THEAD" || tag === "TFOOT")
      values.tableCellPadding = parentStyle.tableCellPadding;
    else if ((tag === "TD" || tag === "TH") && !declarations.has("padding"))
      declarations.set("padding", {name:"padding", value:parentStyle.tableCellPadding, specificity:0, order:-1, layer:-Infinity});
  }
  if (tableColumn || ["TABLE", "TD", "TH", "IMG", "VIDEO", "IFRAME", "OBJECT", "EMBED"].includes(tag) || tag === "INPUT" && element.type === "image") {
    for (const name of tableColumn ? ["width"] : ["width", "height"]) {
      const match = /^[\t\n\f\r ]*(\d+(?:\.\d+)?)(%?)/.exec(element.getAttributeNS(null, name) ?? "");
      if (match && !declarations.has(name)) declarations.set(name, {
        name, value: `${match[1]}${match[2] || "px"}`, specificity: 0, order: -1, layer: -Infinity,
      });
    }
  }
  if ((tableColumn || ["TABLE", "TH", "TD", "TR", "THEAD", "TBODY", "TFOOT"].includes(tag))
    && !declarations.has("background-color") && !declarations.has("background")) {
    const value = legacyColor(element.getAttributeNS(null, "bgcolor"));
    if (value) declarations.set("background-color", { name:"background-color", value, specificity:0, order:-1, layer:-Infinity });
  }
  // SVG presentation attributes precede stylesheet rules at author origin.
  if (element.namespaceURI === "http://www.w3.org/2000/svg") {
    // Visit the attributes actually present. SVG presentation attributes
    // are unnamespaced even when a foreign attribute has the same name.
    const attributes = element[nativeAttributes]?.[itemsByNamespaceURI];
    if (attributes) {
      for (const attr of attributes.values()) {
        const name = attr.name;
        if (!attr.namespaceURI && SVG_PRESENTATION_PROPERTIES.has(name) && !declarations.has(name)) {
          const value=svgPresentation(element,name,attr.value);
          if(value!=null)declarations.set(name, { name, value, specificity:0, order:-1, layer:-Infinity });
        }
      }
    } else {
      for (const name of SVG_PRESENTATION_PROPERTIES) {
        const raw = element.getAttributeNS ? element.getAttributeNS(null, name) : element.getAttribute(name);
        const value = raw==null?null:svgPresentation(element,name,raw);
        if (value != null && !declarations.has(name)) declarations.set(name, { name, value, specificity:0, order:-1, layer:-Infinity });
      }
    }
  }
  const isLink = (tag === "A" || tag === "AREA") && element.hasAttribute("href");
  const control = controlKind(element);
  if (control === "hidden") values.display = "none";
  const frameless = tag === "IFRAME" && ["0", "no"].includes(element.getAttributeNS(null, "frameborder")?.trim().toLowerCase());
  const uaDeclarations = frameless ? UA_FRAMELESS_DECLARATIONS : UA_DECLARATIONS.get(tag);
  if (uaDeclarations) addUserAgentDefaults(declarations, uaDeclarations);
  if (tag === 'MENUBAR') addUserAgentDefaults(declarations, MENU_BAR);
  if (tag === 'MENULIST') {
    if (element.parentElement?.closest('menulist')) addUserAgentDefaults(declarations, MENU_NESTED);
    addUserAgentDefaults(declarations, MENU_LIST);
  }
  if (tag === 'SUBMENU' && hidden !== true) values.display = 'contents';
  if (tag === 'MENUITEM' || tag === 'MENUITEMCHECKBOX' || tag === 'MENUITEMRADIO') {
    const menu = element.parentElement?.closest('menubar,menulist');
    if (hidden !== true) values.display = menu?.localName === 'menulist' ? 'flex' : 'inline-flex';
    if (menu) addUserAgentDefaults(declarations, MENU_ITEM);
    if (actuallyDisabled(element)) addUserAgentDefaults(declarations, DISABLED_INK);
  }
  if (element.ownerDocument?.[activeElement] === element && matchesInteraction(element,'focus-visible'))
    addUserAgentDefaults(declarations, UA_FOCUS_RING);
  if ((tag === "ABBR" || tag === "ACRONYM") && element.hasAttributeNS(null,"title") && !declarations.has("text-decoration"))
    addUserAgentDefaults(declarations, UA_ABBREVIATION);
  if (tag === "BODY" || isLink) {
    const body = isLink ? element.ownerDocument?.body : element;
    if (body?.namespaceURI === "http://www.w3.org/1999/xhtml" && body.localName === "body") {
      const hint = (name, attr) => {
        if (declarations.has(name)) return;
        const value = legacyColor(body.getAttributeNS(null, attr));
        if (value) declarations.set(name, {name, value, specificity: 0, order: -1, layer: -Infinity});
      };
      if (!isLink) hint("background-color", "bgcolor");
      hint("color", isLink ? "link" : "text");
    }
    if (isLink) addUserAgentDefaults(declarations, UA_LINK_DECLARATIONS);
  }
  const selectButton = tag === 'BUTTON' && parentStyle?.baseSelect && element.parentElement?.tagName === 'SELECT'
    && element === element.parentElement.firstElementChild;
  if (selectButton && hidden !== true) values.display = 'contents';
  const controlDefaults = selectButton ? null : UA_CONTROL_DECLARATIONS[control];
  if (controlDefaults && actuallyDisabled(element))
    addUserAgentDefaults(declarations, ["range","image","file"].includes(control)?DISABLED_INK:DISABLED_FIELD);
  if (control==="text" && (element.type==="number"||element.type==="search") && !element.readOnly)
    addUserAgentDefaults(declarations,INPUT_DECORATION_SPACE);
  if (controlDefaults) addUserAgentDefaults(declarations, controlDefaults);
  // StyleEngine already merged inline declarations before resolving custom
  // properties. Direct callers still need the ordinary inline cascade here.
  for (const declaration of inlineCascaded ? [] : inlineDeclarations(element, element.getAttributeNS?.(null, "style") ?? "").values()) {
    const current = declarations.get(declaration.name);
    if (!current?.important || declaration.important) {
      declarations.set(declaration.name, { ...declaration, specificity: 1_000_000, order: Infinity });
    }
  }
  const reset = declarations.get("all");
  const resetValue = reset && resolveVariables(reset.value, customProperties, undefined, dependencies);
  if (reset && CSS_WIDE_KEYWORDS.has(resetValue)) {
    if (dependencies && resetValue === "inherit") dependencies.inheritsParent = true;
    // Expand before resolving font prerequisites. Competing declarations
    // keep their normal importance, specificity and source-order priority.
    for (const name of ALL_PROPERTIES) {
      const current = declarations.get(name);
      if (!current || compareDeclarations(reset, current) >= 0) declarations.set(name, { ...reset, name });
    }
  }
  if (element.namespaceURI === "http://www.w3.org/2000/svg") {
    const animated = svgAnimatedValues(element);
    // Keep a base path as its existing string. In particular, extracting the
    // display list shouldn't tokenize and allocate a second copy of each icon.
    if(element.localName==='path'){
      values.d=element.getAttributeNS(null,'d')??'';
      if(animated?.d!=null&&!declarations.get('d')?.important){
        values.d=animated.d;
        declarations.delete('d');
      }
    }
    const pathLength=animated?.pathLength??element.getAttributeNS(null,'pathLength');
    if(pathLength!=null&&/^[+]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?$/i.test(pathLength.trim())){
      values.pathLength=Number(pathLength);
      if(animated?.pathLength!=null&&!declarations.get('path-length')?.important)declarations.delete('path-length');
    }
    if (animated) for (const [name, raw] of Object.entries(animated)) {
      if (SVG_PRESENTATION_PROPERTIES.has(name) && !declarations.get(name)?.important) {
        const value=svgPresentation(element,name,raw);
        if(value!=null)declarations.set(name, {name, value, specificity: 1_000_001, order: Infinity});
      }
    }
  }
  const appearance = declarations.get("appearance");
  if (appearance) applyDeclaration(values, appearance, customProperties, parentStyle, dependencies);
  if (control || tag === 'LABEL') {
    const text = control === 'textarea' || control === 'text';
    const disabled = control && (values.appearance === 'base' || values.appearance === 'base-select') && actuallyDisabled(element);
    addUserAgentDefaults(declarations, disabled ? SELECT_DISABLED : text ? TEXT_CURSOR : DEFAULT_CURSOR);
  } else if (element.localName === 'a' && element.namespaceURI === 'http://www.w3.org/2000/svg' &&
      (element.hasAttribute('href') || element.hasAttributeNS('http://www.w3.org/1999/xlink', 'href'))) {
    addUserAgentDefaults(declarations, LINK_CURSOR);
  }
  if (control === 'select') {
    const list = (element.size || (element.multiple ? 4 : 1)) > 1;
    if (values.appearance === 'base-select') {
      values.baseSelect = true;
      for (const [name, declaration] of declarations)
        if (declaration.specificity === -1 && declaration !== appearance && !name.startsWith('outline')) declarations.delete(name);
      if (hidden !== true && !list) values.display = 'inline-flex';
      if (actuallyDisabled(element)) addUserAgentDefaults(declarations, SELECT_DISABLED);
      addUserAgentDefaults(declarations, SELECT_FACE);
    }
    if (list) {
      if (declarations.get('white-space')?.specificity === -1) declarations.delete('white-space');
      addUserAgentDefaults(declarations, SELECT_LIST);
    }
  } else {
    // Options may be wrapped in arbitrary markup inside a customizable select.
    if (parentStyle?.baseSelect) values.baseSelect = true;
    if (tag === 'OPTION') {
      if (hidden !== true) values.display = values.baseSelect ? 'flex' : 'block';
      if (element.parentElement?.tagName === 'OPTGROUP') values.fontWeight = 400;
      addUserAgentDefaults(declarations, values.baseSelect ? SELECT_OPTION : PLAIN_OPTION);
      if (actuallyDisabled(element)) addUserAgentDefaults(declarations, DISABLED_INK);
    } else if (tag === 'OPTGROUP') {
      if (hidden !== true) values.display = 'block';
      values.fontWeight = 700;
    } else if (tag === 'LEGEND' && values.baseSelect && element.parentElement?.tagName === 'OPTGROUP') {
      if (hidden !== true) values.display = 'block';
      addUserAgentDefaults(declarations, SELECT_LEGEND);
    } else if (tag?.startsWith('::') && SELECT_PARTS.has(tag)) addUserAgentDefaults(declarations, SELECT_PARTS.get(tag));
  }
  if (values.appearance === "none" && (control === "checkbox" || control === "radio")) {
    // The intrinsic check control supplies its own face and size in native mode.
    // Keep UA margins and box sizing, and let author declarations draw the custom face.
    for (const [name, declaration] of declarations) {
      if (declaration.specificity === -1 && (name === "width" || name === "height"
        || name.startsWith("border") || name === "background-color")) declarations.delete(name);
    }
  }
  // The font size comes first (em lengths use it), from whichever of
  // font-size and the font shorthand wins the cascade.
  const fontSize = declarations.get("font-size");
  const font = declarations.get("font");
  if (font && (!fontSize || compareDeclarations(font, fontSize) > 0)) {
    const fontValue = resolvedFontValue(font.value,customProperties,dependencies);
    if (dependencies && fontValue === "inherit") dependencies.inheritsParent = true;
    const parsed = parseFontShorthand(fontValue);
    if (CSS_WIDE_KEYWORDS.has(fontValue)) setProperty(values, "font-size", fontValue, parentStyle);
    else if (parsed) setProperty(values, "font-size", parsed.size, parentStyle);
  } else if (fontSize) {
    applyDeclaration(values, fontSize, customProperties, parentStyle, dependencies,
      fontSize.pendingBorder ? pendingShorthands ??= new Map() : null);
  }
  // light-dark() depends on the used scheme regardless of declaration order.
  const colorScheme = declarations.get("color-scheme");
  if (colorScheme) applyDeclaration(values, colorScheme, customProperties, parentStyle, dependencies,
    colorScheme.pendingBorder ? pendingShorthands ??= new Map() : null);
  const writingMode = declarations.get("writing-mode");
  if (writingMode) applyDeclaration(values, writingMode, customProperties, parentStyle, dependencies);
  const directionDeclaration = declarations.get("direction");
  if (directionDeclaration) applyDeclaration(values, directionDeclaration, customProperties, parentStyle, dependencies,
    directionDeclaration.pendingBorder ? pendingShorthands ??= new Map() : null);
  // Apply in cascade order so a later shorthand overrides earlier longhands and vice versa.
  const ordered = [...declarations.values()].sort(compareDeclarations);
  // Font-relative lengths such as ch use this element's final font, even
  // when width/padding appear before font-family or the font shorthand.
  let resetFont,variantCaps;
  for (let i = 0; i < ordered.length; i++) {
    const declaration = ordered[i];
    if (declaration.name === "font") {
      const fontValue = resolvedFontValue(declaration.value,customProperties,dependencies);
      if (dependencies && fontValue === "inherit") dependencies.inheritsParent = true;
      const parsed = parseFontShorthand(fontValue);
      if(parsed){resetFont='initial';variantCaps=parsed.variantCaps;}
      if (CSS_WIDE_KEYWORDS.has(fontValue)) {
        resetFont=fontValue;
        setProperty(values, "font-family", fontValue, parentStyle);
        setProperty(values, "font-weight", fontValue, parentStyle);
        setProperty(values, "font-style", fontValue, parentStyle);
        setProperty(values, "font-stretch", fontValue, parentStyle);
      }
      if (parsed) {
        setProperty(values, "font-family", parsed.family, parentStyle);
        setProperty(values, "font-weight", parsed.weight ?? "normal", parentStyle);
        setProperty(values, "font-style", parsed.style ?? "normal", parentStyle);
        setProperty(values, "font-stretch", parsed.stretch ?? "normal", parentStyle);
      }
    } else if (FONT_CASCADE_PROPERTIES.has(declaration.name)) {
      applyDeclaration(values, declaration, customProperties, parentStyle, dependencies,
        declaration.pendingBorder ? pendingShorthands ??= new Map() : null);
    }
  }
  applyCascadedLineHeight(values,declarations,customProperties,parentStyle,dependencies);
  if (!parentStyle) environment = {...environment,rootLineHeightStyle:values};
  for (let i = 0; i < ordered.length; i++) {
    const declaration = ordered[i];
    if(declaration.name==='font'){
      // Font metrics were resolved earlier. Apply its reset-only longhands
      // in cascade order relative to explicit feature declarations.
      if(resetFont&&(values.inheritedKeywords||variantCaps&&variantCaps!=='normal'||resetFont==='inherit'||resetFont==='unset'))
        for(const name of fontResets.keys())applyKeywordProperty(values,name,
          name==='font-variant-caps'&&variantCaps||resetFont,parentStyle,computedLength);
      continue;
    }
    if (declaration.name === "appearance" || declaration.name.startsWith("--") || EARLY_CASCADE_PROPERTIES.has(declaration.name)) continue;
    applyDeclaration(values, declaration, customProperties, parentStyle, dependencies,
      declaration.pendingBorder ? pendingShorthands ??= new Map() : null);
  }
  // HTML rendering § Widgets: the input's outer box clips even when an
  // author requests scrolling. Range and checkable controls are exceptions.
  if (tag === "INPUT" && control !== "range" && control !== "checkbox" && control !== "radio")
    values.overflowValueX = values.overflowValueY = "clip";
  resolveOverflow(values);
  // The single-line editor still scrolls its text to reveal the caret.
  // This internal offset does not make the field a scrollable flex/grid item.
  if (control === "text") values.overflowScrollX = "hidden";
  if(values.justifyItems==='legacy') {
    values.justifyItems=parentStyle?.justifyItems?.startsWith('legacy ')?parentStyle.justifyItems:'normal';
  }
  // CSS Position 4: an in-flow position in the top layer computes to absolute.
  // Fullscreen UA !important rules outrank author styles. The object-fit
  // default above intentionally participates in the ordinary cascade.
  if ((fullscreen || tag === "::backdrop") && values.display === "contents") values.display = "block";
  if (fullscreen) {
    values.position = "fixed";
    values.inset = [0,0,0,0];
    values.margin = [0,0,0,0];
    values.boxSizing = "border-box";
    values.minWidth = values.minHeight = 0;
    values.maxWidth = values.maxHeight = "none";
    values.width = values.height = FULL_PERCENT_LENGTH;
    values.transform = null;
    if (tag === "IFRAME") {
      values.borderColors = INITIAL.borderColors;
      values.borderWidths = INITIAL.borderWidths;
      values.borderStyles = ["none","none","none","none"];
      values.padding = [0,0,0,0];
    }
  }
  // Keep the traditional combined field for layout and editing. The two
  // overlapping shorthands now cascade and inherit as individual longhands.
  if(values.inheritedKeywords){
    const options=fontOptions(values.inheritedKeywords);
    if(options)values.fontOptions=options;
    const adjust=values.inheritedKeywords.fontSizeAdjust;
    if(adjust&&adjust!=='none')adjustFontSize(values,adjust);
  }
  if (values.inheritedKeywords && values.inheritedKeywords !== parentStyle?.inheritedKeywords) {
    const {whiteSpaceCollapse,textWrapMode,whiteSpaceTrim}=values.inheritedKeywords;
    values.whiteSpace=whiteSpaceValue(whiteSpaceCollapse,textWrapMode,whiteSpaceTrim);
  }
  // Editing carries authored white-space across paragraph boundaries. The
  // default preformatted rendering belongs only to the pre/listing itself.
  if ((tag==='PRE'||tag==='LISTING')&&!declarations.has('white-space')&&
      !declarations.has('white-space-collapse')&&!declarations.has('text-wrap-mode')&&
      !declarations.has('white-space-trim'))values.defaultPreformatted=true;
  if (topLayer && values.position !== "fixed" && values.position !== "absolute") values.position = "absolute";
  // Floats (approximation): laid out as atomic inlines in the line, left floats
  // in order and right floats at the line's end. Absolutely positioned boxes
  // and flex/grid items do not float (CSS 2 §9.7, Flexbox §4, Grid §6).
  const parentDisplay = parentStyle?.display === "contents" ? parentStyle.contentsParentDisplay : parentStyle?.display;
  const flexOrGridItem = parentDisplay === "flex" || parentDisplay === "inline-flex" ||
    parentDisplay === "grid" || parentDisplay === "inline-grid";
  // CSS Display §2.7. A contents wrapper participates in inheritance, but
  // the nearest ancestor box determines whether the child's display changes.
  if (values.display === "contents") values.contentsParentDisplay = parentDisplay;
  else if (flexOrGridItem) {
    switch (values.display) {
      case "inline-flex": values.display = "flex"; break;
      case "inline-grid": values.display = "grid"; break;
      case "inline-table": values.display = "table"; break;
      case "-webkit-inline-box": values.display = "-webkit-box"; break;
      default:
        if (values.display === "inline" || values.display === "inline-block" || values.display.startsWith("table-"))
          values.display = "block";
    }
  }
  if (values.float !== "none" && (["absolute", "fixed"].includes(values.position) || flexOrGridItem)) values.float = "none";
  if (values.float !== "none" && !["none", "contents"].includes(values.display)) {
    values.display = { flex: "inline-flex", grid: "inline-grid", "inline-flex": "inline-flex", "inline-grid": "inline-grid" }[values.display]
      ?? "inline-block";
  }
  // A border side is only drawn with a visible style; currentColor follows `color`.
  values.borderWidths = values.borderStyles === INITIAL.borderStyles ? INITIAL.borderWidths
    : Object.freeze(values.borderSpecifiedWidths.map((width, index) =>
      ["none", "hidden"].includes(values.borderStyles[index]) ? 0 : width));
  values.borderColors = resolvedBorderColors(values.borderColors, values.color);
  if (values.backdropFilter?.includes('currentcolor')) {
    values.backdropFilterWithCurrentColor = values.backdropFilter;
    values.backdropFilter = values.backdropFilter.replaceAll('currentcolor', serializeComputedColor(values.color));
  }
  if (values.filter?.includes('currentcolor')) {
    values.filterWithCurrentColor = values.filter;
    values.filter = values.filter.replaceAll('currentcolor', serializeComputedColor(values.color));
  }
  if(values.backgroundColorWithCurrentColor){
    // Inherited currentcolor is resolved against this element's final ink.
    values.backgroundColor=resolvedColor(values.backgroundColorWithCurrentColor,values.colorScheme,values.color)??values.backgroundColor;
  }
  // currentColor is resolved only after the final color declaration. Keep
  // its identity on inherited shadows so a child's own color still applies.
  if (values.boxShadow?.some(shadow => shadow.currentColor)) values.boxShadow = Object.freeze(
    values.boxShadow.map(shadow => shadow.currentColor ? Object.freeze({...shadow, color: values.color}) : shadow));
  // Initial/inherited arrays are already immutable. Setters use copy-on-write;
  // retain those arrays, but still isolate any mutable caller-owned values.
  values.borderStyles = Object.isFrozen(values.borderStyles) ? values.borderStyles : Object.freeze([...values.borderStyles]);
  values.borderSpecifiedWidths = Object.isFrozen(values.borderSpecifiedWidths) ? values.borderSpecifiedWidths : Object.freeze([...values.borderSpecifiedWidths]);
  // Keep the legacy single-radius field consistent after shorthand expansion.
  values.borderRadius = values.borderTopLeftRadius[0];
  if (values.color === "rgba(0, 0, 0, 0)" && values.backgroundClip === "text" && values.backgroundImage) {
    values.color = gradientFallbackColor(values.backgroundImage) ?? values.color;
  }
  // Text decorations propagate to in-flow descendants, but not into atomic
  // inlines or out-of-flow boxes (CSS Text Decoration 3 §2.1). Each ancestor's
  // lines keep their own color in the spec; here the innermost color wins.
  const atomic = /^inline-/.test(values.display) || ["absolute", "fixed"].includes(values.position);
  let decorations = atomic ? null : parentStyle?.textDecorations ?? null;
  if (Array.isArray(values.textDecorationLine)) {
    // Blink is observable in CSSOM but paints no line. Resolve percentages
    // against the decorating box before propagating the line to descendants.
    const own = values.textDecorationLine;
    const lines = own.includes("blink") ? own.filter(line => line !== "blink") : own;
    const thickness = typeof values.textDecorationThickness === "string"
      ? null : fontRelativeLength(values.textDecorationThickness, values.fontSize);
    if (lines.length) decorations = Object.freeze({
      lines: Object.freeze([...new Set([...(decorations?.lines ?? []), ...lines])]),
      color: values.textDecorationColor ?? values.color,
      style: values.textDecorationStyle,
      ...(Number.isFinite(thickness) ? {thickness} : {}),
    });
  }
  values.textDecorations = decorations;
  if (control === "button" && tag === "INPUT" && values.height==="auto" && values.minHeight==="auto") values.minHeight=values.fontSize*1.2;
  if (control === "textarea" || control === "text") applyControlSize(element, control, values);
  if (values.contentVisibility === "auto") {
    // Automatic content skipping always uses the last remembered size
    // when one is available, even for a plain fallback length.
    for (const name of ["containIntrinsicWidth", "containIntrinsicHeight"]) {
      if (!values[name]?.auto) values[name] = Object.freeze({auto:true, length:values[name]?.length ?? null});
    }
  }
  values.margin = Object.freeze(values.margin);
  values.inset = Object.isFrozen(values.inset) ? values.inset : Object.freeze([...values.inset]);
  values.padding = Object.freeze(values.padding);
  return Object.freeze(values);
  } finally {
    environment = previousEnvironment;
  }
}

function lineHeightDeclaration(declarations) {
  const line = declarations.get('line-height'),font = declarations.get('font');
  return font && (!line || compareDeclarations(font,line)>0) ? font : line;
}

function applyCascadedLineHeight(style,declarations,customProperties,parentStyle,dependencies) {
  const line = declarations.get('line-height'),font = declarations.get('font');
  if (font || line) {
    const apply = declaration => applyDeclaration(style,declaration.name === 'font' ? {...declaration,name:'font-parts'} : declaration,
      customProperties,parentStyle,dependencies);
    // Preserve the previous application order, including ignored invalid
    // declarations; only move the completed result before other lengths.
    if (font && line) {
      if (compareDeclarations(font,line)>0) {apply(line);apply(font);}
      else {apply(font);apply(line);}
    } else apply(font ?? line);
  }
  // Inherited unitless values remain factors; relative lengths below must
  // observe the child's final font size rather than its parent's old pixels.
  if (style.lineHeightFactor != null) style.lineHeight = style.lineHeightFactor * style.fontSize;
}

// Registered lh is computed before the element's ordinary cascade. Supply
// its final font traits when normal (or ex/ch in line-height) needs metrics.
// This path is lazy and is never used by documents without registrations.
function applyRegisteredFontTraits(style,declarations,customProperties,parentStyle) {
  const font = declarations.get('font');
  let parsed, value;
  for (const name of ['font-family','font-weight','font-style','font-stretch']) {
    let declaration = declarations.get(name);
    if (name === 'font-stretch') {
      const width = declarations.get('font-width');
      if (width && (!declaration || compareDeclarations(width,declaration)>0)) declaration = width;
    }
    if (font && (!declaration || compareDeclarations(font,declaration)>0)) {
      if (value === undefined) {value = resolvedFontValue(font.value,customProperties);parsed = parseFontShorthand(value);}
      if (CSS_WIDE_KEYWORDS.has(value)) setProperty(style,name,value,parentStyle);
      else if (parsed) setProperty(style,name,parsed[{'font-family':'family','font-weight':'weight','font-style':'style','font-stretch':'stretch'}[name]] ?? 'normal',parentStyle);
    } else if (declaration) applyDeclaration(style,declaration,customProperties,parentStyle);
  }
}

/**
 * A declaration block, parsed on first use. A large site ships tens of
 * thousands of rules and only a few percent ever match, so blocks are kept
 * as ranges of the sheet text until a rule applies (the idea of Blink's
 * CSSLazyParsingState, core/css/parser/css_lazy_parsing_state.cc, BSD).
 */
class DeclarationBlock {
  #css;
  #start;
  #end;
  #parsed = null;
  #overflow;
  #border;

  constructor(css, start, end, overflow = null, border = null) {
    this.#css = css;
    this.#start = start;
    this.#end = end;
    this.#overflow = overflow;
    this.#border = border;
  }

  #parse() {
    if (!this.#parsed) {
      const map = restoreBorderDeclarations(restoreOverflowDeclarations(parseDeclarations(this.#css.slice(this.#start, this.#end),{quirks:environment.quirks}),this.#overflow),this.#border);
      // Arrays and flags for the cascade loop: iterating Maps is slow once SES
      // lockdown() has frozen their intrinsics.
      const list = [...map.values()];
      this.#parsed = { map, list, custom: list.some((declaration) => declaration.name.startsWith("--")) };
      this.#css = null;
      this.#overflow = null;
      this.#border = null;
    }
    return this.#parsed;
  }

  get map() {
    return this.#parse().map;
  }

  get list() {
    return this.#parse().list;
  }

  get hasCustomProperties() {
    return this.#parse().custom;
  }
}

/**
 * One selector of a style rule. Specificity and declarations are computed on
 * first use: most selectors of a large site never match.
 */
class StyleRule {
  #selectorText;
  #specificity = null;
  #block;

  constructor(selector, selectorText, pseudo, block, order) {
    this.selector = selector;
    this.#selectorText = selectorText;
    this.pseudo = pseudo;
    this.#block = block;
    this.order = order;
  }

  get specificity() {
    return this.#specificity ??= selectorSpecificity(this.#selectorText);
  }

  get declarations() {
    return this.#block.map;
  }

  get declarationList() {
    return this.#block.list;
  }

  get hasCustomProperties() {
    return this.#block.hasCustomProperties;
  }

  /** The same rule as a separate object (its own order and layer). */
  copy() {
    const rule = new StyleRule(this.selector, this.#selectorText, this.pseudo, this.#block, this.order);
    // The parse cache is already partitioned by selector mode. Scopes that
    // combine this sheet with different siblings can share selector analysis
    // while keeping cascade order, layer rank and match state on each copy.
    rule.selectorSource = this;
    rule.layerNode = this.layerNode;
    if(this.cueSelector)rule.cueSelector=this.cueSelector;
    if(this.containers)rule.containers=this.containers;
    if(this.namespaces)rule.namespaces=this.namespaces;
    return rule;
  }
}

/** Feature queries use the same property setter as rendering, with a detached
 * probe. Happy DOM validates declaration syntax; the probe prevents advertising
 * stored-only properties that our renderer does not implement. */
export function supportsDeclaration(property, input) {
  const name = textWrappingProperty(canonicalCssProperty(trimCSSWhitespace(String(property)).toLowerCase()));
  const value = trimCSSWhitespace(String(input));
  if (!/^--[\w-]+$|^-?[a-z][a-z-]*$/.test(name) || !value) return false;
  if(/^revert-rule$/i.test(value))return supportsDeclaration(name,'initial');
  if(name==='all')return CSS_WIDE_KEYWORDS.has(value.toLowerCase())||!!parseCSSComponentValues(value)?.pending;
  if(/(?:attr|if)\(/i.test(value)){
    const parsed=registeredValueTokens(value);
    if(!parsed)return false;
    if(parsed.pending)return name.startsWith('--')||supportsDeclaration(name,'initial');
  }
  if(name==='font'&&SYSTEM_FONT_VALUES.has(value.toLowerCase()))return true;
  if (name === 'caret-color') return normalizeCaretColor(value) !== null;
  if (name === 'perspective' || name === 'perspective-origin') return normalizePerspective(name,value) !== null;
  const anchor = normalizeAnchorProperty(name,value);
  if (anchor !== undefined) return anchor !== null;
  const weight=normalizeFontWeight(name,value);
  if(weight!==undefined)return weight!==null;
  const family=normalizeFontFamily(name,value);
  if(family!==undefined)return family!==null;
  const alignment=normalizeAlignment(name,value);
  if(alignment!==undefined)return alignment!==null;
  if(listStyleLonghands(name))return expandListStyle(name,value)!==null;
  if(name==='flex')return expandFlex(name,value)!==null;
  if(pageBreakAliases.has(name))return expandPageBreak(name,value)!==null;
  if(name==='grid'||name==='grid-template')return validGridShorthand(name,value);
  if(gridPlacementLonghands(name))return expandGridPlacement(name,value)!==null;
  const gap=supportsGap(name,value);
  if(gap!==undefined)return gap;
  if (name === 'mask') return expandMask(value) !== null;
  if (name === 'transition') return expandTransition(value) !== null;
  if (name === '-webkit-text-stroke') return expandBorderValue(name, value) !== null;
  const background = expandBackgroundValue(name, value);
  if (background === null) return false;
  if (background !== undefined && expandBackgroundValue(name, value, false) === null) return true;
  const willChange=normalizeWillChange(name,value);
  if(willChange!==undefined)return willChange!==null;
  const margin=normalizeMargin(name,value);
  if(margin!==undefined)return margin!==null;
  const padding=supportsPadding(name,value);
  if(padding!==undefined)return padding;
  const inset=supportsInset(name,value);
  if(inset===false)return false;
  // Valid pending values may acquire their type at substitution time. For a
  // concrete value still run the real property setter probe below, so stored
  // math syntax is not advertised unless the layout value can be computed.
  if (inset===true && (normalizeInset(name,value,false)===null || /sibling-(?:index|count)\(/i.test(value))) return true;
  const borderValue = normalizeBorderOrGlyphStyle(name, value);
  if (name === '-webkit-tap-highlight-color') return borderValue != null;
  if (borderValue === null) return false;
  // A valid reset (e.g. border-block: none) may leave the initial style
  // unchanged. A write to the probe below is not required for these values.
  if (borderValue !== undefined && (name.startsWith('outline')||name.startsWith('border-image'))) return true;
  if (borderValue !== undefined && name.startsWith("border-")) {
    const parsed = parseCSSComponentValues(borderValue);
    return parsed.pending || supportsLengthUnits(parsed.tokens);
  }
  const radius = normalizeBorderRadius(name, value);
  if (radius === null) return false;
  if(radius!==undefined&&radiusSides.has(name)){
    const parsed=parseCSSComponentValues(radius);
    return parsed.pending||supportsLengthUnits(parsed.tokens);
  }
  // The shared radius tokenizer also validates escaped/non-ASCII var/env
  // names, which the older general feature-query scanner cannot represent.
  if (radius !== undefined && normalizeBorderRadius(name, value, false) === null) return true;
  const backgroundSize = normalizeBackgroundSize(name, value);
  if (backgroundSize !== undefined) return backgroundSize !== null;
  const sizing = normalizeSizingValue(name,value);
  if (sizing === null) return false;
  if (sizing!==undefined && /sibling-(?:index|count)\(/i.test(value)) return true;
  const shape = normalizeShapeValue(name, value);
  if (shape !== undefined) return shape !== null;
  const table = supportsTableValue(name, value);
  if (table !== undefined) return table;
  const overflow = normalizeOverflow(name, value);
  if (overflow !== undefined) return overflow !== null;
  const shadow = normalizeBoxShadow(name, value);
  if (shadow !== undefined) return shadow !== null;
  const opacity = normalizeOpacity(name, value);
  if (opacity !== undefined) return opacity !== null;
  const flexFactor = normalizeFlexFactor(name, value);
  if (flexFactor !== undefined) return flexFactor !== null;
  const layoutKeyword = normalizeLayoutKeyword(name, value);
  if (layoutKeyword !== undefined) return layoutKeyword !== null;
  const textWrapping = normalizeTextWrapping(name, value);
  if (textWrapping !== undefined) return textWrapping !== null;
  const decorationStyle = normalizeDecoration(name, value);
  if (decorationStyle !== undefined) return decorationStyle !== null;
  const animationEnum = normalizeAnimationEnum(animationProperty(name), value);
  if (animationEnum !== undefined) return animationEnum !== null;
  const syntax = declarationValueSyntax(value);
  if (!syntax) return false;
  const manager = new CSSPropertyManager();
  try {
    if (name.startsWith('--')) return true;
    let written = false;
    const probe = new Proxy({...INITIAL}, {set(target,key,value) {
      written = true; target[key] = value; return true;
    }});
    setProperty(probe, name, 'initial');
    if (!written) return false;
    if (syntax.variables) return true;
    manager.set(name, value, false);
    if (!manager.get(name)) return false;
    written = false;
    // CSS.supports tests the grammar independently of the current subject's
    // container tree. Use viewport bases for numeric validation alone.
    if(/cq(?:[whib]|min|max)\b/i.test(value)){
      const previous=environment;
      environment={...environment,subject:null,syntaxProbe:true};
      try{setProperty(probe,name,value,INITIAL);}
      finally{environment=previous;}
    }else setProperty(probe, name, value, INITIAL);
    return written;
  } catch { return false; }
}

// Unitless physical sizes are parsed as pixels in a quirks-mode sheet.
// Apply the same conversion to feature tests evaluated in that sheet.
function quirksSize(name,value){
  return /^(?:(?:min|max)-)?(?:width|height)$/i.test(name)&&/^[+]?(?:\d*\.)?\d+(?:e[+-]?\d+)?$/i.test(value)
    ? value+'px' : value;
}

export function supportsCSS(condition, allowBare = false) {
  const declaration=environment.quirks?(name,value)=>supportsDeclaration(name,quirksSize(name,value)):supportsDeclaration;
  return supportsCondition(condition, declaration, allowBare);
}

/**
 * Parses style rules, descending into conditional group rules. `@media` is
 * evaluated against the viewport; `@supports` and `@layer` blocks are applied;
 * other at-rules (`@font-face`, `@keyframes`, ...) are skipped.
 */
export function parseStyleSheet(source, viewport = environment, counter = { order: 0 }) {
  const rules = [];
  // Repeated conditions share the same viewport for this synchronous parse.
  // Drop the cache with the parse so a resize or another document starts fresh.
  let mediaResults;
  function matchesMedia(condition) {
    mediaResults ??= new Map();
    const cached = mediaResults.get(condition);
    if (cached !== undefined) return cached;
    const matched = mediaQueryMatches(condition, viewport);
    mediaResults.set(condition, matched);
    return matched;
  }
  const overflowSnapshots = overflowSheetSnapshots(source);
  const borderSnapshots = borderSheetSnapshots(source);
  const css = stripCSSComments(source);
  // Cascade layers are ordered across every sheet parsed with this counter.
  counter.layers ??= newLayer(null);
  // Collected during the same parse and cached with its rules. Only a source
  // proven to affect matching subjects can participate in stylesheet-delta
  // invalidation; this flag does not change which rules the parser accepts.
  counter.localCascadeOnly ??= true;

  let namespaces,allowNamespace=true,containers;
  function addRule(selectors, start, end, layer) {
    const block = new DeclarationBlock(css, start, end, overflowSnapshots?.get(start), borderSnapshots?.get(start));
    // Most rules have a single selector. Don't allocate a selector list for it.
    if (!selectors.includes(",")) return addSelector(selectors.trim(), block, layer);
    for (const selector of splitSelectorList(selectors)) addSelector(selector.trim(), block, layer);
  }
  function addSelector(selectorText, block, layer) {
    if (!selectorText) return;
    const {selector, pseudo, cueSelector} = splitPseudoElement(selectorText);
    if (pseudo === undefined) return;
    const specificityText=selectorText.includes('|')?selectorWithoutPrefixes(selectorText):selectorText;
    const rule = new StyleRule(selector, specificityText, pseudo, block, counter.order++);
    if(cueSelector)rule.cueSelector=cueSelector;
    if(containers)rule.containers=containers;
    if(namespaces)rule.namespaces=namespaces;
    rule.layerNode = layer;
    rules.push(rule);
  }
  function parseBlock(scanner, start, end, layer = null, parentSelector = null) {
    let index = start;
    // Consecutive declarations on either side of a nested rule form
    // separate declaration blocks. Each block has one cascade position.
    let firstDeclaration;
    const flushDeclarations=limit=>{
      if(firstDeclaration===undefined)return;
      addRule(parentSelector,firstDeclaration,limit,layer);
      firstDeclaration=undefined;
    };
    while (index < end) {
      const delimiter = scanner.nextRuleDelimiter(css, index, end);
      if (delimiter >= 0 && css.charCodeAt(delimiter) === 59) {
        counter.localCascadeOnly = false; // definitions/imports/unknown statements
        // `@layer a, b;` declares layer order without rules.
        const statement = css.slice(index, delimiter).trim();
        if(parentSelector&&!statement.startsWith('@'))firstDeclaration??=index;
        else flushDeclarations(index);
        if (allowNamespace && /^@namespace\s/i.test(statement)) {
          const entry=namespaceDeclaration(statement);
          if(entry)(namespaces??=new Map()).set(...entry);
        }
        if (/^@layer\s/i.test(statement)) {
          for (const name of statement.slice(6).split(",").map((part) => part.trim()).filter(Boolean)) {
            declareLayer(layer ?? counter.layers, name);
          }
        }
        index = delimiter + 1;
        continue;
      }
      const open = delimiter;
      if (open === -1) {
        if (parentSelector) {firstDeclaration??=index;flushDeclarations(end);}
        else if (css.slice(index, end).trim()) counter.localCascadeOnly = false;
        break;
      }
      flushDeclarations(index);
      allowNamespace=false;
      const close = scanner.matchingBrace(css, open, end);
      if (close === end) counter.localCascadeOnly = false;
      const prelude = css.slice(index, open).trim();
      if (prelude.startsWith("@")) {
        const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase();
        const condition = prelude.slice(name ? name.length + 1 : 1).trim();
        if (name === 'property' && !parentSelector) {
          counter.localCascadeOnly = false;
          const descriptors = parseDeclarationText(css.slice(open+1,close),true).rules;
          const definition = compilePropertyRule(condition, descriptors, {supports:supportsDeclaration});
          if (definition) (counter.properties ??= []).push({name:definition.name,nameText:condition,descriptors,layer});
        } else if (name === 'position-try' && /^--[\w-]+$/.test(condition)) {
          counter.localCascadeOnly = false;
          (counter.positionTries ??= new Map()).set(condition, new DeclarationBlock(css, open+1, close));
        } else if (name === "container") {
          counter.localCascadeOnly=false;
          const query=compileContainer(condition);
          if(query){
            const outer=containers;
            containers=outer?[...outer,query]:[query];
            parseBlock(scanner,open+1,close,layer,parentSelector);
            containers=outer;
          }
        } else if (name === "layer") {
          counter.localCascadeOnly = false;
          // A named layer block, or an anonymous one (a layer of its own).
          const parent = layer ?? counter.layers;
          const inner = condition ? declareLayer(parent, condition) : declareLayer(parent, `${ANONYMOUS_LAYER}${counter.order}`);
          parseBlock(scanner, open + 1, close, inner, parentSelector);
        } else if (name === "media" || name === "supports") {
          if (name === "media" ? matchesMedia(condition) : supportsCSS(condition)) {
            parseBlock(scanner, open + 1, close, layer, parentSelector);
          } else if (counter.localCascadeOnly) {
            // Inactive style rules add no subjects at this viewport. The
            // viewport key forces a fresh parse on resize. Keep the full
            // fallback for unvisited at-rules (e.g. definitions and layers).
            const at = css.indexOf("@", open + 1);
            if (at !== -1 && at < close) counter.localCascadeOnly = false;
          }
        } else if (name !== "font-face" || condition) counter.localCascadeOnly = false;
        // @font-face registers a resource. The renderer invalidates layout
        // and font-relative computed lengths when the available faces change.
      } else if (prelude) {
        let selectors = !parentSelector ? prelude : splitSelectorList(prelude).map(selector => {
          const parent = splitSelectorList(parentSelector).length === 1 ? parentSelector : ':is(' + parentSelector + ')';
          return selector.includes('&') ? selector.replaceAll('&', () => parent) : parent + ' ' + selector.trim();
        }).join(', ');
        // Check the parent before nesting wraps it in a forgiving :is().
        if (selectors.includes(',')) {
          const list=styleSelectorList(selectors,namespaces);
          if (!list) { index=close+1; continue; }
          selectors=list.join(', ');
        }
        const nested = css.indexOf('{', open + 1);
        if (nested >= 0 && nested < close && scanner.findTopLevel(css, "{", open + 1, close) >= 0)
          parseBlock(scanner, open + 1, close, layer, selectors);
        else addRule(selectors, open + 1, close, layer);
      }
      index = close + 1;
    }
    flushDeclarations(end);
  }

  scanStyleSheet(css, parseBlock);
  return rules;
}

/** Named keyframes share the stylesheet parser's balanced blocks and media filtering. */
export function extractAnimationKeyframes(source, viewport = environment) {
  const result = new Map();
  const css = stripCSSComments(source);
  // A raw occurrence is only a candidate. Keep parsing the surrounding
  // rules so quoted text, skipped groups and media conditions retain their
  // semantics. Find the next candidate once across the depth-first walk.
  const markers = /@(?:-webkit-)?keyframes\s/ig;
  let next = markers.exec(css)?.index ?? css.length;
  if (next === css.length) return result;
  function visit(scanner, start, end) {
    let index = start;
    while (index < end) {
      if (next < index) {
        markers.lastIndex = index;
        next = markers.exec(css)?.index ?? css.length;
      }
      if (next >= end) break;
      const delimiter = scanner.nextRuleDelimiter(css, index, end);
      if (delimiter >= 0 && css.charCodeAt(delimiter) === 59) { index=delimiter+1;continue; }
      const open = delimiter;
      if (open < 0) break;
      const close = scanner.matchingBrace(css, open, end);
      if (next >= close) {
        index = close + 1;
        continue;
      }
      const prelude = css.slice(index, open).trim();
      const match = /^@(?:-webkit-)?keyframes\s+([\s\S]+)$/i.exec(prelude);
      const name=match&&keyframesName(match[1]);
      if (name) {
        const frames = [];
        let offset = open + 1;
        while (offset < close) {
          const from = scanner.findTopLevel(css, "{", offset, close);
          if (from < 0) break;
          const to = scanner.matchingBrace(css, from, close);
          const declarations = parseDeclarations(css.slice(from + 1, to));
          for (const selector of css.slice(offset, from).split(",")) {
            const text = selector.trim();
            const at = text === "from" ? 0 : text === "to" ? 1 : /^(?:\d*\.)?\d+%$/.test(text) ? parseFloat(text)/100 : NaN;
            if (at >= 0 && at <= 1) frames.push({offset:at, declarations});
          }
          offset = to + 1;
        }
        result.set(name,frames.sort((a,b)=>a.offset-b.offset));
      } else if ((/^@supports\b/i.test(prelude) && supportsCSS(prelude.slice(9).trim())) || /^@layer(?:\s|$)/i.test(prelude)
        || (/^@media\b/i.test(prelude) && mediaQueryMatches(prelude.slice(6).trim(), viewport))) visit(scanner, open+1, close);
      index = close + 1;
    }
  }
  scanStyleSheet(css, visit);
  return result;
}

/** Font resource descriptors, separate from selector rules (CSS Fonts §4). */
export function extractFontFaces(source, baseURL, viewport = environment) {
  const css = stripCSSComments(source);
  const faces = [];
  function visit(scanner, start, end) {
    let index = start;
    while (index < end) {
      const delimiter = scanner.nextRuleDelimiter(css, index, end);
      if (delimiter >= 0 && css.charCodeAt(delimiter) === 59) {
        index = delimiter + 1;
        continue;
      }
      const open = delimiter;
      if (open === -1) break;
      const close = scanner.matchingBrace(css, open, end);
      const prelude = css.slice(index, open).trim();
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase();
      if (name === "font-face") {
        const descriptors = parseDeclarations(css.slice(open + 1, close),{fontFace:true});
        const value = (name) => descriptors.get(name)?.important ? undefined : descriptors.get(name)?.value;
        const family = fontFaceFamily(value("font-family"));
        const sources = fontFaceSources(value("src"), baseURL);
        if (family && sources.length) {
          const weight = fontWeightRange(value("font-weight") ?? "normal") ?? [400,400];
          const style = /^(normal|italic|oblique)(?:\s|$)/.exec(value("font-style") ?? "normal")?.[1] ?? "normal";
          const stretches = (value("font-width") ?? value("font-stretch") ?? "normal").split(/\s+/).map(fontStretch);
          const stretch = stretches.length <= 2 && stretches.every(Number.isFinite)
            ? [Math.min(...stretches), Math.max(...stretches)] : [100, 100];
          const display = value("font-display");
          faces.push({ family, sources, weight, style, stretch,
            unicodeRanges: fontFaceUnicodeRanges(value("unicode-range")),
            display: ["auto", "block", "swap", "fallback", "optional"].includes(display) ? display : "auto" });
        }
      } else if (name === "layer" || (name === "supports" && supportsCSS(prelude.slice(9).trim()))
        || name === "media" && mediaQueryMatches(prelude.slice(6).trim(), viewport)) {
        visit(scanner, open + 1, close);
      }
      index = close + 1;
    }
  }
  scanStyleSheet(css, visit);
  return faces;
}



function fontFaceFamily(value) {
  if(!value)return null;
  const parsed=parseFontFamily(value,false);
  return parsed?.entries?.length===1&&!parsed.entries[0].generic?parsed.entries[0].name:null;
}

export function fontFaceSources(value, baseURL, strict = false) {
  if (!value) return [];
  const result = [];
  for (const source of splitTopLevel(value, ",")) {
    const match = /^(url|local)\(\s*((?:"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|[^)]*?))\s*\)\s*(.*)$/i.exec(source);
    if (!match) continue;
    const target = decodeCssString(match[2]);
    if (!target) continue;
    if (match[1].toLowerCase() === "local") {
      if (!match[3]) result.push({ local: target });
      continue;
    }
    let url;
    try { url = new URL(target, baseURL).href; } catch { continue; }
    const format = /^format\(\s*([^)]*)\s*\)/i.exec(match[3]);
    const rest = format ? match[3].slice(format[0].length).trim() : match[3];
    if (rest && !/^tech\([^)]*\)$/i.test(rest)) continue;
    result.push({ url, ...(format ? { format: decodeCssString(format[1]).toLowerCase() } : {}),
      ...(rest ? { tech: rest.slice(5, -1).split(",").map((part) => part.trim().toLowerCase()) } : {}) });
  }
  return strict && result.length !== splitTopLevel(value, ",").length ? [] : result;
}

export function fontFaceUnicodeRanges(value) {
  const fallback = [[0, 0x10ffff]];
  if (!value) return fallback;
  const ranges = [];
  for (const token of value.split(",")) {
    const match = /^\s*U\+([\da-f]{1,6})(?:-([\da-f]{1,6}))?\s*$|^\s*U\+([\da-f]{0,5}\?{1,6})\s*$/i.exec(token);
    if (!match || match[3]?.length > 6) return fallback;
    const from = parseInt(match[3]?.replaceAll("?", "0") ?? match[1], 16);
    const to = Math.min(0x10ffff, parseInt(match[3]?.replaceAll("?", "F") ?? match[2] ?? match[1], 16));
    if (from > to || from > 0x10ffff) return fallback;
    ranges.push([from, to]);
  }
  return ranges.length ? ranges : fallback;
}

function newLayer(parent) {
  return { parent, children: new Map(), rank: Infinity };
}

const ANONYMOUS_LAYER = "\0anonymous";

function hasAnonymousLayer(node) {
  for (const [name, child] of node.children) if (name.startsWith(ANONYMOUS_LAYER) || hasAnonymousLayer(child)) return true;
  return false;
}

/**
 * Adds one sheet's layer tree to the layers of a sheet list, in first-seen
 * order; `layerOf` maps each of the sheet's layers to the list's. Every
 * anonymous layer is a layer of its own.
 */
function mergeLayers(node, target, layerOf) {
  for (const [name, child] of node.children) {
    const anonymous = name.startsWith(ANONYMOUS_LAYER);
    let merged = anonymous ? null : target.children.get(name);
    if (!merged) target.children.set(anonymous ? `${name}\0${target.children.size}` : name, merged = newLayer(target));
    layerOf.set(child, merged);
    mergeLayers(child, merged, layerOf);
  }
}

/** Finds or creates a (possibly dotted) layer name under `parent`, in first-seen order. */
function declareLayer(parent, name) {
  let node = parent;
  for (const part of name.split(".").map((piece) => piece.trim()).filter(Boolean)) {
    let child = node.children.get(part);
    if (!child) node.children.set(part, child = newLayer(node));
    node = child;
  }
  return node;
}

/**
 * Cascade layer ranks (CSS Cascade 5 §6.4): layers in first-seen order, a
 * layer's sublayers before its own rules; unlayered rules rank highest.
 */
export function rankLayers(root, rules) {
  rankLayerTree(root);
  for (const rule of rules) rule.layer = rule.layerNode ? rule.layerNode.rank : Infinity;
}

function rankLayerTree(root) {
  let next = 0;
  (function visit(node) {
    for (const child of node.children.values()) visit(child);
    if (node !== root) node.rank = next++;
  })(root);
}

/** Splits a `font` shorthand value into size, line height, weight and family. */
export function parseFontShorthand(value) {
  const tokens = fontShorthandTokens(value);
  if(!tokens)return null;
  let weight = null;
  let style = "normal";
  let stretch = "normal";
  let variantCaps = "normal";
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const lower = token.toLowerCase();
    if (lower === 'italic'||lower==='oblique'||lower.startsWith('oblique ')) { style = lower; continue; }
    if (lower !== "normal" && Object.hasOwn(FONT_STRETCH_KEYWORDS, lower)) { stretch = lower; continue; }
    if (lower === "small-caps") { variantCaps = lower; continue; }
    if (lower === "normal") continue;
    const component=fontWeightComponent(token);
    if (component!==null) {
      if(weight!==null)return null;
      weight = component;
      continue;
    }
    // The size, optionally with /line-height (spaces around "/" allowed),
    // then the family list.
    let [size, lineHeight] = token.split("/");
    let rest = index + 1;
    if (lineHeight === "") lineHeight = tokens[rest++]; // "14px/ 1.5"
    else if (lineHeight === undefined && tokens[rest] === "/") { // "14px / 1.5"
      lineHeight = tokens[rest + 1];
      rest += 2;
    } else if (lineHeight === undefined && tokens[rest]?.startsWith("/")) lineHeight = tokens[rest++].slice(1); // "14px /1.5"
    const family = tokens.slice(rest).join(" ");
    const parsedFamily=parseFontFamily(family);
    if (!parsedFamily || parsedFamily.wide || !(FONT_SIZE_KEYWORDS[size] || /^[\d.]/.test(size) || /^(?:calc|clamp|min|max)\(/.test(size))) return null;
    return { size, lineHeight: lineHeight || null, weight, style, stretch, variantCaps, family:parsedFamily.value };
  }
  return null;
}

function resolvedFontValue(value,customProperties,dependencies,subject) {
  const resolved=resolveVariables(value,customProperties,undefined,dependencies,subject);
  if(SYSTEM_FONT_VALUES.has(resolved))return 'initial';
  return parseCSSComponentValues(value)?.pending&&!CSS_WIDE_KEYWORDS.has(resolved)
    &&!SYSTEM_FONT_VALUES.has(resolved)&&!parseFontShorthand(resolved)?'unset':resolved;
}

// Cache only the boolean result, never a live MediaQueryList or its listener
// state. Bound author-supplied keys and invalidate on every dynamic input
// currently consulted by mediaQueryMatches.
export function createViewportMediaMatcher() {
  const answers = new Map();
  let width, height, mobile;
  return (query, viewport) => {
    if (!query) return true;
    const w = viewport.viewportWidth ?? viewport.width, h = viewport.viewportHeight ?? viewport.height;
    if (w !== width || h !== height || mobile !== viewport.mobile) {
      answers.clear();
      width = w;
      height = h;
      mobile = viewport.mobile;
    }
    const cached = answers.get(query);
    if (cached !== undefined) return cached;
    const result = mediaQueryMatches(query, viewport);
    if (query.length <= 512) {
      if (answers.size >= 128) answers.clear();
      answers.set(query, result);
    }
    return result;
  };
}

/** Evaluates a media query list for a screen viewport (light scheme, no print). */
export function mediaQueryMatches(query, viewport = environment) {
  const width = viewport.viewportWidth ?? viewport.width ?? DEFAULT_ENVIRONMENT.viewportWidth;
  const height = viewport.viewportHeight ?? viewport.height ?? DEFAULT_ENVIRONMENT.viewportHeight;
  const mobile = viewport.mobile === true;
  const text = query.trim().toLowerCase();
  if (!text) return true;
  return splitTopLevel(text, ",").some((single) => {
    let negate = false;
    let rest = single.trim();
    if (rest.startsWith("not ")) {
      negate = true;
      rest = rest.slice(4).trim();
    }
    rest = rest.replace(/^only\s+/, "");
    const matches = rest.split(/\s+and\s+/).every((part) => {
      part = part.trim();
      if (["all", "screen"].includes(part)) return true;
      if (/^[a-z-]+$/.test(part)) return false;
      return evaluateMediaFeature(part,width,height,mobile);
    });
    return negate ? !matches : matches;
  });
}

// Media conditions (e.g. HTML sizes) omit media types. Unknown features
// retain their third truth value through not/and/or until the final result.
export function mediaConditionMatches(tokens,viewport) {
  return mediaCondition(tokens,source=>evaluateMediaFeature(source.toLowerCase(),
    viewport.width,viewport.height,viewport.mobile))===true;
}

function evaluateMediaFeature(part,width,height,mobile) {
  const feature = /^\(\s*([a-z-]+)\s*(?::\s*(.+?))?\s*\)$/.exec(part);
  if (feature) return mediaFeatureMatches(feature[1], feature[2], width, height, mobile);
  const range = /^\(\s*(width|height)\s*(<=|>=|<|>|=)\s*(.+?)\s*\)$/.exec(part);
  if (!range) return null;
  const actual = range[1] === "width" ? width : height;
  const limit = mediaLength(range[3],width,height);
  if (!Number.isFinite(limit)) return null;
  return { "<=": actual <= limit, ">=": actual >= limit, "<": actual < limit, ">": actual > limit, "=": actual === limit }[range[2]];
}

function mediaFeatureMatches(name, value, width, height, mobile = false) {
  switch (name) {
    // Input features are only answered in --mobile mode (a touch screen);
    // otherwise they match nothing, as before.
    case "hover":
    case "any-hover":
      return mobile && value === "none";
    case "pointer":
    case "any-pointer":
      return mobile && (value === undefined || value === "coarse");
    case "min-width": case "max-width": case "width":
    case "min-height": case "max-height": case "height": {
      const actual=name.endsWith('width')?width:height;
      if(value===undefined&&!name.includes('-'))return actual>0;
      const limit=mediaLength(value,width,height);
      if(!Number.isFinite(limit))return null;
      return name.startsWith('min-')?actual>=limit:name.startsWith('max-')?actual<=limit:actual===limit;
    }
    case "orientation": return value === (height >= width ? "portrait" : "landscape");
    case "prefers-color-scheme": return value === "light";
    case "prefers-reduced-motion": return value === "no-preference";
    case "forced-colors": return value === "none";
    case "prefers-contrast": return value === "no-preference";
    // CanvasKit's screen surface uses RGBA_8888 in the sRGB color space.
    case "color-gamut": return value === undefined || value === "srgb";
    case "color":
    case "min-color":
    case "max-color": {
      if (value === undefined) return name === "color";
      if (!/^\+?\d+$/.test(value)) return false;
      const bits = Number(value);
      return name === "color" ? bits === 8 : name === "min-color" ? bits <= 8 : bits >= 8;
    }
    default: return null;
  }
}

export function mediaLength(value,width,height) {
  // Media queries resolve em/rem against the initial font size, not the root style.
  if (/^(?:calc|min|max|clamp)\(/.test(value)) {
    if (value.includes('%')) return NaN;
    if (/^calc\(\s*[+-]?(?:0+(?:\.0+)?|\.0+)\s*\)$/.test(value)) return 0;
    const previous = environment;
    environment = {...DEFAULT_ENVIRONMENT, viewportWidth:width, viewportHeight:height};
    try { return computedLength(value, DEFAULT_ENVIRONMENT.rootFontSize); }
    finally { environment = previous; }
  }
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|em|rem|(?:[sld]?v|cq)(?:w|h|i|b|min|max))?$/.exec(String(value).trim());
  if (!match) {
    if (!/^[+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?[a-z]+$/i.test(value)) return NaN;
    const previous = environment;
    environment = {...DEFAULT_ENVIRONMENT,viewportWidth:width,viewportHeight:height};
    try { return computedLength(value, INITIAL); }
    finally { environment = previous; }
  }
  if (!match[2] && Number(match[1]) !== 0) return NaN;
  const unit=match[2],n=Number(match[1]);
  if(!unit||unit==='px')return n;
  if(unit==='em'||unit==='rem')return n*DEFAULT_ENVIRONMENT.rootFontSize;
  const axis=unit.replace(/^(?:[sld]?v|cq)/,'');
  const basis=axis==='min'?Math.min(width,height):axis==='max'?Math.max(width,height)
    :axis==='w'||axis==='i'?width:height;
  return n*basis/100;
}

function parseAspectRatio(value) {
  if (value.toLowerCase() === "auto") return null;
  const match = /^(?:(auto)\s+)?([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*\/\s*([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?))?(?:\s+(auto))?$/i.exec(value);
  if (!match || match[1] && match[4]) return undefined;
  const numerator = Number(match[2]), denominator = Number(match[3] ?? 1);
  return Number.isFinite(numerator) && Number.isFinite(denominator)
    ? Object.freeze({ numerator, denominator, auto: Boolean(match[1] || match[4]) }) : undefined;
}

export function parseDeclarations(source,{fontFace=false,quirks=false}={}) {
  const declarations = new Map();
  let declarationIndex = 0;
  for (const part of splitDeclarations(String(source))) {
    const colon = part.indexOf(":");
    if (colon < 1) continue;
    // Custom property names are case-sensitive (CSS Variables 1 §2).
    const rawName = trimCSSWhitespace(part.slice(0, colon));
    let name = rawName;
    if (!name.startsWith("--")) {
      name = name.toLowerCase();
      if (name.startsWith("-")) name = canonicalCssProperty(animationProperty(name));
      name = gapProperty(textWrappingProperty(name));
    }
    let value = trimCSSWhitespace(part.slice(colon + 1));
    const priority = value.includes("!") && /![ \t\n\r\f]*important$/i.exec(value);
    const important = Boolean(priority);
    if (priority) value = trimCSSWhitespace(value.slice(0, priority.index));
    if (!name || (!value && !name.startsWith("--")) || (declarations.get(name)?.important && !important)) continue;
    // CSS-wide keywords have the same grammar and shorthand expansion.
    // Use the common initial expansion, restoring the original keyword on
    // every longhand before it enters the cascade.
    const revertRule=/^revert-rule$/i.test(value);
    if(revertRule)value='initial';
    if(/(?:attr|if)\(/i.test(value)){
      const parsed=registeredValueTokens(value);
      if(!parsed)continue;
      value=parsed.source;
    }
    // Validate both branches before replacing an earlier color, including
    // the alternative hidden by the element's preferred scheme.
    if (name === "color" && /^light-dark\(/i.test(value) && !expandBackgroundValue("background-color",value)) continue;
    if (name === "aspect-ratio" && !CSS_WIDE_KEYWORDS.has(value) && !/var\(/i.test(value)
      && parseAspectRatio(value) === undefined) continue;
    const willChange=normalizeWillChange(name,value);
    if(willChange===null)continue;
    if(willChange!==undefined)value=willChange;
    if (name === "accent-color" || name === "caret-color") {
      value = name === "caret-color" ? normalizeCaretColor(value) : normalizeAccentColor(value);
      if (value === null) continue;
    }
    if (name === "transform-origin" && normalizeTransformOrigin(value) === null) continue;
    if ((name === 'perspective' || name === 'perspective-origin') && normalizePerspective(name,value) === null) continue;
    const border = normalizeBorderOrGlyphStyle(name, value);
    if (border === null) continue;
    if (border !== undefined) value = border;
    const radius = normalizeBorderRadius(name, value);
    if (radius === null) continue;
    if (radius !== undefined) value = radius;
    const backgroundSize = normalizeBackgroundSize(name, value);
    if (backgroundSize === null) continue;
    if (backgroundSize !== undefined) value = backgroundSize;
    if(quirks)value=quirksSize(name,value);
    const sizing = normalizeSizingValue(name, value);
    if (sizing === null) continue;
    if (sizing !== undefined) value = sizing;
    const shape = normalizeShapeValue(name, value);
    if (shape === null) continue;
    if (shape !== undefined) value = shape;
    const table = normalizeTableValue(name, value);
    if (table === null) continue;
    if (table !== undefined) value = table;
    const overflow = normalizeOverflow(name, value);
    if (overflow === null) continue;
    if (overflow !== undefined) value = overflow;
    const shadow = normalizeBoxShadow(name, value);
    if (shadow === null) continue;
    if (shadow !== undefined) value = shadow;
    const opacity = normalizeOpacity(name, value);
    if (opacity === null) continue;
    if (opacity !== undefined) value = opacity;
    const flexFactor = normalizeFlexFactor(name, value);
    if (flexFactor === null) continue;
    if (flexFactor !== undefined) value = flexFactor;
    // @font-face width descriptors accept two endpoints. The longhand
    // accepts only one and is validated by the shared declaration grammar.
    const layoutKeyword = fontFace&&(name==='font-stretch'||name==='font-width'||name==='font-style')?undefined:normalizeLayoutKeyword(name, value);
    if (layoutKeyword === null) continue;
    if (layoutKeyword !== undefined) value = layoutKeyword;
    const textWrapping = normalizeTextWrapping(name, value);
    if (textWrapping === null) continue;
    if (textWrapping !== undefined) value = textWrapping;
    const decorationStyle = normalizeDecoration(name, value);
    if (decorationStyle === null) continue;
    if (decorationStyle !== undefined) value = decorationStyle;
    const animationEnum = normalizeAnimationEnum(name, value);
    if (animationEnum === null) continue;
    if (animationEnum !== undefined) value = animationEnum;
    const background=expandBackgroundValue(name,value);
    if(background===null)continue;
    const margin=expandMargin(name,value);
    if(margin===null)continue;
    const padding=expandPadding(name,value);
    if(padding===null)continue;
    const anchor = normalizeAnchorProperty(name,value);
    if (anchor === null) continue;
    if (anchor !== undefined) value = anchor;
    const inset=expandInset(name,value);
    if(inset===null)continue;
    const placement=expandGridPlacement(name,value);
    if(placement===null)continue;
    const gap=expandGap(name,value);
    if(gap===null)continue;
    // @font-face descriptors accept ranges; ordinary properties accept one
    // weight. Keep their grammars separate while sharing the numeric parser.
    const weight=fontFace?undefined:normalizeFontWeight(name,value);
    if(weight===null)continue;
    if(weight!==undefined)value=weight;
    const family=normalizeFontFamily(name,value);
    if(family===null)continue;
    if(family!==undefined)value=family;
    if(name==='font'&&!parseCSSComponentValues(value)?.pending&&!CSS_WIDE_KEYWORDS.has(value)&&!SYSTEM_FONT_VALUES.has(value)&&!parseFontShorthand(value))continue;
    const alignment=expandAlignment(name,value);
    if(alignment===null)continue;
    const shorthand = name === 'marker' ? ['marker-start','marker-mid','marker-end'].map(name=>({name,value}))
      : gridShorthandLonghands(name) ? expandGridShorthand(name,value)
      : timelineShorthands.has(name) ? expandTimeline(name,value)
      : scrollShorthands.has(name) ? expandScroll(name,value)
      : name==='text-decoration' ? expandDecoration(name,value)
      : name==='outline' ? expandOutline(name,value)
      : ruleLonghands(name) ? expandRule(name,value)
      : name==='list-style' ? expandListStyle(name,value)
      : name==='flex' ? expandFlex(name,value)
      : pageBreakAliases.has(name) ? expandPageBreak(name,value)
      : flowShorthands.has(name) ? expandFlow(name,value)
      : name === 'container' ? expandContainer(value)
      : name === 'mask' ? expandMask(value) : name === 'animation' ? expandAnimation(value)
      : name === 'transition' ? expandTransition(value) : undefined;
    if (shorthand === null) continue;
    const expanded=name==='all'&&(revertRule||/^revert(?:-layer)?$/i.test(value))
      ?ALL_PROPERTIES.map(name=>({name,value}))
      :shorthand??alignment??placement??gap??inset??padding??margin??background??expandBorderValue(name,value);
    for(const part of expanded??[{name,value}])if(!declarations.get(part.name)?.important||important){
      const entry={...part,important,declarationIndex:declarationIndex++};
      if(revertRule)entry.value='revert-rule';
      if(revertRule||/\brevert-(?:layer|rule)\b|\battr\(/i.test(entry.value))entry.mayRollback=true;
      declarations.set(part.name,entry);
    }
  }
  return declarations;
}

// These canonical properties have their grammar in setProperty itself, and
// none of the shared specified-value normalizers handles them. Avoid retaining
// no-op entries in either shared syntax cache. Unknown names, noncanonical
// spelling and non-string inputs still take the original normalization path.
// This does not skip variable substitution, CSS-wide handling or the setter.
const SETTER_ONLY_PROPERTIES = new Set([
  "-webkit-background-clip", "-webkit-line-clamp", "-webkit-user-select", "aspect-ratio",
  "clip", "color", "color-scheme", "content",
  "direction", "display", "flex", "font",
  "font-parts", "font-size", "grid",
  "grid-template", "line-height", "list-style", "list-style-type", "list-style-image",
  "stop-color", "stop-opacity", "text-overflow", "transform",
  "transform-style", "translate", "vertical-align", "z-index",
]);

const reportedDeclarationErrors = new Set();

// Only the normalized longhand text is shared. Position lengths still
// resolve against the current element's font and viewport in setProperty.
const backgroundLonghandText = cacheSpecifiedValue((name, value) =>
  expandBackgroundValue(name, value, false)?.[0].value ?? null);

// This pass validates only resolved CSS syntax. Cache the original string or
// "unset", never a normalized object, computed length/color, or element state.
// Variable substitution and pending shorthand expansion stay outside the cache.
// The shared cache bounds both its history and retained input/output strings.
const validatedDeclarationValue = cacheSpecifiedValue((name, value) => {
  if (name === 'transform-origin' && normalizeTransformOrigin(value, false) === null) value = 'unset';
  if ((name === 'perspective' || name === 'perspective-origin') && normalizePerspective(name,value,false) === null) value = 'unset';
  if (name === 'accent-color' && normalizeAccentColor(value, false) === null) value = 'unset';
  if (name === 'caret-color' && normalizeCaretColor(value, false) === null) value = 'unset';
  if (expandBackgroundValue(name, value, false) === null) value = 'unset';
  if (normalizePadding(name, value, false) === null) value = 'unset';
  if (normalizeBoxShadow(name, value, false) === null) value = 'unset';
  if (normalizeDecoration(name, value, false) === null) value = 'unset';
  if (normalizeAnchorProperty(name, value) === null || normalizeInset(name, value, false) === null) value = 'unset';
  if (normalizeFontWeight(name, value, false) === null || normalizeFontFamily(name, value, false) === null
    || expandGridPlacement(name,value,false) === null || normalizeGap(name, value, false) === null || normalizeAlignment(name, value, false) === null) value = 'unset';
  if (normalizeWillChange(name, value, false) === null || normalizeMargin(name, value, false) === null
    || normalizeBorderOrGlyphStyle(name, value, false) === null || normalizeBorderRadius(name, value, false) === null
    || normalizeBackgroundSize(name, value, false) === null || normalizeSizingValue(name, value, false) === null
    || normalizeTableValue(name, value, false) === null || normalizeOverflow(name, value, false) === null
    || normalizeAnimationEnum(name, value, false) === null || normalizeTextWrapping(name, value, false) === null
    || normalizeLayoutKeyword(name, value, false) === null || normalizeFlexFactor(name, value, false) === null
    || normalizeShapeValue(name, value, false) === null || normalizeOpacity(name, value, false) === null) value = 'unset';
  return value;
});

// Resolve a keyframe in its target's current variable environment. Pending
// shorthands must be expanded after substitution, just as in the cascade.
function keyframeValue(declaration, customProperties, dependencies, cache) {
  const value=resolveTreeValue(resolveVariables(declaration.value,customProperties,undefined,dependencies),declaration.contextDepth);
  if (declaration.pendingBorder) return pendingShorthandValue(declaration,value,cache);
  return value || 'unset';
}

/**
 * Applies one cascaded declaration. A declaration the engine cannot handle is
 * dropped, as an invalid declaration would be, instead of failing the page.
 */
function applyDeclaration(style, declaration, customProperties, parentStyle, dependencies = null, pendingShorthands = null) {
  try {
    let value = declaration.name==='font'||declaration.name==='font-parts'
      ?resolvedFontValue(declaration.value,customProperties,dependencies,declaration.attributeSubject)
      :resolveVariables(declaration.value,customProperties,undefined,dependencies,declaration.attributeSubject,style);
    value = resolveTreeValue(value,declaration.contextDepth);
    // A substitution can reveal a rollback keyword after the winning
    // author declaration has already displaced the user-agent declaration.
    // Without a rule, retain the initial, inherited or element default.
    if(/^revert$/i.test(value)){
      if(declaration.originFallback)applyDeclaration(style,declaration.originFallback,customProperties,parentStyle,dependencies);
      return;
    }
    if(declaration.name==='font-parts'&&['unset','revert','revert-layer'].includes(value))value='inherit';
    if(declaration.pendingBorder) {
      value = pendingShorthandValue(declaration, value, pendingShorthands);
    }
    if (declaration.pendingOverflow) {
      const shorthand=normalizeOverflow('overflow',value,false);
      if (shorthand===null) value='unset';
      else {
        const [x,y=x]=shorthand.split(' ');
        value=declaration.name==='overflow-x'?x:y;
      }
    }
    // Invalid pending substitutions use unset at computed-value time rather
    // than reviving an earlier declaration or a shorthand.
    const name = declaration.name;
    if (!(typeof value === 'string' && SETTER_ONLY_PROPERTIES.has(name)))
      value = validatedDeclarationValue(name, value, false);
    if (dependencies && value === "inherit") dependencies.inheritsParent = true;
    setProperty(style, declaration.name, value, parentStyle);
  } catch (error) {
    const key = `${declaration.name}: ${declaration.value}`;
    if (reportedDeclarationErrors.size < 100 && !reportedDeclarationErrors.has(key)) {
      reportedDeclarationErrors.add(key);
      engineGlobal("console").error(`buninu-browser: style: dropped "${key}": ${error?.message ?? error}`);
    }
  }
}

// The cache is private to one computeElementStyle call and holds only syntax
// expansions of bounded primitive strings. Long inputs retain the uncached
// behavior, and no declaration/value object supplied by a caller is retained.
const MAX_PENDING_SHORTHANDS = 16;
function pendingShorthandValue(declaration, value, cache) {
  const name = declaration.pendingBorder;
  const key = cache && typeof name === 'string' && name.length <= 128
    && typeof value === 'string' && value.length <= 512 ? `${name.length}:${name}${value}` : null;
  let expanded;
  if (key !== null && cache.has(key)) expanded = cache.get(key);
  else {
    expanded = name === 'mask' ? expandMask(value,false) : name === 'animation' ? expandAnimation(value,false) : name === 'transition' ? expandTransition(value,false) : alignmentLonghands(name) ? expandAlignment(name,value,false)
      : gridShorthandLonghands(name) ? expandGridShorthand(name,value,false)
      : gridPlacementLonghands(name) ? expandGridPlacement(name,value,false)
      : gapLonghands(name) ? expandGap(name,value,false)
      : insetLonghands(name) ? expandInset(name,value,false)
      : timelineShorthands.has(name) ? expandTimeline(name,value,false)
      : scrollShorthands.has(name) ? expandScroll(name,value,false)
      : name==='text-decoration' ? expandDecoration(name,value,false)
      : name==='outline' ? expandOutline(name,value,false)
      : ruleLonghands(name) ? expandRule(name,value,false)
      : name==='list-style' ? expandListStyle(name,value,false)
      : name==='flex' ? expandFlex(name,value,false)
      : pageBreakAliases.has(name) ? expandPageBreak(name,value,false)
      : flowShorthands.has(name) ? expandFlow(name,value,false)
      : paddingLonghands(name) ? expandPadding(name,value,false)
      : marginLonghands(name) ? expandMargin(name,value,false)
      : backgroundLonghands(name) ? expandBackgroundValue(name,value,false)
      : expandBorderValue(name,value,false);
    if (key !== null && cache.size < MAX_PENDING_SHORTHANDS) cache.set(key, expanded);
  }
  return expanded?.find(part => part.name === declaration.name)?.value ?? 'unset';
}

const LOGICAL_SIZES = Object.freeze({
  "contain-intrinsic-inline-size": "contain-intrinsic-width",
  "contain-intrinsic-block-size": "contain-intrinsic-height",
  "inline-size": "width", "block-size": "height",
  "min-inline-size": "min-width", "max-inline-size": "max-width",
  "min-block-size": "min-height", "max-block-size": "max-height",
});

const VERTICAL_LOGICAL_SIZES = Object.freeze({
  "contain-intrinsic-inline-size": "contain-intrinsic-height",
  "contain-intrinsic-block-size": "contain-intrinsic-width",
  "inline-size": "height", "block-size": "width",
  "min-inline-size": "min-height", "max-inline-size": "max-height",
  "min-block-size": "min-width", "max-block-size": "max-width",
});

// Classify the finite logical property grammar once. Resolve physical
// directions against each element, including on cache hits.
const logicalProperties = new Map();
for (const name of Object.keys(LOGICAL_SIZES)) logicalProperties.set(name, {size:true});
for (const block of ["start", "end"]) {
  for (const inline of ["start", "end"]) {
    logicalProperties.set(`border-${block}-${inline}-radius`, {block, inline});
  }
}
for (const axis of ["block", "inline"]) {
  for (const part of ["", "-width", "-style", "-color"]) {
    logicalProperties.set(`border-${axis}${part}`, {border:true, axis});
    for (const edge of ["start", "end"])
      logicalProperties.set(`border-${axis}-${edge}${part}`, {border:true, axis, edge, part});
  }
}
for (const property of ["margin", "padding", "inset"]) {
  for (const axis of ["block", "inline"]) {
    for (const edge of ["", "start", "end"]) {
      const name = edge ? `${property}-${axis}-${edge}` : `${property}-${axis}`;
      logicalProperties.set(name, {property, axis, edge});
    }
  }
}

// Only specified syntax is normalized here. Keep the original dispatch order
// and cache primitive text/null, never computed lengths, colors, font metrics,
// direction-dependent slots or inherited values. Oversized/non-string inputs
// retain the uncached path through the shared bounded cache.
const normalizedPropertyValue = cacheSpecifiedValue((name, value) => {
  const weight=normalizeFontWeight(name,value);
  if(weight===null)return null;
  if(weight!==undefined)value=weight;
  const family=normalizeFontFamily(name,value);
  if(family===null)return null;
  if(family!==undefined)value=family;
  const alignment=normalizeAlignment(name,value);
  if(alignment===null)return null;
  if(alignment!==undefined)value=alignment;
  const gap=normalizeGap(name,value);
  if(gap===null)return null;
  if(gap!==undefined)value=gap;
  const willChange=normalizeWillChange(name,value);
  if(willChange===null)return null;
  if(willChange!==undefined)value=willChange;
  const margin=normalizeMargin(name,value);
  if(margin===null)return null;
  if(margin!==undefined)value=margin;
  const padding=normalizePadding(name,value);
  if(padding===null)return null;
  if(padding!==undefined)value=padding;
  const inset=normalizeInset(name,value);
  if(inset===null)return null;
  if(inset!==undefined)value=inset;
  const border = normalizeBorderOrGlyphStyle(name, value);
  if (border === null) return null;
  if (border !== undefined) value = border;
  const radius = normalizeBorderRadius(name, value);
  if (radius === null) return null;
  if (radius !== undefined) value = radius;
  const backgroundSize = normalizeBackgroundSize(name, value);
  if (backgroundSize === null) return null;
  if (backgroundSize !== undefined) value = backgroundSize;
  const sizing = normalizeSizingValue(name, value);
  if (sizing === null) return null;
  if (sizing !== undefined) value = sizing;
  const shape = normalizeShapeValue(name, value);
  if (shape === null) return null;
  if (shape !== undefined) value = shape;
  const table = normalizeTableValue(name, value);
  if (table === null) return null;
  if (table !== undefined) value = table;
  const overflow = normalizeOverflow(name, value);
  if (overflow === null) return null;
  if (overflow !== undefined) value = overflow;
  const shadow = normalizeBoxShadow(name, value);
  if (shadow === null) return null;
  if (shadow !== undefined) value = shadow;
  const opacity = normalizeOpacity(name, value);
  if (opacity === null) return null;
  if (opacity !== undefined) value = opacity;
  const flexFactor = normalizeFlexFactor(name, value);
  if (flexFactor === null) return null;
  if (flexFactor !== undefined) value = flexFactor;
  const layoutKeyword = normalizeLayoutKeyword(name, value);
  if (layoutKeyword === null) return null;
  if (layoutKeyword !== undefined) value = layoutKeyword;
  const textWrapping = normalizeTextWrapping(name, value);
  if (textWrapping === null) return null;
  if (textWrapping !== undefined) value = textWrapping;
  const decorationStyle = normalizeDecoration(name, value);
  if (decorationStyle === null) return null;
  if (decorationStyle !== undefined) value = decorationStyle;
  const animationEnum = normalizeAnimationEnum(name, value);
  if (animationEnum === null) return null;
  if (animationEnum !== undefined) value = animationEnum;
  return value;
});

// Elements often share the same filter. Only retain a result
// when the parser needed no element or viewport metrics to compute it.
const absoluteFilterValues = new Map();
function computedFilter(value, style) {
  const cached = absoluteFilterValues.get(value);
  if (cached !== undefined) return cached;
  let relative = false;
  const result = parseColorFilter(value, true, false, token => {
    relative = true;
    return computedLength(token, style);
  }) ?? "none";
  if (!relative && value.length <= 1024) {
    if (absoluteFilterValues.size >= 32) absoluteFilterValues.delete(absoluteFilterValues.keys().next().value);
    absoluteFilterValues.set(value, result);
  }
  return result;
}

export const validGridShorthand = (name,value) => !!expandGridShorthand(name,value);

function setProperty(style, name, value, parentStyle = null) {
  name = gapProperty(textWrappingProperty(name));
  if (!(typeof value === 'string' && SETTER_ONLY_PROPERTIES.has(name)))
    value = normalizedPropertyValue(name, value);
  if (value === null) return;
  // The shorthand is physical. Map logical longhands only after the element's
  // writing mode has been cascaded, outside the shared syntax cache.
  if (name === 'overflow-inline' || name === 'overflow-block') {
    const vertical = style.writingMode?.startsWith('vertical') || style.writingMode?.startsWith('sideways');
    name = (name === 'overflow-block') === !!vertical ? 'overflow-x' : 'overflow-y';
  }
  if (name === "font-width") return setProperty(style, "font-stretch", value, parentStyle);
  if(shadowLonghands.has(name))
    return applyShadowList(style,name,value,parentStyle,token=>computedLength(token,style));
  if(name==='box-shadow'&&(style.boxShadowLists||value==='inherit'&&parentStyle?.boxShadowLists))
    style.boxShadowLists=value==='inherit'?parentStyle?.boxShadowLists:undefined;
  if (ruleLonghands(name)) return applyRule(style,name,value,parentStyle,computedLength);
  if (keywordProperties.has(name)) return applyKeywordProperty(style,name,value,parentStyle,computedLength);
  if (timelineProperties.has(name)) return applyTimeline(style,name,value,parentStyle,computedLength);
  if (scrollProperties.has(name)) return applyScroll(style,name,value,parentStyle,computedLength);
  const logical = logicalProperties.get(name);
  if (logical) {
    if (logical.border) {
      // Stylesheet shorthands expand before the cascade. Direct
      // callers may still supply the axis shorthand.
      if (!logical.edge) {
        for (const part of expandBorderValue(name, value, false) ?? [])
          setProperty(style, part.name, part.value, parentStyle);
        return;
      }
      const index = borderAxisSides(style, logical.axis)[logical.edge === "start" ? 0 : 1];
      return setProperty(style, `border-${BOX_SIDES[index]}${logical.part}`, value, parentStyle);
    }
    if (logical.size) {
      const sizes = style.writingMode?.startsWith("vertical") || style.writingMode?.startsWith("sideways")
        ? VERTICAL_LOGICAL_SIZES : LOGICAL_SIZES;
      return setProperty(style, sizes[name], value, parentStyle);
    }
    if (logical.block) {
      return setProperty(style,radiusCorners[logicalCorner(style,logical.block,logical.inline)],value,parentStyle);
    }
    const {property, axis, edge} = logical;
    const sides = borderAxisSides(style, axis).map(index => BOX_SIDES[index]);
    const physical = (side) => property === "inset" ? side : `${property}-${side}`;
    if (edge) return setProperty(style, physical(sides[edge === "start" ? 0 : 1]), value, parentStyle);
    if (CSS_WIDE_KEYWORDS.has(value)) {
      for (const side of sides) setProperty(style, physical(side), value, parentStyle);
      return;
    }
    const parts = splitTopLevel(value, " ").filter(Boolean);
    if (!parts.length || parts.length > 2) return;
    const lengths = parts.map((part) => property !== "padding" && part === "auto" ? "auto"
      : computedLength(part, style, true));
    if (lengths.some((length) => length !== "auto" && !Number.isFinite(length) && !length?.unit
      || property === "padding" && (typeof length === "number" ? length < 0 : length?.unit === "%" && length.value < 0))) return;
    setProperty(style, physical(sides[0]), parts[0], parentStyle);
    setProperty(style, physical(sides[1]), parts[1] ?? parts[0], parentStyle);
    return;
  }
  if (CSS_WIDE_KEYWORDS.has(value)) {
    const inherits = value === "inherit" || (value !== "initial" && INHERITED.has(name));
    copyProperty(style, name, inherits && parentStyle ? parentStyle : INITIAL);
    return;
  }
  if (typeof value !== "string") return;
  switch (name) {
    case "d": style.d=value==='none'?'':value.slice(6,-2); break;
    case "path-length": {
      const length=value==='none'?'none':computedSizingValue(value,v=>computedLength(v,style));
      if(length==='none'||Number.isFinite(length))style.pathLength=length;
      break;
    }
    case "will-change": style.willChange=value;break;
    case "transition-property": style.transitionProperty = value; break;
    case "interest-delay-start": case "interest-delay-end":
      style[fieldForProperty.get(name)]=value==='normal'?value:
        computedAnimationNumericValue('transition-duration',value,style,unit=>computedNumericLength(unit,style));
      break;
    case "transition-duration": case "transition-delay": case "transition-timing-function": case "transition-behavior": {
      const field = fieldForProperty.get(name);
      style[field] = animationLists(value).map(part => computedAnimationNumericValue(name, part, style,
        unit => computedNumericLength(unit, style))).join(', ');
      break;
    }
    case "animation-name": case "animation-duration": case "animation-delay":
    case "animation-iteration-count": case "animation-direction": case "animation-fill-mode":
    case "animation-play-state": case "animation-timing-function": case "animation-composition": {
      const key = name.slice(10).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      style.cssAnimationLonghands = {...style.cssAnimationLonghands, [key]: animationLists(value).map(part => computedAnimationNumericValue(name, part, style, unit => computedNumericLength(unit, style)))};
      break;
    }
    case "direction":
      if (value === "ltr" || value === "rtl") style.direction = value;
      break;
    case "color-scheme": {
      const schemes = value.toLowerCase().split(/\s+/).filter((part) => part !== "only");
      if (schemes.every((part) => ["normal", "light", "dark"].includes(part))) {
        style.colorScheme = schemes.includes("light") || !schemes.includes("dark") ? "light" : "dark";
      }
      break;
    }
    case "display": if (DISPLAYS.has(value)) style.display = value; break;
    case "-webkit-text-stroke-width": style.webkitTextStrokeWidth = (borderWidth(value, style) ?? 0) / (["thin","medium","thick"].includes(value) ? 3 : 1); break;
    case "-webkit-text-stroke-color":
    case "-webkit-text-fill-color": {
      const fill = value === "currentcolor" ? value : resolvedColor(value, style.colorScheme, style.color);
      if (fill) style[name === "-webkit-text-stroke-color" ? "webkitTextStrokeColor" : "webkitTextFillColor"] = fill;
      break;
    }
    case "-webkit-tap-highlight-color": {
      const color = value === "currentcolor" ? value : resolvedColor(value, style.colorScheme, style.color);
      if (color) style.webkitTapHighlightColor = color;
      break;
    }
    case "caret-color": {
      const parts = caretColorParts(value);
      if (!parts) break;
      const resolve = part => part === "auto" || part === "currentcolor" ? part : resolvedColor(part, style.colorScheme, style.color);
      const primary = resolve(parts[0]);
      const secondary = resolve(parts[1] ?? "auto");
      if (primary && secondary) style.caretColor = secondary === "auto" ? primary : Object.freeze([primary, secondary]);
      break;
    }
    case "accent-color": {
      const accent = value === "auto" || value === "currentcolor" ? value : resolvedColor(value, style.colorScheme, style.color);
      if (accent) style.accentColor = accent;
      break;
    }
    case "-webkit-line-clamp":
      if (value === "none") style.webkitLineClamp = null;
      else if (/^[1-9]\d*$/.test(value)) style.webkitLineClamp = Number(value);
      break;
    case "-webkit-box-orient":
      if (["vertical", "horizontal"].includes(value)) style.webkitBoxOrient = value;
      break;
    case "text-decoration-line":
      style.textDecorationLine = value === "none" ? "none" : Object.freeze(value.split(" "));
      break;
    case "text-decoration-style":
      style.textDecorationStyle = value;
      break;
    case "text-decoration-color":
      style.textDecorationColor = value === "currentcolor" ? null : colorForRendering(value,undefined,style.colorScheme);
      break;
    case "text-decoration-thickness": {
      if (value === "auto" || value === "from-font") style.textDecorationThickness = value;
      else {
        const width = ["thin","medium","thick"].includes(value) ? borderWidth(value,style) : computedLength(value,style,true);
        if (Number.isFinite(width) || width?.unit) style.textDecorationThickness = width;
      }
      break;
    }
    case "text-decoration-inset": {
      if (value === "auto") style.textDecorationInset = value;
      else {
        const lengths = parseCSSComponentValues(value).tokens.map(token =>
          computedLength(token.source ?? token.value+(token.unit ?? ""), style, true));
        if (lengths.every(v => Number.isFinite(v) || v?.unit)) style.textDecorationInset = Object.freeze(lengths);
      }
      break;
    }
    case "text-decoration":
      for (const part of expandDecoration(name,value,false) ?? []) setProperty(style,part.name,part.value,parentStyle);
      break;
    case "appearance": style.appearance = value; break;
    case "counter-reset": case "counter-increment": case "counter-set": {
      const computed=value.includes('(')?normalizeCounter(name,value,false,unit=>computedNumericLength(unit,style)):value;
      if(computed!=null)style[name==='counter-reset'?'counterReset':name==='counter-set'?'counterSet':'counterIncrement']=computed;
      break;
    }
    case "backdrop-filter": style.backdropFilter = computedFilter(value, style); break;
    case "filter": style.filter = computedFilter(value, style); break;
    case "contain-intrinsic-width": case "contain-intrinsic-height": {
      const auto = value.startsWith("auto ");
      const size = auto ? value.slice(5) : value;
      const length = size === "none" ? null : computedSizingValue(size, token => computedLength(token,style));
      if (size === "none" || Number.isFinite(length))
        style[fieldForProperty.get(name)] = auto || length != null ? Object.freeze({auto, length}) : null;
      break;
    }
    case "contain": style.contain = value; break;
    case "container-name": style.containerName = value; break;
    case "container-type": style.containerType = value; break;
    case "content-visibility": style.contentVisibility = value; break;
    case "mix-blend-mode": style.mixBlendMode = value; break;
    case "-webkit-font-smoothing": style.webkitFontSmoothing = value; break;
    case "text-size-adjust": style.textSizeAdjust = textSizeAdjust(value, true, false); break;
    case "object-fit": style.objectFit = value; break;
    case "object-position": {
      const axes=expandBackgroundValue("background-position",value,false);
      if (axes) style.objectPosition=Object.freeze(axes.map(axis=>
        computedBackgroundPositions(axis.value, part=>computedLength(part,style,true))[0]));
      break;
    }
    case "image-rendering": style.imageRendering = value; break;
    case "cursor":
      style.cursor = cursorValue(value, false, style.colorScheme, unit => computedLength(unit, style, true), style.color)
        ?? parentStyle?.cursor ?? "auto";
      break;
    case "isolation": style.isolation = value; break;
    case "visibility":
      if (["visible", "hidden", "collapse"].includes(value)) style.visibility = value;
      break;
    case "touch-action": style.touchAction = value; break;
    case "user-select":
    case "-webkit-user-select":
      if (["auto", "none", "text", "all"].includes(value)) style.userSelect = value;
      break;
    case "pointer-events":
      style.pointerEvents = value.toLowerCase();
      break;
    case "vector-effect":
      style.vectorEffect = value.toLowerCase();
      break;
    case "opacity": {
      const alpha = computedOpacity(value);
      if (alpha !== undefined) style.opacity = alpha;
      break;
    }
    case "overflow":
    case "overflow-x":
    case "overflow-y": {
      const [x, y = x] = value.split(' ');
      if (name !== 'overflow-y') style.overflowValueX = x;
      if (name !== 'overflow-x') style.overflowValueY = name === 'overflow' ? y : x;
      break;
    }
    case "text-overflow":
      if (["clip", "ellipsis"].includes(value)) style.textOverflow = value;
      break;
    case "clip": {
      // CSS 2 clip (absolutely positioned boxes): rect(top, right, bottom, left), auto keeps an edge.
      if (value === "auto") style.clip = null;
      const rect = /^rect\(\s*(.*)\s*\)$/i.exec(value);
      if (rect) {
        const edges = rect[1].split(/\s*,\s*|\s+/).map((part) => (part === "auto" ? "auto" : computedLength(part, style)));
        if (edges.length === 4 && edges.every((edge) => edge === "auto" || Number.isFinite(edge))) style.clip = Object.freeze(edges);
      }
      break;
    }
    case "shape-image-threshold":
      style.shapeImageThreshold = computedOpacity(value) ?? 0;
      break;
    case "shape-inside": case "shape-subtract": case "shape-outside": case "shape-margin": {
      const result = computedShape(name, value, part => computedLength(part, style, true));
      if (result !== null) style[name==="shape-inside"?"shapeInside":name==="shape-subtract"?"shapeSubtract":
        name==="shape-outside"?"shapeOutside":"shapeMargin"] = result;
      break;
    }
    case "clip-path": {
      const result = computedShape(name, value, part => computedLength(part, style, true));
      if (result === null) break;
      style.clipPathValue = result;
      style.clipPath = null;
      // rect() and xywh() have already been converted to inset(). Keep
      // percentage offsets unresolved until the painted border box is known.
      const inset = /^inset\((.*)\)$/.exec(result);
      if (inset) {
        const box = boxLengths(inset[1].split(" round ")[0], true, style, false, true);
        if (box) style.clipPath = Object.freeze({inset:box});
      }
      break;
    }
    case "color": {
      // On color itself, currentcolor resolves to the inherited color. Assign
      // it explicitly so feature queries see a valid declaration, not a no-op.
      const color = value.toLowerCase() === "currentcolor"
        ? parentStyle?.color ?? INITIAL.color : resolvedColor(value, style.colorScheme, style.color);
      if (color) style.color = color;
      break;
    }
    case "x": case "y": case "cx": case "cy":
    case "r": case "rx": case "ry": {
      const length = value==="auto" ? value : name[0]==="r"
        ? computedSizingValue(value, v=>computedLength(v,style,true)) : computedLength(value,style,true);
      if (length==="auto" || Number.isFinite(length) || isLength(length)) style[name]=length;
      break;
    }
    case "stroke-linecap": if (["butt","round","square"].includes(value)) style.strokeLinecap=value; break;
    case "stroke-linejoin": style.strokeLinejoin=value; break;
    case "marker": style.markerStart=style.markerMid=style.markerEnd=value; break;
    case "marker-start": case "marker-mid": case "marker-end":
    case "paint-order": case "shape-rendering": case "text-rendering": case "color-interpolation":
      style[svgPaintFields.get(name)]=value; break;
    case "stroke-miterlimit": {
      const n=svgNumber(value);
      if(Number.isFinite(n))style.strokeMiterlimit=Math.max(0,n);
      break;
    }
    case "stroke-dasharray": {
      const dash=computedDashArray(value,v=>computedLength(v,style,true));
      if(dash!=null)style.strokeDasharray=dash;
      break;
    }
    case "stop-color": {const c=value.toLowerCase()==='currentcolor'?'currentcolor':resolvedColor(value,style.colorScheme);if(c)style.stopColor=c;break;}
    case "stop-opacity": {const n=parseFloat(value)/(value.endsWith('%')?100:1);if(Number.isFinite(n))style.stopOpacity=Math.min(1,Math.max(0,n));break;}
    case "fill":
    case "stroke": {
      const paint = ["none", "currentcolor", "context-fill", "context-stroke"].includes(value.toLowerCase()) ? value.toLowerCase()
        : /^url\(/i.test(value) ? value : resolvedColor(value, style.colorScheme, style.color);
      if (paint) style[name] = paint;
      break;
    }
    case "stroke-width":
    case "stroke-dashoffset": {
      const offset=name==='stroke-dashoffset';
      const n=computedStrokeLength(value,v=>computedLength(v,style,true),offset);
      if(Number.isFinite(n)||n?.unit)style[offset?'strokeDashoffset':'strokeWidth']=n;
      break;
    }
    case "fill-opacity":
    case "stroke-opacity": {
      const opacity = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : svgNumber(value);
      if (Number.isFinite(opacity)) style[name === "fill-opacity" ? "fillOpacity" : "strokeOpacity"] = Math.max(0, Math.min(1, opacity));
      break;
    }
    case "fill-rule": if (["nonzero", "evenodd"].includes(value)) style.fillRule = value; break;
    case "background-color": {
      const color = value==='currentcolor'?value:resolvedColor(value, style.colorScheme, style.color);
      if (color) {
        style.backgroundColor = color;
        if(/\bcurrentcolor\b/i.test(value))style.backgroundColorWithCurrentColor=value;
        else if(style.backgroundColorWithCurrentColor)style.backgroundColorWithCurrentColor=undefined;
      }
      break;
    }
    case "background": {
      const expanded=expandBackgroundValue(name,value,false);
      if(expanded)for(const part of expanded)setProperty(style,part.name,part.value,parentStyle);
      break;
    }
    case "background-blend-mode": style.backgroundBlendMode = value; break;
    case "background-image": {
      if (value === "none") style.backgroundImage = null;
      else {
        const source=resolveImageScheme(value,style.colorScheme,backgroundImageToken);
        const images = splitTopLevel(source, ",").map((layer) => BACKGROUND_IMAGE.test(layer) || layer === "none" ? layer : null);
        if (images.every(Boolean)) style.backgroundImage = images.join(", ");
      }
      break;
    }
    case "mask-composite": style.maskComposite = value; break;
    case "mask-mode": style.maskMode = value; break;
    case "mask-clip": style.maskClip = value; break;
    case "mask-origin": style.maskOrigin = value; break;
    case "mask-position": {
      const axes = expandBackgroundValue("background-position", value, false);
      if (axes) style.maskPosition = axes.map(axis => computedBackgroundPositions(axis.value, part => computedLength(part, style, true)));
      break;
    }
    case "mask-image": style.maskImage = resolveImageScheme(value,style.colorScheme,backgroundImageToken); break;
    case "mask-repeat": style.maskRepeat = value; break;
    case "mask-size":
      style.maskSize = computedBackgroundSizes(value, part => computedLength(part, style, true));
      break;
    case "background-size":
      style.backgroundSize = value;
      style.backgroundSizeValues = computedBackgroundSizes(value, part => computedLength(part, style, true));
      break;
    case "background-position": {
      const expanded=expandBackgroundValue(name,value,false);
      if(expanded)for(const part of expanded)setProperty(style,part.name,part.value,parentStyle);
      break;
    }
    case "background-position-x":
    case "background-position-y": {
      const position = value === '0%' ? value : backgroundLonghandText(name, value);
      if (position == null) break;
      const field = name === 'background-position-x' ? 'backgroundPositionX' : 'backgroundPositionY';
      style[field] = position;
      style[`${field}Values`] = position === '0%' ? INITIAL_BACKGROUND_POSITIONS
        : computedBackgroundPositions(position, part => computedLength(part, style, true));
      style.backgroundPosition=joinBackgroundPositions(style.backgroundPositionX,style.backgroundPositionY);
      break;
    }
    case "background-repeat":
    case "background-origin":
    case "background-attachment": {
      const text = backgroundLonghandText(name, value);
      if (text !== null) style[fieldForProperty.get(name)] = text;
      break;
    }
    case "box-shadow": {
      style.boxShadow = computedBoxShadows(value, token => computedLength(token, style), false, style.colorScheme) ?? null;
      break;
    }
    case "background-clip":
    case "-webkit-background-clip": {
      const text = backgroundLonghandText("background-clip", value);
      if (text !== null) style.backgroundClip = text;
      break;
    }
    case "font-size": {
      const parentSize = parentStyle?.fontSize ?? INITIAL.fontSize;
      const specified = computedLength(value, parentStyle ?? INITIAL, true);
      const relativeSize = fontRelativeLength(specified,parentSize);
      const length = FONT_SIZE_KEYWORDS[value] ?? (value === "larger" ? parentSize * 1.2 : value === "smaller" ? parentSize / 1.2
        : relativeSize);
      if (Number.isFinite(length)&&(length >= 0||/^(?:calc|min|max|clamp)\(/i.test(value))) style.fontSize = Math.max(0,length);
      break;
    }
    case "font":
    case "font-parts": {
      // CSS Fonts 4 §3.7: [style] [variant] [weight] [stretch] size[/line-height] family.
      // Omitted parts reset to their initial values; system fonts are not supported.
      // ("font-parts" is the shorthand without its size, used by the cascade.)
      const parsed = parseFontShorthand(value);
      if (!parsed) break;
      if (name === "font") setProperty(style, "font-size", parsed.size, parentStyle);
      setProperty(style, "line-height", parsed.lineHeight ?? "normal", parentStyle);
      if (name === "font") {
        setProperty(style, "font-weight", parsed.weight ?? "normal", parentStyle);
        setProperty(style, "font-style", parsed.style ?? "normal", parentStyle);
        setProperty(style, "font-stretch", parsed.stretch ?? "normal", parentStyle);
        setProperty(style, "font-family", parsed.family, parentStyle);
      }
      break;
    }
    case "anchor-name": case "position-anchor": case "position-area": case "position-try-fallbacks": case "position-visibility": {
      const normalized = normalizeAnchorProperty(name,value);
      if (normalized !== null) style[fieldForProperty.get(name)] = name === "position-area" ? computedArea(normalized) : normalized;
      break;
    }
    case "position":
      if (["static", "relative", "absolute", "fixed", "sticky"].includes(value)) style.position = value;
      break;
    case "top":
    case "right":
    case "bottom":
    case "left": {
      if (/anchor\(/i.test(value)) {
        const ref = anchorInsetValue(parseCSSComponentValues(value)?.tokens[0], v => computedLength(v,style,true));
        if (ref) style.inset = style.inset.with(BOX_SIDES.indexOf(name), ref);
        break;
      }
      const length = value === "auto" ? "auto" : computedLength(value, style, true);
      if (length === "auto" || Number.isFinite(length) || length?.unit) style.inset = style.inset.with(BOX_SIDES.indexOf(name), length);
      break;
    }
    case "inset": {
      const parts = splitTopLevel(value, " ").filter(Boolean)
        .map((part) => part === "auto" ? "auto" : computedLength(part, style, true));
      if (!parts.length || parts.length > 4 || parts.some((part) => part !== "auto" && !Number.isFinite(part) && !part?.unit)) break;
      const [top, right = top, bottom = top, left = right] = parts;
      style.inset = [top, right, bottom, left];
      break;
    }
    case "reading-flow": style.readingFlow = value; break;
    case "reading-order": case "order": case "z-index": {
      if (name==="z-index" && value==="auto") {style.zIndex="auto";break;}
      const number = value.includes("(") ? Math.round(calculatedNumber(value,style)) : Number(value);
      if (Number.isInteger(number) && value.trim()!=="") style[name==="order"?"order":name==="reading-order"?"readingOrder":"zIndex"] =
        Math.max(-2147483648,Math.min(2147483647,number));
      break;
    }
    case "transform": {
      const transform = value === "none" ? null : parseTransform(value, style);
      if (transform !== undefined) style.transform = transform;
      break;
    }
    case "translate": {
      if (value === "none") { style.translate = null; break; }
      const parts = splitTopLevel(value, " ").filter(Boolean);
      if (parts.length < 1 || parts.length > 2) break;
      const lengths = parts.map(part => computedLength(part, style, true));
      if (lengths.some(part => !Number.isFinite(part) && !part?.unit)) break;
      style.translate = Object.freeze({x:lengths[0],y:lengths[1] ?? 0});
      break;
    }
    case "backface-visibility":
      if(["visible","hidden"].includes(value))style.backfaceVisibility=value;
      break;
    case "transform-style":
      if(["flat","preserve-3d"].includes(value))style.transformStyle=value;
      break;
    case "perspective": {
      const depth=computedLength(value,style);
      if(value==='none')style.perspective=null;
      else if(Number.isFinite(depth))style.perspective=Math.max(0,depth);
      break;
    }
    case "perspective-origin":
    case "transform-origin": {
      const normalized = name === 'perspective-origin' ? normalizePerspective(name,value,false) : normalizeTransformOrigin(value, false);
      if (!normalized) break;
      const [x, y, z] = splitTopLevel(normalized, ' ').filter(Boolean);
      const axis = part => computedBackgroundPositions(part, token => computedLength(token, style, true))[0];
      style[name==='perspective-origin'?'perspectiveOrigin':'transformOrigin'] = Object.freeze([axis(x), axis(y), z ? computedLength(z, style) : 0]);
      break;
    }
    case "quotes": {
      if (value === "none" || value === "auto") style.quotes = value;
      else {
        const tokens = parseCSSComponentValues(value)?.tokens;
        if (tokens?.length && tokens.length % 2 === 0 && tokens.every(token=>token.kind === "string"))
          style.quotes = Object.freeze(tokens.map(token=>contentString(token.source)));
      }
      break;
    }
    case "content": {
      if(BACKGROUND_IMAGE.test(value)||value.startsWith("light-dark(")){
        const tokens=parseCSSComponentValues(value)?.tokens;
        const image=tokens?.length===1?backgroundImageToken(tokens[0]):null;
        if(image){
          style.contentImage=resolveImageScheme(image,style.colorScheme,backgroundImageToken);
          style.content=null;
          if(style.contentNone)style.contentNone=false;
        }
      }else{
        const content=parseContent(value);
        if(content!==undefined){
          style.content=content;
          if(style.contentImage)style.contentImage=null;
          if(style.contentNone||value==='none')style.contentNone=value==='none';
        }
      }
      break;
    }
    case "list-style-type":
    case "list-style-image": {
      const part=expandListStyle(name,value,false)?.[0];
      if(part){
        if(name==='list-style-type')style.listStyleType=part.value;
        else style.listStyleImage=resolveImageScheme(part.value,style.colorScheme,backgroundImageToken);
      }
      break;
    }
    case "list-style":
      for(const part of expandListStyle(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    case "font-family": {
      const families = computedFontFamilies(value);
      if (families) style.fontFamily = families;
      break;
    }
    case "font-weight": {
      const weight = computedFontWeight(value,parentStyle?.fontWeight??400,unit => computedNumericLength(unit,style,parentStyle ?? INITIAL));
      // A valid but unavailable numeric basis must not revive a lower-priority
      // shorthand's weight. Until that context exists, use the inherited value.
      style.fontWeight = weight ?? parentStyle?.fontWeight ?? 400;
      break;
    }
    case "font-style": {
      const text=normalizeFontStyle(value,false,token=>computedLength(token,style));
      if(text)style.fontStyle=text;
      break;
    }
    case "font-stretch":
    case "font-width": {
      const stretch = resolveFontWidth(value,unit=>computedLength(unit,style));
      if (Number.isFinite(stretch)) style.fontStretch = stretch;
      break;
    }
    case "text-transform": style.textTransform = value; break;
    case "white-space": if (WHITE_SPACES.has(value)) style.whiteSpace = value; break;
    case "border-spacing": {
      const spacing = computedTableSpacing(value, unit => computedLength(unit, style));
      if (spacing) style.borderSpacing = spacing;
      break;
    }
    case "border-collapse":
      if (["separate", "collapse"].includes(value)) style.borderCollapse = value;
      break;
    case "table-layout":
      if (["auto", "fixed"].includes(value)) style.tableLayout = value;
      break;
    case "vertical-align": {
      if (VERTICAL_ALIGNS.has(value)) { style.verticalAlign = value; break; }
      // A length raises the box by that much (negative lowers); a percentage is of the
      // element's own line-height (CSS 2 §10.8.1), "normal" taken as 1.2em. Both compute to px.
      const percentage = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(value);
      const lineHeight = typeof style.lineHeight === "number" ? style.lineHeight : 1.2 * (style.fontSize ?? 16);
      const shift = percentage ? Number(percentage[1]) * lineHeight / 100 : computedLength(value, style);
      if (Number.isFinite(shift)) style.verticalAlign = shift;
      break;
    }
    case "float":
      if (["none", "left", "right", "inline-start", "inline-end"].includes(value)) {
        style.float = value;
      }
      break;
    case "overflow-wrap":
    case "word-wrap":
      if (["normal", "break-word", "anywhere"].includes(value)) style.overflowWrap = value;
      break;
    case "line-break": style.lineBreak = value; break;
    case "word-break":
      if (["normal", "break-all", "keep-all", "break-word", "manual", "auto-phrase"].includes(value)) style.wordBreak = value;
      break;
    case "text-orientation":
      if (["mixed","upright","sideways"].includes(value)) style.textOrientation = value;
      break;
    case "writing-mode":
      if (['horizontal-tb','vertical-lr','vertical-rl','sideways-lr','sideways-rl'].includes(value)) style.writingMode = value;
      break;
    case "word-spacing":
    case "letter-spacing": {
      const spacing = value === "normal" ? 0 : computedLength(value, style, true);
      if (Number.isFinite(spacing) || spacing?.unit) {
        if (name === "letter-spacing") style.letterSpacing = spacing === 0 ? "normal" : spacing;
        else style.wordSpacing = spacing;
      }
      break;
    }
    case "text-shadow": {
      const shadows = computedBoxShadows(value, token => computedLength(token, style), true, style.colorScheme);
      if (shadows !== undefined) style.textShadow = shadows;
      break;
    }
    case "text-indent": {
      const suffix=/(?: hanging)?(?: each-line)?$/.exec(value)[0];
      const indent=computedLength(value.slice(0,value.length-suffix.length),style,true);
      if(Number.isFinite(indent)||indent?.unit)
        style.textIndent=suffix?Object.freeze({unit:'indent',length:indent,suffix}):indent;
      break;
    }
    case "text-align":
    case "text-align-all":
    case "text-align-last": {
      if (name === "text-align-last") style.textAlignLast = value;
      else if (value === "match-parent") {
        const parent = parentStyle?.textAlign;
        style.textAlign = !parent ? "start" : parent === "start" || parent === "end"
          ? (parent === "start") === (parentStyle.direction === "rtl") ? "right" : "left"
          : parent;
      } else if (value === "justify-all") style.textAlign = style.textAlignLast = "justify";
      else style.textAlign = value;
      break;
    }
    case "line-height": {
      const math=/^(?:calc|min|max|clamp)\(/i.test(value);
      const numeric = math?Math.max(0,calculatedNumber(value,style)):Number(value);
      if (value === "normal") {
        style.lineHeight = null;
        style.lineHeightFactor = null;
      } else if (value !== "" && Number.isFinite(numeric) && numeric >= 0) {
        style.lineHeight = numeric * style.fontSize;
        style.lineHeightFactor = numeric;
      } else {
        // Non-negative, so 0 is valid (icon buttons set line-height: 0); a
        // percentage computes to a length against this element's font size.
        const length = fontRelativeLength(computedLength(value, style, true, parentStyle ?? INITIAL),style.fontSize);
        if (length >= 0 || math&&Number.isFinite(length)) {
          style.lineHeight = Math.max(0,length);
          style.lineHeightFactor = null;
        }
      }
      break;
    }
    case "margin": {
      const box = boxLengths(value, true, style, true, true);
      if (box) style.margin = box;
      break;
    }
    case "padding": {
      const expanded=expandPadding(name,value,false);
      if(expanded)for(const part of expanded)setProperty(style,part.name,part.value,parentStyle);
      break;
    }
    case "margin-top":
    case "margin-right":
    case "margin-bottom":
    case "margin-left":
    case "padding-top":
    case "padding-right":
    case "padding-bottom":
    case "padding-left": {
      const {box, index} = sideProperties.get(name);
      const isMargin = box === "margin";
      const length = isMargin ? value === "auto" ? "auto" : computedLength(value, style, true)
        : computedSizingValue(value,input=>computedLength(input,style,true));
      if (length === "auto" || (isLength(length) && typeof length === "object"
        && (isMargin || !isPercentage(length) || length.value >= 0)) || (Number.isFinite(length) && (isMargin || length >= 0))) {
        if (!Object.is(style[box][index], length)) style[box] = style[box].with(index, length);
      }
      break;
    }
    case "width":
    case "height": {
      if (/^anchor-size\(/i.test(value)) {
        const ref = anchorSize(parseCSSComponentValues(value)?.tokens[0]);
        if (ref) style[name] = {...ref, fallback:ref.fallback && computedLength(ref.fallback, style, true)};
        break;
      }
      const length = computedBoxSize(value,style);
      if (length !== undefined) style[name] = length;
      break;
    }
    case "min-width":
    case "max-width":
    case "min-height":
    case "max-height": {
      const length = computedBoxSize(value,style);
      if (length !== undefined) {
        style[{ "min-width": "minWidth", "max-width": "maxWidth", "min-height": "minHeight", "max-height": "maxHeight" }[name]] = length;
      }
      break;
    }
    case "border":
    case "border-top":
    case "border-right":
    case "border-bottom":
    case "border-left": {
      // Shorthands reset width (medium), style (none) and color (currentColor).
      const parsed = parseBorderShorthand(value, style);
      if (!parsed) break;
      const sides = name === "border" ? [0, 1, 2, 3] : [BOX_SIDES.indexOf(name.slice(7))];
      for (const side of sides) {
        style.borderSpecifiedWidths = style.borderSpecifiedWidths.with(side, parsed.width);
        style.borderStyles = style.borderStyles.with(side, parsed.style);
        style.borderColors = style.borderColors.with(side, parsed.color);
      }
      break;
    }
    case "outline": {
      for(const part of expandOutline(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    }
    case "outline-width": {
      const width = borderWidth(value, style);
      const scale = environment.deviceScaleFactor ?? 1;
      if (width != null) style.outlineWidth = width>0 ? Math.max(1,Math.floor(width*scale))/scale : 0;
      break;
    }
    case "outline-style":
      if (value === 'auto' || (BORDER_STYLES.has(value) && value !== 'hidden')) style.outlineStyle = value;
      break;
    case "outline-color": {
      const color = value==='auto'?'auto':borderColor(value,style.colorScheme);
      if (color !== undefined) style.outlineColor = color;
      break;
    }
    case "outline-offset": {
      if(value==='inset'){style.outlineOffset=value;break;}
      const offset = computedLength(value, style);
      if (Number.isFinite(offset)) style.outlineOffset = offset;
      break;
    }
    case "border-width":
    case "border-style":
    case "border-color": {
      const parts = splitTopLevel(value, " ").filter(Boolean).map((part) => name === "border-width"
        ? borderWidth(part, style)
        : name === "border-style" ? (BORDER_STYLES.has(part) ? part : null) : borderColor(part,style.colorScheme));
      if (!parts.length || parts.length > 4 || parts.some((part) => part === undefined || (name !== "border-color" && part == null))) break;
      const [top, right = top, bottom = top, left = right] = parts;
      const values = [top, right, bottom, left];
      if (name === "border-width") style.borderSpecifiedWidths = values;
      else if (name === "border-style") style.borderStyles = values;
      else style.borderColors = values;
      break;
    }
    case "border-top-width": case "border-right-width": case "border-bottom-width": case "border-left-width":
    case "border-top-style": case "border-right-style": case "border-bottom-style": case "border-left-style":
    case "border-top-color": case "border-right-color": case "border-bottom-color": case "border-left-color": {
      const {index, part} = sideProperties.get(name);
      if (part === "width") {
        const width = borderWidth(value, style);
        if (width != null && !Object.is(width, style.borderSpecifiedWidths[index])) {
          style.borderSpecifiedWidths = style.borderSpecifiedWidths.with(index, width);
        }
      } else if (part === "style") {
        if (value !== style.borderStyles[index] && BORDER_STYLES.has(value)) {
          style.borderStyles = style.borderStyles.with(index, value);
        }
      } else {
        const color = borderColor(value,style.colorScheme);
        if (color !== undefined && color !== style.borderColors[index]) {
          style.borderColors = style.borderColors.with(index, color);
        }
      }
      break;
    }
    case "border-image-source": case "border-image-slice": case "border-image-width":
    case "border-image-outset": case "border-image-repeat": {
      const computed=name==='border-image-source'?resolveImageScheme(value,style.colorScheme,backgroundImageToken)
        :computedBorderImageValue(name,value,v=>computedLength(v,style));
      if(computed!=null)style[fieldForProperty.get(name)]=computed;
      break;
    }
    case "border-radius": {
      const axes = splitTopLevel(value, "/");
      if (axes.length > 2) break;
      const horizontal = radiusLengths(axes[0], style, 4);
      const vertical = axes.length === 2 ? radiusLengths(axes[1], style, 4) : horizontal;
      if (!horizontal || !vertical) break;
      const expand = values => [values[0], values[1] ?? values[0], values[2] ?? values[0], values[3] ?? values[1] ?? values[0]];
      const x = expand(horizontal), y = expand(vertical);
      for (let i = 0; i < 4; i++) style[CORNER_FIELDS[i]] = Object.freeze([x[i], y[i]]);
      style.borderRadius = x[0];
      break;
    }
    case "border-top-left-radius": case "border-top-right-radius":
    case "border-bottom-right-radius": case "border-bottom-left-radius": {
      const lengths = radiusLengths(value, style, 2);
      if (lengths) style[fieldForProperty.get(name)]
        = Object.freeze([lengths[0], lengths[1] ?? lengths[0]]);
      break;
    }
    case "aspect-ratio": {
      const ratio = parseAspectRatio(value);
      if (ratio !== undefined) style.aspectRatio = ratio;
      break;
    }
    case "box-sizing": if (["content-box", "border-box"].includes(value)) style.boxSizing = value; break;
    case "flex-flow":
      for(const part of expandFlow(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    case "flex-direction": if (["row", "column", "row-reverse", "column-reverse"].includes(value)) style.flexDirection = value; break;
    case "flex-wrap": style.flexWrap = value; break;
    case "justify-content":
    case "align-content":
    case "align-items":
    case "align-self":
    case "justify-items":
    case "justify-self":
      style[fieldForProperty.get(name)]=computedAlignment(value);
      break;
    case "place-content":
    case "place-items":
    case "place-self":
      for(const part of expandAlignment(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    case "gap": {
      for(const part of expandGap(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    }
    case "grid-gap": return setProperty(style, "gap", value, parentStyle);
    case "grid-row-gap": return setProperty(style, "row-gap", value, parentStyle);
    case "grid-column-gap": return setProperty(style, "column-gap", value, parentStyle);
    case "grid-template-columns":
    case "grid-template-rows": {
      const tracks = value === "none" ? null : parseTrackList(value, style);
      if (value === "none" || tracks) {
        const field = name === "grid-template-columns" ? "gridTemplateColumns" : "gridTemplateRows";
        style[field] = tracks;
      }
      break;
    }
    case "grid-template-areas": {
      const areas = value === "none" ? null : parseGridAreas(value);
      if (value === "none" || areas) style.gridTemplateAreas = areas;
      break;
    }
    case "grid":
    case "grid-template":
      for(const part of expandGridShorthand(name,value,false)??[])setProperty(style,part.name,part.value,parentStyle);
      break;
    case "grid-auto-columns":
    case "grid-auto-rows": {
      const tracks = parseTrackList(value, style);
      if (tracks?.length && tracks.every((entry) => !entry.repeat)) {
        style[name === "grid-auto-columns" ? "gridAutoColumns" : "gridAutoRows"] = tracks;
      }
      break;
    }
    case "grid-auto-flow": {
      const words = value.split(/\s+/);
      if (words.every((word) => ["row", "column", "dense"].includes(word))) {
        style.gridAutoFlow = Object.freeze({ column: words.includes("column"), dense: words.includes("dense") });
      }
      break;
    }
    case "grid-column-start":
    case "grid-column-end":
    case "grid-row-start":
    case "grid-row-end": {
      const property = fieldForProperty.get(name);
      style[property] = parseGridLine(value,unit=>computedNumericLength(unit,style));
      break;
    }
    case "grid-column":
    case "grid-row":
    case "grid-area": {
      for (const part of expandGridPlacement(name,value,false) ?? [])
        style[fieldForProperty.get(part.name)] = parseGridLine(part.value,unit=>computedNumericLength(unit,style));
      break;
    }
    case "row-gap":
    case "column-gap": {
      const length = value === "normal" ? 0 : computedSizingValue(value,input=>computedLength(input,style,true));
      if (Number.isFinite(length)||length?.unit) {
        const field = name === "row-gap" ? "rowGap" : "columnGap";
        style[field] = length;
        if(name==='row-gap')style.gap=length;
        style[`${field}Normal`] = value === "normal";
      }
      break;
    }
    case "flex-grow":
    case "flex-shrink": {
      const number = computedFlexFactor(value,unit=>computedNumericLength(unit,style));
      if (value !== "" && Number.isFinite(number) && number >= 0) style[name === "flex-grow" ? "flexGrow" : "flexShrink"] = number;
      break;
    }
    case "flex-basis": {
      const basis = flexBasis(value, style);
      if (basis != null) style.flexBasis = basis;
      break;
    }
    case "flex": {
      for (const part of expandFlex(name,value,false) ?? []) setProperty(style,part.name,part.value,parentStyle);
      break;
    }
  }
}

/**
 * Rules bucketed by the rightmost compound selector's id, class, attribute
 * name or type (as Blink's RuleSet does), so an element is only matched
 * against rules that could apply to it. Rules without such a key go to the
 * universal bucket. Each rule also lists keys its ancestors must carry
 * (from compounds joined by descendant or child combinators), which rejects
 * most non-matching rules before the selector engine runs, like Blink's
 * ancestor Bloom filter.
 */
class RuleIndex {
  // A rule can belong to multiple generations of the same index.
  static #candidateStamp = 0;
  #byPseudo = new Map();
  #partsByPseudo = new Map();
  #partDependencies;
  #slottedByPseudo = null;
  hasParts = false;
  generatedPseudos = [];

  constructor(rules, scope = null, prefix = null) {
    // Prior indexes can still be queried. Copy only the pseudo, bucket map
    // and rule lists that receive a new rule.
    if (prefix) {
      this.#byPseudo = new Map(prefix.#byPseudo);
      this.#partsByPseudo = new Map(prefix.#partsByPseudo);
      if (prefix.#slottedByPseudo) this.#slottedByPseudo = new Map(prefix.#slottedByPseudo);
      this.hasParts = prefix.hasParts;
      this.generatedPseudos = [...prefix.generatedPseudos];
    }
    this.scope = scope;
    this.outsideDependencies = prefix?.outsideDependencies ?? false;
    this.definedDependency = prefix?.definedDependency ?? false;
    this.externalDefined = prefix?.externalDefined ?? false;
    this.targetDependency = prefix?.targetDependency ?? false;
    this.interaction = prefix?.interaction;
    this.documentTree = prefix?.documentTree ?? false;
    if (scope && prefix) this.positionTries = prefix.positionTries;
    for (const rule of rules) {
      const source = rule.selectorSource ?? rule;
      if (source.partSelector === undefined)
        source.partSelector = /::|\\/.test(rule.selector) && parsePartSelector(rule.selector) !== undefined;
      if (source !== rule) rule.partSelector = source.partSelector;
      if (scope) {
        try {
          const dependencies = scopedDependencies(scope.host, source);
          rule.shadowCompiled = source.shadowCompiled;
          this.outsideDependencies ||= dependencies.outside;
          this.definedDependency ||= dependencies.defined;
          this.externalDefined ||= !!dependencies.externalDefined;
          this.targetDependency ||= dependencies.target;
          if (dependencies.interaction && this.interaction !== 'external') this.interaction = dependencies.interaction;
          this.documentTree ||= !!dependencies.documentTree;
        } catch {
          // Dependency analysis must never turn an invalid/unsupported rule
          // into a page-wide failure. The matcher still isolates that rule.
          this.outsideDependencies = this.definedDependency = this.externalDefined = this.targetDependency = true;
          this.interaction = 'external';
          this.documentTree = true;
        }
      }
      if (rule.partSelector || scope && rule.shadowCompiled?.slotted) {
        // Exposed subjects are matched separately. Avoid testing every
        // ordinary shadow rule on each element forwarded through a slot.
        this.hasParts ||= rule.partSelector;
        const bucket = rule.partSelector ? this.#partsByPseudo : (this.#slottedByPseudo ??= new Map());
        const previous = rule.partSelector ? prefix?.#partsByPseudo : prefix?.#slottedByPseudo;
        const list = bucket.get(rule.pseudo);
        if (!list) bucket.set(rule.pseudo,[rule]);
        else if (list === previous?.get(rule.pseudo)) bucket.set(rule.pseudo,[...list,rule]);
        else list.push(rule);
        if ((rule.pseudo === 'before' || rule.pseudo === 'after') && !this.generatedPseudos.includes(rule.pseudo))
          this.generatedPseudos.push(rule.pseudo);
        continue;
      }
      let buckets = this.#byPseudo.get(rule.pseudo);
      const previous = prefix?.#byPseudo.get(rule.pseudo);
      if (previous && previous === buckets) {
        buckets = {...previous};
        this.#byPseudo.set(rule.pseudo, buckets);
      }
      if (!buckets) {
        if (rule.pseudo === "before" || rule.pseudo === "after") this.generatedPseudos.push(rule.pseudo);
        buckets = { id: new Map(), class: new Map(), attr: new Map(), tag: new Map(), universal: [] };
        this.#byPseudo.set(rule.pseudo, buckets);
      }
      // Kept on the rule: a parsed sheet's rules are indexed again whenever the sheet list changes.
      if (source.subjectKeys === undefined) {
        const { subject, ancestors } = /\|(?![=])|::slotted\(|:host(?:\b|\()/i.test(rule.selector)
          ? {subject: null, ancestors: []} : selectorKeys(rule.selector, environment.quirks ? quirksFilterKeyId : filterKeyId);
        source.ancestorIds = ancestors;
        source.subjectKeys = environment.quirks ? foldSubjectKeys(subject) : subject;
      }
      if (source !== rule) {
        rule.ancestorIds = source.ancestorIds;
        rule.subjectKeys = source.subjectKeys;
      }

      const keys = rule.subjectKeys;
      if (!keys) {
        if (previous && buckets.universal === previous.universal) buckets.universal = [...previous.universal];
        buckets.universal.push(rule);
        continue;
      }
      for (const key of keys) {
        let map = buckets[key.kind];
        if (previous && map === previous[key.kind]) map = buckets[key.kind] = new Map(map);
        const list = map.get(key.name);
        if (list && list === previous?.[key.kind].get(key.name)) map.set(key.name, [...list, rule]);
        else if (list) list.push(rule);
        else map.set(key.name, [rule]);
      }
    }
  }

  /**
   * Rules that may match `element` for `pseudo`, in cascade order.
   * @param {ReturnType<typeof elementKeys>} keys the element's own keys
   * @param {AncestorFilter} ancestors keys present on its ancestors
   */
  hasPseudo(pseudo) { return this.#byPseudo.has(pseudo) || this.#partsByPseudo.has(pseudo) || !!this.#slottedByPseudo?.has(pseudo); }
  candidates(keys, pseudo, ancestors) {
    const buckets = this.#byPseudo.get(pseudo);
    if (!buckets) return [];
    const lists = [buckets.universal];
    if (keys.id) lists.push(buckets.id.get(keys.id));
    if (buckets.class.size) for (let i = 0; i < keys.classes.length; i++) lists.push(buckets.class.get(keys.classes[i]));
    if (buckets.attr.size) for (let i = 0; i < keys.attrs.length; i++) lists.push(buckets.attr.get(keys.attrs[i]));
    if (keys.tag) lists.push(buckets.tag.get(keys.tag));
    // A rule in several buckets (from :is()) is taken once.
    const stamp = ++RuleIndex.#candidateStamp;
    const result = [];
    let previousOrder = -Infinity, needsSort = false;
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i];
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const rule = list[j];
        if (rule.seen === stamp) continue;
        rule.seen = stamp;
        if (this.scope || ancestors.hasAll(rule.ancestorIds)) {
          if (rule.order < previousOrder) needsSort = true;
          previousOrder = rule.order;
          result.push(rule);
        }
      }
    }
    if (needsSort) {
      if (result.length <= 64) {
        // Candidate buckets are individually ordered. For small merges avoid
        // comparator calls and keep equal-order rules in encounter order.
        for (let i = 1; i < result.length; i++) {
          const rule = result[i];
          let j = i;
          while (j && result[j - 1].order > rule.order) {
            result[j] = result[j - 1];
            j--;
          }
          result[j] = rule;
        }
      } else result.sort((left, right) => left.order - right.order);
    }
    if (pseudo==='cue') return result.filter(rule=>rule.cueSelector
      ? keys.node.matches(rule.cueSelector) : keys.root);
    return result;
  }

  partCandidates(pseudo) { return this.#partsByPseudo.get(pseudo) ?? []; }
  hasPartDependency(element, feature) {
    if (!this.hasParts) return false;
    const known = this.#partDependencies ??= Object.create(null);
    if (known[feature] !== undefined) return known[feature];
    // A document ::part rule can style an exported subject outside the
    // document's own state invalidation paths.
    try {
      for (const rules of this.#partsByPseudo.values()) for (const rule of rules)
        if (scopedDependencies(element, rule)[feature]) return known[feature] = true;
      return known[feature] = false;
    } catch { return known[feature] = true; }
  }
  get hasSlotted() { return !!this.#slottedByPseudo; }
  slottedCandidates(pseudo) { return this.#slottedByPseudo?.get(pseudo); }
}

/**
 * The elements that match each selector among `root`'s descendants and, for
 * an element, `root` itself (querySelectorAll() plus matches()), in one walk: selectors are bucketed by their subject's keys like
 * rules, so each element is only tested against selectors it may match.
 * Invalid selectors are left out of the result.
 * @param {Element | Document} root
 * @param {Iterable<string>} selectors
 * @param {Map<string, object | null>} [compiledSelectors] compiled selectors to reuse and add to
 * @returns {Map<string, Set<Element>>}
 */
export function matchSelectors(root, selectors, compiledSelectors = new Map()) {
  const result = new Map();
  const buckets = { id: new Map(), class: new Map(), attr: new Map(), tag: new Map(), universal: [] };
  const sample = root.nodeType === 9 ? root.documentElement : root;
  for (const selector of selectors) {
    if (result.has(selector)) continue;
    // :scope means the root to querySelectorAll() but the element to matches().
    let compiled;
    if (sample && !selector.includes(":scope")) {
      compiled = compiledSelectors.get(selector);
      if (compiled === undefined) {
        compiled = compileSelector(sample, selector);
        if (compiled !== undefined) compiledSelectors.set(selector, compiled);
      }
    }
    if (compiled === null) continue;
    if (compiled === undefined) {
      try { result.set(selector, new Set(root.querySelectorAll(selector))); } catch { /* invalid */ }
      continue;
    }
    const entry = { compiled, matched: new Set(), seen: 0 };
    result.set(selector, entry.matched);
    const keys = selectorSubjectKeys(selector);
    if (inQuirksMode(sample?.ownerDocument)) foldSubjectKeys(keys);
    if (!keys) {
      buckets.universal.push(entry);
      continue;
    }
    for (const key of keys) {
      const list = buckets[key.kind].get(key.name);
      if (list) list.push(entry); else buckets[key.kind].set(key.name, [entry]);
    }
  }
  // Empty, invalid and querySelectorAll-only batches have no compiled
  // selectors left to evaluate against the subtree.
  if (!buckets.universal.length && !buckets.id.size && !buckets.class.size &&
      !buckets.attr.size && !buckets.tag.size) return result;
  let stamp = 0;
  const test = (element, list) => {
    if (!list) return;
    for (const entry of list) {
      if (entry.seen === stamp) continue;
      entry.seen = stamp;
      if (matchesCompiled(element, entry.compiled)) entry.matched.add(element);
    }
  };
  // Structural invalidation often has only class-keyed or universal selectors.
  // In that case a subtree walk needs neither attribute names nor ID/tag keys.
  const visit = !buckets.id.size && !buckets.tag.size && !buckets.attr.size ? element => {
    stamp++;
    test(element, buckets.universal);
    if (buckets.class.size) {
      for (const name of selectorClassEntry(element).tokens) test(element, buckets.class.get(name));
    }
  } : element => {
    stamp++;
    const keys = elementKeys(element);
    test(element, buckets.universal);
    if (keys.id) test(element, buckets.id.get(keys.id));
    for (const name of keys.classes) test(element, buckets.class.get(name));
    for (const name of keys.attrs) test(element, buckets.attr.get(name));
    if (keys.tag) test(element, buckets.tag.get(keys.tag));
  };
  const walk = element => {
    visit(element);
    for (const child of element.children) walk(child);
  };
  if (root.nodeType === 1) walk(root);
  else for (const child of root.children ?? []) walk(child);
  return result;
}

// Only ID and class selector keys are folded. Attribute selectors still
// see the original text and apply their own flags.
function foldSubjectKeys(keys) {
  if (keys) for (const key of keys)
    if (key.kind === "id" || key.kind === "class") key.name = asciiLower(key.name);
  return keys;
}

function quirksFilterKeyId(prefix, name) {
  return filterKeyId(prefix, prefix === "#" || prefix === "." ? asciiLower(name) : name);
}

function elementIdKey(element) {
  const id = element.getAttribute?.("id") || null;
  return id && inQuirksMode(element.ownerDocument) ? asciiLower(id) : id;
}

/** The keys an element offers to selectors: id, classes, attribute names, type. */
function elementKeys(element) {
  const id = elementIdKey(element);
  const classes = selectorClassEntry(element).tokens;
  const attrs = selectorAttributeNames(element);
  const tag = element.localName ?? element.tagName;
  return { id, classes, attrs, tag: tag ? String(tag).toLowerCase() : null };
}

// Ancestor filter keys that some rule requires, numbered for AncestorFilter.
const filterTags = new Map();
const filterIds = new Map();
const filterClasses = new Map();
const filterAttributes = new Map();
const filterNames = { "": filterTags, "#": filterIds, ".": filterClasses, "[": filterAttributes };
let filterKeyCount = 0;

function filterKeyId(prefix, name) {
  const names = filterNames[prefix];
  let id = names.get(name);
  if (id === undefined) names.set(name, id = filterKeyCount++);
  return id;
}

/**
 * Counts of the filter keys on the elements above the one being styled (a
 * counting filter, like Blink's ancestor Bloom filter but exact). Keys no
 * rule requires are not counted. Created after the rules are indexed.
 */
class AncestorFilter {
  #counts = new Int32Array(Math.max(1, filterKeyCount));

  #activeIds = [];

  #add(id) {
    if (id === undefined || id >= this.#counts.length) return;
    this.#counts[id]++;
    this.#activeIds.push(id);
  }

  /** Remember the stack depth so siblings start with identical ancestor counts. */
  push(keys) {
    const depth = this.#activeIds.length;
    if (keys.tag) this.#add(filterTags.get(keys.tag));
    if (keys.id) this.#add(filterIds.get(keys.id));
    for (let i = 0; i < keys.classes.length; i++) this.#add(filterClasses.get(keys.classes[i]));
    for (let i = 0; i < keys.attrs.length; i++) this.#add(filterAttributes.get(keys.attrs[i]));
    return depth;
  }

  pop(depth) {
    while (this.#activeIds.length > depth) this.#counts[this.#activeIds.pop()]--;
  }

  hasAll(ids) {
    for (let index = 0; index < ids.length; index++) if (!(this.#counts[ids[index]] > 0)) return false;
    return true;
  }
}

// Ranked declarations contain no element-dependent values. Keep one immutable
// list per live rule, built only after that rule actually matches; indexing a
// large sheet must not force its otherwise-lazy declaration blocks to parse.
// Reused parsed rules can acquire a different order/layer after sheet changes,
// and a retained shadow root can move to a different encapsulation depth.
const RANKED_DECLARATIONS = new WeakMap();

function rankedDeclarations(rule, contextDepth) {
  const {specificity, order} = rule;
  const layer = rule.layer ?? Infinity;
  const cached = RANKED_DECLARATIONS.get(rule);
  if (cached && cached.specificity === specificity && cached.order === order
      && cached.layer === layer && cached.contextDepth === contextDepth) return cached.list;
  const list = [];
  for (const declaration of rule.declarationList) {
    list.push(Object.freeze(contextDepth === undefined
      ? {...declaration, specificity, order, layer}
      : {...declaration, specificity, order, layer, contextDepth}));
  }
  RANKED_DECLARATIONS.set(rule, {specificity, order, layer, contextDepth, list: Object.freeze(list)});
  return list;
}

function mergeScopedDeclarations(result, additions) {
  for (const [name, declaration] of additions) {
    const previous = result.get(name);
    if(result.rollback||additions.rollback)
      rememberCascade(result,declaration,previous,additions.rollback?.get(name));
    if (!previous || compareDeclarations(declaration, previous) >= 0) result.set(name, declaration);
  }
  if (additions.hasCustomProperties) result.hasCustomProperties = true;
}

function cascadeDeclarations(element, rules, pseudo = null, keys = elementKeys(element), ancestors = new AncestorFilter(),
  contextDepth, candidates = rules.candidates(keys, pseudo, ancestors), slot) {
  const result = new Map();
  result.hasCustomProperties = false;
  for (let i = 0; i < candidates.length; i++) {
    const rule = candidates[i];
    const part=rule.partSelector?{}:null;
    if (!matchesSelector(element, rule, rules.scope, slot,part)) continue;
    if (rule.containers && !queryContext().matches(element,pseudo,rule.containers)) continue;
    if (rule.hasCustomProperties) result.hasCustomProperties = true;
    const { specificity, order } = rule;
    const layer = rule.layer ?? Infinity;
    const declarations = rankedDeclarations(rule, contextDepth);
    for (let j = 0; j < declarations.length; j++) {
      // A part selector exposes the matched host as the attr() origin,
      // even through exportparts. Never cache that host on a shared rule.
      const entry=declarations[j];
      const declaration=part?.origin&&/attr\(/i.test(entry.value)?{...entry,attributeSubject:part.origin}:entry;
      const current = result.get(declaration.name);
      if(result.rollback||declaration.mayRollback||layer!==Infinity)rememberCascade(result,declaration,current);
      if (current && compareCascadeParts(declaration.important, layer, specificity, order, current) < 0) continue;
      result.set(declaration.name, declaration);
    }
  }
  return result;
}

/** Compare two ranked rules without allocating an object for the left side. */
function compareCascadeParts(important, layer, specificity, order, right) {
  if (important !== right.important) return important ? 1 : -1;
  // Cascade layers: later layers and unlayered styles win for normal
  // declarations; for !important the order is reversed.
  const rightLayer = right.layer ?? Infinity;
  if (layer !== rightLayer) return (layer > rightLayer ? 1 : -1) * (important ? -1 : 1);
  if (specificity !== right.specificity) return specificity - right.specificity;
  return order - right.order;
}

/**
 * Compare declarations that may lack cascade fields (user-agent
 * and inline ones): absent means normal importance, specificity and order 0.
 */
function compareDeclarations(left, right) {
  const leftImportant = Boolean(left.important);
  const rightImportant = Boolean(right.important);
  if (leftImportant !== rightImportant) return leftImportant ? 1 : -1;
  const leftContext = left.contextDepth ?? 0, rightContext = right.contextDepth ?? 0;
  if (leftContext !== rightContext) return (leftContext > rightContext ? -1 : 1) * (leftImportant ? -1 : 1);
  if ((left.order===Infinity)!==(right.order===Infinity))return left.order===Infinity?1:-1;
  const leftLayer = left.layer ?? Infinity;
  const rightLayer = right.layer ?? Infinity;
  if (leftLayer !== rightLayer) return (leftLayer > rightLayer ? 1 : -1) * (leftImportant ? -1 : 1);
  const leftSpecificity = "specificity" in left ? left.specificity : 0;
  const rightSpecificity = "specificity" in right ? right.specificity : 0;
  if (leftSpecificity !== rightSpecificity) return leftSpecificity - rightSpecificity;
  const leftOrder = left.order ?? 0;
  const rightOrder = right.order ?? 0;
  if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  return (left.declarationIndex ?? 0) - (right.declarationIndex ?? 0);
}

const PSEUDO_ELEMENT = /(?:::?(before|after|first-line|first-letter)|::([\w-]+))$/i;

/**
 * Splits a trailing pseudo-element off a selector. Returns pseudo null for
 * element selectors, "before"/"after" for generated content, and undefined for
 * pseudo-elements that are not rendered. Selection is painted as an overlay.
 */
function splitPseudoElement(selectorText) {
  const colon = selectorText.lastIndexOf(":");
  if (colon < 0) return { selector: selectorText, pseudo: null };
  if (selectorText[colon-1] === ':' && /^:picker\(\s*select\s*\)$/i.test(selectorText.slice(colon))) {
    const host = selectorText.slice(0, colon-1);
    return {selector:!host || /[>+~\s]$/.test(host) ? host+'*' : host, pseudo:'picker(select)'};
  }
  if ((selectorText[colon-1]===':' || selectorText.endsWith(')')) && /::cue(?:\(|$)/i.test(selectorText))
    return parseCueSelector(selectorText) ?? {selector:selectorText,pseudo:undefined};
  // ::slotted() and ::part() style real exposed elements. Keep unsupported
  // functional pseudo-elements out of the universal rule bucket.
  if (selectorText.startsWith("::")) {
    const name = /^::([\w-]+)\(/.exec(selectorText)?.[1];
    if (name && !['slotted','part'].includes(name.toLowerCase())) return { selector: selectorText, pseudo: undefined };
  }
  // A trailing pseudo-element starts at the last colon (or the one before
  // it): only the tail needs the regular expression.
  const offset = Math.max(0, colon - 1);
  const match = PSEUDO_ELEMENT.exec(offset ? selectorText.slice(offset) : selectorText);
  if (!match) return { selector: selectorText, pseudo: null };
  const selector = selectorText.slice(0, offset + match.index).trim() || "*";
  const name = (match[1] ?? match[2]).toLowerCase();
  return { selector, pseudo: match[1] || ['backdrop','marker','selection','placeholder','file-selector-button','details-content','picker-icon','checkmark'].includes(name) ? name : undefined };
}

/**
 * Selectors 4 §16 specificity as a*10000 + b*100 + c. :is()/:not()/:has()
 * take their most specific argument, :where() counts zero, and
 * pseudo-elements count as types.
 */
function selectorSpecificity(selector) {
  if (/::|\\/.test(selector)) {
    const part = parsePartSelector(selector);
    if (part) return selectorSpecificity(part.host) + 1 + selectorSpecificity('*'+part.suffix);
  }
  let a = 0;
  let b = 0;
  let c = 0;
  let text = selector;
  // Functional pseudo-classes first, replacing each with a neutral placeholder.
  for (;;) {
    const match = /:(is|not|has|where|matches|-webkit-any|nth-child|nth-last-child)\(/i.exec(text);
    if (!match) break;
    let depth = 1;
    let index = match.index + match[0].length;
    for (; index < text.length && depth > 0; index++) {
      if (text[index] === "(") depth++;
      else if (text[index] === ")") depth--;
    }
    const argument = text.slice(match.index + match[0].length, index - 1);
    const name = match[1].toLowerCase();
    if (name.startsWith("nth")) {
      b++;
      const of = /\bof\s+(.+)$/i.exec(argument);
      if (of) [a, b, c] = addSpecificity([a, b, c], maxSpecificity(of[1]));
    } else if (name !== "where") {
      [a, b, c] = addSpecificity([a, b, c], maxSpecificity(argument));
    }
    text = text.slice(0, match.index) + " " + text.slice(index);
  }
  text = text.replace(/\[[^\]]*\]/g, () => {
    b++;
    return " ";
  });
  a += (text.match(/#[\w-]+/g) ?? []).length;
  b += (text.match(/\.[\w-]+/g) ?? []).length;
  const pseudoElements = (text.match(/::[\w-]+|:(?:before|after|first-line|first-letter)\b/gi) ?? []).length;
  text = text.replace(/::[\w-]+|:(?:before|after|first-line|first-letter)\b/gi, " ");
  b += (text.match(/:[\w-]+/g) ?? []).length;
  c += pseudoElements + (text.match(/(?:^|[\s>+~(])[a-z][\w-]*/gi) ?? []).length;
  return a * 10_000 + b * 100 + c;
}

function maxSpecificity(list) {
  const values = splitTopLevel(list, ",").filter(Boolean).map(selectorSpecificity);
  const max = Math.max(0, ...values);
  return [Math.floor(max / 10_000), Math.floor(max / 100) % 100, max % 100];
}

function addSpecificity(left, right) {
  return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

function scopedDependencies(element, rule) {
  if (rule.shadowCompiled === undefined) rule.shadowCompiled = compileShadowSelector(element, rule.selector);
  return rule.shadowDependencies ??= shadowSelectorDependencies(element, rule.shadowCompiled);
}

/** Matches through the DOM's own selector engine; invalid selectors never match. */
function matchesSelector(element, rule, scope = null, slot, part) {
  if (rule.invalid || typeof element.matches !== "function") return false;
  try {
    // The selector text is immutable for this parsed rule. Do not run this
    // regexp again for every candidate element on every style pass.
    if (scope || rule.partSelector || (rule.shadowSelector ??= /::slotted\(|:host(?:\b|\()/i.test(rule.selector))) {
      if (rule.shadowCompiled === undefined) rule.shadowCompiled = compileShadowSelector(element, rule.selector);
      return matchesShadowSelector(element, rule.shadowCompiled, scope, slot,part);
    }
    // Compiled once per rule; objects other than Happy DOM elements use matches().
    let compiled = rule.compiled;
    if (compiled === undefined) {
      compiled = compileSelector(element, rule.selector, rule.namespaces);
      if (compiled === undefined) return element.matches(rule.selector);
      rule.compiled = compiled;
      // A shared ancestor may otherwise rescan its subtree for each
      // descendant. A :scope (possibly escaped) can depend on the subject.
      rule.shareAncestors = /:has\(/i.test(rule.selector) && !/:scope\b|\\/i.test(rule.selector) &&
        compiled?.some(items=>items.length>1);
    }
    if (compiled === null) {
      rule.invalid = true;
      return false;
    }
    if (rule.shareAncestors && environment.ancestorMatches!==undefined) {
      return matchesCompiled(element, compiled, element, environment.ancestorMatches ??= new Map());
    }
    return matchesCompiled(element, compiled);
  } catch {
    rule.invalid = true;
    return false;
  }
}

/** A stand-in for the pseudo-element's originating element when computing its style. */
function pseudoElement(pseudo) {
  return { tagName: `::${pseudo}`, getAttribute: () => null, hasAttribute: () => false };
}

/**
 * Translation/scale fast records and affine rotation/matrix operation lists.
 * Compose in list order: a translation after a scale uses that scaled
 * coordinate system. Percentages remain lengths until layout knows the
 * element's own border box. Unsupported functions are still ignored.
 */
export function parseTransform(value, fontSize, tokenized = false) {
  let x = 0;
  let y = 0;
  let scaleX = 1;
  let scaleY = 1;
  let b = 0, c = 0, affine = false;
  const operations=[];
  let found = false;
  const functions = /\b([a-z][a-z0-9]*)\(/gi;
  let match;
  while ((match = functions.exec(value))) {
    const kind = match[1].toLowerCase();
    if (kind === "matrix"||kind==='mix') return tokenized ? undefined : parseMatrixTransformList(value, fontSize);
    let end = functions.lastIndex;
    let depth = 1;
    while (end < value.length && depth) {
      if (value[end] === "(") depth++;
      else if (value[end] === ")") depth--;
      end++;
    }
    if (depth) return undefined;
    const parts = splitTopLevel(value.slice(functions.lastIndex, end - 1), ",");
    functions.lastIndex = end;
    if (kind === 'translatez') {
      const z=computedLength(parts[0],fontSize);
      if(parts.length!==1||!Number.isFinite(z))return undefined;
      operations.push(Object.freeze({kind:'translate',x:0,y:0,z,is2D:false}));
    } else if (["translate", "translatex", "translatey", "translate3d"].includes(kind)) {
      const args = parts.map(part => computedLength(part, fontSize, true));
      const max = kind === "translate3d" ? 3 : kind === "translate" ? 2 : 1;
      if (!args.length || args.length > max || args.some(part => !Number.isFinite(part) && !part?.unit)) return undefined;
      if(kind==='translate3d'&&(args.length!==3||!Number.isFinite(args[2])))return undefined;
      const tx = kind === "translatey" ? 0 : args[0];
      const ty = kind === "translatey" ? args[0] : kind === "translatex" ? 0 : args[1] ?? 0;
      operations.push(Object.freeze(kind === "translate3d"
        ? {kind:"translate",x:tx,y:ty,z:args[2] ?? 0,is2D:false}
        : {kind:"translate",x:tx,y:ty}));
      x = addTransformLength(x, addTransformLength(scaleTransformLength(tx, scaleX), scaleTransformLength(ty, c)));
      y = addTransformLength(y, addTransformLength(scaleTransformLength(tx, b), scaleTransformLength(ty, scaleY)));
    } else if (["scale", "scalex", "scaley", "scale3d"].includes(kind)) {
      const args = parts.map(part => part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part));
      const max = kind === "scale3d" ? 3 : kind === "scale" ? 2 : 1;
      if (!args.length || args.length > max || args.some(part => !Number.isFinite(part))) return undefined;
      const sx = kind === "scaley" ? 1 : args[0], sy = kind === "scalex" ? 1 : args[1] ?? args[0];
      operations.push(Object.freeze(kind === "scale3d"
        ? {kind:"scale",x:sx,y:sy,z:args[2] ?? 1,is2D:false}
        : {kind:"scale",x:sx,y:sy}));
      scaleX *= sx; b *= sx; c *= sy; scaleY *= sy;
    } else if (["rotate","rotatez","rotatex","rotatey"].includes(kind)) {
      const angle = /^([+-]?(?:\d*\.)?\d+)(deg|rad|grad|turn)?$/i.exec(parts[0]?.trim());
      if (parts.length !== 1 || !angle || (!angle[2] && Number(angle[1]) !== 0)) return undefined;
      const radians = Number(angle[1]) * ({deg:Math.PI/180,rad:1,grad:Math.PI/200,turn:2*Math.PI}[angle[2]?.toLowerCase()] ?? 1);
      if(kind==="rotatex"||kind==="rotatey"){
        operations.push(Object.freeze({kind,angle:radians}));affine=true;
        const factor=Math.abs(Math.cos(radians))<1e-14?0:Math.cos(radians);
        if(kind==="rotatey"){scaleX*=factor;b*=factor;}else{c*=factor;scaleY*=factor;}
        found=true;continue;
      }
      operations.push(Object.freeze(kind === "rotatez"
        ? {kind:"rotate",angle:radians,is2D:false}
        : {kind:"rotate",angle:radians}));
      const cs = Math.cos(radians), sn = Math.sin(radians), a = scaleX, d = scaleY, oldB = b, oldC = c;
      scaleX = a*cs+oldC*sn; c = -a*sn+oldC*cs;
      b = oldB*cs+d*sn; scaleY = -oldB*sn+d*cs; affine = true;
    } else {
      continue;
    }
    found = true;
  }
  if (!found) return null;
  Object.freeze(operations);
  if (affine) return Object.freeze({x:0,y:0,affine:Object.freeze({operations})});
  // Keep the already-parsed component list for computed Typed OM. Flattened
  // paint offsets alone cannot recover percentages, 3D coordinates or order.
  return Object.freeze(scaleX === 1 && scaleY === 1 ? { x, y, operations } : { x, y, scaleX, scaleY, operations });
}

// A matrix list needs CSS tokens: comments can contain parentheses/commas.
// Parse the whole list once, then reuse the ordinary function parser for its
// supported neighboring operations. Only a matrix list enters this path.
function parseMatrixTransformList(value, fontSize) {
  const parsed = parseCSSComponentValues(value);
  if (!parsed || parsed.pending || parsed.tokens.some(token => token.kind !== "function")) return undefined;
  // The legacy scan can see a matrix spelling inside a leading comment.
  // Reparse just the real functions rather than marking that list discrete.
  // Token sources retain comments. Remove them before the legacy parenthesis
  // scan, and never re-enter this helper for a tokenized non-matrix source.
  if (!parsed.tokens.some(token => token.name === "matrix"||token.name==='mix'))
    return parseTransform(parsed.tokens.map(token => token.source.replace(/\/\*[\s\S]*?\*\//g, " ")).join(" "), fontSize, true);
  const operations = [];
  for (const token of parsed.tokens) {
    if(token.name==='mix'){
      const parts=transformMixOperands(token);
      if(!parts)return undefined;
      const [from,to]=[parts.from,parts.to].map(list=>{
        const transform=parseTransform(list.map(arg=>arg.source).join(' '),fontSize);
        return transform?.affine??transform;
      });
      if(!from||!to||from.operations.concat(to.operations).some(op=>op.is2D===false||op.kind==='rotatex'||op.kind==='rotatey'))return undefined;
      const progress=parts.percent/100;
      const matrix=interpolateMatrix2D(resolveAffine(from,0,0),resolveAffine(to,0,0),progress);
      if(!matrix)return undefined;
      operations.push(Object.freeze({kind:'matrix',matrix,referenceInterpolation:{from,to,progress}}));
      continue;
    }
    if (token.name !== "matrix") {
      const transform = parseTransform(token.source.replace(/\/\*[\s\S]*?\*\//g, " "), fontSize, true);
      if (transform === undefined) return undefined;
      operations.push(...(transform?.operations ?? transform?.affine?.operations ?? []));
      continue;
    }
    const args = token.args;
    if (args.length !== 11 || args.some((token,index) => index % 2 && token.kind !== ",")) return undefined;
    const values = args.filter((_,index) => index % 2 === 0).map(token => {
      if (!["number", "function"].includes(token.kind)) return NaN;
      const result = gridNumericValue(token, unit => computedNumericLength(unit, fontSize));
      return result && !Object.values(result.type).some(Boolean) ? result.value : NaN;
    });
    if (values.some(value => !Number.isFinite(value))) return undefined;
    const [a, b, c, d, e, f] = values;
    operations.push(Object.freeze({kind:"matrix", matrix:Object.freeze({a,b,c,d,e,f})}));
  }
  // e/f are CSS pixel offsets. Mark matrix decomposition as unsupported once,
  // so animation sampling need not scan the operation list every frame.
  return Object.freeze({x:0,y:0,affine:Object.freeze({operations:Object.freeze(operations),hasMatrix:true})});
}

function scaleTransformLength(value, factor) {
  if (factor === 1) return value;
  if (typeof value === "number") return value * factor;
  if (value.unit === "%") return Object.freeze({ unit: "%", value: value.value * factor });
  if (value.kind === "calc") return Object.freeze({ ...value, px: value.px * factor, percent: value.percent * factor });
  return Object.freeze({ unit: "math", kind: "scale", value, factor });
}

function addTransformLength(a, b) {
  if (a === 0) return b;
  if (b === 0) return a;
  const linear = value => typeof value === "number" ? { px: value, percent: 0 }
    : value.unit === "%" ? { px: 0, percent: value.value } : value.kind === "calc" ? value : null;
  const left = linear(a), right = linear(b);
  if (!left || !right) return Object.freeze({ unit: "math", kind: "sum", values: Object.freeze([a, b]) });
  const px = left.px + right.px, percent = left.percent + right.percent;
  return percent === 0 ? px : px === 0 ? Object.freeze({ unit: "%", value: percent })
    : Object.freeze({ unit: "math", kind: "calc", px, percent });
}

/** Parses `content` into its string, null for none/normal, undefined if unsupported. */
function contentString(source) {
  return source.slice(1,-1).replace(/\\([0-9a-f]{1,6})[ \t\n\r\f]?|\\(.)/gi, (_, hex, escaped) => {
    if (!hex) return escaped;
    const n = parseInt(hex, 16);
    return String.fromCodePoint(n && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? n : 0xfffd);
  });
}

function parseContent(value) {
  if (value === "none" || value === "normal") return null;
  const tokens = parseCSSComponentValues(value)?.tokens;
  if (!tokens?.length) return undefined;
  const parts = [];
  for (const token of tokens) {
    if (token.kind === "string") parts.push(contentString(token.source));
    else if (token.kind === "function" && (token.name === "counter" || token.name === "counters")) {
      const args = token.args;
      const nested = token.name === "counters";
      const end = nested ? 3 : 1;
      if (!counterIdentifier(args[0]) || nested && (args[1]?.kind !== "," || args[2]?.kind !== "string")) return undefined;
      let format = "decimal";
      if (args.length !== end) {
        if (args.length !== end + 2 || args[end].kind !== "," || args[end+1].kind !== "ident") return undefined;
        const token = args[end+1];
        if (!counterIdentifier(token) && token.value.toLowerCase() !== "none") return undefined;
        format = token.value.toLowerCase();
      }
      parts.push(Object.freeze({counter:args[0].value, format, separator:nested ? contentString(args[2].source) : undefined}));
    }
    else if (token.kind === "ident" && /^(?:no-)?(?:open|close)-quote$/i.test(token.value))
      parts.push(Object.freeze({quote:token.value.toLowerCase()}));
    else return undefined;
  }
  return parts.every(part=>typeof part === "string") ? parts.join("") : Object.freeze(parts);
}

// Cache only the syntax. Values, fallback selection and dependency tracking
// are specific to each element and its current custom properties.
const variableExpressions = new Map();
// The renderer presents a rectangular viewport with no display cutouts.
const viewportInsets = new Set(["top", "right", "bottom", "left"].flatMap(side =>
  [`safe-area-inset-${side}`, `safe-area-max-inset-${side}`]));


function parseVariableExpression(text) {
  const references = /(?:var|env|attr|if)\(|["'\\]|\/\*/gi;
  const parts = [];
  let literalStart = 0;
  let index = 0;
  while (index < text.length) {
    references.lastIndex = index;
    const match=references.exec(text),start=match?.index??-1;
    if (start < 0) break;
    if(!match[0].endsWith("(")) {
      let end=start+match[0].length;
      if(match[0]==='\\')end=Math.min(text.length,end+1);
      else if(match[0]==='/*') {const close=text.indexOf('*/',end);end=close<0?text.length:close+2;}
      else while(end<text.length) {const c=text[end++];if(c==='\\')end++;else if(c===match[0])break;}
      index=end;continue;
    }
    // Part of a longer function name such as "somevar(".
    if (start > 0 && /[\w-]/.test(text[start - 1])) {
      index = start + match[0].length;
      continue;
    }
    let depth = 1;
    const open = start + match[0].length;
    let end = open;
    let comma = -1;
    for (; end < text.length && depth > 0; end++) {
      const character = text[end];
      if(character==='\\'){end++;continue;}
      if(character==='"'||character==="'") {
        const quote=character;
        while(++end<text.length) {if(text[end]==='\\')end++;else if(text[end]===quote)break;}
        continue;
      }
      if(character==='/'&&text[end+1]==='*') {const close=text.indexOf('*/',end+2);end=close<0?text.length:close+1;continue;}
      if (character === "(") depth++;
      else if (character === ")") depth--;
      else if (character === "," && depth === 1 && comma < 0) comma = end;
    }
    if (depth > 0) {
      // Unbalanced: leave the rest as it is.
      break;
    }
    const fn=match[0].slice(0,-1).toLowerCase();
    if(fn==='if'){
      const condition=parseCSSComponentValues(text.slice(start,end),true)?.tokens[0];
      parts.push({literal:text.slice(literalStart,start),fn,condition});
      literalStart=index=end;
      continue;
    }
    const name = trimCSSWhitespace(text.slice(open, comma < 0 ? end - 1 : comma));
    const fallback = comma < 0 ? null : text.slice(comma + 1, end - 1);
    parts.push({literal:text.slice(literalStart,start),name,fallback,fn});
    literalStart = index = end;
  }
  const parsed = {parts, tail: text.slice(literalStart)};
  if (text.length <= 1024) {
    if (variableExpressions.size >= 256) variableExpressions.delete(variableExpressions.keys().next().value);
    variableExpressions.set(text, parsed);
  }
  return parsed;
}

/**
 * Substitutes var() references (CSS Variables 1 §3). Fallbacks may contain
 * commas and nested functions, including other var()s; a reference to an
 * undefined property without a fallback leaves nothing (the declaration then
 * has no effect).
 */
export function resolveVariables(value,customProperties,seen,dependencies,subject,style) {
  const text = String(value);
  // Most values use no custom properties; skip the parsing.
  if (!/(?:var|env|attr|if)\(/i.test(text)) return trimCSSWhitespace(text);
  return substituteVariables(text,customProperties,seen,dependencies,{calls:0,subject,style})??"";
}

// CSSOM needs to distinguish a valid empty token stream from a missing or
// invalid custom property. Keep this nullable lookup off normal style reads.
export function resolveCustomProperty(name, customProperties) {
  const value = customProperties?.get(name);
  if (value == null) return null;
  const text = String(value);
  if (!/(?:var|env|attr|if)\(/i.test(text)) return text;
  return substituteVariables(text, customProperties, new Set([name]));
}

function inlineCondition(token,custom,dependencies,budget,substitute){
  const text=token.source.slice(token.source.indexOf('(')+1,-1).trim();
  if(token.name==='media'){
    if(!text)return null;
    if(token.args.some(t=>t.kind==='block'))return mediaCondition(token.args,value=>mediaQueryMatches(value));
    return mediaQueryMatches(/^[\w-]+\s*[:<>=]/.test(text)?'('+text+')':text);
  }
  if(token.name==='supports')return supportsCSS(text,true);
  const element=budget.subject??environment.subject;
  if(token.name!=='style'||!element)return null;
  const engine=environment.engine,options=budget.options;
  const style=budget.style??engine?.get(element.parentElement)??INITIAL;
  const lookup={
    get(name){
      if(dependencies)(dependencies.variableReads??=new Set()).add(name);
      const value=custom.get(name);
      // Branch selection can expose an attribute via a URL even when the
      // selected branch does not contain an attr() of its own.
      if(isAttributeTainted(custom,name)||custom.isTainted?.(name))budget.taint=(budget.taint??0)+1;
      return value;
    },
  };
  return inlineStyleCondition(token,element,style,{
    custom:node=>node===element?lookup:budget.inherited??(node&&engine?.customPropertiesOf(node)),
    registration:name=>engine?.registeredProperty(name),
    length:options?.resolveRelative??(value=>computedNumericLength(value,style)),
    supports:supportsDeclaration,substitute,resolveTree:resolveTreeValue,
  });
}

// Bound work as well as output: repeated aliases can expand exponentially
// even when each individual declaration contains only a few tokens.
function substituteVariables(text,customProperties,seen,dependencies,budget={calls:0},depth=0,branch=false) {
  if (++budget.calls > 8192 || depth > 256) return null;
  const parsed = variableExpressions.get(text) ?? parseVariableExpression(text);
  // Substitution splices tokens. Insert a separator where adjacent serialized
  // pieces could otherwise form a new identifier, dimension or percentage.
  const join = (left, right) => !left ? right : !right ? left : /[\w.%#@+\-\\\u0080-\uffff]$/.test(left) && /^[\w.%\-\\(\u0080-\uffff]/.test(right)
    ? left+(budget.custom?'/**/':' ')+right : left + right;
  let result = "",tainted;
  for (const {literal,name,fallback,fn,condition} of parsed.parts) {
    result = join(result, literal);
    const prior=budget.taint??0;
    let replacement;
    if(fn==='if'){
      const substitute=(value,branch)=>substituteVariables(value,customProperties,seen,dependencies,budget,depth+1,branch===true);
      replacement=conditionalValue(condition,
        token=>inlineCondition(token,customProperties,dependencies,budget,substitute),substitute,parseCSSComponentValues);
    } else if (fn==='attr') {
      const element=budget.subject??environment.subject;
      if(element)environment.engine?.queriedAttributes.add(element);
      replacement=substituteAttribute(name,fallback,element,budget,
        value=>substituteVariables(value,customProperties,seen,dependencies,budget,depth+1),
        {supports:supportsDeclaration,baseURL:element?.baseURI});
      budget.taint=(budget.taint??0)+1;
    } else if (fn==='env') {
      if (viewportInsets.has(name)) replacement = "0px";
    } else {
      if (dependencies) (dependencies.variableReads ??= new Set()).add(name);
      if (seen === undefined || !seen.has(name)) replacement = customProperties.get(name);
      if(replacement!=null&&(isAttributeTainted(customProperties,name)||customProperties.isTainted?.(name)))budget.taint=prior+1;
    }
    if ((fn==='var'||fn==='env')&&replacement!=null) {
      const raw = trimCSSWhitespace(String(replacement));
      // An empty token stream is a valid value and suppresses the fallback.
      replacement = /(?:var|env|attr|if)\(/i.test(raw)
        ? substituteVariables(raw, customProperties, new Set(seen).add(name), dependencies, budget, depth + 1)
        : raw;
    }
    if ((fn==='var'||fn==='env')&&replacement==null&&fallback!=null)
      replacement = substituteVariables(fallback, customProperties, seen, dependencies, budget, depth + 1);
    if (replacement == null) return null;
    if (result.length + replacement.length + parsed.tail.length > 2 ** 21) return null;
    result = join(result, replacement);
    if((budget.taint??0)>prior)(tainted??=[]).push([result.length-replacement.length,result.length]);
  }
  result=join(result, parsed.tail);
  if(tainted&&attributeInURL(result,tainted)){
    if(!budget.custom)return null;
    budget.unsafeURL=true;
  }
  // The leading whitespace after a branch colon is consumed by the
  // grammar. Trailing whitespace belongs to its declaration-value tokens.
  if(budget.custom&&(branch||!parsed.tail&&parsed.parts.at(-1)?.fn==='if')){
    if(!depth)budget.keepTrailing=true;
    return result.replace(/^[ \t\n\r\f]+/,'');
  }
  return trimCSSWhitespace(result);
}

// Expanding a shorthand into side declarations must not defeat immutable
// sharing. Once the other sides match, copying this side yields the source
// array itself. Mutable callers still take the ordinary copy/freeze path.
function copyBoxSide(current, source, side) {
  if (current === source) return current;
  if (Object.isFrozen(source) && current.length === source.length
    && current.every((value, index) => index === side || value === source[index])) return source;
  return current.with(side, source[side]);
}

/** Copies a property's computed value from another style (inherit/initial/unset). */
function copyProperty(style, name, source) {
  if(name==='content'){
    style.content=source.content;
    if(style.contentImage||source.contentImage)style.contentImage=source.contentImage;
    if(style.contentNone||source.contentNone)style.contentNone=source.contentNone;
    return;
  }
  if (name === "backdrop-filter") {
    style.backdropFilter = source.backdropFilterWithCurrentColor ?? source.backdropFilter;
    return;
  }
  if (name === "filter") {
    style.filter = source.filterWithCurrentColor ?? source.filter;
    return;
  }
  if(name==='background-color'||name==='background'){
    if(source.backgroundColorWithCurrentColor||style.backgroundColorWithCurrentColor)
      style.backgroundColorWithCurrentColor=source.backgroundColorWithCurrentColor;
    if(name==='background-color'){
      style.backgroundColor=source.backgroundColor;
      return;
    }
  }
  const text = cssValue(source, name);
  if (typeof text === "string" && !CSS_WIDE_KEYWORDS.has(text)) {
    setProperty(style, name, text);
    return;
  }
  const side = /^(margin|padding)-(top|right|bottom|left)$/.exec(name);
  if (side) {
    const index = BOX_SIDES.indexOf(side[2]);
    const box = side[1], value = source[box][index];
    if (!Object.is(style[box][index], value)) style[box] = style[box].with(index, value);
    return;
  }
  const insetSide = BOX_SIDES.indexOf(name);
  if (insetSide >= 0) {
    style.inset = copyBoxSide(style.inset, source.inset, insetSide);
    return;
  }
  // border, border-<side>, border-<width|style|color>, border-<side>-<...>;
  // not border-radius, border-spacing or border-collapse.
  const border = /^border(?:-(top|right|bottom|left))?(?:-(width|style|color))?$/.exec(name);
  if (border) {
    const fields = border[2] === "width" ? ["borderSpecifiedWidths"]
      : border[2] === "style" ? ["borderStyles"] : border[2] === "color" ? ["borderColors"] : BORDER_FIELDS;
    const side = border[1] == null ? -1 : BOX_SIDES.indexOf(border[1]);
    for (const field of fields) style[field] = side < 0 ? source[field] : copyBoxSide(style[field], source[field], side);
    return;
  }
  const fields = PROPERTY_FIELDS[name];
  if (fields) {
    for (const field of fields) {
      if (Object.hasOwn(INITIAL, field)) style[field] = source[field];
    }
  } else {
    const field = fieldForProperty.get(name);
    if (field !== undefined) style[field] = source[field];
    else if (/[A-Z]/.test(name)) {
      // Direct computeElementStyle callers may supply mixed-case field names.
      const mixed = name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      if (Object.hasOwn(INITIAL, mixed)) style[mixed] = source[mixed];
    }
  }
}

// Most inheritance asks for one value (often line-height). Do not serialize
// unrelated font families and numeric properties for every element.
function cssValue(style, name) {
  const animationEnum = animationEnumValue(style, name);
  if (animationEnum !== undefined) return animationEnum;
  let value;
  switch (name) {
    case "background-color": value = style.backgroundColor; break;
    case "font-family": value = style.fontFamily.join(", "); break;
    case "font-size": value = `${style.fontSize}px`; break;
    case "font-weight": value = String(style.fontWeight); break;
    case "font-style": value = style.fontStyle; break;
    case "font-stretch":
    case "font-width": value = `${style.fontStretch}%`; break;
    case "line-height": value = style.lineHeightFactor != null ? String(style.lineHeightFactor)
      : style.lineHeight == null ? "normal" : `${style.lineHeight}px`; break;
    case "list-style-type": value = style.listStyleType; break;
    case "list-style-image": value = style.listStyleImage; break;
    case "pointer-events": value = style.pointerEvents; break;
    case "accent-color": value = style.accentColor; break;
    case "caret-color": value = Array.isArray(style.caretColor) ? style.caretColor.join(' ') : style.caretColor; break;
    case "reading-flow": value = style.readingFlow; break;
    case "reading-order": value = String(style.readingOrder); break;
    case "touch-action": value = style.touchAction; break;
    case "user-select": value = style.userSelect; break;
    case "text-align": value = style.textAlign; break;
    case "text-align-all": value = style.textAlign; break;
    case "text-align-last": value = style.textAlignLast; break;
    case "text-transform": value = style.textTransform; break;
    case "white-space": value = style.whiteSpace; break;
  }
  return value ?? style[name];
}

function pixelLength(value) {
  if (value === "0") return 0;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))px$/i.exec(String(value));
  return match ? Number(match[1]) : NaN;
}

function radiusLengths(value, style, maximum) {
  const parts = splitTopLevel(value, " ").filter(Boolean);
  if (!parts.length || parts.length > maximum) return null;
  const lengths = parts.map(part => computedSizingValue(part, value => computedLength(value, style, true)));
  return lengths.every(length => Number.isFinite(length) || length?.unit === "%" || length?.unit === "math") ? lengths : null;
}

function fontStretch(value) {
  return resolveFontWidth(value);
}

// Container query units need the selected ancestor's used content box. The
// existing length path only has a viewport fallback; do not let that shortcut
// silently choose the wrong branch of sign()/min()/etc. in numeric properties.
// CSS Fonts 5 uses the first available face's aspect value. Measure the
// unadjusted face so changing the ratio never feeds back into its own basis.
function adjustFontSize(style,adjust){
  const parts=adjust.split(' '),basis=parts.length===1?'ex-height':parts[0];
  const font={fontFamily:style.fontFamily,fontWeight:style.fontWeight,fontStyle:style.fontStyle,
    fontStretch:style.fontStretch,fontSize:1000,fontOptions:style.fontOptions};
  let ratio;
  if(basis==='ic-height')ratio=1;
  else if(basis==='ic-width')ratio=(environment.inkMetrics?.('水',font)?.advance||1000)/1000;
  else if(basis==='ch-width')ratio=(environment.measureText?.('0',font)||500)/1000;
  else ratio=(environment.inkMetrics?.(basis==='cap-height'?'H':'x',font)?.ascent||
    (basis==='cap-height'?700:500))/1000;
  const requested=parts.at(-1);
  if(requested==='from-font'){
    const value=(basis==='ex-height'?'':basis+' ')+Number(ratio.toFixed(6));
    style.inheritedKeywords=Object.freeze({...style.inheritedKeywords,fontSizeAdjust:value});
  }else if(Number.isFinite(+requested)&&ratio>0){
    style.fontOptions=Object.freeze({...style.fontOptions,scale:+requested/ratio});
  }
}

function computedNumericLength(value, font, lineHeightFont = font) {
  // Context-free parsing cannot select a query container. In an element
  // cascade, share ordinary lengths' axis selection and viewport fallback.
  if(/^1cq/.test(value)&&!environment.syntaxProbe&&(!environment.engine||!environment.subject))return NaN;
  return computedLength(value,font,false,lineHeightFont);
}

const ZERO_PERCENT_LENGTH = Object.freeze({ unit: "%", value: 0 });
const FULL_PERCENT_LENGTH = Object.freeze({ unit: "%", value: 100 });

function computedLineHeight(font) {
  const size = typeof font === 'object' ? font.fontSize : font;
  if (font?.lineHeightFactor != null) return font.lineHeightFactor * size;
  if (font?.lineHeight != null) return font.lineHeight;
  if (size === 0) return 0;
  if (!environment.fontMetrics) return size * 1.17;
  const family = font?.fontFamily ?? INITIAL.fontFamily;
  const weight = font?.fontWeight ?? INITIAL.fontWeight;
  const fontStyle = font?.fontStyle ?? INITIAL.fontStyle;
  const stretch = font?.fontStretch ?? INITIAL.fontStretch;
  // Cache only for this compute/query generation, so font completion cannot
  // retain old metrics. A style still being built may change font fields.
  const cache = font && typeof font === 'object'
    ? environment.normalLineHeights ??= new WeakMap() : null;
  const cached = cache?.get(font);
  if (cached && cached.fontSize === size && cached.fontFamily === family
    && cached.fontWeight === weight && cached.fontStyle === fontStyle && cached.fontStretch === stretch)
    return cached.height;
  // The renderer caches font keys by immutable style identity. Never pass the
  // mutable object being built by the cascade to that cache. The same font
  // metrics service supplies layout's normal line-height and invalidates on
  // font completion; actual line-box contents do not affect the lh unit.
  const snapshot = {fontSize:size,fontFamily:family,fontWeight:weight,fontStyle,fontStretch:stretch};
  const metrics = environment.fontMetrics(snapshot);
  const height = metrics?.height >= 0 ? metrics.height : size * 1.17;
  cache?.set(font,{...snapshot,height});
  return height;
}

// Both font-size and line-height resolve percentages at computed-value time,
// including mixed lh/em/percentage calculations and nested min/max/clamp.
function fontRelativeLength(value, percentageBasis) {
  if (typeof value === 'number') return value;
  if (value?.unit === '%') return value.value * percentageBasis / 100;
  if (value?.unit !== 'math') return NaN;
  if (value.kind === 'calc') return value.px + value.percent * percentageBasis / 100;
  if (value.kind === 'scale') return value.factor * fontRelativeLength(value.value,percentageBasis);
  const values = value.values.map(part=>fontRelativeLength(part,percentageBasis));
  if (value.kind === 'sum') return values.reduce((sum,length)=>sum+length,0);
  return value.kind === 'min' ? Math.min(...values) : value.kind === 'max' ? Math.max(...values)
    : Math.max(values[0],Math.min(values[1],values[2]));
}

function queryLength(text,style,container) {
  if(text.includes('var('))text=resolveVariables(text,queryContext().custom(container)??EMPTY_MAP);
  if(style.writingMode!=='horizontal-tb'&&/v[ib]\b/i.test(text))
    text=text.replace(/v([ib])\b/gi,(_,axis)=>axis.toLowerCase()==='i'?'vh':'vw');
  if(!/cq/i.test(text))return computedLength(text,style);
  // Relative units inside the query refer to the queried container's
  // ancestors. Restore the declaration's own context even on a parse error.
  const {subject,pseudo}=environment;
  environment.subject=container;environment.pseudo=false;
  try{return computedLength(text,style)}
  finally{environment.subject=subject;environment.pseudo=pseudo}
}
function queryContext() {
  return environment.queries??=environment.engine.containerContext(environment);
}

export function computedLength(value, font, allowPercentage = false, lineHeightFont = font) {
  if (value === "0px" || value === "0") return 0;
  if (allowPercentage) {
    if (value === "0%") return ZERO_PERCENT_LENGTH;
    if (value === "100%") return FULL_PERCENT_LENGTH;
  }
  const text = String(value).trim();
  if (allowPercentage) {
    const percentage = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(text);
    if (percentage) return Object.freeze({ unit: "%", value: Number(percentage[1]) });
  }
  const absolute = pixelLength(text);
  if (Number.isFinite(absolute)) return absolute;
  if (/^calc\(/i.test(text)) {
    const sum = calcLength(text, font, lineHeightFont);
    if (!sum || !(sum.percent === 0 || allowPercentage)) return NaN;
    // Pure percentage calculations keep their basis even when they cancel
    // to zero. Mixed length-percentage expressions retain the length term.
    if(allowPercentage&&sum.percentOnly)
      return sum.percent===0?ZERO_PERCENT_LENGTH:Object.freeze({unit:'%',value:sum.percent});
    return sum.percent === 0 && (!allowPercentage||!sum.hasPercentage) ? sum.px
      : Object.freeze({ unit: "math", kind: "calc", px: sum.px, percent: sum.percent });
  }
  const math = /^(clamp|min|max)\((.*)\)$/i.exec(text);
  if (math) {
    const kind = math[1].toLowerCase();
    const values = splitTopLevel(math[2], ",").map((part) => computedLength(part, font, allowPercentage, lineHeightFont));
    if (!values.length || values.some((part) => !Number.isFinite(part) && !(part?.unit))) return NaN;
    // Percentages inside math functions resolve at layout time.
    if (values.some((part) => part?.unit)) {
      return (kind === "clamp" && values.length !== 3)
        ? NaN
        : Object.freeze({ unit: "math", kind, values: Object.freeze(values) });
    }
    if (kind === "min") return Math.min(...values);
    if (kind === "max") return Math.max(...values);
    return values.length === 3 ? Math.max(values[0], Math.min(values[1], values[2])) : NaN;
  }
  const relative = /^([+-]?(?:\d+\.?\d*|\.\d+))(r?(?:em|ex|ch|cap|ic|lh)|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|pt|pc|in|cm|mm|q)$/i.exec(text);
  if (!relative) return NaN;
  let unit = relative[2].toLowerCase();
  if (unit.startsWith('r') && unit!=='rem' && unit!=='rlh') {
    font=environment.rootLineHeightStyle??INITIAL;
    unit=unit.slice(1);
  }
  if (unit === 'lh' || unit === 'rlh') return Number(relative[1])
    * computedLineHeight(unit === 'lh' ? lineHeightFont : environment.rootLineHeightStyle ?? INITIAL);
  if (/^(?:[sld]?v|cq)/.test(unit)) {
    // A headless viewport has no retractable browser UI: small, large and
    // dynamic viewport sizes coincide. Inline/block follow horizontal writing.
    // Query units resolve each axis independently, falling back to the
    // small viewport when no eligible ancestor provides that axis.
    const axis = unit.replace(/^(?:[sld]?v|cq)/, "");
    if(unit.startsWith('cq')&&environment.subject)
      return Number(relative[1])*queryContext().unit(environment.subject,axis,environment.pseudo,font)/100;
    const {viewportWidth:width,viewportHeight:height} = environment;
    const size = axis === "w" || axis === "i" ? width : axis === "h" || axis === "b" ? height
      : axis === "min" ? Math.min(width,height) : Math.max(width,height);
    return Number(relative[1]) * size / 100;
  }
  const emSize = typeof font === "object" ? font.fontSize : font;
  // CSS Values 4 §6.1.1: ch is the advance of U+0030 in the used font.
  // The spec's 0.5em fallback applies when no font measurement is available.
  let characterWidth = unit==='ic'?emSize:emSize/2, xHeight = unit==='cap'?emSize*.7:emSize/2;
  // CSS Values 4 §6.1.1: ex is the used font's x-height, the ink of "x" above its baseline.
  if ((unit === "ex" || unit === "cap") && environment.inkMetrics) {
    const ink = environment.inkMetrics(unit==="cap"?"H":"x", {
      fontSize: emSize, fontFamily: font?.fontFamily ?? INITIAL.fontFamily,
      fontWeight: font?.fontWeight ?? INITIAL.fontWeight,
      fontStyle: font?.fontStyle ?? INITIAL.fontStyle,
      fontStretch: font?.fontStretch ?? INITIAL.fontStretch,
    });
    if (Number.isFinite(ink?.ascent) && ink.ascent > 0) xHeight = ink.ascent;
  }
  if ((unit === "ch" || unit === "ic") && environment.measureText) {
    // The style is still being built; do not give a mutable style identity
    // to the renderer's immutable-style font-key cache.
    const measured = environment.measureText(unit==="ic"?"水":"0", {
      fontSize: emSize, fontFamily: font?.fontFamily ?? INITIAL.fontFamily,
      fontWeight: font?.fontWeight ?? INITIAL.fontWeight,
      fontStyle: font?.fontStyle ?? INITIAL.fontStyle,
      fontStretch: font?.fontStretch ?? INITIAL.fontStretch,
    });
    if (Number.isFinite(measured) && measured >= 0) characterWidth = measured;
  }
  // ex without a measured x-height is 0.5em (CSS Values 4 §6.1.1), as ch is.
  // The rest are absolute (CSS Values 4 §6.2): 1in = 96px = 72pt = 6pc = 2.54cm = 25.4mm = 101.6Q.
  const scale = unit === "rem" ? environment.rootFontSize
    : unit === "em" ? emSize
      : unit === "ex" || unit === "cap" ? xHeight
        : unit === "ch" || unit === "ic" ? characterWidth
          : { pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 }[unit];
  return Number(relative[1]) * scale;
}

/**
 * calc() (CSS Values 4 §10) as { px, percent }: sums and differences of
 * lengths and percentages, multiplied or divided by numbers, with nested
 * parentheses and calc(). Percentages resolve at layout time. Returns null
 * for anything else (such as min() of a percentage inside calc()).
 */
function calcLength(text, emSize, lineHeightFont = emSize) {
  const tokens = String(text).match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|[a-z]+)?|[a-z-]+\(|[(),*/+-]/gi);
  if (!tokens || tokens.join("").replace(/\s+/g, "") !== String(text).replace(/\s+/g, "")) return null;
  let index=0,hasLength=false,hasPercentage=false;
  // Values are { px, percent } (a length) or { number }.
  const isNumber = (value) => value && "number" in value;
  function primary() {
    const token = tokens[index++];
    if (token === undefined) return null;
    if (token === "(" || /^calc\($/i.test(token)) {
      const value = sum();
      return tokens[index++] === ")" ? value : null;
    }
    if (/^(?:min|max|clamp|sign)\($/i.test(token)) {
      // A numeric multiplier need not contribute a length term to the sum.
      const scalar = /^sign\($/i.test(token);
      if (!scalar) hasLength=true;
      let depth = 1;
      const start = index;
      while (index < tokens.length && depth) {
        if (tokens[index].endsWith("(")) depth++;
        else if (tokens[index] === ")") depth--;
        index++;
      }
      const expression = token+tokens.slice(start,index).join(' ');
      if (scalar) {
        const number = calculatedNumber(expression,emSize);
        return Number.isFinite(number) ? {number} : null;
      }
      const value = computedLength(expression, emSize, false, lineHeightFont);
      return Number.isFinite(value) ? { px: value, percent: 0 } : null;
    }
    // A leading sign on a token is only a sign when it follows an operator.
    const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]+)?$/i.exec(token);
    if (!match) return null;
    const number = Number(match[1]);
    if (!match[2]) return { number };
    if (match[2] === "%") {hasPercentage=true;return { px: 0, percent: number };}
    hasLength=true;
    const px = computedLength(token, emSize, false, lineHeightFont);
    return Number.isFinite(px) ? { px, percent: 0 } : null;
  }
  function product() {
    let value = primary();
    while (value && (tokens[index] === "*" || tokens[index] === "/")) {
      const operator = tokens[index++];
      const right = primary();
      if (!right) return null;
      if (operator === "/") {
        if (!isNumber(right) || right.number === 0) return null;
        value = isNumber(value) ? { number: value.number / right.number } : { px: value.px / right.number, percent: value.percent / right.number };
      } else if (isNumber(value) && isNumber(right)) {
        value = { number: value.number * right.number };
      } else if (isNumber(value) || isNumber(right)) {
        const [length, factor] = isNumber(value) ? [right, value.number] : [value, right.number];
        value = { px: length.px * factor, percent: length.percent * factor };
      } else {
        return null;
      }
    }
    return value;
  }
  function sum() {
    let value = product();
    // "a -b" tokenizes as a signed number: treat a signed token after a value as an operator.
    while (value && index < tokens.length && tokens[index] !== ")") {
      let operator = tokens[index];
      if (operator === "+" || operator === "-") {
        index++;
      } else if (/^[+-]/.test(operator)) {
        operator = operator[0];
        tokens[index] = tokens[index].slice(1);
      } else {
        return null;
      }
      const right = product();
      if (!right || isNumber(right) !== isNumber(value)) return null;
      const sign = operator === "-" ? -1 : 1;
      value = isNumber(value)
        ? { number: value.number + sign * right.number }
        : { px: value.px + sign * right.px, percent: value.percent + sign * right.percent };
    }
    return value;
  }
  const value = sum();
  if (!value || index !== tokens.length || isNumber(value)) return null;
  if(!hasLength)value.percentOnly=true;
  else if(hasPercentage)value.hasPercentage=true;
  return value;
}

/**
 * Intrinsic field sizes use cols and rows for textareas and size for text
 * inputs. Overflowing text scrolls inside the control.
 */
function applyControlSize(element, control, values) {
  const attribute = (name, fallback) => {
    const number = Number.parseInt(element.getAttribute(name) ?? "", 10);
    return number > 0 ? number : fallback;
  };
  const character = control==='textarea' && values.width==='auto' && environment.measureText
    ? computedLength('1ch',values) : values.fontSize * (control === "textarea" ? 0.6 : 0.55);
  const lineHeight = values.lineHeight ?? values.fontSize * 1.2;
  const extraWidth = values.padding[1] + values.padding[3] + values.borderWidths[1] + values.borderWidths[3];
  const extraHeight = values.padding[0] + values.padding[2] + values.borderWidths[0] + values.borderWidths[2];
  const borderBox = values.boxSizing === "border-box";
  if (values.width === "auto") {
    const content = attribute(control === "textarea" ? "cols" : "size", control === "textarea" ? 20 : 20) * character;
    values.width = borderBox ? content + extraWidth : content;
  }
  if (control === "text" && values.height==="auto" && values.minHeight==="auto") values.minHeight=lineHeight+(borderBox?extraHeight:0);
  if (control === "textarea" && values.height === "auto") {
    const content = attribute("rows", 2) * lineHeight;
    values.height = borderBox ? content + extraHeight : content;
  }
}

/**
 * Parses a <track-list> into [{ min, max }] and { repeat, tracks } entries.
 * Breadths are px numbers, percentage/math objects resolved at layout time,
 * keywords, { fr }, or { fitContent }. Line names are retained at the boundary before or after each track.
 */
function parseTrackList(value, fontSize) {
  const entries = [];
  const names = [];
  const components = parseCSSComponentValues(value);
  if (!components) return null;
  for (const component of components.tokens) {
    if (component.kind === "block" && component.bracket === "[") {
      if (component.args.some(name => name.kind !== 'ident')) return null;
      if (component.args.length) (names[entries.length] ??= []).push(...component.args.map(name => name.source));
      continue;
    }
    const token = component.source ?? (component.value != null ? component.value + (component.unit ?? "") : null);
    if (!token) return null;
    const repeat = /^repeat\((.*)\)$/i.exec(token);
    if (repeat) {
      const [countText, trackText] = splitTopLevel(repeat[1], ",");
      const tracks = trackText ? parseTrackList(trackText, fontSize) : null;
      if (!tracks?.length || tracks.some((entry) => entry.repeat)) return null;
      let count = countText;
      if (!["auto-fill", "auto-fit"].includes(countText)) {
        const value = gridNumericValue(component.args[0], unit => computedNumericLength(unit, fontSize));
        if (component.args[1]?.kind !== ',' || !value || Object.values(value.type).some(Boolean) || !Number.isFinite(value.value)) return null;
        count = Math.min(10000, component.args[0].kind === 'function' ? Math.max(1, Math.round(value.value)) : Number(countText));
      }
      if (typeof count === "number" && !(Number.isInteger(count) && count > 0)) return null;
      entries.push(Object.freeze({ repeat: count, tracks: Object.freeze(tracks) }));
      continue;
    }
    const track = parseTrackSize(token, fontSize);
    if (!track) return null;
    entries.push(track);
  }
  if (names.length) entries.lineNames = names;
  return entries.length ? Object.freeze(entries) : null;
}

function parseTrackSize(token, fontSize) {
  const minmax = /^minmax\((.*)\)$/i.exec(token);
  if (minmax) {
    const [min, max] = splitTopLevel(minmax[1], ",").map((part) => parseBreadth(part, fontSize));
    return min != null && max != null && !min.fr ? Object.freeze({ min, max }) : null;
  }
  const fit = /^fit-content\((.*)\)$/i.exec(token);
  if (fit) {
    const argument=fit[1].trim();
    if(argument.startsWith('-')&&parseFloat(argument)<0)return null;
    const limit=computedSizingValue(argument,part=>computedLength(part,fontSize,true));
    return isLength(limit) ? Object.freeze({ min: "auto", max: Object.freeze({ fitContent: limit }) }) : null;
  }
  const breadth = parseBreadth(token, fontSize);
  if (breadth == null) return null;
  return Object.freeze({ min: breadth.fr!=null ? "auto" : breadth, max: breadth });
}

function parseBreadth(token, fontSize) {
  if (["auto", "min-content", "max-content"].includes(token)) return token;
  const fr = /^(\d+\.?\d*|\.\d+)fr$/.exec(token);
  if (fr) return Object.freeze({ fr: Number(fr[1]) });
  if(token.startsWith('-')&&parseFloat(token)<0)return null;
  const length = computedSizingValue(token,part=>computedLength(part,fontSize,true));
  return isLength(length) ? length : null;
}

function calculatedNumber(value,style) {
  const tokens=parseCSSComponentValues(value)?.tokens;
  if(tokens?.length!==1)return NaN;
  const n=gridNumericValue(tokens[0],unit=>computedNumericLength(unit,style));
  return n&&!Object.values(n.type).some(Boolean)?n.value:NaN;
}

function computedBoxSize(value,style) {
  if (value === '-webkit-fill-available') return 'stretch';
  if (value === 'auto' || value === 'none' || value === 'stretch' ||
      value === 'min-content' || value === 'max-content' || value === 'fit-content') return value;
  const fit = value.startsWith('fit-content(');
  const length = computedSizingValue(fit ? value.slice(12,-1) : value, part=>computedLength(part,style,true));
  if (isLength(length)) return fit ? {unit:'fit-content',limit:length} : length;
}

function isLength(value) {
  return (Number.isFinite(value) && value >= 0) || (value && typeof value === "object" && ["%", "math"].includes(value.unit));
}


const BORDER_STYLES = new Set(["none", "hidden", "solid", "dashed", "dotted", "double", "groove", "ridge", "inset", "outset"]);

/** Returns a px width, or null when the token is not a <line-width>. */
function borderWidth(token, fontSize) {
  return computedBorderWidth(token, value => computedLength(value, fontSize));
}

/** Returns an rgba color, null for currentColor, or undefined when invalid. */
function borderColor(token,scheme) {
  if (token.toLowerCase() === "currentcolor") return null;
  return colorForRendering(token,undefined,scheme) ?? undefined;
}

function parseBorderShorthand(value, style) {
  const border = { width: 3, style: "none", color: null };
  for (const token of splitTopLevel(value, " ").filter(Boolean)) {
    if (BORDER_STYLES.has(token)) border.style = token;
    else if (borderWidth(token, style) != null) border.width = borderWidth(token, style);
    else {
      const color=borderColor(token,style.colorScheme);
      if (color===undefined) return null;
      border.color=color;
    }
  }
  return border;
}

function flexBasis(value, fontSize) {
  if (["auto", "content"].includes(value)) return value;
  const parsed=normalizeSizingValue('flex-basis',value,false);
  return parsed==null?null:computedBoxSize(parsed,fontSize)??null;
}

function highlightColor(declaration,custom,style,inherited,initial) {
  if (!declaration) return inherited;
  let value=resolveVariables(declaration.value,custom);
  if (declaration.pendingBorder) value=pendingShorthandValue(declaration,value,null);
  if (!value || /^(?:inherit|unset|revert(?:-layer)?)$/i.test(value)) return inherited;
  if (/^initial$/i.test(value)) return initial;
  // A color-mix() can contain currentColor as well. Keep that dependency
  // through highlight inheritance instead of freezing the ancestor's ink.
  if (/\bcurrentcolor\b/i.test(value)) return value;
  return resolvedColor(value,style.colorScheme,style.color) ?? inherited;
}

function usedHighlightColor(value,style,ink) {
  if (/^currentcolor$/i.test(value)) return ink;
  return /^rgba\(/.test(value) ? value : resolvedColor(value,style.colorScheme,ink)??ink;
}

const highlightTextFields = new Map([
  ['text-shadow','textShadow'], ['text-decoration-line','textDecorationLine'],
  ['text-decoration-style','textDecorationStyle'], ['text-decoration-color','textDecorationColor'],
  ['text-decoration-thickness','textDecorationThickness'],
]);
function highlightTextStyle(declarations,custom,style,inherited) {
  if (!declarations.size) return inherited;
  let patch,computed;
  for (const [name,field] of highlightTextFields) {
    const declaration=declarations.get(name);
    if (!declaration || /^(?:inherit|unset)$/i.test(declaration.value)) continue;
    // Relative lengths resolve using the originating element's metrics.
    // Descendants inherit the computed result, even for non-inherited fields.
    computed??={...style};
    applyDeclaration(computed,declaration,custom,style);
    (patch??={...inherited})[field]=computed[field];
  }
  return patch??inherited;
}

function resolvedColor(value, scheme, currentColor) {
  const match = /^light-dark\((.*)\)$/is.exec(value.trim());
  if (match) {
    // Substitution can invalidate either alternative. Resolve the grammar
    // before choosing one, even when the invalid branch would not be used.
    if (!backgroundLonghandText('background-color',value,false)) return null;
    const choices = splitTopLevel(match[1], ",");
    if (choices.length !== 2) return null;
    return resolvedColor(choices[scheme === "dark" ? 1 : 0], scheme, currentColor);
  }
  const color = colorForRendering(value, currentColor, scheme);
  return /^rgba\(/.test(color ?? "") ? color : null;
}

/** A style sheet with each relative url() made absolute against the sheet's own URL. */
export function absolutizeStyleSheetUrls(text, base) {
  return text.replace(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi, (whole, quote, url) => {
    if (!url || /^(?:[a-z][a-z\d+.-]*:|#)/i.test(url)) return whole;
    try {
      return `url(${quote}${new URL(url, base).href}${quote})`;
    } catch {
      return whole;
    }
  });
}

function splitTopLevel(source, separator) {
  if (separator !== " " && !source.includes(separator)) return [source.trim()];
  const parts = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\") index++;
      else if (character === quote) quote = "";
    } else if (character === "\\") index++;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(") depth++;
    else if (character === ")") depth--;
    else if ((character === separator || separator === " " && /\s/.test(character)) && depth === 0) {
      parts.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(source.slice(start).trim());
  return parts;
}

function boxLengths(value, allowNegative, emSize, allowAuto, allowPercentage = false) {
  const parts = splitTopLevel(value.trim(), " ").filter(Boolean).map((part) =>
    allowAuto && part === "auto" ? "auto" : computedLength(part, emSize, allowPercentage));
  if (parts.length < 1 || parts.length > 4 || parts.some((part) =>
    part !== "auto" && !(allowPercentage && isLength(part) && typeof part === "object"
      && (allowNegative || !isPercentage(part) || part.value >= 0)) && (!Number.isFinite(part) || (!allowNegative && part < 0)))) return null;
  const [top, right = top, bottom = top, left = right] = parts.length === 3
    ? [parts[0], parts[1], parts[2], parts[1]]
    : parts.length === 2
      ? [parts[0], parts[1], parts[0], parts[1]]
      : parts;
  return [top, right, bottom, left];
}

function isPercentage(value) {
  return value && typeof value === "object" && value.unit === "%";
}

function gradientFallbackColor(value) {
  const candidates = String(value).match(/#[\da-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi) ?? [];
  for (const candidate of candidates) {
    const color = colorForRendering(candidate);
    if (color) return color;
  }
  return null;
}

function splitDeclarations(source) {
  const parts = [];
  let quote = "";
  let depth = 0;
  let start = 0;
  for (let index = 0; index <= source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\") index++;
      else if (character === quote) quote = "";
    } else if (character === "\\" && index+1<source.length) index++;
    else if (character === '"' || character === "'") quote = character;
    else if (character === "(") depth++;
    else if (character === ")") depth = Math.max(0, depth - 1);
    else if ((character === ";" || index === source.length) && depth === 0) {
      parts.push(source.slice(start, index));
      start = index + 1;
    }
  }
  return parts;
}
