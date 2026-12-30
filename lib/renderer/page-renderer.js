import {imageChoices} from '../style/image-functions.js';
import {backgroundLayers} from '../paint/gradient.js';
import {sourceOffset,runOffset} from '../layout/text-offsets.js';
import {textIndexAt,runGeometry} from './shaped-text.js';
import {rangeRects,textRects} from './range-geometry.js';
import {updatePointerState, keyboardModality, fragmentElement, rememberFragmentTarget,
  changeFragmentTarget} from '../happy-dom/interaction-state.js';
import {isAttachment} from '../network/content-disposition.js';
import {createAccessibility,announcementFor} from './accessibility.js';
import {activationLink,linkHref,linkTarget} from './link-activation.js';
import {isContentEditable} from './editable-state.js';
import {selectTextUnit,wordAt} from './document-selection.js';
import {editContent, queryEditCommand} from './content-editing.js';
import {focusGroupInput, groupTabStops} from './focus-group.js';
import {metaReferrerPolicy, finishMetaReferrers} from '../happy-dom/meta-referrer.js';
import {declarativeRefresh} from './declarative-refresh.js';
import {referrerPolicy, responseReferrerPolicy, defaultReferrerPolicy} from '../network/referrer-policy.js';
import {visiblePaint} from './paint-timing.js';
import {upgradeInsecureURL} from '../network/mixed-content.js';
import {initialImagePolicy,initialUpgradePolicy,moduleScriptPolicy} from './script-policy.js';
import {hasHeaderPolicy,responseContentPolicies,responseSandbox,combineSandbox} from '../header-policy.js';
import {canvasCaptureChanged} from './canvas-capture.js';
import {isMediaStream, selectedCanvasSource, selectedStreamVideo} from './media-stream.js';
import {isNativeBlob, readBlobResource} from './blob.js';
import {matchesIntegrity} from '../network/integrity.js';
import {displayDocument} from '../document-types.js';
import {mountPdfViewer} from '../pdf/viewer.js';
import {firstStrongDirection, hasAutoDirection, documentUsesAutoDirection} from '../happy-dom/directionality.js';
import {legacyMultipart} from './legacy-multipart.js';
import {submitBehaviorOf} from '../happy-dom/element-behavior-state.js';
import {hidesDetailsContent, observeDetailsActivation, toggleDisclosure} from '../happy-dom/details-activation.js';
import {encodeLegacy,formUrlEncode,outputEncoding,parseDocumentURL} from '../legacy-encoding.js';
import {decodeHTML} from '../html-encoding.js';
import {createDetachedDocument,documentEncoding,setDocumentEncoding} from './document-constructor.js';
import {setInheritedBase,parserBaseURL} from '../happy-dom/document-base.js';
import {glSubmission,waitForGLWrites} from './webgl/worker-context.js';
import {frameAllow} from './feature-policy.js';
import {activeModal,pushModal,popModal,lastOpenDialog} from './modal-dialogs.js';
import {topLayerFocusTarget} from './focus-delegation.js';
import {invokeButtonCommand} from '../happy-dom/button-commands.js';
import {isInert} from '../happy-dom/inert.js';
import {filterMatrix} from '../style/color-filter.js';
import {setSvgImageTextRenderer} from './svg-image.js';
// qml handle begin: optional AnimatedImage controls
import {attachQmlImageAnimation} from '../qml/image-animation.js';
// qml handle end

import {imageOwner} from './animated-image.js';
import { svgShapeGeometry, multiply as multiplySvgMatrix } from '../render-tree/svg.js';
import {svgTextQuery,svgLocalBounds,svgCoordinateMatrix,svgElementsAt,svgShapeQuery} from './svg-geometry.js';
import { multiplyTransform } from '../style/transform.js';
import { viewportMatrix } from '../render-tree/svg-viewport.js';
import {pathMetric} from './svg-path-metrics.js';
import { paintSvg, SvgPathCache } from './svg-painter.js';
import { WeakElementSet } from './weak-element-set.js';
import {activeElement as activeElementSymbol, tagName as tagNameSymbol} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {fixRenderedFocus} from '../happy-dom/focus-fixup.js';
import {registerBundledFonts} from './bundled-fonts.js';
import {formFileName} from './form-data.js';
import {constructFormEntries} from '../happy-dom/form-data-entries.js';
import { actuallyDisabled, supportsDisabled } from '../happy-dom/form-disabled.js';
import {focusFrameContainer} from '../happy-dom/frame-focus.js';
import { fixDisabledFocus, sequentialFocusStart, observeFocusChange } from '../happy-dom/form-disabled-interaction.js';
import {sheetText, sheetDisabled, adoptedSheetTexts, discardStyleSheet} from './stylesheet-state.js';
import {mediaFileTypeSupported} from "../media/codec-support.js";
import { timeVideoDecoder } from "../media/mp4-frame-times.js";
import {createCSSAnimations} from './css-animations.js';
import { CanvasComposer } from "../paint/direct-canvas.ts";
import { opaquePixelRows, paintedRasterRows, makeRasterSurface, copyRasterSurfacePixels } from "./raster-surface.js";
import {applySelectedFiles,chooseInputFiles} from './file-input.js';
import {inverseTransformPoint,transformRect} from '../paint/display-list.js';
import { HTMLDrag, isDraggable } from './html-drag.js';
import {hideDocumentNonces} from '../happy-dom/element-nonce.js';
import { isIdlePriorityEnabled, runPriorityIdleCallbacks } from './idle-callbacks.js';
/**
 * The page pipeline of one renderer: parse, style, layout, display list and
 * CanvasKit raster, plus the page-side input helpers (scrolling, hit testing,
 * hints). It never touches the network: subresources come through the
 * injected `fetchResource`, which the renderer process forwards to the
 * controller over IPC. Navigation and history belong to the controller;
 * pages ask for navigation through `requestNavigation`.
 *
 * Page scripts run through `page-realm.js` once `setScripting()` enables a
 * mode. DOM changes made by scripts only mark the page dirty; style, layout
 * and raster run when something reads them (hit testing, geometry APIs) or
 * at the next rendering opportunity, which is throttled to the cost of a
 * relayout so timers and animations cannot keep the thread busy.
 *
 * Raster output goes to the compositor (`onFrame`) as tiles: the viewport
 * first, then, when idle, a taller tile around it so the compositor can
 * scroll without waiting for this thread.
 *
 * Documents load in stages: when subresources exceed the preview budget,
 * a preview styled only by the user-agent defaults and
 * inline <style> is shown and scrollable, then the styled page replaces it,
 * then scripts run. `loadDocument` resolves at the first paint; `whenLoaded`
 * after the load event.
 */
import {inputRange,isTextInput, moveInputSelection, inputClipboard, selectInput, constrainInputText} from './text-input.js';
import {radioGroup,formOwner} from '../happy-dom/radio-groups.js';
import {commitTextChange,editorValue,setUserEditedValue} from '../happy-dom/text-control-edit-state.js';
import {inputActions} from './input-actions.js';
import {imageCoordinates} from '../happy-dom/form-data-entries.js';
import {inputPresentation, inputOwner, inputCaretNode, inputSelectionStyleChanged, defaultSelectionColors} from './text-input-paint.js';
import {prepareGraphics} from "./graphics-assets.js";
import { setCanvasKit, canvasResource, presentedCanvasResource, observeDocumentCanvases } from "./canvas-2d.js";
import { createCanvasTextRenderer, parseCanvasFont } from "./canvas-text.js";
import { DESKTOP_USER_AGENT } from "../user-agent.js";
import { DocumentCookies } from "./document-cookies.js";

// qml handle begin: optional software shader canvas bridge
import {paintQmlCanvas} from './canvas-2d.js';
import {createShaderRenderer} from '../qml/shader/renderer.js';
// qml handle end

// qml handle begin: optional document frontend
import {createQmlMediaController} from '../qml/media-renderer.js';
import {INTERFACES as qmlBindings} from "./bindings.js";
import { enableQmlDomImages, hasQmlDomImages, captureQmlDomImage, filterQmlTextureSources, qmlTextureVisibilityChanged } from "../qml/canvas-dom.js";
import {loadQmlFonts} from '../qml/fonts.js';
import {createQmlHost} from "../qml/host.js";
import { loadQmlDocument } from "../qml/document.js";
import { isQmlDocument } from "../qml/format.js";
// qml handle end

import { parseHTMLDocument } from "../happy-dom/parser.js";
import {parseActiveXMLDocument} from './xhtml-document.js';
import {isXMLMimeType} from './xhr-document.js';
import {decodeXHRResponse,xhrResponseMetadata,xhrResponseEncoding} from './xhr-response.js';
import { observeFrameDisconnect, pendingFrameInsertions, frameSourceRevision, closeDocumentWindow } from "../happy-dom/frame-lifecycle.js";
import { LayoutEngine, tableCellGrid, htmlContainingBlock, resolveLength, reversedOverflowAxis, textSpacing } from "../layout/text-layout.js";
import { ScrollViewport } from "../layout/scroll-viewport.js";
import {snapArea,snapPoint,snapPort,snapPosition,snapContainer,revealPosition} from './scroll-snap.js';
import {scrollAnchorAdjustments} from './scroll-anchoring.js';
import {rememberIntrinsicSizes} from '../layout/size-containment.js';
import { blocksScrollChain } from '../style/scroll-values.js';
import { elementsAtPoint, elementAtPoint, elementBounds, elementBox, elementClientBox, inlineClientFragments, imageResourceChange, localBoxHit, hitTest, interactiveRegions, renderNodeAtPoint, intersectionVisibility } from "../input/hit-test.js";
import {hasAutoSizes,imageSource,imageSelection,isSvgImageElement,setImageEnvironment} from './responsive-images.js';
import { beginImageLoad, finishImageLoad, queueImageSelection, currentImageState } from "./image-loading.js";
import {createEmbeddedContent,embeddedElement,frameElement} from './embedded-content.js';
import { AvailableImages, createImageResourceLoader, imageCrossOrigin } from "./image-resources.js";
import { createResourceElements, documentTagSnapshots, queryResourceElements } from "./resource-elements.js";
import {fetchPriority} from "./fetch-priority.js";
import {composedParentElement, composedContains, retargetShadowNode, shadowRootFor} from '../happy-dom/shadow-tree.js';
import {boundedShadowMutations} from './shadow-invalidation.js';
import { DocumentFonts } from "./font-loading.js";
import { createPointerInput } from "./pointer-move.js";
import { createScrollEvents } from "./scroll-events.js";
import {accessKeyTarget} from './access-keys.js';
import {isFocusableTarget} from './focus-target.js';
import { focusNavigation } from "./focus-navigation.js";
import { delegatedFocusTarget } from "./focus-delegation.js";
import { keyboardInput } from "./keyboard-input.js";
import {selectInput as selectActions} from './select-input.js';
import { playbackEvent } from "./media-playback-events.js";
import { createPlaybackTicks } from "./media-playback-ticks.js";
import { repaintLayout } from "../layout/repaint.js";
import { RenderTreeBuilder, renderTreeText, sameLayoutInput, enclosingMathToken } from "../render-tree/index.js";
import { absolutizeStyleSheetUrls, extractFontFaces, matchSelectors, createViewportMediaMatcher, StyleEngine, topmostConnected } from "../style/computed-style.js";
import { selectorClassEntry } from "../happy-dom/selector-class-adapter.js";
import { compileSelector, matchesCompiled } from "../happy-dom/selector-matcher.js";
import {asciiLower,inQuirksMode} from '../happy-dom/document-mode.js';
import { collectDescendantInvalidations, elementFeatures, foldSelectorFeatures, mergeDescendantTargets, queueDescendantInvalidation, observedSheetAttributes, sheetTraits } from "../style/selector-traits.js";
import { buildDisplayList, refreshGroupOpacity, refreshImageSnapshots, scrollExtentFor, nonScrollingSize, unscrolledBoxTransforms, sameVisiblePaint, snapshotVideoFrames, staticVideoFrame, visibleItems } from "../paint/display-list.js";
import { backgroundBytes, rawFrame, captureViewport, cropViewport, encodeImageBase64 } from "../paint/frame.js";
import { FrameCaptureCache } from "../paint/frame-cache.js";
import { RasterReadback } from "../paint/raster-readback.js";
import { displayListDamage } from "../paint/paint-damage.js";
import { rasterVideoMask, videoMaskBounds, videoMaskItems, videoLayerGeometry } from "./video-mask.js";
import { compositeVideoPixels } from "./video-presentation.js";
import { insetRadii, roundedRect } from "../paint/rounded-rect.js";
import {canvasColor,createParagraphFactory} from './paragraphs.js';
import { CLASSIC_SCRIPT_TYPES, mediaElementMuted, createPageRealm, isScriptElement } from "./page-realm.js";
import { acceptsModuleType } from "./module-graph.js";
import { ModulePreparationCache } from "./module-preparation-cache.js";
import { originOf } from "./messaging.js";
import { MOBILE_USER_AGENT } from "./flags.js";
import { formatHint } from "../../vendor/wasmpeg/src/js/formats.js";
import { containerFormat } from "./media-source.js";
import { applyPcmGain, floatToS16, splitSamples } from "../audio/pcm.js";
import { advanceAudio } from "../media/position-audio.js";
import { styleCue } from "./text-tracks.js";
import {createMediaLoading} from './media-loading.js';
import { createMediaSelection, isMediaCandidate, mediaStartTime } from "./media-selection.js";
import { createVideoQualityCounters, decodedVideoFrame, droppedVideoFrames, readVideoQuality } from "../media/video-quality.js";
import { seekVideoKeyframe } from "../media/video-keyframe.js";
import { PianoMixer } from "../audio/piano.js";
import { handlePianoInput } from "./piano-input.js";
import { engineGlobal } from "./engine-globals.js";

// Captured at load: in host mode page scripts share this global object.
const NativeFormBody=globalThis.FormData, NativeFormResponse=globalThis.Response;
const appendFormBody=NativeFormBody.prototype.append;
const hostPerformance = globalThis.performance;
const hostQueueMicrotask = globalThis.queueMicrotask;
const hostSetTimeout = globalThis.setTimeout;
const hostClearTimeout = globalThis.clearTimeout;
const hostSetImmediate = globalThis.setImmediate;
const hostClearImmediate = globalThis.clearImmediate;
const hostSetInterval = globalThis.setInterval;
const hostClearInterval = globalThis.clearInterval;

/** Base wait for blocking stylesheets before showing an unstyled preview. */
export const PREVIEW_DELAY_MS = 300;
const MAX_COMPILED_COMPOUNDS = 10_000;

// Media controls: the bar's height over video, and where its parts sit.
const MEDIA_BAR_HEIGHT = 24;
// url(...) in a computed background-image.
const CSS_URL = /url\(\s*(["']?)(.*?)\1\s*\)/gis;
// Decoded audio already sent, kept so pause/resume continues exactly without decoding again.
const AUDIO_HISTORY_SECONDS = 3;
// After a stall, playing resumes once this much more media has arrived (or
// the wait gives up): resuming on the first bytes stalls again at once on a
// slow network.
const RESUME_BUFFER_SECONDS = 2;
const RESUME_BUFFER_MAX_WAIT_MS = 6000;
const RESUME_BUFFER_IDLE_MS = 400;
// element → MediaSource, and the reverse. One renderer owns one page pipeline.
const elementSources = new WeakMap();
const sourceElements = new WeakMap();
// srcObject is independent of the src attribute and takes precedence over it.
const elementSourceObjects = new WeakMap();
const currentMediaURLs = new WeakMap();

/**
 * A frame's window as other frames of the page reach it (messaging.js): its
 * place among the frames, its document's origin, and delivery of messages to
 * the realm of whatever document it shows. The page renderer showing the
 * frame attaches itself; until then the frame shows nothing to post to.
 */
export function windowHandle(parent = null, name = "", container = null) {
  let target = null;
  // The browsing context name (window.name); it outlives navigations.
  let contextName = String(name);
  const handle = {
    name: () => contextName,
    setName(value) {
      contextName = String(value);
    },
    parent: () => parent??target?.context?.parent()??null,
    opener: () => target?.context?.opener()??null,
    disown: () => target?.context?.disown(),
    close: () => target?.context?.close(),
    container: () => container,
    top: () => handle.parent()?.top()??handle,
    origin: () => target?.origin() ?? "null",
    url: () => target?.url?.() ?? "about:blank",
    post: (message) => target?.post(message),
    closed: () => target?.closed() ?? false,
    children: () => target?.children() ?? [],
    global: () => target?.global() ?? null,
    document: () => target?.document() ?? null,
    focusDirection: (id, root) => target?.focusDirection?.(id, root),
    permissionsPolicy: () => target?.permissionsPolicy?.() ?? '',
    inheritedFeature: feature => target?.context?.inheritedFeature?.(feature) === true,
    attach(renderer) {
      target = renderer;
    },
  };
  return handle;
}

/**
 * CanvasKit and the bundled fonts, loaded once per process: a page and the
 * documents of its iframes draw with the same CanvasKit instance (images
 * cannot move between instances), and the files are read before the
 * renderer's sandbox closes.
 */
let graphics = null;
// The same, once loaded: an embedding page makes its iframes' renderers with it synchronously.
let loadedGraphics = null;
export function loadGraphics(assets) {
  return graphics ??= (async () => {
    const [CanvasKit, bundled] = assets ?? await prepareGraphics();
    // Page <canvas> uses this same instance. Two CanvasKit instances cannot share images.
    setCanvasKit(CanvasKit);
    const fonts=registerBundledFonts(CanvasKit,bundled);
    const {genericFamilies,loadedFamilies,fontFamilies,fontCollection}=fonts;
    setSvgImageTextRenderer(CanvasKit, { paragraph(text, style) {
      const families = (style.fontFamily ?? ["sans-serif"]).map(name =>
        genericFamilies.get(name.toLowerCase()) ?? loadedFamilies.get(name.toLowerCase()) ?? name);
      const builder = CanvasKit.ParagraphBuilder.MakeFromFontCollection(new CanvasKit.ParagraphStyle({
        maxLines: 1, textStyle: {color: CanvasKit.parseColorString(style.color),
          fontFamilies: [...new Set([...families, ...fontFamilies])], fontSize: style.fontSize,
          fontStyle: {weight: style.fontWeight ?? 400, width: 5,
            slant: style.fontStyle === 'italic' ? CanvasKit.FontSlant.Italic : CanvasKit.FontSlant.Upright}},
      }), fontCollection);
      try { builder.addText(text); return builder.build(); } finally { builder.delete(); }
    }});
    return loadedGraphics=fonts;
  })();
}

/**
 * Horizontal layout of a media control bar `width` CSS pixels wide: the
 * play/pause mark takes the first 30, then "m:ss / m:ss" when there is room,
 * then the progress track that clicks seek.
 */
export function mediaBarLayout(width) {
  const timeWidth = width >= 200 ? 86 : 0;
  const trackStart = 30 + timeWidth;
  return { timeStart: 30, timeWidth, trackStart, trackEnd: Math.max(trackStart + 10, width - 12) };
}

export function formatMediaTime(seconds) {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest = String(whole % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/**
 * @param {{
 *   fetchResource(url: string, kind: "stylesheet" | "image" | "script" | "metadata" | "video"):
 *     Promise<{ ok: boolean, status: number, url: string, contentType: string, body: Uint8Array }>,
 *   requestNavigation?(url: string, downloadName?: string | null, fragmentFrom?: { x: number, y: number } | null): void,
 *   onHistoryState?(url: string, replace: boolean): void,
 *   requestDownload?(payload: { url: string, name: string, data: Uint8Array }): void,
 *   reportError?(message: string): void,
 *   pageFetch?(request: object): Promise<object>,
 *   webSockets?: { open(url, protocols, onEvent): number, send(id, data): void, close(id, code, reason): void } | null,
 *   audio?: { open(options, onEvent): number, write(id, data): void, finish(id): void, close(id): void } | null,
 *   setCookie?(value: string): void,
 *   consoleMessage?: ((level: string, text: string) => void) | null,
 *   trace?: ((text: string) => void) | null,
 *   onFrame?: ((frame: object) => void) | null,
 *   onLifecycle?: ((name: "DOMContentLoaded" | "load", generation: number) => void) | null,
 *   videoDecoder?: object | null,
 * }} options
 */
export async function createPageRenderer(options) {
  return buildPageRenderer(options, await loadGraphics());
}

/** createPageRenderer with the graphics already loaded. */
function buildPageRenderer({
  fetchResource: rawFetchResource,
  createIDBScope = null,
  sharedChannel = null, serviceChannel = null, contextChannel=null,
  webStorage = null,
  requestNavigation = () => {},
  onHistoryState = () => {},
  requestDownload = () => {},
  requestPdf = null,
  reportError = () => {},
  pageFetch = () => Promise.reject(new TypeError("network access is not available")),
  syncTransport = null,
  dialog = (type) => type === "confirm" ? false : type === "prompt" ? null : undefined,
  clipboardReadInput = () => clipboardRead(),
  clipboardWriteInput = text => clipboardWrite(text),
  clipboardRead = () => Promise.reject(Error("Clipboard unavailable")),
  clipboardWrite = () => Promise.reject(Error("Clipboard unavailable")),
  webSockets = null,
  audio = null,
  setCookie = () => {},
  documentCookies = new DocumentCookies(setCookie),
  transientState = {},
  inheritedCookieUrl = null,
  consoleMessage = null,
  onAnnouncement = null,
  trace = null,
  onFrame = null,
  onVideo = null,
  onLifecycle = null,
  videoDecoder = null,
  // Prepares a classic script on another thread: (source) => Promise<{ code, parsed, strict }>.
  rewriteScript = null,
  mobile = false,
  xrProvider = null, virtualMedia = false,
  verifyStyle = false,
  fullStyle = false,
  renderMinInterval = 16,
  // An iframe's document (see syncFrames): frames go to the embedding page,
  // which needs only the viewport, so nothing is painted ahead.
  embedded = false,
  ancestorVisibility = () => true,
  prepareStyleRead = null,
  initialViewport = null,
  allocateFramePixels = null,
  // This document's window handle, made by the embedding page (see windowHandle).
  frameWindow = null,
  cancelPendingNavigation = null,
  // An iframe's sandboxing flags for its current document (HTML §7.1.4.3): a Set of the
  // sandbox attribute's allow-* tokens when it is sandboxed, null when it is not.
  sandboxFlags: containerSandbox = () => null,
}, {
  CanvasKit, loadedFamilies, fontCollection, fontFamilies, sansSerifFamily, monospaceFamily, monospaceBoldFamily,
  genericFamilies, builtinTypefaces,
}, initializeBlank = true) {
  // qml handle begin: preserve ordinary page fonts across QML navigation
  const standardFonts = {CanvasKit, loadedFamilies, fontCollection, fontFamilies, builtinTypefaces};
  // qml handle end

  let documentFonts = null;
  let fontSheets = null;
  let fontEnvironment = "";
  let fontFacesBySource = new Map();
  let fontDefinitions = [];
  let fontDefinitionKey = "[]";
  const {makeParagraph,resolveFontFamilies,clearFamilies,primaryTypeface}=createParagraphFactory({
    CanvasKit, genericFamilies, sansSerifFamily, monospaceFamily, monospaceBoldFamily,
    // Navigation can replace the document font set and the local QML collection.
    get documentFonts(){return documentFonts},
    get loadedFamilies(){return loadedFamilies},
    get fontFamilies(){return fontFamilies},
    get fontCollection(){return fontCollection},
  });
  const renderTreeBuilder = new RenderTreeBuilder(measureText);
  let xmlRevision = 0;
  let layoutEngine = new LayoutEngine({ measureText, fontMetrics, inkMetrics });
  const animationChange = [":state"];
  const interactionFeatures = new Set([":hover", ":active", ":focus", ":focus-visible"]);
  const cssAnimations = createCSSAnimations({
    now: () => page.realm?.animationTime() ?? hostPerformance.now(),
    flushStyle() { if(page.dirty)styleAndLayout(true); },
    invalidate(element) { markStyleDirty(element,animationChange);page.dirty=true;scheduleFrame(true); },
    dispatch(element,type,detail) {
      if(!page.realm||element.ownerDocument!==page.document)return;
      if(type.startsWith('transition')) {
        page.realm.dispatchTransition(element,type,detail);
        return;
      }
      const event=new page.window.AnimationEvent(type,{bubbles:true,...detail});
      page.realm.dispatch(element,event);
      // Legacy event names are aliases for the same CSS animation timeline.
      if(type!=='animationcancel') {
        const alias=new page.window.AnimationEvent({animationstart:'webkitAnimationStart',animationiteration:'webkitAnimationIteration',animationend:'webkitAnimationEnd'}[type],{bubbles:true,...detail});page.realm.dispatch(element,alias);
      }
    },
  });
  // CSS length resolution supplies small font snapshots, independently of
  // layout's text measurements. Keep the requested family list (two lists
  // using the same fallback today can resolve differently after a load).
  const metricInputs = new Map();
  let metricOverflow = false;
  function trackMetric(kind, text, style, result) {
    if (!metricOverflow) {
      const key = JSON.stringify([kind, text, style]);
      if (metricInputs.size >= 128 && !metricInputs.has(key)) metricOverflow = true;
      else metricInputs.set(key, {kind, text, style, result});
    }
    return result;
  }
  function computedMetricsChanged() {
    if (!styleEngine.usesFontMetrics) return false;
    if (metricOverflow || !metricInputs.size) return true;
    for (const {kind, text, style, result} of metricInputs.values()) {
      if (kind === 'ch') {
        if (measureText(text, style) !== result) return true;
      } else if (kind === 'ex') {
        if (cssInkMetrics(text, style)?.ascent !== result?.ascent) return true;
      } else if (fontMetrics(style)?.height !== result?.height) return true;
    }
    return false;
  }
  const styleEngine = new StyleEngine({
    measureText: (text, style) => trackMetric('ch', text, style, measureText(text, style)),
    inkMetrics: (text, style) => trackMetric('ex', text, style, cssInkMetrics(text, style)),
    fontMetrics: style => trackMetric('lh', null, style, fontMetrics(style)),
    deferHidden: true, sampleStyle:cssAnimations.sample,
    samplePseudo:cssAnimations.samplePseudo,hasPseudoAnimation:cssAnimations.hasPseudoAnimation,
    finishPseudoAnimations:cssAnimations.finishPseudoAnimations,
    hasCustomAnimation:cssAnimations.hasCustomAnimation,
    canRetainSample: cssAnimations.canRetainSample, onChanged: markRenderBranch });
  // Incremental restyle: what may have changed style since the last
  // computation. DOM mutations come from a MutationObserver; state that is
  // not in the DOM tree (checked, value, focus) is marked by the code that
  // changes it. `full` asks for a complete restyle.
  const styleChanges = { full: true, roots: new Set(), rootFeatures: new Map(), records: [], observer: null,
    activeElement: null, focusAncestors: new Set(), shadowTouches: new Set() };
  const noStyleChanges = { roots: new Set(), self: new Set(), treeDirty: false, scopedMutationHosts: new Set() };
  let focusMovePending = false;
  let resourceElements = null;
  const mediaQueryMatches = createViewportMediaMatcher();
  const stylePreloads = new WeakMap();
  const linkPrefetches = new WeakMap();
  const prefetchRelation = /(?:^|[\t\n\f\r ])prefetch(?:[\t\n\f\r ]|$)/i;
  const scriptLinkNotifications = new WeakMap();
  const parsedStyleDocuments = new WeakSet();
  let shadowStyleSheets = new Map();
  let scopedAttributes = null;
  function shadowObservesAttribute(node, name) {
    if (!scopedAttributes) {
      scopedAttributes = {all:new Set(), nonHost:new Set()};
      const distinct = new Set();
      for (const sheets of shadowStyleSheets.values()) for (const sheet of sheets) distinct.add(sheet);
      for (const sheet of distinct) {
        const {all, nonHost} = observedSheetAttributes(sheet);
        for (const name of all) scopedAttributes.all.add(name);
        for (const name of nonHost) scopedAttributes.nonHost.add(name);
      }
    }
    return scopedAttributes.nonHost.has(name) || scopedAttributes.all.has(name) && !!shadowRootFor(node);
  }
  let changedShadowHosts = null;
  let observedShadowRoots = [];
  let selectorTraits = { sheets: null };
  let lastStyleParts = "";
  let lastRestyleCount = 0;
  let laidOutSheets = null;
  let computedSheets = null;
  let computedEnvironment = null;
  let computedBaseURL = null;
  // A style-only CSSOM read may consume mutation records before layout runs.
  // Keep that work pending so a later geometry read cannot reuse stale boxes.
  let styleLayoutPending = false;
  // A style-only read drains DOM records, but a subsequent layout still
  // needs the paths to any changed render inputs in the last rendered tree.
  let renderTreeChanges = null;
  const sheetTraitsCache = new Map();
  // Invalidation compounds compiled for matchesCompound() and matchSelectors().
  const compiledCompounds = new Map();
  let lastStyleReason = "";
  let hasState = null;
  let hasChecks = [];
  let directChildChecks = [];
  let hasStateStale = false;
  let structuralState = null;
  let siblingState = null;
  let siblingStateVersion = 0;
  let siblingStateChanges = new WeakMap();
  let siblingStateChecks = new WeakMap();
  // iframes (see syncFrames), by element.
  const frames = new Map();
  const parserLazyFrames = new Set();
  // Metadata-only flushes still synchronize frame names and navigation,
  // but reuse the same fragments and node mapping for box coordinates.
  const frameBoxCache = new WeakMap();
  let disposedRenderer = false;
  const sandboxFlags = () => page.activeSandbox;
  const ownWindow = frameWindow ?? windowHandle(null);
  const rootContext=frameWindow?null:contextChannel;
  rootContext?.bind(ownWindow,()=>page.realm);
  ownWindow.attach({
    context:rootContext,
    permissionsPolicy: () => page.permissionsPolicy ?? '',
    url: () => page.url,
    // A sandboxed document without allow-same-origin has an opaque origin, which is
    // same-origin with nothing; an iframe's about:blank and about:srcdoc documents have
    // the origin of the page that made them.
    origin: () => page.networkError || (sandboxFlags() && !sandboxFlags().has("allow-same-origin")) ? "null"
      : page.blobOrigin ?? ((isAboutBlank(page.url) || /^about:srcdoc(?:#|$)/.test(page.url)) && ownWindow.parent()
        ? ownWindow.parent().origin() : originOf(page.url)),
    post: (message) => page.realm?.receiveMessage(message),
    closed: () => disposedRenderer||!!rootContext?.closed(),
    children: () => [...frames.values()].map(frame => frame.remote?.handle??frame.window),
    global: () => page.realm?.pageGlobal ?? null,
    document: () => page.realm?.documentBinding ?? null,
    focusDirection(id, root) {
      const destination=(root??page.document)?.getElementById(id);
      if (!destination || typeof destination.focus!=='function' ||
          !isFocusableTarget(destination,node=>styleEngine.get(node),true)) return false;
      if (destination===page.document[activeElementSymbol]) return true;
      ownWindow.container()?.focus();
      destination.focus();
      page.dirty=true;
      return page.document[activeElementSymbol]===destination;
    },
  });
  // Frames may only reduce the controller's authoritative origin to opaque;
  // renderer messages never select an arbitrary privileged origin.
  const inheritedPageFetch = pageFetch;
  const primaryCookies=documentCookies;
  // Frames with local DOM access share the process. The controller keeps a
  // separate cookie jar for the transient context, mirrored only here.
  function transientCookies(){
    return transientState.cookies??=new DocumentCookies((value,url,sequence,confirm)=>
      setCookie(value,url,sequence,confirm,true));
  }
  function transientStorage(origin){
    const byOrigin=transientState.storage??=new Map();
    if(!byOrigin.has(origin))byOrigin.set(origin,{local:new Map(),session:new Map()});
    return byOrigin.get(origin);
  }
  function policyFor(element) {
    return referrerPolicy(element?.getAttribute("referrerpolicy")) ||
      metaReferrerPolicy(page.policyDocument) || page.referrerPolicy || defaultReferrerPolicy;
  }
  function requestSource() {
    return page.inheritedReferrerSource ?? page.url;
  }
  function inheritedPolicies(){
    return page.realm?.inheritedPolicies?.()??page.contentPolicies;
  }
  function upgradeInsecure(){
    return page.realm?.upgradeInsecure?.()??page.upgradeInsecure;
  }
  function clientRequest(request){
    const options = {...request};
    const client=page.realm?.serviceClient?.();
    if(client!==undefined&&options.serviceClient===undefined)options.serviceClient=client;
    if (ownWindow.origin() === "null") options.opaqueOrigin = true;
    if(page.transient)options.credentialless=true;
    if(options.upgradeInsecure===undefined&&upgradeInsecure())options.upgradeInsecure=true;
    if (!options.referrerPolicy) options.referrerPolicy = policyFor();
    if (options.referrer == null || options.referrer === "about:client") options.referrer = requestSource();
    return options;
  }
  pageFetch = (request,onUpload) => inheritedPageFetch(clientRequest(request),onUpload,documentCookies.revision);
  const syncFetch=syncTransport&&((request,signal)=>syncTransport(clientRequest(request),signal));
  if(webSockets){
    const transport=webSockets;
    webSockets={...transport,open:(url,protocols,onEvent,opaque=false,transient=false,stream=false)=>
      transport.open(url,protocols,onEvent,opaque||ownWindow.origin()==='null',transient||page.transient,stream)};
  }
  // Changes whenever a frame's image does, so the page is rasterized again.
  let framesVersion = 0;
  let framePaintTimer = null;

  const pointers=createPointerInput(()=>page,touchPanPolicy,(target,x,y,gesture)=>{
    updatePointerState(page.document,"active",null,interactionChanged);
    updatePointerState(page.document,"hover",null,interactionChanged);
    scrollFrom(target,{x,y},true,gesture);
  },pointerHit);
  let spaceActivation = null;
  let htmlDrag = null;
  let selectionDrag = null;
  let selectionVersion = 0;
  const viewport = new ScrollViewport(initialViewport?.width ?? 800, initialViewport?.height ?? 600);
  const scrollExtentsByLayout = new WeakMap();
  const transformsByLayout = new WeakMap();
  const paintFeatures = new WeakMap();
  // A frozen render tree can serve multiple layout and paint passes.
  // Cache canvas identities only, never the changing presented resources.
  function treePaintFeatures(tree) {
    const cached = paintFeatures.get(tree);
    if (cached) return cached;
    const features = { sticky:false, transformed:false, canvases:[] };
    for (const node of tree?.nodesById.values() ?? []) {
      if (node.style?.position === "sticky") features.sticky = true;
      if (node.style?.transform) features.transformed = true;
      if (node.style?.translate || node.style?.transform?.x || node.style?.transform?.y) features.translated = true;
      if (node.tagName === "CANVAS") features.canvases.push(node);
      const scroll=node.style?.scroll;
      if(scroll&&node.domNode?.nodeType===1&&
        (scroll['scroll-snap-align']&&scroll['scroll-snap-align']!=='none'||scroll['scroll-initial-target']==='nearest'))
        (features.snapAreas??=[]).push(node);
    }
    if (tree && Object.isFrozen(tree)) paintFeatures.set(tree, features);
    return features;
  }
  const styleBoxesByLayout = new WeakMap();
  const usedEdgeStyles = new WeakMap();

  // A computed edge may depend on the containing block. Index only the
  // prefix visited so far and preserve layout order, including inline boxes.
  function firstStyleBox(element) {
    const {layout, renderTree} = page;
    if (!layout) return;
    let index = styleBoxesByLayout.get(layout);
    if (index?.tree !== renderTree) {
      index = {tree:renderTree, boxes:new Map(), next:0};
      styleBoxesByLayout.set(layout, index);
    }
    const known = index.boxes.get(element);
    if (known) return known;
    while (index.next < layout.boxes.length) {
      const box = layout.boxes[index.next++];
      const owner = renderTree.nodesById.get(box.nodeId)?.domNode;
      if (!owner || index.boxes.has(owner)) continue;
      index.boxes.set(owner, box);
      if (owner === element) return box;
    }
  }
  const svgPaths = new SvgPathCache();
  const gradientMaskPaints = new Map();
  const gradientMaskImages = new Map();
  const maskedFills = new Map();
  function clearMaskedFills() {
    for (const entry of maskedFills.values()) entry.image?.delete();
    maskedFills.clear();
  }
  let gradientMaskPixels = 0;
  const gradientMaskCandidates = new Set();
  const blurredFills = new Map();
  // One opaque bitmap can be reused during an opacity animation. Drop it
  // when the next tile no longer paints the same fade.
  let previousFade = null, currentFade = null;
  function clearFade() {
    previousFade?.snapshot?.delete();
    previousFade = null;
  }
  const filteredImages = new Map();
  let filterCandidates = new WeakMap();
  let filteredBytes = 0;
  const filterBudget = 24 * 1024 * 1024;
  function clearFilteredImages() {
    for (const entry of filteredImages.values()) entry.snapshot.delete();
    clearFade();
    filteredImages.clear();
    filterCandidates = new WeakMap();
    filteredBytes = 0;
  }
  const blurCandidates = new Set();
  const blurByteLimit = 8 * 1024 * 1024;
  let blurredFillBytes = 0;
  let displayList = null;
  let hasMediaControls = null;
  const streamPlayers = new Set();
  const defaultPlaybackPositions = new WeakMap();
  // Count repeated invalidations too. A script can edit an already dirty
  // document, leaving both boolean flags unchanged.
  let dirty = false, needsPaint = true, paintRevision = 0;
  let parsedMedia = [];
  const page = {
    url: "about:blank",
    title: "",
    document: null,
    renderTree: null,
    layout: null,
    get displayList() {
      viewport.resolveContentSize?.();
      return displayList;
    },
    set displayList(list) {
      if (displayList?.items !== list?.items) hasMediaControls = null;
      displayList = list;
      if (viewport.resolveContentSize) {
        viewport.resolveContentSize = null;
        setContentSize();
      }
    },
    window: null,
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: initialViewport?.scale ?? 1,
    pageScale: 1,
    get needsPaint() { return needsPaint; },
    set needsPaint(value) { needsPaint = value; if (value) paintRevision++; },
    resourcePaintDirty: false,
    dirtyCanvas: null,
    animatedImagePaintDirty: false,
    loading: false,
    hints: [],
    hintsVisible: false,
    styleSheets: [],
    linkSheets: null,
    // The document's scripts fetched ahead of their turn, separating raw
    // module source from classic responses that can carry only prepared code.
    preloadedScripts: new Map(),
    preparedModules: null,
    backgroundColor: embedded ? "rgba(0, 0, 0, 0)" : "rgba(255, 255, 255, 1)",
    resources: new WeakMap(),
    decodedImages: [],
    imageElements: new WeakElementSet(),
    imagesLoaded: null,
    scriptImages: new WeakElementSet(),
    autoSizedImages: new WeakElementSet(),
    autoImageWidths: new WeakMap(),
    // CSS background images by absolute URL: { resource, loaded } (see queueBackgroundImages).
    backgrounds: new Map(),
    // Scroll offsets of scroll containers, by element (see setElementScroll).
    elementScroll: new Map(),
    suspendedScroll: null,
    // Bumped whenever boxes may have moved (layout, element scrolling), so
    // IntersectionObserver checks can skip unchanged frames.
    layoutVersion: 0,
    // <video> and <audio> playback states, by element (see playMedia).
    media: new Map(),
    realm: null,
    // "off" until the renderer process has set up its sandbox.
    scripting: "off",
    configuredScripting: "off",
    activeSandbox: null,
    get dirty() { return dirty; },
    set dirty(value) { dirty = value; if (value) paintRevision++; },
    resourceLayoutDirty: false,
    userAgent: mobile ? MOBILE_USER_AGENT : DESKTOP_USER_AGENT,
  };
  const mediaLoading=createMediaLoading(page,{
    fetchPoster:(element,url,parser)=>loadImageResource(page.document,url,null,policyFor(element),
      null,parser?element:undefined,null,'video'),
    setPoster,
  });
  const mediaSelections = createMediaSelection(page, {
    deferMedia:mediaLoading.deferMedia,
    videoDecoder, elementSourceObjects, mediaNetworkState, mediaURL, mediaStateFor,
    preloadMedia, closeMedia, failMedia,
    matchesMedia: query => mediaQueryMatches(query, {width:page.width, height:page.height, mobile}),
  });
  const {queueMediaSelection, currentSelection, releaseSelection, failSelection} = mediaSelections;

  // A retained detached Image is still usable by canvas. Once the element is
  // collected, release its native pixels; navigation/dispose also release
  // every handle deterministically without waiting for GC.
  const collectedImages = new FinalizationRegistry(image => {
    const index = page.decodedImages.indexOf(image);
    if (index < 0) return;
    page.decodedImages.splice(index, 1);
    if (previousFade?.source === image) clearFade();
    image.delete();
  });
  function releaseDecodedImage(image) {
    if (previousFade?.source === image) clearFade();
    collectedImages.unregister(image);
    image.delete();
  }

  const scrollEvents = createScrollEvents(page);
  let snapContainers=null;
  let htmlStyle = null, htmlMetrics = null, htmlWidth = 0, htmlHeight = 0;
  const wheelInput = {};
  let smoothScroll = null;
  let wheelEnd = null, viewportInput = null, wheelTransaction = null;
  viewport.onScroll = () => scrollEvents.changed(page.document, viewportInput);
  function scheduleWheelEnd() {
    if (wheelEnd !== null) hostClearTimeout(wheelEnd);
    wheelEnd = hostSetTimeout(() => {
      wheelEnd = wheelTransaction = null;
      finishSnapGesture(wheelInput);
      scrollEvents.end(wheelInput);
    }, 100);
  }
  function clearScrollEvents() {
    cancelSmoothScroll();
    if (wheelEnd !== null) hostClearTimeout(wheelEnd);
    wheelEnd = wheelTransaction = null;
    scrollEvents.clear();
  }

  const cookieUrl = () => inheritedCookieUrl && (isAboutBlank(page.url)||/^about:srcdoc(?:#|$)/.test(page.url)) ? inheritedCookieUrl() : page.url;
  function acceptCookies(response, url = cookieUrl()) {
    if (!documentCookies.accept(response.cookieState)) documentCookies.seed(url, response.documentCookie, true);
  }

  function addResourceTiming(timing) {
    if(page.pendingTimings){
      if(page.pendingTimings.length<250)page.pendingTimings.push(timing);
    }else page.realm?.recordResource(timing);
  }
  // Font and CORS image downloads stream through Fetch, outside the
  // document's fetch() binding and its performance hooks.
  function assetFetch(request,kind,source,initiator=kind) {
    const started=hostPerformance.now(),generation=loadGeneration;
    const initiatorUrl=source??(page.pendingTimings?null:page.realm?.initiatorUrl?.())??page.url;
    // These CORS loads share Fetch's byte transport but retain their own
    // destination for mixed-content upgrades and Fetch Metadata.
    const job=pageFetch({...request,destination:kind==='image'?'image':'font'});
    job.finished?.then(timing=>{
      if(timing&&generation===loadGeneration&&page.scripting!=='off')
        addResourceTiming({name:request.url,kind:initiator,initiatorUrl,started,...timing});
    },()=>{});
    return job;
  }

  function modulePreloadKey(url,verification){
    return verification?.integrity || verification?.crossOrigin === 'use-credentials'
      ? 'module:'+JSON.stringify([url,verification.integrity,verification.crossOrigin]) : url;
  }
  function resourceChecks(element,module=false,options=null){
    const integrity=element?.getAttribute('integrity');
    const cors=options?.credentials==='include'?'use-credentials':element?.getAttribute('crossorigin');
    if(!integrity && cors==null && !module)return null;
    const crossOrigin=cors==null&&!module?null: cors?.toLowerCase()==='use-credentials'?'use-credentials':'anonymous';
    return {integrity:integrity||'',crossOrigin};
  }
  async function fetchResource(url, kind, classicScript = false, moduleScript = false, post = null, opaqueOrigin = false, blocking = false, initiator = kind, policy = policyFor(), transient=page.transient, importer=null, verification=null) {
    // A blob: URL the page made with URL.createObjectURL names bytes in this document's own
    // registry, which the controller cannot see: an <img src="blob:..."> (a kitty terminal
    // image, a cropped upload preview) loads them from there, as a browser does.
    if (/^blob:/i.test(url)) {
      const stored = page.realm?.blobEntry?.(url.split('#')[0]);
      if (stored?.kind === "blob") {
        const resource = await readBlobResource(stored.blob);
        if(verification&&!matchesIntegrity(resource.body,verification.integrity))throw new TypeError('Subresource integrity check failed');
        return { ok: true, status: 200, statusText: "OK", url, headers: [["content-type", resource.contentType]], ...resource };
      }
    }
    const generation = loadGeneration;
    const started = hostPerformance.now();
    const initiatorUrl=importer??(page.pendingTimings?null:page.realm?.initiatorUrl?.())??page.url;
    const response = await rawFetchResource(url, kind, classicScript, moduleScript, opaqueOrigin === true || ownWindow.origin()==='null', post, false,
      {referrer:requestSource(), referrerPolicy:policy,upgradeInsecure:upgradeInsecure(),serviceClient:page.realm?.serviceClient?.(),
        ...verification,...(transient?{credentialless:true}:{})});
    if (generation === loadGeneration) {
      if(transient&&!page.transient)transientCookies().accept(response.cookieState);
      else acceptCookies(response);
      if (response.resourceTiming && page.scripting !== "off") {
        addResourceTiming({name:url, initiatorUrl, kind:initiator, started, blocking, ...response.resourceTiming});
      }
    }
    return response;
  }
  const initialImages = new WeakMap();
  function imagePolicyFor(document) {
    if (document === page.document && page.realm) return page.realm.imagePolicy;
    if (!initialImages.has(document)) {
      const {contentPolicies,reportPolicies,inheritedUpgrade} = page;
      initialImages.set(document,initialImagePolicy(document,
        {contentPolicies,reportPolicies,inheritedUpgrade,frames:{self:ownWindow}}));
    }
    return initialImages.get(document)?.check;
  }
  const loadImageResource = createImageResourceLoader(CanvasKit, fetchResource, (request,source,initiator)=>assetFetch(request,'image',source,initiator), document => {
    if(disposedRenderer || document!==page.document)return;
    page.animatedImagePaintDirty = true;
    page.needsPaint=true;
    scheduleFrame();
  }, imagePolicyFor);
  let deferredObjects=false;
  const objectResources=createEmbeddedContent({
    page,CanvasKit,origin:()=>ownWindow.origin(),style:element=>styleEngine.get(element),
    fetchResource:(url,kind,redirectPolicy)=>fetchResource(url,kind,false,false,null,false,false,kind,
      policyFor(),page.transient,null,{redirectPolicy}),
    open:element=>ensureFrame(element),
    queue:hostSetTimeout,
    close(element,hiding){
      const frame=frames.get(element);
      if(!frame)return;
      if(hiding)frame.renderer.hideDocument();
      disposeFrame(frame);
    },
    changed(){page.resourceLayoutDirty=page.dirty=true;scheduleFrame();},
    notify:(element,type,current)=>new Promise(resolve=>hostSetTimeout(()=>{
      try{
        if(current()&&page.realm)page.realm.dispatch(element,new page.window.Event(type));
      }finally{resolve();}
    },0)),
  });
  const renderCanvasText = createCanvasTextRenderer(CanvasKit, makeParagraph, primaryTypeface);

  function resetDocumentFonts() {
    metricInputs.clear();
    metricOverflow = false;
    clearMeasureBuilders();
    documentFonts?.dispose();
    fontSheets = null;
    fontFacesBySource.clear();
    fontDefinitions = [];
    if (fontDefinitionKey !== "[]") clearFontCaches();
    fontEnvironment = "";
    fontDefinitionKey = "[]";
    documentFonts = new DocumentFonts({
      CanvasKit, builtins: builtinTypefaces, defaultCollection: fontCollection, fetch: request=>assetFetch(request,'css'),
      availableFamilies: new Set([...loadedFamilies.keys(), ...genericFamilies.keys()]),
      changed() {
        if (disposedRenderer) return;
        clearFontCaches();
        // Layout caches retain shaping, normal line-height and intrinsic
        // sizes by style/node identity. A loaded typeface changes those even
        // when CSS values stay the same; reset them only on font completion.
        layoutEngine = new LayoutEngine({ measureText, fontMetrics, inkMetrics });
        // Always reflow text, but recascade only for changed CSS metrics.
        if (!styleChanges.full && computedMetricsChanged()) styleChanges.full = true;
        page.dirty = true;
        page.resourceLayoutDirty = true;
        page.needsPaint = true;
        scheduleFrame();
      },
      error: error => trace?.(`font failed: ${error?.message ?? error}`),
    });
  }

  function clearFontCaches() {
    svgText.revision++;
    clearMeasureBuilders();
    clearFamilies();
    measuredWidths.clear();
    measuredCount = 0;
    fontKeys = new WeakMap();
    fontMetricsCache.clear();
    inkCache.clear();
    clearPaintParagraphs();
    rasterized.list = null;
  }

  const svgFontRuns = new WeakMap();
  function* renderedText(){
    for(const node of page.renderTree.nodesById.values()){
      if(node.type==='text')yield node;
      // Inline SVG is one replaced CSS box. Its own shaped text is not a
      // descendant render node, but still uses the document's @font-face.
      if(!node.svg)continue;
      for(const shape of node.svg.shapes)if(shape.kind==='text'){
        for(const run of shape.runs){
          let record=svgFontRuns.get(run);
          if(!record)svgFontRuns.set(run,record=Object.freeze({text:run.text,style:run}));
          yield record;
        }
      }
    }
  }
  function queueFontLoads() {
    if (page.renderTree && documentFonts.hasFaces) documentFonts.updateText(renderedText());
  }

  // SVG text (lib/renderer/svg-painter.js) is set like the page's own text, in its fonts and
  // fallbacks, at the size the svg's user units give it; its canvas already holds the scale.
  const svgText = { revision:0, paragraph: (text, style) => makeParagraph(text, style, style.fontSize, 1) };

  // Text widths depend only on the font (families, fractional size, weight),
  // not on the element, so they are cached per font across elements,
  // relayouts and documents. The cache is dropped when it grows too large.
  const MAX_MEASURED_TEXTS = 200_000;
  const measuredWidths = new Map();
  let measuredCount = 0;
  // Reuse font configuration, never shaped text: reset before each new input.
  // Cap both the number of builders and the largest input they can retain.
  const measureBuilders = new Map();
  function clearMeasureBuilders() {
    for (const entry of measureBuilders.values()) entry.builder.delete();
    measureBuilders.clear();
  }

  function measureText(text, computedStyle = null) {
    if (!text) return 0;
    const fontKey = fontKeyOf(computedStyle, true);
    let widths = measuredWidths.get(fontKey);
    if (!widths) measuredWidths.set(fontKey, widths = new Map());
    let width = widths.get(text);
    if (width === undefined) {
      const builderKey = fontKey + '/' + (computedStyle?.direction ?? 'ltr');
      const retain = text.length <= 4096;
      let reusable = retain && measureBuilders.get(builderKey);
      const paragraph = reusable ? reusable.build(text)
        : makeParagraph(text, computedStyle, undefined, 1, null, reusable = retain ? {} : null);
      if (retain && !measureBuilders.has(builderKey)) {
        measureBuilders.set(builderKey, reusable);
        if (measureBuilders.size > 32) {
          const oldest = measureBuilders.keys().next().value;
          measureBuilders.get(oldest).builder.delete();
          measureBuilders.delete(oldest);
        }
      }
      paragraph.layout(100_000);
      // getLongestLine() drops trailing white space, which line breaking needs.
      width = {width:paragraph.getMaxIntrinsicWidth(),ascent:paragraph.getAlphabeticBaseline(),height:paragraph.getHeight()};
      paragraph.delete();
      if (++measuredCount > MAX_MEASURED_TEXTS) {
        measuredWidths.clear();
        measuredCount = 1;
        measuredWidths.set(fontKey, widths = new Map());
      }
      widths.set(text, width);
    }
    return width.width;
  }

  // Computed styles are immutable and shared, so each one's key is computed once.
  let fontKeys = new WeakMap();
  // Only advances and shaping depend on letter spacing. Keep one string for
  // the common normal/zero case and share ink and line metrics at all spacings.
  function fontKeyOf(computedStyle, advances = false) {
    if (computedStyle && typeof computedStyle === "object") {
      const cached = fontKeys.get(computedStyle);
      if (cached) return typeof cached === "string" ? cached : advances ? cached.width : cached.metrics;
    }
    const weight = computedStyle?.fontWeight ?? 400;
    const fontStyle = computedStyle?.fontStyle ?? "normal";
    const stretch = computedStyle?.fontStretch ?? 100;
    let key = `${Math.max(1, computedStyle?.fontSize ?? 16)}/${weight}/${fontStyle}/${stretch}/${
      resolveFontFamilies(computedStyle?.fontFamily, weight, fontStyle, null, stretch).join(",")}`;
    if(computedStyle?.fontOptions)key=JSON.stringify(computedStyle.fontOptions)+'/'+key;
    const spacing = textSpacing(computedStyle?.letterSpacing,computedStyle?.fontSize);
    const words = textSpacing(computedStyle?.wordSpacing,computedStyle?.fontSize);
    if (spacing || words) {
      const width = `spacing:${spacing}/${words}/${key}`;
      fontKeys.set(computedStyle, {width, metrics:key});
      return advances ? width : key;
    }
    if (computedStyle && typeof computedStyle === "object") fontKeys.set(computedStyle, key);
    return key;
  }

  // A CSS ex uses the first face covering U+0078, including loaded web
  // fonts. Do not round a design metric to integer paint bounds. The alias
  // and its borrowed typeface live only as long as this document's fonts.
  function cssInkMetrics(text, style) {
    if (text !== "x" && text !== "H" && text !== "水") return inkMetrics(text, style);
    const families = resolveFontFamilies(style.fontFamily, style.fontWeight, style.fontStyle, text.codePointAt(0), style.fontStretch);
    for (const family of families) {
      const face = documentFonts?.aliasMetrics(family) ?? builtinTypefaces.find(entry=>entry.family===family);
      if (!face) break;
      if(text!=='x'){
        if(text==='H'&&face.capHeight)return {ascent:face.capHeight*style.fontSize};
        const font=new CanvasKit.Font(face.typeface,Math.max(1,style.fontSize));
        try{
          const ids=font.getGlyphIDs(text);
          if(ids[0])return {ascent:-font.getGlyphBounds(ids)[1],advance:font.getGlyphWidths(ids)[0]};
          if(text==='水')return null;
        }finally{font.delete();}
        continue;
      }
      if (face.coversX===false) continue;
      if (face.coversX && face.xHeight) return {ascent:face.xHeight*style.fontSize};
      const font = new CanvasKit.Font(face.typeface, Math.max(1,style.fontSize));
      try {
        const ids = font.getGlyphIDs(text);
        face.coversX = !!ids[0];
        if (!face.coversX) continue;
        // Older fonts may have no OS/2 sxHeight. Read their glyph at a
        // large design size once instead of rounding x-height at each size.
        if(!face.xHeight){
          font.setSize(2048);
          face.xHeight=-font.getGlyphBounds(ids)[1]/2048;
        }
        if(face.xHeight>0)return {ascent:face.xHeight*style.fontSize};
      } finally { font.delete(); }
    }
    return inkMetrics(text,style);
  }

  // Glyph ink extents above and below the baseline, which MathML tokens are sized by
  // (Chromium's MathTokenLayoutAlgorithm). Match the same loaded typefaces and
  // Unicode ranges as the shaped paragraph. Fall back to line metrics only
  // when none of the available faces contains the glyph.
  const inkCache = new Map();
  function inkMetrics(text, computedStyle = null) {
    if (!text) return null;
    const key = `${fontKeyOf(computedStyle)}\n${text}`;
    if (inkCache.has(key)) return inkCache.get(key);
    if (inkCache.size > 20_000) inkCache.clear();
    const size = Math.max(1, computedStyle?.fontSize ?? 16);
    const weight = computedStyle?.fontWeight ?? 400, fontStyle = computedStyle?.fontStyle ?? "normal";
    const stretch = computedStyle?.fontStretch ?? 100;
    const families = documentFonts?.hasFaces ? null : resolveFontFamilies(computedStyle?.fontFamily, weight, fontStyle, null, stretch);
    let ascent = 0, descent = 0, result = null;
    try {
      for (const character of text) {
        let bounds = null;
        const candidates = families ?? resolveFontFamilies(computedStyle?.fontFamily, weight, fontStyle, character.codePointAt(0), stretch);
        for (const family of candidates) {
          const webFace = documentFonts?.aliasMetrics(family);
          const face = webFace ?? builtinTypefaces.find(entry => entry.family === family);
          if (!face) continue;
          // CanvasKit rounds bounds to device pixels. Read a web font at
          // design scale so stretching doesn't amplify small-size rounding.
          const font = new CanvasKit.Font(face.typeface, webFace ? 2048 : size);
          try {
            const ids = font.getGlyphIDs(character);
            if (!ids.length || ids.some((id) => id === 0)) continue;
            bounds = font.getGlyphBounds(ids);
            if (webFace) for (let i=0; i<bounds.length; ++i) bounds[i] *= size/2048;
          } finally { font.delete(); }
          break;
        }
        if (!bounds) throw new Error("no matching glyph");
        for (let index = 0; index < bounds.length; index += 4) {
          // Whitespace has empty bounds and contributes nothing.
          if (bounds[index + 2] <= bounds[index] && bounds[index + 3] <= bounds[index + 1]) continue;
          ascent = Math.max(ascent, -bounds[index + 1]);
          descent = Math.max(descent, bounds[index + 3]);
        }
      }
      result = { ascent, descent };
    } catch {
      result = null;
    }
    inkCache.set(key, result);
    return result;
  }

  const fontMetricsCache = new Map();
  function fontMetrics(computedStyle = null, text = null) {
    if(text) {
      measureText(text,computedStyle);
      return measuredWidths.get(fontKeyOf(computedStyle, true)).get(text);
    }
    const key = fontKeyOf(computedStyle);
    let metrics = fontMetricsCache.get(key);
    if (!metrics) {
      const paragraph = makeParagraph("Hg", computedStyle);
      paragraph.layout(100_000);
      metrics = { ascent: paragraph.getAlphabeticBaseline(), height: paragraph.getHeight() };
      paragraph.delete();
      fontMetricsCache.set(key, metrics);
    }
    return metrics;
  }

  // Compositor state. The compositor owns scrolling; `syncedScroll` is the
  // position both sides agree on, and `scrollEpoch` changes whenever this
  // thread scrolls on its own (keys, fragments, script, a new document).
  let scrollEpoch = 0;
  let compositorScrollSerial = 0;
  let syncedScroll = { x: 0, y: 0 };
  let syncedViewport = { width: 0, height: 0 };
  let tileSerial = 0;
  let documentStartTile = 0;
  let lastTile = null;
  const captures = new FrameCaptureCache();
  let prepaintTimer = null;
  let frameTimer = null, loadingPaintTimer = null;
  let lastAnimationPaint = -Infinity;
  let pendingBackgroundPaint = null, lastBackgroundPaint = -Infinity;
  let lastRebuildMs = 0;
  let lastRasterEnd = -Infinity, lastRasterMs = 0;

  // What the latest tile was rasterized from. A rebuild that produces the
  // same display list (script changes that do not affect rendering, repeated
  // relayouts) reuses the tile instead of rasterizing again, like Blink's
  // PaintController reusing cached display items
  // (platform/graphics/paint/paint_controller.cc, BSD).
  let rasterized = { list: null, overlay: "", background: "", scale: 0 };
  let nextVideoPresentation = 1;
  let rasterSurface = null;
  let stripBackdrop = null;
  function clearStripBackdrop() {
    stripBackdrop?.image?.delete();
    stripBackdrop = null;
  }
  let radialBase = null;
  function clearRadialBase() {
    radialBase?.image?.delete();
    radialBase = null;
  }
  let retainedBackground;
  function clearRetainedBackground() {
    retainedBackground?.image.delete();
    retainedBackground = null;
  }
  let backdropPrefix = null;
  const backdropCanvasCandidates = new WeakSet();

  function clearBackdropPrefix() {
    backdropPrefix?.image?.delete();
    backdropPrefix = null;
  }
  let rasterSurfaceWidth = 0;
  let rasterSurfaceHeight = 0;
  let rasterRegion = null;
  const rasterReadback = new RasterReadback(CanvasKit, { shared: Boolean(onFrame), allocate: allocateFramePixels });
  const canvasComposer = new CanvasComposer();
  let canvasLayers = null;
  let canvasPixels = new WeakMap();
  let clippedCanvasPixels = new WeakMap();
  // A scroll or unrelated DOM update does not change text shaping. Keep a
  // bounded set of visible paragraphs keyed by their complete shaping input.
  // Both limits matter: a page may contain many unique or very long strings.
  const paintedParagraphs = new Map();
  const captionParagraphs = new Map();
  const captionOwners = new WeakMap(), captionStyles = new WeakMap();
  const paintedCaptions = new Set();
  let captionRevision = 0;
  const staticVideoLayers = new WeakMap();
  let paragraphKeys = new WeakMap();
  let paintedCharacters = 0;
  const MAX_PAINT_PARAGRAPHS = 256;
  const MAX_PAINT_CHARACTERS = 64_000;

  function releasePaintParagraph(key, entry) {
    entry.paragraph.delete();
    paintedParagraphs.delete(key);
    paintedCharacters -= entry.characters;
  }

  function clearPaintParagraphs() {
    for (const paragraph of captionParagraphs.values()) paragraph.delete();
    captionParagraphs.clear();
    renderCanvasText.clear();
    for (const entry of paintedParagraphs.values()) entry.paragraph.delete();
    paintedParagraphs.clear();
    paragraphKeys = new WeakMap();
    paintedCharacters = 0;
  }

  function paragraphForPaint(item, scale, width) {
    const retained = item.text.length <= 4096;
    let cachedKey = retained && paragraphKeys.get(item);
    if (retained && (!cachedKey || cachedKey.scale !== scale || cachedKey.width !== width)) {
      cachedKey = { scale, width, key: JSON.stringify([item.text, item.color, item.font,
        item.decoration, item.outlineWidth, scale, width]) };
      paragraphKeys.set(item, cachedKey);
    }
    const key = cachedKey?.key;
    let entry = retained && paintedParagraphs.get(key);
    if (entry) {
      paintedParagraphs.delete(key);
      paintedParagraphs.set(key, entry);
      return entry;
    }
    const stroke = item.outlineWidth ? new CanvasKit.Paint() : null;
    let paragraph;
    try {
      if (stroke) {
        stroke.setStyle(CanvasKit.PaintStyle.Stroke);
        stroke.setColor(canvasColor(CanvasKit,item.color));
        stroke.setStrokeWidth(item.outlineWidth * scale);
        stroke.setAntiAlias(true);
      }
      paragraph = makeParagraph(item.text, {
        color: item.color, fontSize: item.font.size, fontWeight: item.font.weight, fontFamily: item.font.family,
        fontStyle: item.font.style, fontStretch: item.font.stretch, letterSpacing: item.font.letterSpacing,
        wordSpacing: item.font.wordSpacing, decoration: item.decoration, fontOptions:item.font.options,
      }, undefined, scale, stroke);
    } finally { stroke?.delete(); }
    try {
      paragraph.layout(width);
    } catch (error) {
      paragraph.delete();
      throw error;
    }
    entry = { paragraph, retained, characters: item.text.length };
    if (entry.retained) {
      paintedParagraphs.set(key, entry);
      paintedCharacters += item.text.length;
      while (paintedParagraphs.size > MAX_PAINT_PARAGRAPHS || paintedCharacters > MAX_PAINT_CHARACTERS) {
        const [oldKey, oldEntry] = paintedParagraphs.entries().next().value;
        releasePaintParagraph(oldKey, oldEntry);
      }
    }
    return entry;
  }

  /** Hint overlay contents, as a comparable key. */
  function overlayKey() {
    const hints = page.hintsVisible
      ? page.hints.map((hint) => `${hint.label}@${hint.x + hint.scrollX},${hint.y + hint.scrollY}`).join(";")
      : "";
    const selection=page.window?.getSelection();
    return hints + selectionVersion + (selection?.rangeCount ? `:${selection.anchorOffset}:${selection.focusOffset}:${selection.toString()}` : "");
  }

  function sameRasterInput() {
    if ((rasterized.captionRevision ?? 0) !== captionRevision) return false;
    if (rasterized.scale !== page.deviceScaleFactor || rasterized.background !== page.backgroundColor) return false;
    if (rasterized.overlay !== overlayKey()) return false;
    if (rasterized.frames !== framesVersion) return false;
    if (!lastTile?.fixedHeader && page.displayList?.items.some((item) => item.fixed)
      && (rasterized.scrollX !== viewport.x || rasterized.scrollY !== viewport.y)) return false;
    if (rasterized.list === page.displayList) return true;
    const before = rasterized.list, after = page.displayList;
    if (!before || !after) return false;
    const sameImages = before.images.length === after.images.length &&
      after.images.every((resource, index) => resource === before.images[index]);
    if (!sameImages || before.items.length !== after.items.length ||
        !Bun.deepEquals(before.items.at(-1), after.items.at(-1)) || !Bun.deepEquals(before.items, after.items)) {
      // Compare the complete prepaint tile, not just the viewport. An
      // animation outside it cannot change any item offered to the painter.
      // Keep direct canvas composition and video promotion conservative.
      if (!lastTile || (!lastTile.fixedHeader && (rasterized.scrollX !== viewport.x || rasterized.scrollY !== viewport.y))) return false;
      if (lastTile.videoLayer) {
        if (blackVideoPlan(lastTile)?.presentationId !== lastTile.videoLayer.id) return false;
      } else if (!rasterRegion) return false;
      if (!sameVisiblePaint(before, after, lastTile, viewport, sameImages, rasterized.videoFrames)) return false;
    }
    rasterized.list = page.displayList;
    return true;
  }

  let scriptScrollPending = false, flushingScrollFrame = false;
  let visibilityPaint = null, visibilityX, visibilityY, visibilityWidth, visibilityHeight;
  function notifyLayoutObservers() {
    // Visibility invalidation compares identities only. Reading the display
    // list getter here would paint every intermediate synchronous layout.
    // Actual visibility queries still materialize the latest list on demand.
    const paint=viewport.resolveContentSize ? page.layout : displayList;
    const observeIntrinsic = !!(page.layout?.intrinsicBoxes || page.intrinsicTargets?.size);
    page.realm?.layoutChanged(page.layoutVersion,paint,observeIntrinsic);
    if (paint===visibilityPaint && viewport.x===visibilityX && viewport.y===visibilityY
      && page.width===visibilityWidth && page.height===visibilityHeight) return;
    visibilityPaint=paint;visibilityX=viewport.x;visibilityY=viewport.y;
    visibilityWidth=page.width;visibilityHeight=page.height;
    for (const frame of frames.values()) frame.renderer?.ancestorVisibilityChanged();
  }

  function requestScriptScrollPaint() {
    // CSSOM scroll APIs update geometry synchronously, but a script's
    // scrollIntoView + scrollBy correction must be presented as one frame.
    scriptScrollPending = true;
    page.needsPaint = true;
    scheduleFrame();
  }

  /** Rasterizes the viewport and hands it to the compositor. */
  function render() {
    if (disposedRenderer || flushingScrollFrame) return;
    if (scriptScrollPending) {
      flushingScrollFrame = true;
      let ready;
      try { ready = page.realm?.flushAnimationFrame(); }
      finally { flushingScrollFrame = false; }
      if (ready === false) { scheduleFrame(); return; }
      scriptScrollPending = false;
      // Animation callbacks can change both the viewport and its layout.
      if (page.dirty) rebuildRenderTree("script scroll frame");
    }
    refreshPaintResources();
    refreshStickyScroll();
    snapshotScrollStates();
    notifyLayoutObservers();
    if (onVideo) for (const state of page.media.values()) readPresentedFrame(state);
    const width = Math.max(1, Math.floor(page.width));
    const height = Math.max(1, Math.floor(page.height));
    const region = { x: viewport.x, y: viewport.y, width, height };
    const track = page.scripting !== "off" && !page.parserPreview;
    let raster, presented;
    let prepaintDelay = 30;
    if (lastTile && tileCovers(lastTile, region) && sameRasterInput()) {
      page.needsPaint = false;
      // Scroll limits can change even when the visible pixels stay identical.
      if (page.parserReady != null || viewport.x !== syncedScroll.x || viewport.y !== syncedScroll.y
        || page.width !== syncedViewport.width || page.height !== syncedViewport.height
        || viewport.contentWidth !== syncedViewport.contentWidth || viewport.contentHeight !== syncedViewport.contentHeight) {
        if (track) raster = hostPerformance.now();
        publish(lastTile);
        if (track) presented = hostPerformance.now();
      }
    } else {
      // Keep a previously prepainted region during ordinary page updates.
      // Shrinking to the viewport and expanding again 30ms later used to
      // rasterize each animation twice and repeatedly resize native surfaces.
      const retained = !page.loading && reusableRegion(region);
      const paintStarted = hostPerformance.now();
      // An animation can win the race with idle prepaint on every wheel.
      // Refill the scroll margin with the first uncovered viewport.
      const refill = lastTile?.fixedHeader && !page.loading && lastTile.width === width &&
        lastTile.scale === page.deviceScaleFactor && viewport.y !== rasterized.scrollY;
      const tile = rasterTile(retained ? { x: lastTile.x, y: lastTile.y, width: lastTile.width, height: lastTile.height }
        : refill ? prepaintRegion() : region);
      if (track) raster = paintStarted;
      publish(tile);
      // The compositor handoff is the renderer's last observable presentation point.
      if (track) presented = hostPerformance.now();
      // Expanding an expensive tile also makes subsequent repaints larger.
      // Wait for a quiet interval proportional to visible paint cost; a
      // compositor scroll can still request its own prepaint immediately.
      lastRasterEnd = hostPerformance.now();
      lastRasterMs = lastRasterEnd - paintStarted;
      // Expensive filters can dominate a frame even when layout is cheap.
      // Apply the same input headroom to raster work as to style sampling.
      if (lastRasterMs >= 32) cssAnimations.paceRepeatingSamples(lastRasterMs);
      prepaintDelay = Math.min(500, Math.max(30, lastRasterMs * 4));
    }
    // The first document paint can precede construction of the page realm.
    // A retained tile can also present new geometry after scrolling.
    if (track && rasterized.list) {
      const stage = page.paintStage < 2 && raster != null && visiblePaint(rasterized.list, region, page.backgroundColor, page.renderTree);
      while (page.paintStage < stage) {
        const name = page.paintStage++ === 0 ? "first-paint" : "first-contentful-paint";
        if (page.realm) page.realm.recordPaint(name, raster, presented);
        else page.initialPaint.push([name, raster, presented]);
      }
      const frame = {list:rasterized.list, tree:page.renderTree, viewport:region, raster, presented,
        parserReady:page.parserReady, imagesBoundAt:page.imagesBoundAt};
      page.parserReady = null;
      if (page.realm) page.realm.recordFrame(frame);
      else page.initialFrame = frame;
    }
    schedulePrepaint(prepaintDelay);
  }

  /** Adapt one or more ordinary Canvas display items to Land surfaces. */
  function composeCanvasLayers(region,width,height) {
    const list=page.displayList,background=backgroundBytes(page.backgroundColor);
    const selection=page.window?.getSelection();
    if(background[3]!==255||page.hintsVisible||(selection&&!selection.isCollapsed)
      ||framesVersion||list.items.some(item=>item.op==='drawVideo'||item.op==='backdropFilter'||item.filters?.some(group=>group.blend)))return null;
    const groups=[],canvases=[];let pending=[];
    for(const item of list.items){
      if(item.op!=='drawImage'||page.renderTree.nodesById.get(item.nodeId)?.domNode?.tagName!=='CANVAS'){
        pending.push(item);continue;
      }
      // Complex CSS effects still use the ordinary renderer until their layer
      // rasterization can preserve those effects independently of composition.
      if(item.fixed||item.transform
        ||item.filters||item.opacity<1||item.radii?.x||item.radii?.y)return null;
      const resource=list.images[item.image];
      if(!resource?.image)return null;
      groups.push(pending);pending=[];canvases.push({item,resource});
    }
    if(!canvases.length)return null;
    groups.push(pending);
    // Ignore animated Canvas resources in the static layers' cache key.
    const indices=new Set(canvases.map(({item})=>item.image));
    const images=list.images.map((resource,index)=>indices.has(index)?null:resource);
    const key={region,scale:page.deviceScaleFactor,background:page.backgroundColor,
      scrollX:viewport.x,scrollY:viewport.y,groups};
    if(!canvasLayers||!Bun.deepEquals(canvasLayers.key,key)
      ||canvasLayers.images.length!==images.length||images.some((image,index)=>image!==canvasLayers.images[index])){
      const layers=groups.map(items=>{
        if(!items.length)return null;
        const surface=makeRasterSurface(CanvasKit,width,height);
        if(!surface)throw Error('Unable to rasterize Canvas DOM layer');
        try{
          const canvas=surface.getCanvas();canvas.clear(CanvasKit.TRANSPARENT);
          paintDisplayList(canvas,{...list,images:list.images,items},region,page.deviceScaleFactor);
          surface.flush();
          {
            const pixels=rasterReadback.readSurface(surface,width,height,{premultiplied:true,allocate:bytes=>new Uint8Array(bytes)});
            // Cache just the painted bounds, not a viewport-sized transparent
            // surface for a tiny marker. Land then visits only this small layer.
            const words=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.byteLength/4);
            let left=width,top=height,right=0,bottom=0;
            for(let y=0,at=0;y<height;y++)for(let x=0;x<width;x++,at++)if(words[at]>>>24){
              if(x<left)left=x;if(y<top)top=y;if(x>=right)right=x+1;if(y>=bottom)bottom=y+1;
            }
            if(right<=left||bottom<=top)return null;
            const w=right-left,h=bottom-top;
            const cropped=cropViewport({pixels,pixelWidth:width,pixelHeight:height,x:0,y:0,width,height,scale:1},left,top,w,h);
            return {pixels:cropped.pixels,width:w,height:h,x:left,y:top,drawWidth:w,drawHeight:h};
          }
        }finally{surface.dispose();}
      });
      canvasLayers={key,images,layers};
      trace?.(`${page.url}: direct canvas DOM layers rebuilt`);
    }
    const layers=[];
    for(let i=0;i<groups.length;i++){
      const layer=canvasLayers.layers[i];
      if(layer)layers.push(layer);
      if(i===canvases.length)continue;
      const {item,resource}=canvases[i];
      const r=item.rect,scale=page.deviceScaleFactor;
      const x=Math.round((r.x-region.x)*scale),y=Math.round((r.y-region.y)*scale);
      const drawWidth=Math.round(r.width*scale),drawHeight=Math.round(r.height*scale);
      if(drawWidth<=0||drawHeight<=0)continue;
      if(item.clipRect||item.roundedClips?.length){
        // Preserve CSS clipping with Skia on this Canvas layer alone. The DOM
        // layers remain cached and Land still performs final composition.
        // Align the local raster to the global device grid, including at DPR
        // fractions; rounding the clip in a different origin changes its edge.
        const view={x:region.x+x/scale,y:region.y+y/scale,width:drawWidth/scale,height:drawHeight/scale};
        const key={view,scale,clipRect:item.clipRect,roundedClips:item.roundedClips};
        let cached=clippedCanvasPixels.get(resource);
        if(!cached||!Bun.deepEquals(cached.key,key)){
          const surface=makeRasterSurface(CanvasKit,drawWidth,drawHeight);
          if(!surface) return null;
          try{
            const canvas=surface.getCanvas();canvas.clear(CanvasKit.TRANSPARENT);
            paintDisplayList(canvas,{...list,images:list.images,items:[item]},view,scale);
            surface.flush();
            cached={key,pixels:rasterReadback.readSurface(surface,drawWidth,drawHeight,
              {premultiplied:true,allocate:bytes=>new Uint8Array(bytes)})};
          }finally{surface.dispose();}
          clippedCanvasPixels.set(resource,cached);
        }
        layers.push({pixels:cached.pixels,width:drawWidth,height:drawHeight,x,y,drawWidth,drawHeight});
      }else{
        let source=canvasPixels.get(resource);
        if(!source){source=rasterReadback.read(resource.image,resource.width,resource.height,
          {premultiplied:true,allocate:bytes=>new Uint8Array(bytes)});canvasPixels.set(resource,source);}
        layers.push({pixels:source,width:resource.width,height:resource.height,x,y,drawWidth,drawHeight});
      }
    }
    const composed=canvasComposer.compose(width,height,background,layers);
    const pixels=allocateFramePixels?.(composed.length)
      ??new Uint8Array(onFrame?new SharedArrayBuffer(composed.length):new ArrayBuffer(composed.length));
    pixels.set(composed);return pixels;
  }

  // A suffix of ungrouped rects, borders and glyphs can be replayed over
  // the fully composited background, including translucent backgrounds.
  function foregroundStart(list) {
    let i = list.items.length;
    while (i > 0) {
      const item = list.items[i-1];
      if (item.filters?.length || item.backgroundBlend ||
          !['drawText','border','fillRect'].includes(item.op)) break;
      i--;
    }
    return i;
  }

  // Look for a large fading overlay at the end of a nontrivial list. Take
  // at most one raster snapshot, only after seeing an actual opacity change
  // and only at a top-level layer boundary. Small updates use normal damage.
  function fadingOverlayStart(before, list, view) {
    const items = list.items;
    let start = 0;
    for (let i = items.length - 1; i >= 32; i--) {
      const item = items[i], path = item.filters;
      if (path?.length !== 1 || (item.op !== 'fillRect' && item.op !== 'border')) break;
      const group = path[0];
      if (group.opacity >= 1 || group.mask || group.blend || group.operations.length) break;
      if (item.op !== 'fillRect' || item.transform || item.backgroundBlend ||
          item.rect.width * item.rect.height < view.width * view.height / 2 ||
          items[i-1].filters?.[0]?.id === group.id) continue;
      const previous = before.items[i]?.filters?.[0];
      if (previous?.id === group.id && previous.opacity !== group.opacity) start = i;
    }
    if (start && items.some(draw => draw.canvas || draw.op === 'drawVideo' || draw.op === 'drawAudio' ||
        draw.op === 'backdropFilter' || draw.backgroundBlend)) return 0;
    return start;
  }

  function sameBackground(before, after, count) {
    if (!before || before.items.length < count || before.images.length !== after.images.length ||
        !before.images.every((resource,i) => resource === after.images[i])) return false;
    for (let i=0; i<count; i++)
      if (!Bun.deepEquals(before.items[i],after.items[i])) return false;
    return true;
  }

  /**
   * Conservative repaint damage, in document CSS pixels: the painted bounds of
   * every display item that changed, as it was and as it is. Null repaints the
   * whole tile.
   */
  function paintDamage(region) {
    const old = rasterized.list, next = page.displayList;
    // Reuse pixels only when the tile geometry and every page-wide input are stable.
    if (!rasterSurface || !Bun.deepEquals(rasterRegion, region)
      || rasterized.scale !== page.deviceScaleFactor || rasterized.background !== page.backgroundColor
      || rasterized.overlay !== overlayKey() || rasterized.frames !== framesVersion
      || rasterized.scrollX !== viewport.x || rasterized.scrollY !== viewport.y
      || !old || !next) return null;
    if (old !== next && rasterized.captionRevision !== captionRevision) return null;
    if (old === next && rasterized.captionRevision !== captionRevision) {
      const video=separableVideoItem(region);
      if (!video || video.fixed || video.transform || next.items.some(item => item.filters?.length || item.op === 'backdropFilter')) return null;
      const x=Math.max(region.x,Math.floor(video.bounds.x)-2), y=Math.max(region.y,Math.floor(video.bounds.y)-2);
      const right=Math.min(region.x+region.width,Math.ceil(video.bounds.x+video.bounds.width)+2);
      const bottom=Math.min(region.y+region.height,Math.ceil(video.bounds.y+video.bounds.height)+2);
      return right>x && bottom>y ? {x,y,right,bottom} : null;
    }
    const bg = retainedBackground;
    if (bg?.fade && bg.list === old && bg.fonts === fontKeys && old !== next &&
        old.images === next.images && old.items.length === next.items.length) {
      // refreshGroupOpacity shares every unchanged immutable command and
      // its resource table. Any rebuilt prefix invalidates the snapshot.
      let index = 0;
      while (index < bg.start && old.items[index] === next.items[index]) index++;
      if (index === bg.start && next.items[index - 1].filters?.[0]?.id !== next.items[index].filters?.[0]?.id) {
        return {x:region.x, y:region.y, right:region.x+region.width, bottom:region.y+region.height, foreground:index};
      }
    }
    if (bg && !bg.fade && bg.list === old && bg.fonts === fontKeys &&
        foregroundStart(next) === bg.start && sameBackground(old,next,bg.start)) {
      const suffix = list => ({items:list.items.slice(bg.start), images:list.images});
      const dirty = displayListDamage(suffix(old),suffix(next),region,page.deviceScaleFactor,viewport);
      if (dirty) return {...dirty,foreground:bg.start};
    }
    return displayListDamage(old, next, region, page.deviceScaleFactor, viewport);
  }

  // An opaque fixed header at the end of paint order can be copied onto
  // each compositor crop. Leave the document underneath fully painted so
  // scrolling in either direction never exposes an old copy of the header.
  function splitFixedHeader(list, width, scale, region) {
    if (embedded || !onFrame || page.hintsVisible) return null;
    const start = list.items.findIndex(item => item.fixed);
    if (start < 0) return null;
    const base = list.items[start];
    if (base.op !== 'fillRect' || base.rect.x !== 0 || base.rect.y !== 0 ||
        base.rect.width !== page.width || base.rect.height > page.height / 3 ||
        base.transform || base.filters?.length || base.clipRect || base.roundedClips?.length) return null;
    const height = Math.round(base.rect.height * scale);
    if (height < 1 || width * height > 1000000) return null;
    const suffix = list.items.slice(start);
    if (suffix.some(item => !item.fixed ||
        (item.bounds.y < page.height && item.bounds.y + item.bounds.height > base.rect.height) ||
        item.op === 'backdropFilter' || item.op === 'drawAudio' || item.op === 'drawVideo' ||
        item.filters?.some(group => group.blend)) ||
        visibleItems(list, region, viewport).some(item => item.canvas ||
          item.op === 'drawVideo' && !staticVideoFrame(item, list.images[item.image]))) return null;
    const body = {items:list.items.slice(0, start), images:list.images};
    if (lastTile?.fixedHeader && rasterized.list === list && rasterized.frames === framesVersion &&
        rasterized.scale === scale && rasterized.overlay === overlayKey() &&
        lastTile.pixelWidth === width && syncedViewport.height === page.height) {
      return {header:lastTile.fixedHeader, body};
    }
    // Include the rest of the viewport to detect glyph overhangs, shadows
    // and antialiasing below the strip before accepting an opaque copy.
    const rows = Math.round(page.height * scale);
    if (width * rows > 4000000) return null;
    const surface = makeRasterSurface(CanvasKit, width, rows);
    if (!surface) return null;
    try {
      const canvas = surface.getCanvas();
      canvas.clear(CanvasKit.TRANSPARENT);
      const items = suffix.map(item => ({...item, fixed:false}));
      paintDisplayList(canvas, {items, images:list.images},
        {x:0, y:0, width:page.width, height:page.height}, scale);
      surface.flush();
      const bytes = rasterReadback.readSurface(surface, width, rows, {allocate:n => new Uint8Array(n)});
      const words = new Uint32Array(bytes.buffer, bytes.byteOffset, width * rows);
      if (!opaquePixelRows(words, 0, width, height, width)) return null;
      // A fractional border may antialias across the next device row.
      for (let i = width * (height + 1); i < words.length; i++) if (words[i]) return null;
      return {
        header:{width, height, pixels:bytes.slice(0, width * (height + 1) * 4)},
        body,
      };
    } finally { surface.dispose(); }
  }

  /** Rasterizes a page rectangle (CSS pixels) into RGBA pixels. */
  function rasterTile(region) {
    // Prepaint can run before a queued canvas/image repaint. Refresh native
    // snapshots here too: the old display list may hold a released image.
    refreshPaintResources();
    const scale = page.deviceScaleFactor;
    const pixelWidth = Math.max(1, Math.round(region.width * scale));
    const pixelHeight = Math.max(1, Math.round(region.height * scale));
    // Canvas snapshots are layers in Land's unmodified TS compositor. Static
    // DOM below/above them is rasterized only when its own inputs change.
    const direct = composeCanvasLayers(region,pixelWidth,pixelHeight);
    if(direct){
      rasterRegion=null;
      page.needsPaint=false;
      rasterized={list:page.displayList,captionRevision,overlay:overlayKey(),background:page.backgroundColor,scale,
        scrollX:viewport.x,scrollY:viewport.y,frames:framesVersion};
      trace?.(`${page.url}: direct canvas composition ${pixelWidth}x${pixelHeight}`);
      return {pixels:direct,pixelWidth,pixelHeight,x:region.x,y:region.y,width:region.width,height:region.height,
        scale,background:backgroundBytes(page.backgroundColor),videoLayer:null};
    }
    // The independent compositor already reconstructs an opaque video from
    // black/white masks. Reuse that path for the ordinary tile too, avoiding
    // a large Skia image upscale and a second black pass on each UI repaint.
    const blackPlan = blackVideoPlan(region);
    const split = !blackPlan && splitFixedHeader(page.displayList, pixelWidth, scale, region);
    // The surface only changes representation when entering or leaving
    // split composition. Otherwise the usual conservative damage still applies.
    const damage = Boolean(split) === Boolean(lastTile?.fixedHeader) ? paintDamage(region) : null;
    const staticLayer = lastTile?.videoLayer && staticVideoLayers.get(lastTile.videoLayer);
    if (damage && blackPlan && staticLayer?.resource === blackPlan.resource &&
        staticLayer.id === blackPlan.presentationId &&
        rasterized.list === page.displayList && rasterized.captionRevision !== captionRevision) {
      const videoLayer = withVideoCaptions(staticLayer, pixelWidth, pixelHeight, scale);
      const pixels = allocateFramePixels?.(videoLayer.base.length) ?? new Uint8Array(onFrame && !embedded
        ? new SharedArrayBuffer(videoLayer.base.length) : videoLayer.base.length);
      pixels.set(videoLayer.base);
      compositeVideoPixels({...lastTile, videoLayer}, blackPlan.frame, pixels, "rgba");
      rasterized.captionRevision = captionRevision;
      page.needsPaint = false;
      trace?.(`${page.url}: composed video captions from retained page layers`);
      return {...lastTile, pixels, videoLayer};
    }
    if (damage) trace?.(`${page.url}: paint damage ${damage.right-damage.x}x${damage.bottom-damage.y}`);
    if (!rasterSurface || rasterSurfaceWidth !== pixelWidth || rasterSurfaceHeight !== pixelHeight) {
      // MakeSurface owns a malloc-backed pixel buffer; delete() alone leaks it.
      rasterSurface?.dispose();
      rasterSurface = makeRasterSurface(CanvasKit,pixelWidth,pixelHeight);
      rasterSurfaceWidth = pixelWidth;
      rasterSurfaceHeight = pixelHeight;
    }
    const surface = rasterSurface;
    if (!surface) throw new Error(`Unable to create a ${pixelWidth}x${pixelHeight} CanvasKit surface`);
    const canvas = surface.getCanvas();
    canvas.save();
    if (damage) canvas.clipRect(CanvasKit.LTRBRect(
      Math.floor((damage.x-region.x)*scale), Math.floor((damage.y-region.y)*scale),
      Math.ceil((damage.right-region.x)*scale), Math.ceil((damage.bottom-region.y)*scale),
    ), CanvasKit.ClipOp.Intersect, false);
    // Clear and replay all layers inside the damage, including backgrounds
    // and foreground occluders. Transparent canvas pixels must not leave trails.
    if (damage?.foreground === undefined || blackPlan) canvas.clear(canvasColor(CanvasKit, page.backgroundColor));
    // Every item is offered, not only those whose bounds meet the damage: glyphs
    // and strokes overhang their bounds, and the clip already keeps paint inside.
    currentFade = null;
    const captionDamage = damage && rasterized.list === page.displayList && rasterized.captionRevision !== captionRevision;
    const dirtyView = captionDamage
      ? {x:damage.x-2,y:damage.y-2,width:damage.right-damage.x+4,height:damage.bottom-damage.y+4}
      : region;
    if (damage?.foreground !== undefined && !blackPlan) {
      const paint = new CanvasKit.Paint();
      paint.setBlendMode(CanvasKit.BlendMode.Src);
      try { canvas.drawImage(retainedBackground.image,0,0,paint); } finally { paint.delete(); }
      const list = page.displayList;
      paintDisplayList(canvas,{items:list.items.slice(damage.foreground),images:list.images},region,scale);
      retainedBackground.list = list;
      trace?.('retained background restored inside paint damage');
    } else {
      clearRetainedBackground();
      paintDisplayList(canvas, split?.body ?? page.displayList, region, scale, blackPlan ? {resource:blackPlan.resource,white:false,omitCaptions:blackPlan.separateCaptions} : null, dirtyView, !split && !damage && !blackPlan ? surface : null);
    }
    if (previousFade?.snapshot !== currentFade?.snapshot) clearFade();
    previousFade = currentFade;
    currentFade = null;
    drawHints(canvas, region);
    canvas.restore();
    surface.flush();
    let pixels;
    {
      const left=damage?Math.max(0,Math.floor((damage.x-region.x)*scale)):0;
      const top=damage?Math.max(0,Math.floor((damage.y-region.y)*scale)):0;
      const right=damage?Math.min(pixelWidth,Math.ceil((damage.right-region.x)*scale)):pixelWidth;
      const bottom=damage?Math.min(pixelHeight,Math.ceil((damage.bottom-region.y)*scale)):pixelHeight;
      pixels = rasterReadback.readSurface(surface, pixelWidth, pixelHeight, damage && lastTile
        ? {previous:lastTile.pixels,reuseDamage:!blackPlan && !lastTile.videoLayer,region:{x:left,y:top,width:right-left,height:bottom-top}} : undefined);
    }
    const videoLayer = makeVideoLayer(canvas, surface, region, scale, pixelWidth, pixelHeight, pixels, blackPlan);
    if (blackPlan && !videoLayer) {
      // An injected callback may invalidate presentation during the paint.
      // Recover the ordinary pixels before publishing an unlayered tile.
      canvas.save();
      try {
        canvas.clear(canvasColor(CanvasKit, page.backgroundColor));
        paintDisplayList(canvas, page.displayList, region, scale);
        drawHints(canvas, region);
      } finally { canvas.restore(); }
      surface.flush();
      pixels = rasterReadback.readSurface(surface, pixelWidth, pixelHeight);
    }
    page.needsPaint = false;
    rasterRegion = {...region};
    rasterized = {
      videoFrames: snapshotVideoFrames(page.displayList),
      list: page.displayList, captionRevision, overlay: overlayKey(), background: page.backgroundColor, scale: page.deviceScaleFactor,
      scrollX: viewport.x, scrollY: viewport.y, frames: framesVersion,
    };
    return {
      pixels,
      pixelWidth,
      pixelHeight,
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height,
      scale,
      background: backgroundBytes(page.backgroundColor),
      videoLayer,
      fixedHeader: split?.header,
    };
  }

  function publish(tile) {
    lastTile = tile;
    tileSerial++;
    syncedViewport = { width: page.width, height: page.height, contentWidth: viewport.contentWidth, contentHeight: viewport.contentHeight };
    if (viewport.x !== syncedScroll.x || viewport.y !== syncedScroll.y) {
      scrollEpoch++;
      syncedScroll = { x: viewport.x, y: viewport.y };
    }
    onFrame?.({
      tile,
      viewport: { width: page.width, height: page.height },
      content: { width: viewport.contentWidth, height: viewport.contentHeight },
      scroll: { ...syncedScroll },
      scrollEpoch,
    });
  }

  /** The region the idle prepaint covers: half a viewport above, one below. */
  function prepaintRegion() {
    const width = Math.max(1, Math.floor(page.width));
    const height = Math.max(1, Math.floor(page.height));
    const top = Math.max(0, Math.floor(viewport.y - height / 2));
    const bottom = Math.max(top + height, Math.min(Math.ceil(viewport.contentHeight), Math.ceil(viewport.y + height * 2)));
    return { x: viewport.x, y: top, width, height: bottom - top };
  }

  // Outward rounding of both edges can make a fractional scroll position
  // require an extra row. Do not alternate between viewport and expanded
  // surfaces on each animation tick just because of that row.
  function reusableRegion(region) {
    return tileCovers(lastTile, region) && lastTile.height <= Math.ceil(region.height * 2.5) + 1;
  }

  function tileCovers(tile, region) {
    return tile && tile.scale === page.deviceScaleFactor
      && tile.x === region.x && tile.width === region.width
      && tile.y <= region.y && tile.y + tile.height >= region.y + region.height;
  }

  /** After a paint or a compositor scroll, rasterize around the viewport once this thread is idle. */
  function schedulePrepaint(delay = 30) {
    if (disposedRenderer || !onFrame || embedded) return;
    hostClearTimeout(prepaintTimer);
    prepaintTimer = hostSetTimeout(() => {
      prepaintTimer = null;
      // Prepaint may run before the normal frame timer. It must not publish
      // a script's intermediate offset before that frame's rAF callbacks.
      if (scriptScrollPending) { refresh(); return; }
      const width = Math.max(1, Math.floor(page.width));
      const height = Math.max(1, Math.floor(page.height));
      // DOMContentLoaded unblocks visible frames, but async and inserted
      // scripts can still replace whole subtrees. Avoid paying to raster
      // the next screen on every such change while this one is covered.
      // Retry even if that work proves to be a no-op and never calls render.
      // A stalled load backs off to one cheap check per second; a new paint
      // or scroll resets the usual 30ms delay. Scrolling outside the tile
      // still paints at that delay, using the current layout if necessary.
      if ((page.loading || page.realm?.hasPendingScripts || page.dirty || page.needsPaint || frameTimer)
        && tileCovers(lastTile, { x: viewport.x, y: viewport.y, width, height })) {
        schedulePrepaint(Math.min(1000, Math.max(100, delay * 2)));
        return;
      }
      // Still covered with a quarter viewport to spare in both directions
      // (as far as the page goes).
      const top = Math.max(0, viewport.y - height / 4);
      const bottom = Math.max(viewport.y + height, Math.min(viewport.contentHeight, viewport.y + height * 1.25));
      if (tileCovers(lastTile, { x: viewport.x, y: top, width, height: bottom - top })) {
        if (sameRasterInput()) return;
        // A changed overlay needs new pixels, not a moving raster origin.
        if (reusableRegion({x:viewport.x,y:viewport.y,width,height})) {
          publish(rasterTile({x:lastTile.x, y:lastTile.y, width, height:lastTile.height}));
          return;
        }
      }
      publish(rasterTile(prepaintRegion()));
    }, delay);
  }

  /** A rendering opportunity for DOM changes nobody has asked to see yet. */
  function scheduleFrame(animation = false) {
    if (disposedRenderer || !onFrame || frameTimer || page.loading) return;
    frameTimer = hostSetTimeout(() => {
      frameTimer = null;
      refresh(true, !animation);
    // Coalesce ordinary mutations for the configured minimum interval.
    // Expensive style/layout rebuilds retain a longer idle window so related script mutations can settle
    // instead of continuously rebuilding a large document.
    // A previous expensive reflow must not permanently throttle Canvas-only
    // animation, which does not need another layout pass.
    // CSS animation samples are already paced and must not inherit the
    // mutation-settling delay, which skips most of a short drop/bounce.
    }, Math.max(renderMinInterval, !animation && page.dirty ? lastRebuildMs * 2 : 0));
  }

  // A completed worker bitmap, like the end of a page animation callback,
  // is ready for composition. Preserve the page's frame pacing for bursts.
  function paintReadyFrame(renderingOpportunity = false) {
    if (disposedRenderer || page.loading || !onFrame || flushingScrollFrame) return false;
    // The callback batch and its microtasks have finished. Its pending DOM
    // changes can use this rendering opportunity instead of a second timer.
    // A geometry read or ResizeObserver pass can finish layout while the
    // resulting pixels are still pending. Present them in the same frame.
    const ready = renderingOpportunity && frameTimer && (page.dirty || page.needsPaint)
      || !page.dirty && (page.resourcePaintDirty || page.dirtyCanvas) && page.needsPaint;
    if (!ready) return false;
    const now = hostPerformance.now();
    if (now - lastAnimationPaint < renderMinInterval) return false;
    lastAnimationPaint = now;
    hostClearTimeout(frameTimer);
    frameTimer = null;
    return refresh(renderingOpportunity);
  }

  // A script task ahead of the next frame timer can keep an already decoded
  // background invisible. Batch the current promise reactions and present it
  // before that task. Leave the normal timer armed for closely spaced bursts,
  // pending scroll callbacks and documents still loading.
  function scheduleBackgroundPaint(document) {
    scheduleFrame();
    if (!frameTimer || page.loading || pendingBackgroundPaint === document) return;
    pendingBackgroundPaint = document;
    hostQueueMicrotask(() => {
      if (pendingBackgroundPaint !== document) return;
      pendingBackgroundPaint = null;
      if (disposedRenderer || page.document !== document || scriptScrollPending || !page.resourcePaintDirty) return;
      const now = hostPerformance.now();
      if (now - lastRasterEnd < Math.max(32, renderMinInterval) ||
          page.dirty && now - lastBackgroundPaint < lastRebuildMs * 2) return;
      if (paintReadyFrame(true)) lastBackgroundPaint = hostPerformance.now();
    });
  }

  /** The viewport as an encoded image (base64), cut from the latest tile. */
  async function viewportPng({ format = "png", quality = 80, optimizeForSpeed = false, clip } = {}) {
    if (!lastTile) return "";
    if (format === 'rgba' || format === 'bgra') {
      const {pixels,width,height} = captureViewport(lastTile, viewport.x, viewport.y, page.width, page.height,clip);
      return rawFrame(pixels,width,height,format);
    }
    const key = `${tileSerial}:${viewport.x}:${viewport.y}:${page.width}:${page.height}:${format}:${quality}:${optimizeForSpeed}:${JSON.stringify(clip)}`;
    return captures.get(key, () => {
      const { pixels, width, height } = captureViewport(lastTile, viewport.x, viewport.y, page.width, page.height,clip);
      return encodeImageBase64(pixels, width, height, { format, quality, optimizeForSpeed });
    });
  }

  /** Rasterizes display items intersecting the viewport onto a CanvasKit canvas. */
  const paintFailures = new Set();
  const plainRadialKeys = new Set(['op', 'nodeId', 'rect', 'bounds', 'radii', 'gradient', 'fixed', 'backgroundBlend']);
  const backdropPrefixOps = new Set(['drawImage', 'drawBackgroundImage', 'drawSvg', 'fillRect', 'border', 'drawText', 'drawShadow', 'backdropFilter']);

  function paintDisplayList(canvas, displayList, view, scale, videoOverride = null, dirtyView = view, fullTileSurface = null, filteringImage = false) {
    if (!displayList) return;
    const pixel = (value) => Math.round(value * scale);
    const deviceRect = (rect) => CanvasKit.XYWHRect(
      pixel(rect.x - view.x), pixel(rect.y - view.y), pixel(rect.width), pixel(rect.height),
    );
    const deviceRRect = (rect, radii) => radii && (radii.x > 0 || radii.y > 0)
      ? roundedRect(deviceRect(rect), radii, scale)
      : null;
    const bitmapSampling = item => item.imageRendering && item.imageRendering !== "auto" && item.imageRendering !== "optimizequality"
      ? CanvasKit.FilterMode.Nearest : CanvasKit.FilterMode.Linear;
    function backgroundPattern(item, draw) {
      const tile = CanvasKit.XYWHRect(0, 0, item.tile.width * scale, item.tile.height * scale);
      const period = CanvasKit.XYWHRect(0, 0, (item.tile.width + (item.gapX ?? 0)) * scale,
        (item.tile.height + (item.gapY ?? 0)) * scale);
      const origin = CanvasKit.Matrix.translated((item.tile.x - view.x) * scale, (item.tile.y - view.y) * scale);
      const recorder = new CanvasKit.PictureRecorder();
      const recording = recorder.beginRecording(period);
      draw(recording, tile);
      const picture = recorder.finishRecordingAsPicture();
      const shader = picture.makeShader(item.repeatX ? CanvasKit.TileMode.Repeat : CanvasKit.TileMode.Decal,
        item.repeatY ? CanvasKit.TileMode.Repeat : CanvasKit.TileMode.Decal, CanvasKit.FilterMode.Linear, origin, period);
      picture.delete();
      recorder.delete();
      return shader;
    }
    const fillPaint = (item) => {
      const paint = new CanvasKit.Paint();
      if (item.radii && (item.radii.x > 0 || item.radii.y > 0)) paint.setAntiAlias(true);
      let shader = item.gradient ? gradientShader(item.gradient, item.tile ?? view, scale) : null;
      if (shader && item.tile) {
        paint.setShader(shader);
        shader.delete();
        shader = backgroundPattern(item, (recording, tile) => recording.drawRect(tile, paint));
      }
      if (shader) {
        paint.setShader(shader);
        shader.delete(); // SkPaint retains its own reference.
      } else paint.setColor(canvasColor(CanvasKit, item.color));
      return paint;
    };
    const drawBox = (rect, radii, paint, target = canvas) => {
      const rounded = deviceRRect(rect, radii);
      if (rounded) target.drawRRect(rounded, paint);
      else target.drawRect(deviceRect(rect), paint);
    };
    const paintItems = dirtyView !== view
      ? videoMaskItems(displayList, view, dirtyView, viewport)
      : visibleItems(displayList, dirtyView, viewport);
    function deviceTransform(matrix) {
      const {a, b=0, c=0, d, e, f} = matrix;
      return [a, c, ((a - 1) * view.x + c*view.y + e) * scale,
        b, d, (b*view.x + (d - 1) * view.y + f) * scale, 0, 0, 1];
    }
    function applyTransform(matrix) {
      canvas.concat(deviceTransform(matrix));
    }
    const groups = [];
    // An integral, gapless repeating tile of one color has no texture edge
    // to interpolate. Keep fractional tiles and transformed/luminance masks
    // on the original picture-shader path.
    function solidMaskColor(layer, transform) {
      const tile = layer.tile, gradient = layer.gradient;
      return !transform && !layer.luminance && tile && gradient?.type === 'linear' && !gradient.repeating &&
        (gradient.x0 !== gradient.x1 || gradient.y0 !== gradient.y1) &&
        !layer.gapX && !layer.gapY && layer.repeatX && layer.repeatY &&
        tile.width > 0 && tile.height > 0 &&
        Number.isInteger(tile.width * scale) && Number.isInteger(tile.height * scale) &&
        gradient.stops.length > 1 && gradient.stops.length <= 16 && gradient.stops.every(stop => stop.color === gradient.stops[0].color)
        ? gradient.stops[0].color : null;
    }
    // These layers act on each pixel independently. Transparent input remains
    // transparent, including through the CSS color matrices and mask composite.
    function clipPointwiseGroup(group, first, level) {
      // Bound an untransformed canvas layer to its draw. A larger damage
      // clip would otherwise move the layer origin and can change rounding
      // at nearest-neighbor sampling ties.
      const only = paintItems[first];
      if (only.canvas && !only.transform && !only.fixed && !group.mask && !group.blend &&
          !group.operations.length && only.filters.length === 1 &&
          paintItems[first + 1]?.filters?.[level]?.id !== group.id) {
        canvas.clipRect(deviceRect(only.rect), CanvasKit.ClipOp.Intersect, false);
        return;
      }
      let left = Infinity, top = Infinity, right = 0, bottom = 0;
      let rectangular = true;
      let solidFills = group.opacity < 1 && !group.mask && !group.blend && !group.operations.length;
      for (let j = first; j < paintItems.length; j++) {
        const draw = paintItems[j];
        if (draw.filters?.[level]?.id !== group.id) break;
        // Pointwise descendant layers cannot spread paint outside the draw.
        if (draw.filters.length > 1 && (!group.mask || draw.filters.some(layer =>
          layer.operations.some(op => op.name === 'blur' || op.name === 'drop-shadow')))) return;
        if ((draw.fixed && (viewport.x !== 0 || viewport.y !== 0)) ||
            draw.transform || draw.backgroundBlend || draw.op === 'backdropFilter') return;
        solidFills &&= draw.op === 'fillRect' && !draw.gradient;
        const source = draw.op === 'fillRect' ? draw.rect : draw.clipRect;
        if (!source) return;
        const rect = deviceRect(source);
        left = Math.min(left, rect[0]);
        top = Math.min(top, rect[1]);
        rectangular &&= !draw.roundedClips?.length && !(draw.radii?.x || draw.radii?.y);
        right = Math.max(right, rect[2]);
        bottom = Math.max(bottom, rect[3]);
      }
      // A translucent solid rectangle has no shader sampling or outsets.
      // Bound the saved layer on all four sides: a 1px divider at the
      // bottom of the viewport only needs one row. Retain the actual layer
      // so overlapping fills and premultiplied alpha round exactly as before.
      if (solidFills && rectangular) {
        canvas.clipRect(CanvasKit.LTRBRect(left, top, right, bottom), CanvasKit.ClipOp.Intersect, false);
        return;
      }
      // Tiled masks can sample differently when the layer origin moves. For
      // multiple layers, only trim axis-aligned, full-clip gradient tiles with
      // integral device dimensions so their sampling grid stays aligned.
      const layers = group.mask?.layers;
      // Uniform tiles no longer depend on the layer origin, even when the
      // mask clip has rounded corners. Preserve the existing conservative
      // 64-pixel alignment while avoiding the empty area above the content.
      const solidLayers = !group.mask?.transform && layers?.length && layers.every(layer => solidMaskColor(layer, null));
      const localMask = solidLayers || rectangular && layers?.length && layers.every(layer => {
        const clip = layer.clip;
        if (layer.parts || layer.luminance || clip?.radii?.x || clip?.radii?.y) return false;
        if (layers.length === 1) return true;
        const tile = layer.tile, rect = clip?.rect;
        const gradient = layer.gradient;
        return gradient?.type === 'linear' && (gradient.x0 === gradient.x1 || gradient.y0 === gradient.y1) && tile && rect &&
          Number.isInteger(tile.width * scale) && Number.isInteger(tile.height * scale) &&
          tile.x === rect.x && tile.y === rect.y && tile.width === rect.width && tile.height === rect.height;
      });
      // A repeated radial tile with constant alpha only varies in color.
      // Its rounded clip still contributes coverage, so retain the mask draw.
      const layer = layers?.length === 1 && layers[0];
      const tile = layer?.tile, clip = layer?.clip?.rect;
      const radialAlpha = tile && clip && !layer.luminance && layer.repeatX && layer.repeatY &&
        !layer.gapX && !layer.gapY && tile.x === clip.x && tile.y === clip.y &&
        tile.width === clip.width && tile.height === clip.height && layer.gradient?.type === 'radial' && layer.gradient.stops.every(stop => canvasColor(CanvasKit, stop.color)[3] === 1);
      canvas.clipRect(CanvasKit.LTRBRect(radialAlpha ? Math.max(0, Math.floor(left / 64) * 64) : 0,
        localMask || radialAlpha ? Math.max(0, Math.floor(top / 64) * 64) : 0, right, bottom), CanvasKit.ClipOp.Intersect, false);
    }
    function drawGradientMask(layer, transform, target = canvas) {
      // A tiled gradient records a SkPicture. Reuse that read-only paint
      // across repaints with identical shader inputs, even after relayout.
      const tile = layer.tile;
      const periodWidth = tile && Math.ceil((tile.width + (layer.gapX ?? 0)) * scale);
      const periodHeight = tile && Math.ceil((tile.height + (layer.gapY ?? 0)) * scale);
      const cacheable = periodWidth > 0 && periodHeight > 0 && periodWidth * periodHeight <= 262144
        && layer.gradient.stops.length <= 16;
      // Inside one pixel-aligned tile a linear gradient can be sampled
      // directly. Fractional placement along the gradient axis instead blends
      // adjacent picture texels, including across the repeated tile boundary.
      const gradient = layer.gradient, rect = layer.clip?.rect;
      const horizontal = gradient.y0 === gradient.y1;
      const axisLength = Math.abs(horizontal ? gradient.x1 - gradient.x0 : gradient.y1 - gradient.y0) * scale;
      const direct = cacheable && !transform && gradient.type === 'linear' && !gradient.repeating && rect &&
        tile.x === rect.x && tile.y === rect.y && tile.width === rect.width && tile.height === rect.height &&
        !layer.gapX && !layer.gapY && layer.repeatX && layer.repeatY &&
        Number.isInteger(tile.width * scale) && Number.isInteger(tile.height * scale) &&
        (horizontal ? Number.isInteger((tile.x - view.x) * scale)
          : gradient.x0 === gradient.x1 && Number.isInteger((tile.y - view.y) * scale)) &&
        // At an abrupt stop, a rounding difference can select the opposite
        // color. Keep picture sampling for transitions narrower than a pixel.
        gradient.stops.every((stop, i, stops) => i === 0 || (stop.offset - stops[i - 1].offset) * axisLength >= 1);
      const solid = solidMaskColor(layer, transform);
      const key = cacheable && JSON.stringify([layer.gradient, layer.color, tile, layer.radii, layer.gapX, layer.gapY,
        layer.repeatX, layer.repeatY, scale, view.x, view.y, direct, Boolean(solid)]);
      let paint = cacheable && gradientMaskPaints.get(key);
      if (!paint) {
        paint = fillPaint(solid ? {...layer, tile:null, gradient:null, color:solid}
          : direct ? {...layer, tile:null} : layer);
        if (cacheable) {
          if (gradientMaskPaints.size >= 8) {
            const oldest = gradientMaskPaints.keys().next().value;
            gradientMaskPaints.get(oldest).delete();
            gradientMaskPaints.delete(oldest);
          }
          gradientMaskPaints.set(key, paint);
        }
      }
      try {
        if (layer.clip) drawBox(layer.clip.rect, layer.clip.radii, paint, target);
        else target.drawPaint(paint);
      } finally { if (!cacheable) paint.delete(); }
    }
    // Consecutive paints can change the content under a stationary CSS mask.
    // Retain only the mask pixels. Match the temporary layer's device origin
    // so fractional gradient stops and repeated tiles sample the same texels.
    function drawCachedGradientMask(mask, composite) {
      const layers = mask.layers;
      if (mask.transform || !layers.length || layers.length > 3 || !layers.every(layer =>
        layer.gradient && layer.gradient.stops.length <= 16 && layer.clip?.rect && !layer.luminance)) return false;
      const matrix = canvas.getTotalMatrix();
      if (!matrix.every((value, i) => value === (i % 4 === 0 ? 1 : 0))) return false;
      const clip = canvas.getDeviceClipBounds();
      const width = clip[2] - clip[0], height = clip[3] - clip[1];
      if (width <= 0 || height <= 0 || width * height > 2097152) return false;
      // Every eligible layer is clipped to its finite box. Outside their
      // union the final mask is transparent, regardless of composition.
      let left = clip[2], top = clip[3], right = clip[0], bottom = clip[1];
      for (const layer of layers) {
        const rect = deviceRect(layer.clip.rect);
        left = Math.min(left, Math.floor(rect[0]) - 2);
        top = Math.min(top, Math.floor(rect[1]) - 2);
        right = Math.max(right, Math.ceil(rect[2]) + 2);
        bottom = Math.max(bottom, Math.ceil(rect[3]) + 2);
      }
      left = Math.max(clip[0], Math.min(clip[2], left));
      top = Math.max(clip[1], Math.min(clip[3], top));
      right = Math.max(left, Math.min(clip[2], right));
      bottom = Math.max(top, Math.min(clip[3], bottom));
      if ((right - left) * (bottom - top) * 4 >= width * height || right <= left || bottom <= top) {
        [left, top, right, bottom] = clip;
      }
      // Only the retained mask bounds and sampling origin affect these pixels.
      // Changing transparent space to the right/bottom must not rebuild them.
      const bounded = left !== clip[0] || top !== clip[1] || right !== clip[2] || bottom !== clip[3];
      const key = JSON.stringify([layers, view.x, view.y, scale, clip[0], clip[1],
        bounded ? [left, top, right, bottom] : [clip[2], clip[3]]]);
      let image = gradientMaskImages.get(key);
      if (!image) {
        // A small mask far from the tile origin otherwise restores a large
        // temporary layer on its first draw. Capture it while there is spare
        // capacity, without evicting any established snapshot.
        const pixels = (right - left) * (bottom - top);
        const eager = bounded && pixels <= 32768 && gradientMaskImages.size < 8 && gradientMaskPixels + pixels <= 6291456;
        if (!gradientMaskCandidates.delete(key) && !eager) {
          if (gradientMaskCandidates.size >= 32) gradientMaskCandidates.delete(gradientMaskCandidates.values().next().value);
          gradientMaskCandidates.add(key);
          return false;
        }
        const surface = makeRasterSurface(CanvasKit, width, height);
        if (!surface) return false;
        try {
          const target = surface.getCanvas();
          target.translate(-clip[0], -clip[1]);
          if (!(bounded && pixels <= 32768 && layers.length === 2 && layers[0].composite === 'exclude' &&
            drawExcludedPair(layers, surface, target, clip, left, top, right, bottom))) {
            drawMaskLayers(mask, target);
          }
          surface.flush();
          image = surface.makeImageSnapshot(new Int32Array([left - clip[0], top - clip[1], right - clip[0], bottom - clip[1]]));
        } finally { surface.dispose(); }
        if (!image) return false;
        // Bounded snapshots keep composited rounded masks on their original
        // device sampling grid instead of re-rasterizing them on every paint.
        while (gradientMaskImages.size >= 8 || gradientMaskPixels + image.width() * image.height() > 6291456) {
          const oldest = gradientMaskImages.keys().next().value;
          const evicted = gradientMaskImages.get(oldest);
          gradientMaskPixels -= evicted.width() * evicted.height();
          evicted.delete();
          gradientMaskImages.delete(oldest);
        }
        gradientMaskImages.set(key, image);
        gradientMaskPixels += image.width() * image.height();
      }
      // Only the retained subset contains mask alpha. Clear the omitted
      // transparent strips, then apply the subset at its original device position.
      if (left === clip[0] && top === clip[1] && right === clip[2] && bottom === clip[3]) {
        canvas.drawImage(image, left, top, composite);
        return true;
      }
      const clear = new CanvasKit.Paint();
      clear.setBlendMode(CanvasKit.BlendMode.Clear);
      try {
        canvas.drawRect(CanvasKit.LTRBRect(clip[0], clip[1], clip[2], top), clear);
        canvas.drawRect(CanvasKit.LTRBRect(clip[0], bottom, clip[2], clip[3]), clear);
        canvas.drawRect(CanvasKit.LTRBRect(clip[0], top, left, bottom), clear);
        canvas.drawRect(CanvasKit.LTRBRect(right, top, clip[2], bottom), clear);
      } finally { clear.delete(); }
      canvas.save();
      try {
        canvas.clipRect(CanvasKit.LTRBRect(left, top, right, bottom), CanvasKit.ClipOp.Intersect, false);
        canvas.drawImage(image, left, top, composite);
      } finally { canvas.restore(); }
      return true;
    }
    // Xor with a transparent source leaves the destination intact. Rasterize
    // both layers at their original device origin (moving it changes rounded
    // edge coverage), but blend only the retained part of the source.
    function drawExcludedPair(layers, surface, target, clip, left, top, right, bottom) {
      // Both gradients need the same device origin. Copy only the
      // bounded pixels and reuse the scratch surface for the second draw.
      const width = right - left, height = bottom - top;
      const pixels = Bun.allocUnsafe(width * height * 4);
      drawGradientMask(layers[0], null, target);
      surface.flush();
      const copied = copyRasterSurfacePixels(surface, pixels, {x:left - clip[0], y:top - clip[1],
        width, height, premultiplied:true});
      // Also clear on failure so the ordinary layer fallback starts clean.
      target.save();
      try {
        target.clipRect(CanvasKit.LTRBRect(left, top, right, bottom), CanvasKit.ClipOp.Intersect, false);
        target.clear(CanvasKit.TRANSPARENT);
      } finally { target.restore(); }
      if (!copied) return false;
      const image = CanvasKit.MakeImage({width, height, colorType:CanvasKit.ColorType.RGBA_8888,
        alphaType:CanvasKit.AlphaType.Premul, colorSpace:CanvasKit.ColorSpace.SRGB}, pixels, width * 4);
      if (!image) return false;
      const paint = new CanvasKit.Paint();
      try {
        drawGradientMask(layers[1], null, target);
        paint.setBlendMode(CanvasKit.BlendMode.Xor);
        target.drawImage(image, left, top, paint);
      } finally { paint.delete(); image.delete(); }
      return true;
    }
    function drawMaskSource(layer,transform,target) {
      if (layer.op === 'drawBackgroundImage' && !layer.clip) {
        const resource = displayList.images[layer.image];
        const shader = backgroundPattern(layer, (recording, dest) => recording.drawImageRectOptions(resource.image,
          CanvasKit.XYWHRect(0, 0, resource.width, resource.height), dest, bitmapSampling(layer), CanvasKit.MipmapMode.None, null));
        const paint = new CanvasKit.Paint();
        paint.setShader(shader);
        try { target.drawPaint(paint); } finally { paint.delete(); shader.delete(); }
      } else if (layer.op === 'drawBackgroundImage') {
        target.save();
        const rounded = deviceRRect(layer.clip.rect, layer.clip.radii);
        if (rounded) target.clipRRect(rounded, CanvasKit.ClipOp.Intersect, true);
        else target.clipRect(deviceRect(layer.clip.rect), CanvasKit.ClipOp.Intersect, false);
        try { paintItem(layer); } finally { target.restore(); }
      }
      else if (layer.gradient) drawGradientMask(layer, transform, target);
    }
    function drawMaskLayers(mask, target = canvas) {
      if (mask.transform) target.concat(deviceTransform(mask.transform));
      for (let i = mask.layers.length - 1; i >= 0; i--) {
        const layer = mask.layers[i];
        const mode = i === mask.layers.length - 1 ? 'add' : layer.composite;
        const grouped = layer.parts || layer.luminance || mode !== 'add';
        if (grouped) {
          const paint = new CanvasKit.Paint();
          const filter = layer.luminance ? CanvasKit.ColorFilter.MakeLuma() : null;
          if (filter) paint.setColorFilter(filter);
          if (mode !== 'add') {
            const blend = {subtract:'SrcOut', intersect:'SrcIn', exclude:'Xor'}[mode];
            paint.setBlendMode(CanvasKit.BlendMode[blend]);
          }
          target.saveLayer(paint);
          filter?.delete();
          paint.delete();
        }
        try {
          if(!layer.parts)drawMaskSource(layer,mask.transform,target);
          else for(const part of layer.parts){
            const contribution=new CanvasKit.Paint();
            contribution.setAlphaf(part.weight);
            contribution.setBlendMode(CanvasKit.BlendMode.Plus);
            target.saveLayer(contribution);
            contribution.delete();
            try { drawMaskSource(part,mask.transform,target); } finally { target.restore(); }
          }
        } finally { if (grouped) target.restore(); }
      }
    }
    function finishGroup() {
      const {saved, mask, maskDepth} = groups.pop();
      if (mask) {
        canvas.restoreToCount(maskDepth);
        const composite = new CanvasKit.Paint();
        composite.setBlendMode(CanvasKit.BlendMode.DstIn);
        try {
          if (!drawCachedGradientMask(mask, composite)) {
            canvas.saveLayer(composite);
            try { drawMaskLayers(mask); } finally { canvas.restore(); }
          }
        } finally { composite.delete(); }
      }
      canvas.restoreToCount(saved);
    }
    function clipItem(target, item) {
      if (item.clipRect) target.clipRect(deviceRect(item.clipRect), CanvasKit.ClipOp.Intersect, true);
      for (const clip of item.roundedClips ?? []) {
        target.clipRRect(deviceRRect(clip.rect, clip.radii), CanvasKit.ClipOp.Intersect, true);
      }
    }

    function svgDeviceRect(item) {
      return {x:(item.rect.x - view.x) * scale, y:(item.rect.y - view.y) * scale,
        width:item.rect.width * scale, height:item.rect.height * scale};
    }

    function transformedShadowInput(rect, matrix) {
      const [sx, shearX, tx, shearY, sy, ty] = matrix;
      const {x, y, width, height} = rect;
      const scaleX = Math.abs(sx), scaleY = Math.abs(sy);
      if (shearX !== 0 || shearY !== 0 || !(scaleX >= 0.25 && scaleX <= 4 && scaleY >= 0.25 && scaleY <= 4) ||
          ![x, y, x + width, y + height, tx, ty].every(value => Math.abs(value) < 65536) ||
          !(width > 0 && height > 0 && width * scaleX <= 100 && height * scaleY <= 100)) return null;
      // SVG clips to its viewport. Round out its transformed bounds and
      // leave room for float32 concatenation and antialiased clip edges.
      const x0 = x * sx + tx, x1 = (x + width) * sx + tx;
      const y0 = y * sy + ty, y1 = (y + height) * sy + ty;
      return CanvasKit.LTRBRect(Math.floor(Math.min(x0, x1)) - 2, Math.floor(Math.min(y0, y1)) - 2,
        Math.ceil(Math.max(x0, x1)) + 2, Math.ceil(Math.max(y0, y1)) + 2);
    }

    // Skia rasterizes the source of a filter into a device with an expanded
    // clip. Let it report that device origin: translating SVG coordinates
    // by hand can change antialiasing when the path matrix is rounded.
    function filterLayerPadding(filter) {
      const surface = makeRasterSurface(CanvasKit, 1, 1);
      if (!surface) return null;
      try {
        const probe = surface.getCanvas();
        const paint = new CanvasKit.Paint();
        try {
          paint.setImageFilter(filter);
          probe.saveLayer(paint);
          const [left, top, right, bottom] = probe.getDeviceClipBounds();
          probe.restore();
          // An offset drop shadow can expand the source farther on one side.
          // The top-left origin determines the translation of source pixels.
          return left < 0 && top < 0 && right >= 1 && bottom >= 1 ? [-left, -top] : null;
        } finally { paint.delete(); }
      } finally { surface.dispose(); }
    }

    function snapshotBlur(item, sigma, width, height, shadow = null, transform = null, transformedInput = null) {
      const filter = shadow
        ? CanvasKit.ImageFilter.MakeDropShadow(shadow.x * scale, shadow.y * scale, sigma, sigma, canvasColor(CanvasKit, shadow.color), null)
        : CanvasKit.ImageFilter.MakeBlur(sigma, sigma, CanvasKit.TileMode.Decal, null);
      const svgRect = shadow && svgDeviceRect(item);
      try {
        const input = transformedInput ?? (svgRect ? CanvasKit.LTRBRect(Math.floor(svgRect.x), Math.floor(svgRect.y),
          Math.ceil(svgRect.x + svgRect.width), Math.ceil(svgRect.y + svgRect.height)) : deviceRect(item.rect));
        const bounds = filter.getOutputBounds(input);
        const x = Math.max(0, bounds[0]), y = Math.max(0, bounds[1]);
        const right = Math.min(width, bounds[2]), bottom = Math.min(height, bounds[3]);
        const bytes = (right - x) * (bottom - y) * 4;
        // Keep the full tile dimensions for transformed draws so their source
        // clips and raster origins match the ordinary filter layer.
        const surfaceWidth = transform ? width : right;
        const surfaceHeight = transform ? height : bottom;
        if (right <= x || bottom <= y || bytes > blurByteLimit || surfaceWidth * surfaceHeight > 4_000_000) return null;
        // Filter a small SVG or rounded fill after its clips have been drawn
        // into device pixels. The integer offset preserves the raster origin
        // for antialiased paths and rounded clips.
        const roundedFill = !shadow && (item.roundedClips?.length || item.radii?.x || item.radii?.y);
        // A rounded fill can lose part of its halo at a tile edge. The
        // source and its antialiasing border must still fit in the tile.
        const interior = x > 0 && y > 0 && (shadow
          ? sigma <= 2 && right < width && bottom < height
          : roundedFill && sigma >= 0.5 && input[2] + 2 <= width && input[3] + 2 <= height)
          && surfaceWidth * surfaceHeight > 8 * (bytes / 4);
        let padding = interior ? filterLayerPadding(filter) : null;
        if (padding && (surfaceWidth + 2 * padding[0]) * (surfaceHeight + 2 * padding[1]) > 4_000_000) padding = null;
        const padX = padding?.[0] ?? 0, padY = padding?.[1] ?? 0;
        const surface = makeRasterSurface(CanvasKit, surfaceWidth + 2 * padX, surfaceHeight + 2 * padY);
        if (!surface) return null;
        try {
          const target = surface.getCanvas();
          const layer = new CanvasKit.Paint();
          const shift = padding ? CanvasKit.ImageFilter.MakeOffset(padX, padY, null) : null;
          try {
            if (padding && !shift) return null;
            // Integer-aligned solid rectangles need no antialiasing. Skip
            // the empty prefix of the filter layer, keeping rounded shapes
            // and SVGs at their original device origin for exact coverage.
            if (!shadow && !roundedFill) {
              target.clipRect(CanvasKit.LTRBRect(Math.floor(x / 64) * 64,
                Math.floor(y / 64) * 64, right, bottom), CanvasKit.ClipOp.Intersect, false);
            }
            layer.setImageFilter(shift ?? filter);
            target.saveLayer(layer);
          } finally { layer.delete(); shift?.delete(); }
          const saved = transform ? target.save() : null;
          clipItem(target, item);
          if (transform) target.concat(transform);
          if (shadow) paintSvg(CanvasKit, target, item.svg, svgRect, null, svgPaths);
          else {
            const fill = fillPaint(item);
            try { drawBox(item.rect, item.radii, fill, target); } finally { fill.delete(); }
          }
          if (saved !== null) target.restoreToCount(saved);
          target.restore();
          if (padding) {
            // Keep a transparent border around antialiased fills. Filtering
            // a tightly cropped bitmap changes coverage at the rounded edge.
            const outset = shadow ? 0 : 2;
            const bitmap = surface.makeImageSnapshot(CanvasKit.LTRBRect(input[0] + padX - outset, input[1] + padY - outset,
              input[2] + padX + outset, input[3] + padY + outset));
            if (!bitmap) return null;
            const effect = new CanvasKit.Paint();
            try {
              target.clear(CanvasKit.TRANSPARENT);
              effect.setImageFilter(filter);
              target.drawImage(bitmap, input[0] - outset, input[1] - outset, effect);
            } finally { effect.delete(); bitmap.delete(); }
          }
          surface.flush();
          const image = surface.makeImageSnapshot(CanvasKit.LTRBRect(x, y, right, bottom));
          return image ? {image, x, y, bytes, right, bottom,
            clippedRight: right < bounds[2], clippedBottom: bottom < bounds[3]} : null;
        } finally { surface.dispose(); }
      } finally { filter.delete(); }
    }

    // A filtered bitmap can sit below a changing indicator or caption. Cache
    // just the isolated blur, leaving ancestor layers and later draws live.
    // Keep the full device origin: Skia downsamples large Gaussian kernels
    // and shifting the input by even one pixel changes the sampling phase.
    function paintFilteredImage(item, group) {
      if (item.fixed || item.canvas || item.backgroundBlend || group.mask || group.blend ||
          group.isolated || group.operations.length !== 1 ||
          group.operations[0].name !== 'blur' || group.operations[0].amount * scale < 3) return false;
      const resource = displayList.images[item.image];
      if (!resource?.image || resource.svg) return false;
      const width = pixel(view.width), height = pixel(view.height);
      if (width <= 0 || height <= 0 || width * height * 4 > filterBudget / 2) return false;
      // Partial repaint clips the final composite only. An ancestor image
      // filter, however, can require source pixels outside the tile.
      if (item.filters.some(parent => parent !== group && parent.operations.length)) return false;
      const clip = canvas.getDeviceClipBounds();
      if (clip[0] < 0 || clip[1] < 0 || clip[2] > width || clip[3] > height) return false;
      const leaf = {...item, filters:[{...group, opacity:1}]};
      // Preserve the original opacity layer and its rounding against the
      // current backdrop. Only the inner filter output is reusable.
      const composite = (snapshot, top) => {
        if (group.opacity === 1) return canvas.drawImage(snapshot, 0, top);
        const paint = new CanvasKit.Paint();
        paint.setAlphaf(group.opacity);
        const saved = canvas.saveLayer(paint);
        paint.delete();
        try { canvas.drawImage(snapshot, 0, top); }
        finally { canvas.restoreToCount(saved); }
      };
      const key = [view.x, view.y, width, height, scale, resource.width, resource.height, leaf];
      const source = resource.image;
      let entry = filteredImages.get(source);
      if (entry && Bun.deepEquals(entry.key, key)) {
        filteredImages.delete(source);
        filteredImages.set(source, entry);
        composite(entry.snapshot, entry.top);
        trace?.('filtered bitmap reused');
        return true;
      }
      if ((clip[2] - clip[0]) * (clip[3] - clip[1]) < width * height / 4) return false;
      if (!Bun.deepEquals(filterCandidates.get(source), key)) {
        filterCandidates.set(source, key);
        return false;
      }
      const surface = makeRasterSurface(CanvasKit, width, height);
      if (!surface) return false;
      try {
        const target = surface.getCanvas();
        target.clear(CanvasKit.TRANSPARENT);
        paintDisplayList(target, {items:[leaf], images:displayList.images}, view, scale, null, view, null, true);
        surface.flush();
        const {top, bottom} = paintedRasterRows(surface) ?? {top:0, bottom:height};
        if (bottom === top) return true;
        const bytes = width * (bottom - top) * 4;
        const snapshot = surface.makeImageSnapshot(CanvasKit.LTRBRect(0, top, width, bottom));
        if (!snapshot) return false;
        if (entry) {
          filteredImages.delete(source);
          filteredBytes -= entry.bytes;
          entry.snapshot.delete();
        }
        while (filteredImages.size >= 8 || filteredBytes + bytes > filterBudget) {
          const [old, value] = filteredImages.entries().next().value;
          filteredImages.delete(old);
          filteredBytes -= value.bytes;
          value.snapshot.delete();
        }
        filteredImages.set(source, {key, snapshot, top, bytes});
        filteredBytes += bytes;
        composite(snapshot, top);
        return true;
      } finally { surface.dispose(); }
    }

    function paintCachedBlur(item, group, next) {
      const operation = group.operations[0];
      // The ordinary fixed draw translates by the scroll offset. At the
      // viewport origin it therefore has the same device coordinates as a
      // non-fixed draw, including its item clip and SVG antialiasing.
      if ((item.fixed && (viewport.x !== 0 || viewport.y !== 0)) ||
          item.backgroundBlend || group.mask || group.blend ||
          group.opacity !== 1 || group.isolated || group.operations.length !== 1) return false;
      const shadow = item.op === 'drawSvg' && item.svg.clip !== false && operation.name === 'drop-shadow' &&
        (!item.transform || (operation.blur * scale <= 2 && operation.x === 0 && operation.y === 0 &&
          item.rect.width * scale <= 100 && item.rect.height * scale <= 100)) &&
        item.svg.shapes.length <= 16 && item.svg.shapes.every(shape => !shape.kind) ? operation : null;
      if (!shadow && (item.transform || item.op !== 'fillRect' || item.gradient || operation.name !== 'blur')) return false;
      const width = pixel(view.width), height = pixel(view.height);
      const clip = canvas.getDeviceClipBounds();
      if (clip[0] !== 0 || clip[1] !== 0 || clip[2] !== width || clip[3] !== height) return false;
      const amount = shadow ? shadow.blur : operation.amount;
      const transform = item.transform ? deviceTransform(item.transform) : null;
      const transformedInput = transform ? transformedShadowInput(svgDeviceRect(item), transform) : null;
      if (transform && !transformedInput) return false;
      // Subpixel CSS motion can leave the fill and every clip on exactly
      // the same device pixels. Keep the device origin in the key.
      const rect = deviceRect(item.rect);
      const geometry = JSON.stringify([scale, [...rect], item.radii, shadow && [
        shadow, item.svg, item.rect.x - view.x, item.rect.y - view.y, item.rect.width, item.rect.height, transform],
        item.color, amount, item.clipRect && [...deviceRect(item.clipRect)],
        item.roundedClips?.map(clip => [[...deviceRect(clip.rect)], clip.radii])]);
      // Snapshot rasters have the same device origin. A change in tile size
      // only changes their backing dimensions along a clipped output edge.
      // Transformed snapshots use the full viewport-sized backing surface.
      let key = transform ? geometry + "/" + width + "/" + height : geometry;
      let entry = blurredFills.get(key);
      if (!transform && (!entry || width < entry.right || height < entry.bottom)) {
        key = geometry + "/" + width + "/" + height;
        entry = blurredFills.get(key);
        if (!entry) {
          const clippedRightKey = geometry + "/" + width + "/*";
          const clippedRight = blurredFills.get(clippedRightKey);
          const clippedBottomKey = geometry + "/*/" + height;
          const clippedBottom = blurredFills.get(clippedBottomKey);
          if (clippedRight && height >= clippedRight.bottom) {
            key = clippedRightKey;
            entry = clippedRight;
          } else if (clippedBottom && width >= clippedBottom.right) {
            key = clippedBottomKey;
            entry = clippedBottom;
          }
        }
      }
      if (entry) {
        blurredFills.delete(key);
        trace?.('blur cache hit');
      } else {
        // A small blur far from the tile origin can cost a large layer restore.
        // Capture it on the first paint while spare cache capacity is available.
        // Other first-time inputs occupy only a candidate key. This estimate
        // governs admission only; snapshotBlur uses Skia's actual output bounds.
        const pad = Math.ceil(3 * amount * scale) + 2;
        const input = transformedInput ?? rect;
        const area = (input[2] - input[0] + 2 * pad) * (input[3] - input[1] + 2 * pad);
        const eager = area > 0 && area <= 32768 && blurredFills.size < 16 &&
          blurredFillBytes + area * 4 < blurByteLimit / 2 && (input[2] + pad) * (input[3] + pad) > 8 * area;
        // Adjacent independent layers can request the same expensive blur.
        // Use a cheap lookahead for admission only. The next paint still
        // checks the full geometry, color, clip and filter cache key.
        const repeated = !shadow && !eager && next?.op === 'fillRect' &&
          next.filters?.length === 1 && next.filters[0].operations.length === 1 &&
          next.filters[0].operations[0].name === 'blur' && next.filters[0].operations[0].amount === amount &&
          next.rect.x === item.rect.x && next.rect.y === item.rect.y &&
          next.rect.width === item.rect.width && next.rect.height === item.rect.height &&
          next.color === item.color && area > 0 && area * 4 <= blurByteLimit / 4;
        if (!blurCandidates.delete(key) && !eager && !repeated) {
          if (blurCandidates.size >= 64) blurCandidates.delete(blurCandidates.values().next().value);
          blurCandidates.add(key);
          // A small animated SVG may never repeat the same shadow geometry.
          // Filter its bounded bitmap without admitting each frame to the cache.
          if (shadow && !transform && amount * scale <= 2 && area > 0 && area <= 32768 &&
              (input[2] + pad) * (input[3] + pad) > 8 * area) {
            const temporary = snapshotBlur(item, amount * scale, width, height, shadow, null, null);
            if (temporary) {
              try { canvas.drawImage(temporary.image, temporary.x, temporary.y); }
              finally { temporary.image.delete(); }
              return true;
            }
          }
          return false;
        }
        entry = snapshotBlur(item, amount * scale, width, height, shadow, transform, transformedInput);
        if (!entry) return false;
        if (!transform) key = entry.clippedRight || entry.clippedBottom
          ? geometry + "/" + (entry.clippedRight ? width : "*") + "/" + (entry.clippedBottom ? height : "*")
          : geometry;
        while (blurredFills.size >= 32 || blurredFillBytes + entry.bytes > blurByteLimit) {
          const [oldKey, oldest] = blurredFills.entries().next().value;
          blurredFills.delete(oldKey);
          blurredFillBytes -= oldest.bytes;
          oldest.image.delete();
        }
        blurredFillBytes += entry.bytes;
        trace?.('blur cache miss');
      }
      blurredFills.set(key, entry);
      canvas.drawImage(entry.image, entry.x, entry.y);
      return true;
    }
    // A newly opened isolation layer starts transparent. Its first backdrop
    // samples only earlier draws in this layer. Keep their combined pixels
    // when the same inputs recur, independently of subsequent content.
    function paintBackdropPrefix(first, group) {
      const width = pixel(view.width), height = pixel(view.height);
      if (width * height > 4_000_000 || page.window.getSelection()?.isCollapsed === false) return first;
      const clip = canvas.getDeviceClipBounds();
      if (clip[0] !== 0 || clip[1] !== 0 || clip[2] !== width || clip[3] !== height) return first;
      for (let end = first; end < Math.min(first + 32, paintItems.length); end++) {
        const draw = paintItems[end];
        if (draw.filters?.[0]?.id !== group.id || draw.canvas ||
            !backdropPrefixOps.has(draw.op)) break;
        if (draw.op !== 'backdropFilter' || draw.filters.length !== 1 ||
            draw.rect.width * draw.rect.height < view.width * view.height / 5) continue;
        // A static canvas immediately above frosted glass often forms the
        // background of dynamic DOM text. Retain its nearest-sampled pixels
        // in the same snapshot. Stop before nested compositing layers.
        let canvasIndex;
        for (let j = end + 1; j < Math.min(end + 5, paintItems.length); j++) {
          const next = paintItems[j];
          if (next.filters?.length !== 1 || next.filters[0].id !== group.id) break;
          if (next.op === 'drawImage' && next.canvas) {
            canvasIndex = j;
            const resource = displayList.images[next.image];
            // Animated canvases replace their snapshot each frame. Keep the
            // glass-only prefix reusable until the same bitmap recurs.
            if (backdropCanvasCandidates.has(resource)) end = j;
            else backdropCanvasCandidates.add(resource);
            break;
          }
          if (next.op !== 'fillRect') break;
        }
        // Keep complete, unchanged text opacity groups with the backing
        // canvas. A moving caret or a changing suffix stays in live paint.
        let textCandidates;
        if (canvasIndex !== undefined) {
          textCandidates = [];
          let stable = end === canvasIndex;
          const start = canvasIndex + 1;
          for (let j = start; j < Math.min(start + 64, paintItems.length); j++) {
            const text = paintItems[j], path = text.filters;
            if (text.op !== 'drawText' || path?.[0]?.id !== group.id || path.length > 2) break;
            const layer = path[1];
            if (layer && (layer.mask || layer.blend || layer.isolated || layer.operations.length)) break;
            stable &&= Bun.deepEquals(text, backdropPrefix?.textCandidates?.[j - start]);
            textCandidates.push(text);
            if (stable && layer && layer.opacity < 1 && paintItems[j + 1]?.filters?.[1]?.id !== layer.id)
              end = j;
          }
        }
        const items = paintItems.slice(first, end + 1);
        const key = [view.x, view.y, view.width, view.height, scale, viewport.x, viewport.y];
        const resources = [];
        for (const item of items) {
          if (item.op === 'drawImage' || item.op === 'drawBackgroundImage') resources.push(displayList.images[item.image]);
          for (const filter of item.filters) for (const layer of filter.mask?.layers ?? []) {
            if (layer.op === 'drawBackgroundImage') resources.push(displayList.images[layer.image]);
            if (layer.parts) for(const part of layer.parts) {
              if(part.op==='drawBackgroundImage')resources.push(displayList.images[part.image]);
            }
          }
        }
        const sameView = backdropPrefix && Bun.deepEquals(key, backdropPrefix.key);
        let seed, skip = 0;
        if (!sameView || backdropPrefix.fonts !== fontKeys ||
            resources.length !== backdropPrefix.resources.length ||
            resources.some((resource, i) => resource !== backdropPrefix.resources[i]) ||
            !Bun.deepEquals(items, backdropPrefix.items)) {
          // A reused prefix can pay for one immediate replacement in the same
          // isolation group. A continuously changing prefix gets no reuse and
          // falls back to waiting for two identical frames before capturing.
          const renew = sameView && backdropPrefix.reused && backdropPrefix.groupId === group.id;
          // A large backdrop first introduced on a later frame can be captured
          // during that paint. Static documents still avoid a speculative copy.
          const firstAfterPaint = !backdropPrefix && tileSerial !== documentStartTile;
          // Extending an already rasterized prefix only requires drawing
          // its suffix. Take ownership until the new snapshot is ready.
          if (sameView && backdropPrefix.image && backdropPrefix.fonts === fontKeys &&
              backdropPrefix.items.length < items.length &&
              // Appending to the same opacity group needs one joint composite.
              !(items[backdropPrefix.items.length].filters?.[1] &&
                items[backdropPrefix.items.length].filters[1].id === backdropPrefix.items.at(-1).filters?.[1]?.id) &&
              backdropPrefix.resources.every((resource,i) => resource === resources[i]) &&
              backdropPrefix.items.every((item,i) => Bun.deepEquals(item,items[i]))) {
            seed = backdropPrefix.image;
            skip = backdropPrefix.items.length;
            backdropPrefix.image = null;
          }
          clearBackdropPrefix();
          backdropPrefix = {items, resources, key, fonts:fontKeys, groupId:group.id, reused:false, image:null, textCandidates};
          if (!seed && !renew && !firstAfterPaint) break;
        }
        backdropPrefix.textCandidates = textCandidates;
        if (!backdropPrefix.image) {
          const staging = makeRasterSurface(CanvasKit, width, height);
          if (!staging) { seed?.delete(); break; }
          try {
            if (seed) staging.getCanvas().drawImage(seed,0,0);
            const inner = items.slice(skip).map(item => ({...item, filters:item.filters.slice(1)}));
            paintDisplayList(staging.getCanvas(), {...displayList, images:displayList.images, items:inner}, view, scale);
            backdropPrefix.image = staging.makeImageSnapshot();
          } finally { seed?.delete(); staging.dispose(); }
          if (!backdropPrefix.image) break;
          trace?.('backdrop prefix captured');
        } else {
          backdropPrefix.reused = true;
          trace?.(paintItems[end].op === 'drawText' ? 'backdrop, canvas and text prefix reused'
            : paintItems[end].canvas ? 'backdrop and canvas prefix reused' : 'backdrop prefix reused');
        }
        canvas.drawImage(backdropPrefix.image, 0, 0);
        return end + 1;
      }
      return first;
    }
    // Only a full replay on the cleared page surface can snapshot a prefix.
    // Large radial gradients and scaled background images can otherwise shade
    // the same pixels again on every foreground text update.
    function paintRadialBase() {
      if (!fullTileSurface || pixel(view.width) * pixel(view.height) > 4_000_000) return 0;
      let end = 0, largeGradient = false, backgroundImage = null;
      for (; end < Math.min(4, paintItems.length); end++) {
        const item = paintItems[end];
        if (item.filters?.length) break;
        if (item.op === 'drawBackgroundImage' && item.paintRect.width * item.paintRect.height >= view.width * view.height / 3) {
          backgroundImage = displayList.images[item.image];
          end++;
          break;
        }
        if (item.op !== 'fillRect') break;
        if (item.gradient?.type === 'radial' && item.rect.width * item.rect.height >= view.width * view.height / 3)
          largeGradient = true;
      }
      if (!largeGradient && !backgroundImage) return 0;
      const items = paintItems.slice(0, end);
      const top = items[end - 1];
      // An opaque, square-cornered gradient covering the whole device tile hides both
      // the page clear and earlier draws. Its owning DOM node is not a paint input.
      const coversTile = !top.backgroundBlend && top.gradient?.type === 'radial' && !(top.radii?.x || top.radii?.y) &&
        (!top.fixed || (!viewport.x && !viewport.y)) &&
        top.rect.x === view.x && top.rect.y === view.y &&
        top.rect.width === view.width && top.rect.height === view.height &&
        Object.keys(top).every(key => plainRadialKeys.has(key)) &&
        top.gradient.rx > 0 && top.gradient.ry > 0 && top.gradient.stops.length > 0 &&
        top.gradient.stops.every(stop => canvasColor(CanvasKit, stop.color)[3] === 1);
      const inputs = coversTile ? top.gradient : items;
      const key = [view.x, view.y, view.width, view.height, scale, viewport.x, viewport.y,
        coversTile ? null : page.backgroundColor];
      if (!radialBase || backgroundImage !== radialBase.backgroundImage || !Bun.deepEquals(key, radialBase.key) || !Bun.deepEquals(inputs, radialBase.inputs)) {
        // Capture the first qualifying base during its normal paint. Changed
        // gradients still need two identical frames before another snapshot.
        const firstOpaque = coversTile && !radialBase;
        clearRadialBase();
        radialBase = {key, inputs, backgroundImage, image:null};
        if (!firstOpaque) return 0;
      }
      if (!radialBase.image) {
        paintDisplayList(canvas, {...displayList, images:displayList.images, items}, view, scale);
        radialBase.image = fullTileSurface.makeImageSnapshot();
      } else {
        // Replace even translucent pixels: the snapshot includes the page clear.
        const paint = new CanvasKit.Paint();
        paint.setBlendMode(CanvasKit.BlendMode.Src);
        canvas.drawImage(radialBase.image, 0, 0, paint);
        paint.delete();
        trace?.(backgroundImage ? 'image base reused' : 'radial base reused');
      }
      return end;
    }
    // A single masked fill composites independently of the destination.
    // Rasterize at the original device origin to preserve mask tile sampling,
    // then retain only the small rectangle that can contribute pixels.
    function paintMaskedFill(item, mask) {
      if (!fullTileSurface || item.transform || mask.transform || item.backgroundBlend ||
          viewport.x || viewport.y || item.gradient) return false;
      const box = deviceRect(item.rect);
      const width = pixel(view.width), height = pixel(view.height);
      const [x, y, right, bottom] = box;
      if (x < 0 || y < 0 || right > width || bottom > height || right <= x || bottom <= y ||
          right - x > 96 || bottom - y > 96 || width * height > 4_000_000) return false;
      if (mask.layers.some(layer=>layer.parts)) return false;
      const resources = mask.layers.filter(layer => layer.op === 'drawBackgroundImage')
        .map(layer => displayList.images[layer.image]);
      const key = [view.x, view.y, width, height, scale, item];
      const entry = maskedFills.get(item.nodeId);
      if (!entry || !Bun.deepEquals(entry.key, key) || resources.length !== entry.resources.length ||
          resources.some((image, i) => image !== entry.resources[i])) {
        if (!entry && maskedFills.size >= 16) {
          const oldest = maskedFills.keys().next().value;
          maskedFills.get(oldest).image?.delete();
          maskedFills.delete(oldest);
        }
        entry?.image?.delete();
        maskedFills.set(item.nodeId, {key, resources, image:null});
        return false;
      }
      if (!entry.image) {
        const surface = makeRasterSurface(CanvasKit, width, height);
        if (!surface) return false;
        try {
          paintDisplayList(surface.getCanvas(), {images:displayList.images, items:[item]}, view, scale);
          entry.image = surface.makeImageSnapshot(box);
        } finally { surface.dispose(); }
        if (!entry.image) return false;
      }
      canvas.drawImage(entry.image, x, y);
      trace?.('masked fill reused');
      return true;
    }
    let captureAt = null, captureStart, fade = false;
    if (fullTileSurface && pixel(view.width) * pixel(view.height) <= 4_000_000 && rasterized.list) {
      if (paintItems.some(item => item.op === 'backdropFilter')) {
        if (!framesVersion && !displayList.items.some(item => item.op === 'drawAudio' || item.op === 'drawVideo')) {
          captureStart = foregroundStart(displayList);
          if (captureStart && captureStart < displayList.items.length &&
              sameBackground(rasterized.list,displayList,captureStart))
            captureAt = displayList.items[captureStart];
        }
      } else if (!frames.size) {
        captureStart = fadingOverlayStart(rasterized.list, displayList, view);
        if (captureStart) {
          fade = true;
          captureAt = displayList.items[captureStart];
        }
      }
    }
    paintItemsLoop: for (let itemIndex = paintRadialBase(); itemIndex < paintItems.length; itemIndex++) {
      const item = paintItems[itemIndex];
      const path = item.filters;
      const depth = path?.length ?? 0;
      let shared = 0;
      while (shared < groups.length && shared < depth && groups[shared].id === path[shared].id) shared++;
      while (groups.length > shared) finishGroup();
      if (item === captureAt) {
        const image = fullTileSurface.makeImageSnapshot();
        if (image) retainedBackground = {image,list:displayList,start:captureStart,fonts:fontKeys,fade};
      }
      if (!shared && depth === 1 && item.op === 'fillRect' && path[0].mask &&
          path[0].opacity === 1 && !path[0].operations.length && !path[0].blend &&
          paintItems[itemIndex - 1]?.filters?.[0]?.id !== path[0].id &&
          paintItems[itemIndex + 1]?.filters?.[0]?.id !== path[0].id &&
          paintMaskedFill(item, path[0].mask)) continue;
      // An open ancestor already has its compositing layer on the canvas.
      // A single filtered SVG can supply its cached pixels to that layer.
      if (depth === shared + 1 && (!shared || item.op === 'drawSvg') &&
          paintItems[itemIndex + 1]?.filters?.[shared]?.id !== path[shared].id &&
          paintCachedBlur(item, path[shared], paintItems[itemIndex + 1])) continue;
      for (let i = shared; i < depth; i++) {
        const group = path[i];
        if (!filteringImage && item.op === 'drawImage' && i === depth - 1 &&
            paintItems[itemIndex + 1]?.filters?.[i]?.id !== group.id &&
            paintFilteredImage(item, group)) continue paintItemsLoop;
        const saved = canvas.save();
        if (!group.mask?.transform &&
          !group.operations.some(op => op.name === 'blur' || op.name === 'drop-shadow')) {
          clipPointwiseGroup(group, itemIndex, i);
        }
        if (group.mask || group.opacity < 1 || group.blend || group.isolated) {
          const paint = new CanvasKit.Paint();
          paint.setAlphaf(group.opacity);
          if (group.blend) paint.setBlendMode(CanvasKit.BlendMode[group.blend]);
          canvas.saveLayer(paint);
          paint.delete();
        }
        const maskDepth = group.mask ? canvas.getSaveCount() : 0;
        // Layers restore inside out, so install the last filter first.
        for (let index = group.operations.length - 1; index >= 0; index--) {
          const op = group.operations[index];
          const image = op.name === 'blur' || op.name === 'drop-shadow';
          const filter = op.name === 'drop-shadow'
            ? CanvasKit.ImageFilter.MakeDropShadow(op.x * scale, op.y * scale, op.blur * scale, op.blur * scale, canvasColor(CanvasKit, op.color), null)
            : op.name === 'blur' ? CanvasKit.ImageFilter.MakeBlur(op.amount * scale, op.amount * scale, CanvasKit.TileMode.Decal, null)
            : CanvasKit.ColorFilter.MakeMatrix(filterMatrix(op.name, op.amount));
          const paint = new CanvasKit.Paint();
          // A fill or an explicit item clip bounds the input. Ask Skia for
          // the output so negative offsets and the entire halo survive.
          // An SVG viewport with overflow clipped bounds its own pixels even
          // without an ancestor clip. At the scroll origin a fixed draw has
          // no extra translation. A solitary leaf can be bounded inside an
          // outer filter group without changing that group's other draws.
          const boundedSvg = op.name === 'drop-shadow' &&
            item.op === 'drawSvg' && item.svg.clip !== false && !item.roundedClips?.length &&
            (!item.fixed || (viewport.x === 0 && viewport.y === 0));
          const boundedRoot = depth === 1 && !item.fixed &&
            (item.op === 'fillRect' || (op.name === 'drop-shadow' && item.op === 'drawSvg' && item.clipRect));
          if (image && i === depth - 1 && group.operations.length === 1
            && !group.mask && !group.blend && !group.isolated && group.opacity === 1
            && (boundedRoot || boundedSvg) && !item.transform
            && paintItems[itemIndex + 1]?.filters?.[i]?.id !== group.id) {
            let input;
            if (item.op === 'drawSvg' && item.svg?.clip !== false) {
              // SVG viewport edges can be fractional even when deviceRect rounds them.
              const r = item.rect;
              input = CanvasKit.LTRBRect(Math.floor((r.x - view.x) * scale), Math.floor((r.y - view.y) * scale),
                Math.ceil((r.x + r.width - view.x) * scale), Math.ceil((r.y + r.height - view.y) * scale));
            } else input = deviceRect(item.op === 'fillRect' ? item.rect : item.clipRect);
            const bounds = filter.getOutputBounds(input);
            // Small shadows use a local device-aligned layer. Keep the original
            // origin for wider, downsampled blurs to preserve their sampling phase.
            const tightShadow = boundedRoot && op.name === 'drop-shadow' && op.blur * scale <= 2 &&
              (item.op === 'fillRect' || (Number.isInteger((item.rect.x - view.x) * scale) &&
                Number.isInteger((item.rect.y - view.y) * scale))) &&
              !(item.radii?.x || item.radii?.y) && (item.roundedClips ?? []).every(clip => {
                const r = item.rect, c = clip.rect, radii = clip.radii;
                const inset = Math.max(radii.x, radii.y) + 2 / scale;
                // Across a straight clip edge the coverage stays device-aligned.
                // Overflow-visible SVG drawing can extend beyond its viewport.
                if (item.op === 'drawSvg' && item.svg?.clip === false && (r.x < c.x || r.y < c.y ||
                    r.x + r.width > c.x + c.width || r.y + r.height > c.y + c.height)) return false;
                if ((r.x >= c.x + inset && r.x + r.width <= c.x + c.width - inset) ||
                    (r.y >= c.y + inset && r.y + r.height <= c.y + c.height - inset)) return true;
                // A small icon can also fit entirely inside an elliptic corner.
                // Allow two device pixels for rounded coordinates and antialiasing.
                if (radii.corners || !(radii.x > 0 && radii.y > 0) || item.svg?.clip === false) return false;
                const pad = 2 / scale;
                const dx = Math.max(0, c.x + radii.x - r.x, r.x + r.width - (c.x + c.width - radii.x));
                const dy = Math.max(0, c.y + radii.y - r.y, r.y + r.height - (c.y + c.height - radii.y));
                return ((dx + pad) / radii.x) ** 2 + ((dy + pad) / radii.y) ** 2 <= 1;
              });
            canvas.clipRect(CanvasKit.LTRBRect(tightShadow ? Math.floor(bounds[0] / 64) * 64 : 0,
              tightShadow ? Math.floor(bounds[1] / 64) * 64 : 0, bounds[2], bounds[3]), CanvasKit.ClipOp.Intersect, false);
          }
          if (image) paint.setImageFilter(filter);
          else paint.setColorFilter(filter);
          canvas.saveLayer(paint);
          paint.delete();
          filter.delete();
        }
        groups.push({id:group.id,saved,mask:group.mask,maskDepth});
        // The innermost isolation layer was just cleared to transparent.
        // A first backdrop filter has no earlier pixels in this layer to sample.
        if (i === depth - 1 && group.isolated && item.op === 'backdropFilter')
          continue paintItemsLoop;
        if (fullTileSurface && i === 0 && group.isolated && group.opacity === 1 &&
            !group.mask && !group.blend && !group.operations.length) {
          const next = paintBackdropPrefix(itemIndex, group);
          if (next > itemIndex) {
            itemIndex = next - 1;
            continue paintItemsLoop;
          }
        }
      }
      const saved = item.fixed || item.clipRect || item.transform ? canvas.save() : null;
      try {
        if (item.fixed) canvas.translate(viewport.x * scale, viewport.y * scale);
        // Read the group origin before applying the image's individual clip.
        const scaled = item.op === "drawImage" && item.filters ? scaledFadeImage(item) : null;
        clipItem(canvas, item);
        // A scale in document space, as a device-space matrix around the item's device coordinates.
        if (item.transform) applyTransform(item.transform);
        if (item.backgroundBlend) {
          const paint = new CanvasKit.Paint();
          paint.setBlendMode(CanvasKit.BlendMode[item.backgroundBlend]);
          const count = canvas.saveLayer(paint, deviceRect(item.rect));
          paint.delete();
          try { paintItem(item); } finally { canvas.restoreToCount(count); }
        } else paintItem(item, scaled);
      } catch (error) {
        // One failing item must not take down the page or the browser process.
        if (!paintFailures.has(item.op)) {
          paintFailures.add(item.op);
          process.stderr.write(`paint ${item.op} failed: ${error?.message ?? error}\n`);
        }
      } finally {
        if (saved !== null) canvas.restoreToCount(saved);
      }
    }

    while (groups.length) finishGroup();

    function drawSvg(item) {
      const imageAt=item.svgImages ? index=>displayList.images[item.svgImages[index]] : null;
      paintSvg(CanvasKit, canvas, item.svg, svgDeviceRect(item), svgText, svgPaths, imageAt);
    }

    // A short, top-level frosted panel may sit over a static part of an
    // otherwise changing page. Reuse its final pixels only when the source
    // pixels and all filter/clip inputs match. Keep at most one panel.
    function backdropInput(item) {
      if (!fullTileSurface || groups.length || item.transform || item.clipRect ||
          item.roundedClips?.length || viewport.x || viewport.y) return null;
      const [blur, ...colors] = item.operations;
      if (blur?.name !== 'blur' || colors.some(op => op.name === 'blur' || op.name === 'drop-shadow')) return null;
      const sigma = blur.amount * scale, box = deviceRect(item.rect);
      const width = pixel(view.width), height = pixel(view.height);
      if (!(sigma > 0 && sigma <= 32 && box[2] > box[0] && box[3] > box[1]) ||
          box[3] - box[1] > 100 || box[0] < 0 || box[1] < 0 || box[2] > width || box[3] > height) return null;
      const key = [width, height, view.x, view.y, scale, item.rect, item.radii, item.operations];
      const same = stripBackdrop && Bun.deepEquals(stripBackdrop.key, key);
      let rows = same && stripBackdrop.rows;
      if (!rows) {
        // Blur support is symmetric and subsequent color filters are pointwise.
        // Include full device rows and a margin for downsampled raster sampling.
        const filter = CanvasKit.ImageFilter.MakeBlur(sigma, sigma, CanvasKit.TileMode.Clamp, null);
        const bounds = filter.getOutputBounds(box);
        filter.delete();
        const y = Math.max(0, bounds[1] - 64);
        rows = {x:0, y, width, height:Math.min(height, bounds[3] + 64) - y, premultiplied:true};
      }
      if (rows.height <= 0 || rows.height * width > 300000) return null;
      const bytes = same ? stripBackdrop.scratch : Buffer.allocUnsafe(rows.height * width * 4);
      if (!copyRasterSurfacePixels(fullTileSurface, bytes, rows)) return null;
      return {key, rows, bytes, box, hit:same && stripBackdrop.bytes.equals(bytes)};
    }

    function paintBackdrop(item) {
      const capture = backdropInput(item);
      if (capture?.hit) {
        const paint = new CanvasKit.Paint();
        paint.setBlendMode(CanvasKit.BlendMode.Src);
        try { canvas.drawImage(stripBackdrop.image, capture.box[0], capture.box[1], paint); }
        finally { paint.delete(); }
        trace?.('strip backdrop reused');
        return;
      }
      const saved = canvas.save();
      let filter = null;
      try {
        const rounded = deviceRRect(item.rect, item.radii);
        if (rounded) canvas.clipRRect(rounded, CanvasKit.ClipOp.Intersect, true);
        else canvas.clipRect(deviceRect(item.rect), CanvasKit.ClipOp.Intersect, false);
        for (const op of item.operations) {
          let next;
          if (op.name === 'blur') {
            next = CanvasKit.ImageFilter.MakeBlur(op.amount * scale, op.amount * scale, CanvasKit.TileMode.Clamp, filter);
          } else if (op.name === 'drop-shadow') {
            next = CanvasKit.ImageFilter.MakeDropShadow(op.x * scale, op.y * scale, op.blur * scale, op.blur * scale, canvasColor(CanvasKit, op.color), filter);
          } else {
            const color = CanvasKit.ColorFilter.MakeMatrix(filterMatrix(op.name, op.amount));
            try { next = CanvasKit.ImageFilter.MakeColorFilter(color, filter); }
            finally { color.delete(); }
          }
          filter?.delete();
          filter = next;
        }
        canvas.saveLayer(null, deviceRect(item.rect), filter);
      } finally {
        canvas.restoreToCount(saved);
        filter?.delete();
      }
      if (capture) {
        const image = fullTileSurface.makeImageSnapshot(capture.box);
        const scratch = stripBackdrop?.bytes.length === capture.bytes.length
          ? stripBackdrop.bytes : Buffer.allocUnsafe(capture.bytes.length);
        clearStripBackdrop();
        if (image) stripBackdrop = {...capture, scratch, image};
      }
    }

    // Repeated linear scaling can cost more than compositing a whole
    // opacity group. Preserve the layer origin, including damage clipping:
    // moving a sample to (0,0) can change Skia's interpolation rounding.
    function scaledFadeImage(item) {
      if (currentFade || displayList !== page.displayList || videoOverride || item.filters.length !== 1 ||
          item.transform || item.canvas || item.fixed || item.pictureRect || item.backgroundBlend ||
          item.radii?.x || item.radii?.y || item.roundedClips?.length ||
          bitmapSampling(item) !== CanvasKit.FilterMode.Linear) return null;
      const group = item.filters[0], resource = displayList.images[item.image];
      if (!(group.opacity > 0 && group.opacity < 1) || group.operations.length || group.mask ||
          group.blend || resource.animation || resource.svg) return null;
      const rect = deviceRect(item.rect), width = rect[2] - rect[0], height = rect[3] - rect[1];
      if (width < 1 || height < 1 || width * height < 65536 || width * height > 1048576 ||
          width === resource.width && height === resource.height) return null;
      const source = resource.image, last = previousFade;
      const sample = {source, opacity:group.opacity, width, height};
      currentFade = sample;
      if (last?.source !== source || last.opacity === group.opacity ||
          last.width !== width || last.height !== height) return null;
      const [x, y, clipRight, clipBottom] = canvas.getDeviceClipBounds();
      if (rect[2] > clipRight || rect[3] > clipBottom) return null;
      const left = rect[0] - x, top = rect[1] - y;
      sample.left = left;
      sample.top = top;
      if (last.snapshot && last.left === left && last.top === top) {
        trace?.('reused scaled image in opacity group');
        sample.snapshot = last.snapshot;
        return sample.snapshot;
      }
      const right = left + width, bottom = top + height;
      // Bound the staging surface and the retained image to 4 MiB each.
      if (last.snapshot || left < 0 || top < 0 || right * bottom > 1048576 ||
          source.getImageInfo?.()?.alphaType !== CanvasKit.AlphaType.Opaque) return null;
      let surface;
      try {
        surface = makeRasterSurface(CanvasKit, right, bottom);
        if (!surface) return null;
        const target = surface.getCanvas();
        target.translate(-x, -y);
        target.drawImageRectOptions(source, CanvasKit.XYWHRect(0, 0, resource.width, resource.height),
          rect, CanvasKit.FilterMode.Linear, CanvasKit.MipmapMode.None, null);
        sample.snapshot = surface.makeImageSnapshot(CanvasKit.LTRBRect(left, top, right, bottom));
        return sample.snapshot;
      } catch {
        // The image remains drawable without an optional staging allocation.
        return null;
      } finally { surface?.dispose(); }
    }

    function paintItem(item, scaled) {
      if (item.op === "backdropFilter") return paintBackdrop(item);
      if (item.op === "fillRect") {
        const paint = fillPaint(item);
        drawBox(item.rect, item.radii, paint);
        paint.delete();
      } else if (item.op === "border") {
        paintBorder(canvas, item, view, scale);
      } else if (item.op === "drawShadow") {
        const paint = new CanvasKit.Paint();
        paint.setAntiAlias(true);
        paint.setColor(canvasColor(CanvasKit, item.color));
        // Blink converts a CSS blur radius to a Gaussian sigma of blur / 2.
        const filter = item.blur > 0
          ? CanvasKit.MaskFilter.MakeBlur(CanvasKit.BlurStyle.Normal, pixel(item.blur) / 2, true)
          : null;
        if (filter) paint.setMaskFilter(filter);
        canvas.save();
        const clip = deviceRRect(item.clip, item.clipRadii);
        if (clip) canvas.clipRRect(clip, CanvasKit.ClipOp.Difference, true);
        else canvas.clipRect(deviceRect(item.clip), CanvasKit.ClipOp.Difference, true);
        drawBox(item.rect, item.radii, paint);
        canvas.restore();
        filter?.delete();
        paint.delete();
      } else if (item.op === "drawImage") {
        const resource = displayList.images[item.image];
        canvas.save();
        const clip = deviceRRect(item.rect, item.radii);
        if (clip) canvas.clipRRect(clip, CanvasKit.ClipOp.Intersect, true);
        else if (item.pictureRect) canvas.clipRect(deviceRect(item.rect), CanvasKit.ClipOp.Intersect, true);
        const picture=item.pictureRect??item.rect;
        if (resource.svg) paintSvg(CanvasKit,canvas,resource.svg,{
          x:(picture.x-view.x)*scale,y:(picture.y-view.y)*scale,
          width:picture.width*scale,height:picture.height*scale,
        },svgText,svgPaths);
        else if (scaled) {
          const rect = deviceRect(picture);
          canvas.drawImage(scaled, rect[0], rect[1]);
        } else canvas.drawImageRectOptions(resource.image,
          CanvasKit.XYWHRect(0, 0, resource.width, resource.height), deviceRect(picture),
          item.canvas ? CanvasKit.FilterMode.Nearest : bitmapSampling(item), CanvasKit.MipmapMode.None, null);
        canvas.restore();
      } else if (item.op === "drawBackgroundImage") {
        // Tiles from an image shader, repeating (or not) per axis.
        const resource = displayList.images[item.image];
        const { tile } = item;
        canvas.save();
        const clip = deviceRRect(item.rect, item.radii);
        if (clip) canvas.clipRRect(clip, CanvasKit.ClipOp.Intersect, true);
        // A single tile covering the paint area has no visible seam. Clamp
        // its edge samples as for a standalone image, even with repeat set.
        const area = item.paintRect;
        if (tile.x <= area.x && tile.y <= area.y &&
            tile.x + tile.width >= area.x + area.width && tile.y + tile.height >= area.y + area.height) {
          canvas.clipRect(deviceRect(area), CanvasKit.ClipOp.Intersect, false);
          canvas.drawImageRectOptions(resource.image, CanvasKit.XYWHRect(0, 0, resource.width, resource.height),
            CanvasKit.XYWHRect((tile.x-view.x)*scale, (tile.y-view.y)*scale, tile.width*scale, tile.height*scale),
            bitmapSampling(item), CanvasKit.MipmapMode.None, null);
          canvas.restore();
          return;
        }
        const matrix = CanvasKit.Matrix.multiply(
          CanvasKit.Matrix.translated((tile.x - view.x) * scale, (tile.y - view.y) * scale),
          CanvasKit.Matrix.scaled(tile.width * scale / resource.width, tile.height * scale / resource.height),
        );
        const shader = item.gapX || item.gapY
          ? backgroundPattern(item, (recording, dest) => recording.drawImageRectOptions(resource.image,
            CanvasKit.XYWHRect(0, 0, resource.width, resource.height), dest, bitmapSampling(item), CanvasKit.MipmapMode.None, null))
          : resource.image.makeShaderOptions(
          item.repeatX ? CanvasKit.TileMode.Repeat : CanvasKit.TileMode.Clamp,
          item.repeatY ? CanvasKit.TileMode.Repeat : CanvasKit.TileMode.Clamp,
          bitmapSampling(item),
          CanvasKit.MipmapMode.None,
          matrix,
        );
        const paint = new CanvasKit.Paint();
        paint.setShader(shader);
        canvas.drawRect(deviceRect(item.paintRect), paint);
        paint.delete();
        shader.delete();
        canvas.restore();
      } else if (item.op === "drawVideo") {
        const resource = displayList.images[item.image];
        const rect = deviceRect(item.rect);
        const picture = item.pictureRect ? deviceRect(item.pictureRect) : rect;
        const paint = new CanvasKit.Paint();
        canvas.save();
        canvas.clipRect(rect, CanvasKit.ClipOp.Intersect, true);
        paint.setColor(CanvasKit.Color(0, 0, 0, 1));
        canvas.drawRect(rect, paint);
        if (videoOverride?.resource === resource) {
          paint.setColor(CanvasKit.Color(videoOverride.white ? 255 : 0, videoOverride.white ? 255 : 0, videoOverride.white ? 255 : 0, 1));
          canvas.drawRect(picture, paint);
        } else if (resource?.poster?.image || resource?.image) {
          const bitmap=resource.poster??resource;
          canvas.drawImageRect(bitmap.image,
            CanvasKit.XYWHRect(0, 0, bitmap.bitmapWidth ?? bitmap.width, bitmap.bitmapHeight ?? bitmap.height),
            picture, null, false);
        }
        const centerX = rect[0] + (rect[2] - rect[0]) / 2;
        const centerY = rect[1] + (rect[3] - rect[1]) / 2;
        paint.setColor(CanvasKit.Color(0, 0, 0, 0.65));
        if (item.controls && !resource?.playing) {
          canvas.drawCircle(centerX, centerY, 22 * scale, paint);
          paint.setColor(CanvasKit.Color(255, 255, 255, 1));
          const path = CanvasKit.Path.MakeFromSVGString(
            `M ${centerX - 6 * scale} ${centerY - 10 * scale} L ${centerX + 11 * scale} ${centerY} L ${centerX - 6 * scale} ${centerY + 10 * scale} Z`);
          if (path) { canvas.drawPath(path, paint); path.delete(); }
        }
        if (resource?.captions?.length && !(videoOverride?.resource === resource && videoOverride.omitCaptions)) paintCaptions(canvas,paint,resource,
          picture[0] >= rect[0] && picture[1] >= rect[1] && picture[2] <= rect[2] && picture[3] <= rect[3] ? picture : rect,
          scale,item.controls);
        // The control bar (play/pause, time, seekable progress) once playing or known.
        if (item.controls && (resource?.playing || Number.isFinite(resource?.duration))) {
          drawMediaBar(canvas, item.rect.x - view.x, item.rect.y + item.rect.height - MEDIA_BAR_HEIGHT - view.y,
            item.rect.width, MEDIA_BAR_HEIGHT, resource, scale, true);
        }
        paint.delete();
        canvas.restore();
      } else if (item.op === "drawAudio") {
        const resource = displayList.images[item.image];
        drawMediaBar(canvas, item.rect.x - view.x, item.rect.y - view.y, item.rect.width, item.rect.height, resource, scale, false);
      } else if (item.op === "drawSvg") {
        drawSvg(item);
      } else if (item.op === "drawText") {
        const selected=selectedTextRange(item);
        if (item.selectionOnly && !selected) return;
        const entry = paragraphForPaint(item, scale, pixel(Math.max(1, item.textWidth + 1)));
        try {
          const x=pixel(item.x-view.x),y=pixel(item.y-view.y);
          let rects;
          if (selected) {
            const boxes=entry.paragraph.getRectsForRange(selected.from,selected.to,CanvasKit.RectHeightStyle.Max,CanvasKit.RectWidthStyle.Tight);
            // Include the leading of an ordinary line. Transformed bounds
            // are in device space, so keep the local paragraph boxes there.
            const line=!item.transform && !item.filter && item.bounds;
            rects=boxes.map(({rect:r})=>CanvasKit.LTRBRect(r[0]+x,
              line ? Math.min(r[1]+y,pixel(line.y-view.y)) : r[1]+y, r[2]+x,
              line ? Math.max(r[3]+y,pixel(line.y+line.height-view.y)) : r[3]+y));
            // Cut the regular glyphs out first. Painting over them leaves
            // dark fringes for translucent backgrounds or transparent ink.
            canvas.save();
            for (const rect of rects) canvas.clipRect(rect,CanvasKit.ClipOp.Difference,false);
          }
          if (item.gradient) {
            // background-clip:text: draw glyphs, then keep the gradient only where they are.
            canvas.saveLayer(null, deviceRect(item.bounds));
            canvas.drawParagraph(entry.paragraph, pixel(item.x - view.x), pixel(item.y - view.y));
            const paint = fillPaint(item);
            paint.setBlendMode(CanvasKit.BlendMode.SrcIn);
            canvas.drawRect(deviceRect(item.bounds), paint);
            paint.delete();
            canvas.restore();
          } else {
            canvas.drawParagraph(entry.paragraph, pixel(item.x - view.x), pixel(item.y - view.y));
          }
          if (item.strokeWidth) {
            const outline = paragraphForPaint({...item, color:item.strokeColor, outlineWidth:item.strokeWidth, decoration:null},
              scale, pixel(Math.max(1, item.textWidth + 1)));
            try { canvas.drawParagraph(outline.paragraph, pixel(item.x - view.x), pixel(item.y - view.y)); }
            finally { if (!outline.retained) outline.paragraph.delete(); }
          }
          if (selected) {
            canvas.restore();
            const colors=selected.colors??defaultSelectionColors;
            const highlight=paragraphForPaint({...item,color:colors.color,gradient:null},scale,pixel(Math.max(1,item.textWidth+1)));
            const paint=new CanvasKit.Paint();
            try {
              paint.setColor(canvasColor(CanvasKit,colors.backgroundColor));
              for (const rect of rects) {
                canvas.save();
                canvas.clipRect(rect,CanvasKit.ClipOp.Intersect,false);
                canvas.drawRect(rect,paint);
                canvas.drawParagraph(highlight.paragraph,x,y);
                canvas.restore();
              }
            } finally {
              paint.delete();
              if(!highlight.retained)highlight.paragraph.delete();
            }
          }
        } finally {
          if (!entry.retained) entry.paragraph.delete();
        }
      }
    }
  }

  /**
   * Paints a border as the ring between the outer and inner rounded rects.
   * Differently coloured sides are each clipped to the trapezoid running from
   * the outer to the inner corners, so a single side follows the corner curve.
   * Every style is currently painted solid.
   */
  function paintBorder(canvas, item, view, scale) {
    const [top, right, bottom, left] = item.widths.map((width) => width * scale);
    const X0 = (item.rect.x - view.x) * scale;
    const Y0 = (item.rect.y - view.y) * scale;
    const X1 = X0 + item.rect.width * scale;
    const Y1 = Y0 + item.rect.height * scale;
    const [x0, y0, x1, y1] = [X0 + left, Y0 + top, Math.max(X0 + left, X1 - right), Math.max(Y0 + top, Y1 - bottom)];
    const outer = roundedRect([X0, Y0, X1, Y1], item.radii, scale);
    const inner = roundedRect([x0, y0, x1, y1], insetRadii(item.radii, item.widths), scale);
    const sides = [
      [X0, Y0, X1, Y0, x1, y0, x0, y0],
      [X1, Y0, X1, Y1, x1, y1, x1, y0],
      [X1, Y1, X0, Y1, x0, y1, x1, y1],
      [X0, Y1, X0, Y0, x0, y0, x0, y1],
    ];
    const uniform = item.colors.every((color, index) =>
      color === item.colors[0] && (item.widths[index] > 0) === (item.widths[0] > 0));
    const paint = new CanvasKit.Paint();
    paint.setAntiAlias(true);
    if (uniform) {
      paint.setColor(canvasColor(CanvasKit, item.colors[0]));
      canvas.drawDRRect(outer, inner, paint);
    } else {
      sides.forEach((points, index) => {
        if (!(item.widths[index] > 0)) return;
        // CanvasKit paths are immutable; build the trapezoid with a PathBuilder.
        const builder = new CanvasKit.PathBuilder();
        builder.addPolygon(Float32Array.from(points), true);
        const path = builder.detachAndDelete();
        canvas.save();
        canvas.clipPath(path, CanvasKit.ClipOp.Intersect, true);
        paint.setColor(canvasColor(CanvasKit, item.colors[index]));
        canvas.drawDRRect(outer, inner, paint);
        canvas.restore();
        path.delete();
      });
    }
    paint.delete();
  }

  function gradientShader(gradient, view, scale) {
    const colors = gradient.stops.map((stop) => canvasColor(CanvasKit, stop.color));
    const offsets = gradient.stops.map((stop) => stop.offset);
    const mode = gradient.repeating ? CanvasKit.TileMode.Repeat : CanvasKit.TileMode.Clamp;
    // Interpolate in premultiplied space like CSS, so fades to transparent stay clean.
    const premul = 1;
    const point = (x, y) => [(x - view.x) * scale, (y - view.y) * scale];
    if (gradient.type === "linear") {
      return CanvasKit.Shader.MakeLinearGradient(
        point(gradient.x0, gradient.y0), point(gradient.x1, gradient.y1),
        colors, offsets, mode, null, premul,
      );
    }
    const [cx, cy] = point(gradient.cx, gradient.cy);
    if (gradient.type === "conic") {
      // Sweep shaders start on the positive x axis. CSS starts at the top.
      const rotation=CanvasKit.Matrix.rotated(gradient.angle-Math.PI/2,cx,cy);
      return CanvasKit.Shader.MakeSweepGradient(cx,cy,colors,offsets,mode,rotation,premul,gradient.start,gradient.end);
    }
    const ellipse = CanvasKit.Matrix.multiply(
      CanvasKit.Matrix.translated(cx, cy),
      CanvasKit.Matrix.scaled(1, gradient.ry / gradient.rx),
      CanvasKit.Matrix.translated(-cx, -cy),
    );
    return CanvasKit.Shader.MakeRadialGradient([cx, cy], gradient.rx * scale, colors, offsets, mode, ellipse, premul);
  }

  // Overlays are placed in page coordinates (viewport position plus the
  // scroll offset when they were created), so they stay on their element.
  function captionAppearance(resource) {
    const cues=resource.captions, styler=styleEngine.cueStyler(captionOwners.get(resource));
    const values=styler?new Map(cues.map(cue=>[cue,styleCue(page.document,cue,styler)])):null;
    const styled={cues,values};
    captionStyles.set(resource,styled);
    return styled;
  }
  // Cue style edits need not change the video's own style or display item.
  // Only revisit resources that have actually painted an active caption.
  function refreshCaptionStyles() {
    for (const resource of paintedCaptions) {
      const owner=captionOwners.get(resource);
      if (!owner?.isConnected || page.resources.get(owner)!==resource || !resource.captions?.length) {
        paintedCaptions.delete(resource);
        captionStyles.delete(resource);
        continue;
      }
      const previous=captionStyles.get(resource);
      const current=captionAppearance(resource);
      if (!Bun.deepEquals(previous?.values,current.values)) {
        captionRevision++;
        page.needsPaint=true;
      }
    }
  }
  function paintCaptions(canvas,paint,resource,rect,scale,controls) {
    let cues=resource.captions;
    paintedCaptions.add(resource);
    let styled=captionStyles.get(resource);
    if (styled?.cues!==cues) styled=captionAppearance(resource);
    const width=rect[2]-rect[0],height=rect[3]-rect[1];
    if(width<=0 || height<=0)return;
    const margin=Math.min(height*.025,width*.025);
    const bottom=rect[3]-(controls ? MEDIA_BAR_HEIGHT*scale : margin);
    const fontSize=Math.max(10*scale,height*.05);
    let autoBottom=bottom;
    // Lay out each region from the newest cue upwards. Keep independent
    // regions and the ordinary auto-positioning cursor separate.
    let regionBottom;
    if (cues.some(cue=>cue.region)) {
      regionBottom = new Map();
      cues = cues.filter(cue=>!cue.region).concat(cues.filter(cue=>cue.region).reverse());
    }
    for(const cue of cues) {
      if(!cue.text || !cue.size)continue;
      const alignment=['start','left'].includes(cue.align)?'Left':['end','right'].includes(cue.align)?'Right':'Center';
      const anchor=cue.positionAlign==='auto' ? (alignment==='Left'?0:alignment==='Right'?1:.5)
        : cue.positionAlign==='line-left'?0:cue.positionAlign==='line-right'?1:.5;
      const position=cue.position==='auto' ? (alignment==='Left'?0:alignment==='Right'?1:.5) : cue.position/100;
      const maxWidth=Math.min(anchor>0?position/anchor:1,anchor<1?(1-position)/(1-anchor):1);
      const region=cue.region;
      if (region && (!region.width || !region.lines)) continue;
      const boxWidth=region?width*region.width/100:width;
      const boxLeft=region?rect[0]+(width*region.viewportAnchorX-boxWidth*region.regionAnchorX)/100:rect[0];
      const available=Math.max(1,Math.min(cue.size/100,maxWidth)*boxWidth);
      const left=boxLeft+boxWidth*position-anchor*available;
      const appearance=styled.values?.get(cue);
      const key=JSON.stringify([cue.text,fontSize,available,alignment,appearance]);
      let paragraph=captionParagraphs.get(key);
      if (!paragraph) {
        const style=new CanvasKit.ParagraphStyle({
          textStyle:{color:CanvasKit.WHITE,fontSize,fontFamilies},
          textAlign:CanvasKit.TextAlign[alignment]
        });
        const builder=CanvasKit.ParagraphBuilder.MakeFromFontCollection(style,fontCollection);
        if (!appearance) builder.addText(cue.text);
        else for(const run of appearance.runs) {
          builder.pushStyle(CanvasKit.TextStyle({
            color:canvasColor(CanvasKit,run.style.color),fontSize,fontFamilies,
            fontStyle:{weight:run.style.bold?700:400,width:5,
              slant:run.style.italic?CanvasKit.FontSlant.Italic:CanvasKit.FontSlant.Upright}
          }));
          builder.addText(run.text);
          builder.pop();
        }
        paragraph=builder.build();
        builder.delete();
        paragraph.layout(available);
        if (captionParagraphs.size >= 4) {
          const oldest=captionParagraphs.keys().next().value;
          captionParagraphs.get(oldest).delete();
          captionParagraphs.delete(oldest);
        }
        captionParagraphs.set(key,paragraph);
      }
      const blockHeight=paragraph.getHeight();
      let top=autoBottom-blockHeight;
      if (region) {
        const boxHeight=region.lines*blockHeight/Math.max(1,paragraph.getLineMetrics().length);
        const boxTop=rect[1]+(height*region.viewportAnchorY-boxHeight*region.regionAnchorY)/100;
        const clipBottom=Math.min(boxTop+boxHeight,controls?bottom:rect[3]);
        top=(regionBottom.get(region.index)??clipBottom)-blockHeight;
        regionBottom.set(region.index,top);
        if (top+blockHeight<=Math.max(rect[1],boxTop)) continue;
        canvas.save();
        canvas.clipRect(CanvasKit.LTRBRect(Math.max(rect[0],boxLeft),Math.max(rect[1],boxTop),
          Math.min(rect[2],boxLeft+boxWidth),clipBottom),CanvasKit.ClipOp.Intersect,false);
      } else if(cue.line==='auto')autoBottom=top;
      else if(cue.snapToLines){
        const lineHeight=blockHeight/Math.max(1,paragraph.getLineMetrics().length);
        top=cue.line<0 ? bottom+(cue.line+1)*lineHeight-blockHeight : rect[1]+cue.line*lineHeight;
      }
      else {
        const offset=cue.lineAlign==='center'?.5:cue.lineAlign==='end'?1:0;
        top=rect[1]+height*cue.line/100-blockHeight*offset;
      }
      if(!region)top=Math.max(rect[1],Math.min(bottom-blockHeight,top));
      const inkWidth=Math.min(available,paragraph.getLongestLine()+fontSize*.4);
      const offset=alignment==='Left'?0:alignment==='Right'?1:.5;
      paint.setColor(appearance?.background?canvasColor(CanvasKit,appearance.background):CanvasKit.Color(0,0,0,.8));
      canvas.drawRect(CanvasKit.XYWHRect(left+(available-inkWidth)*offset,top,inkWidth,blockHeight),paint);
      canvas.drawParagraph(paragraph,left,top);
      if(region)canvas.restore();
    }
  }

  /**
   * A media control bar in CSS pixels at (x, y), relative to the tile: a
   * play/pause mark, "m:ss / m:ss" and a progress track that clicks seek
   * (see mediaBarLayout). Video draws it over the picture, audio as its box.
   */
  function drawMediaBar(canvas, x, y, width, height, resource, scale, overlay) {
    const paint = new CanvasKit.Paint();
    paint.setAntiAlias(true);
    const box = CanvasKit.XYWHRect(x * scale, y * scale, width * scale, height * scale);
    paint.setColor(overlay ? CanvasKit.Color(0, 0, 0, 0.65) : CanvasKit.Color(241, 243, 244, 1));
    if (overlay) canvas.drawRect(box, paint);
    else canvas.drawRRect(CanvasKit.RRectXY(box, height / 2 * scale, height / 2 * scale), paint);
    paint.setColor(overlay ? CanvasKit.Color(255, 255, 255, 1) : CanvasKit.Color(32, 33, 36, 1));
    const middle = (y + height / 2) * scale;
    const iconX = (x + 12) * scale;
    if (resource?.playing) {
      canvas.drawRect(CanvasKit.XYWHRect(iconX, middle - 6 * scale, 3.5 * scale, 12 * scale), paint);
      canvas.drawRect(CanvasKit.XYWHRect(iconX + 6.5 * scale, middle - 6 * scale, 3.5 * scale, 12 * scale), paint);
    } else {
      const path = CanvasKit.Path.MakeFromSVGString(
        `M ${iconX} ${middle - 7 * scale} L ${iconX + 11 * scale} ${middle} L ${iconX} ${middle + 7 * scale} Z`);
      if (path) { canvas.drawPath(path, paint); path.delete(); }
    }
    const layout = mediaBarLayout(width);
    const duration = resource?.duration;
    const time = Math.max(0, Math.min(Number.isFinite(duration) ? duration : Infinity, resource?.time ?? 0));
    if (layout.timeWidth) {
      const text = `${formatMediaTime(time)} / ${Number.isFinite(duration) ? formatMediaTime(duration) : "--:--"}`;
      const paragraph = makeParagraph(text, { color: overlay ? "rgba(255, 255, 255, 1)" : "rgba(32, 33, 36, 1)",
        fontFamily: ["sans-serif"], fontWeight: 400 }, 11, scale);
      paragraph.layout(layout.timeWidth * scale);
      canvas.drawParagraph(paragraph, (x + layout.timeStart) * scale, middle - paragraph.getHeight() / 2);
      paragraph.delete();
    }
    const trackStart = (x + layout.trackStart) * scale;
    const trackWidth = (layout.trackEnd - layout.trackStart) * scale;
    paint.setColor(overlay ? CanvasKit.Color(255, 255, 255, 0.35) : CanvasKit.Color(0, 0, 0, 0.18));
    canvas.drawRRect(CanvasKit.RRectXY(CanvasKit.XYWHRect(trackStart, middle - 2 * scale, trackWidth, 4 * scale), 2 * scale, 2 * scale), paint);
    if (Number.isFinite(duration) && duration > 0) {
      const played = trackWidth * time / duration;
      paint.setColor(overlay ? CanvasKit.Color(255, 255, 255, 1) : CanvasKit.Color(26, 115, 232, 1));
      canvas.drawRRect(CanvasKit.RRectXY(CanvasKit.XYWHRect(trackStart, middle - 2 * scale, played, 4 * scale), 2 * scale, 2 * scale), paint);
      canvas.drawCircle(trackStart + played, middle, 5 * scale, paint);
    }
    paint.delete();
  }

  function drawHints(canvas, region) {
    if (!page.hintsVisible) return;
    const paint = new CanvasKit.Paint();
    paint.setColor(CanvasKit.Color(255, 238, 0, 1));
    for (const hint of page.hints) {
      const x = hint.x + hint.scrollX - region.x;
      const y = hint.y + hint.scrollY - region.y;
      canvas.drawRect(CanvasKit.XYWHRect(
        x * page.deviceScaleFactor,
        y * page.deviceScaleFactor,
        Math.max(18, hint.label.length * 10) * page.deviceScaleFactor,
        18 * page.deviceScaleFactor,
      ), paint);
      const builder = CanvasKit.ParagraphBuilder.MakeFromFontCollection(new CanvasKit.ParagraphStyle({
        textStyle: {
          color: CanvasKit.BLACK,
          fontFamilies,
          fontSize: 13 * page.deviceScaleFactor,
        },
        maxLines: 1,
      }), fontCollection);
      builder.addText(hint.label.toUpperCase());
      const paragraph = builder.build();
      builder.delete();
      paragraph.layout(30 * page.deviceScaleFactor);
      canvas.drawParagraph(
        paragraph,
        (x + 2) * page.deviceScaleFactor,
        y * page.deviceScaleFactor,
      );
      paragraph.delete();
    }
    paint.delete();
  }

  function replaceDocument(html, url, styleSheets = [], imageResources = emptyImageResources()) {
    replaceParsedDocument(parseHTMLDocument(html, url), styleSheets, imageResources);
  }

  /** `linkSheets` (link element -> { url, text }) makes the sheet list follow the DOM; without it the given sheets are fixed. */
  /** Marks a node whose own state changed (its subtree may restyle); null asks for a full restyle. */
  function markStyleDirty(node, features = [":state"]) {
    // Documents and fragments carry no state selectors read; their children's
    // changes arrive as mutation records.
    if (node?.nodeType === 9 || node?.nodeType === 11) return;
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    if (!element) styleChanges.full ||= node ? `touched ${node.nodeName}` : "unknown change";
    else {
      styleChanges.roots.add(element);
      const previous = styleChanges.rootFeatures.get(element);
      if (previous === animationChange && features === animationChange) return;
      styleChanges.rootFeatures.set(element, previous ? [...new Set([...previous, ...features])] : features);
    }
  }

  function interactionChanged(element,name) {
    // Pointer movements in a document with no dependent rules should still
    // update matches(), without scheduling a style and layout pass.
    // The built-in focus indicator depends on modality even on a page
    // without author :focus-visible rules.
    if (name !== "focus-visible" && selectorTraits[name] === false && !resourceElements?.shadowRoots().length) return;
    markStyleDirty(element,[":"+name]);
    page.dirty=true;
  }
  function nativeControlState(element) {
    return [element.value, element.checked, element.indeterminate, element.selected, element.selectedIndex];
  }

  /** HTML activation can change control properties without attribute records
   * (including a different radio in the same group). Compare these few native
   * states instead of restyling the entire document for every pointer click.
   */
  function controlStatesBeforeActivation() {
    return new Map(Array.from(page.document.querySelectorAll("input,select,textarea,option"),
      element => [element,nativeControlState(element)]));
  }

  function invalidateActivatedControls(previous) {
    for (const [element,before] of previous) {
      const after = nativeControlState(element);
      if (before.some((value,index) => value !== after[index])) {
        markStyleDirty(element);
        page.dirty = true;
      }
    }
  }

  function observeStyleChanges(document) {
    styleChanges.observer?.disconnect();
    styleChanges.records = [];
    styleChanges.roots = new Set();
    styleChanges.rootFeatures = new Map();
    styleChanges.shadowTouches = new Set();
    styleChanges.full = "new document";
    styleChanges.activeElement = null;
    styleChanges.focusAncestors = new Set();
    focusMovePending = false;
    observedShadowRoots = [];
    shadowStyleSheets = new Map();
    scopedAttributes = null;
    changedShadowHosts = null;
    const observer = new page.window.MutationObserver(records => {
      styleChanges.records.push(...records);
      // A module can await a dynamically inserted stylesheet before it changes
      // anything visible. Start the request even if no paint has been requested.
      if (document !== page.document || !page.linkSheets) return;
      const scopes = new Set();
      for (const record of records) {
        if (record.type === "attributes") {
          if (record.target.localName !== "link" ||
              !["href", "rel", "as", "disabled", "type", "media"].includes(record.attributeName)) continue;
          if (record.attributeName === "rel" && !prefetchRelation.test(record.target.getAttribute("rel")))
            linkPrefetches.delete(record.target);
        } else if (record.type !== "childList" || !Array.prototype.some.call(record.addedNodes, node =>
          node.localName === "link" || node.firstElementChild && node.querySelector?.("link"))) continue;
        const root = record.target.getRootNode();
        if (root === document || root.host?.isConnected) scopes.add(root);
      }
      for (const root of scopes) collectStyleSheets(root, page.url, page.linkSheets);
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
    styleChanges.observer = observer;
  }

  /**
   * What the stylesheets' selectors make sensitive: sibling combinators let
   * a change restyle the following siblings; :has() lets one change the
   * match of an ancestor (or, with + and ~, of an earlier sibling), so the
   * compounds that contain it are re-checked there (`hasCompounds`).
   */
  function selectorTraitsFor(sheets) {
    const quirks = inQuirksMode(page.document);
    if (selectorTraits.sheets === sheets && selectorTraits.quirks === quirks) return selectorTraits;
    if (selectorTraits.quirks !== quirks) sheetTraitsCache.clear();
    const parts = sheets.map(sheet=>sheetTraitsFor(sheet,quirks));
    // Only the sheets in use stay cached.
    if (sheetTraitsCache.size > sheets.length) for (const sheet of new Set(sheetTraitsCache.keys()).difference(new Set(sheets))) sheetTraitsCache.delete(sheet);
    const union = (key) => new Set(parts.flatMap((part) => [...part[key]]));
    const any = (key) => parts.some((part) => part[key]);
    selectorTraits = {
      sheets, quirks, hasSiblings: any("hasSiblings"), textValueState: any("textValueState"),
      hasCompounds: [...union("hasCompounds")], followedHas: union("followedHas"), structuralCompounds: [...union("structuralCompounds")],
      descendantFeatures: union("descendantFeatures"), siblingFeatures: union("siblingFeatures"),
      descendantTargets: mergeDescendantTargets(parts),
      structuralParents: mergeDescendantTargets(parts, 'structuralParents'),
      descendantStateCompounds: parts.flatMap((part) => part.descendantStateCompounds),
      siblingTargetCompounds: [...union("siblingTargetCompounds")],
      siblingStateFeatures: union("siblingStateFeatures"),
      siblingStateCompounds: parts.flatMap(part => part.siblingStateCompounds),
      nthOfFeatures: union("nthOfFeatures"),
      nthOfAncestorFeatures: union("nthOfAncestorFeatures"),
      observedAttributes: union("observedAttributes"),
      forward: any("forward"), firstChild: any("firstChild"), backward: any("backward"), lastChild: any("lastChild"),
      hover:any("hover"), active:any("active"), "focus-visible":any("focus-visible"),
      defined: any("defined"), target: any("target"), language: any("language"), heading: any("heading"), directionality: any("directionality"), validity: any("validity"), controlState: any("controlState"),
    };
    // Checked against the old compounds this time, re-recorded after the restyle.
    hasStateStale = true;
    return selectorTraits;
  }

  /**
   * One sheet's share of `selectorTraitsFor`, cached by its text (sheets come
   * and go one at a time, and parsing all of them again is slow).
   */
  function sheetTraitsFor(sheet,quirks) {
    let traits = sheetTraitsCache.get(sheet);
    if (traits) return traits;
    traits = sheetTraits(sheet,quirks);
    sheetTraitsCache.set(sheet, traits);
    return traits;
  }

  /**
   * The recorded :has(), structural and sibling-prefix matches. Keep old
   * maps across incremental rounds; stale sibling prefixes are checked
   * lazily below, so only compounds new to the sheets need a document scan.
   */
  function recordHasState(traits) {
    const reuse = hasState !== null;
    if (compiledCompounds.size >= MAX_COMPILED_COMPOUNDS) compiledCompounds.clear();
    // Match newly needed compounds in one walk. The invalidation paths
    // update their sets independently, even for the same compound.
    const missing = [];
    const collect = (compounds, previous) => {
      for (const compound of compounds) {
        if (!reuse || !previous?.has(compound)) missing.push(compound);
      }
    };
    collect(traits.hasCompounds, hasState);
    collect(traits.structuralCompounds, structuralState);
    collect(traits.siblingTargetCompounds, siblingState);
    const matched = missing.length ? matchSelectors(page.document, missing, compiledCompounds) : null;
    const claimed = new Set();
    const record = (compounds, previous) => {
      const state = new Map();
      for (const compound of compounds) {
        if (reuse && previous?.has(compound)) state.set(compound, previous.get(compound));
        else {
          const elements = matched.get(compound);
          if (!elements) continue; // invalid selectors never match
          state.set(compound, claimed.has(compound) ? new Set(elements) : elements);
          claimed.add(compound);
        }
      }
      return state;
    };
    hasState = record(traits.hasCompounds, hasState);
    hasChecks = Array.from(hasState, ([compound, matched]) => {
      const compiled = compiledCompounds.get(compound);
      // Only a single selector group can require these subject keys. Use
      // the same parsed tokens as the matcher, including escaped class names.
      const subject = compiled?.length === 1 ? compiled[0][0] : null;
      const requiredTag = subject?.tagName === "*" ? null : subject?.tagName?.toUpperCase();
      const name = subject?.classNames?.[0];
      return {compound, matched, compiled, requiredClass: traits.quirks ? asciiLower(name) : name, requiredTag};
    });
    // A plain subject containing a single direct-child test only depends on
    // the element itself and its immediate children. Keep complex selectors
    // (including nested pseudos and escaped names) on the general path.
    const direct = /^[\w.#*-]*:has\(\s*>\s*[\w.#*-]+\s*\)$/;
    directChildChecks = hasChecks.filter(check => direct.test(check.compound));
    hasChecks = hasChecks.filter(check => !direct.test(check.compound));
    structuralState = record(traits.structuralCompounds, structuralState);
    siblingState = record(traits.siblingTargetCompounds, siblingState);
    if (!reuse) {
      siblingStateVersion = 0;
      siblingStateChanges = new WeakMap();
      siblingStateChecks = new WeakMap();
    }
  }

  /** Defer stale sibling-prefix checks; ancestor changes must not walk a subtree. */
  function invalidateSiblingState(element) {
    if (siblingState?.size) siblingStateChanges.set(element, ++siblingStateVersion);
  }

  function siblingStateIsStale(element) {
    if (!siblingStateVersion) return false;
    const checked = siblingStateChecks.get(element) ?? 0;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement)
      if ((siblingStateChanges.get(ancestor) ?? 0) > checked) return true;
    return false;
  }

  /** Brings the recorded matches of an inserted subtree up to date (it may have been in the document before). */
  function recordInserted(root) {
    const states = [hasState, structuralState, siblingState].filter(Boolean);
    const now = matchSelectors(root, states.flatMap((state) => [...state.keys()]), compiledCompounds);
    let elements;
    for (const state of states) {
      for (const [compound, matched] of state) {
        const inside = now.get(compound);
        if (!inside) continue;
        // With no previous matches there is nothing stale to remove, even
        // when reinserting a subtree. Record just the newly matched elements.
        if (!matched.size) {
          for (const element of inside) matched.add(element);
          continue;
        }
        // Selector evaluation has finished; the following Set updates cannot
        // run script, so one subtree snapshot serves every compound.
        elements ??= [root, ...root.getElementsByTagName("*")];
        for (const element of elements) {
          if (inside.has(element)) matched.add(element); else matched.delete(element);
        }
      }
    }
  }


  /** element.matches(compound), with the compound compiled once (see matchSelectors). */
  function matchesCompound(element, compound) {
    let compiled = compiledCompounds.get(compound);
    if (compiled === undefined) {
      compiled = compileSelector(element, compound);
      if (compiled === undefined) return element.matches(compound);
      if (compiledCompounds.size >= MAX_COMPILED_COMPOUNDS) compiledCompounds.clear();
      compiledCompounds.set(compound, compiled);
    }
    return compiled !== null && matchesCompiled(element, compiled);
  }

  /** Re-checks `element` against recorded compounds; whether any match changed (the state is updated). */
  function matchesChanged(state, element, parents) {
    let changed = false;
    for (const [compound, matched] of state ?? []) {
      let now = false;
      try { now = matchesCompound(element, compound); } catch {}
      if (now === matched.has(element)) continue;
      if (now) matched.add(element); else matched.delete(element);
      // Always keep the structural match current, even outside a matching
      // parent. A later class change can activate the rule independently.
      const classes = parents?.get(compound);
      if (classes && element.parentElement && ![...element.parentElement.classList].some(name => classes.has(name))) continue;
      changed = true;
    }
    return changed;
  }

  /**
   * Elements whose :has() matches changed around a mutated node: its
   * ancestors (and their earlier siblings for :has(+ / ~)), re-checked
   * against the recorded state, which is updated as it goes.
   */
  function hasChanges(traits, node, add, checked) {
    if (!hasState || hasState.size === 0) return;
    const first = node?.nodeType === 1 ? node : node?.parentElement;
    if (directChildChecks.length) {
      for (const candidate of [first, first?.parentElement]) {
        if (!candidate || checked.direct.has(candidate)) continue;
        checked.direct.add(candidate);
        checkCandidate(candidate, directChildChecks);
      }
    }
    if (!hasChecks.length) return;
    for (let element = first; element; element = element.parentElement) {
      // The records describe one final DOM, so each element is checked once a
      // round; its ancestors were too when it was.
      if (checked.general.has(element)) return;
      // With sibling-sensitive selectors, a checked sibling also covers
      // every sibling before it in this batch's final DOM.
      for (let candidate = element; candidate && !checked.general.has(candidate);
        candidate = traits.hasSiblings ? candidate.previousElementSibling : null) {
        checked.general.add(candidate);
        checkCandidate(candidate, hasChecks);
      }
    }
    function checkCandidate(candidate, checks) {
      let classes, tag;
      for (let i = 0; i < checks.length; i++) {
        const {compound, matched, compiled, requiredClass, requiredTag} = checks[i];
        let now = false;
        try {
          if (!requiredTag || requiredTag === (tag ??= candidate.localName.toUpperCase())) {
            if (requiredClass) classes ??= selectorClassEntry(candidate);
            if (!requiredClass || (classes.membership ? classes.membership.has(requiredClass) : classes.tokens.includes(requiredClass)))
              now = compiled ? matchesCompiled(candidate, compiled) : matchesCompound(candidate, compound);
          }
        } catch {}
        if (now === matched.has(candidate)) continue;
        if (now) matched.add(candidate); else matched.delete(candidate);
        add(candidate);
        if (traits.followedHas.has(compound)) checked.queueFollowingSiblings(candidate.nextElementSibling);
      }
    }
  }

  function markRenderBranch(target) {
    if (!renderTreeChanges) return;
    for (let element = target?.nodeType === 1 ? target : target?.parentElement; element;
        element = renderTreeChanges.composed ? composedParentElement(element) : element.parentElement) {
      if (renderTreeChanges.dirty.has(element)) break;
      renderTreeChanges.dirty.add(element);
    }
  }

  function trackRenderTreeRecords(records) {
    if (!renderTreeChanges) return;
    for (const record of records) {
      if (record.target.nodeType === 9 || record.target.nodeType === 11) {
        renderTreeChanges = null;
        return;
      }
      markRenderBranch(record.target);
      if (record.type === "childList") for (const node of record.addedNodes) {
        // The subtree could have changed while detached, out of observation.
        if (node.nodeType === 1) renderTreeChanges.inserted.add(node);
      }
    }
    for (const node of styleChanges.shadowTouches) {
      if (!node) { renderTreeChanges = null; break; }
      markRenderBranch(node);
    }
    for (const element of styleChanges.roots) markRenderBranch(element);
  }

  /**
   * The style computation's dirty set, or null for a full restyle. Pending
   * mutation records become subtree roots: an attribute change restyles the
   * element's subtree (descendant selectors), a child list change its
   * parent's (structural pseudo-classes), with siblings included when the
   * sheets use sibling combinators; a change :has() may observe restyles all.
   */
  function takeStyleChanges(sheets) {
    const traits = selectorTraitsFor(sheets);
    const records = styleChanges.records;
    if (styleChanges.observer) records.push(...styleChanges.observer.takeRecords());
    if(wheelTransaction&&records.length){
      // Removal followed by reinsertion in the same parent still ends capture.
      outer:for(const record of records)if(record.type==='childList'){
        for(const removed of record.removedNodes)if(removed.contains(wheelTransaction.target)){
          wheelTransaction=null;
          break outer;
        }
      }
    }
    // A visible geometry read commonly flushes its layout immediately after
    // a style-only pass. With no new inputs and no disabled focus to fix,
    // the second pass has no selector, control or focus work to collect.
    if (!records.length && !styleChanges.full && hasState && sheets === computedSheets
      && !styleChanges.shadowTouches.size && !changedShadowHosts?.size
      && styleChanges.activeElement === (page.document[activeElementSymbol]??null)
      && (!page.document[activeElementSymbol] || !actuallyDisabled(page.document[activeElementSymbol]))) {
      if (!styleChanges.roots.size) {
        lastStyleReason = "0 root(s), 0 self";
        return noStyleChanges;
      }
      // Sampling does not mutate selector state. A mixed invalidation
      // gets a merged feature array and follows normal dependency checks.
      if (shadowStyleSheets.size && [...styleChanges.roots].every(node =>
          styleChanges.rootFeatures.get(node) === animationChange)) {
        const self = styleChanges.roots;
        styleChanges.roots = new Set();
        styleChanges.rootFeatures = new Map();
        lastStyleReason = "shadow animation samples";
        return {...noStyleChanges, self, samplesOnly:true};
      }
    }

    // Ordinary attribute edits cannot move nodes between slots. A style
    // attribute in the document still runs normal selector invalidation
    // (including :has and siblings). Inside a shadow tree check that tree's
    // host, without walking back out through unrelated enclosing slots.
    let attributeHosts;
    const localAttribute = (node, name) => {
      if (node?.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false;
      // State reflected by a component inside a shadow tree is visible to
      // that tree's rules. Keep reassignment and exported parts conservative.
      if (node.localName.includes('-') &&
          !['slot','name','part','exportparts','dir','lang','form','disabled','id'].includes(name)) {
        if (node.getRootNode().host) return true;
        // Document component attributes can also be visible through
        // :host-context, ::slotted and other scopes. Only a simple :host
        // dependency is bounded by the component's own subtree. Class
        // selectors and UA state need more than attribute-name checks.
        if (!['class','tabindex','inert','hidden','contenteditable','popover','is'].includes(name)) {
          if (!shadowObservesAttribute(node, name)) return true;
          if (!scopedAttributes.nonHost.has(name)) {
            (attributeHosts ??= new Set()).add(node);
            return true;
          }
        }
      }
      if (name === 'style' || name.startsWith('data-') || name.startsWith('aria-') ||
          node.tagName === 'IMG' && ['src','srcset','sizes'].includes(name) ||
          node.tagName === 'VIDEO' && ['src','preload','playsinline','tabindex'].includes(name))
        return !!node.getRootNode().host || !shadowObservesAttribute(node, name);
      return false;
    };
    // Standalone resource and measurement boxes outside any host cannot
    // redistribute existing slots. Exclude controls, direction-sensitive
    // ancestors and shadow hosts. Keep the ordinary document invalidation
    // and recheck scopes observing structural changes through a host.
    let documentInsertions;
    const localChildList = record => {
      const target = record.target;
      if (target.nodeType === 1) {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.every(node => node.nodeType === 8)) return true; // comments are not slottable
        const body = page.document.body;
        const head = target === page.document.head;
        // A trailing overlay outside body cannot redistribute slottables
        // or take precedence over existing IDs. Keep the ordinary structural
        // checks (including body:last-child) and tree-dependent host rules.
        const tail = target === page.document.documentElement && body && !record.nextSibling &&
          nodes.every(node => node.nodeType === 1 && !node.firstChild &&
            (node.localName === 'div' || node.localName === 'span'));
        if (!head && target !== body && !tail) {
          // Text changes in a leaf can affect :empty. Keep the general path
          // when that could change a following sibling or filtered ranking.
          if (target.parentElement !== body || !body || shadowRootFor(body) || hasAutoDirection(body) ||
              !['DIV','SPAN'].includes(target.tagName) || target.childElementCount || target.nextElementSibling ||
              traits.nthOfFeatures.size || nodes.some(node => node.nodeType === 1)) return false;
        }
        if (shadowRootFor(target) || hasAutoDirection(target) || hasAutoDirection(page.document.documentElement)) return false;
        documentInsertions ??= new Set();
        for (const node of nodes) {
          if (node.nodeType === 3 || node.nodeType === 8) continue;
          if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || (!tail && node.hasAttribute('id')) || shadowRootFor(node) ||
              !['link','script','iframe','div','span','a'].includes(node.localName) ||
              (node.localName === 'a' && node.hasAttribute('name'))) return false;
          if (node.isConnected) documentInsertions.add(node);
          for (const child of node.childNodes) nodes.push(child);
        }
        return true;
      }
      // A leaf directly in a shadow root cannot displace slottables unless
      // it is itself a slot or brings another shadow tree.
      if (!(target.nodeType === 11 && target.host) || record.removedNodes.length || !record.addedNodes.length) return false;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || node.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
            node.parentNode !== target || node.childNodes.length || shadowRootFor(node) ||
            node.localName === 'slot') return false;
      }
      return true;
    };
    const focused = page.document[activeElementSymbol];
    const stableComposition = shadowStyleSheets.size && !styleChanges.full && hasState &&
      sheets === computedSheets && !changedShadowHosts?.size && !styleChanges.shadowTouches.size &&
      (!focused || !actuallyDisabled(focused)) &&
      records.every(record => {
        if (record.type === 'attributes') return localAttribute(record.target,record.attributeName);
        if (record.type === 'childList') return localChildList(record);
        // Text in a component (for example a changing elapsed time) can
        // affect :empty and direction inside its host, but cannot reassign
        // slots. Recompute that whole scope and rebuild its text runs.
        return record.type === 'characterData' && record.target.nodeType === 3 &&
          record.target.getRootNode().host && record.target.parentElement?.tagName !== 'STYLE';
      }) && [...styleChanges.roots].every(node => {
        const features = styleChanges.rootFeatures.get(node);
        // The entire newly inserted branch is already a dirty root, including
        // any state established on its nodes while they were detached.
        return documentInsertions?.has(node) || features === animationChange ||
          features?.length === 1 && features[0] === ':defined' ||
          features?.every(feature => interactionFeatures.has(feature)) ||
          features?.length === 1 && features[0] === '[style' && localAttribute(node,'style');
      });

    trackRenderTreeRecords(records);

    // Video controls are read from the live DOM when building the display
    // list. Their presence changes paint even when layout input is identical.
    if (records.some(record => record.type === "attributes" && record.attributeName === "controls"
      && record.target?.tagName === "VIDEO")) {
      page.resourcePaintDirty = true;
      page.needsPaint = true;
    }

    // qml handle begin: QML visual attributes invalidate retained rendering
    if (hasQmlDomImages(page.document) && qmlTextureVisibilityChanged(records, page.document)) {
      page.resourcePaintDirty = true;
      page.needsPaint = true;
    }
    // qml handle end

    const roots = styleChanges.roots;
    const scopedMutationHosts = new Set();
    // Only a real host or a node inside its DOM/composed subtree can be
    // bounded by that scope. Ordinary ancestors must retain their normal
    // document-selector invalidation, rather than being reduced to one host.
    const mutationHostFor = node => {
      if (!shadowStyleSheets.size) return null;
      // A slot can project only children of its own host. Crossing each
      // shadow boundary via its host therefore reaches the same document
      // ancestors as walking composed parents, without resolving slots or
      // searching every shadow root for every mutation in the batch.
      let root = node?.getRootNode();
      while (root?.nodeType === 11 && root.host) {
        node = root.host;
        root = node.getRootNode();
      }
      if (root !== page.document) return null;
      let result = null;
      for (; node; node = node.parentElement)
        if (shadowStyleSheets.has(shadowRootFor(node))) result = node;
      return result;
    };
    // Explicit roots mean that state-dependent selectors may need restyling;
    // only form control properties below also change render-tree content.
    // DOM mutation records identify other structural/content changes.
    // XML source presentation includes every attribute, comment and PI, even
    // when it has no CSS effect. A style-only read may drain these records;
    // retain the revision until the next actual render-tree build.
    const xmlChanged = isXMLMimeType(page.document.contentType) && records.length !== 0;
    if (xmlChanged) xmlRevision++;
    let treeDirty = Boolean(changedShadowHosts?.size) || xmlChanged && page.renderTree?.root?.pseudo === 'xml-source';
    let full = styleChanges.full;
    // Scope changes have a separate provenance from global invalidation.
    // Only mutations inside a changed host can be covered by its complete
    // composed-subtree restyle. Look up the affected path once, even if the
    // document has just created hundreds of unrelated shadow trees.
    const coveredShadow = node => {
      if (!changedShadowHosts) return false;
      if (node.nodeType === 11) return changedShadowHosts.has(node.host);
      for (; node; node = composedParentElement(node))
        if (changedShadowHosts.has(node)) return true;
      return false;
    };
    for (const node of styleChanges.shadowTouches) {
      if (node && !node.isConnected) continue;
      // Unknown writes can alter state outside a newly changed scope (manual
      // slot assignment is one example). A known record on the same host must
      // never cover or erase this independent conservative invalidation.
      if (changedShadowHosts?.size || shadowStyleSheets.size && styleEngine.shadowChangesRequireFull(node)) {
        full ||= 'shadow tree mutation'; break;
      }
    }
    // Focus fixup can run page callbacks synchronously after the observer's
    // current batch has been taken. This pass cannot prove stable branches.
    const blurredDisabledControl = fixDisabledFocus(page.document);
    const active = page.document[activeElementSymbol]??null;
    const previousActive = styleChanges.activeElement;
    if (blurredDisabledControl || active !== previousActive) renderTreeChanges = null;
    const previousFocusAncestors = styleChanges.focusAncestors;
    const focusAncestors = new Set();
    for (let element = active; element; element = composedParentElement(element)) focusAncestors.add(element);
    styleChanges.activeElement = active;
    styleChanges.focusAncestors = focusAncestors;
    // Elements whose subtree restyles (`roots`), and elements whose own
    // matches may change but whose subtree restyles only if their style does
    // (`self`, decided by the style engine).
    const self = new Set();
    const descendantInvalidations = new Map();
    const add = (element) => { roots.add(element); invalidateSiblingState(element); };
    // Elements checked for :has()/structural state, and sibling checks queued
    // until all ancestor mutations in this batch are known.
    const siblingPending = new Set(), adjacentPending = new Set();
    let siblingSelfOnly;
    const structuralChecked = new Set();
    let forwardChecked, backwardChecked;
    const inserted = new Set();
    // Siblings after a change: their own matches may differ; their subtrees
    // only when a non-subject compound right of + / ~ now matches differently.
    const queueFollowingSiblings = (first, checkPrefixes = true) => {
      if (!first) return;
      // A later edit can require the full prefix check over the same suffix.
      // Keep the two walks independent so the first cannot suppress the second.
      const pending = checkPrefixes ? siblingPending : (siblingSelfOnly ??= new Set());
      for (let node = first; node && !pending.has(node); node = node.nextElementSibling) {
        self.add(node);
        pending.add(node);
      }
    };
    const hasChecked = {general: new Set(), direct: new Set(), queueFollowingSiblings};
    const featureMatches = (used, changedFeatures) => changedFeatures.some((feature) => feature === ":state"
      ? [...used].some((candidate) => candidate.startsWith(":"))
      : used.has(feature));
    const stateAffects = (element, changedFeatures, compounds, visit) => {
      if (!compounds.length) return false;
      const states = changedFeatures.filter((feature) => feature.startsWith(":"));
      if (!states.length) return false;
      const available = new Set(elementFeatures(element));
      return compounds.some((entry) => (states.includes(":state") || entry.states.some((state) => states.includes(state)))
        && entry.required.every((feature) => available.has(feature))
        && entry.alternatives.every(group => group.some(required => required.every(feature => available.has(feature))))
        && (!visit || visit(entry)));
    };
    const nthOfParentsChecked = new Set();
    /** An element whose features changed: itself, and wider where non-subject compounds use them. */
    const changed = (element, features) => {
      self.add(element);
      const interactionOnly = features.length && features.every(f => interactionFeatures.has(f) || f === ":focus-within");
      const affectsPrefix = traits.siblingStateFeatures.has("*") || featureMatches(traits.siblingStateFeatures, features);
      if (affectsPrefix) invalidateSiblingState(element);
      const ordinary = features.filter((feature) => !feature.startsWith(":"));
      if (stateAffects(element, features, traits.descendantStateCompounds)) roots.add(element);
      queueDescendantInvalidation(descendantInvalidations, roots, element, ordinary, traits.descendantTargets);
      if (traits.siblingFeatures.has("*") || featureMatches(traits.siblingFeatures, features)) {
        // A pointer/focus change may affect a following sibling itself but
        // none of the prefixes targeting descendants. Leave unrelated stale
        // prefixes for their next relevant change. DOM and form edits can
        // have indirect effects, so keep checking those unconditionally.
        const next = element.nextElementSibling;
        if (!interactionOnly) queueFollowingSiblings(next);
        else if (next) {
          let adjacent, general = false, subtree = false;
          stateAffects(element, features, traits.siblingStateCompounds, entry => {
            if (entry.general) {
              general = true;
              subtree ||= entry.prefix;
            } else if (!entry.adjacent.length || (adjacent ??= elementFeatures(next)).includes(entry.adjacent[0])) {
              self.add(next);
              if (entry.prefix) adjacentPending.add(next);
            }
            return subtree;
          });
          if (general) queueFollowingSiblings(next, subtree);
        }
      }
      if (featureMatches(traits.nthOfFeatures, features)) {
        const observesDescendants = featureMatches(traits.nthOfAncestorFeatures, features);
        for (let candidate = element; candidate; candidate = observesDescendants ? candidate.parentElement : null) {
          const parent = candidate.parentNode;
          if (parent && !nthOfParentsChecked.has(parent)) {
            nthOfParentsChecked.add(parent);
            // Filter membership changes affect either direction's ranking.
            // Relational filters such as `of :has(:state(on))` can change an
            // ancestor's membership too. Visit only those sibling lists,
            // once per invalidation batch, without scanning their subtrees.
            for (const sibling of parent.children ?? []) {
              touchSibling(sibling);
              siblingPending.add(sibling);
              hasChanges(traits, sibling, add, hasChecked);
            }
          }
        }
      }
      hasChanges(traits, element, add, hasChecked);
    };
    // Inherited disabledness changes controls even when their attributes did
    // not change. Propagate only for sheets observing these states, using the
    // same incremental :has()/sibling/descendant paths as other state changes.
    // :dir(auto) can change its ancestor's state when DOM text changes.
    // Visit each affected element at most once in this mutation batch; pages
    // that do not use :dir take no extra subtree walk.
    const directionChecked = new Set();
    const directionChanges = (element, ancestors = false, selfChanged = true) => {
      if (!element || !traits.directionality && !documentUsesAutoDirection(page.document)) return;
      const update = root => {
        if (directionChecked.has(root)) return;
        if (!traits.directionality) { directionChecked.add(root); self.add(root); return; }
        const stack = [root];
        while (stack.length) {
          const node = stack.pop();
          if (directionChecked.has(node)) continue;
          directionChecked.add(node); changed(node, [":dir"]);
          for (const child of node.children) stack.push(child);
        }
      };
      if (selfChanged || hasAutoDirection(element)) update(element);
      if (ancestors) for (let parent=element.parentElement;parent;parent=parent.parentElement)
        if (hasAutoDirection(parent)) update(parent);
    };
    const controlStateChecked = new Set();
    const controlStateChanges = (element, descendants = false, editable = false) => {
      if (!traits.controlState || !element) return;
      const update = control => {
        if (controlStateChecked.has(control)) return;
        controlStateChecked.add(control);
        changed(control, [":disabled", ":enabled", ":read-only", ":read-write"]);
      };
      update(element);
      if (descendants) for (const control of editable ? element.querySelectorAll('*') : element.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', '*'))
        if (editable || supportsDisabled(control)) update(control);
    };
    // Unlike most states, validity can also change a fieldset ancestor and
    // a form outside this subtree. Only sheets using these pseudo-classes
    // need that propagation; feed the regular incremental invalidation path.
    const validityChecked = new Set();
    let validityRadiosChecked = false;
    const validityChanges = (node, { descendants = false, structure = false, radios = false } = {}) => {
      if (!traits.validity) return;
      const update = (element) => {
        if (validityChecked.has(element)) return;
        validityChecked.add(element);
        changed(element, element.tagName === "INPUT" ? [":valid", ":invalid", ":in-range", ":out-of-range"] : [":valid", ":invalid"]);
      };
      const updateControls = (root) => {
        for (const control of root.querySelectorAll('input,select,textarea,button,fieldset')) update(control);
      };
      const element = node?.nodeType === 1 ? node : node?.parentElement;
      if (descendants && element) updateControls(element);
      // A radio changes the validity of its peers, and mutation records do
      // not retain the previous group after a type/name/form change. Include
      // radios once per affected batch, not for ordinary text input changes.
      if (radios || structure || element?.tagName === "FORM" || element?.tagName === "INPUT" && element.type === "radio") {
        if (!validityRadiosChecked) {
          validityRadiosChecked = true;
          for (const control of page.document.getElementsByTagName("input")) {
            if (control.type !== "radio") continue;
            update(control);
            for (let parent = control.parentElement; parent; parent = parent.parentElement) {
              if (parent.tagName === "FIELDSET") update(parent);
            }
          }
        }
      }
      for (let element = node?.nodeType === 1 ? node : node?.parentElement; element; element = element.parentElement) {
        if (["INPUT", "SELECT", "TEXTAREA", "BUTTON", "FIELDSET", "FORM"].includes(element.tagName)) update(element);
        // Moving legends changes which existing descendants are exempt from
        // disabled state even when those controls themselves were not moved.
        if (structure && element.tagName === "FIELDSET" && element.disabled) updateControls(element);
      }
      // Reassociation/removal can change an old owner that node.form no
      // longer identifies, so include each form once in this mutation batch.
      for (const form of page.document.getElementsByTagName("form")) update(form);
    };
    const touchSibling = (element) => {
      self.add(element);
      if (structuralChecked.has(element)) return;
      structuralChecked.add(element);
      if (matchesChanged(structuralState, element, traits.structuralParents)) add(element);
    };
    if (!full && !hasState) full = "first restyle";
    // Only the explicitly marked roots need converting to feature changes;
    // roots added by relational/focus invalidation below must remain roots.
    let interactions;
    const interaction = (element, features) => {
      if (stableComposition) {
        (interactions ??= new Set()).add(element);
        // Document selectors don't cross into a component. The scope's own
        // rules are handled together after both focus paths are known.
        if (element.getRootNode().host) { self.add(element); return; }
      }
      changed(element, features);
    };
    const markedRoots = [...roots];
    roots.clear();
    // A newly attached scope can redistribute its own descendants, so it
    // still needs a composed traversal. Initial attributes on those hosts
    // can join this pass if other scopes cannot observe the attributes.
    // definedChanged forces a full pass for cross-scope :defined selectors.
    const knownChanges = !full && !styleChanges.shadowTouches.size && hasState &&
      !active && !previousActive && !blurredDisabledControl;
    const initialScopes = !!changedShadowHosts?.size && knownChanges && sheets === computedSheets &&
      records.every(record => record.type === 'attributes' && changedShadowHosts.has(record.target) &&
        record.target.getRootNode() === page.document && localAttribute(record.target, record.attributeName)) &&
      markedRoots.every(node => {
        const features = styleChanges.rootFeatures.get(node);
        // A constructor can initialize temporary controls and write inline
        // styles in its new root before the observer is attached. Neither
        // changes the selector inputs of existing, unrelated scopes.
        if (!node.isConnected) return node.ownerDocument === page.document &&
          features?.every(feature => feature === '[style' || feature === ':state');
        return features === animationChange || features?.length === 1 &&
          (features[0] === ':defined' || features[0] === '[style' && changedShadowHosts.has(node.getRootNode().host));
      });
    const bounded = !initialScopes && !stableComposition && knownChanges && records.length &&
      shadowStyleSheets.size && styleEngine.canBoundShadowMutations() &&
      boundedShadowMutations(page.document, records, markedRoots, styleChanges.rootFeatures,
        changedShadowHosts, animationChange, localAttribute, localChildList);
    if (bounded) for (const host of bounded) roots.add(host);
    const unchangedOutside = initialScopes || !!bounded;
    if (stableComposition && documentInsertions || bounded) styleEngine.collectDocumentTreeHosts(roots);
    const localScopes = stableComposition || unchangedOutside;
    if (localScopes && attributeHosts) for (const host of attributeHosts) roots.add(host);
    for (const element of markedRoots) {
      if (!full) {
        if (unchangedOutside && !element.isConnected) continue;
        const features = styleChanges.rootFeatures.get(element) ?? [":state"];
        // A container's own style can stay identical while descendant
        // queries change. Always traverse the queried subtree in that case.
        if (features.includes(":scroll-state")) {
          if (styleEngine.shadowChangesRequireFull(element)) full = "scroll-state snapshot";
          else add(element);
          if (features.length === 1) continue;
        }
        if (features.length === 1 && features[0] === ':defined') {
          const scope = element.getRootNode();
          if (scope.nodeType === 11 && scope.host) { roots.add(scope.host); continue; }
        }
        if (localScopes && features === animationChange) { self.add(element); continue; }
        if (localScopes) {
          if (interactionFeatures.has(features[0])) { interaction(element, features); continue; }
          const host = element.getRootNode().host;
          if (host) { roots.add(host); continue; }
        }
        // Inline CSSOM can change pending shorthand identity with equal style
        // text. Its explicit attribute feature still forces the owning scope.
        const scopedHost = !localScopes && features.every(feature => !feature.startsWith(':')) && mutationHostFor(element);
        if (scopedHost) {
          scopedMutationHosts.add(scopedHost);
          if (element.getRootNode().host) continue;
        }
        // Form control properties (value, checked, selected and selection)
        // also supply visible render-tree content without attribute records.
        // A button renders its DOM children; its state still updates selectors.
        // The immutable-tree comparison still avoids layout when unchanged.
        if (features.includes(":state") && ["INPUT", "TEXTAREA", "SELECT", "OPTION"].includes(element.tagName)) treeDirty = true;
        changed(element, features);
        if (features.includes(":state") && ["INPUT", "TEXTAREA"].includes(element.tagName)) {
          directionChanges(element);
          if (traits.textValueState) changed(element, [":placeholder-shown"]);
        }
        if (features.includes(":state") && ["INPUT", "SELECT", "TEXTAREA", "BUTTON", "OPTION", "FIELDSET", "FORM"].includes(element.tagName)) validityChanges(element);
      }
    }
    if (!full) {
      // Focus affects the two subjects, their :focus-within ancestor paths,
      // and selectors related to those nodes. Keep the previous path because
      // the old focused element may have been removed or reparented already.
      if (active !== previousActive) {
        for (let node=previousActive;node;node=node.getRootNode().host)interaction(node,[":focus",":focus-visible"]);
        for (let node=active;node;node=node.getRootNode().host)interaction(node,[":focus",":focus-visible"]);
      }
      for (const element of previousFocusAncestors) if (!focusAncestors.has(element)) interaction(element, [":focus-within"]);
      for (const element of focusAncestors) if (!previousFocusAncestors.has(element)) interaction(element, [":focus-within"]);
      if (interactions && !styleEngine.collectShadowInteractions(interactions, roots, self))
        full = "document part interaction";
    }
    let classWrites, styleWrites;
    for (const record of records) {
      if (full) break;
      const target = record.target;
      if (localScopes && target.getRootNode().host) {
        roots.add(target.getRootNode().host);
        treeDirty = true;
        continue;
      }
      const scopedHost = !localScopes && mutationHostFor(target);
      if (scopedHost) {
        scopedMutationHosts.add(scopedHost);
        // Document selectors do not enter a shadow root. Its complete host
        // subtree will be recomputed, including nested roots and slot content.
        if (target.nodeType === 11 || target.getRootNode?.().host) {
          treeDirty = true;
          continue;
        }
      }
      if ((target.nodeType === 11 || target.getRootNode().host) && coveredShadow(target)) {
        treeDirty = true;
        continue;
      }
      // Document selector traits do not describe shadow/slot dependencies.
      // Keep those updates coherent, while unrelated ordinary DOM changes
      // retain the existing targeted invalidation and propagation below.
      // An attribute on an ordinary ancestor can first use document traits
      // to distinguish its own matches from descendant changes. The style
      // engine still rejects dirty subtrees crossing a scoped boundary, and
      // scoped selectors observing outside state reject the self-only case.
      if (!localScopes && !scopedHost && styleEngine.shadowChangesRequireFull(target)
        && !((record.type === 'attributes' || changedShadowHosts?.size)
          && !styleEngine.shadowChangesRequireFull(target, true))) {
        full = 'shadow tree mutation'; break;
      }
      if (record.type === "attributes") {
        if (target.nodeType !== 1) continue;
        const name = record.attributeName;
        // Only the first old value and the live value bound this style flush.
        // Intermediate classes can otherwise invalidate entire subtrees.
        // Explicit CSSOM roots and shadow dependencies were handled above.
        if (records.length > 1 && (name === "class" || name === "style")
          && !record.attributeNamespace && target.namespaceURI === "http://www.w3.org/1999/xhtml") {
          const seen = name === "class" ? (classWrites ??= new Set()) : (styleWrites ??= new Set());
          if (seen.has(target)) continue;
          seen.add(target);
        }
        // Happy DOM reports null for an empty attribute's previous value on
        // removal. Null therefore cannot prove that the attribute is unchanged.
        if (record.oldValue !== null && record.oldValue === target.getAttribute(name)) continue;
        if (styleEngine.queriedAttributes.has(target)) add(target);
        // data/ARIA/title changes have no direct render-tree representation;
        // selectors that observe them are handled by the style diff below.
        // Other attributes may alter controls, replaced elements or visibility.
        const metadata = name.startsWith("data-") || name.startsWith("aria-") ||
          name === "title" && target.tagName !== "ABBR" && target.tagName !== "ACRONYM";
        // HTML class/style affect rendering through computed CSS. A real
        // computed-value change below still rebuilds; equivalent output can
        // retain the tree. Foreign attributes may also alter SVG extraction.
        const cssOnly = target.namespaceURI === "http://www.w3.org/1999/xhtml" && (name === "style" || name === "class");
        if (metadata) {
          if (!traits.observedAttributes.has(name.toLowerCase())) continue;
        } else if (!cssOnly) treeDirty = true;
        const features = ["[" + name];
        if (traits.textValueState && (name === "placeholder" || name === "type" || name === "value") &&
            (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) features.push(":placeholder-shown");
        if (name === "class") {
          const before = new Set(String(record.oldValue ?? "").split(/\s+/).filter(Boolean));
          const after = new Set(target.classList);
          for (const value of before) if (!after.has(value)) features.push("." + value);
          for (const value of after) if (!before.has(value)) features.push("." + value);
        } else if (name === "id") {
          if (record.oldValue) features.push("#" + record.oldValue);
          const id = target.getAttribute("id");
          if (id) features.push("#" + id);
        }
        if (traits.quirks && features.length>1) foldSelectorFeatures(features);
        changed(target, features);
        if (["dir", "value", "type"].includes(name)) directionChanges(target, name === "dir");
        // Language is inherited by every descendant, including selectors
        // such as :has(:lang(...)) whose subject is outside the changed node.
        // Ordinary attribute changes and sheets without :lang retain their
        // existing path; feed affected descendants through the same scoped
        // state invalidation used for other dynamic pseudo-classes.
        if (traits.language && (name === "lang" || name === "xml:lang")) {
          changed(target, [":lang"]);
          for (const descendant of target.querySelectorAll('*')) changed(descendant, [":lang"]);
        }
        if (traits.heading && (name === "headingoffset" || name === "headingreset")) {
          changed(target, [":heading"]);
          for (const descendant of target.querySelectorAll('h1,h2,h3,h4,h5,h6')) changed(descendant, [":heading"]);
        }
        if (["disabled", "readonly", "type", "contenteditable"].includes(name)) controlStateChanges(target,
          name === "contenteditable" || name === "disabled" && target.namespaceURI === "http://www.w3.org/1999/xhtml" && ["fieldset", "select", "optgroup"].includes(target.localName),
          name === "contenteditable");
        if (["type", "value", "required", "min", "max", "step", "minlength", "maxlength", "pattern", "multiple", "size", "disabled", "readonly", "checked", "selected", "form", "name", "id"].includes(name)) validityChanges(target, {
          descendants: name === "disabled" && target.tagName === "FIELDSET",
          radios: name === "type" && target.tagName === "INPUT",
        });
        // A body link color changes link defaults without changing inherited text color.
        if (name === "link" && target.tagName === "BODY" && target === target.ownerDocument.body) {
          for (const link of target.ownerDocument.querySelectorAll("a[href],area[href]")) self.add(link);
        }
        // The UA disclosure marker depends on its parent's open state even
        // when no author selector observes [open].
        if (name === "open" && target.tagName === "DETAILS") {
          const summary = [...target.children].find(element => element.tagName === "SUMMARY");
          if (summary) self.add(summary);
        }
      } else if (record.type === "childList") {
        treeDirty = true;
        if (target.nodeType !== 1) { full = `children of ${target.nodeName}`; break; }
        // Inserted elements restyle; the parent itself may change (:empty);
        // siblings around the change point may match structural
        // pseudo-classes differently, and the ones after it sibling
        // combinators whose left side the inserted or removed nodes match.
        for (const node of record.addedNodes) {
          if (node.nodeType === 1 && node.parentElement === target) {
            add(node);
            inserted.add(node);
          }
        }
        self.add(target);
        if (styleEngine.treeCounting && (Array.prototype.some.call(record.addedNodes,node=>node.nodeType===1)
          || Array.prototype.some.call(record.removedNodes,node=>node.nodeType===1)))
          styleEngine.treeCounting.invalidate(target,add);
        validityChanges(target, { structure: true });
        directionChanges(target, true, false);
        // Only direct legend insertion/removal/reordering changes exemptions
        // for existing descendants; newly inserted subtrees already restyle.
        if (target.namespaceURI === "http://www.w3.org/1999/xhtml" && target.localName === "fieldset") controlStateChanges(target, true);
        // Adding, removing or moving a summary can change which one receives
        // the UA list-item display and disclosure marker.
        if (target.tagName === "DETAILS") {
          for (const child of target.children) if (child.tagName === "SUMMARY") self.add(child);
        }
        hasChanges(traits, target, add, hasChecked);
        let next = record.nextSibling;
        while (next && next.nodeType !== 1) next = next.nextSibling;
        let previous = record.previousSibling;
        while (previous && previous.nodeType !== 1) previous = previous.previousSibling;
        if (next?.parentElement !== target) next = null;
        if (previous?.parentElement !== target) previous = null;
        // A child-list splice can change the following siblings of any
        // earlier :has(+ …) or :has(~ …) anchor, not just the parent.
        if (traits.hasSiblings && previous) hasChanges(traits, previous, add, hasChecked);
        if (traits.forward && next) {
          forwardChecked ??= new Set();
          for (let node = next; node && !forwardChecked.has(node); node = node.nextElementSibling) {
            forwardChecked.add(node);
            touchSibling(node);
          }
        } else if (traits.firstChild && next) touchSibling(next);
        if (traits.backward && previous) {
          backwardChecked ??= new Set();
          for (let node = previous; node && !backwardChecked.has(node); node = node.previousElementSibling) {
            backwardChecked.add(node);
            touchSibling(node);
          }
        } else if (traits.lastChild && previous) touchSibling(previous);
        if (next && traits.siblingFeatures.size) {
          const moved = [...record.addedNodes, ...record.removedNodes, previous].filter((node) => node?.nodeType === 1);
          if (traits.siblingFeatures.has("*") || moved.some((node) => elementFeatures(node).some((feature) => traits.siblingFeatures.has(feature)))) {
            queueFollowingSiblings(next);
          }
        }
      } else if (record.type === "characterData") {
        treeDirty = true;
        // Text affects :empty/:has and auto directionality.
        const parent = target.parentElement;
        if (parent) {
          self.add(parent);
          directionChanges(parent, true, false);
          // Option values include descendant text, so editing a nested text
          // node may change the required select and its owning form's validity.
          if (traits.validity) for (let control = parent; control; control = control.parentElement) {
            if (["TEXTAREA", "OPTION"].includes(control.tagName)) { validityChanges(control); break; }
          }
          hasChanges(traits, parent, add, hasChecked);
        }
      }
    }
    if (!full) {
      // Mutation records describe the final DOM. Wait until every ancestor
      // change is known, including records later in the same batch. A stale
      // prefix cannot be compared with its old membership: conservatively
      // restyle this sibling's subtree, then keep the freshly checked state.
      for (const element of adjacentPending) siblingPending.add(element);
      if (siblingState?.size) for (const element of siblingPending) {
        const stale = siblingStateIsStale(element);
        if (matchesChanged(siblingState, element) || stale) add(element);
        siblingStateChecks.set(element, siblingStateVersion);
      }
      collectDescendantInvalidations(descendantInvalidations, roots, self, page.document);
      for (const node of topmostConnected(inserted, page.document)) recordInserted(node);
    }
    styleChanges.records = [];
    styleChanges.roots = new Set();
    styleChanges.rootFeatures = new Map();
    styleChanges.shadowTouches = new Set();
    styleChanges.full = false;
    lastStyleReason = full || `${roots.size} root(s), ${self.size} self`;
    if (full) {
      hasState = null; // recorded again after the full restyle
      hasChecks = [];
      directChildChecks = [];
    }
    return full ? null : { roots, self, treeDirty, scopedMutationHosts, stableComposition, unchangedOutside };
  }

  const parserPreviews = new WeakSet();
  let documentRefresh=null;
  function replaceParsedDocument(parsed, styleSheets = [], imageResources = emptyImageResources(), linkSheets = null) {
    setImageEnvironment(parsed.document,page);
    if (page.document) loadImageResource.cancelDocument(page.document);
    resourceElements?.dispose();
    page.paintStage = 0;
    page.initialPaint = [];
    page.initialFrame = null;
    page.parserPreview = parserPreviews.delete(parsed.document);
    page.parserReady = null;
    documentStartTile = tileSerial;
    clearMaskedFills();
    clearFilteredImages();
    clearStripBackdrop();
    clearBackdropPrefix();
    clearRetainedBackground();
    clearRadialBase();
    resetInputCaret();
    lastAnimationPaint=-Infinity;
    lastRasterEnd = -Infinity;
    rasterReadback.dispose();
    canvasComposer.close();canvasLayers=null;canvasPixels=new WeakMap();clippedCanvasPixels=new WeakMap();
    clearPaintParagraphs();
    svgPaths.clear();
    resetDocumentFonts();
    disposeFrames();
    closePiano();
    disposeVideos();
    // qml handle begin: dispose application resources with their document
    page.document?.__qmlHost?.dispose();
    // qml handle end
    cssAnimations.dispose();
    page.realm?.dispose();
    page.realm = null;
    page.intrinsicTargets = null;
    clearScrollEvents();
    page.accessibility = null;
    closeDocumentWindow(page.window, embedded);
    for (const image of page.decodedImages) releaseDecodedImage(image);
    disposeBackgrounds();
    page.window = parsed.window;
    pointers.clear(); controls.clear(); selectionDrag=null; htmlDrag=null;spaceActivation=null;
    paintedCaptions.clear();
    if (page.document) observeFocusChange(page.document, null);
    page.document = parsed.document;
    documentRefresh?.dispose();
    const refreshGeneration=loadGeneration;
    documentRefresh=declarativeRefresh(page.document,page.refreshHeader,{
      schedule:hostSetTimeout,cancel:hostClearTimeout,
      metaAllowed:()=>!page.activeSandbox || page.activeSandbox.has('allow-scripts'),
      navigate(url) {
        if (!disposedRenderer && refreshGeneration===loadGeneration && page.document===parsed.document)
          navigateTo(url,null,{type:'replace'});
      },
    });
    observeFocusChange(page.document, () => { page.dirty = true; scheduleFrame(); });
    resourceElements = createResourceElements(parsed.document, () => page.realm?.svgAnimationChanged?.());
    computedSheets = null;
    computedEnvironment = null;
    computedBaseURL = null;
    styleLayoutPending = false;
    renderTreeChanges = null;
    observeDocumentCanvases(parsed.document, (node, presented) => {
      canvasCaptureChanged(node);
      if (disposedRenderer || node.ownerDocument !== page.document || !node.isConnected) return;
      if (page.dirtyCanvas && page.dirtyCanvas !== node) page.resourcePaintDirty = true;
      page.dirtyCanvas = node;
      page.needsPaint = true;
      if (!presented || !paintReadyFrame()) scheduleFrame();
    });
    observeStyleChanges(parsed.document);
    observeDetailsActivation(parsed.document, () => {
      if (disposedRenderer || page.document !== parsed.document) return;
      page.dirty = true;
      scheduleFrame();
    });
    page.title = parsed.document.title;
    page.styleSheets = styleSheets;
    page.linkSheets = linkSheets;
    page.resources = imageResources.map;
    initializeVideos(parsed.document, page.resources, page.scripting !== "off");
    page.decodedImages = imageResources.decoded;
    page.imageElements.clear();
    for (const {element, resource} of imageResources.entries) {
      page.imageElements.add(element);
      collectedImages.register(element, imageOwner(resource), imageOwner(resource));

      // qml handle begin: optional AnimatedImage controls
      attachQmlImageAnimation(element, resource.animation);
      // qml handle end

      resource.animation?.start();
    }
    page.resourcePaintDirty = false;
    page.dirtyCanvas = null;
    page.animatedImagePaintDirty = false;
    page.imagesLoaded = null;
    page.scriptImages.clear();
    page.autoSizedImages.clear();
    page.autoImageWidths = new WeakMap();
    imageRequests = new WeakMap();
    availableImages.clear();
    parserImageEvents = page.scripting === "off" ? null : [];
    for (const entry of imageResources.entries) finishParserImage(entry);
    for (const entry of imageResources.failures ?? []) finishParserImage(entry);
    for (const delay of imageLoadDelays.values()) delay.resolve();
    imageLoadDelays.clear();
    page.elementScroll = new Map();
    page.suspendedScroll = null;
    snapContainers=null;
    viewport.scrollTo(0,0);
    const timing = styleAndLayout();
    syncFrames();
    queueBackgroundImages();
    trace?.(`${page.url}: first style ${timing.style}ms, layout ${timing.layout}ms`);
    scriptScrollPending = false;
    setContentSize();
    page.hints = [];
    page.hintsVisible = false;
    page.needsPaint = true;
  }

  // FontFaceSet collection reads need active CSS definitions, not geometry.
  // Keep extraction, source caching and metrics invalidation shared with layout.
  function updateFontDefinitions(sheets, environment, documentBaseURL, environmentKey) {
    if (fontSheets !== sheets || fontEnvironment !== environmentKey) {
      if (fontEnvironment !== environmentKey) fontFacesBySource.clear();
      // Keep only current sources. A repeated sheet still contributes its faces
      // at each position in cascade order, including duplicates.
      const current = new Map();
      const definitions = sheets.flatMap(sheet => {
        const source = String(sheet);
        const faces = current.get(source) ?? fontFacesBySource.get(source)
          ?? (/@font-face\b/i.test(source) ? extractFontFaces(source, documentBaseURL, environment) : []);
        current.set(source, faces);
        return faces;
      });
      fontFacesBySource = current;
      fontSheets = sheets;
      fontEnvironment = environmentKey;
      if (definitions.length !== fontDefinitions.length || definitions.some((face, index) => face !== fontDefinitions[index])) {
        fontDefinitions = definitions;
        const key = JSON.stringify(definitions);
        if (key !== fontDefinitionKey) {
          fontDefinitionKey = key;
          if (documentFonts.setFaces(definitions)) {
            clearFontCaches();
            layoutEngine = new LayoutEngine({ measureText, fontMetrics, inkMetrics });
            if (styleEngine.usesFontMetrics) styleChanges.full = true;
          }
          // Discover new faces against laid-out text even while fallback metrics
          // are unchanged. Successful loads invalidate shaping in changed().
          page.resourceLayoutDirty = true;
        }
      }
    }
  }

  // Keep one animation timestamp for the whole compute pass, including a
  // pass which discovers its first animation. Keep the scope's try/finally
  // here so the larger style/layout pipeline stays a straight-line caller.
  function computePageStyles(document, sheets, environment, roots, self, scopedSheets, options) {
    const samplingRealm = page.realm;
    samplingRealm?.beginAnimationSampling();
    try {
      return styleEngine.compute(document, sheets, environment, roots, self, scopedSheets, options);
    } finally { samplingRealm?.endAnimationSampling(); }
  }

  /** Style, render tree, layout and display list of the current document. */
  let disclosureMeasure=null;
  function styleAndLayout(styleOnly = false, deferPaint = false, measuredRevision = null) {
    disclosureMeasure=null;
    lastRestyleCount = 0;
    const started = hostPerformance.now();
    const ms = (from, to) => Math.round(to - from);
    // A visible geometry read resolves display before requesting layout.
    // Reuse the sheet lists only within that synchronous pair. Preserve any
    // intervening records for takeStyleChanges, including shadow mutations.
    let reuseSheets = measuredRevision === paintRevision && !!styleChanges.observer;
    if (reuseSheets) {
      styleChanges.records.push(...styleChanges.observer.takeRecords());
      reuseSheets = !styleChanges.records.length && !styleChanges.full;
    }
    const sheets = reuseSheets ? computedSheets : currentStyleSheets();
    if (reuseSheets) changedShadowHosts = null;
    const scopedSheets = reuseSheets ? shadowStyleSheets : currentShadowStyleSheets();
    const environment = { width: page.width, height: page.height, mobile, deviceScaleFactor:page.deviceScaleFactor };
    const documentBaseURL = page.document.baseURI || page.url;
    const viewportKey = `${page.width}/${page.height}/${mobile}`;
    const fontKey = `${viewportKey}/${documentBaseURL}`;
    updateFontDefinitions(sheets, environment, documentBaseURL, fontKey);
    // Device pixel snapping affects line widths but not font registration.
    const environmentKey = `${page.deviceScaleFactor}/${viewportKey}`;
    // History and <base> edits can rebase relative resources without changing
    // the viewport. Rebuild those inputs and let StyleEngine invalidate
    // registered values that resolve URLs during style computation.
    const baseChanged = computedBaseURL !== null && computedBaseURL !== documentBaseURL;
    if (baseChanged) page.resourceLayoutDirty = true;
    const canRetainBranches = page.document.contentType === "text/html" && !scopedSheets.size;
    if (!canRetainBranches || page.resourceLayoutDirty || sheets !== computedSheets ||
        environmentKey !== computedEnvironment || changedShadowHosts?.size) renderTreeChanges = null;
    const changes = takeStyleChanges(sheets); // drained even when unused, so records do not pile up
    // With no structural mutations the composed paths are stable. Track
    // changed sampled styles through slots and hosts for this build only.
    if (changes?.samplesOnly && !styleOnly && !styleLayoutPending && !fullStyle &&
        page.renderTree && !page.resourceLayoutDirty && sheets === laidOutSheets &&
        environmentKey === computedEnvironment && page.document.contentType === "text/html" &&
        !Object.hasOwn(page.document, "__qmlHost")) {
      renderTreeChanges = {dirty:new WeakSet(), inserted:new WeakSet(), composed:true};
    }
    if (!changes) renderTreeChanges = null;
    else if (changes !== noStyleChanges && renderTreeChanges) renderTreeChanges.control = null;
    const taken = hostPerformance.now();
    const styleCurrent = !baseChanged && !changedShadowHosts?.size && computedSheets === sheets && computedEnvironment === environmentKey
      && changes && !changes.scopedMutationHosts.size && changes.roots.size === 0 && changes.self.size === 0;
    if (styleOnly && styleCurrent) {
      // Resource/geometry invalidation does not itself invalidate computed CSS.
      styleLayoutPending ||= changes.treeDirty;
      return { style: Math.round(taken - started), layout: 0, skipped: true };
    }
    // A rendering opportunity can be scheduled by lifecycle work which did
    // not actually change DOM, state, resources, or styles. Keep the retained
    // layout/display list in that case instead of laying the whole page out.
    if (!styleOnly && !styleLayoutPending && page.renderTree && !page.resourceLayoutDirty && sheets === laidOutSheets
      && styleCurrent && !changes.treeDirty) {
      lastStyleParts = `changes ${Math.round(taken - started)}, no invalidation`;
      return { style: Math.round(taken - started), layout: 0, skipped: true, geometryUnchanged: true };
    }
    cssAnimations.setSheets(sheets,environment);
    // A geometry read may already have resolved style to check display:none.
    // Reuse that result only when no subsequent style/environment invalidation
    // arrived. Keep its changedStyles metadata for the pending layout pass.
    if (!styleCurrent || fullStyle) {
      const hadSelectionRules=styleEngine.hasSelectionRules;
      const resetStyles = fullStyle || computedEnvironment !== environmentKey;
      computePageStyles(page.document, sheets, environment, resetStyles ? null : changes?.roots ?? null, changes?.self ?? null, scopedSheets,
        changes?.samplesOnly || changes?.stableComposition ? {stableComposition:true, sampleStyleDirty:cssAnimations.sampleTargets()} :
        changes && (changedShadowHosts?.size || changes.scopedMutationHosts.size || changes.unchangedOutside) ? {
          reuseUnchangedShadowScopes: true, scopedMutationHosts: changes.scopedMutationHosts,
          unchangedOutside: changes.unchangedOutside,
          sampleStyleDirty: cssAnimations.sampleTargets(),
        } : null);
      // Highlight-only mutations can leave the entire regular style tree
      // unchanged. Refresh the overlay and the focused control independently.
      if (hadSelectionRules || styleEngine.hasSelectionRules) {
        const selection=page.window?.getSelection();
        if (selection?.rangeCount && !selection.isCollapsed) {
          selectionVersion++;
          page.needsPaint=true;
        }
        const active=page.document[activeElementSymbol];
        if (active && inputSelectionStyleChanged(active,styleEngine)) markControlPresentation(active);
      }
      if (paintedCaptions.size) refreshCaptionStyles();
      cssAnimations.bindTimelines(page.realm?.bindStyleTimeline,element=>styleEngine.get(element));
      lastRestyleCount = styleEngine.restyled;
      if (!styleEngine.incremental) renderTreeChanges = null;
    }
    computedSheets = sheets;
    computedEnvironment = environmentKey;
    computedBaseURL = documentBaseURL;
    const computed = hostPerformance.now();
    if (!hasState || hasStateStale) {
      recordHasState(selectorTraitsFor(sheets));
      hasStateStale = false;
    }
    const recorded = hostPerformance.now();
    page.realm?.recordStylePeriod('style', started, recorded);
    if (styleOnly) {
      styleLayoutPending ||= !changes || changes.treeDirty || !styleEngine.incremental || styleEngine.changedStyles !== 0;
      if (verifyStyle && (styleEngine.incremental || changedShadowHosts?.size || changes?.scopedMutationHosts.size || changes?.unchangedOutside)) verifyIncrementalStyle(sheets, environment);
      return { style: Math.round(recorded - started), layout: 0 };
    }
    // Attribute mutations used by application bookkeeping often match no
    // different rule and do not alter render-tree content. Once style has
    // proved that no element changed, retain layout and paint unchanged.
    if (!styleLayoutPending && page.renderTree && !page.resourceLayoutDirty && sheets === laidOutSheets && changes
      && !changes.treeDirty && styleEngine.incremental && styleEngine.changedStyles === 0) {
      lastStyleParts = `changes ${ms(started, taken)}, compute ${ms(taken, computed)}, record ${ms(computed, recorded)}, no visual change`;
      return { style: Math.round(recorded - started), layout: 0, skipped: true, geometryUnchanged: true };
    }
    if (verifyStyle && (styleEngine.incremental || changedShadowHosts?.size || changes?.scopedMutationHosts.size || changes?.unchangedOutside)) verifyIncrementalStyle(sheets, environment);
    const verified = hostPerformance.now();
    page.backgroundColor = documentBackground(page.document, styleEngine, embedded);
    const reuse = renderTreeChanges && page.renderTree && { ...renderTreeChanges, tree: page.renderTree };
    const editedTree = reuse?.control && styleCurrent && !fullStyle && page.scripting !== 'host'
      ? renderTreeBuilder.updateTextControl(page.renderTree,reuse.control,styleEngine) : null;
    const nextRenderTree = editedTree ?? renderTreeBuilder.build(page.document, styleEngine, page.resources,
      {xmlRevision,styledXML:sheets.some(sheet=>String(sheet).trim()),reuse,contentResource,imageAltText});
    renderTreeChanges = canRetainBranches ? {dirty:new WeakSet(),inserted:new WeakSet()} : null;
    const rootStyle = page.document.body && styleEngine.get(page.document.documentElement);
    const rootSnapChanged=snapContainers && rootStyle?.scroll!==htmlStyle?.scroll;
    if (rootStyle !== htmlStyle || htmlWidth !== page.width || htmlHeight !== page.height) {
      htmlStyle = rootStyle;
      htmlWidth = page.width;
      htmlHeight = page.height;
      const next = htmlContainingBlock(rootStyle,htmlWidth,htmlHeight);
      if (!Bun.deepEquals(next,htmlMetrics)) htmlMetrics = next;
    }
    const canRetainLayout = page.renderTree && !page.resourceLayoutDirty && sheets === laidOutSheets
      && (page.layout?.html ?? null) === htmlMetrics;
    const styled = hostPerformance.now();
    lastStyleParts = `changes ${ms(started, taken)}, compute ${ms(taken, computed)}, record ${ms(computed, recorded)}, tree ${ms(verified, styled)}`;
    // MutationObserver also reports changes under non-rendered nodes such as
    // script and metadata elements. Compare the actual immutable layout input
    // after rebuilding it, so those changes do not trigger a full reflow.
    if (canRetainLayout && sameLayoutInput(page.renderTree.root, nextRenderTree.root, {
        ignoreResources: true,
        // An unchanged-output incremental pass retained every computed style.
        // Control placeholders may still wrap that style in a fresh object.
        ignoreStyles: !styleLayoutPending && styleEngine.incremental && styleEngine.changedStyles === 0,
      })) {
      styleLayoutPending = false;
      // The viewport's scroll style lives on html, outside the body
      // render tree. A new snap axis needs no new line or box layout.
      if(rootSnapChanged&&resnap(treePaintFeatures(page.renderTree).snapAreas))page.displayList=paintList();
      lastStyleParts += ", unchanged layout input";
      // The existing boxes remain authoritative. Do not schedule another
      // observer measurement merely because non-rendered DOM was rebuilt.
      return { style: Math.round(styled - started), layout: 0, skipped: true, geometryUnchanged: true };
    }
    // Paint-only updates such as progress-bar scaling must not reflow the
    // entire document whenever a script reads geometry.
    let faded;
    const repainted = canRetainLayout
      ? repaintLayout(page.layout, page.renderTree, nextRenderTree, paintChanges=>{
        const list=page.displayList;
        if (!list || list.generation!==page.layout.generation || !changes || changes.treeDirty ||
            page.resourcePaintDirty || page.dirtyCanvas || page.animatedImagePaintDirty || page.hasSticky || page.suspendedScroll ||
            viewport.resolveContentSize || page.elementScroll.size || snapContainers || caretLists ||
            page.window?.getSelection()?.isCollapsed===false || list.omittedSelectionText) return;
        const features=treePaintFeatures(nextRenderTree);
        if (features.canvases.length || features.snapAreas) return;
        faded=refreshGroupOpacity(list,paintChanges,nextRenderTree.generation);
      }) : null;
    const beforeReflow = !repainted && page.renderTree && page.layout &&
      (viewport.x || viewport.y || page.elementScroll.size)
      ? {tree:page.renderTree,layout:page.layout} : null;
    page.renderTree = nextRenderTree;
    page.imagesBoundAt = hostPerformance.now();
    styleLayoutPending = false;
    if (repainted) {
      page.layout = repainted;
      if (faded) page.displayList=faded;
      else updateLayoutDisplayList(deferPaint);
      lastStyleParts += ", retained geometry";
      return { style: Math.round(styled - started), layout: 0 };
    }
    const layoutStarted=hostPerformance.now();
    page.layout = layoutViewport();
    const anchorOffsets = beforeReflow && scrollAnchorAdjustments(beforeReflow,page.renderTree,page.layout,
      viewport,page.elementScroll,styleEngine.get(page.document.documentElement),page.document[activeElementSymbol]);
    const layoutFinished=hostPerformance.now();
    page.realm?.recordStylePeriod('layout', layoutStarted, layoutFinished);
    updateLayoutDisplayList(deferPaint,anchorOffsets);
    trace?.(`layout phases: boxes ${Math.round(layoutFinished-layoutStarted)}ms, display list ${Math.round(hostPerformance.now()-layoutFinished)}ms`);
    page.resourceLayoutDirty = false;
    laidOutSheets = sheets;
    queueFontLoads();
    return { style: Math.round(styled - started), layout: Math.round(hostPerformance.now() - styled) };
  }

  /** BUNINU_VERIFY_STYLE: compare an incremental restyle with a full one, element by element. */
  function verifyIncrementalStyle(sheets, environment) {
    const reference = new StyleEngine({ measureText, inkMetrics:cssInkMetrics, fontMetrics });
    reference.scrollStates=styleEngine.scrollStates;
    reference.compute(page.document, sheets, environment, null, null, shadowStyleSheets);
    const serialize = (style) => JSON.stringify(style, (key, value) => typeof value === "bigint" ? String(value) : value);
    let mismatches = 0;
    const elements = [...page.document.querySelectorAll("*"),
      ...[...shadowStyleSheets.keys()].flatMap(root => [...root.querySelectorAll("*")])];
    for (const element of elements) {
      const ours = serialize(styleEngine.get(element));
      const expected = serialize(reference.get(element));
      const pseudo = ["before", "after"].some((name) =>
        serialize(styleEngine.getPseudo(element, name)) !== serialize(reference.getPseudo(element, name)));
      if (ours === expected && !pseudo) continue;
      if (mismatches++ < 3) {
        const a = styleEngine.get(element);
        const b = reference.get(element);
        // Unslotted light children/inactive fallback legitimately have null
        // styles. Report membership differences instead of throwing while
        // trying to diagnose the underlying incremental mismatch.
        const fields = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])]
          .filter((key) => serialize(a?.[key]) !== serialize(b?.[key]));
        reportError(`buninu-browser: incremental style mismatch at <${element.localName} class="${element.getAttribute("class") ?? ""}">: ${pseudo ? "pseudo " : ""}${fields.join(", ")}`);
      }
    }
    if (mismatches) reportError(`buninu-browser: incremental style: ${mismatches} element(s) differ from a full restyle`);
  }

  /**
   * Brings style and layout up to date with the DOM. Whichever path asks (a
   * frame, or a script reading geometry or styles), the media and images the
   * DOM now names are requested first: a script that inserts images and
   * measures them at once must not leave them unloaded.
   */
  function rebuildRenderTree(reason = "update", deferPaint = false, measuredRevision = null) {
    const started = hostPerformance.now();
    page.dirty = false;
    page.title = page.document?.title ?? page.title;
    let staleImages = [];
    if (page.document) {
      initializeVideos(page.document, page.resources);
      discoverTextTracks();
      staleImages = queueImageResources();
    }
    const timing = styleAndLayout(false, deferPaint, measuredRevision);
    // Metadata-only flushes and equal layout input retain the same boxes.
    // Advancing the version would remeasure every Resize/IntersectionObserver.
    // Other skipped paths remain conservative; viewport/DPR changes are also
    // passed separately to layoutChanged, even when this version is unchanged.
    if (!timing.geometryUnchanged) page.layoutVersion++;
    if (staleImages.length) {
      const stale = new Set(staleImages);
      page.decodedImages = page.decodedImages.filter(image => !stale.has(image));
      for (const image of stale) releaseDecodedImage(image);
    }
    if (!timing.skipped) page.needsPaint = true;
    syncFrames();
    updateAutoImageWidths();
    notifyLayoutObservers();
    // A DPR-only change may retain all the CSS boxes. The chosen density
    // of image-set() and the raster scale still have to follow the screen.
    if (!timing.skipped || page.backgroundScale !== page.deviceScaleFactor) {
      if (timing.skipped) page.resourcePaintDirty = page.needsPaint = true;
      queueBackgroundImages();
    }
    lastRebuildMs = hostPerformance.now() - started;
    cssAnimations.paceRepeatingSamples(lastRebuildMs);
    trace?.(`${page.url}: restyle and relayout (${reason}) ${Math.round(lastRebuildMs)}ms`
      + ` (style ${timing.style}ms for ${lastRestyleCount} elements: ${lastStyleReason}; ${lastStyleParts}, layout ${timing.layout}ms)`);
  }

  // Each loadDocument starts a generation; stages of a superseded load stop.
  let loadGeneration = 0;
  let formSubmissionSequence = 0;
  let loaded = Promise.resolve();
  let imageRequests = new WeakMap();
  const availableImages=new AvailableImages();

  // A new img can use a completed same-document image synchronously.
  // Active CSP must still pass through the regular request policy checks.
  function selectAvailableImage(element) {
    if (element.ownerDocument!==page.document || page.realm?.imagePolicy ||
        imageRequests.has(element) || deferredImages.has(element)) return;
    const {src,density}=imageSelection(element);
    if (!src) return;
    let url;
    try { url=new URL(src,element.baseURI || page.url).href; } catch {return;}
    const credentials=imageCrossOrigin(element);
    const resource=availableImages.copy(page.resources,url,credentials,density);
    if (!resource) return;
    const request={src,credentials,density};
    imageRequests.set(element,request);
    page.resources.set(element,resource);
    page.imageElements.add(element);
    page.decodedImages.push(resource.image);
    collectedImages.register(element,resource.image,resource.image);
    availableImages.add(element,resource);
    finishImageLoad(element,src,resource);
    invalidateReplacedResource(element);
    hostSetTimeout(()=>{
      if (!disposedRenderer && imageRequests.get(element)===request &&
          imageSource(element)===src && imageCrossOrigin(element)===credentials)
        dispatchImageEvent(element,'load');
    },0);
  }
  // Resolve the request URL when the source is chosen. A later change to
  // <base> does not rewrite an already deferred request.
  const deferredImages = new WeakMap();
  function lazyImage(element) {
    return page.scripting!=='off' && element.tagName==='IMG' &&
      element.getAttribute('loading')?.toLowerCase()==='lazy';
  }
  function deferImage(element,src,base=null) {
    let pending=deferredImages.get(element);
    if (pending?.src!==src || pending.document!==element.ownerDocument) {
      let url;
      try {url=new URL(src,base || element.baseURI || element.ownerDocument.URL).href;}
      catch {return null;}
      pending={document:element.ownerDocument,src,url,ready:false};
      deferredImages.set(element,pending);
      if (src) beginImageLoad(element,src);
    }
    return pending;
  }
  // Save the content width after layout, without reading dimensions
  // recursively from the source-selection algorithm. Hidden images keep
  // their last rendered size until detached or no longer eligible.
  function updateAutoImageWidths() {
    for (const image of page.autoSizedImages) {
      if (image.ownerDocument!==page.document || !image.isConnected ||
          !hasAutoSizes(image) || !lazyImage(image)) {
        page.autoSizedImages.delete(image);
        page.autoImageWidths.delete(image);
        continue;
      }
      const box=elementClientBox(page.renderTree,page.layout,image)?.box;
      if (!box) continue;
      const inset=i=>(box.style?.borderWidths?.[i]??0)+
        (Number.isFinite(box.style?.padding?.[i]) ? box.style.padding[i] : 0);
      const width=Math.max(0,box.width-inset(1)-inset(3));
      if (page.autoImageWidths.get(image)===width) continue;
      page.autoImageWidths.set(image,width);
      const previous=imageRequests.get(image);
      if (previous) {
        const {src,density}=imageSelection(image);
        if (src!==previous.src || density!==previous.density) {
          page.dirty=true;
          scheduleFrame();
        }
      }
    }
  }
  function resumeImage(element) {
    const pending=deferredImages.get(element);
    if (!pending || element.ownerDocument!==page.document) return;
    pending.ready=true;
    page.dirty=true;
    scheduleFrame();
  }
  let parserImageEvents = null;
  function dispatchImageEvent(element, type) {
    if (element.ownerDocument !== page.document || !page.window) return;
    const event = new page.window.Event(type);
    if (page.realm) page.realm.dispatch(element, event);
    else element.dispatchEvent(event);
  }
  function imageAltText(element) {
    const alt=element.getAttribute('alt');
    if (!alt || !imageSource(element)) return alt;
    const state=currentImageState(element);
    return state?.complete && !state.decoded ? alt : null;
  }
  function invalidateImageFallback(element) {
    if (element.isConnected && (element.tagName==='INPUT' || element.getAttribute('alt'))) {
      page.dirty = page.resourceLayoutDirty = true;
      scheduleFrame();
    }
  }
  function finishParserImage({element, src, resource, credentials = resource?.crossOrigin}) {
    if (imageSource(element) !== src || imageCrossOrigin(element) !== credentials) return;
    imageRequests.set(element, {src, credentials, density:resource?.density ?? 1});
    if (!resource) invalidateImageFallback(element);
    else availableImages.add(element,resource);
    finishImageLoad(element, src, resource, type => {
      // Requests start speculatively. Delay events for the pre-parsed tree
      // until parser scripts have had a chance to install their listeners.
      if (parserImageEvents) parserImageEvents.push({element,src,credentials,type});
      else dispatchImageEvent(element, type);
    });
  }
  // Parser requests can outlive the element that selected them. Detach its
  // load delay immediately on a source change without cancelling a shared
  // fetch that another consumer may still need.
  const parserImageLoads = new WeakMap();
  function parserImageLoad(element,src,credentials,request) {
    if (page.scripting==='off') return request;
    const pending={src,credentials,...Promise.withResolvers()};
    parserImageLoads.set(element,pending);
    request.then(resource=>{
      if (parserImageLoads.get(element)===pending) pending.resolve(resource);
      else imageOwner(resource).delete();
    },pending.reject).finally(()=>{
      if (parserImageLoads.get(element)===pending) parserImageLoads.delete(element);
    });
    return pending.promise;
  }
  const imageLoadDelays = new Map();
  function releaseChangedImage(element) {
    const parser=parserImageLoads.get(element);
    if (parser && (parser.src!==imageSource(element) || parser.credentials!==imageCrossOrigin(element))) {
      parserImageLoads.delete(element);
      imageRequests.delete(element);
      parser.resolve(null);
    }
    const delay = imageLoadDelays.get(element);
    if (delay && (delay.src !== imageSource(element) || delay.credentials !== imageCrossOrigin(element))) {
      imageLoadDelays.delete(element);
      delay.resolve();
    }
  }
  const elementInitiators = new WeakMap();

  /**
   * Commits a document the controller fetched. `response` carries the body
   * text and metadata, or `error` when the network request failed. Resolves
   * with the load's generation at the first paint (a preview or the styled
   * page); the rest of the load continues, see `whenLoaded`.
   */
  function loadDocument(document) {
    if (disposedRenderer) return Promise.reject(new Error("Renderer has been disposed"));
    hostClearTimeout(loadingPaintTimer);
    loadingPaintTimer = null;
    const generation = ++loadGeneration;
    page.initialAboutBlank=!!document.initialAboutBlank;
    page.initialServiceController=frameWindow?document.serviceController:null;
    page.historySeed=frameWindow?document.historySeed:null;
    page.pendingTimings = [];
    page.preparedModules?.dispose();
    page.preparedModules = null;
    clipboardActivationUntil = 0;
    let commit;
    const committed = new Promise((resolve, reject) => {
      commit = { resolve: () => resolve(generation), reject };
    });
    page.loading = true;
    loaded = runLoad(document, generation, commit)
      .catch((error) => {
        commit.reject(error);
        if (generation === loadGeneration) reportError(error);
      })
      .finally(() => {
        commit.resolve();
        if (generation === loadGeneration) page.loading = false;
      });
    return committed;
  }

  async function runLoad({
    url, pdf = null, source = "", contentType = "text/html", status = 200, statusText = "", error = null, cookie = "", cookieState = null, referrer = "", encoding = 'UTF-8', xmlError = null, navigationTiming = null, permissionsPolicy = '', hideNonces = false, contentPolicies = [], reportPolicies = [], inheritedUpgrade=false, isolation=null,
    referrerPolicy: headerPolicy = '', refreshHeader = null, inheritedReferrerSource = null, inheritedBase = null, credentialless=false, sandbox=null, prerendering=false, tabHidden=false, blobOrigin=null,
  }, generation, commit) {
    const current = () => generation === loadGeneration;
    const finish = () => {
      page.loading = false;
      onLifecycle?.("DOMContentLoaded", generation);
      onLifecycle?.("load", generation);
      if (current()) documentRefresh?.loaded();
    };
    // qml handle begin: optional local Qt font directory, never inherited by HTML
    const selectedFonts = page.scripting === "host" && url.startsWith("file:") && isQmlDocument(url, contentType)
      ? await loadQmlFonts(standardFonts, message => reportError(new Error(message))) : standardFonts;
    if (!current()) return;
    if (fontCollection !== selectedFonts.fontCollection) {
      ({loadedFamilies, fontCollection, fontFamilies, builtinTypefaces} = selectedFonts);
      clearFontCaches();
    }
    // qml handle end

    const previousOrigin = ownWindow.origin();
    const previousUnload = page.realm?.hideDocument();
    if (!current()) return;
    page.url = url;
    page.blobOrigin = blobOrigin;
    page.permissionsPolicy = permissionsPolicy;
    const allowed=combineSandbox(containerSandbox(),sandbox);
    page.activeSandbox=allowed && new Set(allowed);
    page.scripting=allowed&&!allowed.includes('allow-scripts')?'off':page.configuredScripting;
    page.isolation=isolation;
    page.credentialless=credentialless;
    if(!frameWindow){
      transientState.cookies=transientState.storage=null;
      transientState.isolatedHost=credentialless;
    }
    page.transient=credentialless&&!transientState.isolatedHost;
    documentCookies=page.transient?transientCookies():primaryCookies;
    page.policyDocument = null;
    page.referrerPolicy = headerPolicy;
    page.refreshHeader = refreshHeader;
    page.inheritedReferrerSource = inheritedReferrerSource;
    page.hideNonces = hideNonces;
    page.modulePolicy = null;
    page.inheritedUpgrade = inheritedUpgrade===true;
    page.upgradeInsecure=page.inheritedUpgrade;
    page.contentPolicies = contentPolicies;
    page.reportPolicies = reportPolicies;
    page.documentStatus = status;
    page.prerendering=!!prerendering;
    page.tabHidden=!!tabHidden;
    page.navigationTiming={timeOrigin:hostPerformance.timeOrigin+hostPerformance.now(),responseStatus:status,
      contentType:contentType.split(';',1)[0].trim().toLowerCase(),...navigationTiming};
    page.networkError = Boolean(error);
    if (previousUnload && previousOrigin !== 'null' && previousOrigin === ownWindow.origin())
      Object.assign(page.navigationTiming, previousUnload);
    if (!error && !documentCookies.accept(cookieState)) documentCookies.seed(cookieUrl(), cookie, !embedded);
    if (error || isAboutBlank(url) && !source) {
      replaceDocument("", url);
      if (isAboutBlank(url)) setInheritedBase(page.document,inheritedBase);
      if (error) {
        page.document.title = page.title = "Network error";
        page.document.body.textContent = error;
        rebuildRenderTree();
      }
      if (hideNonces) hideDocumentNonces(page.document);
      // Blank documents also need a realm for javascript: URLs, CDP evaluation
      // and parent access through iframe.contentWindow/contentDocument.
      if (page.scripting !== "off") {
        page.realm = createPageRealm({ window: page.window, document: page.document, mode: page.scripting, hooks: realmHooks(generation) });
        page.pendingTimings = null;
        render();
        commit.resolve();
        // No scripts of its own: it is complete at once, and its realm reports so.
        await page.realm.runDocumentScripts();
        return;
      }
      // The initial about:blank of a script-blocked same-origin frame has
      // the same synchronous DOM access as a subsequent sandboxed document.
      if(isAboutBlank(url)&&frameWindow&&page.configuredScripting==='ses'&&page.activeSandbox?.has('allow-same-origin')){
        page.realm=createPageRealm({window:page.window,document:page.document,mode:'ses',
          hooks:{...realmHooks(generation),scriptsBlocked:true}});
      }
      render();
      commit.resolve();
      finish();
      return;
    }
    let phaseStart = hostPerformance.now();
    const phase = trace ? (name) => {
      const now = hostPerformance.now();
      trace(`${url}: ${name} ${Math.round(now - phaseStart)}ms`);
      phaseStart = now;
    } : () => {};

    const mime = contentType.split(';', 1)[0].trim().toLowerCase();
    const isXML = isXMLMimeType(mime);
    let isMarkup = mime === 'text/html' || isXML;
    let parsed;

    // qml handle begin: supply DOM before the default HTML parser
    if (isQmlDocument(url, contentType)) {
      const qmlHost = page.scripting === "host" && new URL(url).protocol === "file:" ? createQmlHost(url) : null;
      parsed = await loadQmlDocument(source, url, {scripting: page.scripting !== "off", fetchResource, importRoots:qmlHost?.importRoots});
      parsed.document.__qmlHost = qmlHost;
      if (qmlHost) enableQmlDomImages(parsed.document);
      if (!current()) {qmlHost?.dispose();return;}
      // Reuse the existing stylesheet/script/lifecycle pipeline for QML DOM.
      isMarkup = true;
    }
    // qml handle end

    parsed ??= isXML ? parseActiveXMLDocument(source, url, {contentType:mime,referrer,encoding,parseError:xmlError})
      : parseHTMLDocument(isMarkup ? source : "<body></body>", url, referrer);
    if (hideNonces) hideDocumentNonces(parsed.document);
    setDocumentEncoding(parsed.document, encoding);
    if (url==="about:srcdoc") setInheritedBase(parsed.document,inheritedBase);
    finishMetaReferrers(parsed.document);
    page.policyDocument = parsed.document;
    page.upgradeInsecure=page.inheritedUpgrade||initialUpgradePolicy(parsed.document,contentPolicies);
    // On a large document an unstyled layout can occupy the renderer long
    // after the last blocking response arrives. Use the actual parsing cost
    // to allow a little more overlap, bounded even on a slow CPU. Ready
    // sheets always win immediately, including on the first event-loop turn.
    const previewDelay = mime === "text/html" && source.length >= 128 * 1024
      ? PREVIEW_DELAY_MS + Math.min(PREVIEW_DELAY_MS / 2, Math.ceil((hostPerformance.now() - phaseStart) * 3))
      : PREVIEW_DELAY_MS;
    phase("parse");
    // Stylesheets block rendering and scripts; images do not (only the
    // window load event waits for them, see whenImagesLoaded): one slow image
    // must not hold back the page's scripts. Images that are already here
    // when the styles are join the first paint; the rest are drawn as they come.
    const linkSheets = isMarkup ? new WeakMap() : null;
    // The parser has finished and page scripts have not run. Use one snapshot
    // for initial resource discovery. Later stylesheet passes see the live DOM.
    const initial = isMarkup && parsed.document.contentType === 'text/html'
      ? documentTagSnapshots(parsed.document, page.scripting !== "off") : null;
    const styleSheets = isMarkup ? loadStyleSheets(parsed.document, url, linkSheets, initial?.sheets) : Promise.resolve([]);
    if (isMarkup && page.scripting !== "off") {
      page.modulePolicy = moduleScriptPolicy(parsed.document, url, contentPolicies);
      page.preparedModules = rewriteScript ? new ModulePreparationCache(rewriteScript, {
        mode: page.scripting, isCurrent: current,
      }) : null;
      page.preloadedScripts = preloadScripts(parsed.document, url, page.preparedModules, initial);
    } else page.preloadedScripts = new Map();
    // Give requests that block script execution the first connection slots.
    const images = isMarkup ? loadImageResources(parsed.document, url, initial?.images) : Promise.resolve(emptyImageResources());
    let imagesReady = null;
    images.then((loaded) => { imagesReady = loaded; });
    let timer;
    let sheets = await Promise.race([
      styleSheets,
      new Promise((resolve) => (timer = hostSetTimeout(resolve, previewDelay, null))),
    ]);
    hostClearTimeout(timer);
    if (!current()) return discard(images, parsed);
    if (!sheets) {
      // A timer can run before stylesheet replies already queued on the IPC
      // channel. Give those replies one event-loop turn before committing to
      // a synchronous unstyled layout/raster, then use the ordinary preview
      // immediately if the styles still need network time.
      let immediate;
      try {
        sheets = await Promise.race([
          styleSheets,
          new Promise(resolve => (immediate = hostSetImmediate(resolve, null))),
        ]);
      } finally { hostClearImmediate(immediate); }
      if (!current()) return discard(images, parsed);
    }
    if (!sheets) {
      // Stylesheets are slow: show the document with the user-agent
      // defaults and its inline <style> sheets meanwhile. Images decoded
      // before this paint belong in its first layout, just as on the styled
      // path; installing them in a later microtask would lay out twice.
      replaceParsedDocument(parsed, inlineStyleSheets(parsed.document), imagesReady ?? emptyImageResources(), linkSheets);
      if (!imagesReady) awaitImages(images, generation);
      render();
      phase("preview");
      commit.resolve();
      sheets = await styleSheets;
      if (!current()) return;
      phase(`${sheets.length} stylesheets`);
      // Same document, now styled; the scroll position is kept.
      page.styleSheets = sheets;
      rebuildRenderTree("stylesheets loaded");
    } else {
      phase(`${sheets.length} stylesheets${imagesReady ? ` and ${imagesReady.decoded.length} images` : ""}`);
      replaceParsedDocument(parsed, sheets, imagesReady ?? emptyImageResources(), linkSheets);
      if (!imagesReady) awaitImages(images, generation);
    }
    phase("style and layout");
    if (!isMarkup) {
      page.document.body.textContent = source;
      rebuildRenderTree();
    }
    // An error status with a body shows that body, scripts included, as in
    // Chrome: sites serve real pages that way (Google's "unusual traffic"
    // check comes as 429). Only an empty response gets a note instead.
    if ((status < 200 || status > 299) && !source.trim()) {
      if (page.document.body) page.document.body.textContent = `HTTP ${status} ${statusText}`.trim();
      rebuildRenderTree();
    }
    render();
    phase("raster");
    commit.resolve();
    // Plain-text documents also need a Window/Document realm for same-origin
    // iframe access. Their response stays a text node, never parsed as scripts.
    if (page.scripting !== "off") {
      page.realm = createPageRealm({
        window: page.window,
        document: page.document,
        mode: page.scripting,
        hooks: realmHooks(generation),
      });
      for (const timing of page.pendingTimings) page.realm.recordResource(timing);
      // The initial cascade can already contain scroll-linked animations.
      // Attach them before the first script or animation frame observes them.
      cssAnimations.bindTimelines(page.realm.bindStyleTimeline,element=>styleEngine.get(element));
      // The initial synchronous layout precedes construction of the realm.
      // Register its targets even if scripts leave the document unchanged.
      if (page.layout?.intrinsicBoxes) notifyLayoutObservers();
      page.pendingTimings = null;
      discoverTextTracks();
      // qml handle begin: only a local QML host realm receives this capability
      if (page.document.__qmlHost) {
        const host=page.document.__qmlHost;
        page.realm.pageGlobal.__qmlHost=host;
        Object.defineProperty(page.realm.pageGlobal.navigator,'buninu',{configurable:true,value:Object.freeze({
          get qmlCache(){const s=host.cacheStats();s.entries=Object.freeze(s.entries.map(e=>Object.freeze(e)));s.bytecode=Object.freeze(s.bytecode);return Object.freeze(s);}
        })});
      }
      // qml handle end

      // qml handle begin: QML methods/properties adapt shared media and text controls
      if(page.document.__qmlHost) {
        const host=page.document.__qmlHost;
        // The embedded renderer already completed a frame. Offer its canvas
        // the same paced presentation as a worker bitmap.
        host.presentWebViewFrame=()=>{
          if (current()) paintReadyFrame();
        };
        // Local QML measures with a detached, unstyled canvas and an
        // explicit pixel font. Retain the last parse across a run of labels.
        let advanceFont, advanceStyle;
        host.measureAdvance=(font,text)=>{
          if (advanceFont!==font) {
            const parsed=parseCanvasFont(font,10,16);
            advanceStyle=parsed && {...parsed,direction:'ltr'};
            advanceFont=font;
          }
          if (!advanceStyle) return;
          documentFonts.updateText([{text,style:advanceStyle}]);
          return renderCanvasText({operation:'measureText',advanceOnly:true,
            args:[text],style:advanceStyle,settings:advanceStyle});
        };
        // A rich-text probe is an absolute flow root, with no interaction
        // with siblings in a plain QML document. Use the normal style and
        // layout engines on just that subtree for both natural and wrapped
        // widths. Author sheets may depend on the real tree (e.g. :has).
        host.measureTextProbe=element=>{
          const probe=qmlBindings.Node.unwrap(element)??element;
          if (probe?.ownerDocument!==page.document || probe.parentNode || probe.tagName!=='DIV' ||
              !page.document.body || currentStyleSheets().length) return null;
          const doc=createDetachedDocument(page.window,{contentType:'text/html',url:page.url});
          const html=page.document.documentElement.cloneNode(false),body=page.document.body.cloneNode(false);
          doc.appendChild(html);
          html.appendChild(body);
          body.appendChild(probe);
          const engine=new StyleEngine({measureText,inkMetrics:cssInkMetrics,fontMetrics});
          const builder=new RenderTreeBuilder();
          const layout=new LayoutEngine({measureText,fontMetrics,inkMetrics});
          const rect=()=>{
            engine.compute(doc,[],{width:page.width,height:page.height,mobile,deviceScaleFactor:page.deviceScaleFactor});
            const tree=builder.build(doc,engine);
            const boxes=layout.layout(tree,{
              html:htmlContainingBlock(engine.get(html),page.width,page.height),
              measureText,fontMetrics,width:page.width,viewportHeight:page.height,x:0,y:0,
            });
            return measuredElementRect({tree,layout:boxes},probe);
          };
          const width=probe.style.width;
          if(width!=='max-content')probe.style.width='max-content';
          const natural=rect();
          if(width!=='max-content')probe.style.width=width;
          const wrapped=width==='max-content'?natural:rect();
          return {width:wrapped?.width??0,height:wrapped?.height??0,naturalWidth:natural?.width??0};
        };
        host.media=element=>{
          element=qmlBindings.Node.unwrap(element)??element;
          if(element?.ownerDocument!==page.document||!['VIDEO','AUDIO'].includes(element.tagName))throw Error('Invalid QML media element');
          return createQmlMediaController(element,{
            valid:e=>e.ownerDocument===page.document,state:e=>page.media.get(e),
            close:closeMedia,forget:e=>{page.media.delete(e);page.resources.delete(e);},ensure:mediaStateFor,
            load:loadMedia,seek:seekMedia,play:playMedia,pause:pauseMedia,
            snapshot:mediaState,error:mediaError,gains:qmlMediaGains,
          });
        };

        host.inputClipboard=(element,operation)=>clipboardForInput(qmlBindings.Node.unwrap(element)??element,operation,{read:()=>host.clipboardRead(),write:text=>host.clipboardWrite(text)});
        host.inputPresentation=(element,options)=>{
          element=qmlBindings.Node.unwrap(element)??element;
          if(element?.ownerDocument!==page.document)return;
          inputPresentation.set(element,Object.assign(inputPresentation.get(element)||{},options));invalidateInput(element);
        };
      }
      // qml handle end

      // qml handle begin: local QML fragment shader capability
      if (page.document.__qmlHost) {
        const host=page.document.__qmlHost;
        host.shader=createShaderRenderer({kit:CanvasKit,unwrap:e=>qmlBindings.Node.unwrap(e),
          valid:e=>e?.ownerDocument===page.document,
          resource:e=>e.tagName==='CANVAS'?presentedCanvasResource(e):page.resources.get(e),
          paint:paintQmlCanvas,track:fn=>host.trackResource(fn)});
      }
      // qml handle end

      if (pdf && requestPdf) {
        await mountPdfViewer(page.realm.pageGlobal, pdf, requestPdf, current, clipboardWriteInput);
        if (!current()) return;
      }
      await page.realm.runDocumentScripts();
      if (!current()) return;
      if(snapContainers)for(const container of snapContainers.values()){
        if(container.pendingInitial){
          container.pendingInitial=false;
          emitSnap(container,true);
        }
      }
      phase("scripts");
      page.loading = false;
      refresh();
      phase("style, layout and raster after scripts");
    } else {
      // A same-origin parent can still read a sandboxed document even when
      // the child may not execute any of its own scripts.
      if (page.configuredScripting === "ses" &&
          ((frameWindow && page.activeSandbox?.has("allow-same-origin")) || (pdf && requestPdf))) {
        page.realm = createPageRealm({
          window:page.window, document:page.document, mode:'ses',
          hooks:{...realmHooks(generation), scriptsBlocked:true},
        });
        if (pdf && requestPdf) await mountPdfViewer(page.realm.pageGlobal, pdf, requestPdf, current, clipboardWriteInput);
      } else if (pdf) {
        page.document.getElementById("notice").textContent = "Showing the beginning of this PDF.";
        page.document.getElementById("sample").removeAttribute("hidden");
      }
      await Promise.all([whenDocumentResourcesLoaded(),whenChildFramesLoaded(generation)]);
      if (!current()) return;
      refresh();
      finish();
    }
  }

  function classicPreloadKey(url, element) {
    // Never spend a speculative response on a different request mode or
    // integrity policy, even when both elements name the same URL.
    const cors = element.getAttribute("crossorigin");
    const integrity = element.getAttribute("integrity");
    const policy = policyFor(element);
    if (cors === null && integrity === null && policy === defaultReferrerPolicy) return "classic:" + url;
    return "classic:" + JSON.stringify([url, cors, integrity, policy]);
  }

  /**
   * Like a browser's preload scanner: starts fetching the document's external
   * scripts and declared classic and module script preloads as soon
   * as it is parsed, while its stylesheets load and it is styled, instead of
   * when the scripts' turn comes and a module graph is discovered level by
   * level. Executable root modules also prepare source on the existing worker
   * during stylesheet work. Declared module preloads may also receive prepared
   * code alongside their original bytes from the network controller.
   */
  function preloadScripts(document, documentUrl, preparedModules, initial) {
    const preloaded = new Map();
    const moduleRoots = new Set();
    let speculativeModules = 0;
    const preload = (href, kind, blocking, element) => {
      let target;
      try { target = new URL(href, parserBaseURL(element) || documentUrl); } catch { return; }
      if (!["http:", "https:"].includes(target.protocol)) return;
      if (page.modulePolicy?.(target.href, element, true)) return;
      const acceptsPrepared = kind === "classic" && page.scripting === "ses";
      const verification=resourceChecks(element,kind!=='classic');
      const key = kind === "classic" ? classicPreloadKey(target.href, element) : modulePreloadKey(target.href,verification);
      const link = kind === "classic" && element.localName === "link" ? element : null;
      let response = preloaded.get(key);
      if (!response) {
        const prepareModule = kind !== "classic" && page.scripting === "ses" && speculativeModules < 32;
        if (prepareModule) speculativeModules++;
        response = fetchResource(target.href, "script", acceptsPrepared, prepareModule, null, false, blocking, link ? "link" : "script", policyFor(element), page.transient, documentUrl, verification);
        response.catch(() => {}); // reported when the script runs
        preloaded.set(key, response);
      }
      if (link) {
        let pending = scriptLinkNotifications.get(document);
        if (!pending) scriptLinkNotifications.set(document, pending = []);
        pending.push({link, url:target.href, response});
      }
      if (kind === "module" && preparedModules && !moduleRoots.has(target.href)) {
        moduleRoots.add(target.href);
        response.then(result => { if (!result.preparedModule) preparedModules.preloadResponse(result); }).catch(() => {});
      }
    };
    // Give critical requests first use of connection and rewrite slots.
    // Start the lower tier in the same turn, preserving discovery order in
    // each tier. The parser's script execution queues are independent.
    const lower = [];
    function discover(element, href, kind, lazy) {
      const blocking = element.localName !== "link" && kind === "classic" && !lazy && document.head?.contains(element);
      const hint = fetchPriority(element.getAttribute("fetchpriority"));
      if (!blocking && (hint === "low" || (lazy && hint !== "high"))) lower.push({href, kind, element});
      else preload(href, kind, blocking, element);
    }
    for (const script of initial?.scripts ?? document.getElementsByTagNameNS("*", "script")) {
      if (script.localName === "link") {
        const href = script.getAttribute("href");
        // Only speculate for the default classic script request mode.
        if (href?.trim() && !script.hasAttribute("crossorigin") && !script.hasAttribute("integrity") &&
            mediaQueryMatches(script.getAttribute("media") ?? "", {width:page.width, height:page.height, mobile}))
          discover(script, href, "classic", false);
        continue;
      }
      if (!isScriptElement(script)) continue;
      const type = (script.getAttribute("type") ?? "").trim().toLowerCase();
      const src = script.getAttribute("src");
      if (CLASSIC_SCRIPT_TYPES.has(type) && !script.hasAttribute("nomodule") &&
          (src == null ? script.firstChild : !script.hasAttribute("async") && !script.hasAttribute("defer")))
        parserPreviews.add(document);
      if (!src) continue;
      if (type === "module" || (CLASSIC_SCRIPT_TYPES.has(type) && !script.hasAttribute("nomodule")))
        discover(script, script.getAttribute("src"), type === "module" ? "module" : "classic",
          type !== "module" && (script.hasAttribute("async") || script.hasAttribute("defer")));
    }
    for (const link of initial?.moduleLinks ?? document.querySelectorAll("link[rel~='modulepreload'][href]"))
      if (link.namespaceURI === "http://www.w3.org/1999/xhtml" && link.localName === "link")
        discover(link, link.getAttribute("href"), "modulepreload", false);
    for (const {href, kind, element} of lower) preload(href, kind, false, element);
    return preloaded;
  }

  /** Frees what a superseded load fetched. */
  async function discard(images, parsed = null) {
    if (parsed?.document) loadImageResource.cancelDocument(parsed.document);
    parsed?.window?.happyDOM?.close?.();
    const loaded = await images.catch(() => emptyImageResources());
    for (const image of loaded.decoded) image.delete();
  }

  /**
   * The document's initial images, still on their way: they are drawn when
   * they arrive (unless a script changed the src meanwhile), and the load
   * event waits for them.
   */
  function awaitImages(images, generation) {
    const document = page.document;
    // queueImageResources must not fetch these again.
    for (const element of queryResourceElements(document,"images")) {
      const {src,density} = imageSelection(element);
      if (src && !deferredImages.has(element)) imageRequests.set(element, {src,density,credentials: imageCrossOrigin(element)});
    }
    page.imagesLoaded = images.then((loaded) => {
      if (generation !== loadGeneration || document !== page.document) {
        for (const image of loaded.decoded) image.delete();
        return;
      }
      for (const { element, src, resource } of loaded.entries) {
        if (imageSource(element) !== src || imageCrossOrigin(element) !== resource.crossOrigin || page.resources.get(element)) {
          imageOwner(resource).delete();
          continue;
        }
        page.resources.set(element, resource);
        page.decodedImages.push(imageOwner(resource));
        collectedImages.register(element, imageOwner(resource), imageOwner(resource));

        // qml handle begin: optional AnimatedImage controls
        attachQmlImageAnimation(element, resource.animation);
        // qml handle end

        resource.animation?.start();
        page.imageElements.add(element);
        invalidateReplacedResource(element);
        finishParserImage({element, src, resource});
      }
      for (const entry of loaded.failures) finishParserImage(entry);
      if (loaded.entries.length) scheduleFrame();
    }, () => {});
  }

  function inlineStyleSheets(document) {
    const sheets = queryResourceElements(document,'sheets')
      .filter((element) => element.localName === 'style' && isCssStyleSheet(element) && styleSheetMatches(element))
      .map((element) => sheetText(element, element.textContent ?? ""));
    return adoptedSheetTexts(document, sheets);
  }

  function isCssStyleSheet(element) {
    if ((element.localName !== 'style' || !['http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg'].includes(element.namespaceURI))
      && (element.localName !== 'link' || element.namespaceURI !== 'http://www.w3.org/1999/xhtml')) return false;
    const type = element.getAttribute("type")?.trim().toLowerCase();
    if (type && type !== "text/css") return false;
    // Only a tag test is needed on this hot path. Stay within the sheet's
    // tree just as closest() does, including when it lives in a shadow root.
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const tag = parent[tagNameSymbol];
      if (tag === "NOSCRIPT" || tag?.length === 8 && tag.toUpperCase() === "NOSCRIPT") return false;
    }
    return true;
  }

  function styleSheetMatches(element) {
    return mediaQueryMatches(element.getAttribute("media") ?? "", { width: page.width, height: page.height, mobile })
      && !sheetDisabled(element) && !element.disabled
      && !(element.tagName === "LINK" && element.hasAttribute("disabled"));
  }

  /** Brings style, layout and raster up to date; returns whether it repainted. */
  function refresh(renderingOpportunity = false, scheduled = false, hitTestOnly = false) {
    // A pending paint can occupy the rest of the frame. Use the last
    // visible raster only during a burst of updates to this document.
    // The idle scheduler still enforces its own slice and frame limits.
    const pendingPaint = isIdlePriorityEnabled() && (page.dirty || page.needsPaint);
    const urgent = runPriorityIdleCallbacks(true, pendingPaint && hostPerformance.now() - lastRasterEnd < 1000 ? lastRasterMs : 0);
    if (disposedRenderer) return false;
    // Only a background mutation paint may yield. Preserve synchronous
    // refreshes for input, capture and frames already awaiting presentation.
    if (scheduled && urgent && pendingPaint && !scriptScrollPending) {
      // The scheduled timer was cleared before entering refresh. A new one
      // can be armed by mutations in the idle callback itself. Fold it into
      // the immediate retry, which cannot yield a second time.
      if (frameTimer !== null) hostClearTimeout(frameTimer);
      frameTimer = hostSetTimeout(() => {
        frameTimer = null;
        refresh(true);
      }, 0);
      return false;
    }
    const endRenderPhase = page.realm?.beginRenderPhase();
    try { return finishRefresh(renderingOpportunity, hitTestOnly); }
    finally { endRenderPhase?.(); }
  }

  function pointerHit(device) {
    if(page.dirty)rebuildRenderTree('pointer hit test');
    const {x,y}=device;
    return elementAtPoint(page.renderTree,page.displayList,x,y,viewport,svgHits) ??
      (device.buttons||x>=0&&y>=0&&x<page.width&&y<page.height?page.document.documentElement:null);
  }

  function finishRefresh(renderingOpportunity, hitTestOnly) {
    syncInputCaret();
    if (page.dirty) rebuildRenderTree();
    if (renderingOpportunity) {
      selects.update(page.document);
      focusMovePending = false;
      if (fixRenderedFocus(page.document, element => styleEngine.get(element), composedParentElement)) {
        syncInputCaret();
        if (page.dirty) rebuildRenderTree('focus fixup');
      }
    }
    if(followCaret) { followCaret=false; revealInputCaret(); }
    if (!page.needsPaint) return false;
    // A scheduled frame will rasterize the target scroll position. Do not
    // paint the old viewport just to find the wheel target.
    if (hitTestOnly && frameTimer !== null && !scriptScrollPending) {
      refreshPaintResources();
      refreshStickyScroll();
      return false;
    }
    render();
    if(!hitTestOnly&&!htmlDrag)
      pointers.recheck(target=>updatePointerState(page.document,"hover",target,interactionChanged));
    return true;
  }

  function isDisclosureControl(element) {
    if (element?.tagName === "DETAILS") return ![...element.children].some(child => child.tagName === "SUMMARY");
    return element?.tagName === "SUMMARY" && element.parentElement?.tagName === "DETAILS"
      && [...element.parentElement.children].find(child => child.tagName === "SUMMARY") === element;
  }

  function dispatchKeyboardClick(element) {
    return page.realm.dispatch(element, new page.window.PointerEvent('click', {
      bubbles:true, cancelable:true, composed:true, detail:0, pointerId:-1, pointerType:'',
    }));
  }

  function activateControl(element) {
    if(actuallyDisabled(element))return;
    const previous=controlStatesBeforeActivation();
    const prevented=dispatchKeyboardClick(element);
    invalidateActivatedControls(previous);
    if(!prevented&&element.tagName==='INPUT'&&pickerTypes.has(element.type))pickInput(element);
  }
  // A sandbox without allow-scripts has no page realm or JS event
  // listeners, but still supports declarative dialog activation and focus.
  const scriptlessDialogFocus = new WeakMap();
  function scriptlessDialogCommand(button,dialog,command) {
    if(dialog.localName==='details'&&command==='toggle'&&dialog.isConnected)return toggleDisclosure(dialog);
    if (dialog.localName !== 'dialog' || !dialog.isConnected) return;
    const opening = command === 'show-modal';
    if (opening) {
      if (dialog.open) return;
      scriptlessDialogFocus.set(dialog, page.document[activeElementSymbol]);
      dialog.showModal();
      pushModal(dialog);
    } else {
      if (!dialog.open || (command !== 'close' && command !== 'request-close')) return;
      popModal(dialog);
      dialog.close(button?.getAttributeNS(null,'value') ?? dialog.returnValue);
    }
    markStyleDirty(dialog,[':modal','[open]']);
    page.dirty = true;
    refresh();
    if (opening) topLayerFocusTarget(dialog, node=>styleEngine.get(node))?.focus();
    else {
      const previous = scriptlessDialogFocus.get(dialog);
      scriptlessDialogFocus.delete(dialog);
      if (previous?.isConnected) previous.focus();
      else if (dialog.contains(page.document.activeElement)) page.document.activeElement?.blur();
    }
  }
  // A modal backdrop is targeted at the dialog itself. An overflowing
  // descendant is still inside, so check bounds only for that direct hit.
  function clickedDialog(target,x,y,modal) {
    if (!lastOpenDialog(page.document)) return null;
    if (target === modal) {
      const box=viewportBounds(modal);
      if (!box || x<box.left || x>=box.left+box.width || y<box.top || y>=box.top+box.height) return null;
    }
    for (let node=target;node;node=composedParentElement(node))
      if (node.localName==='dialog' && node.open) return node;
    return null;
  }
  function dismissDialog(down,up) {
    const top=lastOpenDialog(page.document);
    if (!top || down!==up || up===top || top.getAttribute('closedby')?.toLowerCase()!=='any') return;
    if (page.realm) page.realm.lightDismissDialog(top);
    else scriptlessDialogCommand(null,top,'request-close');
  }
  function activateLink(anchor) {
    const href=linkURL(anchor);
    if(!href||followLinkInFrame(anchor,href))return;
    const name = anchor.hasAttribute("download") ? anchor.getAttribute("download") ?? "" : null;
    if (href.startsWith("blob:") && name !== null) void downloadBlob(href, name);
    else navigateTo(href, name, {source:anchor});
  }

  function activateAccessKey(event) {
    const element = accessKeyTarget(page.document, event, page.userAgent);
    if (!element) return false;
    if (element.localName === 'option') {
      const select = element.closest('select');
      if (!select || !Array.from(select.options).includes(element)) return false;
      const before = element.selected;
      // Picking an already-selected option still sets its dirtiness.
      element.selected = select.multiple ? !before : true;
      if (before !== element.selected) {
        markStyleDirty(select);
        page.dirty = true;
        page.realm.dispatch(select, new page.window.Event('input', {bubbles:true, composed:true}));
        page.realm.dispatch(select, new page.window.Event('change', {bubbles:true}));
      }
      return true;
    }
    if (page.dirty) styleAndLayout(true);
    if (isFocusableTarget(element, node => styleEngine.get(node))) element.focus();
    if (page.realm && element.isConnected && element.ownerDocument === page.document &&
        !actuallyDisabled(element) && !isInert(element)) activateKeyboardTarget(element);
    return true;
  }

  function activateKeyboardTarget(element) {
    if(element.tagName==='INPUT'||element.tagName==='BUTTON')return activateControl(element);
    const link=activationLink(element,false);
    const prevented = dispatchKeyboardClick(element);
    // An explicit summary is activated by the DOM's click default action.
    // The generated label has no DOM summary, so its owner toggles here.
    if (!prevented && element.tagName === "DETAILS") toggleDisclosure(element);
    if(!prevented&&link&&link.isConnected)activateLink(link);
  }

  // qml handle begin: optional per-player PCM gain
  const qmlMediaGains=new WeakMap();
  // qml handle end

  let caretElement, caretKey, caretTimer, followCaret=false;
  let caretLists = null;
  function resetInputCaret() {
    caretLists = null;
    hostClearInterval(caretTimer);caretTimer=null;caretElement=null;caretKey=null;
  }
  function markControlPresentation(element) {
    if (renderTreeChanges) {
      if (!styleLayoutPending) renderTreeChanges.control = element;
      else if (renderTreeChanges.control !== element) renderTreeChanges.control = null;
    }
    markRenderBranch(element);
    styleLayoutPending = true;
  }
  function invalidateInput(element = page.document[activeElementSymbol]) {
    markControlPresentation(element);
    page.dirty=true;page.needsPaint=true;scheduleFrame();
  }
  function syncInputCaret() {
    const element=page.document?.[activeElementSymbol];
    const valid=isTextInput(element)&&element.isConnected;
    const range=valid?inputRange(element):null;
    const key=valid?`${range.start}:${range.end}:${range.text}:${inputPresentation.get(element)?.visible}`:'';
    if(element===caretElement&&key===caretKey)return;
    if (caretElement && caretElement !== element) markControlPresentation(caretElement);
    resetInputCaret();caretElement=element;caretKey=key;followCaret=true;
    if(!valid)return;
    const options=inputPresentation.get(element)||{};options.on=true;inputPresentation.set(element,options);
    markControlPresentation(element);page.dirty=true;page.needsPaint=true;
    if(range.start!==range.end||options.visible===false)return;
    caretTimer=hostSetInterval(()=>{
      if(page.document?.[activeElementSymbol]!==element||!element.isConnected){resetInputCaret();invalidateInput(element);return;}
      // The caret occupies the same inline box in both blink phases.
      options.on = !options.on;
      if (caretLists?.element === element && !viewport.resolveContentSize &&
          (displayList === caretLists.visible || displayList === caretLists.hidden)) {
        page.displayList = options.on ? caretLists.visible : withoutCaret(caretLists);
      } else page.resourcePaintDirty = true;
      page.needsPaint = true;
      scheduleFrame();
    },500);
    caretTimer.unref?.();
  }
  function revealInputCaret() {
    const element=page.document?.[activeElementSymbol];
    if(!isTextInput(element))return;
    const {direction,start,end}=inputRange(element);
    const position=direction==='backward'?start:end;
    if(position===0){setElementScroll(element,0,0);return;}
    const geometry=scrollerGeometry(element);
    if (!geometry) return;
    const caret=layoutBoxOf(inputCaretNode(element)),field=layoutBoxOf(element);
    if(!caret||!field)return;
    const [top,, ,left]=field.node.style.borderWidths||[0,0,0,0];
    const padding=field.box.style?.padding||[0,0,0,0];
    const x=caret.box.x-field.box.x-left,y=caret.box.y-field.box.y-top;
    const px=Number(padding[3])||0,py=Number(padding[0])||0;
    let sx=geometry.x,sy=geometry.y;
    if(x<sx+px)sx=x-px;
    else if(x+1>sx+geometry.clientWidth-px)sx=x+1-geometry.clientWidth+px;
    if(y<sy+py)sy=y-py;
    else if(y+caret.box.height>sy+geometry.clientHeight-py)sy=y+caret.box.height-geometry.clientHeight+py;
    if (sx !== geometry.x || sy !== geometry.y) setElementScroll(element,sx,sy);
  }

  // Hit the same laid-out/shaped runs that paint the control. This is only
  // performed on a pointer press, never on the animation/capture path.
  function inputPositionAtPoint(element,x,y) {
    if(!editorValue(element))return 0;
    let best=null;
    for(const hit of page.displayList?.hits??[]) {
      const run=hit.textRun;if(!run)continue;
      const node=page.renderTree.nodesById.get(hit.nodeId);
      if((inputOwner.get(node?.domNode)??node?.domNode)!==element)continue;
      let px=x+(hit.fixed?0:viewport.x),py=y+(hit.fixed?0:viewport.y);
      if(hit.transform){
        const {a,d,e,f}=hit.transform;if(!a||!d)continue;
        px=(px-e)/a;py=(py-f)/d;
      }
      best=nearestTextHit(best,run,node,px,py);
    }
    if(!best)return 0;
    const {run,node}=best;
    const at=textHitOffset(best);
    let position=(node.valueStart??0)+(run.sourceStart??0)+at;
    if(element.type==='password')position=[...editorValue(element)].slice(0,position).join('').length;
    return Math.max(0,Math.min(editorValue(element).length,position));
  }

  function selectableText(node){
    for(let el=node.parentElement;el;el=el.parentElement){
      const value=styleEngine.get(el)?.userSelect;
      if(value==='none')return false;
      if(value==='text'||value==='all')return true;
    }
    return true;
  }
  function documentTextPoint(x,y,target=null,caret=false) {
    let best=null;
    for(const hit of page.displayList?.hits??[]){
      const run=hit.textRun,node=page.renderTree.nodesById.get(hit.nodeId)?.domNode;
      if(!run||node?.nodeType!==3||!node.isConnected||!caret&&!selectableText(node))continue;
      if(target && !target.contains(node))continue;
      if(!caret&&node.parentElement?.closest('button,input,textarea,select,canvas,script,style'))continue;
      let px=x+(hit.fixed?0:viewport.x),py=y+(hit.fixed?0:viewport.y);
      if(hit.transform){const {a,d,e,f}=hit.transform;if(!a||!d)continue;px=(px-e)/a;py=(py-f)/d;}
      if(hit.clipRect && (px<hit.clipRect.x||py<hit.clipRect.y||px>hit.clipRect.x+hit.clipRect.width||py>hit.clipRect.y+hit.clipRect.height))continue;
      best=nearestTextHit(best,run,node,px,py);
    }
    if(!best)return null;
    const {run,node}=best;
    return {node,offset:Math.max(0,Math.min(node.textContent.length,sourceOffset(run,textHitOffset(best,caret))))};
  }
  function nearestTextHit(best, run, node, x, y) {
    const height = run.vertical ? run.height : parseFloat(run.style.lineHeight)||parseFloat(run.style.fontSize)||16;
    const dx = Math.max(run.x - x, x - run.x - run.width, 0);
    const dy = Math.max(run.y - y, y - run.y - height, 0);
    const block = run.vertical ? dx : dy;
    const inline = run.vertical ? dy : dx;
    if (best && (block > best.block || block === best.block && inline >= best.inline)) return best;
    return { run, node, block, inline, advance:run.vertical ? y - run.y : x - run.x };
  }
  function textHitOffset({run, advance},caret=false) {
    // Upright runs are single grapheme clusters. A sideways run has the
    // horizontal shaping of its original text, with the advance on the y axis.
    if (run.vertical && !run.sideways) return advance < run.height / 2 ? 0 : run.text.length;
    const paragraph = makeParagraph(run.text, caret?{...run.style,canvasText:true}:run.style);
    try {
      paragraph.layout(Math.max(1, (run.vertical ? run.height : run.width) + 1));
      if(caret)return textIndexAt(runGeometry(paragraph,run),advance);
      const at=paragraph.getGlyphPositionAtCoordinate(advance, 0).pos;
      // SkParagraph can put the caret between the two UTF-16 code units
      // of a right-to-left glyph. Snap to the nearer visual edge.
      if(at>0 && at<run.text.length && /[\udc00-\udfff]/.test(run.text[at])){
        const box=paragraph.getRectsForRange(at-1,at+1,CanvasKit.RectHeightStyle.Max,CanvasKit.RectWidthStyle.Tight)[0];
        if(box)return (advance>(box.rect[0]+box.rect[2])/2)!==(box.dir===CanvasKit.TextDirection.RTL)?at+1:at-1;
      }
      return at;
    } finally { paragraph.delete(); }
  }
  function extendDrag(x,y){
    if(selectionDrag.element){
      const el=selectionDrag.element;if(!el.isConnected||page.document[activeElementSymbol]!==el){selectionDrag=null;return;}
      selectInput(el,selectionDrag.anchor,inputPositionAtPoint(el,x,y));syncInputCaret();invalidateInput();
    }else{
      const point=documentTextPoint(x,y);if(!point||!selectionDrag.node.isConnected)return;
      page.window.getSelection().setBaseAndExtent(selectionDrag.node,selectionDrag.offset,point.node,point.offset);
      selectionVersion++;
      page.needsPaint=true;
    }
  }
  function selectedTextRange(item){
    const sel=page.window.getSelection(),node=page.renderTree.nodesById.get(item.nodeId)?.domNode;
    if(!sel?.rangeCount||sel.isCollapsed||node?.nodeType!==3||!node.isConnected||!selectableText(node))return null;
    const range=sel.getRangeAt(0);if(!range.intersectsNode(node))return null;
    const from=Math.max(0,runOffset(item,range.startContainer===node?range.startOffset:0));
    const to=Math.min(item.text.length,runOffset(item,range.endContainer===node?range.endOffset:node.textContent.length));
    return to>from?{from,to,colors:styleEngine.selectionColors(node.parentElement)}:null;
  }

  let clipboardActivationUntil = 0;
  let executingCopy = false;
  function editDocument(action, text, command = false) {
    return editContent(page.document, action, text, {
      command,
      dispatch:(host, event) => page.realm?.dispatch(host, event) ?? !host.dispatchEvent(event),
      prepare() { if (page.dirty) styleAndLayout(true); },
      styleOf:element => styleEngine.get(element),
      changed() { selectionVersion++; page.dirty = page.needsPaint = true; scheduleFrame(); },
    });
  }
  function execCommand(command, value) {
    if (command !== 'copy') return editDocument(command, value, true);
    if (executingCopy || Date.now() > clipboardActivationUntil) return false;
    executingCopy = true;
    try {
      const element = page.document[activeElementSymbol];
      const target = element ?? page.document.body ?? page.document.documentElement ?? page.document;
      const event = new page.window.Event('copy', {bubbles:true,cancelable:true});
      target?.dispatchEvent(event);
      if (event.defaultPrevented) return true;
      // Capture synchronously: the caller can remove its temporary textarea
      // immediately after execCommand returns. Reuse the established frontend
      // clipboard transport, which retains the host's user-action checks.
      const range=isTextInput(element)&&element.type!=='password'?inputRange(element):null;
      const text = range
        ? range.text.slice(range.start,range.end)
        : page.window.getSelection().toString();
      if (!text) return false;
      clipboardActivationUntil = 0;
      Promise.resolve(clipboardWriteInput(text)).catch(reportError);
      return true;
    } finally { executingCopy = false; }
  }

  function clipboardForInput(element,operation,backend={read:clipboardReadInput,write:clipboardWriteInput}) {
    return inputClipboard(element,operation,{...backend,replace:(text,type)=>{
      if(page.document[activeElementSymbol]!==element)return;
      editFocusedText(text,false,type);syncInputCaret();invalidateInput();
    }});
  }
  const controls=inputActions({
    bounds:viewportBounds,style:element=>styleEngine.get(element),
    dirty(element){markStyleDirty(element);invalidateInput(element)},
    dispatch(element,type){
      const event=new page.window.Event(type,{bubbles:true,composed:type==='input'});
      if(page.realm)page.realm.dispatch(element,event);
      else element.dispatchEvent(event);
    },
  });
  const selects = selectActions({
    styleOf:element => styleEngine.get(element),
    pickerStyle:element => styleEngine.getPseudo(element,'picker(select)'),
    mac:() => /Macintosh/.test(page.userAgent),
    changed(element) {
      if (element.ownerDocument !== page.document) return;
      markStyleDirty(element,[':open',':state']);
      markControlPresentation(element);
      page.dirty = true;
      scheduleFrame();
    },
    fire(element,type) {
      const event = new page.window.Event(type,{bubbles:true,composed:type==='input'});
      if (page.realm) page.realm.dispatch(element,event);
      else element.dispatchEvent(event);
    },
  });
  const pickerTypes=new Set(['date','datetime-local','time','month','week','color','file']);
  async function openPicker(element) {
    const kind=element.type,doc=page.document;
    if(element.tagName!=='INPUT'||!pickerTypes.has(kind)||actuallyDisabled(element))return;
    if(kind==='file')return chooseInputFiles(element,dialog?.pickFiles,page.window);
    if(kind!=='color'&&element.readOnly)return;
    const result=await dialog?.pickInput?.({kind,value:element.value,base:element.getAttribute('value'),
      min:element.min,max:element.max,step:element.step});
    if(!result?.accept||page.document!==doc||!element.isConnected||element.ownerDocument!==doc||
       element.type!==kind||actuallyDisabled(element)||(kind!=='color'&&element.readOnly))return;
    const probe=element.cloneNode(false);
    probe.value=result.promptText;
    if((result.promptText&&!probe.value)||!probe.validity.valid&&probe.value)return;
    controls.assign(element,probe.value);
  }
  function pickInput(element){openPicker(element).catch(reportError)}
  function implicitSubmit(input){
    commitTextChange(input);
    if(input.type==='search')page.realm.dispatch(input,new page.window.Event('search',{bubbles:true}));
    const form=formOwner(input);
    if(!form||!input.isConnected)return;
    let blockers=0;
    for(const control of input.getRootNode().querySelectorAll('input,button')){
      if(formOwner(control)!==form)continue;
      if(control.type==='submit'||control.type==='image'){
        activateControl(control);return;
      }
      if(control.tagName==='INPUT'&&['text','search','tel','url','email','password','number','date','time','month','week','datetime-local'].includes(control.type))blockers++;
    }
    if(blockers<=1)form.requestSubmit();
  }
  function focusableScroller(node){
    const style=styleEngine.get(node);
    if(style?.visibility==='hidden'||style?.visibility==='collapse'||style?.overflowScrollX!=='auto'&&style?.overflowScrollY!=='auto')return false;
    const box=scrollerGeometry(node);
    return !!box&&(box.user.x&&box.maxX>box.minX||box.user.y&&box.maxY>box.minY)&&!isInert(node);
  }
  function tabFocus(root,target,backward){
    target=sequentialFocusStart(page.document)??target;
    if(page.dirty)rebuildRenderTree('keyboard focus navigation');
    let {stops,hasFocusGroup,popovers}=focusNavigation(root,target,{
      styleOf:node=>styleEngine.get(node),radioGroup,focusableScroller,boxOf:firstStyleBox,
      visible(node) {
        if (viewportBounds(node)) return true;
        const token=enclosingMathToken(node);
        return !!token && !!viewportBounds(token);
      },
    });
    if(hasFocusGroup)({stops,current:target}=groupTabStops(stops,target,popovers));
    if(!stops.length)return;
    const index=stops.indexOf(target);
    const next=backward?(index<=0?stops.length-1:index-1):(index+1)%stops.length;
    const previous=page.document[activeElementSymbol];
    stops[next].focus();
    // Native focus changes bypass the JS binding's mutation hook. The
    // normal focus-path invalidation will update only the affected scopes.
    if(page.document[activeElementSymbol]!==previous)page.dirty=true;
  }
  function inputDefault(element,event) {
    if (element && !['INPUT','TEXTAREA','SELECT','BUTTON'].includes(element.tagName) && isContentEditable(element) && !event.altKey) {
      // Control+Return is the Mac line-break binding. Keep Shift+Enter
      // available when the frontend supplies a hardware keyboard.
      if (event.key === 'Enter' && event.ctrlKey && !event.metaKey && /Macintosh/.test(page.userAgent))
        return editDocument('insertLineBreak', '');
      if (!event.ctrlKey && !event.metaKey) {
        if (event.key === 'Enter') return editDocument(event.shiftKey ? 'insertLineBreak' : 'insertParagraph', '');
        if (event.key === 'Delete') return editDocument('deleteContentForward', '');
        if (event.key === 'Backspace') return editDocument('deleteContentBackward', '');
        if (event.key && event.key.length <= 2 && [...event.key].length === 1 && event.key.codePointAt(0) >= 32)
          return editDocument('insertText', event.key);
      } else if (!event.shiftKey) {
        const type = {b:'formatBold',i:'formatItalic',u:'formatUnderline'}[event.key.toLowerCase()];
        if (typeof type === 'string') return editDocument(type, '');
      }
    }
    if(element.tagName==='INPUT'&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
      if(event.key==='Enter'&&isTextInput(element)){implicitSubmit(element);return true}
      if(element.type==='radio'&&['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key)){
        const group=radioGroup(element).filter(peer=>!actuallyDisabled(peer)&&viewportBounds(peer));
        const delta=event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1;
        const peer=group[(group.indexOf(element)+delta+group.length)%group.length];
        if(peer&&peer!==element){peer.focus();activateControl(peer)}
        return true;
      }
    }
    if(element.tagName==='INPUT'&&pickerTypes.has(element.type)&&!event.ctrlKey&&!event.metaKey){
      if(event.key==='Enter'||event.key===' '||(event.altKey&&event.key==='ArrowDown')){
        activateControl(element);return true;
      }
      if(!element.readOnly&&!['file','color'].includes(element.type)&&['Backspace','Delete'].includes(event.key)){
        controls.assign(element,'');return true;
      }
    }
    if(controls.key(element,event))return true;
    if(!isTextInput(element)||event.altKey)return false;
    if(moveInputSelection(element,event)){syncInputCaret();invalidateInput();return true;}
    if((event.ctrlKey||event.metaKey)&&['c','x','v'].includes(event.key.toLowerCase())) {
      let backend;

      // qml handle begin: local applications choose their frontend clipboard transport
      const host=page.document.__qmlHost;
      if(host)backend={read:()=>host.clipboardRead(),write:text=>host.clipboardWrite(text)};
      // qml handle end

      clipboardForInput(element,{c:'copy',x:'cut',v:'paste'}[event.key.toLowerCase()],backend).catch(reportError);
      return true;
    }
    if(event.key==='Delete'&&!element.readOnly) {
      const {start:at,end,text}=inputRange(element);
      if(at===end)selectInput(element,at,at+(text.codePointAt(at)>0xffff?2:1));
      editFocusedText('',false,'deleteContentForward');invalidateInput();return true;
    }
    return false;
  }

  function editFocusedText(text, backspace = false, inputType = 'insertText') {
    const element = page.document[activeElementSymbol];
    if (element && !["INPUT", "TEXTAREA"].includes(element.tagName) && isContentEditable(element)) {
      return editDocument(backspace ? 'deleteContentBackward' : inputType, text);
    }
    if (!element || !["INPUT", "TEXTAREA"].includes(element.tagName) || actuallyDisabled(element) || element.readOnly) return;
    if (!isTextInput(element)) return;
    // Mobile IMEs often send committed text without a usable keydown (key 229
    // or Unidentified). Handle that before the normal beforeinput insertion.
    if (!backspace && handlePianoInput(element, { text }, audio ? playPiano : null)) return;
    let {text:value,start,end}=inputRange(element);
    if (backspace && start === end && start > 0) start = [...value.slice(0, start)].slice(0, -1).join("").length;
    if (!text && start === end) return;
    if (page.realm) {
      const prevented = page.realm.dispatch(element, new page.window.InputEvent("beforeinput", {
        bubbles: true, cancelable: true, data: backspace ? null : text,
        inputType: backspace ? "deleteContentBackward" : inputType,
      }));
      if (prevented) return;
    }
    // A beforeinput handler can move focus, make the control read-only or edit
    // its value/selection. Commit against its new state rather than restoring
    // a stale snapshot over the author's changes.
    if (page.document[activeElementSymbol] !== element || !isTextInput(element) || element.readOnly) return;
    ({text:value,start,end}=inputRange(element));
    if (backspace && start === end && start > 0) start = [...value.slice(0, start)].slice(0, -1).join("").length;
    if (!text && start === end) return;
    if(!backspace&&text) {
      text=constrainInputText(element,text,start,end);
      if(!text)return;
    }
    const nextValue = value.slice(0, start) + text + value.slice(end);
    if(element.type==='number' && !/^-?(?:\d+(?:\.\d*)?|\.\d*)?(?:[eE][+-]?\d*)?$/.test(nextValue))return;
    setUserEditedValue(element,nextValue,()=>page.realm?.dispatch(element,new page.window.Event('change',{bubbles:true})),start,end);
    // The value and caret always need layout. Only sheets that observe a
    // value-dependent state, or a change of auto direction, need selector work.
    if (element.type !== 'text' || shadowStyleSheets.size || !computedSheets ||
        selectorTraits.textValueState || hasAutoDirection(element) &&
        firstStrongDirection(value) !== firstStrongDirection(element.value)) markStyleDirty(element);
    markControlPresentation(element);
    selectInput(element,start+text.length);
    if (page.realm) page.realm.dispatch(element, new page.window.InputEvent("input", { bubbles: true, inputType:backspace?"deleteContentBackward":inputType, data:backspace?null:text }));
    page.dirty = true;
  }

  let pianoStreamId = null;
  let pianoMixer = null;
  let pianoIdleTimer = null;
  const PIANO_IDLE_MS = 2000;

  function playPiano(note) {
    pianoMixer ??= new PianoMixer();
    pianoMixer.trigger(note);
    hostClearTimeout(pianoIdleTimer);
    pianoIdleTimer = hostSetTimeout(closePiano, PIANO_IDLE_MS);
    if (pianoStreamId !== null) return;
    const id = audio.open({ rate: 48000, channels: 1, name: "piano" }, (event) => {
      if (pianoStreamId !== id) return;
      if (event.event === "request") audio.write(id, pianoMixer.render(event.bytes));
      else if (event.event === "error" || event.event === "ended") {
        pianoStreamId = null;
        pianoMixer = null;
        if (event.event === "error") reportError(new Error(`piano audio: ${event.message}`));
      }
    });
    pianoStreamId = id;
  }

  function closePiano() {
    hostClearTimeout(pianoIdleTimer);
    pianoIdleTimer = null;
    if (pianoStreamId !== null) audio?.close(pianoStreamId);
    pianoStreamId = null;
    pianoMixer = null;
  }

  async function whenChildFramesLoaded(generation) {
    if (!frames.size && !objectResources.size) return;
    // Descendant browsing contexts delay window.load even when hidden.
    // Repeat when a child's load handler navigates/inserts another frame.
    let pending;
    do {
      pending = new Map([...frames.values()].filter(frame=>!frame.lazyNavigation)
        .map(frame => [frame,frame.navigation ?? frame.loading]));
      await Promise.allSettled(objectResources.size?[...pending.values(),...objectResources.pending()]:pending.values());
      if(objectResources.size&&generation===loadGeneration&&!disposedRenderer)syncFrames();
      await Promise.allSettled([...pending.keys()].filter(frame => !frame.lazyNavigation && frames.get(frame.element) === frame).map(frame => frame.renderer.whenLoaded()));
      await new Promise(resolve => hostSetTimeout(resolve,0));
      if (generation !== loadGeneration || disposedRenderer) return;
    } while ((objectResources.size&&objectResources.pending().length) ||
      [...frames.values()].some(frame => !frame.lazyNavigation && pending.get(frame) !== (frame.navigation ?? frame.loading)));
  }

  function realmHooks(generation) {
    // Cookie Store queries use the environment's creation URL, even
    // after a history update changes the live document.cookie path.
    const storeUrl=cookieUrl();
    const insertedFrames = pendingFrameInsertions(page.document);
    const preparedModules = page.preparedModules;
    // Keep API objects bound to the document that created them; navigation
    // replaces documentFonts and must not transfer old FontFace authority.
    const fonts = documentFonts;
    let fontPrepared = false, fontStylesheetDirty = false, fontRecord = null, fontSheetList = null, fontViewport = '';
    function prepareFonts(layout = false) {
      if (generation !== loadGeneration || disposedRenderer || !page.dirty) return;
      if (layout) rebuildRenderTree("font API ready", true);
      else {
        // Keep existing mutation records for the style pass. With no new
        // records, CSSOM edit or environment change, iterator.next() and
        // script-only set mutations need not recollect any stylesheet.
        const pending = styleChanges.observer?.takeRecords();
        if (pending?.length) styleChanges.records.push(...pending);
        const record = styleChanges.records.at(-1), baseURL = page.document.baseURI || page.url;
        const environmentKey = `${page.width}/${page.height}/${mobile}/${baseURL}`;
        if (fontPrepared && !fontStylesheetDirty && record === fontRecord
          && fontSheetList === fontSheets && environmentKey === fontViewport) return;
        updateFontDefinitions(currentStyleSheets(), {width:page.width,height:page.height,mobile}, baseURL, environmentKey);
        fontPrepared = true; fontStylesheetDirty = false; fontRecord = record;
        fontSheetList = fontSheets; fontViewport = environmentKey;
      }
    }
    return {
      xrProvider, virtualMedia,
      prerendering:page.prerendering,
      tabVisible:()=>!page.tabHidden,
      speculate:rules=>{if(!embedded&&page.scripting==='ses')rootContext?.speculate(rules,policyFor())},
      modulePolicy:page.modulePolicy,inheritedUpgrade:page.inheritedUpgrade,
      contentPolicies:page.contentPolicies,reportPolicies:page.reportPolicies,documentStatus:page.documentStatus,
      navigationTiming:page.navigationTiming, initialPaint:page.initialPaint, isolation:page.isolation,
      takeInitialFrame() {
        const frame = page.initialFrame;
        page.initialFrame = null;
        return frame;
      },
      sandboxed:!!sandboxFlags(),
      storageSandboxAllowed:()=>!sandboxFlags()||sandboxFlags().has('allow-storage-access-by-user-activation'),
      permissions:page.credentialless||ownWindow.origin()==='null'?null:contextChannel,
      microphone:page.credentialless?null:contextChannel?.microphone?.(ownWindow.origin()),
      credentialless:page.credentialless,
      workerFontAssets: () => ({...standardFonts,genericFamilies,sansSerifFamily,monospaceFamily,monospaceBoldFamily}),
      fonts: {backend:fonts, prepare:prepareFonts},
      createIDBScope:page.transient&&createIDBScope?
        options=>createIDBScope({...options,credentialless:true}):createIDBScope,
      webStorage:page.transient?transientStorage:webStorage,
      sharedChannel,serviceChannel:(page.transient||page.initialServiceController)&&serviceChannel?{
        open:options=>serviceChannel.open({...options,credentialless:page.transient,
          initialController:page.initialServiceController})
      }:serviceChannel,
      sharedRequest:()=>({referrer:requestSource(),referrerPolicy:policyFor(),credentialless:page.transient}),
      historyLength:rootContext?.length(),
      initialAboutBlank:page.initialAboutBlank,
      historySeed:page.historySeed,
      cancelPendingNavigation,
      traverseHistory:rootContext?.traverse,
      evictHistory:rootContext?.evict,
      historyStateChanged(url, replace,delta=0) {
        if (generation !== loadGeneration) return;
        if (page.url!==url) rememberFragmentTarget(page.document,page.url);
        page.url = url;
        onHistoryState(url,replace,delta);
      },
      captionsChanged(node,cues) {
        if (node?.tagName !== "VIDEO") return;
        const resource=page.resources.get(node);
        if (!resource || Bun.deepEquals(resource.captions ?? [],cues)) return;
        captionOwners.set(resource,node);
        resource.captions=cues;
        if (!cues.length) paintedCaptions.delete(resource);
        captionRevision++;
        page.needsPaint=true;
        scheduleFrame();
      },
      decodeAudio: videoDecoder ? bytes => videoDecoder.decodeAudio(bytes) : null,
      frames: {
        self: ownWindow,
        parent: ownWindow.parent(),
        top: ownWindow.top(),
        childOf(element) {
          const frame=ensureFrame(element);
          return frame?.remote?.handle??frame?.window??null;
        },
        open(request){
          // Non-special names with noopener always select a new context.
          // Otherwise a same-name child wins over an auxiliary window.
          const frame=request.noopener?null:namedFrame(request.name);
          if(!frame)return openAuxiliary(request);
          if(!request.empty&&!request.url.startsWith('javascript:'))
            void loadFrame(frame,upgradedNavigation(request.url),{policy:policyFor()});
          return frame.remote?.handle??frame.window;
        },
      },
      definedChanged(element) {
        if (!element.isConnected || element.ownerDocument !== page.document) return;
        const scope = element.getRootNode();
        if (styleEngine.definitionCrossesScopes()) styleChanges.full = 'shadow custom element defined';
        else if (scope.host ? styleEngine.scopeObservesDefinitions(scope) : selectorTraits.defined)
          markStyleDirty(element, [":defined"]);
        else return;
        page.dirty = true;
        scheduleFrame();
      },
      styleSheetSource(node) {
        if (!isCssStyleSheet(node)) return null;
        if (node.localName === 'style') return {text:node.textContent??'',href:null,readable:true};
        if (!node.rel?.split(/\s+/).includes('stylesheet')) return null;
        const entry=page.linkSheets?.get(node);
        if (!entry || entry.text === null) return null;
        try {if (entry.url !== new URL(node.getAttribute('href'), node.baseURI || page.url).href) return null;} catch {return null;}
        return {text:entry.text,href:entry.responseURL??entry.url,readable:entry.originClean===true};
      },
      touch(node = null, stateFeatures = [], mutation = null) {
        if(mutation==='childList'&&node?.localName==='style')discardStyleSheet(node);
        if(mutation==='characterData'&&node?.parentNode?.localName==='style')discardStyleSheet(node.parentNode);
        const selectImage = (image,pictureChanged=false) => {
          selectAvailableImage(image);
          queueImageSelection(image,pictureChanged);
          releaseChangedImage(image);
          if ((!image.isConnected || isSvgImageElement(image)) && (imageSource(image) || image.hasAttribute('src')))
            page.scriptImages.add(image);
        };
        if(node?.tagName==='VIDEO'||node?.tagName==='AUDIO')mediaLoading.observe(node);
        const imageElement=node?.tagName==='IMG'||isSvgImageElement(node);
        if (imageElement) selectImage(node);
        // Source attributes and children of a picture can affect subsequent
        // images even when the picture itself is detached.
        const picture = node?.tagName === 'SOURCE' ? node.parentElement : node;
        if (picture?.tagName === 'PICTURE') {
          for (const child of picture.children) if (child.tagName === 'IMG') selectImage(child,true);
        }
        if(imageElement||node?.tagName==='IFRAME'){
          const source=page.realm?.initiatorUrl?.();
          const location=imageElement&&page.realm?.imagePolicy ? page.realm.policyLocation() : null;
          if(source&&(location||source!==page.url))elementInitiators.set(node,{src:imageElement?imageSource(node):node.getAttribute('src'),source,location});
        }
        if (stateFeatures.length) markStyleDirty(node, stateFeatures);
        // Proven DOM writes are described by MutationObserver records. Sheet
        // notifications are described by the serialized document/scoped sheet
        // lists, collected before any style-only or no-invalidation shortcut.
        // Preserve that provenance instead of requesting a global restyle.
        // Unknown/state-only writes retain their independent full-invalidation
        // marker even if the same node also changes an attribute this round.
        const knownMutation = (mutation === 'attributes' && node?.nodeType === 1
          || mutation === 'childList' && [1, 9, 11].includes(node?.nodeType)
          || mutation === 'characterData' && [3, 4, 7, 8].includes(node?.nodeType)
          || mutation === 'shadow' && node?.nodeType === 1
          || mutation === 'stylesheet' && (!node || [1, 9, 11].includes(node.nodeType)))
          && stateFeatures.every(feature => !feature.startsWith(':'));
        // Record before the next scope discovery: an unknown write followed
        // by attaching the first shadow root must not lose its provenance.
        // The collection step ignores these for ordinary shadow-free pages.
        // Focus/blur report their selector states directly. Any mutations
        // made by focus listeners still carry their own records or markers.
        const knownInteraction = stateFeatures.length && stateFeatures.every(feature => interactionFeatures.has(feature));
        if (!knownMutation && !knownInteraction && (!node || node.isConnected) && !styleChanges.shadowTouches.has(null)) {
          // Coalesce an unusually large batch into one global unknown marker;
          // every style collection clears the set, including shadow-free pages.
          if (styleChanges.shadowTouches.size >= 512) { styleChanges.shadowTouches.clear(); styleChanges.shadowTouches.add(null); }
          else styleChanges.shadowTouches.add(node);
        }
        if (fontPrepared && mutation === 'stylesheet') fontStylesheetDirty = true;
        page.dirty = true;
        scheduleFrame();
        if (insertedFrames.size && generation === loadGeneration && page.realm) {
          // A blank iframe fires load in its post-connection steps. Take a
          // snapshot before invoking page code: handlers can insert or remove
          // other frames, including by moving this one into a new parent.
          const pending = [...insertedFrames];
          insertedFrames.clear();
          for (const element of pending) {
            if (generation !== loadGeneration || disposedRenderer) break;
            const frame = ensureFrame(element);
            if (!frame || frame.silentInitialLoad || frame.token) continue;
            frame.silentInitialLoad = true;
            dispatchFrameLoad(frame);
          }
        }
      },
      shadowAttached(root) {
        resourceElements?.shadowAttached(root);
      },
      atomicMove(node) {
        // Only a move involving the focused ancestor chain needs a style
        // checkpoint before the next RAF. Normal animation/style writes keep
        // their existing coalesced rendering path.
        for (let active = page.document?.[activeElementSymbol]; active; active = composedParentElement(active))
          if (active === node) { focusMovePending = true; break; }
      },
      pointerFocus: () => keyboardModality(page.document,false,interactionChanged),
      activationState: controlStatesBeforeActivation,
      activationChanged(previous) {
        invalidateActivatedControls(previous);
        if (page.dirty) scheduleFrame();
      },
      captureSound(element) {
        const state = page.media.get(element);
        if (!state?.playing || !currentMediaState(state) || state.resource.originClean !== true) return null;
        return state.sound;
      },
      canvasCaptureFrame(source) {
        for (const receiver of streamPlayers)
          if (selectedCanvasSource(receiver.input) === source) presentStreamImage(receiver, source.holder.image);
      },
      captureImage(element) {
        const state = page.media.get(element);
        if (!state || !currentMediaState(state) || state.resource.originClean !== true) return null;
        return state.resource.image;
      },
      canvasImage(element) {
        if (!element) return null;
        if (element.tagName === "CANVAS") return canvasResource(element);

        // qml handle begin: local QML may draw a DOM subtree into a canvas
        if (hasQmlDomImages(page.document) && !["IMG", "VIDEO", "AUDIO", "IMAGE"].includes(element.tagName)) {
          if (page.dirty) rebuildRenderTree();
          return captureQmlDomImage(element, {
            document: page.document, tree: page.renderTree, layout: page.layout,
            resources: page.resources, backgroundResource, scrollOffsetOf,
            kit: CanvasKit, paint: paintDisplayList, canvasResource,
            isOriginClean: resource => resource?.originClean ?? Boolean(resource?.url &&
              (resource.url.startsWith("data:") || originOf(resource.url) === originOf(page.url))),
          });
        }
        // qml handle end

        if (element.tagName === "VIDEO") {
          const state = page.media.get(element);
          if (state?.video?.presentation) readPresentedFrame(state);
        }
        const resource = page.resources.get(element);
        if (!resource?.image) return null;
        const url = resource.url ?? element.src ?? "";
        const originClean = resource.originClean ?? (url.startsWith("data:") || originOf(url) === originOf(page.url));
        return { ...resource, originClean };
      },
      canvasColor(element) {
        if(!element.isConnected)return;
        if(page.dirty)styleAndLayout(true);
        return styleEngine.get(element)?.color;
      },
      canvasFont(element, value, offscreen) {
        if (offscreen) return parseCanvasFont(value,10,10);
        // A detached canvas uses the default font basis. Only root-relative
        // lengths need live document style. Keep escaped units conservative.
        if (!element.isConnected && !/rem|\\/i.test(value)) return parseCanvasFont(value,10,16);
        if (page.dirty) styleAndLayout(true);
        const style = element.isConnected ? styleEngine.get(element) : null;
        return parseCanvasFont(value, style?.fontSize ?? 10,
          styleEngine.get(page.document.documentElement)?.fontSize ?? 16, style?.fontWeight ?? 400);
      },
      canvasText(element, request) {
        if (page.dirty) {
          if (!element.isConnected) prepareFonts();
          else if (request.settings.direction === "inherit") styleAndLayout(true);
        }
        const style = { ...request.settings.parsedFont,
          direction: request.settings.direction === "inherit" ? styleEngine.get(element)?.direction ?? "ltr" : request.settings.direction };
        documentFonts.updateText([{ text: String(request.args[0]), style }]);
        return renderCanvasText({ ...request, style,
          settings: { ...request.settings, direction: style.direction } });
      },
      audio,
      mediaState,
      activeTextTrackCues(element) {
        const state = page.media.get(element);
        return !mediaError(element) && (!state?.showsPicture || Boolean(state.showingMedia));
      },
      mediaPlaybackQuality: element => readVideoQuality(page.media.get(element)?.videoQuality),
      requestVideoPreview: element => requestVideoPreview(page.media.get(element)),
      playMedia,
      pauseMedia,
      seekMedia(element, seconds) {
        // At HAVE_NOTHING the setter only changes the default start. In
        // particular, it must not start the decoder or override preload=none.
        if (mediaReadyState(element)) return seekMedia(element, seconds);
        if (element.ownerDocument === page.document) defaultPlaybackPositions.set(element, Math.max(0, seconds));
      },
      reselectMedia,
      queueMediaSelection,
      mediaInserted(element) {
        const selection = mediaSelections.get(element);
        if (selection && element.isConnected) selection.wasConnected = true;
      },
      resumeMediaSelection(element) {
        const selection = mediaSelections.get(element);
        if (selection?.suspended) queueMediaSelection(element);
        const state = selection?.state;
        if (state?.automatic && state.showsPicture && mediaElementMuted(element))
          hostQueueMicrotask(() => updateAutoVisibility(state));
      },
      attachMediaSrc,
      mediaReadyState,
      mediaNetworkState,
      mediaError,
      mediaBuffered,
      mediaSeekable,
      mediaCurrentSrc: element => currentMediaURLs.get(element) ?? "",
      mediaPlayed(element) {
        const state = page.media.get(element);
        return state ? playedRanges(state) : [];
      },
      mediaAppended,
      mediaDuration,
      lifecycle(name) {
        if (generation !== loadGeneration) return;
        // The images load waited for are in the frame shown at load.
        if (name === "load") {
          const pending=waitForGLWrites(page.document,0);
          if(pending){
            pending.then(()=>{
              if(generation!==loadGeneration||disposedRenderer)return;
              refresh();
              onLifecycle?.(name,generation);
              if (generation===loadGeneration) documentRefresh?.loaded();
            });
            return;
          }
          refresh();
        }
        onLifecycle?.(name, generation);
        if (name==="load" && generation===loadGeneration) documentRefresh?.loaded();
        // Parsing and the deferred scripts are done: changes from async
        // scripts and late images get frames, without waiting for load.
        if (name === "DOMContentLoaded") {
          page.loading = false;
          scheduleFrame();
        }
      },
      parserMediaBefore: parsedMedia.length || parserLazyFrames.size ? script=>{
        if (parserLazyFrames.size) startParsedFrames(script);
        return startParsedMedia(script);
      } : null,
      parserScriptsComplete() {
        if (generation !== loadGeneration) return;
        if (page.parserPreview) {
          // The shell can show a speculative preview of the pre-parsed
          // document while parser-blocking scripts are still outstanding.
          // Publish the parser's resulting frame, even if its tile is reused.
          page.parserPreview = false;
          page.parserReady = hostPerformance.now();
          page.needsPaint = true;
          scheduleFrame();
        }
        if (parsedMedia.length) startParsedMedia();
        for (const element of resourceElements.get('media'))mediaLoading.observe(element);
        if (parserLazyFrames.size) startParsedFrames();
        initialImages.get(page.document)?.connect(page.realm.reportPolicyViolation);
        initialImages.delete(page.document);
        for (const image of resourceElements.get('images')) {
          if (hasAutoSizes(image) && lazyImage(image)) page.autoSizedImages.add(image);
          if (deferredImages.has(image)) page.realm.observeLazy(image,resumeImage);
        }
        updateAutoImageWidths();
        const imageEvents = parserImageEvents;
        parserImageEvents = null;
        for (const {element,src,credentials,type} of imageEvents ?? []) {
          if (imageSource(element) === src && imageCrossOrigin(element) === credentials)
            dispatchImageEvent(element, type);
          if (generation !== loadGeneration) return;
        }
        for (const frame of frames.values()) {
          if (frame.parserSrcdoc && !frame.token && frame.element.isConnected) {
            frame.parserSrcdoc = false;
            void loadFrame(frame, frame.source);
          }
        }
        if (!page.linkSheets) return;
        // Parser scripts can register listeners even when a preload completed
        // during a blocking stylesheet. Preloads do not delay Window load.
        const pending = scriptLinkNotifications.get(page.document);
        if (pending) {
          scriptLinkNotifications.delete(page.document);
          for (const {link, url, response} of pending) {
            const notify = ok => hostSetTimeout(() => {
              if (generation !== loadGeneration || link.ownerDocument !== page.document || !link.isConnected ||
                  link.href !== url || link.getAttribute("as")?.toLowerCase() !== "script" ||
                  !link.getAttribute("rel")?.toLowerCase().split(/\s+/).includes("preload")) return;
              page.realm?.dispatch(link, new page.window.Event(ok ? "load" : "error"));
            }, 0);
            response.then(result => notify(result.ok), () => notify(false));
          }
        }
        parsedStyleDocuments.add(page.document);
        if(deferredObjects){deferredObjects=false;syncFrames();}
        currentStyleSheets();
      },
      async whenImagesLoaded() {
        await whenDocumentResourcesLoaded();
        // Dynamic eager images delay the document until their networking
        // tasks finish. A load handler can itself request another image.
        while (generation === loadGeneration && !disposedRenderer) {
          if (page.dirty) rebuildRenderTree('pending document images');
          const posters=mediaLoading.waiting();
          if (!imageLoadDelays.size&&!posters.length) break;
          await Promise.all([...posters,...Array.from(imageLoadDelays.values(),delay=>delay.promise)]);
        }
      },
      whenMediaLoaded: mediaSelections.whenLoaded,
      whenFramesLoaded:()=>whenChildFramesLoaded(generation),
      selectionChanged(){selectionVersion++;page.needsPaint=true;scheduleFrame();},
      afterTask() {},
      framePending: () => (page.loading || !!frameTimer) && (page.dirty || page.needsPaint),
      afterAnimationFrame() {
        if (!disposedRenderer && styleEngine.scrollStates.active) {
          if (page.dirty) rebuildRenderTree("scroll-state layout");
          snapshotScrollStates();
        }
        if (!disposedRenderer && !page.loading && focusMovePending) {
          focusMovePending = false;
          if (page.dirty) styleAndLayout(true);
          fixRenderedFocus(page.document, element => styleEngine.get(element), composedParentElement);
        }
        paintReadyFrame(true);
      },
      pickInput,
      pickSelect:selects.open,
      animate:cssAnimations.animate, getAnimations:cssAnimations.getAnimations, getRootAnimations:cssAnimations.getRootAnimations,
      svgAnimations:()=>resourceElements.get('svgAnimations'),
      svgGeometry,
      measureMotion(record,progress){
        const path=svgPaths.parse(CanvasKit,record.d);
        if(!path)return;
        try{
          record.length??=pathMetric(CanvasKit,path);
          if(!record.length)return [...record.points[0],0];
          return pathMetric(CanvasKit,path,record.length*progress,true);
        }finally{path.delete();}
      },
      invalidateSVG(target) {
        markRenderBranch(target);
        markStyleDirty(target);
        // SVG geometry can change without changing a single computed CSS
        // value. Rebuild the affected replaced element even in that case.
        styleLayoutPending=true;
        page.dirty=page.needsPaint=true;
        scheduleFrame(true);
      },
      layoutBounds(element) {
        if (page.dirty) {
          const revision = paintRevision;
          styleAndLayout(true);
          if (hiddenGeometry(element)) return null;
          rebuildRenderTree("script read layout geometry", true, revision);
        }
        const box = elementBox(page.renderTree, page.layout, element, true)?.box;
        return box ? { left: box.x, top: box.y, width: box.width, height: box.height, gridColumns:box.gridColumns, gridRows:box.gridRows, usedInsets:box.usedInsets } : null;
      },
      prepareResize() {
        if (page.dirty) rebuildRenderTree("resize observation", true);
        if (page.layout?.intrinsicBoxes || page.intrinsicTargets?.size) {
          const targets = page.intrinsicTargets ??= new Set();
          if (rememberIntrinsicSizes(page.renderTree, page.layout, targets, viewport)) {
            layoutEngine.invalidateIntrinsicSizes();
            if (page.layout.intrinsicBoxes) {
              page.dirty = page.resourceLayoutDirty = true;
              rebuildRenderTree("intrinsic size change", true);
              rememberIntrinsicSizes(page.renderTree, page.layout, targets, viewport);
            }
          }
        }
        snapshotScrollStates();
      },
      offsetDimensions(element, principalOnly = false, position = false) {
        if (element.ownerDocument !== page.document || !element.isConnected) return null;
        if (page.dirty) {
          const revision = paintRevision;
          styleAndLayout(true);
          if (hiddenGeometry(element, true)) return null;
          rebuildRenderTree("script read offset dimensions", true, revision);
        }
        // Include inline replaced elements' padding and borders. Layout boxes
        // precede transforms, sticky positioning and scrolling, unlike rects.
        const box = element===page.document.documentElement && page.layout.htmlBox ||
          elementClientBox(page.renderTree, page.layout, element)?.box;
        if (box) return position?untranslatedPosition(element,box.x,box.y):{width:box.width, height:box.height};
        // Non-replaced inline fragments have offsets but no ResizeObserver box.
        if (principalOnly) return null;
        let content = elementBounds(page.renderTree, page.layout, element);
        if(!content){
          const measured=measureDisclosure(element);
          if(measured)content=measuredElementRect(measured,element);
        }
        // A boxless subtree must not materialize its lazy styles just to return
        // zero. Inline text can span several fragments; contents has no box.
        if (!content || ["none", "contents"].includes(styleEngine.get(element)?.display)) return null;
        return position?untranslatedPosition(element,content.left,content.top):{width:content.width, height:content.height};
      },
      clientMetrics(element, metric) {
        if (element.ownerDocument !== page.document || !element.isConnected) return null;
        // The root's client dimensions follow the viewport. Its border offsets
        // need current computed style, but neither depends on descendant layout.
        if (element === page.document.documentElement) {
          if (metric === "width" || metric === "height") return { width: page.width, height: page.height };
          if (page.dirty) styleAndLayout(true);
          const style = styleEngine.get(element);
          if (!style || style.display === "none" || style.display === "contents") return null;
          return {top:style.borderWidths?.[0]??0,left:style.borderWidths?.[3]??0};
        }
        if (page.dirty) {
          const revision = paintRevision;
          styleAndLayout(true);
          // A display:contents element has no client box of its own. Leave
          // layout pending for a subsequent measurement of its children.
          if (hiddenGeometry(element, true)) return null;
          rebuildRenderTree("script read client geometry", true, revision);
        }
        let geometry = elementClientBox(page.renderTree,page.layout,element);
        if(!geometry){
          const measured=measureDisclosure(element);
          if(measured)geometry=elementClientBox(measured.tree,measured.layout,element);
        }
        if (!geometry) return null;
        // The body layout root is retained even when hidden. It must not give
        // its descendants client boxes; siblings appended to HTML stay valid.
        const rootStyle = styleEngine.get(page.document.documentElement);
        if (rootStyle?.display === "none"
          || page.renderTree.root?.style?.display === "none" && page.document.body?.contains(element)) return null;
        const {node,box} = geometry;
        // BODY's retained root box is not a non-replaced inline client box.
        // Positioning, floating and a flex/grid parent blockify that inline.
        if (node.type === "root" && node.style?.display === "inline"
          && !["absolute","fixed"].includes(node.style.position)
          && (!node.style.float || node.style.float === "none")
          && !["flex","inline-flex","grid","inline-grid"].includes(rootStyle?.display)) return null;
        // A table's principal CSSOM box is its wrapper, outside the grid's
        // border. Preserve that box rather than subtracting the grid border.
        const border = ["table","inline-table"].includes(node.type) ? [0,0,0,0] : box.style?.borderWidths??[0,0,0,0];
        return {width:Math.max(0,box.width-border[1]-border[3]),height:Math.max(0,box.height-border[0]-border[2]),
          top:border[0],left:border[3]};
      },
      boundsOf(element,measureHidden=false,fragments=false) {
        if (!element.isConnected) return null;
        if (page.dirty) {
          // A display:none subtree has no CSS boxes. Resolve style first so
          // measuring hidden content does not force unrelated page layout.
          // Keep dirty/layout-pending state: a later visible read must flush.
          const revision = paintRevision;
          styleAndLayout(true);
          if (hiddenGeometry(element)) return null;
          rebuildRenderTree("script read geometry", true, revision);
        }
        const visible=viewportBounds(element,fragments);
        if(visible||!measureHidden)return visible;
        const measured=measureDisclosure(element);
        if(!measured)return null;
        const rect=measuredElementRect(measured,element);
        if(!rect||styleEngine.get(element)?.display==='contents')return null;
        const shift=scrollShift(element);
        return {...rect,left:rect.left-viewport.x-shift.x,top:rect.top-viewport.y-shift.y};
      },
      intersectionVisible(element, rectangle) {
        if (page.dirty) rebuildRenderTree('intersection visibility');
        refreshPaintResources();
        return ancestorVisibility(rectangle) && intersectionVisibility(page.renderTree,page.displayList,element,rectangle,viewport);
      },
      mouseLayer(target,x,y) {
        if (page.dirty) rebuildRenderTree('mouse layer coordinate',true);
        // Legacy layerX/Y are relative to the enclosing painting layer's
        // border edge. An unpositioned child shares the containing layer.
        for(let node=target;node;node=composedParentElement(node)){
          if(node.nodeType!==1)continue;
          const style=styleEngine.get(node);
          if(!style || (style.position==='static' && style.opacity===1 &&
              (!style.transform || style.transform==='none') && (!style.filter || style.filter==='none')))continue;
          const box=viewportBounds(node);
          if(box)return {x:x-box.left,y:y-box.top};
        }
        return null;
      },
      mouseOffset(target, x, y) {
        if (page.dirty) rebuildRenderTree("script read mouse offset");
        const element = target?.nodeType === 1 ? target : composedParentElement(target);
        const geometry=element && elementBox(page.renderTree,page.layout,element);
        const hit=geometry && localBoxHit(page.displayList, geometry.node.id);
        const rect = element && viewportBounds(element);
        if (!rect) return null;
        if(hit?.transform){const p=inverseTransformPoint(hit.transform,x+(hit.fixed?0:viewport.x),y+(hit.fixed?0:viewport.y));x=p.x;y=p.y;rect.left=hit.localRect.x;rect.top=hit.localRect.y;}
        // Offset coordinates are in the target's untransformed padding box.
        const borders = styleEngine.get(element)?.borderWidths ?? [0, 0, 0, 0];
        return { x: x - rect.left - borders[3], y: y - rect.top - borders[0] };
      },
      viewport: (readScroll=false) => {
        // A scroll offset read ends the anchoring suppression window.
        // At the origin anchoring cannot move the viewport.
        if(readScroll&&page.dirty&&(viewport.x||viewport.y||snapContainers?.has(page.document.documentElement)))
          rebuildRenderTree('script read viewport scroll',true);
        return {
          width: page.width, height: page.height, scrollX: viewport.x, scrollY: viewport.y,
          devicePixelRatio: page.deviceScaleFactor, pageScale: page.pageScale, mobile,
          screenX:page.screenX ?? 0, screenY:page.screenY ?? 0,
        };
      },
      scrollTo(x, y, options) {
        if (page.dirty) rebuildRenderTree("script scrolled");
        if (scriptViewportTo(x, y, options)) requestScriptScrollPaint();
      },
      elementScroll(element, request) {
        const offsetOnly = request === "offset";
        // Layout can clamp an existing offset. An unscrolled element already
        // has zero offsets, regardless of the size of its scrollable content.
        if (offsetOnly && !page.elementScroll.has(element) && !page.suspendedScroll?.has(element) &&
            !(page.dirty && (snapContainers || styleEngine.get(element)?.scroll?.['scroll-snap-type']))) return null;
        if (page.dirty) rebuildRenderTree("script read geometry", true);
        if (!offsetOnly && element===page.document.documentElement) {
          return {scrollWidth:Math.max(page.width,viewport.contentWidth),scrollHeight:Math.max(page.height,viewport.contentHeight)};
        }
        return offsetOnly ? page.elementScroll.get(element) : scrollerGeometry(element, request === "size");
      },
      focusableScroller(node) {
        if(page.dirty)rebuildRenderTree("focus scroll geometry",true);
        return focusableScroller(node);
      },
      pointerCapture:pointers.capture,
      rangeRects(range) {
        if(page.dirty)rebuildRenderTree('range geometry');
        refreshStickyScroll();
        return rangeRects(range,node=>styleEngine.get(node)?.display==='contents'?null:viewportBounds(node),
          (node,start,end,rects)=>{
            const parent=node.parentElement;
            if(parent?.namespaceURI!=='http://www.w3.org/2000/svg')
              return textRects(page,viewport,CanvasKit,makeParagraph,node,start,end,rects);
            const cells=svgGeometry(parent,'textRange',{node,index:start,count:end-start});
            if(!cells.length)return;
            const [a,b,c,d,e,f]=svgGeometry(parent,'getScreenCTM');
            const matrix={a,b,c,d,e,f};
            for(const [x,y,width,height] of cells){
              const rect=transformRect(matrix,{x,y,width,height});
              rects.push({left:rect.x,top:rect.y,width:rect.width,height:rect.height});
            }
          });
      },
      inputRangeRects(element,start,end) {
        if(page.dirty)rebuildRenderTree('input range');
        if(element.type==='password'){
          const value=editorValue(element);
          start=[...value.slice(0,start)].length;
          end=[...value.slice(0,end)].length;
        }
        const result=[];
        const hits=page.displayList?.hits??[];
        const hidden=page.displayList?.hiddenValueRuns;
        for(const hit of hidden?hits.concat(hidden):hits) {
          if(!hit.textRun)continue;
          const node=page.renderTree.nodesById.get(hit.nodeId);
          if((inputOwner.get(node?.domNode)??node?.domNode)!==element)continue;
          const base=node.valueStart??0;
          textRects(page,viewport,CanvasKit,makeParagraph,{data:node.text},start-base,end-base,result,[hit]);
          if(start===end&&result.length)break;
        }
        return result;
      },
      caretAt(x,y) {
        if(page.dirty)rebuildRenderTree('caret position');
        if(!(x>=0 && y>=0 && x<page.width && y<page.height)||!page.displayList)return null;
        const target=elementAtPoint(page.renderTree,page.displayList,x,y,viewport,svgHits)??page.document.documentElement;
        if(!target)return null;
        if(isTextInput(target))return {node:target,offset:inputPositionAtPoint(target,x,y),control:true};
        if((target.localName==='audio'||target.localName==='video') && target.controls && target.parentNode)
          return {node:target.parentNode,offset:Array.prototype.indexOf.call(target.parentNode.childNodes,target)};
        const point=documentTextPoint(x,y,target,true);
        return point??{node:target,offset:0};
      },
      elementAt(x, y) {
        if (page.dirty) rebuildRenderTree("script read geometry");
        if (!(x >= 0 && y >= 0 && x < page.width && y < page.height) || !page.displayList) return null;
        return retargetShadowNode(elementAtPoint(page.renderTree, page.displayList, x, y, viewport, svgHits), page.document) ?? page.document.documentElement;
      },
      elementsAt(x, y) {
        if (page.dirty) rebuildRenderTree("script read geometry");
        if (!(x >= 0 && y >= 0 && x < page.width && y < page.height) || !page.displayList) return [];
        const elements = [...new Set(elementsAtPoint(page.renderTree, page.displayList, x, y, viewport, svgHits)
          .map(element => retargetShadowNode(element, page.document)))];
        const root = page.document.documentElement;
        if (root && elements.at(-1) !== root) elements.push(root);
        return elements;
      },
      setElementScroll(element, x, y, options) {
        // Clamping cannot move an unscrolled element away from the origin.
        if (x === 0 && y === 0 && !page.elementScroll.has(element) && !page.suspendedScroll?.has(element) && !snapContainers) return;
        if (page.dirty) rebuildRenderTree("script scrolled");
        setElementScroll(element, x, y, null, options);
      },
      scrollIntoView(element, options) {
        if (page.dirty) rebuildRenderTree("script scrolled");
        revealElement(element, options);
      },
      prepareStyleRead,
      firstTextLine(element) {
        if (!styleEngine.hasTextPseudoRules()) return;
        const normal = styleEngine.get(element)?.textTransform;
        const line = styleEngine.getResolvedPseudo(element, "first-line")?.textTransform ?? normal;
        const letter = styleEngine.getResolvedPseudo(element, "first-letter")?.textTransform ?? normal;
        if (line === normal && letter === normal) return;
        for (const fragment of page.layout?.fragments ?? []) {
          const runs = fragment.runs.filter(run => {
            const node = page.renderTree.nodesById.get(run.nodeId)?.domNode;
            return run.text && node?.nodeType === 3 && element.contains(node);
          });
          if (runs.length) return {line, letter, normal, runs: runs.map(run => ({
            node: page.renderTree.nodesById.get(run.nodeId).domNode, text: run.text,
          }))};
        }
      },
      cssUnit(element,unit) {
        if (page.dirty) styleAndLayout(true);
        return styleEngine.unitSize(element,unit);
      },
      computedStyle(element, needsLayout = true, pseudo = null) {
        if (!element) return null;
        if (page.dirty) {
          const revision = paintRevision;
          styleAndLayout(true);
          if (needsLayout && !hiddenGeometry(element)) rebuildRenderTree("getComputedStyle", true, revision);
        }
        const style = pseudo ? styleEngine.getResolvedPseudo(element,pseudo) : styleEngine.get(element);
        if (!pseudo && needsLayout && style && [style.padding, style.margin].some(box => box.some(value => typeof value === "object")) && !hiddenGeometry(element)) {
          const box = firstStyleBox(element);
          if (box) {
            // Retained boxes can survive a style-only update, so require
            // both identities before reusing the resolved declaration.
            const cached = usedEdgeStyles.get(box);
            if (cached?.source === style) return cached.value;
            const value = Object.freeze({...style, padding:box.style.padding, margin:box.style.margin});
            usedEdgeStyles.set(box, {source:style, value});
            return value;
          }
        }
        return style;
      },
      layoutVersion() {
        if (page.dirty) rebuildRenderTree("intersection observer", true);
        return page.layoutVersion;
      },
      customProperties(element, updateStyle = true, pseudo = null) {
        if (!element) return null;
        if (updateStyle && page.dirty) styleAndLayout(true);
        return pseudo?styleEngine.customPropertiesOfPseudo(element,pseudo):styleEngine.customPropertiesOf(element);
      },
      registeredProperty(name) {
        return styleEngine.registeredProperty(name);
      },
      propertyRegistryChanged() {
        styleChanges.full = 'custom property registration';
        page.dirty = true;
        scheduleFrame(true);
      },
      navigate: (url, options) => navigateTo(String(url),null,options),
      performNavigation(url,history) {
        ++formSubmissionSequence;
        if (frameWindow) requestNavigation(url,null,null,null,history);
        else requestNavigation(url,null,null);
      },
      scrollToFragment(url,restore) { scrollToFragment(url,restore,true);refresh(); },
      activateLink,
      submitForm,
      needsScriptTask(url, element) {
        // Fresh transfers return through a separate controller IPC message.
        // Either a local URL or an existing preload may settle immediately.
        return /^(?:blob|data):/i.test(url) || page.preloadedScripts.has(classicPreloadKey(url, element));
      },
      takeModulePreload(url,options) {
        const key=modulePreloadKey(url,resourceChecks(options?.element,true,options));
        const pending=page.preloadedScripts.get(key);
        if(pending)page.preloadedScripts.delete(key);
        return pending;
      },
      async fetchScript(url, acceptPrepared = false, moduleScript = false, workerRequest = null, classicElement = null, module = moduleScript, importer=null, options=null) {
        const verification=resourceChecks(classicElement,module,options);
        function checkLocalIntegrity(bytes){
          if(verification&&!matchesIntegrity(bytes,verification.integrity))throw new TypeError('Subresource integrity check failed');
          return bytes;
        }
        function checkModuleMime(value){
          const mime=value?.split(';',1)[0].trim().toLowerCase()??'';
          if(!acceptsModuleType(null,mime))throw new TypeError('Unsupported module MIME type: '+mime);
        }
        // Blob URLs live in this document's registry. Host fetch only accepts
        // http(s) and s3, and a MediaSource URL has no script bytes.
        if (/^blob:/i.test(url)) {
          const stored = workerRequest ? workerRequest.lookupBlob(url) : page.realm?.blobEntry?.(url);
          if (stored?.kind !== "blob") throw new TypeError("Failed to fetch");
          if(module&&/^application\/wasm(?:\s*;|$)/i.test(stored.blob.type))
            return {wasmBytes:await stored.blob.arrayBuffer(),url};
          if(module)checkModuleMime(stored.blob.type);
          const source=new (engineGlobal("TextDecoder"))().decode(checkLocalIntegrity(await stored.blob.arrayBuffer()));
          return workerRequest?{source,url,contentType:stored.blob.type}:source;
        }
        if (/^data:/i.test(url)) {
          const response = await engineGlobal("fetch")(url);
          if (!response.ok) throw new Error(`script ${url} failed with HTTP ${response.status}`);
          if(module&&/^application\/wasm(?:\s*;|$)/i.test(response.headers.get('content-type')))
            return {wasmBytes:await response.arrayBuffer(),url};
          if(module)checkModuleMime(response.headers.get('content-type'));
          const source=verification?.integrity?new (engineGlobal("TextDecoder"))().decode(checkLocalIntegrity(await response.arrayBuffer())):await response.text();
          return workerRequest?{source,url:response.url||url,contentType:response.headers.get('content-type')??'',referrerPolicy:response.referrerPolicy}:source;
        }
        const acceptsPrepared = acceptPrepared && page.scripting === "ses";
        const key = module ? modulePreloadKey(url,verification) : classicElement ? classicPreloadKey(url, classicElement) : url;
        // A worker owns its script requests. Do not consume a page preload:
        // terminating one worker must not abort another owner's transfer.
        const preloaded = workerRequest ? null : page.preloadedScripts.get(key);
        if (preloaded) page.preloadedScripts.delete(key);
        const request = workerRequest
          ? rawFetchResource(url, "script", false, false, ownWindow.origin()==='null'||workerRequest.opaqueOrigin===true, null, workerRequest.denyLocalFile===true,
              {referrer:workerRequest.referrer ?? requestSource(), referrerPolicy:workerRequest.referrerPolicy || policyFor(),
               workerEntry:workerRequest.workerEntry,upgradeInsecure:workerRequest.upgradeInsecure??upgradeInsecure()})
          : preloaded ?? fetchResource(url, "script", acceptsPrepared, moduleScript, null, false, false, "script", options?.referrerPolicy||policyFor(classicElement), page.transient, importer, verification);
        const signal = workerRequest?.signal;
        const abort = () => request.abort?.(signal.reason);
        if (signal) { signal.addEventListener('abort', abort, {once:true}); if (signal.aborted) abort(); }
        let response;
        try { response = await request; }
        finally { signal?.removeEventListener('abort', abort); }
        if (!response.ok) throw new Error(`script ${url} failed with HTTP ${response.status}`);
        // A JSON import sharing this URL still decodes the original bytes.
        if(module&&/^application\/wasm(?:\s*;|$)/i.test(response.contentType))
          return {wasmBytes:response.body,url:response.url||url};
        if (module)checkModuleMime(response.contentType);
        if (moduleScript && response.preparedModule) return {preparedModule:response.preparedModule};
        if (acceptsPrepared && response.prepared) return {result:response.prepared};
        const source=new (engineGlobal("TextDecoder"))().decode(response.body);
        return workerRequest?{source,url:response.url||url,referrerPolicy:response.referrerPolicy,
          contentPolicies:response.contentPolicies,reportPolicies:response.reportPolicies,
          contentType:response.contentType,isolation:response.isolation,resourceTiming:response.resourceTiming}:source;
      },
      reportError,
      consoleMessage,
      announce(node,text,priority){
        if(!onAnnouncement||!node.isConnected||(node.ownerDocument??node)!==page.document)return;
        if(page.dirty)styleAndLayout(true);
        const event=announcementFor(node,text,priority,el=>styleEngine.get(el));
        if(event)onAnnouncement(event);
      },
      userAgent: () => page.userAgent,
      initScripts: () => page.initScripts ?? [],
      rewriteScript: rewriteScript ? (source, options) => {
        const prepared = options?.type === "module" ? preparedModules?.consume(source, options.mode) : null;
        return prepared ?? rewriteScript(source, options);
      } : null,
      // DocumentCookies uses a single unpartitioned jar. Query access
      // without enumerating cookies or changing permissions.
      hasCookieAccess: () => !page.credentialless && ownWindow.origin() !== "null" && ownWindow.top().origin() !== "null",
      cookieStoreUrl:()=>ownWindow.origin()==='null'?null:storeUrl,
      writeStoreCookie(assignment) {
        if (ownWindow.origin() === 'null') throw new DOMException('Opaque documents cannot access cookies','SecurityError');
        return documentCookies.setConfirmed(storeUrl, assignment);
      },
      observeStoreCookies(notify) {
        const current = () => ownWindow.origin() === "null" ? null : storeUrl;
        return documentCookies.observe(current, (changed, deleted, url) =>
          notify(changed, deleted, () => current() === url));
      },
      cookieStoreRecords() {
        if (ownWindow.origin() === 'null') throw new DOMException('Opaque documents cannot access cookies','SecurityError');
        return documentCookies.records(storeUrl);
      },
      documentCookie: () => {
        if(ownWindow.origin()==='null')throw new DOMException('Opaque documents cannot access cookies','SecurityError');
        return documentCookies.get(cookieUrl());
      },
      setDocumentCookie(value) {
        if(ownWindow.origin()==='null')throw new DOMException('Opaque documents cannot access cookies','SecurityError');
        documentCookies.set(cookieUrl(), value);
      },
      dialog,syncTransport:syncFetch,acceptCookies,
      execCommand,
      queryCommand:(command, query) => queryEditCommand(page.document, command, query),
      copyEnabled: () => Date.now() <= clipboardActivationUntil,
      clipboardRead,
      clipboardWrite,
      webSockets,
      pageFetch(request, onUpload = null) {
        const generation = loadGeneration;
        const networkPending = pageFetch(request, onUpload);
        const result = networkPending.then((response) => {
          if (generation === loadGeneration) acceptCookies(response);
          return response;
        });
        result.abort = (reason) => networkPending.abort?.(reason);
        result.finished = networkPending.finished;
        return result;
      },
    };
  }

  /**
   * Form submission (HTML §4.10.21.3): GET puts the entries in the action's
   * query; POST sends them as the body, encoded per the form's enctype, and
   * the controller navigates with that request.
   */
  function submitForm(form, submitter = null) {
    // The sandboxed forms browsing context flag (HTML §4.10.21.3 step 4).
    if (sandboxFlags() && !sandboxFlags().has("allow-forms")) return;
    const attribute=(node,name)=>node?.getAttributeNS(null,name);
    const behavior=submitBehaviorOf(submitter);
    const override=(property,name)=>behavior ? behavior[property] || attribute(form,name.replace(/^form/,''))
      : attribute(submitter,name) ?? attribute(form,name.replace(/^form/,''));
    // A dialog submission has no entry-list/formdata step and no navigation.
    // Read the live behavior record, never author-shadowable public getters.
    if ((override('formMethod','formmethod') ?? 'get').toLowerCase()==='dialog') {
      if (!form.isConnected) return;
      for(let dialog=form.parentElement;dialog;dialog=dialog.parentElement)
        if(dialog.namespaceURI==='http://www.w3.org/1999/xhtml'&&dialog.localName==='dialog') {
          const value=behavior ? behavior.value : submitter?.value;
          if(page.realm)page.realm.closeFormDialog(dialog,value);
          else dialog.close(value);
          break;
        }
      return;
    }
    const generation=loadGeneration, precedingNavigation=formSubmissionSequence;
    const charset=(form.getAttributeNS(null,'accept-charset')??'').split(/[\t\n\f\r ]+/).filter(Boolean).map(outputEncoding).find(Boolean)
      ??outputEncoding(documentEncoding(page.document))??'utf-8';
    const encodingName=charset==='utf-8'?'UTF-8':charset;
    const entries = page.realm ? page.realm.formEntries(form, submitter,encodingName) : constructFormEntries(form,submitter,{File:engineGlobal("File"),encoding:encodingName});
    // A formdata listener may navigate or detach the form, and recursive
    // entry construction returns null instead of submitting a partial list.
    if(entries===null||generation!==loadGeneration||precedingNavigation!==formSubmissionSequence||!form.isConnected)return;
    const submission=++formSubmissionSequence;
    const method = (override('formMethod','formmethod') ?? 'get').toLowerCase();
    const action = override('formAction','formaction') ?? page.url;
    const url = parseDocumentURL(action || page.url, form.baseURI || page.url, documentEncoding(page.document));
    if(upgradeInsecure())upgradeInsecureURL(url);
    let target=override('formTarget','formtarget')??'';
    if(target==='')for(const base of page.document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml','base')){
      // The first target attribute wins even when its value is empty; href
      // and target can come from different base elements (HTML §4.2.3).
      const value=attribute(base,'target');
      if(value!==null){target=value;break;}
    }
    const deliver=(post=null)=>{
      if(generation!==loadGeneration||submission!==formSubmissionSequence||!form.isConnected)return;
      const frame=namedFrame(target);
      if(frame){void loadFrame(frame,url.href,{post,policy:policyFor(form)});return;}
      const source=submitter??form;
      if(post){
        if(!page.realm?.requestNavigation(url.href,{source,postEntries:entries}))
          requestNavigation(url.href,null,null,post);
      } else navigateTo(url.href,null,{source});
    };
    if (method === "post") {
      const enctype = (override('formEnctype','formenctype') ?? '').toLowerCase();
      const result=encodeFormBody(entries,enctype,charset);
      if(result instanceof Promise)result.then(post=>{
        deliver(post);
      },error=>engineGlobal("console").error('Form body encoding failed:',error));
      else deliver(result);
      return;
    }
    // Missing and invalid method values use GET (HTML form method state).
    // GET replaces the query with the encoded form data. Even an empty
    // entry list creates an empty (non-null) query in the destination URL.
    url.search = '?' + formUrlEncode(formStringPairs(entries),charset);
    deliver();
  }

  function formStringPairs(entries) {
    const normalize=text=>text.replace(/\r\n|\r|\n/g,"\r\n");
    return entries.map(([name,value])=>[normalize(name),normalize(typeof value==='string'?value:formFileName(value))]);
  }

  /** Native BodyInit retains selected File bytes; string encodings use names. */
  function encodeFormBody(entries, enctype, charset='utf-8') {
    const encoder = new (engineGlobal("TextEncoder"))();
    if (enctype === "multipart/form-data") {
      if(charset!=='utf-8')return legacyMultipart(entries,charset);
      const data=new NativeFormBody();for(const [name,value] of entries)appendFormBody.call(data,name,value);
      const response=new NativeFormResponse(data),contentType=response.headers.get('content-type');
      return response.arrayBuffer().then(buffer=>({method:'POST',body:new Uint8Array(buffer),contentType}));
    }
    const pairs=formStringPairs(entries);
    if (enctype === "text/plain") {
      const body = pairs.map(([name,value])=>`${name}=${value}\r\n`).join("");
      return { method: "POST", body: encodeLegacy(body,charset), contentType: "text/plain" };
    }
    return { method: "POST", body: encoder.encode(formUrlEncode(pairs,charset)), contentType: "application/x-www-form-urlencoded" };
  }

  // Hidden subtree geometry is known after style resolution; no layout is
  // needed, including when an ancestor (rather than the queried node) hides it.
  // Like content-visibility:hidden, collapsed disclosure content still
  // answers explicit CSSOM reads. Resolve only the requested chain and keep
  // this layout out of painting, hit testing, scrolling and observations.
  function measureDisclosure(element) {
    let chain;
    for(let child=element,parent;child&&(parent=composedParentElement(child));child=parent){
      if(!hidesDetailsContent(parent,child))continue;
      if(!chain&&disclosureMeasure?.nearest===parent&&disclosureMeasure.live===page.layout)
        return disclosureMeasure;
      (chain??=new Set()).add(parent);
    }
    if(!chain||hiddenGeometry(element))return null;
    const tree=new RenderTreeBuilder().build(page.document,styleEngine,page.resources,{measureDetails:chain});
    const layout=new LayoutEngine({measureText,fontMetrics,inkMetrics}).layout(tree,{
      html:htmlMetrics,measureText,fontMetrics,width:page.width,viewportHeight:page.height,x:0,y:0,
    });
    return disclosureMeasure={nearest:chain.values().next().value,live:page.layout,tree,layout};
  }

  function measuredElementRect({tree,layout},element) {
    const box=elementBox(tree,layout,element,true)?.box;
    return box?{left:box.x,top:box.y,width:box.width,height:box.height}:elementBounds(tree,layout,element);
  }

  function hiddenGeometry(element, needsClientBox = false) {
    if (!element?.isConnected) return true;
    // The outer boundary is styled eagerly, but its descendants are lazy.
    // Looking up the child first would resolve that whole hidden style chain
    // merely to return an empty rectangle. Explicit CSSOM reads still resolve
    // the requested child's style through the normal getComputedStyle path.
    const ancestors = [];
    for (let node = element; node?.nodeType === 1; node = composedParentElement(node)) ancestors.push(node);
    for (let index = ancestors.length - 1; index >= 0; index--) {
      const display = styleEngine.get(ancestors[index])?.display;
      if (display === "none" || (needsClientBox && index === 0 && display === "contents")) return true;
    }
    return false;
  }

  function svgHits(render,hit,x,y,results) {
    if(!hit.fixed){x+=viewport.x;y+=viewport.y;}
    let rect=hit.rect;
    if(hit.transform&&hit.localRect){
      ({x,y}=inverseTransformPoint(hit.transform,x,y));
      rect=hit.localRect;
    }
    return svgElementsAt(CanvasKit,svgPaths,render.svg,styleEngine,rect,x,y,results,svgText);
  }

  function svgGeometry(element,method,options) {
    if(page.dirty)rebuildRenderTree('SVG geometry query',true);
    let root=element;
    while(root.ownerSVGElement)root=root.ownerSVGElement;
    const entry=elementClientBox(page.renderTree,page.layout,root);
    const svg=entry?.node.svg;
    if(method==='isPointInStroke'||method==='isPointInFill'||method==='getTotalLength'||method==='getPointAtLength')
      return svgShapeQuery(CanvasKit,svgPaths,svg,styleEngine,element,method,options,entry?.box);
    if(method==='getBBox')return svgLocalBounds(CanvasKit,svgPaths,svg,styleEngine,element,options,svgText);
    if(method!=='getCTM'&&method!=='getScreenCTM')return svgTextQuery(CanvasKit,svg,element,method,options??{},svgText);
    if(!svg)return null;
    const hit=localBoxHit(page.displayList,entry.node.id);
    const rect=hit?.localRect??entry.box;
    const matrix=svgCoordinateMatrix(svg,element,rect);
    if(method==='getCTM')return matrix;
    const [a,b,c,d,e,f]=matrix,local={a,b,c,d,e:e+rect.x,f:f+rect.y};
    const m=hit?.transform?multiplyTransform(hit.transform,local):local;
    const shift=hit?.transform?{x:0,y:0}:scrollShift(root);
    return [m.a,m.b,m.c,m.d,m.e-shift.x-(hit?.fixed?0:viewport.x),m.f-shift.y-(hit?.fixed?0:viewport.y)];
  }

  function svgViewportBounds(element) {
    let root = element.ownerSVGElement;
    if (!root) return null;
    while (root.ownerSVGElement) root = root.ownerSVGElement;
    const entry = elementClientBox(page.renderTree, page.layout, root);
    const svg = entry?.node.svg;
    const shape = svg && svgShapeGeometry(svg, element);
    if (!shape?.d) return null;
    const path = svgPaths.parse(CanvasKit, shape.d);
    if (!path) return null;
    try {
      const [left, top, right, bottom] = path.computeTightBounds();
      const hit = localBoxHit(page.displayList, entry.node.id);
      const rect = hit?.localRect ?? entry.box;
      const view = viewportMatrix(svg.viewBox, rect.width, rect.height, svg.preserveAspectRatio);
      const [a,b,c,d,e,f] = multiplySvgMatrix(view, shape.matrix);
      const local = {a,b,c,d,e:e + rect.x,f:f + rect.y};
      const matrix = hit?.transform ? multiplyTransform(hit.transform, local) : local;
      const bounds = transformRect(matrix, {x:left, y:top, width:right-left, height:bottom-top});
      const shift = hit?.transform ? {x:0,y:0} : scrollShift(root);
      return {left:bounds.x - shift.x - (hit?.fixed ? 0 : viewport.x),
        top:bounds.y - shift.y - (hit?.fixed ? 0 : viewport.y), width:bounds.width, height:bounds.height};
    } finally { path.delete(); }
  }

  /** The border box of an element's layout box in viewport coordinates. */
  function viewportBounds(element,fragments=false) {
    if (element===page.document.documentElement && page.layout.htmlBox) {
      const box=page.layout.htmlBox;
      return {left:box.x-viewport.x,top:box.y-viewport.y,width:box.width,height:box.height};
    }
    refreshStickyScroll();
    const geometry = elementBox(page.renderTree, page.layout, element, true);
    const box = geometry?.box;
    if (box && !page.hasSticky && !viewport.x && !viewport.y && !page.elementScroll.size) {
      let cached = transformsByLayout.get(page.layout);
      if (cached?.tree !== page.renderTree) {
        cached = { tree: page.renderTree, matrices: treePaintFeatures(page.renderTree).transformed
          ? unscrolledBoxTransforms(page.renderTree, page.layout) : null };
        transformsByLayout.set(page.layout, cached);
      }
      const matrix = cached.matrices?.get(geometry.node.id);
      const rect = matrix ? transformRect(matrix, box) : box;
      return {left:rect.x,top:rect.y,width:rect.width,height:rect.height};
    }
    if(!box){
      const pieces=inlineClientFragments(page.renderTree,page.layout,element,fragments===true);
      if(pieces?.length){
        const painted=localBoxHit(page.displayList,pieces[0].nodeId);
        const matrix=painted?.transform;
        const shift=matrix||!page.elementScroll.size?null:scrollShift(element);
        const scrollX=(painted?.fixed?0:viewport.x)+(shift?.x??0);
        const scrollY=(painted?.fixed?0:viewport.y)+(shift?.y??0);
        const list=fragments===true?[]:null;
        let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
        for(const piece of pieces){
          const rect=matrix?transformRect(matrix,piece):piece;
          const x=rect.x-scrollX,y=rect.y-scrollY;
          if(list)list.push({left:x,top:y,width:rect.width,height:rect.height});
          else{
            left=Math.min(left,x);top=Math.min(top,y);
            right=Math.max(right,x+rect.width);bottom=Math.max(bottom,y+rect.height);
          }
        }
        return list??{left,top,width:right-left,height:bottom-top};
      }
    }
    const hit=geometry && localBoxHit(page.displayList, geometry.node.id);
    // Paint already resolved scroll containers and fixed containing blocks.
    // A captured fixed descendant scrolls with its containing block even
    // when the ancestor has no actual transform matrix.
    if (hit) {
      const r = hit.rect;
      return {left:r.x-(hit.fixed?0:viewport.x), top:r.y-(hit.fixed?0:viewport.y), width:r.width, height:r.height};
    }
    if (!box && element.namespaceURI === "http://www.w3.org/2000/svg") {
      const shapeBounds = svgViewportBounds(element);
      if (shapeBounds) return shapeBounds;
    }
    const content = box ? null : elementBounds(page.renderTree, page.layout, element);
    if (!box && (!content || styleEngine.get(element)?.display === "contents")) return null;
    let fixed = false;
    for (let ancestor = element; ancestor && ancestor.nodeType === 1; ancestor = composedParentElement(ancestor)) {
      if (styleEngine.get(ancestor)?.position === "fixed") { fixed = true; break; }
    }
    // Scroll containers around it move it too.
    const shift = scrollShift(element);
    const scrollX = (fixed ? 0 : viewport.x) + shift.x;
    const scrollY = (fixed ? 0 : viewport.y) + shift.y;
    if (box) return { left: box.x - scrollX, top: box.y - scrollY, width: box.width, height: box.height };
    return { left: content.left - scrollX, top: content.top - scrollY, width: content.width, height: content.height };
  }

  /**
   * Navigation a page starts (a link, location.href = ...). A fragment of
   * the current document is navigated to at once, as HTML specifies, so the
   * page's own click and popstate handlers already see the new location;
   * the controller then only records the history entry (with the scroll
   * position being left). Anything else goes to the controller.
   */
  function namedFrame(name){
    if(!name||['_self','_parent','_top','_blank'].includes(name.toLowerCase()))return null;
    // Resolve freshly inserted frames without forcing layout. A child can
    // change its browsing context name independently of its name attribute.
    for(const element of page.document.querySelectorAll('iframe,frame,object,embed')){
      if(embeddedElement(element)&&!frames.has(element))continue;
      const frame=frames.get(element),attr=element.getAttribute('name');
      const current=frame&&frame.nameAttribute===attr?frame.window.name():attr;
      if(current===name)return frame??ensureFrame(element);
    }
    return null;
  }

  function linkURL(anchor){
    const href=linkHref(anchor);
    if(href===null)return null;
    try{return parseDocumentURL(href,anchor.baseURI||page.url,documentEncoding(page.document)).href}
    catch{return null}
  }

  // Ordinary top-level navigations only inherit the initiating host's
  // opt-in. Form submissions and nested navigations also upgrade off-site.
  function upgradedNavigation(url){
    if(!upgradeInsecure()||!/^http:/i.test(url))return url;
    const target=new URL(url);
    if(frameWindow||target.hostname===new URL(requestSource()).hostname)upgradeInsecureURL(target);
    return target.href;
  }
  function openAuxiliary(request,source=null){
    const flags=sandboxFlags();
    if(!contextChannel||ownWindow.origin()==='null'||flags&&!flags.has('allow-popups')||
       page.scripting!=='ses'&&!(source&&page.scripting==='off'))return null;
    let resource;
    if(request.url.startsWith('blob:')){
      // Capture the creator's URL entry before a synchronous revoke.
      const entry=page.realm?.blobEntry?.(request.url.split('#')[0]);
      if(entry?.kind!=='blob')return null;
      resource=readBlobResource(entry.blob);
    }
    return contextChannel.open(ownWindow,{...request,url:upgradedNavigation(request.url),noopener:page.credentialless||request.noopener,
      referrerPolicy:policyFor(source)},{resource})?.handle??null;
  }

  function followLinkInFrame(anchor,href){
    if(anchor.hasAttribute('download'))return false;
    const name=linkTarget(anchor);
    if(!name||/^_(?:self|top|parent)$/i.test(name))return false;
    const frame=namedFrame(name);
    const rel=(anchor.getAttribute('rel')||'').toLowerCase().split(/[\t\n\f\r ]+/);
    const noreferrer=rel.includes('noreferrer');
    if(!frame){
      if(!contextChannel?.tabbed?.()||page.scripting==='host'||ownWindow.origin()==='null'||
         !/^(?:https?:|blob:|about:blank$)/i.test(href))return false;
      const blank=name.toLowerCase()==='_blank';
      const noopener=noreferrer||rel.includes('noopener')||blank&&!rel.includes('opener');
      openAuxiliary({url:href,name:blank?'':name,noopener,noreferrer},anchor);
      return true;
    }
    if(!href.startsWith('javascript:'))
      void loadFrame(frame,href,{policy:noreferrer?'no-referrer':policyFor(anchor)});
    return true;
  }

  function navigateTo(url, downloadName = null, options = {}) {
    url=upgradedNavigation(url);
    if(page.realm?.requestNavigation(url,{...options,downloadRequest:downloadName}))return;
    if(downloadName===null)++formSubmissionSequence;
    if (!frameWindow && downloadName === null && url.startsWith('javascript:')) {
      // Scripted activation and Location assignments to this document run
      // locally, after the listener returns. Never send script URLs through
      // the controller's network navigation channel or into another context.
      const target = options.source && linkTarget(options.source);
      if (target && !/^_(?:self|parent|top)$/i.test(target)) return;
      const generation = loadGeneration, realm = page.realm;
      hostSetTimeout(() => {
        if (disposedRenderer || generation !== loadGeneration || !realm || realm !== page.realm) return;
        if (page.scripting !== 'ses') { api.runJavaScriptURL(url); return; }
        const replacement = api.navigationDocument(url);
        if (replacement && generation === loadGeneration) void loadDocument(replacement);
      }, 0);
      return;
    }
    const from = downloadName === null && options.type!=='reload' ? fragmentNavigation(url) : null;
    if(frameWindow && options.type)requestNavigation(url,downloadName,from,null,{type:options.type});
    else requestNavigation(url, downloadName, from);
  }

  /**
   * Navigates to `url` at once if it is a fragment of the current document;
   * returns the scroll offset it left, or null when it is not such a URL.
   */
  function fragmentNavigation(url) {
    const target = new URL(url, page.url);
    const current = new URL(page.url);
    target.hash = current.hash = "";
    if (!String(url).includes("#") || target.href !== current.href) return null;
    const from = { x: viewport.x, y: viewport.y };
    void showFragment(new URL(url, page.url).href);
    return from;
  }

  function markFragmentTarget(target) {
    const previous=changeFragmentTarget(page.document,target);
    if (previous===target) return;
    // :target moves from the old fragment's element to the new one's.
    if (styleEngine.shadowObservesState('target')) {
      styleChanges.full = 'shadow fragment target changed';
      page.dirty = true;
    }
    if (selectorTraits.target) {
      for (const element of [previous,target]) {
        if (element?.isConnected) {
          markStyleDirty(element, [":target"]);
          page.dirty = true;
        }
      }
    }
  }

  async function showFragment(url) {
    rememberFragmentTarget(page.document,page.url);
    page.url = url;
    scrollToFragment(url);
    // Captures can arrive while fragment event handlers are pending. The old
    // tile may cover a different viewport, so refresh must paint this offset.
    page.needsPaint = true;
    // Include synchronous page positioning in the first frame, but don't
    // await later hashchange tasks before acknowledging the initial jump.
    const fragmentEvents = page.realm?.navigateToFragment(url);
    render();
    await fragmentEvents;
    render();
  }

  /** Scrolls to the fragment's target (HTML §7.4.6.4). */
  function scrollToFragment(href,restore,reset=false) {
    const url = new URL(href);
    const target=fragmentElement(page.document,url.hash);
    markFragmentTarget(target);
    if (restore) {
      if (page.dirty) rebuildRenderTree("history scroll restoration");
      cancelSmoothScroll();
      if (viewport.scrollTo(restore.x,restore.y)) requestScriptScrollPaint();
    } else if (target) {
      // Reveal ancestors before measuring the target. A principal summary
      // is already visible when closed and must not open its own details.
      for(let child=target,parent;child&&(parent=composedParentElement(child));child=parent){
        if(hidesDetailsContent(parent,child))toggleDisclosure(parent);
      }
      // Empty blocks and replaced elements have a box even without text
      // runs. Resolve :target styles first and reveal each scroll container.
      if (page.dirty) rebuildRenderTree("fragment navigation");
      revealElement(target);
    } else if (reset || !url.hash || url.hash.toLowerCase()==='#top') {
      cancelSmoothScroll();
      viewport.scrollTo(0,0);
    }
  }

  function collectHints() {
    const chars = ["a", "s", "d", "f", "j", "k", "l"];
    // Laid-out regions moved by the scroll containers around them, kept
    // where the element itself shows (not scrolled out of a container or covered).
    const regions = interactiveRegions(page.renderTree, page.layout, viewport, {})
      .map((region) => {
        const shift = scrollShift(region.element);
        if (!shift.x && !shift.y) return region;
        const rects = region.rects.map((rect) => ({
          ...rect, left: rect.left - shift.x, right: rect.right - shift.x, top: rect.top - shift.y, bottom: rect.bottom - shift.y,
        }));
        return { element: region.element, rects };
      })
      .filter((region) => {
        const rect = region.rects[0];
        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        if (cx < 0 || cy < 0 || cx >= page.width || cy >= page.height) return false;
        const shown = page.displayList ? elementAtPoint(page.renderTree, page.displayList, cx, cy, viewport, svgHits) : null;
        return !shown || composedContains(region.element, shown) || composedContains(shown, region.element);
      })
      .slice(0, 49);
    const labels = regions.length <= chars.length
      ? chars
      : chars.flatMap((first) => chars.map((second) => first + second));
    page.hints = regions.map((region, index) => {
      const rect = region.rects[0];
      const id = String(index);
      region.element.setAttribute("data-casty-hint-id", id);
      return {
        id,
        label: labels[index],
        type: ["INPUT", "TEXTAREA", "SELECT"].includes(region.element.tagName) ? "focus" : "click",
        x: Math.round(Math.max(0, rect.left)),
        y: Math.round(Math.max(0, rect.top)),
        scrollX: viewport.x,
        scrollY: viewport.y,
        cx: Math.round((rect.left + rect.right) / 2),
        cy: Math.round((rect.top + rect.bottom) / 2),
        element: region.element,
      };
    });
    page.hintsVisible = true;
    render();
    return page.hints.map(({ element, scrollX, scrollY, ...hint }) => hint);
  }

  function clearHints() {
    for (const hint of page.hints) hint.element.removeAttribute("data-casty-hint-id");
    page.hints = [];
    page.hintsVisible = false;
    render();
  }

  async function downloadBlob(url, name) {
    try {
      const stored = page.realm?.blobEntry?.(url);
      let data;
      if (stored?.kind === "blob") data = new Uint8Array(await stored.blob.arrayBuffer());
      else {
        const response = await engineGlobal("fetch")(url);
        if (!response.ok) throw new Error(`blob download failed: HTTP ${response.status}`);
        data = new Uint8Array(await response.arrayBuffer());
      }
      if (data.byteLength > 64 * 1024 * 1024) throw new Error("blob download exceeds 64 MB");
      requestDownload({ url, name, data });
    } catch (error) {
      reportError(error);
    }
  }

  const api = {
    ancestorVisibilityChanged() {
      page.realm?.visibilityChanged();
      for (const frame of frames.values()) frame.renderer?.ancestorVisibilityChanged();
    },
    loadDocument,
    windowRect() {
      return {x:page.screenX ?? 0, y:page.screenY ?? 0, width:page.width, height:page.height};
    },
    setTabVisible(visible){
      if(page.tabHidden===!visible)return;
      page.tabHidden=!visible;
      page.realm?.tabVisibilityChanged(visible);
      for(const frame of frames.values())frame.renderer?.setTabVisible(visible);
    },
    async freezeForHistory(){
      if(page.loading||frames.size||!page.realm)return false;
      return await page.realm.freezeForHistory()&&!frames.size;
    },
    beforeUnload:()=>page.realm?.beforeUnload(),
    hideDocument:()=>page.realm?.hideDocument(),
    navigationDocument(url){
      if(page.scripting!=='ses'||!page.realm)return;
      const generation=loadGeneration;
      const source=this.runJavaScriptURL(url);
      if(typeof source!=='string'||generation!==loadGeneration||!page.realm)return;
      return {url:page.url,source,contentType:'text/html',encoding:'UTF-8',blobOrigin:page.blobOrigin,
        inheritedBase:page.document.baseURI,inheritedReferrerSource:page.inheritedReferrerSource,
        permissionsPolicy:page.permissionsPolicy,referrerPolicy:policyFor(),isolation:page.isolation,
        sandbox:page.activeSandbox&&[...page.activeSandbox],credentialless:page.credentialless,
        tabHidden:page.tabHidden,prerendering:page.prerendering,hideNonces:page.hideNonces,
        ...page.realm.navigationPolicies()};
    },
    embeddedSize(){
      const svg=page.document?.documentElement;
      if(svg?.localName!=='svg'||svg.namespaceURI!=='http://www.w3.org/2000/svg')return null;
      const css=styleEngine.get(svg);
      const dimension=name=>{
        if(typeof css?.[name]==='number')return css[name];
        const value=svg.getAttribute(name)?.trim();
        return /^(?:\d+\.?\d*|\.\d+)(?:px)?$/.test(value)?parseFloat(value):null;
      };
      return {width:dimension('width'),height:dimension('height')};
    },
    nextHistory:(url,options)=>page.realm?.nextHistory(url,options,policyFor()),
    restoreFromHistory:length=>page.realm?.restoreFromHistory(length)??false,
    traverseSameDocument:(delta,href)=>page.realm?.traverseSameDocument(delta,href)??false,
    activatePrerender(length,href){
      if(!page.prerendering||!page.realm)return false;
      if(href)page.url=href;
      page.prerendering=false;
      const activated=page.realm.activatePrerender(length,href);
      for(const frame of frames.values()){
        const deferred=frame.deferredActivation;
        if(deferred){
          frame.deferredActivation=null;
          if(frame.token===deferred.token)void loadFrame(frame,deferred.url,deferred.options);
        }else if(!frame.remote)frame.renderer?.activatePrerender();
      }
      return activated;
    },
    startSharedWorker:(request,events)=>page.realm.startSharedWorker(request,events),
    updateCookies: (state, sequence, accepted, transient) =>
      (transient?transientCookies():documentCookies).confirm(state, sequence, accepted),
    /** Enables page scripts once the sandbox is ready: "ses", "host", or "off". */
    setScripting(mode) {
      page.configuredScripting = ["ses", "host"].includes(mode) ? mode : "off";
      page.scripting=page.activeSandbox&&!page.activeSandbox.has('allow-scripts')?'off':page.configuredScripting;
    },
    setUserAgent(userAgent) {
      if (typeof userAgent === "string" && userAgent) page.userAgent = userAgent;
    },
    /** Scripts every new document runs before its own (CDP Page.addScriptToEvaluateOnNewDocument). */
    setInitScripts(sources) {
      page.initScripts = Array.isArray(sources) ? sources.map(String) : [];
    },
    /** Messages the page logged, for diagnostics. */
    consoleMessages() {
      return page.realm?.console ?? [];
    },
    /** Same-document navigation: keep the document, move to the fragment. */
    showFragment,
    url() {
      return page.url;
    },
    scrollTo(x, y) {
      cancelSmoothScroll();
      if (viewport.scrollTo(x, y)) render();
      return { x: viewport.x, y: viewport.y };
    },
    /**
     * `pageScale` is how much the client's viewport coordinates are scaled up
     * from the page's (--mobile on a wide viewport); pages read it as
     * visualViewport.scale.
     */
    resize(width, height, deviceScaleFactor = 1, pageScale = 1, x = page.screenX ?? 0, y = page.screenY ?? 0) {
      const moved = x !== (page.screenX ?? 0) || y !== (page.screenY ?? 0);
      page.screenX = x;
      page.screenY = y;
      const resized = width !== page.width || height !== page.height;
      const previousScale = page.pageScale;
      const previousDpr = page.deviceScaleFactor;
      page.pageScale = Number.isFinite(pageScale) && pageScale > 0 ? pageScale : 1;
      page.width = width;
      page.height = height;
      page.deviceScaleFactor = Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0
        ? deviceScaleFactor
        : 1;
      viewport.resize(width, height);
      // A DPR-only change affects QML Screen bindings without a DOM resize.
      if (!resized && previousDpr !== page.deviceScaleFactor)
        page.document?.__qmlHost?.scaleChanged?.(page.deviceScaleFactor);
      // Viewport dimensions are layout input even when DOM/stylesheets did
      // not mutate (including CSS resizes that keep the same pixel size by
      // changing DPR). Bypass retained-layout shortcuts in that case.
      if (resized) page.resourceLayoutDirty = true;
      rebuildRenderTree();
      // Listeners must observe the new viewport and layout. A repeated metrics
      // request (or DPR-only change) does not resize the CSS viewport.
      if (moved && page.realm)
        page.realm.dispatch(page.window, new page.window.Event("move"));
      if (resized && page.realm)
        page.realm.dispatch(page.window, new page.window.Event("resize"));
      if (resized || previousScale !== page.pageScale) {
        page.realm?.resizeVisualViewport();
        page.realm?.updateMediaQueries();
      }
      render();
    },
    screenshot(options) {
      refresh();
      return viewportPng(options);
    },
    /**
     * Diagnostics (not exposed over IPC): page-space border boxes and chosen
     * computed style fields of the elements matching `selector`.
     */
    inspect(selector, fields = ["display", "position", "width", "height"], limit = 20) {
      refresh();
      return [...(page.document?.querySelectorAll(selector) ?? [])].slice(0, limit).map((element) => {
        const bounds = viewportBounds(element);
        const style = styleEngine.get(element);
        return {
          element: `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${
            element.getAttribute("class") ? `.${element.getAttribute("class").trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`,
          box: bounds && {
            x: Math.round(bounds.left + viewport.x), y: Math.round(bounds.top + viewport.y),
            width: Math.round(bounds.width), height: Math.round(bounds.height),
          },
          style: Object.fromEntries(fields.map((field) => [field, style[field]])),
        };
      });
    },
    /** Diagnostics: the element containing `text` and its ancestors, with boxes and style fields. */
    ancestry(text, fields = ["display", "width", "position"]) {
      refresh();
      const walker = page.document.createTreeWalker(page.document.body ?? page.document.documentElement ?? page.document, 4);
      let node = walker.nextNode();
      while (node && !(node.data.includes(text) && node.parentElement && viewportBounds(node.parentElement))) node = walker.nextNode();
      const chain = [];
      for (let element = node?.parentElement; element && chain.length < 25; element = element.parentElement) {
        const bounds = viewportBounds(element);
        const style = styleEngine.get(element);
        chain.push({
          element: `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").split(/\s+/).slice(0, 2).join(".")}`,
          box: bounds && { x: Math.round(bounds.left + viewport.x), width: Math.round(bounds.width) },
          style: Object.fromEntries(fields.map((field) => [field, style[field]])),
        });
      }
      return chain;
    },
    /** Diagnostics (not exposed over IPC): display items whose text contains `text`. */
    displayItems(text) {
      refresh();
      return (page.displayList?.items ?? []).filter((item) => item.text?.includes(text));
    },
    /** Diagnostics: display items covering a page point, in paint order, with their elements. */
    itemsAt(x, y) {
      refresh();
      return (page.displayList?.items ?? []).map((item, index) => ({ index, item })).filter(({ item }) =>
        item.bounds.x <= x && x < item.bounds.x + item.bounds.width && item.bounds.y <= y && y < item.bounds.y + item.bounds.height)
        .map(({ index, item }) => {
          const node = page.renderTree?.nodesById.get(item.nodeId);
          const element = node?.domNode?.nodeType === 1 ? node.domNode : node?.domNode?.parentElement;
          return { index, op: item.op, color: item.color, text: item.text, bounds: item.bounds,
            element: element && `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").split(/\s+/).slice(0, 2).join(".")}` };
        });
    },
    /** Resolves once the current document has fired its load event (or was replaced). */
    async whenLoaded() {
      let pending;
      do {
        pending = loaded;
        await pending;
      } while (pending !== loaded);
    },
    /** The compositor scrolled: follow it, and rasterize around the new position when idle. */
    applyCompositorScroll(x, y, serial) {
      // A late copy must not rewind a script scroll that happened between
      // the worker notification and the next controller request.
      if (serial !== undefined) {
        if (serial <= compositorScrollSerial) return;
        compositorScrollSerial = serial;
      }
      cancelSmoothScroll();
      viewportInput = wheelInput;
      const beforeX=viewport.x, beforeY=viewport.y;
      try {
        if (viewport.scrollTo(x, y)) {
          styleEngine.scrollStates.moved(page.document.documentElement,viewport.x-beforeX,viewport.y-beforeY);
          scheduleWheelEnd();
          if(styleEngine.scrollStates.active){page.needsPaint=true;scheduleFrame()}
        }
      }
      finally { viewportInput = null; }
      notifyLayoutObservers();
      syncedScroll = { x: viewport.x, y: viewport.y };
      schedulePrepaint();
    },
    title() {
      // DOM title changes are synchronous and do not require layout or paint.
      // An empty document title is also a live value, not a cached-title fallback.
      return page.document?.title ?? page.title;
    },
    scroll(deltaX, deltaY) {
      cancelSmoothScroll();
      if (viewport.scrollBy(deltaX, deltaY)) render();
      return { x: viewport.x, y: viewport.y };
    },
    accessibility(target,property){
      if(page.dirty&&property!=='role')styleAndLayout(true);
      page.accessibility??=createAccessibility(page.document,{
        defaults:(el,key)=>page.realm?.defaultAriaValue(el,key),
        style:el=>styleEngine.get(el),
        pseudo:(el,kind)=>{
          const value=styleEngine.getPseudo(el,kind)?.content;
          return Array.isArray(value)?value.filter(part=>typeof part==='string').join(''):value??'';
        },
      });
      return page.accessibility(target,property);
    },
    // Only controller-supplied bytes enter the renderer, never a local path.
    setInputFiles(index,files,append=false) {
      const node=page.document?.querySelectorAll('input')[index];
      applySelectedFiles(node,files,page.window,page.realm,append);
      refresh();
    },
    press(key, options = {}) {
      pointers.modifiers(options.modifiers??0);
      page.realm?.noteInput();
      clipboardActivationUntil = Date.now() + 5000;
      if(page.document && options.eventType!=="keyup" && !["Shift","Meta","Alt","Control"].includes(key))
        keyboardModality(page.document,true,interactionChanged);
      if(key==='Escape' && htmlDrag?.active){updatePointerState(page.document,'active',null,interactionChanged);htmlDrag.end(undefined,undefined,options,true);htmlDrag=null;pointers.clear();selectionDrag=null;refresh();return {x:viewport.x,y:viewport.y};}
      const focusedFrame = frames.get(page.document?.[activeElementSymbol]);
      if (focusedFrame?.renderer) return (focusedFrame.remote ?? focusedFrame.renderer).press(key, options);
      // A CDP key-up is an independent task, not another synthetic key press.
      const fullscreenEscape = key === 'Escape' && page.realm?.fullscreenEscape(options.eventType);
      if (options.eventType === "keyup") {
        const target=page.document?.[activeElementSymbol]??page.document?.body??page.document?.documentElement??page.document;
        if (!page.realm && key===' ') {
          if (spaceActivation?.deref()===target) invokeButtonCommand(target,scriptlessDialogCommand);
          spaceActivation=null;
        }
        if(target&&page.realm){
          const modifiers=Number(options.modifiers)||0;
          const prevented=page.realm.dispatch(target,new page.window.KeyboardEvent("keyup",{
            ...keyboardInput(key,options),bubbles:true,cancelable:true,composed:true,
            altKey:!!(modifiers&1),ctrlKey:!!(modifiers&2),metaKey:!!(modifiers&4),shiftKey:!!(modifiers&8),
          }));
          if(key===' '){
            if(spaceActivation?.deref()===target&&!prevented)activateKeyboardTarget(target);
            spaceActivation=null;
          }
          if(page.dirty && !options.deferKeyPaint)refresh();
          else if(page.dirty || page.needsPaint)scheduleFrame();
        }
        return {x:viewport.x,y:viewport.y};
      }
      // A held key's arrival must not force a second raster pass over an
      // otherwise current Canvas-only page before delivering the event.
      if(options.eventType!=="keydown"||page.dirty && !options.deferKeyPaint)refresh();
      const pianoInput = page.document?.activeElement;
      if (handlePianoInput(pianoInput, { ...options, key }, audio ? playPiano : null)) {
        return { x: viewport.x, y: viewport.y };
      }
      if (!page.realm && page.document) {
        const modal=activeModal(page.document), target=page.document.activeElement;
        const modifiers=Number(options.modifiers)||0;
        if (key==='Escape') {
          const top=lastOpenDialog(page.document), policy=top?.getAttribute('closedby')?.toLowerCase();
          if (top && (top===modal ? policy!=='none' : policy==='any'||policy==='closerequest'))
            scriptlessDialogCommand(null,top,'request-close');
        }
        else if (key==='Tab' && !(modifiers&7)) tabFocus(modal??page.document,target,modifiers&8);
        else if ((key==='Enter'||key===' ') && !(modifiers&7) && target?.localName==='button') {
          if (key===' ' && options.eventType==='keydown') spaceActivation=new WeakRef(target);
          else invokeButtonCommand(target,scriptlessDialogCommand);
          return {x:viewport.x,y:viewport.y};
        }
      }
      // Pages see keydown/keyup first; preventDefault() cancels the default scroll.
      if (page.realm) {
        const target = page.document[activeElementSymbol] ?? page.document.body ?? page.document.documentElement ?? page.document;
        const modifiers = Number(options?.modifiers) || 0;
        const init = {
          ...keyboardInput(key, options), repeat: Boolean(options?.repeat),
          altKey: Boolean(modifiers & 1), ctrlKey: Boolean(modifiers & 2),
          metaKey: Boolean(modifiers & 4), shiftKey: Boolean(modifiers & 8),
          bubbles: true, cancelable: true, composed:true,
        };
        let prevented = page.realm.dispatch(target, new page.window.KeyboardEvent("keydown", init));
        const selectHandled = !prevented && selects.key(target,init);
        // Printable input and Enter have a legacy, cancelable keypress
        // between keydown and the editing or activation default action.
        // Keydown listeners may have moved focus in the meantime.
        if (!prevented && !selectHandled && !init.ctrlKey && !init.metaKey && !init.altKey &&
            (key==="Enter" || typeof key==="string" && key.length<=2 && [...key].length===1 && key.codePointAt(0)>=32)) {
          const code=key==="Enter"?13:key.codePointAt(0);
          const press=new page.window.KeyboardEvent("keypress",{...init,keyCode:code,which:code});
          press.charCode=code;
          prevented=page.realm.dispatch(page.document[activeElementSymbol] ?? target,press);
        }
        let activated = false;
        const menuHandled = !prevented && !selectHandled && (target.localName === 'button' || target.localName?.startsWith('menuitem'))
          && page.realm.menuKey(target,init,activateKeyboardTarget);
        const modal=activeModal(page.document);
        if(!prevented && !selectHandled && key==='Escape' && !fullscreenEscape)page.realm.processCloseWatchers();
        if(!prevented&&!selectHandled&&key==='Tab'&&!init.ctrlKey&&!init.metaKey&&!init.altKey)
          tabFocus(modal??page.document,page.document[activeElementSymbol]??target,init.shiftKey);
        const inputHandled=selectHandled || menuHandled || !prevented&&(init.altKey && activateAccessKey(init) || inputDefault(target,init) ||
          focusGroupInput(page.document[activeElementSymbol] ?? target,init,element=>styleEngine.get(element),owner=>{
            if(page.dirty) rebuildRenderTree("focusgroup",true);
            const box=firstStyleBox(owner);
            return box && tableCellGrid(page.renderTree.nodesById.get(box.nodeId));
          },firstStyleBox,ownWindow));
        if(!prevented&&!inputHandled&&(init.ctrlKey||init.metaKey)&&init.key.toLowerCase()==='c'){
          const text=page.window.getSelection().toString();if(text)clipboardWriteInput(text).catch(reportError);
        }
        if (!inputHandled && !prevented && !init.ctrlKey && !init.metaKey && !init.altKey) {
          if (typeof key === "string" && key.startsWith("Media")) page.realm.mediaKey(key);
          const button=target.tagName==='BUTTON'||target.tagName==='INPUT'&&['button','reset','submit','image'].includes(target.type);
          const toggle=target.tagName==='INPUT'&&['checkbox','radio'].includes(target.type);
          const link=key==='Enter'&&activationLink(target,false);
          if ((key === "Enter" || key === " ") && (button||link||isDisclosureControl(target)||key===' '&&toggle)) {
            activated = true;
            if (key === "Enter") activateKeyboardTarget(target);
          }
          else if (key === "Backspace") editFocusedText("", true);
          else if (key === "Enter" && target.tagName === "TEXTAREA") {
            // A search IME's action key submits a search form. Other textareas
            // keep their normal newline behavior.
            const form = target.form;
            if (target.getAttribute("inputmode")?.toLowerCase() === "search" && form && form.checkValidity()) {
              const event = new page.window.SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: form });
              if (!page.realm.dispatch(form, event)) submitForm(form);
            } else editFocusedText("\n");
          }
          else if (String(key).length === 1) editFocusedText(String(key));
        }
        if(options.eventType==='keydown'){
          if(key===' ')spaceActivation=activated?new WeakRef(target):null;
        }else{
          const upPrevented = page.realm.dispatch(selectHandled ? page.document[activeElementSymbol] ?? target : target,
            new page.window.KeyboardEvent("keyup", init));
          if (activated && key === " " && !upPrevented) activateKeyboardTarget(target);
        }
        // A consumed QML key frequently updates a Loader and begins an
        // animation in one task. Include a due frame in the input paint
        // instead of first rasterizing the old animation position.
        if (prevented && page.dirty && hasQmlDomImages(page.document))
          page.realm.flushAnimationFrame(true);
        // Embedded views dispatch already queued keys separately but can
        // present the burst together. Keep a scheduled paint as a fallback.
        if(options.eventType==='keydown'&&prevented&&(!page.dirty||options.deferKeyPaint)){
          if(page.dirty||page.needsPaint)scheduleFrame();
          return {x:viewport.x,y:viewport.y};
        }
        if (refresh() || prevented || activated || inputHandled) return { x: viewport.x, y: viewport.y };
      }
      // CSS Overflow §3.3: root overflow applies to the viewport, with the
      // HTML body's overflow propagated when the root has visible overflow.
      // Hidden/clip must suppress keyboard scrolling, while scrollTo remains
      // available for hidden overflow. A game's Space key is not special.
      const horizontal=key==='ArrowLeft'||key==='ArrowRight';
      const axis=horizontal?'x':'y';
      const step=key==='ArrowUp'||key==='ArrowLeft'?-31:key==='ArrowDown'||key==='ArrowRight'?31:0;
      if(step||key==='PageDown'||key==='PageUp'||key==='Home'||key==='End'||key===' '){
        for(let node=page.document?.[activeElementSymbol];node?.nodeType===1;node=composedParentElement(node)){
          const box=scrollerGeometry(node);
          if(!box)continue;
          if(!box.user[axis]){
            if(blocksScrollChain(box,axis))return {x:viewport.x,y:viewport.y};
            continue;
          }
          const amount=step||Math.max(31,snapPort(styleEngine.get(node),box.clientWidth,box.clientHeight).height-31)*(key==='PageUp'||key===' '&&(options.modifiers&8)?-1:1);
          const top=key==='Home'?0:key==='End'?box.maxY||box.minY:box.y+amount;
          if(setElementScroll(node,horizontal?box.x+amount:box.x,horizontal?box.y:top,null,
              {relative:key!=='Home'&&key!=='End'})){
            render();
            return {x:viewport.x,y:viewport.y};
          }
          if(blocksScrollChain(box,axis))return {x:viewport.x,y:viewport.y};
        }
      }
      if (!viewportAllowsUserScroll(axis)) return {x:viewport.x,y:viewport.y};
      const pageStep = Math.max(31,snapPort(htmlStyle,viewport.width,viewport.height).height-31);
      const delta = {
        ArrowUp: -31,
        ArrowDown: 31,
        PageUp: -pageStep,
        PageDown: pageStep,
        " ": pageStep,
      }[key];
      let changed = false;
      if (horizontal) changed = scrollViewportTo(viewport.x+step,viewport.y,{relative:true});
      else if (key === "Home") changed = scrollViewportTo(viewport.x, 0);
      else if (key === "End") changed = scrollViewportTo(viewport.x, viewport.contentHeight);
      else if (delta !== undefined) changed = scrollViewportTo(viewport.x, viewport.y+delta,{relative:true});
      if (changed) render();
      return { x: viewport.x, y: viewport.y };
    },
    type(text) {
      const focusedFrame = frames.get(page.document?.[activeElementSymbol]);
      if (focusedFrame?.renderer) return (focusedFrame.remote ?? focusedFrame.renderer).type(text);
      editFocusedText(String(text ?? ""));
      refresh();
    },
    scrollOffset() {
      return { x: viewport.x, y: viewport.y };
    },
    videoReport(report) {
      const state = [...page.media.values()].find(state => state.video?.presentation?.id === report.id);
      if (!state || !state.playing) return;
      if (report.error) {
        state.presentationFailed = true;
        stopVideoPresentation(state);
        const serial = state.seekSerial;
        void placeVideo(state, mediaTime(state)).then(() => {
          if (state.playing && currentMediaState(state) && state.seekSerial === serial) startMedia(state);
        }).catch(error => {
          // While preparing, no audio/tick exists to discover a failed local
          // fallback later. Fail this playback, never a canceled/replaced one.
          if (state.playing && currentMediaState(state) && state.seekSerial === serial) failMedia(state, error, 3);
          else reportError(error);
        });
      } else if (Number.isSafeInteger(report.continued)) {
        const video = state.video, p = video.presentation, continuation = p.continuation;
        if (!continuation?.decoder || report.revision !== p.revision + 1 || report.continued !== continuation.generation) return;
        const previousWidth = video.decoder.width, previousHeight = video.decoder.height;
        video.decoder.close();
        video.decoder = continuation.decoder;
        continuation.decoder = null;
        Object.assign(video, { bytes: continuation.bytes, openedGeneration: continuation.generation,
          needsLocalPosition: true, done: false });
        p.revision = report.revision;
        p.continuation = null;
        p.pendingEnd = null;
        p.exhaustedAt = null;
        publishVideoDimensions(state, previousWidth, previousHeight);
      } else if ((report.revision ?? 0) !== state.video.presentation.revision) return;
      else if (report.prepared) {
        const presentation = state.video.presentation;
        presentation.prepared = true;
        const waiting = state.awaitingPresentation;
        if (waiting?.presentation === presentation) resumePreparedAudio(state, waiting);
      } else if (report.continuationError) {
        failVideoContinuation(state, state.video.presentation);
      } else if (Number.isFinite(report.exhaustedAt)) {
        state.video.presentation.exhaustedAt = report.exhaustedAt;
        continueVideoSnapshot(state, report.exhaustedAt);
      } else if (Number.isFinite(report.end)) {
        const p = state.video.presentation;
        // EOF can reach the page before its extension reaches the worker.
        // Defer that old revision's end until continuation succeeds or fails.
        if (p.continuation) p.pendingEnd = report.end;
        else if (p.exhaustedAt !== report.end || !continueVideoSnapshot(state, report.end))
          finishVideoPresentation(state, report.end);
      } else if (Number.isFinite(report.time)) {
        state.video.shownTime = report.time;
        videoPresented(state, report.time);
      }
    },
    /** The wheel at a viewport point: the delta the page itself still has to scroll (see wheel). */
    wheel(x, y, deltaX, deltaY, options = undefined) {
      return wheel(Number(x), Number(y), Number(deltaX) || 0, Number(deltaY) || 0, options);
    },
    pointerCaptured(options) {
      return Boolean(pointers.device(options).pending);
    },
    /** Move the pointer in viewport coordinates, including boundary events. */
    move(x, y, options = {}) {
      // Hit testing needs current geometry, not a rasterized frame. Dispatch
      // every motion (drawing needs every point), but let the frame scheduler
      // combine their paints instead of rasterizing the whole page per event.
      if (page.dirty) rebuildRenderTree("pointer hit test");
      const device=pointers.device(options);
      const pressedFrame=device.pressedFrame?.deref();
      if(device.type==='touch'&&!device.buttons&&!pressedFrame)return;
      const held=pressedFrame&&frameAt(pressedFrame,x,y);
      if(held?.renderer.pointerCaptured?.(options)){
        held.renderer.move(held.x,held.y,options);
        return;
      }
      const hit=elementAtPoint(page.renderTree,page.displayList,Number(x),Number(y),viewport,svgHits) ??
        (device.buttons||x>=0&&y>=0&&x<page.width&&y<page.height?page.document.documentElement:null);
      if(device.pan?.axis){
        pointers.move(device,null,Number(x),Number(y),options);
        return;
      }
      const target=device.pending?.isConnected?device.pending:hit;
      updatePointerState(page.document,"hover",target,interactionChanged);
      const inside = frameElement(target) ? frameAt(target, x, y) : null;
      const previous=device.hoverFrame?.deref();
      if(previous&&previous!==target){
        const outside=frameAt(previous,x,y);
        if(outside)outside.renderer.move(outside.x,outside.y,options);
        device.hoverFrame=null;
      }
      if(inside&&!device.hoverFrame)device.hoverFrame=new WeakRef(target);
      if (htmlDrag?.move(target,Number(x),Number(y),options)) {
        selectionDrag=null;
        if(page.dirty || page.needsPaint)scheduleFrame();
        return;
      }
      pointers.move(device,hit,Number(x),Number(y),options,Boolean(inside));
      if(inside){
        inside.renderer.move(inside.x,inside.y,options);
        // A child raw-update listener may have detached its whole frame.
        // Finish the pending movement at the exposed hit in this document.
        if(!target.isConnected){
          device.hoverFrame=null;
          const exposed=pointerHit(device);
          updatePointerState(page.document,"hover",exposed,interactionChanged);
          pointers.finishMove(device,exposed);
        }
      }
      if(device.buttons&1){
        controls.move(x);
        const menuGesture=device.presses.get(0)?.menuGesture;
        if(menuGesture&&target&&!device.captured)page.realm?.menuPick(menuGesture,target,true);
      }
      if(selectionDrag && (device.buttons&1)) extendDrag(x,y);
      if (page.dirty || page.needsPaint) scheduleFrame();
    },
    /**
     * Clicks at a viewport point: the page receives a click event first, and
     * unless it calls preventDefault() a link under the point is returned for
     * the controller to navigate to.
     */
    pointerButton(x, y, button, state, options = {}) {
      if (button < 272 || button > 274) return null;
      return this.click(x, y, {...options, button: button === 273 ? 'right' : button === 274 ? 'middle' : 'left', phase: state ? 'down' : 'up'});
    },
    click(x, y, options = {}) {
      clipboardActivationUntil = Date.now() + 5000;
      let detail = Number.isInteger(options.clickCount) && options.clickCount > 0 ? options.clickCount : 1;
      let activationOnly = options.activationOnly;
      if(!activationOnly&&!options.phase&&(options.pointerType==='touch'||options.pointerType==='pen'||(options.button&&options.button!=='left'))){
        this.click(x,y,{...options,phase:'down'});
        return this.click(x,y,{...options,phase:'up'});
      }
      if(options.phase==='up'&&(!options.button||options.button==='left'))controls.end(x);
      let selectionDragged = options.selectionDragged;
      refresh();
      let region = hitTest(page.renderTree, page.layout, x, y, viewport, viewport);
      let forwarded = false;
      if (!region) {
        // Some search forms draw a wide control around a narrow textarea and
        // rely on script to forward clicks. Preserve that affordance when the
        // form has exactly one search field, even if its script did not run.
        for (const form of page.document.querySelectorAll('form[role="search"]')) {
          const bounds = viewportBounds(form);
          if (!bounds || x < bounds.left || x >= bounds.left + bounds.width
            || y < bounds.top || y >= bounds.top + bounds.height) continue;
          const fields = form.querySelectorAll('textarea[inputmode="search"], input[type="search"]');
          if (fields.length === 1 && !isInert(fields[0])) {
            region = { element: fields[0] };
            forwarded = true;
          }
          break;
        }
      }
      // Pointer events go to the topmost element painted at the point, where
      // it is now (scroll containers move their content); the interactive
      // regions (laid out, unscrolled) stand in only where nothing is painted,
      // and a search form's forwarded field takes the click on the form.
      const hitNode = page.displayList ? renderNodeAtPoint(page.renderTree, page.displayList, x, y, viewport, svgHits) : null;
      const precise = hitNode?.domNode?.nodeType === 1 ? hitNode.domNode : composedParentElement(hitNode?.domNode);
      // A viewport background may have no display item. As in
      // elementFromPoint(), a click inside it still targets the root.
      const background=options.phase||x>=0&&y>=0&&x<page.width&&y<page.height?page.document.documentElement:null;
      let target = options.activationTarget ?? (forwarded ? region.element : inputOwner.get(precise) ?? precise ?? region?.element ?? background);
      const modal=activeModal(page.document);
      if(modal && !composedContains(modal,target)) {
        // A visible, hittable ::backdrop already targets its dialog in the
        // display list. Without one the viewport is the only non-DOM hit.
        region=null;
        target=background;
      } else if (target && isInert(target)) target = null;
      const device=pointers.device(options);
      if(options.phase==='up'){
        const container=device.pressedFrame?.deref();
        const held=container&&frameAt(container,x,y);
        if(held?.renderer.pointerCaptured?.(options))target=container;
        device.pressedFrame=null;
      }
      const hitTarget=target;
      if(options.phase==='up'&&device.pan?.axis){
        device.buttons=0;
        device.presses.clear();
        finishSnapGesture(device.pan);
        scrollEvents.end(device.pan);
        pointers.end(device,null,pointers.properties(device,options,x,y));
        return null;
      }
      if(options.phase&&!activationOnly)target=pointers.retarget(device,target,options,x,y);
      let generatedDisclosure = hitNode?.pseudo === "summary" && target?.tagName === "DETAILS";
      if (!activationOnly) {
        updatePointerState(page.document,"hover",target,interactionChanged);
      }
      if (!target) {
        if (frames.has(page.document?.[activeElementSymbol])) page.document.activeElement.blur();
        return null;
      }
      // Event dispatch determines the activation target before handlers run.
      // A handler may replace the clicked descendants while retaining the link.
      let activationAnchor = activationLink(target);
      // A click inside an iframe belongs to its document alone.
      const inFrame = frameElement(target) ? frameAt(target, x, y) : null;
      if (inFrame) {
        if(options.phase==='down')device.pressedFrame=new WeakRef(target);
        focusFrameContainer(target);
        const followed = inFrame.renderer.click(inFrame.x, inFrame.y, options);
        const href = typeof followed === "string" ? followed : followed?.fragmentFrom ? null : followed?.url;
        if (href && !followed?.download) followFrameNavigation(inFrame.frame, href);
        return null;
      }
      const mouseButton = options.button === 'right' || options.button === 2 ? 2
        : options.button === 'middle' || options.button === 1 ? 1 : 0;
      // Raw pointer sources may omit clickCount. Explicit frontend/CDP
      // counts take precedence over local mouse timing.
      if (device.type==='mouse' && options.phase && !activationOnly) {
        if (options.phase==='down') {
          const last=device.lastClick,now=hostPerformance.now();
          if (options.clickCount==null && last && last.target.deref()===target && last.button===mouseButton &&
            now-last.time<400 && Math.abs(x-last.x)<=12 && Math.abs(y-last.y)<=12) detail=last.detail+1;
          device.lastClick=target?{target:new WeakRef(target),time:now,button:mouseButton,x,y,detail}:null;
        } else if (options.clickCount==null) detail=device.presses.get(mouseButton)?.detail??1;
      }
      // The press focuses the focusable element it lands in, unless mousedown was canceled.
      const focus = () => {
        selectionDrag=null;
        if (mouseButton === 0) {
          selects.dismiss(page.document,target);
          if (target.tagName === 'SELECT' || target.closest?.('option')) {
            keyboardModality(page.document,false,interactionChanged);
            if (selects.press(target,hitNode?.picker)) return;
          }
        }
        const candidates = "input, textarea, select, button, menuitem, menuitemcheckbox, menuitemradio, summary, a[href], area[href], [tabindex]";
        let focusable = generatedDisclosure ? target : target.closest?.(
          isContentEditable(target) ? candidates + ", [contenteditable]" : candidates);
        if(!focusable){
          // A click on an unfocusable descendant in a delegating shadow
          // tree resolves against its host, including closed roots.
          for(let node=target;node;node=composedParentElement(node)){
            if(shadowRootFor(node)?.delegatesFocus||node.hasAttribute('tabindex')||focusableScroller(node)){
              focusable=node;break;
            }
          }
        }
        if(shadowRootFor(focusable)?.delegatesFocus)
          focusable=delegatedFocusTarget(focusable,node=>styleEngine.get(node));
        if (focusable && !actuallyDisabled(focusable)) {
          // A click on non-focusable content doesn't establish a pointer
          // focus. Script focus in its click listener retains the indicator.
          keyboardModality(page.document,false,interactionChanged);
          const position=isTextInput(focusable)&&!forwarded&&target===focusable?inputPositionAtPoint(focusable,x,y):null;
          focusable.focus();
          if(mouseButton===0&&focusable.type==='range'){
            controls.start(focusable,x);
            if(!options.phase)controls.end(x);
          }
          if (position!==null) {
            if (detail>=2) {
              const {text}=inputRange(focusable);
              if (detail===2 && focusable.type!=='password') selectInput(focusable,...wordAt(text,position));
              else {
                const newline=text.indexOf('\n',position);
                selectInput(focusable,position ? text.lastIndexOf('\n',position-1)+1 : 0,newline<0?text.length:newline);
              }
            } else {
              selectInput(focusable,position);
              if(options.phase==='down')selectionDrag={element:focusable,anchor:position};
            }
            syncInputCaret();invalidateInput();
          }
          if(target===focusable||forwarded)return;
        }
        if(mouseButton===0){
          const point=documentTextPoint(x,y,target);
          if(!focusable&&!actuallyDisabled(target))page.document[activeElementSymbol]?.blur?.();
          selectionVersion++;page.window.getSelection().removeAllRanges();
          if (point && detail>=2) selectTextUnit(page.window.getSelection(),point,detail,node=>styleEngine.get(node));
          else if(point){page.window.getSelection().collapse(point.node,point.offset);if(options.phase==='down')selectionDrag=point;}
          page.needsPaint=true;
        }
      };
      const modifiers = options.modifiers ?? 0;
      const mouseInit = { bubbles:true, cancelable:true, composed:true,
        clientX:Number(x), clientY:Number(y), button:mouseButton, detail,
        screenX:Number(x)+(page.screenX??0), screenY:Number(y)+(page.screenY??0),
        altKey:!!(modifiers&1), ctrlKey:!!(modifiers&2),
        metaKey:!!(modifiers&4), shiftKey:!!(modifiers&8) };
      if (options.phase) {
        const mask = mouseButton === 0 ? 1 : mouseButton === 1 ? 4 : 2;
        const before = device.buttons;
        if(!before&&options.phase==='down')pointers.begin(device,target,options,x,y);
        const pressed = device.presses.get(mouseButton);
        device.buttons = options.phase === 'down' ? before | mask : before & ~mask;
        if (!before || !device.buttons)
          updatePointerState(page.document,"active",device.buttons ? target : null,interactionChanged);
        const Pointer = page.window.PointerEvent ?? page.window.MouseEvent;
        const pointer = {...mouseInit,...pointers.properties(device,options,x,y),button:mouseButton,detail:0};
        if (options.phase === 'down') {
          const record = {target,detail,document:page.document,suppressMouse:false,dialog:clickedDialog(target,x,y,modal)};
          device.presses.set(mouseButton, record);
          if (page.realm) {
            if (before === 0) device.suppressMouse = page.realm.dispatch(target,new Pointer('pointerdown',pointer));
            record.suppressMouse = device.suppressMouse;
            if(device.type==='touch'){
              record.cancelledTouch=pointers.touch(device,'touchstart',pointer);
              device.suppressMouse=true;
            }
            if (before !== 0) page.realm.dispatch(target,new Pointer('pointermove',pointer));
            if (!device.suppressMouse) {
              const prevented = page.realm.dispatch(target,new page.window.MouseEvent('mousedown',{...mouseInit,buttons:device.buttons}));
              if (mouseButton === 0 && !prevented) {
                focus();
                record.menuGesture=page.realm.menuPress(target);
                let source=target;
                while(source && !isDraggable(source))source=source.parentElement;
                if(source)htmlDrag=new HTMLDrag(page.window,page.realm,source,Number(x),Number(y));
              }
            }
            if (mouseButton === 2) page.realm.dispatch(target,new Pointer('contextmenu',pointer));
          } else if (mouseButton === 0) focus();
          refresh();
          return null;
        }
        if(mouseButton===0 && htmlDrag){
          const drag=htmlDrag;htmlDrag=null;
          if(drag.end(Number(x),Number(y),options)){
            device.presses.delete(mouseButton);selectionDrag=null;device.suppressMouse=false;refresh();return null;
          }
        }
        let selectedByDrag=false;
        if(mouseButton===0){
          if(selectionDrag){extendDrag(x,y);selectedByDrag=!selectionDrag?.element&&!page.window.getSelection().isCollapsed;}
          selectionDrag=null;
        }
        device.presses.delete(mouseButton);
        if (!device.buttons && pressed?.document===page.document)
          dismissDialog(pressed.dialog,clickedDialog(target,x,y,modal));
        if (page.realm) {
          page.realm.dispatch(target,new Pointer(device.buttons ? 'pointermove' : 'pointerup',pointer));
          if (!device.suppressMouse) {
            const canceled = page.realm.dispatch(target,new page.window.MouseEvent('mouseup',{...mouseInit,buttons:device.buttons}));
            if (!canceled && mouseButton===0 && pressed) selects.release(target,mouseInit);
          }
        }
        const captured=device.captured;
        if (!device.buttons) {
          const touchPrevented=pointers.end(device,hitTarget,pointer);
          device.suppressMouse=false;
          if(device.type==='touch'){
            if(!device.primary||pressed?.cancelledTouch||touchPrevented){refresh();return null}
            if(options.clickCount==null&&pressed&&mouseButton===0)
              mouseInit.detail=detail=pointers.tapCount(target,x,y,hostPerformance.now());
            // Touch compatibility mouse events use the physical release
            // point after capture. Canceling pointerdown suppresses those
            // events but does not prevent activation or a double tap.
            if(page.realm&&pressed&&!pressed.suppressMouse&&hitTarget?.isConnected){
              pointers.tapMouse(hitTarget,mouseInit);
              const prevented=page.realm.dispatch(hitTarget,new page.window.MouseEvent('mousedown',{...mouseInit,buttons:1}));
              if(!prevented)focus();
              const release=page.dirty||!hitTarget.isConnected?pointerHit(device):hitTarget;
              pointers.tapMouse(release,mouseInit,false);
              if (release&&!page.realm.dispatch(release,new page.window.MouseEvent('mouseup',{...mouseInit,buttons:0})))
                selects.release(release,{...mouseInit,pointerType:'touch'});
            }
          }
        }
        // Click/auxclick targets the common ancestor of the press and release.
        // Removed press targets and releases without a press do not activate.
        let activation = target;
        if (!pressed || pressed.document !== page.document || !pressed.target.isConnected) activation = null;
        const menuPick = !captured && activation && pressed.menuGesture && page.realm?.menuPick(pressed.menuGesture,activation,false);
        if (menuPick && menuPick !== pressed.menuGesture.item) activation=menuPick;
        else while (!captured && activation && !composedContains(activation, pressed.target)) activation = composedParentElement(activation);
        if (!activation) { refresh(); return null; }
        // Generated summaries have no DOM target of their own. Retain their
        // existing hit resolution when handlers add/remove an explicit summary;
        // likewise keep the iframe routing path for an iframe activation target.
        if (!page.realm || activation.tagName === "DETAILS" || activation.tagName === "IFRAME") {
          refresh();
          return this.click(x,y,{...options,clickCount:detail,phase:undefined,activationOnly:true,activationTarget:activation,selectionDragged:selectedByDrag});
        }
        // Release already resolved the click's common-ancestor target. Like
        // Chromium's MouseEventManager::DispatchMouseClickIfNeeded, dispatch
        // activation directly instead of painting and hit-testing a second
        // time. Geometry getters still flush layout synchronously on demand.
        // Re-read DOM ancestry here: mouseup may have moved the target.
        clipboardActivationUntil = Date.now() + 5000;
        target = activation;
        activationAnchor = activationLink(target);
        generatedDisclosure = false;
        activationOnly = true;
        selectionDragged = selectedByDrag;
      }
      if (mouseButton !== 0) {
        // Non-primary clicks reach DOM handlers without primary activation
        // (navigation, form submission, controls, text-caret placement).
        if (page.realm) {
          const init = mouseInit;
          const Pointer = page.window.PointerEvent ?? page.window.MouseEvent;
          const pointer = {...init,...pointers.properties(device,options,x,y),button:mouseButton,detail:0};
          page.realm.dispatch(target,new Pointer('auxclick',{...pointer,detail,buttons:device.buttons}));
          refresh();
        }
        return null;
      }
      if (page.url === "about:audio") {
        const key = target.closest?.("[data-piano-note]");
        const note = Number(key?.getAttribute("data-piano-note"));
        if (key && Number.isInteger(note) && note >= 0 && note <= 127 && audio) {
          playPiano(note);
          page.document.getElementById("buninu-piano-input")?.focus();
          if (activationOnly) refresh();
          return null;
        }
      }
      if (!page.realm) {
        if (actuallyDisabled(target)) return null;
        if (!activationOnly) {
          focus();
          const inside=clickedDialog(target,x,y,modal);
          dismissDialog(inside,inside);
        }
        const button=target.closest?.('button');
        if (button && !selectionDragged && invokeButtonCommand(button,scriptlessDialogCommand)) return null;
      }
      else {
        const controlStates = controlStatesBeforeActivation();
        // A press and release, then the click (UI Events §3.5).
        const init = { ...mouseInit, buttons: device.buttons };
        const PointerEvent = page.window.PointerEvent ?? page.window.MouseEvent;
        const pointer = {...init,...pointers.properties(device,options,x,y),button:mouseButton,detail:0};
        if (!activationOnly) {
          const down=clickedDialog(target,x,y,modal);
          updatePointerState(page.document,"active",target,interactionChanged);
          device.buttons=1;
          const suppress=page.realm.dispatch(target, new PointerEvent("pointerdown", { ...pointer, buttons:1, pressure:0.5 }));
          if (!suppress && !page.realm.dispatch(target, new page.window.MouseEvent("mousedown", { ...init, buttons: 1 }))) focus();
          if(device.pending||device.captured){
            target=pointers.retarget(device,target,options,x,y);
            activationAnchor=activationLink(target);
          }
          device.buttons=0;
          updatePointerState(page.document,"active",null,interactionChanged);
          dismissDialog(down,clickedDialog(target,x,y,modal));
          page.realm.dispatch(target, new PointerEvent("pointerup", pointer));
          if(!suppress && !page.realm.dispatch(target, new page.window.MouseEvent("mouseup", init)))
            selects.release(target,mouseInit);
          if(device.pending||device.captured)pointers.end(device,hitTarget,pointer);
        }
        page.realm.dismissPopover(target);
        if (actuallyDisabled(target)) { refresh(); return null; }
        const imageBounds=target.tagName==='INPUT'&&target.type==='image'&&viewportBounds(target);
        let prevented;
        if(imageBounds)imageCoordinates.set(target,{
          x:Math.max(0,Math.floor(x-imageBounds.left)),y:Math.max(0,Math.floor(y-imageBounds.top)),
        });
        try { prevented = page.realm.dispatch(target, new PointerEvent("click", { ...pointer, detail })); }
        finally { if(imageBounds)imageCoordinates.delete(target); }
        // dblclick follows the second click even when its default action was cancelled.
        if (detail === 2) page.realm.dispatch(target, new page.window.MouseEvent("dblclick", init));
        invalidateActivatedControls(controlStates);
        refresh();
        if (prevented) return null;
      }
      if (selectionDragged) return null;
      if(target.tagName==='INPUT'){
        controls.click(target,x,y);
        if(page.dirty)refresh();
      }
      if(target.tagName==='INPUT'&&pickerTypes.has(target.type)){pickInput(target);return null;}
      if (generatedDisclosure) {
        toggleDisclosure(target);
        refresh();
        return null;
      }
      if ((target.tagName === "AUDIO" || target.tagName === "VIDEO") && target.hasAttribute("controls")) {
        clickMedia(target, x, y);
        return null;
      }
      const anchor = activationAnchor;
      const href=linkURL(anchor);
      if (!href||followLinkInFrame(anchor,href)) return null;
      if (href.startsWith("javascript:")) {
        this.runJavaScriptURL(href);
        return null;
      }
      if (href.startsWith("blob:") && anchor.hasAttribute("download")) {
        void downloadBlob(href, anchor.getAttribute("download") ?? "");
        return null;
      }
      if (page.realm?.requestNavigation(href,{userInitiated:true,source:anchor,downloadRequest:anchor.getAttribute('download')})) return null;
      if (anchor.hasAttribute("download")) return { url: href, download: anchor.getAttribute("download") ?? "" };
      const fragmentFrom = fragmentNavigation(href);
      return fragmentFrom ? { url: href, fragmentFrom } : href;
    },
    /**
     * Navigating to a javascript: URL runs its percent-decoded source as a
     * classic script in the current document (HTML §7.4.2.3.4); the page
     * stays. Nothing runs when scripting is off.
     */
    navigationReferrer() {return {referrer:requestSource(),policy:policyFor()};},
    runJavaScriptURL(url) {
      if (!page.realm || !/^javascript:/i.test(String(url))) return;
      let source = String(url).slice("javascript:".length);
      try {
        source = decodeURIComponent(source);
      } catch {}
      const result=page.realm.run(source);
      refresh();
      return result;
    },
    async evaluate(expression) {
      const source = expression.trim();
      let utilityExpression = source.match(
        /^\(async\(\)=>\{return await \((.*)\)\}\)\(\)$/s,
      )?.[1]?.trim() ?? source;
      if (source.includes("const CLICKABLE") && source.includes("data-casty-hint-id")) {
        return JSON.stringify(collectHints());
      }
      if (source.includes("hint target disappeared")) {
        const id = source.match(/data-casty-hint-id=\"(\d+)\"/)?.[1];
        const hint = page.hints.find((item) => item.id === id);
        return hint ? { x: hint.cx, y: hint.cy } : null;
      }
      if (source.includes("const overlay") && source.includes("removeAttribute('data-casty-hint-id')")) {
        clearHints();
        return undefined;
      }
      if (source.includes("__casty_hints") && source.includes("old.remove()")) {
        page.hintsVisible = false;
        render();
        return undefined;
      }
      if (source.includes("const el = document.getElementById('__casty_hints')")) {
        page.hintsVisible = false;
        render();
        return undefined;
      }
      if (source.includes("label.startsWith(")) return undefined;
      if (/^(?:\(\)\s*=>\s*)?document\.title$/.test(utilityExpression)) {
        return page.document?.title ?? "";
      }
      if (/^(?:\(\)\s*=>\s*)?document\.body\.textContent$/.test(utilityExpression)) {
        return page.document?.body?.textContent ?? "";
      }
      if (/^(?:\(\)\s*=>\s*)?document\.body\.innerText$/.test(utilityExpression)) {
        // The render tree can still reflect the previous task and omits
        // display:contents wrappers. Use the same getter as page script.
        if (!page.realm) return renderTreeText(page.renderTree);
        utilityExpression = "document.body?.innerText ?? ''";
      }
      if (/^(?:\(\)\s*=>\s*)?document\.documentElement\.outerHTML$/.test(utilityExpression)) {
        return page.document?.documentElement?.outerHTML ?? "";
      }
      if (/^(?:\(\)\s*=>\s*)?(?:window\.)?scrollX$/.test(utilityExpression)) return viewport.x;
      if (/^(?:\(\)\s*=>\s*)?(?:window\.)?scrollY$/.test(utilityExpression)) return viewport.y;
      // Anything else is page script; only structured-clone-safe results leave the renderer.
      if (!page.realm) return undefined;
      // Snapshot at script entry. Priority idle work before the task
      // schedules its own paint and must not turn a read into a forced flush.
      let revision = paintRevision;
      const before=glSubmission();
      let value = page.realm.evaluate(utilityExpression, () => { revision = paintRevision; });
      if (value !== null && typeof value === "object" && typeof value.then === "function") {
        let timer;
        try {
          value = await Promise.race([
            Promise.resolve(value),
            new Promise((resolve) => { timer = hostSetTimeout(resolve, 5000, undefined); }),
          ]).catch((error) => String(error?.message ?? error));
        } finally { hostClearTimeout(timer); }
      }
      const presentation=waitForGLWrites(page.document,before);
      if(presentation)await presentation;
      // Preserve a pending frame across read-only evaluations. New writes
      // must reach the compositor before the caller can request a capture.
      if (revision !== paintRevision || presentation || !onFrame) refresh();
      else if (page.loading && !disposedRenderer) {
        // Normal frame scheduling is suspended while parser scripts wait.
        if (loadingPaintTimer === null) loadingPaintTimer = hostSetTimeout(() => {
          loadingPaintTimer = null;
          if (page.loading && !disposedRenderer) refresh();
        }, renderMinInterval);
      } else if (frameTimer === null) refresh();
      return cloneableResult(value);
    },
    dispose() {
      if (disposedRenderer) return;
      resetInputCaret();
      disposedRenderer = true;
      documentRefresh?.dispose();
      if (page.document) observeFocusChange(page.document, null);
      clearScrollEvents();
      page.preparedModules?.dispose();
      page.preparedModules = null;
      cssAnimations.dispose();
      resourceElements?.dispose();
      resourceElements = null;
      styleChanges.observer?.disconnect();
      styleChanges.observer = null;
      styleChanges.records = [];
      loadGeneration++;
      if (page.document) loadImageResource.cancelDocument(page.document);
      hostClearTimeout(prepaintTimer);
      hostClearTimeout(frameTimer);
      hostClearTimeout(loadingPaintTimer);
      disposeFrames();
      // qml handle begin: renderer shutdown closes application resources
      page.document?.__qmlHost?.dispose();
      // qml handle end
      page.realm?.dispose();
      closePiano();
      disposeVideos();
      rasterSurface?.dispose();
      rasterSurface = null;
      clearStripBackdrop();
      clearBackdropPrefix();
      clearRetainedBackground();
      clearRadialBase();
      svgPaths.clear();
      for (const paint of gradientMaskPaints.values()) paint.delete();
      gradientMaskPaints.clear();
      for (const image of gradientMaskImages.values()) image.delete();
      gradientMaskImages.clear();
      clearMaskedFills();
      gradientMaskPixels = 0;
      gradientMaskCandidates.clear();
      for (const entry of blurredFills.values()) entry.image.delete();
      blurredFills.clear();
      clearFilteredImages();
      blurCandidates.clear();
      blurredFillBytes = 0;
      rasterReadback.dispose();
      canvasComposer.close();canvasLayers=null;canvasPixels=new WeakMap();clippedCanvasPixels=new WeakMap();
      clearPaintParagraphs();
      clearMeasureBuilders();
      documentFonts.dispose();
      fontFacesBySource.clear();
      closeDocumentWindow(page.window, embedded);
      shadowStyleSheets.clear();
      changedShadowHosts = null;
      styleChanges.shadowTouches.clear();
      observedShadowRoots = [];
      for (const image of page.decodedImages) releaseDecodedImage(image);
      page.decodedImages = [];
      page.imageElements.clear();
      page.scriptImages.clear();
      disposeBackgrounds();
    },
  };

  // ensureFrame synchronously loads its initial blank after installing the
  // iframe's scripting mode and window state. Paint that document only once.
  if (initializeBlank) {
    replaceDocument("", "about:blank");
    render();
  }
  return api;

  /** Fetches the document's linked stylesheets (in parallel), then lists all its sheets. */
  async function loadStyleSheets(document, documentUrl, linkSheets, initial) {
    const pending = [];
    collectStyleSheets(document, documentUrl, linkSheets, pending, initial);
    await Promise.all(pending);
    return collectStyleSheets(document, documentUrl, linkSheets);
  }

  // Prefetches use the document's Fetch client, without delaying layout
  // or load. Only the completion and timing travel back from the cache.
  function prefetchLink(element,documentUrl) {
    const href=element.getAttribute('href');
    if(!href){linkPrefetches.delete(element);return;}
    const base=element.baseURI||documentUrl, doc=element.ownerDocument;
    const last=linkPrefetches.get(element);
    if(last&&last.doc===doc&&last.href===href&&last.base===base)return;
    // Changes to crossorigin alone don't trigger a second prefetch.
    const entry={doc,href,base}, cors=element.getAttribute('crossorigin');
    linkPrefetches.set(element,entry);
    let target;
    try {target=new URL(href,base);} catch {return;}
    const started=hostPerformance.now(), generation=loadGeneration;
    const initiatorUrl=page.realm?.initiatorUrl?.()??page.url;
    const redirectPolicy=page.realm?.prefetchPolicy(target);
    const finish=(ok,timing)=>hostSetTimeout(()=>{
      if(generation!==loadGeneration||doc!==page.document)return;
      if(page.scripting!=='off')addResourceTiming({name:target.href,kind:'link',initiatorUrl,started,
        end:hostPerformance.timeOrigin+hostPerformance.now(),...timing});
      if(!element.isConnected||element.ownerDocument!==doc||linkPrefetches.get(element)!==entry||
        element.getAttribute('href')!==href||!prefetchRelation.test(element.getAttribute('rel')))return;
      const event=new page.window.Event(ok?'load':'error');
      if(page.realm)page.realm.dispatch(element,event);
      else element.dispatchEvent(event);
    },0);
    if(redirectPolicy===false){finish(false);return;}
    const job=pageFetch({url:target.href,method:'GET',prefetch:true,redirectPolicy,
      mode:cors===null?'no-cors':'cors',referrerPolicy:policyFor(element),
      credentials:cors===null||cors.toLowerCase()==='use-credentials'?'include':'same-origin'});
    job.then(async response=>{
      if(generation===loadGeneration&&response.cookieState)acceptCookies(response);
      const timing=await job.finished;
      finish(!job.finished||!!timing,timing);
    },()=>finish(false));
  }

  /**
   * The document's style sheets as they are now, in document order: each
   * <style>'s current text and each loaded <link rel=stylesheet>. Sheets that
   * scripts add later count too; a link not fetched yet is requested (its
   * promise goes to `pending`) and redraws the page when it arrives.
   */
  function collectStyleSheets(document, documentUrl, linkSheets, pending = null, initial = null) {
    const sheets = [];
    const elements = initial ?? (resourceElements && (document === page.document || document.host && document.ownerDocument === page.document)
      ? resourceElements.get("sheets", document) : queryResourceElements(document,'sheets'));
    for (const element of elements) {
      const relation = element.localName === 'link' ? element.getAttribute('rel') ?? '' : '';
      if (relation && prefetchRelation.test(relation)) {
        if (parsedStyleDocuments.has(element.ownerDocument) || page.scripting === 'off')
          prefetchLink(element, documentUrl);
        if (!/(?:^|\s)(?:stylesheet|preload)(?:\s|$)/i.test(relation)) continue;
      }
      if (!isCssStyleSheet(element)) continue;
      if (element.localName === "style") {
        if (styleSheetMatches(element)) sheets.push(sheetText(element, element.textContent ?? ""));
        continue;
      }
      // A disabled link is fetched when enabled; nonmatching media may be
      // fetched now, but must never contribute rules to the screen cascade.
      if (element.hasAttribute("disabled")) continue;
      const href = element.getAttribute("href");
      if (!href) continue;
      const base = element.baseURI || documentUrl;
      const loaded = linkSheets.get(element);
      // Synchronous geometry reads repeatedly collect the same links.
      // Reuse resolution only while both URL inputs and the stylesheet
      // relation match. Media, disabled state and CSSOM remain live.
      if (loaded && loaded.href === href && loaded.base === base && loaded.relation === relation) {
        if (loaded.text !== null && styleSheetMatches(element)) sheets.push(sheetText(element, loaded.text));
        continue;
      }
      // A preload alone never participates in the cascade. Repeated layout
      // reads can skip URL resolution until the link or its base changes.
      let preload = stylePreloads.get(element);
      if (preload && preload.document === element.ownerDocument && preload.href === href
          && preload.base === base && preload.relation === relation) continue;
      let url;
      try { url = new URL(href, base).href; } catch { continue; }
      const rel = relation.toLowerCase().split(/\s+/);
      const verification=resourceChecks(element);
      if (preload?.url !== url || preload.document !== element.ownerDocument ||
          preload.verification?.integrity!==verification?.integrity || preload.verification?.crossOrigin!==verification?.crossOrigin) preload = null;
      if (!rel.includes("stylesheet")) {
        if (!preload && rel.includes("preload") && element.getAttribute("as")?.toLowerCase() === "style"
            && (parsedStyleDocuments.has(element.ownerDocument) || page.scripting === "off")) {
          const request = fetchResource(url, "stylesheet", false, false, null, false, false, "link", policyFor(element), page.transient, null, verification);
          const entry = {url, href, base, relation, document:element.ownerDocument, request, verification};
          stylePreloads.set(element, entry);
          const notify = ok => {
            if (element.ownerDocument !== page.document || !element.isConnected || stylePreloads.get(element) !== entry
                || !element.relList.contains("preload") || element.href !== url) return;
            element.dispatchEvent(new page.window.Event(ok ? "load" : "error"));
          };
          request.then(response => notify(response.ok), () => notify(false));
        }
        continue;
      }
      const applies = styleSheetMatches(element);
      if (loaded?.url === url) {
        if (applies && loaded.text !== null) sheets.push(sheetText(element, loaded.text));
        continue;
      }
      const entry = { url, href, base, relation, text: null };
      linkSheets.set(element, entry);
      const request = (preload?.request ?? fetchResource(url, "stylesheet", false, false, null, false,
        Boolean(pending && applies && document.head?.contains(element)), "stylesheet", policyFor(element), page.transient, null, verification)).then((response) => {
        // Its url()s are relative to the sheet, not to the document.
        if (response.ok) {
          entry.text = absolutizeStyleSheetUrls(new (engineGlobal("TextDecoder"))().decode(response.body), response.url || url);
          entry.responseURL = response.url || url;
          entry.originClean = originOf(entry.responseURL) === originOf(documentUrl);
        }
      }, () => {
        // A failed stylesheet must not prevent the document itself from loading.
      }).then(() => {
        if ((document.ownerDocument ?? document) !== page.document || linkSheets.get(element) !== entry) return;
        fontSheets = null; // A newly completed sheet also invalidates FontFaceSet's CSS-only checkpoint.
        page.dirty = true;
        scheduleFrame();
        element.dispatchEvent(new page.window.Event(entry.text === null ? "error" : "load"));
      });
      pending?.push(request);
    }
    return adoptedSheetTexts(document, sheets);
  }

  /** The current sheet list, the same array while nothing changed (the style engine caches parsed rules by it). */
  function currentStyleSheets() {
    if (!page.linkSheets) return page.styleSheets;
    const sheets = collectStyleSheets(page.document, page.url, page.linkSheets);
    const previous = page.styleSheets;
    if (previous.length === sheets.length && sheets.every((sheet, index) => sheet === previous[index])) return previous;
    return page.styleSheets = sheets;
  }

  function currentShadowStyleSheets() {
    const roots = resourceElements?.shadowRoots() ?? [];
    const changedRoots = roots.length !== observedShadowRoots.length || roots.some((root, index) => root !== observedShadowRoots[index]);
    if (changedRoots && styleChanges.observer) {
      const previous = new Set(observedShadowRoots);
      const current = new Set(roots);
      const options = {subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true};
      if (observedShadowRoots.some(root => !current.has(root))) {
        // MutationObserver has no per-target disconnect. Re-register only
        // when a scope disappears, preserving records from the previous set.
        styleChanges.records.push(...styleChanges.observer.takeRecords());
        styleChanges.observer.disconnect();
        styleChanges.observer.observe(page.document, options);
        previous.clear();
      }
      for (const root of roots) if (!previous.has(root)) styleChanges.observer.observe(root, options);
      observedShadowRoots = roots;
    }
    const next = new Map();
    const changedHosts = new Set();
    for (const root of roots) {
      const sheets = page.linkSheets ? collectStyleSheets(root, page.url, page.linkSheets) : inlineStyleSheets(root);
      const previous = shadowStyleSheets.get(root);
      if (!previous || previous.length !== sheets.length || sheets.some((sheet, index) => sheet !== previous[index])) changedHosts.add(root.host);
      next.set(root, sheets);
    }
    for (const root of shadowStyleSheets.keys()) if (!next.has(root)) changedHosts.add(root.host);
    if (changedHosts.size) scopedAttributes = null;
    changedShadowHosts = changedHosts.size ? changedHosts : null;
    return shadowStyleSheets = next;
  }

  function imageInitiator(element) {
    return element.tagName==='INPUT'?'input':isSvgImageElement(element)?'svg-image':'image';
  }
  async function loadImageResources(document, documentUrl, initial) {
    setImageEnvironment(document,page);
    const map = new WeakMap();
    const decoded = [];
    const entries = [], failures = [];
    await Promise.all((initial ?? queryResourceElements(document,'images')).map(async (element) => {
      const {src,density} = imageSelection(element);
      if (src!=null && lazyImage(element) && deferImage(element,src,parserBaseURL(element))) return;
      if (!src) {
        if (src==='') failures.push({element,src,credentials:imageCrossOrigin(element)});
        return;
      }
      beginImageLoad(element, src);
      const credentials = imageCrossOrigin(element);
      try {
        const request = loadImageResource(document, new URL(src, parserBaseURL(element) || documentUrl).href, credentials, policyFor(element),
          null, element, null, imageInitiator(element),density);
        const resource=await parserImageLoad(element,src,credentials,request);
        if (!resource) return;
        // decode() resolves only once the renderer has installed these pixels
        // (replaceParsedDocument/awaitImages), so drawImage can use them then.
        map.set(element, resource);
        decoded.push(imageOwner(resource));
        entries.push({ element, src, resource });
      } catch {
        // Broken images keep their fallback replaced-element dimensions.
        failures.push({element,src,credentials});
      }
    }));
    return { map, decoded, entries, failures };
  }

  // Local child documents share this process's CanvasKit. Foreign documents
  // stay in isolated renderers. Both paint into a viewport-sized resource.

  // HTML iframe processing keeps the initial blank document available
  // while the navigation waits for intersection. The pending request is
  // replaced only by a new source or an explicit navigation.
  function canDeferFrame(element) {
    return page.scripting!=='off' && element.tagName==='IFRAME' &&
      element.getAttribute('loading')?.toLowerCase()==='lazy';
  }
  function deferFrame(frame) {
    if (!canDeferFrame(frame.element) || isAboutBlank(frame.source)) return false;
    frame.lazyNavigation=true;
    frame.deferredSource={policy:policyFor(frame.element)};
    frame.silentInitialLoad=true;
    if (page.realm) page.realm.observeLazy(frame.element,resumeFrame);
    else parserLazyFrames.add(frame);
    return true;
  }
  function resumeFrame(element) {
    const frame=frames.get(element);
    if (!frame?.deferredSource || !element.isConnected) return;
    if (frameSourceRevision(element)!==frame.sourceRevision) {
      // syncFrames will select the replacement on the next layout.
      page.dirty=true;
      scheduleFrame();
      return;
    }
    void loadFrame(frame,frame.source,{lazy:true,policy:frame.deferredSource.policy});
  }
  function cancelDeferredFrame(frame) {
    if (!frame.deferredSource) return;
    parserLazyFrames.delete(frame);
    page.realm?.observeLazy(frame.element,null);
    frame.deferredSource=null;
  }
  function startParsedFrames(script) {
    for (const frame of parserLazyFrames) {
      const element=frame.element;
      if (script && (element.compareDocumentPosition(script)&2)) continue;
      parserLazyFrames.delete(frame);
      if (!element.isConnected || frames.get(element)!==frame) continue;
      // Earlier parser-blocking scripts may have changed the fallback base.
      frame.source=frameSource(element,parserBaseURL(element));
      if (canDeferFrame(element)) page.realm.observeLazy(element,resumeFrame);
      else resumeFrame(element);
    }
  }

  /** Brings the frames in line with the document's iframes: their documents and sizes. */
  function syncFrames() {
    const document = page.document;
    const elements = document ? resourceElements.get("frames") : [];
    if(objectResources.size)objectResources.prune();
    if (!elements.length && !frames.size) return;
    const boxes = frameBoxes();
    for (const [element, frame] of frames) {
      if (!element.isConnected || element.ownerDocument !== document) disposeFrame(frame);
    }
    for (const element of elements) {
      if(embeddedElement(element)){
        if(page.loading&&page.scripting!=='off'&&!parsedStyleDocuments.has(document)){
          deferredObjects=true;
          continue;
        }
        objectResources.update(element);
        if(!frames.has(element))continue;
      }
      const box = boxes.get(element) ?? null;
      const width = Math.max(1, Math.round(box?.width ?? 300));
      const height = Math.max(1, Math.round(box?.height ?? 150));
      const scale = page.deviceScaleFactor;
      const frame = frames.get(element) ?? ensureFrame(element, { width, height, scale });
      page.resources.set(element, frame.holder);
      // Setting the name attribute names the frame (HTML §4.8.5).
      const nameAttribute = element.getAttribute("name");
      if (nameAttribute !== frame.nameAttribute) {
        frame.nameAttribute = nameAttribute;
        frame.window.setName(nameAttribute ?? "");
      }
      frame.box = box;
      if (box && frame.pendingPaint) showFrame(frame, frame.pendingPaint);
      if (!frame.size || frame.size.width !== width || frame.size.height !== height || frame.size.scale !== scale) {
        frame.size = { width, height, scale };
        // Renderer creation is synchronous. A geometry/style read must see
        // the new embedded viewport before returning to page script.
        if(frame.remote)frame.remote.resize(frame.size);
        else frame.renderer.resize(width, height, scale);
      }
      // srcdoc is compared as the attribute's own string, never copied: a large preview
      // would otherwise cost a copy of itself on every frame.
      const sourceRevision = frameSourceRevision(element);
      const source = element.tagName==='IFRAME' && sourceRevision===frame.sourceRevision
        ? frame.source : frameSource(element);
      const srcdoc = source === "about:srcdoc" ? element.getAttribute("srcdoc") : null;
      if (source !== frame.source || srcdoc !== frame.srcdoc || sourceRevision !== frame.sourceRevision) {
        frame.sourceRevision = sourceRevision;
        frame.source = source;
        frame.srcdoc = srcdoc;
        if (!deferFrame(frame)) void loadFrame(frame, source);
      } else if (frame.deferredSource && !canDeferFrame(element)) resumeFrame(element);
    }
  }

  /** The frame of an iframe of this document, made on first need (a script may post to it at once). */
  function ensureFrame(element, initialViewport = null) {
    if (disposedRenderer) return null;
    let frame = frames.get(element);
    if (frame) return frame;
    if (!frameElement(element) || !element.isConnected || element.ownerDocument !== page.document) return null;
    const object=embeddedElement(element)&&objectResources.get(element);
    if(embeddedElement(element)&&object?.state!=='document')return null;
    frame = { element, renderer: null, ready: null, source: undefined, token: 0, size: initialViewport, box: null,
      window: windowHandle(ownWindow, element.getAttribute("name") ?? "", element), holder: { width: 0, height: 0, image: null } };
    if(object)frame.holder.embedded='document';
    frame.window.redirected=()=>frame.remote?.handle;
    frame.nameAttribute = element.getAttribute("name");
    frames.set(element, frame);
    if(!object)frame.unobserveDisconnect = observeFrameDisconnect(element, () => disposeFrame(frame));
    page.resources.set(element, frame.holder);
    // Made at once, as is its initial about:blank document (HTML §4.8.5): a
    // script can use its contentWindow as soon as the iframe is inserted.
    const renderer = buildPageRenderer({
      renderMinInterval,
      fetchResource: rawFetchResource,
      createIDBScope, webStorage, sharedChannel, serviceChannel,contextChannel,virtualMedia,
      requestNavigation: (url, downloadName, fragmentFrom = null, post = null, history) =>
        followFrameNavigation(frame, url, downloadName, fragmentFrom, post, history),
      requestDownload,
      reportError,
      pageFetch,
      dialog,syncTransport:syncFetch,
      clipboardRead,
      clipboardWrite,
      clipboardReadInput,
      clipboardWriteInput,
      webSockets,
      setCookie,transientState,
      documentCookies:primaryCookies,
      inheritedCookieUrl: cookieUrl,
      consoleMessage,onAnnouncement,
      onFrame: (update) => {if(!frame.remote)showFrame(frame, update)},
      onLifecycle: (name, generation) => frameLifecycle(frame, name, generation),
      videoDecoder,
      rewriteScript,
      mobile,
      embedded: true,
      ancestorVisibility(rectangle) {
        if (page.dirty) rebuildRenderTree('frame intersection visibility');
        refreshPaintResources();
        const bounds=viewportBounds(element);
        if (!bounds) return false;
        const sx=bounds.width/(frame.size?.width||bounds.width),sy=bounds.height/(frame.size?.height||bounds.height);
        const left=Math.max(0,bounds.left+rectangle.left*sx),top=Math.max(0,bounds.top+rectangle.top*sy);
        const right=Math.min(page.width,bounds.left+rectangle.right*sx),bottom=Math.min(page.height,bounds.top+rectangle.bottom*sy);
        const rect={left,top,right,bottom,width:right-left,height:bottom-top};
        return ancestorVisibility(rect) && intersectionVisibility(page.renderTree,page.displayList,element,rect,viewport);
      },
      prepareStyleRead: () => {
        prepareStyleRead?.();
        if (!disposedRenderer && page.dirty) rebuildRenderTree("iframe style query", true);
      },
      initialViewport,
      frameWindow: frame.window,
      cancelPendingNavigation() {
        if (frame.pendingDocument===frame.token) ++frame.token;
      },
      sandboxFlags: () => frame.sandbox,
    }, loadedGraphics, false);
    frame.sandbox = sandboxTokens(element);
    // Page scripts in "host" mode share one global object; a frame's scripts need their own.
    renderer.setScripting(frameScripting());
    renderer.setUserAgent(page.userAgent);
    renderer.setInitScripts(page.initScripts ?? []);
    frame.renderer = renderer;
    frame.ready = Promise.resolve(renderer);
    frame.source = frameSource(element);
    frame.sourceRevision = frameSourceRevision(element);
    const initialBlank = isAboutBlank(frame.source);
    frame.loading = renderer.loadDocument({url:initialBlank ? frame.source : "about:blank",initialAboutBlank:true,
      inheritedUpgrade:upgradeInsecure(),contentPolicies:inheritedPolicies(),reportPolicies:page.reportPolicies,inheritedBase:page.document.baseURI,prerendering:page.prerendering,tabHidden:page.tabHidden,
      isolation:frame.sandbox&&!frame.sandbox.has('allow-same-origin')?null:page.isolation,
      credentialless:page.credentialless||element.hasAttribute('credentialless'),
      inheritedReferrerSource:requestSource(),referrerPolicy:policyFor()}).then((generation) => {
      frame.generation = generation;
      frame.initialGeneration = generation;
    });
    // Then its src, at once: syncFrames only adjusts the size later. A frame
    // without one keeps its initial document, whose load the iframe fires;
    // otherwise only its src's load is fired.
    frame.srcdoc = frame.source === "about:srcdoc" ? element.getAttribute("srcdoc") : null;
    frame.silentInitialLoad = !initialBlank;
    if (!initialBlank && deferFrame(frame)) return frame;
    // Building the initial render tree discovers srcdoc frames before the
    // parser's blocking scripts have even started. Keep their initial blank
    // window accessible until the parent has finished those script steps.
    if (frame.source === "about:srcdoc" && page.loading && !page.realm && page.scripting !== "off")
      frame.parserSrcdoc = true;
    else if (!initialBlank) {
      void loadFrame(frame,frame.source,object?{prepared:object.response}:undefined);
      if(object)object.response=null;
    }
    return frame;
  }

  /** Each rendered iframe's content box, in document coordinates. */
  function frameBoxes() {
    const cached = frameBoxCache.get(page.layout);
    if (cached && cached.tree === page.renderTree) return cached.boxes;
    const boxes = new Map();
    if (!page.layout || !page.renderTree) return boxes;
    for (const fragment of page.layout.fragments) {
      for (const run of fragment.runs) {
        if (run.type !== "image") continue;
        const element = page.renderTree.nodesById.get(run.nodeId)?.domNode;
        if (frameElement(element)) {
          boxes.set(element, { x: run.x, y: run.y ?? fragment.y, width: run.width, height: run.height });
        }
      }
    }
    frameBoxCache.set(page.layout, {tree:page.renderTree, boxes});
    return boxes;
  }

  /**
   * The sandboxing flags an iframe's sandbox attribute sets (HTML §4.8.5): null without the
   * attribute, otherwise its allow-* tokens, case-insensitively. They are read when the
   * frame navigates, so a change applies to the next document, as the standard says.
   */
  function sandboxTokens(element) {
    const value = element.getAttribute("sandbox");
    if (value == null) return sandboxFlags();
    const local=new Set(value.toLowerCase().split(/[\t\n\f\r ]+/).filter(token=>token.length<=128&&/^allow-[a-z-]+$/.test(token)));
    return new Set(combineSandbox(sandboxFlags(),local));
  }

  // A sandboxed frame without allow-scripts runs no script (the sandboxed scripts flag).
  function frameScripting() {
    // The document's active flag set determines whether page scripts can run.
    // Keep its renderer mode for DOM access by an authorized parent.
    return page.configuredScripting === 'ses' ? 'ses' : 'off';
  }

  // Both physical clicks and script activation must respect the embedder's
  // navigation policy. Same-document scrolling needs no scripting realm.
  function followFrameNavigation(frame, url, downloadName = null, fragmentFrom = null, post = null, history) {
    if (downloadName !== null || frames.get(frame.element) !== frame) return;
    if (frame.deferredSource && history?.type==='reload') {
      resumeFrame(frame.element);
      return;
    }
    // The submitting document owns the request origin, not the parent which
    // hosts this frame loader. Only a downgrade is carried across the bridge.
    const opaqueOrigin = frame.window.origin() === "null";
    if (frame.element.hasAttribute("data-buninu-navigation") && page.realm && page.window) {
      // No host prototype or callable is exposed through the event payload.
      const detail = Object.assign(Object.create(null), {url: String(url)});
      if (page.realm.dispatch(frame.element,
          new page.window.CustomEvent("buninu-navigation", {cancelable: true, detail}), detail)) return;
    }
    // Embedder navigation handlers may synchronously remove this context.
    if (fragmentFrom !== null || frames.get(frame.element) !== frame) return;
    if(url.startsWith('javascript:')){
      // Only the active local document can evaluate a Location navigation.
      // Fetching an object data/src attribute never enters this path.
      const token=frame.token;
      hostSetTimeout(()=>{
        const current=()=>frames.get(frame.element)===frame&&token===frame.token&&!frame.remote;
        if(!current())return;
        const document=frame.renderer.navigationDocument(url);
        if(!document||!current())return;
        ++frame.token;
        frame.navigation=frame.loading=frame.renderer.loadDocument(document).then(generation=>{frame.generation=generation;});
      },0);
      return;
    }
    void loadFrame(frame, url, {post, opaqueOrigin, history,...frame.renderer.navigationReferrer()});
  }

  /**
   * What an iframe shows: srcdoc wins over src (HTML §4.8.5 "process the iframe
   * attributes"), as an about:srcdoc document; otherwise its src resolved against the
   * page, or about:blank.
   */
  function frameSource(element,base=null) {
    if(embeddedElement(element))return objectResources.get(element)?.url??'about:blank';
    if (element.tagName==='IFRAME'&&element.hasAttribute("srcdoc")) return "about:srcdoc";
    const src = element.getAttribute("src")?.trim();
    if (!src) return "about:blank";
    try {
      return parseDocumentURL(src,base||element.baseURI||page.url,documentEncoding(element.ownerDocument)).href;
    } catch {
      return "about:blank";
    }
  }

  function isAboutBlank(url) {
    return /^about:blank(?:[?#]|$)/.test(url);
  }

  /** Cross-origin response bytes stay in an independent renderer. */
  function loadFrame(frame, url, options = {}) {
    cancelDeferredFrame(frame);
    frame.lazyNavigation=options.lazy===true;
    frame.silentInitialLoad = true;
    return frame.navigation = loadFrameDocument(frame,url,options);
  }

  async function loadFrameDocument(frame, url, {post=null,opaqueOrigin=false,policy=policyFor(frame.element),referrer=requestSource(),redirect,history,prepared}) {
    const token = ++frame.token;
    frame.pendingDocument=token;
    if (url.startsWith('javascript:') && frame.element.tagName==='IFRAME') {
      // A script URL runs in the target's current local realm and is
      // subject to that document's sandbox and script policy.
      const origin=ownWindow.origin();
      if (frame.remote || origin==='null' || frame.window.origin()!==origin) return;
      const replacement=frame.renderer.navigationDocument(url);
      if (!replacement || frame.token!==token || frames.get(frame.element)!==frame) return;
      frame.loading=frame.renderer.loadDocument(replacement).then(generation=>{frame.generation=generation;});
      return frame.loading;
    }
    // Prompt before starting the request. A traversal has already prompted
    // before its non-cancelable navigate event.
    if (!redirect && !frame.remote && history?.type!=='traverse' && frame.generation!==undefined &&
        frame.generation!==frame.initialGeneration) {
      frame.renderer.beforeUnload();
      if(token!==frame.token || frames.get(frame.element)!==frame)return;
    }
    frame.deferredActivation=null;
    if(frame.remote){
      frame.remote.dispose();
      frame.remote=null;
      frame.pendingPaint=null;
      if(frame.size)frame.renderer.resize(frame.size.width,frame.size.height,frame.size.scale);
    }
    const navigationStarted=hostPerformance.timeOrigin+hostPerformance.now();
    let document = { url: "about:blank", hideNonces:page.hideNonces, contentPolicies:page.contentPolicies,reportPolicies:page.reportPolicies };
    let target = null;
    if (url === "about:srcdoc") {
      // The srcdoc markup is the document; it fetches nothing to become one.
      document = { url: "about:srcdoc", hideNonces:page.hideNonces, contentPolicies:page.contentPolicies, reportPolicies:page.reportPolicies, source: frame.element.getAttribute("srcdoc") ?? "", contentType: "text/html", encoding: "UTF-8", status: 200, statusText: "" };
    } else try { target = new URL(url); } catch { /* blank */ }
    const inheritedUpgrade=upgradeInsecure();
    if(target&&inheritedUpgrade)upgradeInsecureURL(target);
    if (target && isAboutBlank(target.href)) document.url = target.href;
    // A blob URL only identifies bytes held in the creator's URL store.
    // Capture the entry now so revoking it after navigation started does
    // not invalidate the document. Never infer authority from its URL text.
    if(!redirect&&!post&&target?.protocol==='blob:'){
      const stored=page.realm?.blobEntry?.(target.href.split('#')[0]);
      if(prepared||stored?.kind==='blob'){
        const creator=ownWindow.origin();
        const resource=prepared??await readBlobResource(stored.blob);
        if(frame.token!==token||frames.get(frame.element)!==frame)return;
        const shown=displayDocument({url:target.href,...resource,allowPdf:false});
        document={url:target.href,source:shown.source,contentType:shown.contentType,encoding:shown.encoding,
          blobOrigin:creator,hideNonces:page.hideNonces, contentPolicies:page.contentPolicies,reportPolicies:page.reportPolicies,isolation:page.isolation,referrerPolicy:policyFor()};
      }
    }
    const credentialless=page.credentialless||frame.element.hasAttribute('credentialless');
    // A hidden page cannot contact a third-party iframe. Keep the pending
    // navigation on that frame only until activation, removal or replacement.
    const hiddenSandbox=page.prerendering&&sandboxTokens(frame.element);
    if(page.prerendering&&target&&['http:','https:'].includes(target.protocol)&&
        (redirect||target.origin!==ownWindow.origin()||hiddenSandbox&&!hiddenSandbox.has('allow-same-origin'))){
      frame.deferredActivation={url,options:{post,opaqueOrigin,policy,referrer,redirect},token};
      return;
    }
    const foreign=target&&['http:','https:'].includes(target.protocol)&&(redirect||target.origin!==ownWindow.origin());
    const objectItem=objectResources.get(frame.element);
    if(objectItem&&target&&!prepared&&!redirect&&url!==objectItem.url){
      const policy=page.realm?.objectPolicy(target);
      if(policy===false){objectResources.failed(frame.element);return;}
      objectItem.policy=policy;
    }
    if(foreign&&page.configuredScripting==='ses'&&contextChannel){
      const sandbox=sandboxTokens(frame.element);
      const current=()=>frame.token===token&&frames.get(frame.element)===frame;
      const load=()=>hostSetTimeout(()=>{
        if(!current()||!page.realm)return;
        dispatchFrameLoad(frame);
        refresh();
      },0);
      // Only an isolated child receives foreign response bytes. Its sandbox
      // belongs to the destination. Form Origin comes from the initiator.
      const objectPolicy=objectResources.get(frame.element)?.policy;
      const remote=contextChannel.open(ownWindow,{url:target.href,frame:true,destination:frame.element.localName,
        redirectPolicy:objectPolicy?.redirects,inheritedUpgrade,credentialless,redirect,name:frame.window.name(),
        frameSource:frameSource(frame.element),
        allow:frameAllow(frame.element),sandbox:sandbox?[...sandbox]:null,post,opaqueOrigin:opaqueOrigin||ownWindow.origin()==='null',
        size:frame.size??undefined,referrer,referrerPolicy:policy},{
        violation:index=>{if(current())objectPolicy?.onViolation(index);},
        image:bytes=>{if(current())void objectResources.image(frame.element,bytes);},
        load,closed:()=>{if(embeddedElement(frame.element)){if(current())objectResources.failed(frame.element);}else load();},
        paint:({width,height,pixels})=>{
          if(current())showFrame(frame,{bitmap:{width,height,pixels}});
        },
      });
      if(remote){
        frame.remote=remote;
        // Keep the local browsing context as the WindowProxy identity
        // when the active document moves to another renderer.
        remote.handle.frameWindow=frame.window;
        // Retire the previous local realm while keeping the initial renderer
        // available if the frame subsequently navigates back to our origin.
        if(frame.generation!==undefined&&frame.generation!==frame.initialGeneration)
          frame.loading=frame.renderer.loadDocument({url:'about:blank',inheritedBase:page.document.baseURI});
        frame.loading=remote.loaded;
        await remote.loaded;
        return;
      }
    }
    // A foreign document must never appear to be a local blank child when
    // isolated contexts are unavailable or creation was refused.
    if(foreign&&objectItem){objectResources.failed(frame.element);return;}
    if (!redirect && target && (target.protocol === 'data:' || ["http:", "https:"].includes(target.protocol) && target.origin === ownWindow.origin())) {
      try {
        const transient=credentialless&&!transientState.isolatedHost;
        const initiator=elementInitiators.get(frame.element);
        elementInitiators.delete(frame.element);
        const kind=frame.element.localName;
        const response = prepared??await fetchResource(target.href,kind,false,false,post,opaqueOrigin,false,kind,policy,transient,
          initiator&&initiator.src===frame.element.getAttribute('src')?initiator.source:null,
          {referrer,...(embeddedElement(frame.element)?{redirectPolicy:objectResources.get(frame.element)?.policy}:null)});
        if (token!==frame.token || frames.get(frame.element)!==frame) return;
        if (response.status===204 || response.status===205 || response.attachment ||
            response.headers?.some(([name,value])=>name.toLowerCase()==='content-disposition' && isAttachment(value))) {
          frame.pendingDocument=null;
          return;
        }
        if(response.frameRedirect){
          if(frame.token!==token||frames.get(frame.element)!==frame)return;
          return loadFrameDocument(frame,url,{policy,referrer,redirect:response.frameRedirect});
        }
        const contentType = response.contentType || 'text/html';
        const metadata = xhrResponseMetadata(contentType);
        let source, encoding = 'UTF-8', xmlError = null;
        if (isXMLMimeType(metadata.essence)) {
          try {
            source = decodeXHRResponse(response.body,'document',metadata,{fatal:true});
            encoding = xhrResponseEncoding(response.body,'document',metadata,{fatal:true});
          } catch { source = '';xmlError = 'Invalid XML response encoding'; }
        } else ({source,encoding} = decodeHTML(response.body,contentType,documentEncoding(page.document)));
        document = {
          url: response.url || target.href,
          source,contentType,encoding,xmlError,
          navigationTiming: response.resourceTiming,
          status: response.status,
          statusText: response.statusText ?? "",
          cookie: (transient?transientCookies():documentCookies).get(target.href),
          cookieState: response.cookieState,
          referrer: response.referrer ?? "",
          referrerPolicy: response.referrerPolicy ?? responseReferrerPolicy(response.headers),
          refreshHeader: response.refreshHeader ?? new Headers(response.headers).get("refresh"),
          hideNonces: response.hideNonces ?? hasHeaderPolicy(response.headers),
          contentPolicies: response.contentPolicies ?? responseContentPolicies(response.headers),
          reportPolicies: response.reportPolicies ?? responseContentPolicies(response.headers,true),
          sandbox: response.sandbox ?? responseSandbox(response.headers),
          serviceController:opaqueOrigin?null:response.serviceController,
          isolation:response.isolation&&{...response.isolation,isolated:!!page.isolation?.isolated&&
            !!response.isolation.embedder&&response.isolation.allowed&&!opaqueOrigin},
          permissionsPolicy: response.permissionsPolicy ?? (response.headers??[]).filter(([name])=>name.toLowerCase()==='permissions-policy').map(([,value])=>value).join(', '),
        };
      } catch (error) {
        trace?.(`${page.url}: iframe ${target.href} not shown: ${error?.message ?? error}`);
      }
    }
    if (isAboutBlank(document.url) || document.url === "about:srcdoc") {
      if(!opaqueOrigin)document.isolation=page.isolation;
      document.inheritedBase = page.document.baseURI;
      document.referrerPolicy = policyFor();
      document.inheritedReferrerSource = requestSource();
    }
    if(/^(?:about|data|blob):/i.test(document.url)){
      document.contentPolicies=inheritedPolicies();
      document.reportPolicies=page.reportPolicies;
    }
    document.inheritedUpgrade=inheritedUpgrade;
    const timing = document.navigationTiming;
    document.navigationTiming = {...timing, timeOrigin:navigationStarted,
      responseEnd:timing?.end ?? hostPerformance.timeOrigin + hostPerformance.now()};
    const renderer = await frame.ready;
    if (!renderer || token !== frame.token || frames.get(frame.element) !== frame) return;
    if (frame.generation!==undefined && frame.generation!==frame.initialGeneration) {
      // Never send a history snapshot to an isolated renderer. The receiving
      // realm checks its effective origin again after applying sandbox flags.
      const origin=frame.window.origin();
      if (origin!=='null' && !opaqueOrigin && origin===ownWindow.origin() &&
          (new URL(document.url).origin===origin || isAboutBlank(document.url) || document.url==='about:srcdoc')) {
        document.historySeed=renderer.nextHistory(document.url,history);
        if (history?.type==='reload') document.navigationTiming.type='reload';
        if (history?.type==='traverse') document.navigationTiming.type='back_forward';
      }
    }
    // The flags in force are those of the attribute when the frame navigates.
    frame.sandbox = sandboxTokens(frame.element);
    renderer.setScripting(frameScripting());
    frame.pendingDocument=null;
    document.credentialless=credentialless;
    document.prerendering=page.prerendering;
    document.tabHidden=page.tabHidden;
    frame.loading = renderer.loadDocument(document).then((generation) => { frame.generation = generation; });
    await frame.loading;
  }

  /** A frame's document painted: its viewport becomes the iframe's image. */
  function showFrame(frame, update) {
    if (frames.get(frame.element) !== frame) return;
    // A connected iframe still runs and lays out its own document while
    // display:none. Keep its latest immutable tile until the parent has a
    // box to paint, avoiding image uploads and parent-wide invalidations.
    if (!frame.box) {
      frame.pendingPaint = update;
      return;
    }
    frame.pendingPaint = null;
    const { tile, scroll, viewport: size } = update;
    const { pixels, width, height } = update.bitmap??cropViewport(tile, scroll.x, scroll.y, size.width, size.height);
    const image = CanvasKit.MakeImage({
      width, height, alphaType: CanvasKit.AlphaType.Unpremul, colorType: CanvasKit.ColorType.RGBA_8888,
      colorSpace: CanvasKit.ColorSpace.SRGB,
    }, pixels, width * 4);
    if (!image) return;
    const first = !frame.holder.image;
    frame.holder.image?.delete();
    Object.assign(frame.holder, { width, height, image });
    framesVersion++;
    // The display list leaves out images that have nothing to show yet.
    if (first && page.layout) page.displayList = paintList();
    page.needsPaint = true;
    if (!framePaintTimer) {
      framePaintTimer = hostSetTimeout(() => {
        framePaintTimer = null;
        if (page.needsPaint && !page.loading) render();
      }, 16);
    }
  }

  function dispatchFrameLoad(frame) {
    // document.open() in this handler must not recursively fire iframe load.
    frame.window.iframeLoadInProgress = true;
    try { page.realm.dispatch(frame.element, new page.window.Event("load")); }
    finally { frame.window.iframeLoadInProgress = false; }
  }

  /** A frame's document reached DOMContentLoaded or load: the iframe fires load. */
  function frameLifecycle(frame, name, generation) {
    if (name !== "load" || frame.remote || frames.get(frame.element) !== frame) return;
    const token = frame.token;
    // The initial empty document completes synchronously inside loadDocument.
    // A later document.open/write/close can reuse its generation and still
    // needs a separate load, even if the initial one was already delivered.
    const initial = !frame.loading;
    hostSetTimeout(() => void frame.loading?.then(() => {
      if (frame.token !== token || frame.generation !== generation || frames.get(frame.element) !== frame || !page.realm) return;
      // A pending src/srcdoc change can precede the next syncFrames pass.
      if (frameSourceRevision(frame.element) !== frame.sourceRevision) return;
      if (initial && frame.silentInitialLoad) return;
      if(embeddedElement(frame.element)){
        const size=frame.renderer.embeddedSize();
        if(size||frame.holder.intrinsic){
          frame.holder={...frame.holder,intrinsic:size};
          page.resources.set(frame.element,frame.holder);
          page.dirty=page.resourceLayoutDirty=true;
          rebuildRenderTree('intrinsic embedded size',true);
        }
      }
      dispatchFrameLoad(frame);
      refresh();
    }), 0);
  }

  function disposeFrame(frame) {
    if (frames.get(frame.element) !== frame) return;
    frames.delete(frame.element);
    cancelDeferredFrame(frame);
    frame.unobserveDisconnect?.();
    frame.token++;
    frame.remote?.dispose();
    frame.renderer?.hideDocument();
    // The renderer is created synchronously. Stop its realm and descendants
    // now: deferring to a promise lets a retained child Window queue tasks
    // after removal, before the parent's next rendering opportunity.
    frame.renderer?.dispose();
    frame.holder.image?.delete();
    frame.holder.image = null;
    frame.pendingPaint = null;
  }

  function disposeFrames() {
    deferredObjects=false;
    objectResources.clear();
    for (const frame of [...frames.values()]) disposeFrame(frame);
    hostClearTimeout(framePaintTimer);
    framePaintTimer = null;
  }

  /** The frame under a viewport point, with the point in the frame's own viewport. */
  function frameAt(element, x, y) {
    const frame = frames.get(element);
    if (!frame?.renderer || !frame.box) return null;
    const shift = scrollShift(element);
    return { frame, renderer:frame.remote??frame.renderer,
      x: x + viewport.x + shift.x - frame.box.x, y: y + viewport.y + shift.y - frame.box.y };
  }

  // ---- Scroll containers (CSS Overflow 3 §3). Elements with overflow other
  // than visible or clip scroll their content: the offsets live here, paint
  // moves the content by them (see paintEffects), and the wheel, scripts and
  // scrollIntoView change them.

  /** The page scrolls over its laid-out size and whatever overflows it (see displayList.extent). */
  function setContentSize() {
    const extent = page.displayList?.extent;
    viewport.setContentSize(Math.max(page.layout.width, extent?.width ?? 0), Math.max(page.layout.height, extent?.height ?? 0));
  }

  // A bitmap update cannot move an existing canvas. Retain its commands,
  // clips and hits while replacing every reference to the old snapshot.
  // New surfaces, resizes and alternate caret lists need a full rebuild.
  function refreshCanvasSnapshot(node) {
    if (page.dirty || viewport.resolveContentSize || caretLists) return false;
    const previous = page.resources.get(node);
    if (!previous || !displayList?.images.includes(previous)) return false;
    const current = presentedCanvasResource(node);
    if (!current || previous.width !== current.width || previous.height !== current.height) return false;
    page.resources.set(node, current);
    page.displayList = refreshImageSnapshots(displayList, previous, current);
    page.dirtyCanvas = null;
    page.animatedImagePaintDirty = false;
    return true;
  }

  function refreshPaintResources() {
    // Selecting text changes the overlay without necessarily invalidating
    // layout. Materialize omitted runs once and reuse them as the range moves.
    if (page.resourcePaintDirty || (displayList?.omittedSelectionText && page.window?.getSelection()?.isCollapsed===false) ||
        (page.dirtyCanvas && !refreshCanvasSnapshot(page.dirtyCanvas))) {
      page.displayList = paintList();
      page.resourcePaintDirty = false;
    } else if (page.animatedImagePaintDirty) {
      page.displayList = refreshImageSnapshots(page.displayList);
      page.animatedImagePaintDirty = false;
    }
  }

  function materializeLayoutDisplayList() {
    page.displayList = paintList();
  }

  function updateLayoutDisplayList(deferPaint,anchorOffsets = null) {
    page.resourcePaintDirty = false;
    page.dirtyCanvas = null;
    // Sticky constraints can move boxes even at zero scroll (e.g. bottom).
    // Such geometry must be materialized before the script's first read.
    const features=treePaintFeatures(page.renderTree);
    if (deferPaint) {
      page.hasSticky = features.sticky;
      if (page.hasSticky || features.snapAreas || snapContainers) deferPaint = false;
    }
    // A connected element can temporarily lose its scrolling box. Restore
    // the old offset before painting the new box, then clamp it against the
    // current content dimensions just like any other retained offset.
    if(page.suspendedScroll){
      for(const [element,offset] of page.suspendedScroll){
        if(!element.isConnected||element.ownerDocument!==page.document)page.suspendedScroll.delete(element);
        else{
          const style=styleEngine.get(element);
          if((style?.overflowScrollX||style?.overflowScrollY)&&layoutBoxOf(element)){
            page.elementScroll.set(element,offset);
            page.suspendedScroll.delete(element);
          }
        }
      }
      if(!page.suspendedScroll.size)page.suspendedScroll=null;
    }
    // Nonzero scroll offsets must be clamped before JS can observe them.
    if (deferPaint && !viewport.x && !viewport.y && !page.elementScroll.size) {
      viewport.resolveContentSize = materializeLayoutDisplayList;
      return;
    }
    viewport.resolveContentSize = null;
    page.displayList = paintList();
    if (clampElementScroll(anchorOffsets)) page.displayList = paintList();
    setContentSize();
    const anchored = anchorOffsets?.get(null);
    if (anchored && viewport.scrollTo(anchored.x,anchored.y) && features.sticky) page.displayList = paintList();
    if (resnap(features.snapAreas)) page.displayList=paintList();
  }

  function withoutCaret(lists) {
    if (!lists.hidden) {
      const descriptors = Object.getOwnPropertyDescriptors(lists.visible);
      descriptors.items.value = Object.freeze(lists.visible.items.filter(item => item.op !== 'border' ||
        lists.tree.nodesById.get(item.nodeId)?.domNode !== lists.caret));
      lists.hidden = Object.freeze(Object.defineProperties({}, descriptors));
    }
    return lists.hidden;
  }

  function paintList() {
    trace?.("building display list");
    // A full rebuild already snapshots every image at its current frame.
    page.dirtyCanvas = null;
    page.animatedImagePaintDirty = false;
    const features = treePaintFeatures(page.renderTree);
    page.hasSticky = features.sticky;
    for (const node of features.canvases) {
      const resource = presentedCanvasResource(node.domNode);
      if (resource) page.resources.set(node.domNode, resource);
      else page.resources.delete(node.domNode);
    }

    const focused = page.document?.[activeElementSymbol];
    const hiddenCaret = inputPresentation.get(focused)?.on === false ? inputCaretNode(focused) : null;
    page.stickyScrollX = viewport.x;
    page.stickyScrollY = viewport.y;
    const caret = inputCaretNode(focused);
    const qml = hasQmlDomImages(page.document);
    const list = buildDisplayList(page.layout, page.renderTree, page.resources, backgroundResource,
      scrollOffsetOf, page.deviceScaleFactor, qml ? hiddenCaret : null, viewport,
      page.window?.getSelection()?.isCollapsed===false, page.paintStage < 2 && page.scripting !== "off");
    caretLists = null;
    if (!qml && caret) {
      // The blink changes only the synthetic border. Build the other phase
      // on demand, sharing geometry and all unaffected paint records.
      caretLists = {element:focused, caret, tree:page.renderTree, visible:list, hidden:null};
      return hiddenCaret ? withoutCaret(caretLists) : list;
    }
    // qml handle begin: texture sources keep layout/input but paint through their texture
    if (qml) return filterQmlTextureSources(list, page.renderTree, null, page.document);
    // qml handle end
    return list;
  }

  function layoutViewport() {
    return layoutEngine.layout(page.renderTree, {
      html:htmlMetrics,measureText, fontMetrics, width: page.width, viewportHeight: page.height, x: 0, y: 0,
      scrollX:viewport.x, scrollY:viewport.y,
    });
  }

  function refreshStickyScroll() {
    const scroll = page.layout?.anchorScroll;
    if (scroll && (scroll.x !== viewport.x || scroll.y !== viewport.y)) {
      // Re-evaluate position-try against the visible anchor after scrolling.
      page.layout = layoutViewport();
      page.displayList = paintList();
      page.needsPaint = true;
      return;
    }
    if (!page.hasSticky || page.stickyScrollX === viewport.x && page.stickyScrollY === viewport.y) return;
    page.displayList = paintList();
    page.needsPaint = true;
  }

  function viewportAllowsUserScroll(axis) {
    const root=styleEngine.get(page.document?.documentElement);
    const body=styleEngine.get(page.document?.body);
    const style=root?.overflowX==="visible"&&root?.overflowY==="visible"&&body?.display!=="none" ? body??root : root;
    const overflow=axis==="x"?style?.overflowX:style?.overflowY;
    const scrolling=axis==="x"?style?.overflowScrollX:style?.overflowScrollY;
    return overflow!=="clip"||scrolling==="auto";
  }

  function scrollOffsetOf(element) {
    return element ? page.elementScroll.get(element) ?? null : null;
  }

  function untranslatedPosition(element,left,top){
    // Block layout folds relative offsets and transform translations into
    // its output. offsetTop/Left retain relative positioning but ignore
    // transforms, including those applied by ancestors.
    if(treePaintFeatures(page.renderTree).translated){
      for(let node=element;node;node=composedParentElement(node)){
        const style=styleEngine.get(node);
        if(!style?.translate&&!style?.transform)continue;
        const box=layoutBoxOf(node)?.box;
        if(!box)continue;
        for(const shift of [style.translate,style.transform])if(shift){
          left-=resolveLength(shift.x,box.width)||0;
          top-=resolveLength(shift.y,box.height)||0;
        }
      }
    }
    return {left,top};
  }

  /** The render node and layout box of an element, or null. */
  function layoutBoxOf(element) {
    return elementBox(page.renderTree, page.layout, element);
  }

  /**
   * A scroll container's scroll position and sizes (CSSOM View §6): its
   * padding box is the client area, its content's reach the scroll area.
   * Only scrollWidth/scrollHeight need the overflow of non-scrolling boxes.
   */
  function scrollerGeometry(element, measureSize = false) {
    const found = layoutBoxOf(element);
    if (!found) return null;
    // No layout box means no scrolling box. Avoid materializing lazy styles
    // in hidden/detached subtrees just to read their zero scroll dimensions.
    const style = element?.nodeType === 1 ? styleEngine.get(element) : null;
    const { node, box } = found;
    const root=element===page.document.body&&styleEngine.get(page.document.documentElement);
    if (!style?.overflowScrollX && !style?.overflowScrollY || root?.overflowX==='visible'&&root.overflowY==='visible') {
      return measureSize ? nonScrollingSize(page.layout, page.renderTree, node, box) : null;
    }
    const [borderTop, borderRight, borderBottom, borderLeft] = style.borderWidths ?? [0, 0, 0, 0];
    const padding = box.style?.padding ?? [0, 0, 0, 0];
    const client = {
      x: box.x + borderLeft,
      y: box.y + borderTop,
      width: Math.max(0, box.width - borderLeft - borderRight),
      height: Math.max(0, box.height - borderTop - borderBottom),
    };
    let extent;
    if (viewport.resolveContentSize) {
      const cached = scrollExtentsByLayout.get(page.layout);
      if (cached?.tree === page.renderTree) {
        // Several distinct containers can be measured in one layout. The
        // full list indexes all of them in a single pass.
        extent = cached.node === node ? cached.extent : page.displayList.scrollers.get(node.id);
      } else {
        extent = scrollExtentFor(page.layout, page.renderTree, node);
        scrollExtentsByLayout.set(page.layout, {tree: page.renderTree, node, extent});
      }
    } else extent = page.displayList?.scrollers?.get(node.id);
    // In-flow content gets the end padding; absolutely positioned boxes reach only as far as they do.
    // A reversed overflow axis has its scroll origin at the high edge.
    // The extent remains a positive size, while its CSSOM offsets are
    // negative. Measure only overflow reachable from that origin.
    const reverseX=reversedOverflowAxis(style,false),reverseY=reversedOverflowAxis(style,true);
    let extraX=0,extraY=0;
    if(extent){
      extraX=reverseX
        ? client.x-Math.min(extent.left,extent.flowLeft-(Number(padding[3])||0))
        : Math.max(extent.right,extent.flowRight+(Number(padding[1])||0))-client.x-client.width;
      extraY=reverseY
        ? client.y-Math.min(extent.top,extent.flowTop-(Number(padding[0])||0))
        : Math.max(extent.bottom,extent.flowBottom+(Number(padding[2])||0))-client.y-client.height;
    }
    if (!reverseY && box.scrollContentHeight != null) extraY=Math.max(extraY,box.scrollContentHeight-client.height);
    extraX=Math.max(0,extraX);extraY=Math.max(0,extraY);
    const offset = page.elementScroll.get(element) ?? { x: 0, y: 0 };
    return {
      x: offset.x,
      y: offset.y,
      clientWidth: client.width,
      clientHeight: client.height,
      scrollWidth:client.width+extraX,
      scrollHeight:client.height+extraY,
      minX:style.overflowScrollX&&reverseX?-extraX:0,
      minY:style.overflowScrollY&&reverseY?-extraY:0,
      maxX:style.overflowScrollX&&!reverseX?extraX:0,
      maxY:style.overflowScrollY&&!reverseY?extraY:0,
      scroll:style.scroll,
      user: { x: style.overflowScrollX === "auto", y: style.overflowScrollY === "auto" },
    };
  }

  // Index only elements with snap positions, not all descendants of each
  // scroller. A nested scrolling box captures positions on its own axes.
  function viewportGeometry(){
    return {x:viewport.x,y:viewport.y,clientWidth:viewport.width,clientHeight:viewport.height,
      maxX:Math.max(0,viewport.contentWidth-viewport.width),maxY:Math.max(0,viewport.contentHeight-viewport.height)};
  }

  // CSS Conditional 5 scroll-state queries consume a post-layout snapshot.
  // Finish sampling every queried container before applying any style
  // changes, so a query cannot synchronously feed back into its own input.
  function snapshotScrollStates(){
    if(!styleEngine.scrollStates.active||!page.renderTree)return;
    refreshStickyScroll();
    const root=page.document.documentElement, body=page.document.body;
    const rootStyle=styleEngine.get(root);
    const propagate=rootStyle?.overflowX==='visible'&&rootStyle?.overflowY==='visible';
    let snappedX,snappedY;
    if(snapContainers){
      snappedX=new Set();snappedY=new Set();
      for(const {selected} of snapContainers.values()){
        if(selected?.x)snappedX.add(selected.x);
        if(selected?.y)snappedY.add(selected.y);
      }
    }
    const changed=styleEngine.scrollStates.snapshot(element=>{
      const style=styleEngine.get(element);
      if(!style?.containerType.endsWith('scroll-state'))return null;
      let geometry;
      if(element===root){
        geometry=viewportGeometry();
        geometry.user={x:viewportAllowsUserScroll('x'),y:viewportAllowsUserScroll('y')};
      }else if(element!==body||!propagate)geometry=scrollerGeometry(element);
      return {geometry,reverseX:element===root&&reversedOverflowAxis(style,false),reverseY:element===root&&reversedOverflowAxis(style,true),
        sticky:page.displayList?.stickyOffsets?.get(element),snappedX:snappedX?.has(element),snappedY:snappedY?.has(element)};
    },element=>markStyleDirty(element,[':scroll-state']));
    if(changed)rebuildRenderTree("scroll-state snapshot");
  }

  function buildSnapContainers(nodes){
    const root=page.document.documentElement, containers=new Map();
    for(const node of nodes){
      const target=node.domNode, style=node.style;
      const initial=style.scroll['scroll-initial-target']==='nearest';
      const bounds=viewportBounds(target);
      if(!bounds||style.position==='fixed')continue;
      let remaining=3, absolute=style.position==='absolute';
      for(let element=composedParentElement(target);element&&remaining;element=composedParentElement(element)){
        const isRoot=element===root;
        const owner=styleEngine.get(element);
        if(!owner)continue;
        if(absolute&&!isRoot&&owner.position==='static'&&!owner.transform&&!owner.contain?.includes('layout'))continue;
        absolute=owner.position==='absolute';
        const snap=owner.scroll?.['scroll-snap-type'];
        if(!isRoot&&!owner.overflowScrollX&&!owner.overflowScrollY){
          if(snap&&snap!=='none'&&!initial)break;
          continue;
        }
        const axes=isRoot?3:(owner.overflowScrollX?1:0)|(owner.overflowScrollY?2:0);
        const mask=axes&remaining;
        remaining&=~mask;
        if(!mask||!initial&&(!snap||snap==='none'))continue;
        let container=containers.get(element);
        if(!container){
          const geometry=isRoot?viewportGeometry():scrollerGeometry(element);
          const box=isRoot?{left:0,top:0}:viewportBounds(element);
          if(!geometry||!box)continue;
          const body=isRoot&&page.document.body?styleEngine.get(page.document.body):null;
          const style=body&&owner.writingMode==='horizontal-tb'&&body.writingMode!==owner.writingMode
            ?{...owner,writingMode:body.writingMode,direction:body.direction}:owner;
          container=snapContainer(style,geometry);
          container.element=element;
          container.left=box.left+(isRoot?0:owner.borderWidths?.[3]??0)-geometry.x;
          container.top=box.top+(isRoot?0:owner.borderWidths?.[0]??0)-geometry.y;
          containers.set(element,container);
        }
        const area=snapArea(bounds,style);
        area.x-=container.left;
        area.y-=container.top;
        container.points.push(snapPoint(container,target,area,style,mask));
      }
    }
    return containers;
  }

  function rememberSnap(container,next,layout=false,input=null){
    const old=container.selected;
    const x=next.targetX??null,y=next.targetY??null;
    container.selected={x,y};
    if((old?.x??null)===x&&(old?.y??null)===y)return;
    if(!page.realm){container.pendingInitial=true;return;}
    container.pendingInitial=false;
    emitSnap(container,layout,input);
  }
  function emitSnap(container,layout,input){
    const {x,y}=container.selected;
    const vertical=container.style.writingMode?.startsWith('vertical');
    const target=container.element===page.document.documentElement?page.document:container.element;
    scrollEvents.snap(target,vertical?{block:x,inline:y}:{block:y,inline:x},layout,input);
  }
  function resnap(nodes){
    const previous=snapContainers;
    snapContainers=nodes?buildSnapContainers(nodes):null;
    if(previous)for(const [element,old] of previous){
      if(!snapContainers?.has(element))rememberSnap(old,{},true);
    }
    if(!snapContainers)return false;
    let changed=false;
    for(const [element,container] of snapContainers){
      const old=previous?.get(element), geometry=container.geometry;
      const initial=container.points.find(point=>point.initial);
      let {x,y}=geometry;
      if(initial&&(!old&&!(x||y)||old?.initial===initial.element)){
        ({x,y}=initial.initial);
        container.initial=initial.element;
      }
      const next=snapPosition(container,geometry,x,y,{previous:old?.selected,focus:page.document[activeElementSymbol]});
      container.selected=old?.selected;
      container.pendingInitial=old?.pendingInitial;
      rememberSnap(container,next,true);
      if(element===page.document.documentElement){
        viewport.scrollTo(next.x,next.y);
      }else{
        const x=Math.round(next.x),y=Math.round(next.y);
        if(x===geometry.x&&y===geometry.y)continue;
        if(x||y)page.elementScroll.set(element,{x,y});
        else page.elementScroll.delete(element);
        scrollEvents.changed(element);
        changed=true;
      }
    }
    return changed;
  }

  function chooseSnap(container,geometry,x,y,input,options){
    container.initial=null;
    const focus=page.document[activeElementSymbol];
    let gesture=container.gesture;
    if(input&&container.mask&&!options?.settle){
      if(gesture?.input!==input)gesture=container.gesture={input,x:geometry.x,y:geometry.y};
      const start={...geometry,x:gesture.x,y:gesture.y};
      const destination=snapPosition(container,start,x,y,{relative:true,nearest:true,focus});
      // A locked touch gesture cannot move the perpendicular axis, even
      // if its previous snap area leaves the new snapport.
      if(input.axis==='y'){
        destination.x=gesture.x;
        destination.targetX=container.selected?.x;
      }else if(input.axis==='x'){
        destination.y=gesture.y;
        destination.targetY=container.selected?.y;
      }
      gesture.destination=destination;
      rememberSnap(container,destination,false,input);
      // Let the finger or wheel travel continuously. Commit the final
      // destination at release, just before scrollend.
      return {x,y};
    }
    container.gesture=null;
    const next=options?.settle??snapPosition(container,geometry,x,y,{...options,focus});
    rememberSnap(container,next,false,input);
    return next;
  }
  function finishSnapGesture(input){
    if(!snapContainers)return;
    let moved=false;
    for(const [element,container] of snapContainers){
      if(container.gesture?.input!==input)continue;
      const settle=container.gesture.destination;
      if(element===page.document.documentElement){
        viewportInput=input;
        try {moved=scrollViewportTo(settle.x,settle.y,{settle})||moved;}
        finally {viewportInput=null;}
      }else moved=setElementScroll(element,settle.x,settle.y,input,{settle})||moved;
    }
    if(moved)render();
  }

  // Keep a single destination. A later fragment handler may replace it
  // before the first frame, without exposing the intermediate offset.
  function cancelSmoothScroll() {
    if (!smoothScroll) return;
    hostClearTimeout(smoothScroll.timer);
    scrollEvents.end(smoothScroll);
    smoothScroll = null;
  }

  function scriptViewportTo(x, y, options = {}) {
    const root = page.document.documentElement;
    const behavior = options.behavior ?? "auto";
    if (behavior === "instant" || (behavior === "auto" && styleEngine.get(root)?.scroll?.["scroll-behavior"] !== "smooth"))
      return scrollViewportTo(x, y, options);
    const geometry = viewportGeometry();
    const container = snapContainers?.get(root);
    if (container) ({x,y} = chooseSnap(container, geometry, x, y, null, options));
    x = Math.max(0, Math.min(geometry.maxX, x));
    y = Math.max(0, Math.min(geometry.maxY, y));
    if (smoothScroll?.x === x && smoothScroll.y === y) return false;
    cancelSmoothScroll();
    if (viewport.x === x && viewport.y === y) return false;
    let start;
    const motion = smoothScroll = {x, y};
    function tick() {
      // Allow a queued rAF adjustment to replace a provisional scroll before
      // advancing the viewport, even when layout has delayed both timers.
      page.realm?.flushAnimationFrame(true);
      if (smoothScroll !== motion) return;
      const now = hostPerformance.now();
      start ??= now;
      const t = Math.min(1, (now - start) / 144);
      const progress = t * t * (3 - 2 * t);
      viewportInput = motion;
      const beforeX = viewport.x, beforeY = viewport.y;
      let moved;
      try {
        moved = viewport.scrollTo(t === 1 ? x : geometry.x + (x - geometry.x) * progress,
          t === 1 ? y : geometry.y + (y - geometry.y) * progress);
      } finally { viewportInput = null; }
      if (t === 1) cancelSmoothScroll();
      else motion.timer = hostSetTimeout(tick, 16);
      if (moved) {
        if (options.relative) styleEngine.scrollStates.moved(root, viewport.x - beforeX, viewport.y - beforeY);
        page.needsPaint = true;
        refresh(true);
      }
    }
    motion.timer = hostSetTimeout(tick, 16);
    return false;
  }

  function scrollViewportTo(x,y,options){
    cancelSmoothScroll();
    const container=snapContainers?.get(page.document.documentElement);
    const beforeX=viewport.x,beforeY=viewport.y;
    const next=container?chooseSnap(container,viewportGeometry(),x,y,viewportInput,options):{x,y};
    const moved=viewport.scrollTo(next.x,next.y);
    if(moved&&(viewportInput||options?.relative))
      styleEngine.scrollStates.moved(page.document.documentElement,viewport.x-beforeX,viewport.y-beforeY);
    return moved;
  }

  /** Scrolls a scroll container to (x, y), clamped; returns whether it moved. */
  function setElementScroll(element, x, y, input = null, options = undefined) {
    const geometry = scrollerGeometry(element);
    if (!geometry) return false;
    const container=snapContainers?.get(element);
    if(container){
      const snapped=chooseSnap(container,geometry,x,y,input,options);
      x=snapped.x;
      y=snapped.y;
    }
    // Keep fractional motion across input samples. Rounding each wheel
    // event loses distance, particularly with high resolution trackpads.
    const clamp=(value,min,max)=>{
      const offset=Math.min(max,Math.max(min,Number(value)||0));
      const integer=Math.round(offset);
      return Math.abs(offset-integer)<1e-9?integer||0:offset;
    };
    const next = {x:clamp(x,geometry.minX,geometry.maxX),y:clamp(y,geometry.minY,geometry.maxY)};
    if (next.x === geometry.x && next.y === geometry.y) return false;
    if(input||options?.relative)styleEngine.scrollStates.moved(element,next.x-geometry.x,next.y-geometry.y);
    if (next.x || next.y) page.elementScroll.set(element, next);
    else page.elementScroll.delete(element);
    page.layoutVersion++;
    notifyLayoutObservers();
    page.displayList = paintList();
    page.needsPaint = true;
    scrollEvents.changed(element,input);
    if(styleEngine.scrollStates.active)scheduleFrame();
    return true;
  }

  /**
   * Keeps offsets within what each scroll container can scroll after a
   * relayout (measured on the display list just built); returns whether any changed.
   */
  function clampElementScroll(anchorOffsets) {
    let changed = false;
    for (const [element, offset] of page.elementScroll) {
      const geometry = element.isConnected ? scrollerGeometry(element) : null;
      if (!geometry) {
        if(element.isConnected&&element.ownerDocument===page.document)(page.suspendedScroll??=new Map()).set(element,offset);
        page.elementScroll.delete(element);
        changed = true;
      } else {
        const requested = anchorOffsets?.get(element) ?? offset;
        const x = Math.max(geometry.minX,Math.min(requested.x, geometry.maxX)) || 0;
        const y = Math.max(geometry.minY,Math.min(requested.y, geometry.maxY)) || 0;
        if (x === offset.x && y === offset.y) continue;
        if (x || y) page.elementScroll.set(element,{x,y});
        else page.elementScroll.delete(element);
        scrollEvents.changed(element);
        changed = true;
      }
    }
    return changed;
  }

  /** How far the scroll containers around an element have moved it (to subtract from its layout position). */
  function scrollShift(element) {
    let x = 0;
    let y = 0;
    for (let node = element; node && node.nodeType === 1; node = composedParentElement(node)) {
      if (node !== element) {
        const offset = page.elementScroll.get(node);
        if (offset) {
          x += offset.x;
          y += offset.y;
        }
      }
      // Fixed content does not move with what is around it.
      if (styleEngine.get(node)?.position === "fixed") break;
    }
    return { x, y };
  }

  /**
   * The wheel at a viewport point (UI Events §5.4): a wheel event at the
   * element there; unless it is canceled, the scroll containers from there
   * outwards each take what they can still scroll of the delta and pass the
   * rest on (scroll chaining), an iframe's document included unless the
   * iframe says scrolling="no". Returns the delta left over for the page,
   * which the compositor scrolls (or, for an iframe's document, the frame here).
   */
  // modifiers is the CDP bitmask (Alt 1, Ctrl 2, Meta 4, Shift 8) of the keys held during the wheel.
  function wheel(x, y, deltaX, deltaY, { scrollViewport = true, modifiers = 0 } = {}) {
    refresh(false, false, !embedded && !!onFrame);
    // Shift turns a vertical wheel sideways before dispatch. An input that
    // already has a horizontal component keeps both of its supplied axes.
    if ((modifiers & 8) && !deltaX && deltaY) [deltaX, deltaY] = [deltaY, 0];
    let left = { x: deltaX, y: deltaY };
    // A wheel transaction stays on its first element while content scrolls
    // under a stationary pointer. Moving the pointer starts a new transaction.
    let target;
    if(wheelTransaction?.x===x&&wheelTransaction.y===y&&wheelTransaction.modifiers===modifiers){
      const first=wheelTransaction.target;
      if(first.isConnected&&first.ownerDocument===page.document&&first.parentNode===wheelTransaction.parent&&
          renderTreeBuilder.hasRenderedElement(page.renderTree,first))target=first;
    }
    if(!target){
      target=page.displayList&&elementAtPoint(page.renderTree,page.displayList,x,y,viewport,svgHits);
      if(!target&&x>=0&&y>=0&&x<viewport.width&&y<viewport.height)target=page.document.documentElement;
      wheelTransaction=target?{target,x,y,modifiers,parent:target.parentNode}:null;
    }
    if(target)scheduleWheelEnd();
    if (frameElement(target)) {
      const inFrame = frameAt(target, x, y);
      if (inFrame) {
        left = inFrame.renderer.wheel(inFrame.x, inFrame.y, left.x, left.y, {
          scrollViewport: target.getAttribute("scrolling")?.toLowerCase() !== "no", modifiers,
        });
        if (!left.x && !left.y) return left;
      }
    }
    if (target && page.realm) {
      const WheelEvent = page.window.WheelEvent ?? page.window.MouseEvent;
      const keys = { altKey: !!(modifiers & 1), ctrlKey: !!(modifiers & 2), metaKey: !!(modifiers & 4), shiftKey: !!(modifiers & 8) };
      const event = new WheelEvent("wheel", {
        bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y,
        deltaX: left.x, deltaY: left.y,
        deltaMode: 0, ...keys,
      });
      // happy-dom's WheelEvent inherits UIEvent and ignores MouseEvent fields.
      // Preserve pointer coordinates and held keys for wheel handlers and QML hit-test forwarding:
      // Shift+wheel scrolls sideways and Ctrl+wheel zooms in pages and in QML alike.
      Object.defineProperties(event, {
        clientX: { configurable: true, value: x },
        clientY: { configurable: true, value: y },
        screenX: { configurable: true, value: x+(page.screenX??0) },
        screenY: { configurable: true, value: y+(page.screenY??0) },
        altKey: { configurable: true, value: keys.altKey },
        ctrlKey: { configurable: true, value: keys.ctrlKey },
        metaKey: { configurable: true, value: keys.metaKey },
        shiftKey: { configurable: true, value: keys.shiftKey },
      });
      if (page.realm.dispatch(target, event)) return { x: 0, y: 0 };

      // qml handle begin: wheel falls through a MouseArea onto the iframe beneath
      // A QML MouseArea is an overlay element over the items it covers. Qt hands a wheel it does
      // not accept to the item beneath it, so a WebEngineView under a scroll area's MouseArea
      // still scrolls its page; here the iframe under the point takes the delta first.
      if (target.tagName !== "IFRAME" && target.closest?.('[data-qml-type="MouseArea"]')) {
        const under = elementsAtPoint(page.renderTree, page.displayList, x, y, viewport, svgHits)
          .find((element) => element.tagName === "IFRAME" && !element.contains(target));
        const inFrame = under ? frameAt(under, x, y) : null;
        if (inFrame) {
          left = inFrame.renderer.wheel(inFrame.x, inFrame.y, left.x, left.y, {
            scrollViewport: under.getAttribute("scrolling")?.toLowerCase() !== "no", modifiers,
          });
          if (!left.x && !left.y) return left;
        }
      }
      // qml handle end

    }
    const snapping=snapContainers?.get(page.document.documentElement)?.mask;
    return scrollFrom(target,left,(embedded||snapping)&&scrollViewport,wheelInput);
  }

  // Intersect touch-action up to the nearest scrolling box, including
  // shadow hosts. Once the gesture begins the allowed axes stay fixed.
  function touchPanPolicy(target) {
    let allowed=15;
    // A gesture can be claimed at a scroll boundary, including a viewport
    // whose extent currently fits. Overscroll is still native interaction.
    let available=(viewportAllowsUserScroll('x')?3:0)|(viewportAllowsUserScroll('y')?12:0);
    let collecting=15;
    for(let node=target;node?.nodeType===1;node=composedParentElement(node)){
      const style=styleEngine.get(node);
      const action=style?.touchAction;
      if(action&&action!=='auto'&&action!=='manipulation'&&
          !['inline','table-row','table-row-group','table-header-group','table-footer-group','table-column','table-column-group'].includes(style.display)){
        let mask=0;
        for(const token of action.split(' ')){
          mask|={'pan-left':1,'pan-right':2,'pan-x':3,'pan-up':4,'pan-down':8,'pan-y':12}[token]??0;
        }
        allowed&=mask|~collecting;
        if(!allowed)return 0;
      }
      const geometry=scrollerGeometry(node);
      if(geometry){
        // A box that only scrolls programmatically does not terminate
        // the search for a user scrollport on that axis.
        const axes=(geometry.user.x&&geometry.maxX>geometry.minX?3:0)|(geometry.user.y&&geometry.maxY>geometry.minY?12:0);
        available|=axes;
        collecting&=~axes;
        if(!collecting)break;
      }
    }
    return allowed&available;
  }

  function scrollFrom(target,left,scrollViewport,input) {
    let moved = false;
    for (let node = target; node && node.nodeType === 1 && (left.x || left.y); node = composedParentElement(node)) {
      const geometry = scrollerGeometry(node);
      if (!geometry) continue;
      const nextX = geometry.user.x ? Math.min(geometry.maxX, Math.max(geometry.minX, geometry.x + left.x)) : geometry.x;
      const nextY = geometry.user.y ? Math.min(geometry.maxY, Math.max(geometry.minY, geometry.y + left.y)) : geometry.y;
      if (nextX !== geometry.x || nextY !== geometry.y)
        moved = setElementScroll(node, nextX, nextY,input) || moved;
      left = {
        x: blocksScrollChain(geometry,'x') ? 0 : left.x - (nextX - geometry.x),
        y: blocksScrollChain(geometry,'y') ? 0 : left.y - (nextY - geometry.y),
      };
    }
    // The compositor normally owns top-level wheel scrolling. Keep gestures
    // in the renderer when they need the document's snap positions.
    if (scrollViewport && (left.x || left.y)) {
      const before = { x: viewport.x, y: viewport.y };
      viewportInput=input;
      let changed;
      try { changed=scrollViewportTo(before.x+left.x,before.y+left.y); }
      finally { viewportInput=null; }
      if (changed) {
        left = { x: left.x - (viewport.x - before.x), y: left.y - (viewport.y - before.y) };
        moved = true;
      }
    }
    if (embedded && (left.x || left.y)) {
      const root=styleEngine.get(page.document.documentElement);
      if(root?.scroll){
        const box={scroll:root.scroll};
        if(blocksScrollChain(box,'x'))left.x=0;
        if(blocksScrollChain(box,'y'))left.y=0;
      }
    }
    if (moved) {
      render();
    }
    return left;
  }

  /** Aligns the element within each scrollport, from the innermost out. */
  function revealElement(element, { block = "start", inline = "nearest", container = "all", behavior = "auto" } = {}) {
    let moved = false;
    let fixed = styleEngine.get(element)?.position === "fixed";
    const targetStyle=styleEngine.get(element);
    for (let node = composedParentElement(element); !fixed && node && node.nodeType === 1; node = composedParentElement(node)) {
      if (node === page.document.documentElement) break;
      fixed = styleEngine.get(node)?.position === "fixed";
      const geometry = scrollerGeometry(node);
      if (!geometry) continue;
      const target = viewportBounds(element);
      const bounds = viewportBounds(node);
      if (!target || !bounds) continue;
      const style=styleEngine.get(node);
      const area=snapArea(target,targetStyle);
      area.x-=bounds.left+(style?.borderWidths?.[3]??0);
      area.y-=bounds.top+(style?.borderWidths?.[0]??0);
      const port=snapPort(style,geometry.clientWidth,geometry.clientHeight);
      const delta=revealPosition(style,port,area,block,inline);
      moved = setElementScroll(node,geometry.x+delta.x,geometry.y+delta.y,null,{target:element}) || moved;
      if (container === "nearest") { if (moved) requestScriptScrollPaint(); return; }
    }
    const bounds = viewportBounds(element);
    if (bounds && !fixed) {
      const style=styleEngine.get(page.document.documentElement);
      const port=snapPort(style,viewport.width,viewport.height);
      const delta=revealPosition(style,port,snapArea(bounds,targetStyle),block,inline);
      moved=scriptViewportTo(viewport.x+delta.x,viewport.y+delta.y,{target:element,behavior})||moved;
    }
    if (moved) requestScriptScrollPaint();
  }

  function setPoster(element,poster) {
    const current=page.resources.get(element);
    if (!current || !current.showPoster || current.poster===poster) return;
    // The paintable poster is deliberately separate from decoded video
    // frames: canvas and videoWidth/videoHeight only see actual media.
    const resource={...current,poster};
    page.resources.set(element,resource);
    const state=page.media.get(element);
    if(state)state.resource=resource;
    if(element.isConnected){
      page.resourceLayoutDirty=page.dirty=true;
      scheduleFrame();
    }
  }
  function hidePoster(element) {
    const current=page.resources.get(element);
    if (!current?.showPoster) return;
    if(current.poster)setPoster(element,null);
    page.resources.get(element).showPoster=false;
  }
  function emptyMediaResource(element) {
    const audioOnly = element.tagName === "AUDIO";
    return {
      width: 300, height: audioOnly ? 32 : 150, hasIntrinsicVideoSize: false,
      showPoster:!audioOnly, poster:mediaLoading.poster(element)??null,
      bitmapWidth: 0, bitmapHeight: 0, image: null, playing: false, time: 0, duration: NaN,
    };
  }

  /** Every <video> and <audio> gets its (painted) resource: size, frame, playing, time. */
  function initializeVideos(document, resources, parsing = false) {
    const elements = document === page.document && resourceElements
      ? resourceElements.get("media") : document.querySelectorAll("video, audio");
    mediaLoading.prune();
    for (const element of elements) {
      const known=resources.has(element);
      if (!known) resources.set(element, emptyMediaResource(element));
      if(element.tagName==='VIDEO'){
        const base=parsing && element.hasAttribute('poster') ? parserBaseURL(element) : null;
        mediaLoading.updatePoster(element,base,parsing);
      }
      mediaLoading.observe(element);
      if (known) continue;
      if ((!element.hasAttribute("src") && !element.firstElementChild) || currentMediaURLs.has(element)) continue;
      if (parsing) parsedMedia.push(element);
      else queueMediaSelection(element);
    }
  }

  // The DOM is parsed up front. A blocking script before a media element
  // must get a chance to install handlers before the first resource events.
  function startParsedMedia(script) {
    let count = 0;
    while (count < parsedMedia.length) {
      const element = parsedMedia[count];
      if (element.isConnected && script && (element.compareDocumentPosition(script) & 2)) break;
      if (element.isConnected && !mediaSelections.has(element)) queueMediaSelection(element);
      count++;
    }
    if (count) parsedMedia.splice(0, count);
    return count > 0;
  }

  function discoverTextTracks() {
    if (!page.realm || !resourceElements) return;
    for (const element of resourceElements.get("tracks")) {
      if (element.parentElement?.tagName === "VIDEO" || element.parentElement?.tagName === "AUDIO")
        page.realm.discoverTextTrack(element);
    }
  }

  function mediaURL(element, src) {
    try { return src ? parseDocumentURL(src, element.baseURI || page.url, documentEncoding(element.ownerDocument)).href : null; } catch { return null; }
  }

  // ---- media: <video> and <audio> share one pipeline. An <audio> is media
  // whose picture is not shown (its box is only the 300x32 control bar), and
  // a video's own sound plays too. wasmpeg decodes (frames and PCM); PCM goes
  // to the controller, which plays it through PulseAudio paced to real time.
  // One clock: `base` is the position where the current run started and
  // `clockStart` when it did. Frames are drawn when the clock reaches them.
  // wasmpeg seeks video (to a keyframe) but not audio, so an audio seek
  // decodes forward and skips (from the start again when going back).

  /** HTMLMediaElement state for page script. */
  function mediaState(element) {
    const state = page.media.get(element);
    const decoder = state?.video?.decoder;
    return { paused: !state?.playing && !mediaSelections.get(element)?.playPending, ended: Boolean(state?.ended),
      seeking: state?.seekTarget != null,
      currentTime: state?.seekTarget ?? defaultPlaybackPositions.get(element) ?? (state ? presentedMediaTime(state) : 0),
      captureAudio: Boolean(state?.probed && !state.ended && !state.error && state.hasAudio),
      captureVideo: Boolean(state?.probed && !state.ended && !state.error && state.hasVideo),
      duration: state?.duration ?? NaN, videoWidth: decoder?.width || state?.videoWidth || 0,
      videoHeight: decoder?.height || state?.videoHeight || 0 };
  }

  function mediaReadyState(element) {
    const state = page.media.get(element);
    if (!state?.probed) return 0;
    if (state.liveStream) return state.resource.image ? 4 : 1;
    if (state.buffering) return 2;
    if (state.video || state.sound || state.dataAvailable) return state.pipe && !state.pipe.done ? 3 : 4;
    return 1;
  }

  function mediaNetworkState(element) {
    const network = mediaSelections.get(element)?.network;
    if (network != null) return network;
    const state = page.media.get(element);
    const input = selectedMediaInput(element);
    const hasSrc = typeof input === "string" ? Boolean(mediaURL(element, input)) : Boolean(input);
    if (!state && !hasSrc) return 0;
    if (state?.error) return 3;
    if ((state?.pipe && !state.pipe.done) || state?.loading) return 2;
    return 1;
  }

  function mediaError(element) {
    return page.media.get(element)?.error ?? mediaSelections.get(element)?.error ?? null;
  }

  function mediaSeekable(element) {
    const state = page.media.get(element);
    const source = elementSources.get(element);
    const duration = source && !Number.isNaN(source.duration) ? source.duration : state?.duration;
    if (duration === Infinity && source) {
      const buffered = mediaBuffered(element);
      const live = source._live;
      if (!live) return buffered.length ? [[0, buffered.end]] : [];
      return buffered.length ? [[Math.min(live.start, buffered.start), Math.max(live.end, buffered.end)]]
        : [[live.start, live.end]];
    }
    if (!Number.isFinite(duration) || duration < 0) return [];
    if (!source && state?.pipe && !state.pipe.done) {
      const buffered = mediaBuffered(element);
      return buffered.length ? [[0, Math.min(duration, buffered.end)]] : [];
    }
    return [[0, duration]];
  }

  function mediaBuffered(element) {
    const state = page.media.get(element);
    const end = state?.mediaSource?.bufferedEnd?.() ?? state?.bufferedEnd ?? 0;
    const start = state?.mediaSource?.bufferedStart() ?? 0;
    return end > start ? { length: 1, start, end } : { length: 0, start: 0, end: 0 };
  }

  function resolveMediaSource(value) {
    const realm = page.realm;
    if (!realm?.isMediaSource) return null;
    if (realm.isMediaSource(value)) return value;
    if (typeof value === "string") return realm.mediaSourceAt(value);
    return null;
  }

  async function preloadMedia(selection) {
    if (!currentSelection(selection)) return;
    const {element, state} = selection;
    if (!state) return failSelection(selection, new Error("No supported media source"));
    if (!currentMediaState(state) || state.mediaSource || state.liveStream) {
      selection.network = null;
      return releaseSelection(selection);
    }
    const autoplay = element.hasAttribute("autoplay") && !selection.ignoreAutoplay;
    if (!autoplay && !state.playing && !state.loading && element.getAttribute("preload")?.toLowerCase() === "none") {
      selection.network = 1;
      selection.suspended = true;
      releaseSelection(selection);
      page.realm?.dispatch(element, new page.window.Event("suspend"));
      return;
    }
    selection.network = 2;
    try {
      // Preloading inspects the same bytes used by play()/seek(), without
      // keeping a live WASM decoder or opening an audio output per element.
      await prepareMedia(state);
      if (!currentSelection(selection) || !currentMediaState(state)) return;
      mediaEvent(state, "progress");
      if (!currentSelection(selection) || !currentMediaState(state)) return;
      selection.network = null;
      // A progressive stream can stay open after metadata. Page load must
      // not wait for subsequent bytes which playback itself may request.
      if (state.pipe && !state.pipe.done) {
        releaseSelection(selection);
        await state.pipe.waitFor(64 * 1024);
        if (!currentSelection(selection) || !currentMediaState(state)) return;
        if (state.pipe.error) throw state.pipe.error;
      }
      if (!state.pipe || state.pipe.done) mediaEvent(state, "suspend");
      const pending = element.firstElementChild && page.realm?.pendingTextTracks(element);
      if (pending) await pending;
      mediaDataAvailable(state);
      if (autoplay && !state.playing && currentSelection(selection) && !selection.ignoreAutoplay
          && (!selection.wasConnected || element.isConnected)) {
        state.automatic = true;
        if (state.showsPicture && mediaElementMuted(element) && element.hidden) state.autoPaused = true;
        else await playMedia(element, true);
      }
    } catch (error) {
      if (currentMediaState(state) && !state.playing && !state.error) return failSelection(selection, error);
    } finally {
      if (selection.state === state && (!selection.candidate || page.media.get(element) === state)) releaseSelection(selection);
    }
  }

  function updateAutoVisibility(state) {
    if (!currentMediaState(state) || !state.automatic) return;
    if (state.element.hidden && state.playing) {
      state.autoPaused = true;
      pauseMedia(state.element, true);
    } else if (state.autoPaused && !state.element.hidden) {
      state.autoPaused = false;
      void playMedia(state.element, true);
    }
  }

  function mediaDataAvailable(state) {
    if (state.dataAvailable || !state.probed || state.error || !currentMediaState(state)) return;
    state.dataAvailable = true;
    if (state.hasVideo && page.realm?.videoFrameRequested?.(state.element)) requestVideoPreview(state);
    mediaEvent(state, "loadeddata");
    if (currentMediaState(state)) mediaEvent(state, "canplay");
    notifyEnoughMedia(state);
  }

  function notifyEnoughMedia(state) {
    if (!state.dataAvailable || state.error || state.enoughData || !currentMediaState(state) ||
        mediaReadyState(state.element) !== 4) return;
    state.enoughData = true;
    if (state.playing && !state.reportedPlaying) state.canPlayThrough = true;
    else mediaEvent(state, "canplaythrough");
  }

  function selectedMediaInput(element) {
    const input = elementSourceObjects.get(element) ?? element.getAttribute("src");
    if (input != null) return input;
    const selection = mediaSelections.get(element);
    if (selection?.candidate) return selection.input;
    for (let child = element.firstElementChild; child; child = child.nextElementSibling) {
      if (!isMediaCandidate(child)) continue;
      const src = child.getAttribute("src");
      if (!src) continue;
      const type = child.getAttribute("type");
      if (!type || mediaFileTypeSupported(type)) return src;
    }
    return null;
  }

  function selectedMediaSource(element, reselect = false) {
    const input = selectedMediaInput(element);
    const state = page.media.get(element);
    // A selected resource outlives object-URL revocation or a <base> change.
    // Explicit src assignment or load() selects again, even when raw src is
    // unchanged; passive metadata/playback must keep its original selection.
    if (!reselect && state?.input === input) return { input, source: state.mediaSource, url: state.url };
    const url = typeof input === "string" ? mediaURL(element, input) : null;
    const source = resolveMediaSource(typeof input === "string" ? url : input);
    return { input, source, url: url ?? source?._objectURL ?? null };
  }

  function linkMediaSource(element, source) {
    const previous = elementSources.get(element);
    if (previous && previous !== source && sourceElements.get(previous) === element) sourceElements.delete(previous);
    if (source) {
      elementSources.set(element, source);
      sourceElements.set(source, element);
    } else elementSources.delete(element);
  }

  function currentMediaState(state) {
    if (state.document !== page.document || page.media.get(state.element) !== state) return false;
    return selectedMediaInput(state.element) === state.input;
  }

  // Detached sources can still finish queued appends or change their duration.
  // Only the selected source in this document may notify its current state.
  function attachedMediaState(source) {
    const element = sourceElements.get(source);
    const state = element && page.media.get(element);
    return state && element.ownerDocument === page.document && elementSources.get(element) === source
      && state.mediaSource === source && currentMediaState(state) ? state : null;
  }

  /** A resource record for a media element created after the document was parsed. */
  function ensureMediaResource(element) {
    if (!element || (element.tagName !== "VIDEO" && element.tagName !== "AUDIO")) return null;
    let resource = page.resources.get(element);
    if (resource) return resource;
    resource = emptyMediaResource(element);
    page.resources.set(element, resource);
    page.dirty = true;
    return resource;
  }

  /** src or srcObject points at a MediaSource: attach it and queue sourceopen. */
  function attachMediaSrc(element, value) {
    if (!element || element.ownerDocument !== page.document
      || (element.tagName !== "VIDEO" && element.tagName !== "AUDIO")) return;
    if (typeof value !== "string") {
      if (value == null) elementSourceObjects.delete(element);
      else elementSourceObjects.set(element, value);
    }
    if (elementSourceObjects.has(element)) {
      mediaSelections.clear(element);
    }
    else queueMediaSelection(element, true);
    // Updating an inactive src attribute must not replace srcObject playback.
    const state = mediaStateFor(element, typeof value !== "string" || !elementSourceObjects.has(element));
    if (!state) return;
    const source = state.mediaSource;
    if (!source) return;
    if (Number.isFinite(source.duration)) {
      state.durationOverride = true;
      state.duration = source.duration;
      if (state.resource) state.resource.duration = source.duration;
    }
    bindSourcePipes(state);
  }

  function mediaAppended(source) {
    const state = attachedMediaState(source);
    if (!state) return;
    bindSourcePipes(state);
    // A later initialization segment can replace already-buffered video.
    // Shorten the active presentation at its epoch boundary as soon as that
    // boundary is known, without discarding the frames before it.
    if (state.video?.pipe?.snapshotAt) {
      const current = state.video.pipe.snapshotAt(state.video.startTime);
      const endTime = current.id === state.video.snapshotId ? current.endTime : current.startTime;
      if (endTime !== state.video.endTime) {
        state.video.endTime = endTime;
        if (state.video.presentation) onVideo?.({ type: "video-bind", id: state.video.presentation.id,
          endTime });
      }
    }
    if (state.sound?.pipe?.snapshotAt) {
      const current = state.sound.pipe.snapshotAt(state.sound.startTime);
      state.sound.endTime = current.id === state.sound.snapshotId ? current.endTime : current.startTime;
    }
    if (state.audioPipe && state.audioPipe !== state.videoPipe && state.audioPipe !== state.unusableAudioPipe) state.hasAudio = true;
    void refreshProbe(state);
    if (state.playing && state.hasAudio && !state.sound) ensureAudio(state);
  }

  function mediaDuration(source, seconds) {
    const state = attachedMediaState(source);
    if (!state || Number.isNaN(seconds)) return;
    state.durationOverride = true;
    state.duration = seconds;
    if (state.resource) state.resource.duration = seconds;
    mediaEvent(state, "durationchange");
  }

  /** The element's playback state, created (not loaded) on first use. */
  function mediaStateFor(element, reselect = false) {
    if (!element || element.ownerDocument !== page.document) return null;
    let resource = ensureMediaResource(element);
    const { input, source, url } = selectedMediaSource(element, reselect);
    if (!input || typeof input !== "string" || (url && (source || mediaSelections.get(element)?.network !== 3)))
      currentMediaURLs.set(element, typeof input === "string" ? url ?? "" : "");
    linkMediaSource(element, source);
    let state = page.media.get(element);
    if (state && (state.mediaSource !== source || (!source && (state.input !== input || reselect)))) {
      // Report loss of the selected resource, including when no replacement
      // exists. The event belongs to the element, not its next decoder.
      const previousDocument = state.document;
      if (!mediaSelections.has(element) && (state.probed || state.loading || state.error)) hostSetTimeout(() => {
        if (page.document === previousDocument && element.ownerDocument === previousDocument)
          page.realm?.dispatch(element, new page.window.Event("emptied"));
      }, 0);
      page.realm?.mediaCaptureChanged(element, false, false);
      closeMedia(state);
      page.media.delete(element);
      state = null;
      resource = emptyMediaResource(element);
      page.resources.set(element, resource);
      invalidateReplacedResource(element);
    }
    if (source && source.readyState === "closed") {
      try {
        source.attach(url);
      } catch {}
    }
    const liveStream = isMediaStream(input);
    if (!resource || (!liveStream && (!videoDecoder || (!url && !source && !isNativeBlob(input))))) return null;
    if (!state) {
      // A resolved MediaSource contains bytes supplied by script. Object URL
      // lookup already checked the creator origin; srcObject carries the object itself.
      if (source) resource.originClean = true;
      state = { element, input, url, resource, liveStream, bytes: null, pipe: null, videoPipe: null, audioPipe: null,
        loading: null, showsPicture: element.tagName === "VIDEO", mediaSource: source,
        video: null, sound: null, playing: false, ended: false, videoQuality: createVideoQualityCounters(),
        duration: Number.isFinite(source?.duration) ? source.duration : NaN, base: 0, clockStart: null,
        ticks: null, lastTimeUpdate: -1, generation: loadGeneration, document: page.document,
        probed: false, hasVideo: false, hasAudio: false, buffering: false, refilling: null,
        seekSerial: 0, error: null, bufferedEnd: 0, contentType: "", videoMime: "", audioMime: "" };
      page.media.set(element, state);
      if (Number.isFinite(source?.duration)) {
        state.durationOverride = true;
        resource.duration = source.duration;
      }
    } else {
      state.input = input;
      state.url = url;
    }
    return state;
  }

  function reselectMedia(element) {
    queueMediaSelection(element, true);
    const previous = page.media.get(element);
    const state = mediaStateFor(element, true);
    // load() also resets statistics when it reuses the same MediaSource.
    // Its paused decoder owns the old pair until stop/seek completes; never
    // zero that pair in place while a worker can still finish an old frame.
    if (state && state === previous) {
      state.videoQuality = createVideoQualityCounters();
      state.playedRanges = [];
      state.playedStart = null;
    }
    // Object-backed media already has its own loading mechanism. Preserve
    // load()'s decoder reset for that path without seeking a remote file.
    if (state?.mediaSource || isNativeBlob(state?.input)) void seekMedia(element, 0);
    return state;
  }

  // An open, separate audio buffer may contain only its initialization segment.
  // Keep watching it for PCM while the pictures supply the playback position.
  function audioDrivesClock(state) {
    return state.hasAudio && !(state.videoClockPipe && state.videoClockPipe === state.audioPipe && !state.sound);
  }

  /** Current position in seconds. */
  function mediaTime(state) {
    const sound = state.sound;
    if (state.playing && sound?.id != null && !sound.done) {
      const time = sound.playedTime ?? sound.streamStart / sound.decoder.sampleRate;
      return Number.isFinite(state.duration) ? Math.min(state.duration, time) : time;
    }
    // A known audio track which hasn't arrived must not leave its picture
    // running independently during a network outage.
    if (state.playing && audioDrivesClock(state) && audio && !sound) return state.base;
    const running = state.playing && state.clockStart !== null ? (hostPerformance.now() - state.clockStart) / 1000 : 0;
    const time = state.base + running;
    return Number.isFinite(state.duration) ? Math.min(state.duration, time) : time;
  }

  // Keep the decode target clock separate from the observable playback
  // position. A silent software decoder may lag behind real time; controls
  // must describe the picture actually presented, not its catch-up target.
  function presentedMediaTime(state) {
    const target = mediaTime(state);
    if (!state.playing || audioDrivesClock(state) || !state.video) return target;
    return Math.min(target, Math.max(state.base, state.video.shownTime ?? state.base));
  }

  /** Fires a media event (play, pause, ended, seeked, timeupdate...) at the element. */
  function mediaEvent(state, type) {
    if (state.document !== page.document || !page.realm) return;
    try {
      if (type === "loadedmetadata" || type === "playing" || type === "seeked" || type === "ended" || type === "error") {
        const active = state.probed && !state.ended && !state.error;
        page.realm.mediaCaptureChanged(state.element, active && state.hasAudio, active && state.hasVideo);
      }
      if (type === "seeked" || type === "ended") page.realm.textTrackTimeChanged(state.element,type === "ended",presentedMediaTime(state));
      page.realm.dispatch(state.element, new page.window.Event(type));
    } catch {}
  }

  /** The control bar and frame redraw without a relayout. */
  function repaintMedia() {
    // Independent presentation already replaces video pixels. Dirty page UI
    // must take the ordinary scheduled refresh, which rebuilds layout before
    // painting and coalesces changes; a media tick must not raster stale items.
    if (onFrame && !embedded
      && [...page.media.values()].some(state => state.video?.presentation && state.playing)) {
      // Another media element can still own a native progress/control bar.
      // Its mutable resource time is not a DOM mutation, so invalidate paint.
      const controlsTime = hostPerformance.now();
      // Inspect the last materialized controls. Reading page.displayList here
      // would build pending paint data synchronously on a playback tick.
      // Newly visible controls are painted by the scheduled page refresh.
      // The list's immutable items can be shared across image-only updates.
      if (controlsTime - (page.lastMediaControlsPaint ?? -Infinity) >= 250
        && (hasMediaControls ??= displayList?.items.some(item => item.op === "drawAudio"
          || (item.op === "drawVideo" && item.controls)) ?? false)) {
        page.lastMediaControlsPaint = controlsTime;
        rasterized.list = null;
        page.needsPaint = true;
      }
      if (page.dirty || page.needsPaint) scheduleFrame();
      return;
    }
    rasterized.list = null;
    render();
  }

  function stopVideoPresentation(state) {
    const presentation = state.video?.presentation;
    if (!presentation) return;
    const waiting = state.awaitingPresentation;
    state.awaitingPresentation = null;
    readPresentedFrame(state);
    presentation.continuation?.decoder?.close();
    if (presentation.continuation) presentation.continuation.decoder = null;
    presentation.continuation = null;
    onVideo?.({ type: "video-stop", id: presentation.id });
    state.video.presentation = null;
    state.video.needsLocalPosition = true;
    return waiting;
  }

  // Cancellation never opens audio synchronously during painting/teardown.
  // Only an explicitly requested fallback may release this same playback.
  function resumePreparedAudio(state, waiting) {
    if (!waiting || state.awaitingPresentation !== waiting) return;
    state.awaitingPresentation = null;
    if (currentMediaState(state) && state.playing && !state.buffering && !state.needsPosition
      && state.seekSerial === waiting.serial && state.video === waiting.video) startMedia(state);
  }

  function resumeWithoutPresentation(state, waiting) {
    if (!waiting) return;
    state.awaitingPresentation = waiting;
    hostQueueMicrotask(() => resumePreparedAudio(state, waiting));
  }

  function finishVideoPresentation(state, end) {
    state.video.frameTime = end;
    if (needsMore(state.video)) void refillMedia(state, state.video);
    else {
      readPresentedFrame(state);
      const waiting = stopVideoPresentation(state);
      state.video.done = true;
      resumeWithoutPresentation(state, waiting);
    }
  }

  function failVideoContinuation(state, presentation) {
    if (state.video?.presentation !== presentation) return;
    presentation.continuation?.decoder?.close();
    if (presentation.continuation) presentation.continuation.decoder = null;
    presentation.continuation = null;
    const end = presentation.pendingEnd;
    presentation.pendingEnd = null;
    if (Number.isFinite(end)) finishVideoPresentation(state, end);
  }

  // A decoded snapshot can end before its queued pixels are displayed. If
  // bytes for the same source/configuration already exist, extend that worker
  // without dispatching waiting, stopping audio or replacing the raster mask.
  // The ordinary refill path still handles actual starvation and new epochs.
  function continueVideoSnapshot(state, boundary) {
    const video = state.video, p = video?.presentation, pipe = video?.pipe;
    if (!p || p.continuation || !state.playing || state.buffering || !pipe || pipe.error
      || pipe !== (state.videoPipe ?? state.pipe) || boundary + 1e-6 >= video.endTime
      || !Number.isSafeInteger(pipe.generation) || pipe.generation <= video.openedGeneration
      || pipe.generation <= (p.attemptedGeneration ?? -1)) return false;
    const generation = pipe.generation;
    let selected, bytes;
    try {
      selected = pipe.snapshotAt?.(boundary);
      if (selected && (selected.id !== video.snapshotId || selected.startTime !== video.startTime
        || boundary + 1e-6 >= selected.endTime)) return false;
      bytes = selected?.bytes ?? pipe.bytes();
    } catch { return false; }
    if (!(bytes instanceof Uint8Array) || bytes.length <= video.bytes.length) return false;
    const serial = state.seekSerial;
    const continuation = p.continuation = { bytes, generation, decoder: null };
    p.attemptedGeneration = generation;
    const current = () => state.document === page.document && state.playing && !state.buffering
      && state.seekSerial === serial && state.video === video && video.presentation === p
      && p.continuation === continuation && pipe === (state.videoPipe ?? state.pipe)
      && boundary + 1e-6 < video.endTime;
    // Keep a correctly opened, lazy page decoder for controls/layout fallback.
    // Only one replacement is staged; cancellation closes it before reuse.
    void (async () => {
      let decoder;
      try {
        decoder = timeVideoDecoder(await videoDecoder.decode(bytes, decodeOptions(state.videoMime || state.contentType, state.url)), bytes);
        if (!current()) { decoder.close(); decoder = null; failVideoContinuation(state, p); return; }
        if (decoder.width !== video.decoder.width || decoder.height !== video.decoder.height || decoder.fps !== video.decoder.fps)
          throw new Error("video snapshot configuration changed");
        continuation.decoder = decoder;
        decoder = null;
        onVideo({ type: "video-extend", id: p.id, revision: p.revision, snapshotId: video.snapshotId,
          generation, bytes, boundary });
      } catch {
        decoder?.close();
        failVideoContinuation(state, p);
      }
    })();
    return true;
  }

  function readPresentedFrame(state) {
    const p = state.video?.presentation;
    if (!p) return;
    const meta = new Int32Array(p.shared, 0, 4);
    const serial = Atomics.load(meta, 0);
    if (serial % 2 || !serial || serial === p.serial) return;
    const width = Atomics.load(meta, 1), height = Atomics.load(meta, 2);
    if (width < 1 || height < 1 || width * height > 480 * 480) return;
    // Copy into the inactive buffer. A concurrent publication can invalidate
    // this copy, but the last accepted frame must remain intact on a retry.
    const length = width * height * 4;
    if (p.spare?.length !== length) p.spare = new Uint8Array(length);
    const pixels = p.spare;
    pixels.set(new Uint8Array(p.shared, 16, length));
    if (serial !== Atomics.load(meta, 0)) return;
    const image = CanvasKit.MakeImage({ width, height, alphaType: CanvasKit.AlphaType.Unpremul,
      colorType: CanvasKit.ColorType.RGBA_8888, colorSpace: CanvasKit.ColorSpace.SRGB }, pixels, width * 4);
    if (!image) return;
    state.resource.image?.delete();
    Object.assign(state.resource, { image, bitmapWidth: width, bitmapHeight: height });
    // Decoder formats may carry alpha. Retain only this coherent frame's
    // owned copy; stopping/replacing the presentation releases it.
    const words = new Uint32Array(pixels.buffer);
    const opaque = opaquePixelRows(words, 0, words.length, 1, words.length);
    p.spare = p.frame?.pixels;
    p.frame = {pixels,width,height,opaque};
    p.serial = serial;
  }

  // A separate video plane cannot participate in a filter above it. The
  // ordinary painter samples each decoded frame together with its backdrop.
  function separableVideoItem(region) {
    let video = null;
    for (const item of visibleItems(page.displayList, region, viewport)) {
      if (item.op === "drawVideo") {
        if (video || item.filters) return null;
        video = item;
      } else if (video && (item.op === "backdropFilter" || item.filters?.some(group=>group.blend))) return null;
    }
    return video;
  }

  function blackVideoPlan(region) {
    if (!onVideo || embedded) return null;
    const item = separableVideoItem(region);
    if (!item) return null;
    const resource = page.displayList.images[item.image];
    const state = [...page.media.values()].find(state => state.resource === resource);
    const frame = state?.video?.presentation?.frame;
    if (!frame?.opaque || !state.playing || state.video.done || state.buffering || state.presentationFailed
      || state.document !== page.document || !state.element.isConnected || item.fixed) return null;
    if (!videoLayerGeometry(item,region,page.deviceScaleFactor).replayable) return null;
    return {resource,frame,presentationId:state.video.presentation.id,separateCaptions:!item.transform &&
      (!item.pictureRect || (item.pictureRect.width <= item.rect.width && item.pictureRect.height <= item.rect.height))};
  }

  // Apply the subtitle to the video's contribution, below foreground DOM and controls.
  // A new cue gets fresh buffers because the compositor may still be reading the old layer.
  function withVideoCaptions(entry, width, height, scale) {
    const {id, base, mask, rect, resource, controls} = entry;
    const layer = {id, base, mask, rect};
    staticVideoLayers.set(layer, entry);
    if (!resource.captions?.length) return layer;
    const x = Math.max(0,rect.x), y = Math.max(0,rect.y);
    const w = Math.min(width,rect.x+rect.width)-x, h = Math.min(height,rect.y+rect.height)-y;
    if (w<=0 || h<=0) return layer;
    const surface = makeRasterSurface(CanvasKit,w,h);
    const paint = new CanvasKit.Paint();
    try {
      const canvas = surface.getCanvas();
      canvas.clear(CanvasKit.TRANSPARENT);
      paintCaptions(canvas,paint,resource,
        [rect.x-x,rect.y-y,rect.x-x+rect.width,rect.y-y+rect.height],scale,controls);
      surface.flush();
      const overlay = rasterReadback.readSurface(surface,w,h,{premultiplied:true,allocate:n=>new Uint8Array(n)});
      layer.base = new Uint8Array(base.buffer.slice(base.byteOffset,base.byteOffset+base.byteLength));
      layer.mask = new Uint8Array(mask.buffer.slice(mask.byteOffset,mask.byteOffset+mask.byteLength));
      for (let row=0;row<h;row++) for (let col=0;col<w;col++) {
        const src=(row*w+col)*4, dst=((y+row)*width+x+col)*4, alpha=overlay[src+3];
        if (!alpha) continue;
        for (let c=0;c<3;c++) {
          const weight=mask[dst+c];
          layer.base[dst+c]=Math.min(255,base[dst+c]+Math.round(weight*overlay[src+c]/255));
          layer.mask[dst+c]=Math.round(weight*(255-alpha)/255);
        }
      }
    } finally { paint.delete(); surface.dispose(); }
    return layer;
  }

  function makeVideoLayer(canvas, surface, region, scale, width, height, pixels, blackPlan = null) {
    if (!onVideo) return null;
    const item = separableVideoItem(region);
    const resource = item && page.displayList.images[item.image];
    const state = [...page.media.values()].find(state => state.resource === resource);
    const eligible = state?.playing && !state.needsPosition && state.video && Number.isFinite(state.video.shownTime) && !state.video.done && !state.buffering
      && !state.presentationFailed && !item.fixed
      && (!item.transform || (item.transform.a > 0 && item.transform.d > 0 && !item.transform.b && !item.transform.c));
    for (const other of page.media.values()) if (!eligible || other !== state)
      resumeWithoutPresentation(other, stopVideoPresentation(other));
    if (!eligible) return null;
    const video = state.video;
    if (!video.presentation) {
      const id = nextVideoPresentation++;
      const shared = new SharedArrayBuffer(16 + 480 * 480 * 4);
      video.presentation = { id, shared, serial: 0, revision: 0, prepared: false };
      onVideo({ type: "video-open", id, shared, bytes: video.bytes, quality: state.videoQuality,
        snapshotId: video.snapshotId, generation: video.openedGeneration,
        options: decodeOptions(state.videoMime || state.contentType, state.url), time: mediaTime(state),
        startTime: video.startTime ?? 0, endTime: video.endTime ?? Infinity,
        hasAudio: audioDrivesClock(state) && !state.sound?.done && !state.sound?.outputFailed, audioId: state.sound?.id ?? null,
        audioStart: state.sound ? state.sound.streamStart / state.sound.decoder.sampleRate : 0 });
    }
    const {rect} = videoLayerGeometry(item,region,scale);
    // Reuse the ordinary raster outside the video. Only this region can
    // differ between the black/white passes, including subtitles and overlays.
    const bounds = videoMaskBounds(item, region, scale, width, height);
    let cullPadding = 2;
    for (const entry of page.displayList.items) if (entry.transform) {
      // Display-list bounds are in CSS space; transformed device rounding may
      // reach beyond them. Unknown transforms keep conservative full culling.
      const {a, d} = entry.transform;
      cullPadding = Math.max(cullPadding, Math.abs(a) + 1, Math.abs(d) + 1);
    }
    const blackAlreadyRasterized = blackPlan !== null && blackPlan.resource === resource && pixels.length === width * height * 4;
    const {base, mask} = rasterVideoMask({kit:CanvasKit, canvas, surface, width, height, pixels,
      bounds, region, scale, cullPadding, shared: Boolean(onFrame && !embedded), blackAlreadyRasterized, background:canvasColor(CanvasKit, page.backgroundColor),
      paint:(white, dirtyView) => paintDisplayList(canvas, page.displayList, region, scale, {resource, white, omitCaptions:blackPlan?.separateCaptions}, dirtyView),
      hints:() => drawHints(canvas, region),
    });
    const layer = {id:video.presentation.id, base, mask, rect};
    const videoLayer = blackPlan?.separateCaptions
      ? withVideoCaptions({...layer, resource, controls:item.controls}, width, height, scale) : layer;
    if (blackPlan) {
      // The mask owns a copy of the black raster. Restore the picture into
      // the ordinary tile before publishing it to the compositor.
      if (!blackAlreadyRasterized || videoLayer.base !== base) pixels.set(videoLayer.base);
      compositeVideoPixels({pixelWidth:width, pixelHeight:height, videoLayer}, blackPlan.frame, pixels, "rgba");
    }
    return videoLayer;
  }

  function isPipe(value) {
    return Boolean(value && typeof value.waitFor === "function" && typeof value.bytes === "function");
  }

  function bindSourcePipes(state) {
    const pipes = state.mediaSource?.streamPipes?.();
    if (!pipes) return;
    if (pipes.video) state.videoPipe = pipes.video;
    if (pipes.audio) state.audioPipe = pipes.audio;
    state.pipe = state.videoPipe ?? state.audioPipe ?? state.pipe;
    state.videoMime = pipes.videoMime || state.videoMime;
    state.audioMime = pipes.audioMime || state.audioMime;
    state.audioHasMedia = pipes.audioReady;
  }

  /** Fetches (or attaches MSE pipes), probes a prefix, and opens decoders. */
  function prepareMedia(state) {
    return state.preparing ??= (async () => {
      if (!state.bytes && (state.selectedBlob || isNativeBlob(state.input))) {
        const {body, contentType} = await readBlobResource(state.selectedBlob ?? state.input);
        if (!currentMediaState(state)) return;
        state.bytes = body;
        state.contentType = contentType;
        state.resource.originClean = true;
      }
      if (!state.pipe && !state.bytes) {
        const response = await fetchResource(state.url, state.showsPicture ? "video" : "audio");
        if (!currentMediaState(state)) return;
        if (!response.ok) throw new Error(`media ${state.url} failed with HTTP ${response.status}`);
        const finalURL = response.url || state.url;
        const pageOrigin = ownWindow.origin();
        state.resource.originClean = !response.crossedOrigin && (state.url.startsWith("data:")
          || (state.url.startsWith("blob:") && Boolean(page.realm?.blobEntry?.(state.url)))
          || (pageOrigin !== "null" && originOf(state.url) === pageOrigin && originOf(finalURL) === pageOrigin));
        state.contentType = response.contentType ?? "";
        if (isPipe(response.body)) {
          state.pipe = response.body;
          state.videoPipe = state.pipe;
          state.audioPipe = state.pipe;
        } else {
          state.bytes = response.body;
        }
      }
      await ensureProbed(state);
      if (currentMediaState(state)) watchProgressiveMetadata(state);
    })().finally(() => { state.preparing = null; });
  }

  function loadMedia(state) {
    state.loading ??= (async () => {
      if (state.mediaSource) {
        await state.mediaSource.waitForPipes();
        if (!currentMediaState(state)) return;
        bindSourcePipes(state);
        await ensureProbed(state);
      } else await prepareMedia(state);
      if (!currentMediaState(state)) return;
      if (state.hasVideo && !state.video) await openVideoDecoder(state);
      // A separate audio buffer often arrives as an init segment, or empty.
      // That is not a broken video: picture plays, and sound attaches later.
      if (state.hasAudio && audio && !state.sound) {
        try {
          let opened = await openAudioDecoder(state);
          // With separate MSE buffers the audio init segment often arrives
          // before its first media segment. Starting the video clock here
          // makes ensureAudio seek past the opening words once sound becomes
          // decodable. Briefly wait for that first segment so both start at 0.
          const audioPipe = state.audioPipe ?? state.pipe;
          const separateAudio = state.audioPipe && state.audioPipe !== state.videoPipe;
          if (state.video && audioPipe && !audioPipe.done && !audioPipe.error
            && (!opened || (separateAudio && !state.audioHasMedia))) {
            const deadline = hostPerformance.now() + 750;
            do {
              const mark = audioPipe.size + 1;
              const remaining = Math.max(0, deadline - hostPerformance.now());
              await Promise.race([
                audioPipe.waitFor(mark),
                new Promise((resolve) => hostSetTimeout(resolve, remaining)),
              ]);
              bindSourcePipes(state);
            } while (separateAudio && !state.audioHasMedia && !audioPipe.done && !audioPipe.error
              && hostPerformance.now() < deadline);
            if (!audioPipe.error) opened = await openAudioDecoder(state);
            if (!opened && separateAudio && !state.audioHasMedia && !audioPipe.done && !audioPipe.error)
              state.videoClockPipe = audioPipe;
          }
        } catch (error) {
          if (!state.video) throw error;
          reportError(error);
        }
      }
      if (!state.mediaSource && (state.sound || state.video)) mediaDataAvailable(state);
    })().finally(() => { state.loading = null; });
    return state.loading;
  }

  // A probe belongs to one immutable snapshot, not merely one media element.
  // Read MSE's current pipes directly: removeSourceBuffer/changeType can happen
  // while the demuxer is awaiting its result, before another append notifies us.
  function mediaProbeInput(state, time = 0) {
    const pipes = state.mediaSource?.streamPipes?.();
    const pipe = pipes ? pipes.video : state.videoPipe ?? state.pipe;
    const selected = pipe?.snapshotAt?.(time);
    return { pipe, generation: pipe?.generation, id: selected?.id,
      start: selected?.startTime, end: selected?.endTime,
      mime: pipes?.videoMime ?? state.videoMime ?? state.contentType,
      bytes: selected?.bytes ?? (pipe ? pipe.bytes() : state.bytes) };
  }

  function sameMediaProbeInput(a, b) {
    return a && a.pipe === b.pipe && a.generation === b.generation
      && a.id === b.id && a.start === b.start && a.end === b.end && a.mime === b.mime
      // Versioned pipe snapshots are immutable. An incomplete MP4 header can
      // be reassembled into a fresh array on each read without new input.
      && (a.bytes === b.bytes || (a.pipe && Number.isSafeInteger(a.generation)
        && a.bytes?.byteLength === b.bytes?.byteLength));
  }

  async function probeMediaInput(state, input) {
    if (sameMediaProbeInput(state.lastProbe?.input, input)) return state.lastProbe.result;
    const result = await videoDecoder.probe(input.bytes);
    // A failed probe remains retryable, including retries of identical bytes.
    state.lastProbe = { input, result };
    return result;
  }

  async function waitForProbeBytes(state, input, size) {
    let waiting = state.probeByteWait;
    if (!waiting || waiting.pipe !== input.pipe || waiting.size !== size) {
      waiting = { pipe: input.pipe, size, promise: null };
      waiting.promise = input.pipe.waitFor(size).finally(() => {
        if (state.probeByteWait === waiting) state.probeByteWait = null;
      });
      state.probeByteWait = waiting;
    }
    let wake;
    const changed = new Promise(resolve => { wake = resolve; state.wakeProbe = resolve; });
    state.probeWaitInput = input;
    try { await Promise.race([waiting.promise, changed]); }
    finally {
      if (state.wakeProbe === wake) { state.wakeProbe = null; state.probeWaitInput = null; }
    }
  }

  /** Probe until the growing body exposes a picture or sample rate, or ends. */
  function ensureProbed(state) {
    if (state.probed) return;
    // loadMedia and the first append share this transaction. A second waiter
    // must not start another probe or wait forever for an unnecessary byte.
    return state.initialProbe ??= probeInitialMedia(state).finally(() => { state.initialProbe = null; });
  }

  async function probeInitialMedia(state) {
    let rejected = null;
    while (currentMediaState(state) && !state.error) {
      const input = mediaProbeInput(state), {pipe, bytes} = input;
      if (pipe?.error) throw pipe.error;
      if (pipe && !pipe.done && sameMediaProbeInput(rejected, input)) {
        await waitForProbeBytes(state, input, pipe.size + 1);
        continue;
      }
      if (!bytes?.byteLength) {
        if (!pipe || pipe.done) throw new Error(`media ${state.url}: empty response`);
        await waitForProbeBytes(state, input, pipe.size + 1);
        continue;
      }
      try {
        const probe = await probeMediaInput(state, input);
        if (!currentMediaState(state)) return;
        if (!sameMediaProbeInput(input, mediaProbeInput(state))) continue;
        const videoReady = probe.video?.width > 0;
        const audioReady = probe.audio?.sampleRate > 0;
        if (!videoReady && !audioReady) {
          if (!pipe || pipe.done) throw new Error(`media ${state.url}: no supported tracks`);
          rejected = input;
          continue;
        }
        const previousDuration = state.duration;
        if (!state.durationOverride) state.duration = probe.duration ?? NaN;
        state.hasVideo = Boolean(state.showsPicture && videoReady);
        if (state.hasVideo) {
          state.videoWidth = probe.video.width;
          state.videoHeight = probe.video.height;
          updateVideoLayoutDimensions(state, state.videoWidth, state.videoHeight);
        }
        state.hasAudio = Boolean(audioReady || (state.audioPipe && state.audioPipe !== pipe));
        state.probed = true;
        const end = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 0.001;
        state.bufferedEnd = end;
        state.mediaSource?.noteBuffered(end);
        state.resource.duration = state.duration;
        if (!Object.is(previousDuration, state.duration)) {
          mediaEvent(state, "durationchange");
          if (!currentMediaState(state)) return;
        }
        if (state.hasVideo) {
          mediaEvent(state, "resize");
          if (!currentMediaState(state)) return;
        }
        const start = defaultPlaybackPositions.get(state.element) ?? (state.mediaSource ? null : mediaStartTime(state.url) || null);
        defaultPlaybackPositions.delete(state.element);
        mediaEvent(state, "loadedmetadata");
        if (start != null && !state.seekSerial && currentMediaState(state)) void seekMedia(state.element, start);
        return;
      } catch (error) {
        if (!currentMediaState(state)) return;
        if (!sameMediaProbeInput(input, mediaProbeInput(state))) continue;
        if (!pipe || pipe.done) throw error;
        rejected = input;
      }
    }
  }

  /** A later MSE append can extend the duration and the buffered range. */
  function refreshProbe(state) {
    // Audio-only appends do not wake a waiter on unchanged video bytes.
    if (state.wakeProbe && !sameMediaProbeInput(state.probeWaitInput, mediaProbeInput(state))) state.wakeProbe();
    state.probePending = true;
    if (state.probing) return state.probing;
    state.probing = (async () => {
      do {
        state.probePending = false;
        if (!currentMediaState(state)) return;
        if (!state.probed) {
          try { await ensureProbed(state); } catch {}
          continue;
        }
        const time = mediaTime(state), input = mediaProbeInput(state, time);
        if (!input.pipe?.size) continue;
        try {
          const probe = await probeMediaInput(state, input);
          if (!currentMediaState(state)) return;
          // Compare the same selection point. Continuous WebM snapshots trim
          // their prefix as playback advances, even without any new input.
          // A seek into another initialization epoch must still reject the
          // old result; reading only its id leaves lazy snapshot bytes alone.
          if (!sameMediaProbeInput(input, mediaProbeInput(state, time))
            || (input.id !== undefined && input.pipe.snapshotAt(mediaTime(state)).id !== input.id)) {
            state.probePending = true;
            continue;
          }
          if (!state.durationOverride && probe.duration != null && probe.duration !== state.duration) {
            state.duration = probe.duration;
            state.resource.duration = probe.duration;
            mediaEvent(state, "durationchange");
            if (!currentMediaState(state)) return;
          }
          const end = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : Math.max(state.bufferedEnd, 0.001);
          state.bufferedEnd = end;
          state.mediaSource?.noteBuffered(end);
          if (probe.video?.width > 0 && state.showsPicture) {
            const decoder = state.video?.decoder;
            const resized = (!decoder?.width && state.videoWidth !== probe.video.width)
              || (!decoder?.height && state.videoHeight !== probe.video.height);
            state.hasVideo = true;
            state.videoWidth = probe.video.width;
            state.videoHeight = probe.video.height;
            if (resized) {
              updateVideoLayoutDimensions(state, decoder?.width || state.videoWidth, decoder?.height || state.videoHeight);
              mediaEvent(state, "resize");
              if (!currentMediaState(state)) return;
            }
          }
          if (probe.audio?.sampleRate > 0 && (!state.unusableAudioPipe || (state.audioPipe ?? state.pipe) !== state.unusableAudioPipe)) state.hasAudio = true;
        } catch {}
      } while (state.probePending);
    })().finally(() => {
      state.probing = null;
      // A notification queued as this promise settles still needs one pass.
      if (state.probePending && currentMediaState(state)) void refreshProbe(state);
    });
    return state.probing;
  }

  /** Refresh duration as a progressive response grows, especially MP3. */
  function watchProgressiveMetadata(state) {
    const pipe = state.pipe;
    if (!pipe || pipe.done || state.metadataWatch) return;
    state.metadataWatch = (async () => {
      let mark = Math.max(pipe.size + 1, pipe.size * 2);
      while (state.document === page.document && !pipe.error) {
        await pipe.waitFor(mark);
        if (state.document !== page.document || pipe.error) return;
        await refreshProbe(state);
        if (pipe.done) {
          notifyEnoughMedia(state);
          return;
        }
        mark = Math.max(pipe.size + 64 * 1024, pipe.size * 2);
      }
    })().catch((error) => reportError(error)).finally(() => {
      state.metadataWatch = null;
    });
  }

  // Content-probed when the URL has a container extension. Blob MSE URLs do
  // not, so the SourceBuffer MIME selects the demuxer.
  function decodeOptions(mime, url) {
    let path = "";
    try {
      path = url ? new URL(url).pathname : "";
    } catch {}
    const hint = formatHint(path);
    if (hint) return { format: hint };
    if (/\.(mp4|m4v|m4a|webm|mkv|ogg|ogv|mp3|wav|aac|flac)$/i.test(path)) return {};
    const format = containerFormat(mime);
    return format ? { format } : {};
  }

  function snapshot(pipe, bytes, time = 0) {
    return pipe?.snapshotAt ? pipe.snapshotAt(time).bytes : pipe ? pipe.bytes() : bytes;
  }

  async function openVideoDecoder(state, time = mediaTime(state)) {
    stopVideoPresentation(state);
    const pipe = state.videoPipe ?? state.pipe;
    const generation = pipe?.generation ?? 0;
    const selected = pipe?.snapshotAt?.(time);
    const bytes = selected?.bytes ?? snapshot(pipe, state.bytes);
    if (!bytes?.byteLength) throw new Error(`media ${state.url}: no video bytes`);
    const previousWidth = state.video?.decoder.width || state.videoWidth;
    const previousHeight = state.video?.decoder.height || state.videoHeight;
    state.video?.decoder.close();
    const decoder = timeVideoDecoder(await videoDecoder.decode(bytes, decodeOptions(state.videoMime || state.contentType, state.url)), bytes);
    state.video = { decoder, bytes, frameTime: selected?.startTime ?? 0, done: false, pipe, openedGeneration: generation,
      snapshotId: selected?.id, startTime: selected?.startTime ?? 0, endTime: selected?.endTime ?? Infinity };
    trace?.(`video decoded ${state.url}: ${decoder.width}x${decoder.height}`);
    publishVideoDimensions(state, previousWidth, previousHeight);
  }

  function publishVideoDimensions(state, previousWidth, previousHeight) {
    if (!currentMediaState(state)) return;
    const decoder = state.video.decoder;
    updateVideoLayoutDimensions(state, decoder.width, decoder.height);
    if (decoder.width !== previousWidth || decoder.height !== previousHeight) mediaEvent(state, "resize");
  }

  function updateVideoLayoutDimensions(state, width, height) {
    if (state.resource.hasIntrinsicVideoSize && state.resource.width === width && state.resource.height === height) return;
    // Intrinsic layout caches key resources by identity. Ordinary frame updates stay mutable.
    state.resource = {...state.resource, width, height, hasIntrinsicVideoSize: true};
    page.resources.set(state.element, state.resource);
    invalidateReplacedResource(state.element);
    refresh();
  }

  /**
   * Opens the audio decoder on the current snapshot.
   * Returns false when the pipe can still grow into something decodable
   * (no bytes yet, or audio_open hit EOF / invalid data on a short prefix).
   * The previous decoder stays until a new one succeeds.
   */
  async function openAudioDecoder(state, { keepStream = false, time = mediaTime(state) } = {}) {
    const serial = state.seekSerial;
    const operation = (state.audioOpenSerial ?? 0) + 1;
    state.audioOpenSerial = operation;
    const pipe = state.audioPipe ?? state.pipe;
    const generation = pipe?.generation ?? 0;
    const selected = pipe?.snapshotAt?.(time);
    const bytes = selected?.bytes ?? snapshot(pipe, state.bytes);
    const pending = () => pipe && !pipe.done && !pipe.error;
    const missingAudio = error => {
      if (!pipe?.done || state.sound || !state.video) throw error;
      if (!currentMediaState(state) || state.seekSerial !== serial || state.audioOpenSerial !== operation
        || (state.audioPipe ?? state.pipe) !== pipe) return false;
      // A completed track without decodable audio cannot drive the clock.
      state.base = presentedMediaTime(state);
      state.unusableAudioPipe = pipe;
      state.hasAudio = false;
      state.clockStart = hostPerformance.now();
      if (state.video.presentation) onVideo?.({type: "video-bind", id: state.video.presentation.id,
        audioId: null, hasAudio: false, time: state.base});
      reportError(error);
      return false;
    };
    if (!bytes?.byteLength) {
      if (pending()) return false;
      return missingAudio(new Error(`media ${state.url}: no audio bytes`));
    }
    let decoder;
    try {
      decoder = await videoDecoder.decodeAudio(bytes, decodeOptions(state.audioMime || state.contentType, state.url));
    } catch (error) {
      if (pending() || (pipe && pipe.generation !== generation)) return false;
      return missingAudio(error);
    }
    let firstSamples = null;
    try {
      firstSamples = decoder.nextSamples();
    } catch (error) {
      decoder.close();
      if (pending() || (pipe && pipe.generation !== generation)) return false;
      return missingAudio(error);
    }
    if (!firstSamples && (pending() || (pipe?.done && state.video && !state.sound))) {
      decoder.close();
      if (pending()) return false;
      return missingAudio(new Error(`media ${state.url}: no audio samples`));
    }
    if (state.document !== page.document || state.seekSerial !== serial || state.audioOpenSerial !== operation) {
      decoder.close();
      return false;
    }
    const previous = state.sound;
    const previousId = previous?.id ?? null;
    if (keepStream && previousId != null
      && (previous.decoder.sampleRate !== decoder.sampleRate || previous.decoder.channels !== decoder.channels)) {
      decoder.close();
      throw new Error("audio format changed while output stream is active");
    }
    if (state.videoClockPipe === pipe && pipe && !previous) {
      state.base = presentedMediaTime(state);
      state.clockStart = null;
      state.videoClockPipe = null;
    }
    previous?.decoder.close();
    state.sound = { decoder, id: null, position: Math.round((selected?.startTime ?? 0) * decoder.sampleRate),
      pending: firstSamples, history: [], finishing: false, done: false,
      pipe, openedGeneration: generation, snapshotId: selected?.id,
      startTime: selected?.startTime ?? 0, endTime: selected?.endTime ?? Infinity };
    if (keepStream && previousId != null) {
      // The output stream carries on with the new decoder's samples.
      Object.assign(state.sound, { id: previousId, streamStart: previous.streamStart,
        playedTime: previous.playedTime, owed: previous.owed ?? 0 });
    } else if (previousId != null) audio?.close(previousId);
    trace?.(`audio decoded ${state.url}: ${decoder.sampleRate} Hz, ${decoder.channels} channels`);
    return true;
  }

  /** Attaches sound once a separate audio buffer becomes decodable. */
  function ensureAudio(state) {
    // loadMedia/refillMedia own decoder replacement. An append arriving while
    // either awaits bytes must not start a second opener and reset live audio
    // back to the first packet.
    if (state.loading || state.refilling || state.sound || state.audioWatch || !state.hasAudio || !audio) return;
    const pipe = state.audioPipe ?? state.pipe;
    if (!pipe) return;
    state.audioWatch = (async () => {
      try {
        while (state.playing && !state.sound && state.document === page.document) {
          const generation = pipe.generation;
          let opened = false;
          try {
            opened = await openAudioDecoder(state);
          } catch (error) {
            if (state.video) reportError(error);
            else if (state.document === page.document) failMedia(state, error, 4);
            return;
          }
          if (opened && state.sound && state.playing && state.document === page.document) {
            await positionAudio(state, mediaTime(state));
            if (state.sound && !state.sound.id) startMedia(state);
            return;
          }
          if (state.sound || pipe.error) return;
          if (pipe.generation !== generation && !state.unusableAudioPipe) continue;
          if (pipe.done) return;
          const size = pipe.size;
          await pipe.waitFor(size + 1);
        }
      } finally {
        state.audioWatch = null;
      }
    })();
  }

  /**
   * The decoder was opened on a snapshot that is not the finished body.
   * null and a truncated-file error both mean "wait", not "ended".
   */
  function needsMore(track) {
    const pipe = track?.pipe;
    if (!pipe || pipe.error) return false;
    const atBoundary = Number.isFinite(track.endTime) && (track.frameTime !== undefined
      ? track.frameTime + 1e-6 >= track.endTime
      : track.position >= Math.round(track.endTime * track.decoder.sampleRate));
    return pipe.generation !== track.openedGeneration || !pipe.done || atBoundary;
  }

  /** A click on the media: on its progress track it seeks, anywhere else it plays or pauses. */
  function clickMedia(element, x, y) {
    const box = viewportBounds(element);
    const state = page.media.get(element);
    const duration = state?.duration;
    if (box && Number.isFinite(duration) && duration > 0) {
      const layout = mediaBarLayout(box.width);
      const onBar = element.tagName === "AUDIO" || y - box.top >= box.height - MEDIA_BAR_HEIGHT;
      const relative = x - box.left;
      if (onBar && relative >= layout.trackStart - 6) {
        const fraction = Math.min(1, Math.max(0, (relative - layout.trackStart) / (layout.trackEnd - layout.trackStart)));
        void seekMedia(element, fraction * duration);
        return;
      }
    }
    if (state?.playing) pauseMedia(element);
    else void playMedia(element);
  }

  async function playMedia(element, automatic = false) {
    if(!automatic)mediaLoading.resume(element);
    const state = mediaStateFor(element);
    if (state && !automatic) state.automatic = false;
    if (!state && !elementSourceObjects.has(element)) {
      queueMediaSelection(element);
      const selection = mediaSelections.get(element);
      if (selection) selection.playPending = true;
    }
    if (!state) return;
    if (state.playing) return state.streamStart?.promise;
    hidePoster(element);
    const streamStart = state.liveStream && state.showsPicture ? Promise.withResolvers() : null;
    state.streamStart = streamStart;
    const resumePresentation = Boolean(state.needsPosition && state.sound && !state.sound.done
      && state.video?.needsLocalPosition && !state.presentationFailed && Number.isFinite(state.video.shownTime));
    state.error = null;
    state.showingMedia = true;
    setMediaPlaying(state, true);
    state.reportedPlaying = false;
    // The paused flag changes synchronously, but the play notification is
    // a media task. Listeners added immediately after play() must see it.
    if (!state.liveStream && !state.mediaSource) {
      // At HAVE_FUTURE_DATA HTML takes the pending play promises out of
      // the list immediately. A later pause does not abort those promises.
      const playable = mediaReadyState(element) >= 3;
      await new Promise(resolve => hostSetTimeout(resolve, 0));
      if (!currentMediaState(state) || !state.playing) return playable ? undefined : "interrupted";
    }
    playbackEvent(state, "play", mediaEvent);
    if (!state.liveStream && !state.mediaSource && (!state.playing || !currentMediaState(state))) return "interrupted";
    if (state.liveStream) {
      // A play listener can pause the receiver or replace its source.
      if (!state.playing || !currentMediaState(state) || state.streamStart !== streamStart) return streamStart?.promise;
      state.lastStreamFrameAt = null;
      streamPlayers.add(state);
      const source = page.media.get(selectedStreamVideo(state.input));
      if (source) presentStreamFrame(state, source);
      const canvas = selectedCanvasSource(state.input);
      if (canvas?.holder.image) presentStreamImage(state, canvas.holder.image);
      return streamStart?.promise;
    }
    try {
      await loadMedia(state);
      if (!currentMediaState(state)) return;
      if (state.ended) {
        state.ended = false;
        await positionMedia(state, 0);
      } else if (state.needsPosition) {
        // After a pause the audio decoder is ahead of where playing resumes.
        const moved = await skipPlayedAudio(state);
        await positionMedia(state, state.base, { videoToo: moved, resumePresentation });
      }
      state.needsPosition = false;
    } catch (error) {
      if (currentMediaState(state)) failMedia(state, error, state.pipe?.error ? 2 : 4);
      return;
    }
    if (!state.playing || state.document !== page.document) return;
    if (!state.video && !state.sound) {
      // Nothing this engine can play (audio with no audio output).
      failMedia(state, new Error(`media ${state.url}: nothing to play`), 4);
      return;
    }
    if (resumePresentation && state.sound && !state.sound.done && state.video?.needsLocalPosition
      && Number.isFinite(state.video.shownTime) && !state.presentationFailed) {
      // Revalidate the current display list before starting the audio clock.
      // A paused video may have been hidden, removed, or transformed.
      rasterized.list = null;
      page.resourcePaintDirty = true;
      page.needsPaint = true;
      refresh();
    }
    startMedia(state);
  }

  // Keep completed intervals immutable so earlier page snapshots stay stable.
  function playedRanges(state, until) {
    const ranges = state.playedRanges ?? [];
    const start = state.playedStart;
    if (start == null) return ranges;
    const end = Number.isFinite(until) ? until : presentedMediaTime(state);
    if (!(end > start)) return ranges;
    const result = [];
    let left = start, right = end;
    for (const range of ranges) {
      if (range[1] < left) result.push(range);
      else if (range[0] > right) {
        result.push([left, right]);
        [left, right] = range;
      } else {
        left = Math.min(left, range[0]);
        right = Math.max(right, range[1]);
      }
    }
    result.push([left, right]);
    return result;
  }

  function finishPlayedRange(state, until) {
    if (state.playedStart == null) return;
    state.playedRanges = playedRanges(state, until);
    state.playedStart = null;
  }

  function abortStreamStart(state) {
    state.streamStart?.reject(new DOMException("Stream playback was interrupted", "AbortError"));
    state.streamStart = null;
  }

  function pauseMedia(element, automatic = false) {
    if (!page.media.has(element)) queueMediaSelection(element);
    const selection = mediaSelections.get(element);
    const state = page.media.get(element);
    if (!automatic) {
      if (state) state.automatic = false;
      if (selection) {
        selection.ignoreAutoplay = true;
        selection.playPending = false;
      }
    }
    if (!state?.playing) return;
    abortStreamStart(state);
    streamPlayers.delete(state);
    finishPlayedRange(state);
    state.base = presentedMediaTime(state);
    trace?.(`media pause at ${state.base.toFixed(3)}s`);
    stopClock(state);
    state.needsPosition = true;
    setMediaPlaying(state, false);
    playbackEvent(state, "pause", mediaEvent);
  }

  async function seekMedia(element, seconds) {
    hidePoster(element);
    const state = mediaStateFor(element);
    if (!state || state.liveStream) return;
    state.showingMedia = true;
    trace?.(`media seek to ${Number(seconds).toFixed(3)}s from ${mediaTime(state).toFixed(3)}s`);
    const serial = ++state.seekSerial;
    state.seekTarget = Math.max(0, Math.min(Number.isFinite(state.duration) ? state.duration : Infinity, Number(seconds) || 0));
    hostQueueMicrotask(() => {
      if (state.seekSerial === serial && currentMediaState(state)) mediaEvent(state, "seeking");
    });
    const wasPlaying = state.playing;
    if (wasPlaying) stopClock(state);
    // A seek goes where it is told, whatever the output still plays.
    state.outputEnd = null;
    try {
      if (state.refilling) await state.refilling.catch(() => {});
      if (state.seekSerial !== serial) return;
      await loadMedia(state);
      if (state.seekSerial !== serial || !currentMediaState(state)) return;
      const target = Math.max(0, Math.min(Number.isFinite(state.duration) ? state.duration : Infinity, Number(seconds) || 0));
      state.ended = false;
      await positionMedia(state, target);
      if (state.seekSerial !== serial || !currentMediaState(state)) return;
      state.needsPosition = false;
      // A paused video shows the frame it landed on.
      if (state.video && !wasPlaying) drawVideoFrame(state, true);
    } catch (error) {
      if (state.seekSerial === serial) state.seekTarget = null;
      reportError(error);
      return;
    }
    state.seekTarget = null;
    state.resource.time = presentedMediaTime(state);
    repaintMedia();
    mediaEvent(state, "timeupdate");
    if (state.seekSerial === serial && currentMediaState(state)) mediaEvent(state, "seeked");
    if (wasPlaying && state.playing && state.seekSerial === serial && currentMediaState(state)) startMedia(state);
  }

  /** Moves the decoders (and the clock's base) to `seconds`. */
  async function positionMedia(state, seconds, { videoToo = true, resumePresentation = false } = {}) {
    state.base = seconds;
    if (state.video && videoToo) await placeVideo(state, seconds, resumePresentation);
    if (state.sound) await positionAudio(state, seconds);
  }

  /** Seek, reopening on a longer snapshot when the target is not in this prefix yet. */
  async function placeVideo(state, seconds, resumePresentation = false) {
    const previous = state.video, resource = state.resource;
    const keepPicture = resumePresentation && state.sound && !state.sound.done && previous?.needsLocalPosition
      && !previous.done && !state.presentationFailed && Number.isFinite(previous.shownTime);
    for (let attempt = 0; attempt < 8; attempt++) {
      const pipe = state.videoPipe ?? state.pipe;
      const selected = pipe?.snapshotAt?.(seconds);
      // A seek beyond an old snapshot can succeed at its last keyframe.
      // Reopen on newer bytes first; an exception does not detect that case.
      const stale = pipe && (pipe !== state.video?.pipe || pipe.generation !== state.video?.openedGeneration);
      if (!state.video || state.video.done || seconds === 0 || attempt > 0
        || stale || (selected && selected.id !== state.video.snapshotId)) await openVideoDecoder(state, seconds);
      if (keepPicture && attempt === 0 && state.resource === resource
        && state.video.pipe === previous.pipe && state.video.snapshotId === previous.snapshotId
        && state.video.startTime === previous.startTime && seconds < state.video.endTime) {
        // This same-epoch picture is still on screen. Let a freshly validated
        // presentation locate its own keyframe; local fallback stays lazy.
        state.video.shownTime = previous.shownTime;
        state.video.hideUntil = Math.max(seconds, previous.hideUntil ?? 0);
        state.video.needsLocalPosition = true;
        state.video.done = false;
        return;
      }
      try {
        state.video.frameTime = seekToKeyframe(state.video.decoder, seconds, state.video.startTime, state.video.bytes);
        state.video.hideUntil = seconds;
        state.video.done = false;
        return;
      } catch (error) {
        if (!needsMore(state.video)) throw error;
        const pipe = state.video.pipe;
        const size = pipe.size;
        await pipe.waitFor(size + 1);
        if (pipe.error) throw pipe.error;
        if (pipe.size === size) throw error;
      }
    }
  }

  /** Puts the audio decoder at `seconds`: from the kept history, by decoding ahead, or from the start. */
  async function positionAudio(state, seconds) {
    const transaction = {};
    state.audioPositioning = transaction;
    const serial = state.seekSerial;
    try {
      if (state.sound) trace?.(`audio positioned at ${seconds.toFixed(3)}s (was at ${(state.sound.position / state.sound.decoder.sampleRate).toFixed(3)}s)`);
      const sound = state.sound;
      const { sampleRate, channels } = sound.decoder;
      const target = Math.max(0, Math.round(seconds * sampleRate));
      sound.done = false;
      const historyStart = sound.history[0]?.start ?? Infinity;
      if (target >= historyStart && target < sound.position) {
        // Resume inside audio already decoded: take it from the history.
        const parts = [];
        for (const chunk of sound.history) {
          const frames = chunk.samples.length / channels;
          if (chunk.start + frames <= target) continue;
          parts.push(chunk.start >= target ? chunk.samples : chunk.samples.subarray((target - chunk.start) * channels));
        }
        if (sound.pending) parts.push(sound.pending);
        sound.pending = concatSamples(parts);
        sound.position = target;
        sound.history = [];
        return;
      }
      sound.history = [];
      const reached = await advanceAudio(() => state.sound, seconds, {
        needsMore,
        active: () => state.audioPositioning === transaction && state.seekSerial === serial && state.document === page.document,
        reopen: () => openAudioDecoder(state, { keepStream: true, time: seconds }),
        // Seeking into the silent tail positions the video normally. An
        // incomplete snapshot still waits for more PCM in advanceAudio.
        onEnd: sound => { if (state.video && sound.id == null) sound.done = true; },
      });
      if (!reached && !state.sound?.done && state.audioPositioning === transaction && state.seekSerial === serial) {
        throw new Error(`audio could not reach ${seconds.toFixed(3)}s; refusing to replay an earlier prefix`);
      }
    } finally {
      if (state.audioPositioning === transaction) state.audioPositioning = null;
    }
  }

  /** Starts the clock, the audio stream and the frame/time ticks. */
  function startMedia(state) {
    state.playedStart ??= state.base;
    state.ticks ??= createPlaybackTicks(generation => mediaTick(state, generation), hostSetTimeout, hostClearTimeout);
    state.ticks.stop();
    // An output stream held through a stall (see refillMedia) is already
    // open: the clock goes on from where its audio is, and what it asked for
    // meanwhile is sent now.
    if (state.sound && !state.sound.done && state.sound.id != null) {
      const sound = state.sound;
      state.base = mediaTime(state);
      state.clockStart = hostPerformance.now();
      if (state.resyncAudio) audio.resync?.(sound.id);
      state.resyncAudio = false;
      const owed = sound.owed ?? 0;
      sound.owed = 0;
      if (owed > 0) feedAudio(state, owed);
      state.ticks.run();
      return;
    }
    // Opening a PulseAudio stream is asynchronous. Advancing the video clock
    // before the output is ready used to make a later decoder reopen seek
    // audio past PCM which had not actually reached the output yet. Let the
    // output stream establish the common A/V epoch instead.
    if (state.sound && !state.sound.done) {
      state.clockStart = null;
      const presentation = state.video?.presentation;
      if (presentation && !presentation.prepared) {
        // A new audio output must not consume PCM while its independent video
        // decoder is still opening/locating a frame. Active outputs above are
        // preserved; readiness is state as well as an event (no lost wakeup).
        state.awaitingPresentation = { presentation, video: state.video, serial: state.seekSerial };
        return;
      }
      state.awaitingPresentation = null;
      state.awaitingAudio = true;
      openAudioStream(state);
      // A misbehaving output server must not freeze video forever. Normally
      // ready/request arrives almost immediately; this is only a safety net.
      state.audioClockTimer = hostSetTimeout(() => startAudioClock(state, state.sound), 500);
      return;
    }
    state.clockStart = hostPerformance.now();
    if (state.hasAudio) ensureAudio(state);
    state.ticks.run();
  }

  /** Releases a clock which was waiting for audio output to become writable. */
  function startAudioClock(state, sound) {
    if (!state.awaitingAudio || state.sound !== sound || !state.playing) return;
    state.awaitingAudio = false;
    hostClearTimeout(state.audioClockTimer);
    state.audioClockTimer = null;
    state.clockStart = hostPerformance.now();
    state.ticks.run();
  }

  function stopClock(state, { keepAudio = false } = {}) {
    finishPlayedRange(state);
    state.awaitingPresentation = null;
    stopVideoPresentation(state);
    state.ticks?.stop();
    state.clockStart = null;
    state.awaitingAudio = false;
    hostClearTimeout(state.audioClockTimer);
    state.audioClockTimer = null;
    state.outputEnd = null;
    if (state.sound?.id != null && !keepAudio) {
      const sound = state.sound;
      trace?.(`audio stream closed at ${(sound.position / sound.decoder.sampleRate).toFixed(3)}s written, clock ${mediaTime(state).toFixed(3)}s`);
      const { sampleRate, channels } = sound.decoder;
      const start = sound.streamStart ?? sound.position;
      // The output may go on playing the PCM it already holds (some servers
      // drain a closed stream): playing resumes after it, not twice.
      state.outputEnd = Promise.resolve(audio.close(sound.id))
        .then((sentBytes) => (start + (Number(sentBytes) || 0) / (2 * channels)) / sampleRate, () => null);
      sound.id = null;
      sound.finishing = false;
    }
  }

  /**
   * Moves the media clock past the audio the closed output stream still
   * plays (see stopClock). True when it moved, so video must follow.
   */
  async function skipPlayedAudio(state) {
    const end = await (state.outputEnd ?? null);
    state.outputEnd = null;
    if (!Number.isFinite(end) || end <= state.base) return false;
    state.base = Number.isFinite(state.duration) ? Math.min(state.duration, end) : end;
    return true;
  }

  /** Draws the frames the clock has reached, updates time, ends when everything has played. */
  function mediaTick(state, generation) {
    if (!state.playing || state.generation !== loadGeneration || state.document !== page.document) return;
    const now = mediaTime(state);
    const video = state.video;
    if (video?.needsLocalPosition && !video.presentation && !video.done) {
      try {
        video.frameTime = seekToKeyframe(video.decoder, now, video.startTime, video.bytes);
        video.hideUntil = now;
        video.needsLocalPosition = false;
      } catch (error) { failMedia(state, error, 3); return; }
    }
    const drainSilentTail = !audioDrivesClock(state) && Number.isFinite(state.duration) && now >= state.duration;
    if (video?.presentation) {
      // Decode and present on the compositor thread. This tick only updates
      // DOM media state; it must not decode the same movie a second time.
      video.frameTime = now + 1 / (video.decoder.fps || 30);
    } else if (video && !video.done && (video.frameTime <= now || drainSilentTail)) {
      // Late frames are decoded but only the newest is shown.
      const decodeDeadline = hostPerformance.now() + 100;
      // A silent video uses a duration-clamped wall clock. Once it reaches
      // the advertised duration, finish decoding rather than abandoning the
      // tail (or waiting forever on rounding beyond that clock).
      while ((video.frameTime <= mediaTime(state)||drainSilentTail) && !video.done) {
        const current = mediaTime(state);
        const nextIsLate = video.frameTime + 1 / (video.decoder.fps || 30) <= current;
        // If this tick has spent its decode budget, decode one final frame
        // for display before yielding. Otherwise a video that can never quite
        // catch the wall clock discards every frame forever while its controls
        // continue to advance.
        const yielding = hostPerformance.now() >= decodeDeadline;
        // Frames before where the picture already was (or a seek's target)
        // are decoded unshown: the decoder restarted at an earlier keyframe.
        const reached = video.frameTime + 1e-6 >= (video.hideUntil ?? 0);
        let step;
        try {
          step = drawVideoFrame(state, reached && (!Number.isFinite(video.shownTime) || !nextIsLate || yielding));
        } catch (error) {
          failMedia(state, error, 3);
          return;
        }
        if (step === "stall") {
          void refillMedia(state, video);
          return;
        }
        if (!step) video.done = true;
        // Keep tasks responsive even when software decoding is slower than
        // real time. The zero-delay continuation resumes catching up against
        // a freshly read clock instead of accumulating this task's duration.
        if (yielding && (video.frameTime <= mediaTime(state)||drainSilentTail)) break;
      }
    }
    const presented = presentedMediaTime(state);
    state.resource.time = presented;
    page.realm?.textTrackTimeChanged(state.element,true,presented);
    if (!state.buffering && !state.awaitingAudio && !state.awaitingPresentation) {
      state.reportedPlaying = true;
      playbackEvent(state, "playing", mediaEvent);
      if (state.canPlayThrough && currentMediaState(state)) {
        state.canPlayThrough = false;
        mediaEvent(state, "canplaythrough");
      }
      if (!state.ticks.isCurrent(generation)) return;
    }
    repaintMedia();
    notifyMediaTimeUpdate(state, presented);
    if (!state.ticks.isCurrent(generation)) return;
    const videoFinished = !video || video.done;
    const soundFinished = !state.sound || state.sound.done;
    // The clock at the duration ends it too: after a seek, frames restart at a
    // keyframe before the target, and wasmpeg does not tell their timestamps.
    // A prefix can already report the full duration, so the clock must not
    // run the element out while bytes are still arriving.
    const pastEnd = !state.buffering && Number.isFinite(state.duration) && now >= state.duration;
    const pipeOpen = state.pipe && !state.pipe.done && !state.pipe.error;
    if (pastEnd && pipeOpen) {
      const stale = state.video && needsMore(state.video) ? state.video
        : state.sound && needsMore(state.sound) ? state.sound : null;
      void refillMedia(state, stale);
      return;
    }
    if (videoFinished && soundFinished && pipeOpen) {
      const stalled = video?.done && needsMore(video) ? video
        : state.sound?.done && needsMore(state.sound) ? state.sound : null;
      void refillMedia(state, stalled);
      return;
    }
    // Silent software decoding can lag behind wall time. Do not replace an
    // unfinished picture with ended solely because its duration elapsed.
    if ((videoFinished && soundFinished) || (pastEnd && soundFinished && audioDrivesClock(state))) return endMedia(state);
    return video && !video.done ? Math.max(0, (video.frameTime - mediaTime(state)) * 1000) : 250;
  }

  /**
   * Decodes the next frame; shows it when `show`.
   * True when a frame was produced, false at a real end, "stall" when the
   * pipe still owes bytes (a short mp4 throws AVERROR_INVALIDDATA there).
   */
  function drawVideoFrame(state, show) {
    const video = state.video;
    const decoder = video.decoder;
    if (video.frameTime + 1e-6 >= video.endTime) return "stall";
    const width = Math.min(480, decoder.width);
    const height = Math.max(1, Math.round(width * decoder.height / Math.max(1, decoder.width)));
    let pixels;
    try {
      pixels = decoder.nextFrame(width, height);
    } catch (error) {
      if (needsMore(video)) return "stall";
      throw error;
    }
    if (!pixels) {
      if(needsMore(video))return "stall";
      // Late intermediate frames may be skipped, but EOF must retain the
      // last decoded picture rather than whichever older frame was painted.
      if(video.pendingFrame){paintDecodedVideoFrame(state,video.pendingFrame);video.pendingFrame=null;}
      return false;
    }
    const shownTime = decoder.frameTime ?? state.video.frameTime;
    state.video.frameTime = decoder.nextFrameTime ?? (state.video.frameTime + 1 / (decoder.fps || 30));
    // Internal seek/reopen prefix frames restore codec dependencies; they are
    // not new playback frames. Count real late frames once, when made ready.
    const counted = shownTime + 1 / (decoder.fps || 30) > (video.hideUntil ?? 0);
    if (counted) decodedVideoFrame(state.videoQuality);
    if (video.pendingFrame?.counted) droppedVideoFrames(state.videoQuality);
    if (!show) {video.pendingFrame={pixels,width,height,time:shownTime,counted};return true;}
    video.pendingFrame=null;
    return paintDecodedVideoFrame(state,{pixels,width,height,time:shownTime,counted});
  }

  function notifyMediaTimeUpdate(state, time) {
    const interval = Math.floor(time * 4);
    if (interval === state.lastTimeUpdate) return;
    state.lastTimeUpdate = interval;
    mediaEvent(state, "timeupdate");
  }

  function presentStreamFrame(receiver, source) {
    if (!receiver.showsPicture || receiver === source || !source.resource.image ||
        source.resource.originClean !== true || !currentMediaState(source)) return;
    presentStreamImage(receiver, source.resource.image);
  }

  function presentStreamImage(receiver, sourceImage) {
    if (!receiver.showsPicture) return;
    const changed = receiver.lastStreamImage !== sourceImage;
    if (changed) {
      const nextImage = sourceImage.clone();
      receiver.resource.image?.delete();
      receiver.resource.image = nextImage;
      receiver.lastStreamImage = sourceImage;
      decodedVideoFrame(receiver.videoQuality);
    }
    const image = receiver.resource.image;
    receiver.resource.originClean = true;
    receiver.resource.bitmapWidth = receiver.videoWidth = image.width();
    receiver.resource.bitmapHeight = receiver.videoHeight = image.height();
    // A live receiver has its own timeline. The source can seek and its
    // decoded frame timestamps need not start at zero. Advance on delivery
    // and establish a fresh baseline on resume to exclude the paused interval.
    const now = hostPerformance.now();
    const starting = receiver.lastStreamFrameAt == null;
    if (starting) receiver.playedStart = receiver.base;
    else receiver.base += (now - receiver.lastStreamFrameAt) / 1000;
    receiver.lastStreamFrameAt = now;
    receiver.resource.time = receiver.base;
    const first = !receiver.probed;
    receiver.probed = receiver.hasVideo = true;
    receiver.duration = Infinity;
    updateVideoLayoutDimensions(receiver, receiver.videoWidth, receiver.videoHeight);
    if (changed) videoPresented(receiver, receiver.base);
    page.resourcePaintDirty = page.needsPaint = true;
    if (first) {
      for (const type of ["loadedmetadata", "loadeddata", "canplay"]) mediaEvent(receiver, type);
    }
    if (starting && receiver.playing && currentMediaState(receiver)) {
      const pending = receiver.streamStart;
      receiver.streamStart = null;
      mediaEvent(receiver, "playing");
      pending?.resolve();
    }
    if (receiver.playing && currentMediaState(receiver)) page.realm?.textTrackTimeChanged(receiver.element, true, receiver.base);
    if (receiver.playing && currentMediaState(receiver)) notifyMediaTimeUpdate(receiver, receiver.base);
  }

  function paintDecodedVideoFrame(state,{pixels,width,height,time,counted}) {
    // EOF can retain the final prefix picture after seeking beyond a short
    // snapshot; once actually displayed it is a playback frame too.
    if (!counted) decodedVideoFrame(state.videoQuality);
    state.video.shownTime = time;
    return setVideoPicture(state, pixels, width, height, time);
  }

  function videoPresented(state, time) {
    const count = state.presentedFrames = ((state.presentedFrames ?? 0) + 1) >>> 0;
    state.resource.frameTime = time;
    page.realm?.videoFramePresented?.(state.element, state.videoWidth || state.resource.width,
      state.videoHeight || state.resource.height, time, count);
  }

  // A paused preload normally probes metadata only. Decode one poster frame
  // on demand for an actual observer, never starting playback or audio, and
  // release the temporary decoder even when the element changed its source.
  async function requestVideoPreview(state) {
    if (!state?.dataAvailable || state.previewing || !state.hasVideo || !state.showsPicture ||
        state.playing || state.video || state.loading || state.presentedFrames || state.mediaSource ||
        state.element.hasAttribute("autoplay") || !currentMediaState(state)) return;
    state.previewing = true;
    let decoder;
    try {
      const bytes = snapshot(state.videoPipe ?? state.pipe, state.bytes);
      if (!bytes?.byteLength) return;
      decoder = await videoDecoder.decode(bytes, decodeOptions(state.videoMime || state.contentType, state.url));
      if (!currentMediaState(state) || state.playing || state.loading || state.video ||
          !page.realm?.videoFrameRequested?.(state.element)) return;
      const width = Math.min(480, decoder.width);
      const height = Math.max(1, Math.round(width * decoder.height / Math.max(1, decoder.width)));
      const pixels = decoder.nextFrame(width, height);
      if (!pixels) return;
      decodedVideoFrame(state.videoQuality);
      setVideoPicture(state, pixels, width, height, decoder.frameTime ?? 0);
      repaintMedia();
    } catch (error) {
      trace?.(`video preview unavailable: ${error.message}`);
    } finally {
      decoder?.close();
      state.previewing = false;
    }
  }

  function setVideoPicture(state, pixels, width, height, time) {
    const image = CanvasKit.MakeImage({ width, height, alphaType: CanvasKit.AlphaType.Unpremul,
      colorType: CanvasKit.ColorType.RGBA_8888, colorSpace: CanvasKit.ColorSpace.SRGB }, pixels, width * 4);
    if (!image) return true;
    state.resource.image?.delete();
    state.resource.image = image;
    state.resource.bitmapWidth = width;
    state.resource.bitmapHeight = height;
    videoPresented(state, time);
    for (const receiver of streamPlayers) {
      if (selectedStreamVideo(receiver.input) === state.element) presentStreamFrame(receiver, state);
    }
    return true;
  }

  function openAudioStream(state) {
    const sound = state.sound;
    sound.finishing = false;
    sound.outputFailed = false;
    const name = new URL(state.url ?? state.document.URL).pathname.split("/").pop() || "audio";
    // Where this stream's PCM starts, to tell where its output ends when it closes (see stopClock).
    sound.streamStart = sound.position;
    // A new output starts at this sample anchor, even when its decoder is
    // retained across pause/seek. Until its first timing report, the previous
    // stream's playedTime must not override the newly positioned clock.
    sound.playedTime = sound.streamStart / sound.decoder.sampleRate;
    trace?.(`audio stream opened at ${(sound.position / sound.decoder.sampleRate).toFixed(3)}s`);
    const id = audio.open({ rate: sound.decoder.sampleRate, channels: sound.decoder.channels, name }, (event) => {
      // The stream outlives a decoder reopened during a stall (see
      // refillMedia), so events go to whichever sound holds it now.
      const sound = state.sound;
      if (!sound || sound.id !== id) return;
      if (event.event === "timing") {
        if (!Number.isFinite(event.seconds) || event.seconds < 0) return;
        sound.playedTime = (sound.streamStart / sound.decoder.sampleRate) + event.seconds;
        state.base = sound.playedTime;
        sound.timingError = false;
        const now = hostPerformance.now();
        if (!state.lastSyncTrace || now - state.lastSyncTrace >= 1000) {
          state.lastSyncTrace = now;
          trace?.(`media sync: audio played ${sound.playedTime.toFixed(3)}s, video shown ${(state.video?.shownTime ?? 0).toFixed(3)}s,`
            + ` output queued ${Math.max(0, event.sentSeconds - event.seconds).toFixed(3)}s, sink ${Number(event.sinkSeconds ?? 0).toFixed(3)}s`
            + `, PCM reserve ${Number(event.bufferedSeconds ?? 0).toFixed(3)}s`);
        }
      } else if (event.event === "timing-error") {
        // Do not silently switch to a free-running clock on missing feedback.
        if (!sound.timingError) reportError(new Error(`audio timing unavailable; playback clock held: ${event.message}`));
        sound.timingError = true;
      } else if (event.event === "request") {
        // A request is the first point at which PulseAudio has created the
        // playback stream. Queue its PCM before releasing the clock: feeding
        // a decoder opened on a growing snapshot can itself start a refill,
        // in which case that replacement stream must establish the epoch.
        feedAudio(state, event.bytes);
        startAudioClock(state, sound);
      } else if (event.event === "ready") {
        // Some servers create a writable stream with an initial grant of zero,
        // so no request is sent until playback advances.
        startAudioClock(state, sound);
      } else if (event.event === "ended" || event.event === "error") {
        const failed = event.event === "error";
        // A successful drain confirms that all written samples were played.
        // A failed device can only vouch for its last measured position.
        state.base = !failed && sound.finishing ? sound.position / sound.decoder.sampleRate : mediaTime(state);
        state.clockStart = hostPerformance.now();
        sound.id = null;
        sound.done = true;
        sound.outputFailed = failed;
        if (failed) {
          reportError(new Error(`audio: ${event.message}`));
          if (!state.video) { pauseMedia(state.element); return; }
        }
        // Keep showing the remainder of a longer video after its audio ends.
        if (state.video?.presentation) onVideo?.({type: "video-bind", id: state.video.presentation.id,
          audioId: null, hasAudio: false, time: state.base});
        if (state.awaitingAudio) startAudioClock(state, sound);
        else if (!failed) state.ticks.run();
      }
    });
    sound.id = id;
    if (state.video?.presentation) onVideo?.({ type: "video-bind", id: state.video.presentation.id,
      audioId: id, hasAudio: true, audioStart: sound.streamStart / sound.decoder.sampleRate, time: mediaTime(state) });
  }

  /** Sends about `bytes` of s16le audio (pending samples first, then decoding); at the end, lets it drain. */
  function feedAudio(state, bytes) {
    const sound = state.sound;
    if (!state.playing || sound.id === null || sound.finishing) return;
    // While buffering the output plays what it holds and then nothing, as
    // the video waits; what it asks for is sent when playing resumes.
    if (state.buffering || state.refilling || state.audioPositioning) {
      sound.owed = (sound.owed ?? 0) + bytes;
      return;
    }
    const { channels, sampleRate } = sound.decoder;
    const frameBytes = channels * 2;
    const endSample = Math.round(sound.endTime * sampleRate);
    sound.lastRequest = bytes;
    for (let sent = 0; sent + frameBytes <= bytes;) {
      if (sound.position >= endSample) {
        sound.owed = (sound.owed ?? 0) + bytes - sent;
        void refillMedia(state, sound);
        return;
      }
      let samples = sound.pending;
      sound.pending = null;
      if (!samples) {
        try {
          samples = sound.decoder.nextSamples();
        } catch (error) {
          if (needsMore(sound)) {
            sound.owed = (sound.owed ?? 0) + bytes - sent;
            void refillMedia(state, sound);
            return;
          }
          failMedia(state, error, 3);
          return;
        }
      }
      if (!samples) {
        if (needsMore(sound)) {
          sound.owed = (sound.owed ?? 0) + bytes - sent;
          void refillMedia(state, sound);
          return;
        }
        sound.finishing = true;
        audio.finish(sound.id);
        return;
      }
      const boundaryBytes = Math.max(0, endSample - sound.position) * frameBytes;
      const [taken, remaining] = splitSamples(samples, channels, Math.min(bytes - sent, boundaryBytes));
      if (remaining.length) sound.pending = remaining;
      sound.history.push({ start: sound.position, samples: taken });
      sound.position += taken.length / channels;
      while (sound.history.length > 1 && sound.position - sound.history[1].start > AUDIO_HISTORY_SECONDS * sampleRate) {
        sound.history.shift();
      }
      const pcm = floatToS16(taken);

      const gain = mediaElementMuted(state.element) ? 0 : state.element.volume * (qmlMediaGains.get(state.element) ?? 1);
      applyPcmGain(pcm, gain);
      audio.write(sound.id, pcm);
      sent += pcm.length;
    }
  }

  /**
   * While bytes keep arriving, waits until `pipe` holds about
   * RESUME_BUFFER_SECONDS more media than `position` needs (estimated from
   * the bytes per second so far). Stops waiting when it is finished, when
   * nothing arrived for RESUME_BUFFER_IDLE_MS (that burst is over: waiting
   * for the next could take long), or after RESUME_BUFFER_MAX_WAIT_MS.
   */
  async function bufferAhead(pipe, position) {
    const deadline = hostPerformance.now() + RESUME_BUFFER_MAX_WAIT_MS;
    // The pipe ends near `position` when starved; early on that says little,
    // so the rate is taken over at least a few seconds (an underestimate).
    const bytesPerSecond = pipe.size / Math.max(4, position);
    const goal = pipe.size + bytesPerSecond * RESUME_BUFFER_SECONDS;
    while (!pipe.done && !pipe.error && pipe.size < goal) {
      const wait = Math.min(RESUME_BUFFER_IDLE_MS, deadline - hostPerformance.now());
      if (wait <= 0) return;
      const size = pipe.size;
      let timer = null;
      await Promise.race([pipe.waitFor(size + 1), new Promise((resolve) => { timer = hostSetTimeout(resolve, wait); })]);
      hostClearTimeout(timer);
      if (pipe.size === size) return;
    }
  }

  /**
   * Seeks `decoder` to the keyframe at or before `seconds` and returns that
   * keyframe's time. wasmpeg seeks to the keyframe without telling its
   * timestamp; taking the target as the position would show every later
   * frame early by the distance to the keyframe, and the picture would trail
   * the sound. Seeks to the same keyframe yield the same first picture, so a
   * binary search over seek targets finds where that keyframe starts (to a
   * frame). The frames from there to the clock are then decoded unshown.
   */
  function seekToKeyframe(decoder, seconds, startTime = 0, bytes = null) {
    return seekVideoKeyframe(decoder, seconds, startTime, bytes);
  }

  /**
   * The decoder ran off the end of the snapshot it was opened on. Freeze the
   * clock, wait for more bytes, reopen on the new snapshot and seek back.
   * Retain the output stream and outstanding credits while positioning the
   * new snapshot. The reported output cursor remains the A/V master clock.
   */
  function refillMedia(state, stalledTrack = null) {
    if (state.refilling) {
      // An audio prefetch may already be waiting for a later segment. If the
      // picture catches its own end meanwhile, it really must wait too.
      if (stalledTrack === state.video && !state.buffering) {
        state.buffering = true;
        stopClock(state, { keepAudio: true });
        if (state.playing) playbackEvent(state, "waiting", mediaEvent);
      }
      return state.refilling;
    }
    const serial = state.seekSerial;
    const resumePresentation = Boolean(state.video?.presentation);
    state.base = mediaTime(state);
    // The audio output stays open through a stall: it plays the PCM it holds
    // and then runs dry, and playing resumes right after that PCM. Closing
    // and reopening it instead loses track of what was heard (a closed
    // stream may still play out its device buffer, which then plays twice).
    const holdAudio = Boolean(stalledTrack && state.sound && state.sound.id != null && !state.sound.finishing);
    // PCM prefetch reaches the end of a snapshot ahead of actual playback.
    // Keep presenting video against measured audio while the controller plays
    // its reserve; a decoder needing bytes is not itself an output underrun.
    const prefetch = holdAudio && stalledTrack === state.sound;
    state.buffering = !prefetch;
    const stall = { at: hostPerformance.now(), base: state.base };
    if (!prefetch) {
      stopClock(state, { keepAudio: holdAudio });
      if (state.playing) playbackEvent(state, "waiting", mediaEvent);
    }
    // The first await lets `job` be assigned before the body looks at it,
    // so a stall inside startMedia can begin a new refill.
    const job = (async () => {
      await Promise.resolve();
      try {
        const pipe = stalledTrack?.pipe ?? state.video?.pipe ?? state.sound?.pipe ?? state.pipe;
        const mark = (pipe?.size ?? 0) + 1;
        // An append may have arrived after this decoder's snapshot was
        // opened but before it reached EOF. Consume that generation now;
        // waiting for one more append creates a segment-sized pause.
        const atEpochEnd = stalledTrack && Number.isFinite(stalledTrack.endTime)
          && (stalledTrack.frameTime !== undefined
            ? stalledTrack.frameTime + 1e-6 >= stalledTrack.endTime
            : stalledTrack.position >= Math.round(stalledTrack.endTime * stalledTrack.decoder.sampleRate));
        const nextEpoch = atEpochEnd ? pipe?.snapshotAt?.(stalledTrack.endTime) : null;
        // Multiple epochs may already be present in one generation. Only a
        // known different snapshot id proves there is another configuration;
        // reaching a timestamp alone must not cause an EOF reopen loop.
        const hasNewSnapshot = Boolean(stalledTrack && pipe
          && (pipe.generation !== stalledTrack.openedGeneration
            || (nextEpoch?.id != null && nextEpoch.id !== stalledTrack.snapshotId)));
        // Some demuxers report EOF at an fMP4/WebM fragment boundary even
        // though the same snapshot contains later fragments. Reopen once at
        // each position/generation; if it makes no progress, wait for append.
        const retry = state.lastRefill;
        const canRetrySnapshot = Boolean(stalledTrack && pipe && !hasNewSnapshot
          && (!retry || retry.pipe !== pipe || retry.generation !== pipe.generation
            || state.base > retry.time + 0.25));
        if (pipe && !pipe.done && !hasNewSnapshot && !canRetrySnapshot) {
          await pipe.waitFor(mark);
          // Starved by a slow network, the smallest refill stalls again at
          // once: buffer a few seconds ahead first, as browsers do before
          // leaving "waiting".
          await bufferAhead(pipe, state.base);
        }
        if (state.seekSerial !== serial || state.document !== page.document || !state.playing) return;
        if (pipe?.error) throw pipe.error;
        // Where the audio is now: it kept playing what it held after the stall.
        const held = holdAudio && state.sound?.id != null ? state.sound : null;
        const writtenEnd = held ? held.position / held.decoder.sampleRate : null;
        if (held) {
          state.base = mediaTime(state);
        } else {
          await skipPlayedAudio(state);
        }
        if (state.seekSerial !== serial || state.document !== page.document || !state.playing) return;
        const time = state.base;
        trace?.(`media stall (${stalledTrack === state.video ? "video" : stalledTrack === state.sound ? "audio" : "end"}): resume at ${time.toFixed(3)}s`
          + `${held ? `, audio held to ${writtenEnd.toFixed(3)}s` : ""} after ${((hostPerformance.now() - stall.at) / 1000).toFixed(2)}s`);
        if (stalledTrack && pipe) state.lastRefill = { pipe, generation: pipe.generation, time };
        // A video decoder still decoding is left alone: reopened, it restarts
        // at a keyframe. A newer shared/download snapshot does not invalidate
        // an audio decoder which can still produce its queued samples. Leave
        // it alone until its own EOF or epoch boundary requests a refill;
        // reopening it here needlessly decodes its entire played prefix.
        const refillVideo = state.hasVideo && (!stalledTrack || stalledTrack === state.video || !state.video);
        const refillAudio = state.hasAudio && audio && (!stalledTrack || stalledTrack === state.sound || !state.sound);
        if (refillVideo) {
          const resumeAt = stalledTrack === state.video && state.video ? Math.min(time, state.video.frameTime) : time;
          // The picture must not go back to the keyframe the decoder restarts at.
          const shownTime = state.video?.shownTime;
          const hideUntil = Math.max(shownTime ?? 0, state.video?.hideUntil ?? 0);
          await openVideoDecoder(state, resumeAt);
          state.video.hideUntil = hideUntil;
          if (resumePresentation) {
            // The previous picture is still displayed. Preserve its timestamp
            // so the replacement worker can start without decoding a second
            // local copy (or waiting for audio to reach the next video frame).
            state.video.shownTime = shownTime;
            // The independent decoder will locate its own current keyframe.
            // Keep the page decoder lazy; if layout/controls now prevent
            // presentation, mediaTick positions it before local decoding.
            state.video.needsLocalPosition = true;
          } else {
            try {
              state.video.frameTime = seekToKeyframe(state.video.decoder, resumeAt, state.video.startTime, state.video.bytes);
            } catch {
              state.video.frameTime = state.video.startTime;
            }
          }
          state.video.done = false;
        }
        if (refillAudio) {
          let opened = false;
          const replacingAudio = Boolean(state.sound);
          try {
            let audioTime = held ? writtenEnd : time;
            if (state.sound && Number.isFinite(state.sound.endTime)
              && state.sound.position >= Math.round(state.sound.endTime * state.sound.decoder.sampleRate)) {
              audioTime = Math.max(audioTime, state.sound.endTime);
            }
            opened = await openAudioDecoder(state, { keepStream: Boolean(held), time: audioTime });
          } catch (error) {
            // A still-growing undecodable prefix returns false above. A
            // genuine failure replacing active audio must stop this media;
            // keeping its exhausted decoder would retry EOF in a busy loop.
            if (replacingAudio || !state.video) throw error;
            reportError(error);
          }
          // A held stream continues right after the PCM it was given.
          if (opened) await positionAudio(state, held ? writtenEnd : time);
          else if (state.playing && !state.sound) ensureAudio(state);
        }
        // Drop this job before startMedia so a new stall can refill.
        if (state.refilling === job) state.refilling = null;
        state.buffering = false;
        if (state.playing && state.seekSerial === serial && state.document === page.document) {
          if (resumePresentation && refillVideo) {
            // Rebind a fresh layer before the first media tick so a resumed
            // presentation does not also decode its prefix on the page thread.
            rasterized.list = null;
            page.resourcePaintDirty = true;
            page.needsPaint = true;
            refresh();
          }
          startMedia(state);
        }
      } catch (error) {
        // A seek or pause can cancel this asynchronous refill while its
        // decoder is still opening. Its later failure belongs to that old
        // operation, not to the playback which replaced it.
        if (state.document === page.document && state.seekSerial === serial && state.playing) {
          failMedia(state, error, 3);
        }
      } finally {
        if (state.refilling === job) {
          state.refilling = null;
          state.buffering = false;
        }
      }
    })();
    state.refilling = job;
    return job;
  }

  function failMedia(state, error, code) {
    state.error = { code, message: String(error?.message ?? error) };
    closeMedia(state);
    state.playing = false;
    if (state.resource) state.resource.playing = false;
    mediaEvent(state, "error");
    reportError(error);
    repaintMedia();
  }

  function endMedia(state) {
    // The last presented frame can precede the resource end by one frame.
    finishPlayedRange(state, state.duration);
    if (state.playing && state.duration > 0 && state.element.hasAttribute("loop")) {
      void seekMedia(state.element, 0);
      return;
    }
    stopClock(state);
    // Ended elements can remain reachable indefinitely (e.g. game effects).
    // Keep metadata and the final video image, but release the bounded WASM
    // audio session; loadMedia recreates it for a later play or seek.
    state.sound?.decoder.close();
    state.sound = null;
    state.ended = true;
    state.base = Number.isFinite(state.duration) ? state.duration : state.base;
    setMediaPlaying(state, false);
    playbackEvent(state, "pause", mediaEvent);
    mediaEvent(state, "ended");
  }

  function setMediaPlaying(state, playing) {
    state.playing = playing;
    state.resource.playing = playing;
    state.resource.time = presentedMediaTime(state);
    if (state.document === page.document) repaintMedia();
  }

  function closeMedia(state) {
    abortStreamStart(state);
    streamPlayers.delete(state);
    state.wakeProbe?.();
    state.lastProbe = null;
    state.audioOpenSerial = (state.audioOpenSerial ?? 0) + 1;
    state.audioPositioning = null;
    stopClock(state);
    state.playing = false;
    state.video?.decoder.close();
    state.video = null;
    state.sound?.decoder.close();
    state.sound = null;
    state.resource.image?.delete();
    state.resource.image = null;
    state.resource.playing = false;
  }

  function disposeVideos() {
    parsedMedia = [];
    mediaSelections.reset();
    mediaLoading.reset();
    for (const state of page.media.values()) {
      closeMedia(state);
      linkMediaSource(state.element, null);
      elementSourceObjects.delete(state.element);
    }
    page.media.clear();
  }

  function concatSamples(parts) {
    const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }

  // CSS resources can affect geometry in script-disabled documents too.
  function whenDocumentResourcesLoaded() {
    return Promise.all([page.imagesLoaded, documentFonts.ready(), ...mediaLoading.waiting(),
      ...Array.from(page.backgrounds.values(),entry=>entry.loaded)]);
  }

  /** The decoded CSS background image a url() names, if it has arrived. */
  function backgroundResource(url) {
    let absolute;
    try { absolute = new URL(url, page.document.baseURI || page.url).href; } catch { return null; }
    return page.backgrounds.get(absolute)?.resource ?? null;
  }

  function contentResource(value) {
    const selected = imageChoices(value,page.deviceScaleFactor);
    const layer = selected?.[0]?.source ?? value;
    const url = layer.matchAll(CSS_URL).next().value?.[2];
    return url ? backgroundResource(url) : null;
  }

  /**
   * Fetch CSS image resources once for their shared document lifetime.
   * Replaced content can also depend on the decoded intrinsic dimensions.
   */
  function queueBackgroundImages() {
    page.backgroundScale = page.deviceScaleFactor;
    const tree = page.renderTree;
    if (!tree) return;
    const document = page.document;
    const seen = new Map();
    const used = new Set();
    function queueImages(value, sizing = false) {
      if (!value || value === "none" || !value.includes("url(")) return;
      if (seen.has(value) && (!sizing || seen.get(value))) return;
      seen.set(value,sizing);
      if(value.includes('image-set(')||value.includes('-webkit-cross-fade(')){
        for(const layer of backgroundLayers(value)){
          const selected=imageChoices(layer,page.deviceScaleFactor);
          if(selected){
            for(const choice of selected)queueImages(choice.source,sizing);
          }else if(layer===value)queueURL(layer,sizing);
          else queueImages(layer,sizing);
        }
      }else queueURL(value,sizing);
    }
    function queueURL(value,sizing){
      for (const match of value.matchAll(CSS_URL)) {
        let url;
        try { url = new URL(match[2], document.baseURI || page.url).href; } catch { continue; }
        used.add(url);
        const existing = page.backgrounds.get(url);
        if (existing) {
          if (sizing) existing.sizing = true;
          continue;
        }
        const entry = { resource: null, loaded: null, sizing };
        page.backgrounds.set(url, entry);
        entry.loaded = loadImageResource(document,url,null,"",null,undefined,null,'css').then((resource) => {
          if (page.backgrounds.get(url) !== entry || document !== page.document) {
            imageOwner(resource).delete();
            return;
          }
          entry.resource = resource;
          resource.animation?.start();
          if (entry.sizing) page.dirty = page.resourceLayoutDirty = true;
          page.resourcePaintDirty = true;
          page.needsPaint = true;
          scheduleBackgroundPaint(document);
        }).catch(() => {
          // A broken background image paints nothing.
        });
      }
    }
    for (const node of tree.nodesById.values()) {
      queueImages(node.style?.backgroundImage);
      queueImages(node.style?.maskImage);
      if (node.generatedImage) queueImages(node.style.contentImage,true);
    }
    for (const [url, entry] of page.backgrounds) {
      if (used.has(url)) continue;
      if(entry.resource)imageOwner(entry.resource).delete();
      page.backgrounds.delete(url);
    }
  }

  function disposeBackgrounds() {
    pendingBackgroundPaint = null;
    lastBackgroundPaint = -Infinity;
    for (const entry of page.backgrounds.values()) if(entry.resource)imageOwner(entry.resource).delete();
    page.backgrounds = new Map();
  }

  // Detached media acquires geometry on insertion. For a fixed-size image
  // or video, paint can use the new resource with the existing content box.
  function invalidateReplacedResource(element) {
    if (!element.isConnected) return;
    const change = element.tagName === 'INPUT' || isSvgImageElement(element) ? 'layout' : imageResourceChange(page.renderTree, page.layout, element);
    if (change === 'none') return;
    if (change === 'paint') {
      page.resourcePaintDirty = true;
      page.needsPaint = true;
    } else {
      page.dirty = true;
      page.resourceLayoutDirty = true;
    }
  }

  function queueImageResources() {
    const document = page.document;
    const generation = loadGeneration;
    const staleImages = [];
    // Retained detached elements can still supply canvas pixels. Weak indexes
    // and finalization release unreachable elements; explicit source removal
    // and adoption into another document release their handles immediately.
    for (const element of page.imageElements) {
      if (element.ownerDocument === document && imageSource(element)) continue;
      const owned = page.resources.get(element);
      const image = owned && imageOwner(owned);
      if (image) {
        staleImages.push(image);
        if (element.isConnected) page.resourceLayoutDirty = true;
      }
      page.resources.delete(element);
      page.imageElements.delete(element);
      imageRequests.delete(element);
    }
    for (const element of page.scriptImages.unionSnapshot(resourceElements.get("images"))) {
      if (hasAutoSizes(element) && lazyImage(element)) page.autoSizedImages.add(element);
      const {src,density} = imageSelection(element);
      const credentials = imageCrossOrigin(element);
      const previous = imageRequests.get(element);
      if (!src) {
        if (src==='' && previous?.src!=='' && lazyImage(element) && !deferImage(element,src)?.ready) {
          page.realm?.observeLazy(element,resumeImage);
          continue;
        }
        if (deferredImages.delete(element)) page.realm?.observeLazy(element,null);
        if (src==='' && previous?.src!=='') {
          const request={src,density,credentials};
          imageRequests.set(element,request);
          hostSetTimeout(()=>{
            if(generation===loadGeneration && imageRequests.get(element)===request) {
              invalidateImageFallback(element);
              finishImageLoad(element,src,null,type=>dispatchImageEvent(element,type));
            }
          },0);
        } else if (src==null) imageRequests.delete(element);
        continue;
      }
      if (previous?.src === src && previous.credentials === credentials && previous.density === density) continue;
      const lazy=lazyImage(element);
      const deferred=lazy?deferImage(element,src):deferredImages.get(element);
      if (lazy && deferred && !deferred.ready) {
        page.realm?.observeLazy(element,resumeImage);
        continue;
      }
      if (deferredImages.delete(element)) page.realm?.observeLazy(element,null);
      const request={src,credentials,density};
      imageRequests.set(element,request);
      let url;
      try {
        url = deferred?.src===src && deferred.document===document
          ? deferred.url : new URL(src, element.baseURI || page.url).href;
      } catch {
        invalidateImageFallback(element);
        finishImageLoad(element,src,null,type=>dispatchImageEvent(element,type));
        continue;
      }
      const existing = page.resources.get(element);
      if (existing?.requestedURL === url && existing.crossOrigin === credentials) {
        if ((existing.density ?? 1) !== density) {
          const {animation}=existing;
          const adjusted=Object.freeze(animation
            ? {...existing,density,get image(){return animation.image;}}
            : {...existing,density});
          page.resources.set(element,adjusted);
          page.resourceLayoutDirty = true;
          finishImageLoad(element,src,adjusted);
        }
        continue;
      }
      const oldImage = existing && imageOwner(existing);
      if (oldImage) {
        staleImages.push(oldImage);
        if (element.isConnected) page.resourceLayoutDirty = true;
      }
      page.resources.delete(element);
      beginImageLoad(element, src);
      const initiator=elementInitiators.get(element);
      elementInitiators.delete(element);
      releaseChangedImage(element);
      const delay = lazy || deferred?.src===src ? null
        : {src, credentials, ...Promise.withResolvers()};
      if (delay) imageLoadDelays.set(element, delay);
      loadImageResource(document, url, credentials, policyFor(element),
        initiator?.src===src?initiator.source:null,undefined,initiator?.src===src?initiator.location:null,
        imageInitiator(element),density).then((resource) => {
        if (generation !== loadGeneration || document !== page.document || imageSource(element) !== src
          || imageRequests.get(element) !== request || imageCrossOrigin(element) !== credentials) {
          imageOwner(resource).delete();
          return;
        }
        page.resources.set(element, resource);
        page.decodedImages.push(imageOwner(resource));
        collectedImages.register(element, imageOwner(resource), imageOwner(resource));

        // qml handle begin: optional AnimatedImage controls
        attachQmlImageAnimation(element, resource.animation);
        // qml handle end

        resource.animation?.start();
        page.imageElements.add(element);
        availableImages.add(element,resource);
        invalidateReplacedResource(element);
        // All arrivals in this rendering opportunity share layout/raster.
        // An onload handler which reads geometry still flushes synchronously.
        finishImageLoad(element, src, resource, type => dispatchImageEvent(element, type));
        scheduleFrame();
      }).catch((error) => {
        // A failed image retains its fallback replaced-element dimensions.
        trace?.(`image failed ${url}: ${error?.message ?? error}`);
        if (generation === loadGeneration && document === page.document && imageRequests.get(element) === request && imageCrossOrigin(element) === credentials) {
          invalidateImageFallback(element);
          finishImageLoad(element, src, null, type => dispatchImageEvent(element, type));
        }
      }).finally(() => {
        if (delay && imageLoadDelays.get(element) === delay) {
          imageLoadDelays.delete(element);
          delay.resolve();
        }
      });
    }
    return staleImages;
  }
}

/** Page values leave the renderer only as primitives or JSON data. */
function cloneableResult(value) {
  if (value === null || ["string", "number", "boolean", "undefined"].includes(typeof value)) return value;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

function documentBackground(document, styleEngine, embedded) {
  for (const element of [document.body, document.documentElement]) {
    const color = element && styleEngine.get(element).backgroundColor;
    if (color && color !== "rgba(0, 0, 0, 0)") return color;
  }
  return embedded ? "rgba(0, 0, 0, 0)" : "rgba(255, 255, 255, 1)";
}

function emptyImageResources() {
  return { map: new WeakMap(), decoded: [], entries: [], failures: [] };
}
