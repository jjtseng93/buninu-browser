import { serializeGridLine, serializeGridPlacement } from '../style/grid-placement.js';
import {serializeGridShorthand} from '../style/grid-shorthand.js';
import { createEventSources } from "./event-source.js";
import {referrerPolicy} from '../network/referrer-policy.js';
import {installFocusGroupAttributes} from './bindings.js';
import {bindFrameFocus, hasFrameFocus} from '../happy-dom/frame-focus.js';
import {elementById} from '../happy-dom/node-queries.js';
import {resolveReference} from '../happy-dom/shadow-reference-target.js';
import {createPaintTiming} from './paint-timing.js';
import {createContentPaintTiming} from './content-paint-timing.js';
import {createEventTiming, eventThreshold} from './event-timing.js';
import {createLayoutShiftTiming} from './layout-shift-timing.js';
import {createPageLifecycleTiming} from './page-lifecycle-timing.js';
import {createSoftNavigationTiming} from './soft-navigation-timing.js';
import {createLongAnimationFrameTiming} from './long-animation-frame-timing.js';
import {createLongTaskTiming} from './long-task-timing.js';
import {createDOMException,NativeDOMException} from './dom-exception.js';
import {CLASSIC_SCRIPT_TYPES} from "./script-types.js";
import {fetchPriority} from "./fetch-priority.js";
import {forceAsyncScripts, scriptSourceChanged, scriptCloned, generatedScriptCopies} from "../happy-dom/script-async.js";
import {createNavigationTiming} from './performance-navigation.js';
import {createPerformanceMemory} from './performance-memory.js';
import {createModuleGraph,acceptsModuleType,moduleAccept} from "./module-graph.js";
import {createCanvasCapture} from './canvas-capture.js';
import {cookieItem, createCookieStore} from "./cookie-store.js";
import {createMediaStreamInterface, isMediaStream} from "./media-stream.js";
import {createMediaRecorders} from "./media-recorder.js";
import {mediaFileTypeSupported} from '../media/codec-support.js';
import {setLifecycleDocumentTarget, invocationInShadowTree, installEventTiming} from '../happy-dom/event-state.js';
import {isScriptDispatchedEvent} from './bindings.js';
import {rangeInterfaces} from './range-interfaces.js';
import {documentBaseURL,parserBaseURL} from '../happy-dom/document-base.js';
import {parseDocumentURL} from '../legacy-encoding.js';
import {normalizeSelectorPseudos} from '../happy-dom/selector-pseudo-tokens.js';
import {installElementReflection} from './aria-element-reflection.js';
import {createCustomElementRegistryInterface, definitionForNode, isCustomElementRegistry} from './custom-element-registry.js';
import {createCustomElementConstruction} from './custom-element-construction.js';
import {assignRegistry} from '../happy-dom/custom-element-registry-state.js';
import {fileListInterface,fileListFiles,rectListInterface} from './file-list.js';
import {createNetworkContext} from './network-context.js';
import {createAbortAPI} from './abort-controller.js';
import {createObservable} from './observable.js';
import {installTaskScheduler, runIdleTask, defaultTask} from './task-scheduler.js';
import {createXMLHttpRequest} from './xhr.js';
import {parseDOMXMLDocument} from './parse-dom-document.js';
import CustomElementUtility from '../../vendor/happy-dom/packages/happy-dom/src/custom-element/CustomElementUtility.ts';
import * as customElementSymbols from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {xpathInterface} from './xpath.js';
import {pageMicrotaskCheckpoints,checkpointTaskEvent} from './task-event-checkpoint.js';
import {createCallbackRealm,registerBoundFunction} from './callback-realm.js';
import {legacyElementFactory} from './legacy-element-factory.js';
import {createIDBPageAPI} from '../indexeddb/page-api.js';
import {createCertificates} from './rtc-certificate.js';
import {installStorageBuckets} from './storage-buckets.js';
import {installFilePickers} from '../file-system/pickers.js';
import {imageDataCloneAdapter} from './image-data.js';
import {createFontLoadingAPI} from './font-loading-api.js';
import {mediaText} from '../style/media-list.js';
import {cssEscape,serializeCssString} from '../style/css-escape.js';
import {serializeFlow,fontVariants,fontResets} from '../style/flow-shorthands.js';
import {keywordSnapshot,keywordProperties} from '../style/keyword-properties.js';
import {timelineSnapshot} from '../style/animation-timeline-values.js';
import {scrollSnapshot} from '../style/scroll-values.js';
import {borderAxisSides,logicalCorner,serializeCaretColor} from '../style/border-values.js';
import {ensurePropertyRegistry} from '../style/property-registry.js';
import {isDeclarationShorthand} from '../happy-dom/css-border-pending.js';
import {createTypedOM} from './css-typed-om.js';
import {installPageIterators} from './page-iterators.js';
import {installPageBinary} from './page-binary.js';
import {installPageWeakReferences} from './page-weak-references.js';
import {installPageIntl} from './page-intl.js';
import {serializeFloat} from './svg-unit.js';
import {installSvgLengthLists} from './svg-length-lists.js';
import {svgLengthInterface} from './svg-length.js';
import {resolveLength} from '../layout/text-layout.js';
import {createSVGAnimations} from './svg-animation.js';
import {geometryNumber} from './geometry-number.js';
import {svgAngleInterface} from './svg-angle.js';
import {svgMatrixInterface} from './svg-matrix.js';
import {createDOMMatrixInterfaces} from './dom-matrix.js';
import {createGeometryInterfaces} from './dom-geometry.js';
import {geometryCloneAdapter} from './geometry-clone.js';
import {createPath2DInterface} from './canvas-path2d.js';
import {createElementInternalsInterface} from './element-internals.js';
import {customElementStates} from '../happy-dom/custom-element-state.js';
import {initializeCustomElementForm} from '../happy-dom/custom-element-form-association.js';
import {isFocusableTarget,tabIndexOf} from './focus-target.js';
import {topLayerFocusTarget} from './focus-delegation.js';
import {headingOffset} from '../happy-dom/heading-level.js';
import {installAutofocus} from './autofocus.js';
import {installLabelFocus} from '../happy-dom/label-activation.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {shadowRootFor,composedContains,retargetShadowNode} from '../happy-dom/shadow-tree.js';
import {isInternalsAvailableShadowRoot} from '../happy-dom/dom-parsing.js';
import {waitForWebGLPresentation} from "./webgl/worker-context.js";
import {canvasRealm} from './canvas-realm.js';
import {suppressedErrorInterface} from './suppressed-error.js';
import {dynamicFunctionSource} from './dynamic-function-source.js';
import {installRealmArray,installRealmNamespaces} from './realm-containers.js';
import {installPageObject,rebasePageObjectInterfaces} from './page-object.js';
import {OBJECT_LITERAL_HELPER,CAUGHT_ERROR_HELPER} from './script-rewrite.js';
import {caughtErrorAdopter} from './caught-error.js';
import {FUNCTION_LITERAL_HELPER} from './function-literals.js';
import {createPageFunctionLiterals} from './page-functions.js';
import {localizePageApiFunctions} from './page-api-functions.js';
import {installPageDate} from './page-date.js';
import {installPageRegExp} from './page-regexp.js';
import {installPageCollections} from './page-collections.js';
import {installPagePromise} from './page-promise.js';
import {installPageAtomics} from './page-atomics.js';
import {installGlobalIsolation} from './global-isolation.js';
import {installPageWebAssembly} from './page-webassembly.js';
import {createPageErrorStacks} from './page-error-stacks.js';
import {textCueInterfaces} from "./text-tracks.js";
import {computedTransition} from '../style/transition-values.js';
import {canonicalCssProperty, webkitStyleNames} from "../style/webkit-properties.js";
import {inspect as inspectConsoleValue} from "node:util";
import {registerConnectedMoveCallback} from '../happy-dom/node-move.js';
import {lazyOwnAccessors} from './lazy-own-accessors.js';
import {serializeAlignment} from '../style/alignment-values.js';
import {installKeyboardEventMethods,isEventOrEventTarget} from './bindings.js';
import {installLegacyEventFactory} from './bindings.js';
import {formDataInterface} from './form-data.js';
import {blobInterface,createNativeBlob,isNativeBlob} from './blob.js';
import {isXMLMimeType,xhrDocumentResponse} from './xhr-document.js';
import {svgElementInterfaces} from './svg-element-interfaces.js';
import {uncloneableFacade} from './uncloneable.js';
import {elementNonce, setElementNonce} from '../happy-dom/element-nonce.js';
import {encodingString} from './encoding-string.js';
import {createStyleSheetBindings,isStyleRule} from './stylesheet-bindings.js';
import {serializeComputedColor} from '../style/cssom-color.js';
import {serializeRegisteredPropertyValue} from '../style/registered-property-values.js';
import {serializeBoxShadows,serializeShadowLists} from '../style/box-shadow-values.js';
import {createPerformanceClock} from './coarse-performance-clock.js';
import {installGlobalPerformance} from './global-performance.js';
import {createAnimationClock,leaveAnimationTask} from './animation-clock.js';
import {createDocumentTimelineInterface} from './document-timeline.js';
import {createAnimationInterface} from './animation-constructor.js';
import {createKeyframeEffectInterface} from './keyframe-effect.js';
import {createUserActivation} from './user-activation.js';
import {flushParsedDetails,observeDetailsChanges,toggleDisclosure} from '../happy-dom/details-activation.js';
import {buttonCommand,installButtonCommands} from '../happy-dom/button-commands.js';
import {createCloseWatchers} from './close-watcher.js';
import {installPagePrimitiveBuiltins} from './page-builtins.js';
import {parseSpeculations,selectSpeculations} from './speculation-rules.js';
import {installStorageAccess} from './storage-access.js';
import {permissionObjects} from './permissions.js';
import {installSvgTransform} from './svg-transform.js';
import {installSvgNumericLists} from './svg-numeric-lists.js';
import {installSvgViewBox,viewBoxCoordinates} from './svg-view-box.js';
import {installPathData} from './svg-path-interface.js';
import {parsePathData,serializePathData} from '../render-tree/svg-path-data.js';
import {installSvgAspectRatio} from './svg-preserve-aspect-ratio.js';
import {installSvgStringLists} from './svg-string-list.js';
import {clipboardItemInterface} from './clipboard-item.js';
import {secureContextForDocument} from './secure-context.js';
import {installServiceWorkerContainer} from './service-worker-api.js';
import {createCacheStorage} from '../cache-storage/page-api.js';
import {createWebLocks} from '../web-locks/page-api.js';
import {availableWorkerThreads} from './dedicated-thread.js';
import {createMediaSession} from './media-session.js';
import {createKeyboard,keyboardLayoutAllowed} from './keyboard.js';
import {createGPUDiscovery} from './gpu-discovery.js';
import {createMediaCapabilities} from './media-capabilities.js';
import {createMediaDevices} from './media-devices.js';
import {createWebNN} from './webnn/api.js';
import {createModelContext} from './model-context.js';
import {delegatedFeatureAllowed} from './feature-policy.js';
import {createWebCrypto} from './web-crypto.js';
import {typedComputedTransform} from "../style/computed-transform.js";
import {transformLength,resolveAffine,parallelPlane} from '../style/transform.js';
import { drainMicrotasks } from "bun:jsc";
import {fileReaderInterface} from './file-input.js';
import { evalEnvironment, evalBindingNames, mayHaveEvalBindings, declareEvalBinding } from "./eval-environment.js";
import { createWithEvalBindings } from "./eval-with-bindings.js";
import { DIRECT_EVAL_WITH, DIRECT_EVAL_WITH_LOCALS, DIRECT_EVAL_PARENT_SCOPE } from "./script-rewrite.js";
import { windowNamedProperties } from "./window-named-properties.js";
import {selectionInterface, clearDocumentSelection} from './document-selection.js';
import {textDecoderInterface} from './text-decoder.js';
import {urlPatternInterface} from './url-pattern.js';
import {createTextEncoderInterface} from './text-encoder.js';
import {progressEventInterface} from './progress-event.js';
import {createErrorReporting, diagnosticError} from './error-reporting.js';
import {htmlCollectionInterface} from './html-collection.js';
import {optionsCollectionInterface} from './options-collection.js';
import {formControlsInterface} from './form-controls.js';
import {nodeListInterface} from './node-list.js';
import {optionConstructor} from './option.js';
import {documentConstructor, documentEncoding, isXMLDocument, prepareDetachedDocument} from './document-constructor.js';
import {animationEnumValue} from '../style/animation-enum-values.js';
import {serializeDecoration} from '../style/text-decoration-values.js';
import {serializeBackgroundSizes,serializeBackgroundLength,INITIAL_BACKGROUND_SIZES} from '../style/background-size-values.js';
import {animationLists, computedAnimation} from '../style/animation-values.js';
import {serializeListStyle} from '../style/list-style-values.js';
import {serializeBorderImage} from '../style/border-image-values.js';
import {computedImageList,resolveMaskLayers,INITIAL_BACKGROUND_POSITIONS,BACKGROUND_DEFAULTS,serializeBackground} from '../style/background-values.js';
/**
 * The JavaScript environment of one document.
 *
 * In the default mode page scripts run in an SES Compartment whose global
 * object holds only DOM bindings and a curated set of Web APIs; the renderer
 * process must have called lockdown() first. With
 * --dangerously-allow-host-js ("host" mode) scripts run in the renderer's own
 * global scope instead, with full access to Bun.
 *
 * Scripts, timer callbacks and event listeners each run as a task. Errors in
 * a task are reported and never escape; after every task `afterTask()` lets
 * the renderer schedule style, layout and paint.
 */
import {
  bindingNumber, installNodeComparisonMethods, installMoveBeforeMethods, installHTMLParsingMethods,
  installReflectedTokenLists, EVENT_HANDLER_NAMES, BindingRealm, pendingStyleValue, inlineStyleRecord, cssStyleDeclarationInterface, supportsStyleProperty, defineEventHandlerProperty, setInlineHandler, eventConstructors, eventTargetConstructor, hardenBindings, INTERFACES, mutableBindingPrototype, NodeFilter, nodeOf, realmOf, caretPositionConstructor, rangeConstructor, installInputValueAccessors, installLabelAccessors, installFormAccessors, installTextControlValueAccessors, installInputFileAccessors, installTextSelectionAccessors, installOptionValueAccessors, installSelectSizeAccessor, installCDATAFactory, installTraversalInterfaces, installDocumentTransferMethods, installNodeTextAccessors, installNodeQueryMethods, installOuterHTMLAccessor,
} from "./bindings.js";
import { resolveModuleSpecifier } from "./module-transform.js";
import { prepareModuleOffThread } from "./module-preparation.js";
import {
  MEMBER_HELPER, ARRAY_LITERAL_HELPER, REGEXP_LITERAL_HELPER, CONSTRUCTOR_HELPER, DIRECT_EVAL_HELPER, DIRECT_EVAL_TARGET, DIRECT_EVAL_REFERENCE, MAKE_WITH_EVAL, RESOLVE_WITH_EVAL, DIRECT_EVAL_ENV, DIRECT_EVAL_ARGUMENTS, DIRECT_EVAL_LEXICAL, DIRECT_EVAL_LOCALS, MAKE_EVAL_ENV, evalDeclarations, DIRECT_EVAL_STRICT, escapeSesHtmlComments,
  DIRECT_EVAL_SCOPE_HELPER, REFERENCE_HELPER, referenceHelper, restoreSourceText, THIS_HELPER,
  rewriteClassicScriptSource,
} from "./script-rewrite.js";
import { createDirectEvalPreparation, prepareClassicScript } from "./prepared-script-cache.js";
import {createScriptEvaluator} from './script-evaluator.js';
import { absolutizeStyleSheetUrls, computeElementStyle, computedLength, createViewportMediaMatcher, resolveVariables, resolveCustomProperty, supportsCSS, supportsDeclaration } from "../style/computed-style.js";
import { windowTarget } from './window-brand.js';
import {createOriginInterface} from './origin.js';
import {installMathAnchor} from './link-activation.js';
import {asIncumbent,originalWindowFunction} from './script-settings.js';
import { windowListenerOwner, createMessaging, isMessageObject } from "./messaging.js";
import { canvasKit, canvasRenderingContextInterface, canvasOriginClean, resetCanvas, disposeDocumentCanvases, encodeCanvas } from "./canvas-2d.js";
import { createWebSockets } from "./web-socket.js";
import { threadCanvasLinks } from "./thread-canvas.js";
import { createWorkers } from "./workers.js";
import { createTimers } from "./timers.js";
import { createAnimationFrames, supportsFrameCheckpoint } from "./animation-frames.js";
import { createAnimationPlaybackEvent,createAnimationReadyInterface,createAnimationReadyQueue } from './animation-ready.js';
import { createMediaSourceScope } from "./media-source.js";
import { installVideoPlaybackQuality } from "./video-playback-quality.js";
import { installVideoFrameCallbacks } from "./video-frame-callbacks.js";
import { markNative, markNativeApi, nativeProxySource, setFunctionSourceTextTransform } from "./native-functions.js";
import { applyGlobalShape, errorInterface, platformObject, storageInterface } from "./interfaces.js";
import { installWindowBars } from "./window-bars.js";
import { installAncestorOrigins } from "./location-ancestor-origins.js";
import {documentPolicies} from './script-policy.js';
import {scriptSourceLines} from '../happy-dom/script-start-tags.js';
import { trustedTypesApi, stringCompilation } from "./trusted-types.js";
import { htmlSanitizerAPI } from "./html-sanitizer.js";
import { onPromiseRejection, rejectionOwner } from "./rejections.js";
import { definitionStringSequence, installUpgradeReactions } from "./custom-element-reactions.js";
import { withCustomElementReactions } from "../happy-dom/node-replace-all.js";
import { createLayoutObservers } from "./layout-observers.js";
import { createIdleCallbacks, runPriorityIdleCallbacks, isIdlePriorityEnabled, enterBusyPeriod, leaveBusyPeriod } from "./idle-callbacks.js";
import { createIdleCallbackInterface } from "./idle-callback-interface.js";
import {notificationInterface} from "./notification.js";
import { createBroadcastChannels } from "./broadcast-channel.js";
import { createWebAudioScope } from "../audio/web-audio.js";
import {createWorkletLoader} from "./worklet.js";
import {audioWorkletFactory} from "./audio-worklet.js";
import {modalDialogs,pushModal,popModal,observeDialogs} from './modal-dialogs.js';
import {installFullscreen} from './fullscreen.js';
import {installPopovers, openPopovers, isPopoverOpen} from './popovers.js';
import {installInterest} from './interest.js';
import {installMenuItems} from './menu-items.js';
import {menuItemChecked, setMenuItemChecked} from '../happy-dom/menu-elements.js';
import {accessKeyLabel} from './access-keys.js';
import {documentStream} from "../happy-dom/document-stream.js";
import {initializeDocumentMode} from '../happy-dom/document-mode.js';
import { createInertWindow, parseDetachedHTMLDocument } from "../happy-dom/parser.js";
import { historyBinding, installPopupHistory } from "./history.js";
import {createNavigation} from './navigation-api.js';
import { installImageDecode, installImageLoadingAttributes } from "./image-loading.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { preserveEngineGlobals } from "./engine-globals.js";

// URL is one shared intrinsic, hardened before any page sees it. Blob URL
// creation is installed once and dispatched to the document whose task is
// running (AsyncLocalStorage, with the latest document as a fallback).
const blobUrlContext = new AsyncLocalStorage();
let blobUrlFallback = null;
const windowEventSlots = new WeakMap();

function installBlobUrls() {
  const createObjectURL = function createObjectURL(object) {
    const scope = blobUrlContext.getStore() ?? blobUrlFallback;
    if (!scope) throw new TypeError("URL.createObjectURL is not available");
    return scope.create(object);
  };
  const revokeObjectURL = function revokeObjectURL(url) {
    const scope = blobUrlContext.getStore() ?? blobUrlFallback;
    scope?.revoke(url);
  };
  Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, writable: true, configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, writable: true, configurable: true });
}
installBlobUrls();

// Captured at load, before host mode can install page globals over them.
const playbackMuted = new WeakMap();

const performanceObserverStates = new WeakMap();
const performanceEntryData = new WeakMap();
export function mediaElementMuted(node) {
  return playbackMuted.get(node) ?? node.hasAttribute("muted");
}
const hostSetTimeout = globalThis.setTimeout;
const hostSetImmediate = globalThis.setImmediate, hostClearImmediate = globalThis.clearImmediate;
const hostClearTimeout = globalThis.clearTimeout;
const hostQueueMicrotask = globalThis.queueMicrotask;
const HostModuleHeaders=globalThis.Headers, HostModuleDecoder=globalThis.TextDecoder;
const hostPerformance = globalThis.performance;
const frameCheckpointSupported = supportsFrameCheckpoint();
const hostAtob = globalThis.atob;
const hostBtoa = globalThis.btoa;

// The script text slot follows the node across adoption. Generic DOM writes
// change the children without updating this value.
const approvedScriptText = new WeakMap();
function childScriptText(element) {
  let text='';
  for(let node=element.firstChild;node;node=node.nextSibling)
    if(node.nodeType===3||node.nodeType===4)text+=node.data;
  return text;
}
function scriptURLAttribute(script) {
  return script.namespaceURI===SVG_NAMESPACE
    ? script.getAttributeNS(null,'href') ?? script.getAttributeNS('http://www.w3.org/1999/xlink','href')
    : script.getAttribute('src');
}

export function isScriptElement(element) {
  return element?.localName === "script"
    && (element.namespaceURI === "http://www.w3.org/1999/xhtml" || element.namespaceURI === "http://www.w3.org/2000/svg");
}

export {CLASSIC_SCRIPT_TYPES};
const INLINE_HANDLER_EVENTS = new Set([...EVENT_HANDLER_NAMES, "search", "pointerrawupdate",
  "beforecopy", "beforecut", "beforepaste", "fullscreenchange", "fullscreenerror"]);
const MAX_CONSOLE_ENTRIES = 500;
/**
 * Reflected content attributes (HTML §2.6.1) the engine does not implement
 * itself, per interface: name → [content attribute, "string" | "unsigned"].
 */
/** HTMLElement's own members (HTML §3.2.8), besides its on* event handlers. */
const HTML_ELEMENT_MEMBERS = new Set(["title", "lang", "translate", "dir", "hidden", "inert", "accessKey", "draggable",
  "spellcheck", "autocapitalize", "contentEditable", "enterKeyHint", "isContentEditable", "inputMode", "popover",
  "offsetParent", "offsetTop", "offsetLeft", "offsetWidth", "offsetHeight", "innerText", "outerText", "click",
  "attachInternals", "showPopover", "hidePopover", "togglePopover", "dataset", "nonce", "autofocus", "tabIndex",
  "style", "focus", "blur"]);

const REFLECTED_ATTRIBUTES = {
  HTMLEmbedElement: { name:["name","string"] },
  HTMLParamElement: { name:["name","string"], value:["value","string"],
    type:["type","string"], valueType:["valuetype","string"] },
  HTMLTableColElement: { span:["span","columnSpan"] },
  HTMLObjectElement: { useMap:["usemap","string"] },
  HTMLFrameElement: { name:["name","string"] },
  HTMLFormElement: { acceptCharset:["accept-charset","string"] },
  HTMLVideoElement: { width:["width","unsigned"], height:["height","unsigned"] },
  HTMLMetaElement: { media:["media","string"] },
  HTMLDivElement: { align:["align","string"] },
  HTMLHeadingElement: { align:["align","string"] },
  HTMLParagraphElement: { align:["align","string"] },
  HTMLBRElement: { clear:["clear","string"] },
  HTMLBodyElement: { bgColor:["bgcolor","legacyColor"], text:["text","legacyColor"], link:["link","legacyColor"],
    vLink:["vlink","legacyColor"], aLink:["alink","legacyColor"] },
  HTMLFontElement: { color:["color","legacyColor"], face:["face","string"], size:["size","string"] },
  HTMLHtmlElement: { version:["version","string"] },
  HTMLLegendElement: { align:["align","string"] },
  HTMLTableCaptionElement: { align:["align","string"] },
  HTMLTableCellElement: { align:["align","string"] },
  HTMLTableRowElement: { align:["align","string"] },
  HTMLTableSectionElement: { align:["align","string"] },

  HTMLLinkElement: { integrity:["integrity","string"], as: ["as", "destination"], fetchPriority: ["fetchpriority", "priority"] },
  HTMLScriptElement: { fetchPriority: ["fetchpriority", "priority"] },
  HTMLSourceElement: { srcset:["srcset","string"], sizes:["sizes","string"], media:["media","string"],
    width:["width","unsigned"], height:["height","unsigned"] },
  HTMLImageElement: { srcset:["srcset","string"], sizes:["sizes","string"], name: ["name", "string"], lowsrc: ["lowsrc", "string"], align: ["align", "string"],
    longDesc: ["longdesc", "string"], border: ["border", "string"], hspace: ["hspace", "unsigned"],
    vspace: ["vspace", "unsigned"], fetchPriority: ["fetchpriority", "priority"] },
};
/** Reflected attributes whose IDL type is a nullable string (HTML §2.6.1). */
const NULLABLE_STRING_ATTRIBUTES = new Set(["crossOrigin"]);
// Page functions print the source the page wrote, not the engine's rewrite of it.
setFunctionSourceTextTransform(restoreSourceText);
/**
 * Language globals every browser has that SES leaves out of compartments
 * (float arrays for the NaN side channel, WeakRef and FinalizationRegistry
 * for non-determinism, Atomics without SharedArrayBuffer, WebAssembly).
 * installGlobalIsolation separately exposes SharedArrayBuffer in isolated
 * documents and workers.
 */
const HOST_LANGUAGE_GLOBALS = Object.fromEntries(["Float16Array", "Float32Array", "Float64Array", "WeakRef",
  "FinalizationRegistry", "Atomics", "WebAssembly"].filter((name) => globalThis[name] !== undefined)
  .map((name) => [name, globalThis[name]]));
/** Streams (WHATWG Streams, Compression Streams, Encoding streams), Bun's own implementations. */
const HOST_STREAM_GLOBALS = Object.fromEntries(["ReadableStream", "ReadableStreamDefaultReader",
  "ReadableStreamBYOBReader", "ReadableStreamDefaultController", "ReadableByteStreamController",
  "ReadableStreamBYOBRequest", "WritableStream", "WritableStreamDefaultWriter",
  "WritableStreamDefaultController", "TransformStream", "TransformStreamDefaultController",
  "ByteLengthQueuingStrategy", "CountQueuingStrategy", "TextEncoderStream", "TextDecoderStream",
  "CompressionStream", "DecompressionStream"].filter((name) => typeof globalThis[name] === "function")
  .map((name) => [name, globalThis[name]]));
// Element interfaces recognised by instanceof, by tag name.
const ELEMENT_INTERFACES = Object.freeze({
  HTMLAnchorElement: ["a"], HTMLAreaElement: ["area"], HTMLAudioElement: ["audio"], HTMLBRElement: ["br"],
  HTMLBaseElement: ["base"], HTMLBodyElement: ["body"], HTMLButtonElement: ["button"], HTMLCanvasElement: ["canvas"],
  HTMLDListElement: ["dl"], HTMLDetailsElement: ["details"], HTMLDialogElement: ["dialog"], HTMLDivElement: ["div"],
  HTMLEmbedElement: ["embed"], HTMLFieldSetElement: ["fieldset"], HTMLFormElement: ["form"], HTMLHRElement: ["hr"],
  HTMLHeadElement: ["head"], HTMLHeadingElement: ["h1", "h2", "h3", "h4", "h5", "h6"], HTMLHtmlElement: ["html"],
  HTMLIFrameElement: ["iframe"], HTMLImageElement: ["img"], HTMLInputElement: ["input"], HTMLLIElement: ["li"],
  HTMLLabelElement: ["label"], HTMLLegendElement: ["legend"], HTMLLinkElement: ["link"], HTMLMapElement: ["map"],
  HTMLMediaElement: ["audio", "video"], HTMLMetaElement: ["meta"], HTMLMeterElement: ["meter"],
  HTMLOListElement: ["ol"], HTMLObjectElement: ["object"], HTMLOptGroupElement: ["optgroup"], HTMLOptionElement: ["option"],
  HTMLOutputElement: ["output"], HTMLParagraphElement: ["p"], HTMLPictureElement: ["picture"], HTMLPreElement: ["pre", "listing", "xmp"],
  HTMLProgressElement: ["progress"], HTMLQuoteElement: ["blockquote", "q"], HTMLScriptElement: ["script"],
  HTMLSelectElement: ["select"], HTMLSelectedContentElement: ["selectedcontent"],
  HTMLSlotElement: ["slot"], HTMLSourceElement: ["source"], HTMLSpanElement: ["span"],
  HTMLStyleElement: ["style"], HTMLTableCellElement: ["td", "th"], HTMLTableElement: ["table"], HTMLTableRowElement: ["tr"],
  HTMLTableSectionElement: ["thead", "tbody", "tfoot"], HTMLTemplateElement: ["template"], HTMLTextAreaElement: ["textarea"],
  HTMLTimeElement: ["time"], HTMLTitleElement: ["title"], HTMLTrackElement: ["track"], HTMLUListElement: ["ul"],
  HTMLVideoElement: ["video"], HTMLDataElement: ["data"], HTMLModElement: ["ins", "del"], HTMLParamElement: ["param"],
  HTMLTableCaptionElement: ["caption"], HTMLTableColElement: ["col", "colgroup"], HTMLDataListElement: ["datalist"],
  HTMLMenuElement: ["menu"], HTMLFontElement: ["font"], HTMLDirectoryElement: ["dir"], HTMLFrameElement: ["frame"],
  HTMLFrameSetElement: ["frameset"], HTMLMarqueeElement: ["marquee"],
  HTMLMenuBarElement: ["menubar"], HTMLMenuListElement: ["menulist"], HTMLSubMenuElement: ["submenu"],
  HTMLMenuItemElement: ["menuitem"], HTMLMenuItemCheckboxElement: ["menuitemcheckbox"], HTMLMenuItemRadioElement: ["menuitemradio"],
});
/**
 * HTML elements whose interface is HTMLElement itself (HTML §4 element index,
 * and §16's obsolete elements). Any other name in the HTML namespace that is
 * not a valid custom element name is an HTMLUnknownElement (DOM "element
 * interface"), as <lh> or <blink> are.
 */
const PLAIN_HTML_ELEMENTS = ["abbr", "address", "article", "aside", "b", "bdi", "bdo", "cite", "code", "dd", "dfn",
  "dt", "em", "figcaption", "figure", "footer", "header", "hgroup", "i", "kbd", "main", "mark", "nav", "noscript", "rp",
  "rt", "ruby", "s", "samp", "search", "section", "small", "strong", "sub", "summary", "sup", "u", "var", "wbr",
  "acronym", "basefont", "big", "center", "nobr", "noembed", "noframes", "plaintext", "rb", "rtc", "strike", "tt",
  "fencedframe", "geolocation", "permission"];
/**
 * Members the bindings define on every element that HTML gives only to
 * some interfaces (HTML §4): each moves from Element.prototype to the
 * prototypes of the interfaces listed, so `"play" in div` is false as in
 * browsers. Interface names shared by several members are grouped.
 */
const FORM_CONTROLS = ["HTMLInputElement", "HTMLSelectElement", "HTMLTextAreaElement", "HTMLButtonElement"];
const URL_ELEMENTS = ["HTMLAnchorElement", "HTMLAreaElement"];
const VALIDATED_ELEMENTS = [...FORM_CONTROLS, "HTMLFieldSetElement", "HTMLObjectElement", "HTMLOutputElement"];
const INTERFACE_MEMBERS = {
  assignedNodes: ["HTMLSlotElement"], assignedElements: ["HTMLSlotElement"], assign: ["HTMLSlotElement"],
  validity: VALIDATED_ELEMENTS, setCustomValidity: VALIDATED_ELEMENTS,
  checkValidity: [...VALIDATED_ELEMENTS, "HTMLFormElement"], reportValidity: [...VALIDATED_ELEMENTS, "HTMLFormElement"],
  getSVGDocument: ["HTMLIFrameElement", "HTMLObjectElement", "HTMLEmbedElement", "HTMLFrameElement"],
  data: ["HTMLObjectElement"],
  contentWindow: ["HTMLIFrameElement", "HTMLObjectElement", "HTMLFrameElement"],
  contentDocument: ["HTMLIFrameElement", "HTMLObjectElement", "HTMLFrameElement"],
  content: ["HTMLTemplateElement"],
  paused: ["HTMLMediaElement"], ended: ["HTMLMediaElement"], currentTime: ["HTMLMediaElement"], duration: ["HTMLMediaElement"],
  play: ["HTMLMediaElement"], pause: ["HTMLMediaElement"], load: ["HTMLMediaElement"],
  submit: ["HTMLFormElement"], requestSubmit: ["HTMLFormElement"], reset: ["HTMLFormElement"], action: ["HTMLFormElement"], method: ["HTMLFormElement"],
  elements: ["HTMLFormElement", "HTMLFieldSetElement"],
  rows: ["HTMLTableElement", "HTMLTableSectionElement", "HTMLTextAreaElement"],
  cells: ["HTMLTableRowElement"], rowIndex: ["HTMLTableRowElement"], cellIndex: ["HTMLTableCellElement"],
  tBodies: ["HTMLTableElement"], tHead: ["HTMLTableElement"], tFoot: ["HTMLTableElement"],
  options: ["HTMLSelectElement", "HTMLDataListElement"], selectedOptions: ["HTMLSelectElement"], selectedIndex: ["HTMLSelectElement"],
  add: ["HTMLSelectElement"], item: ["HTMLSelectElement"], namedItem: ["HTMLSelectElement"], length: ["HTMLSelectElement"],
  value: [...FORM_CONTROLS, "HTMLOptionElement", "HTMLOutputElement", "HTMLDataElement", "HTMLLIElement", "HTMLMeterElement",
    "HTMLProgressElement", "HTMLParamElement"],
  files: ["HTMLInputElement"], showPicker: ["HTMLInputElement"],
  checked: ["HTMLInputElement"], indeterminate: ["HTMLInputElement"], selected: ["HTMLOptionElement"],
  defaultChecked: ["HTMLInputElement"], defaultSelected: ["HTMLOptionElement"],
  disabled: [...FORM_CONTROLS, "HTMLOptionElement", "HTMLOptGroupElement", "HTMLFieldSetElement", "HTMLLinkElement"],
  type: [...FORM_CONTROLS, "HTMLScriptElement", "HTMLLinkElement", "HTMLOListElement", "HTMLUListElement", "HTMLLIElement",
    "HTMLEmbedElement", "HTMLObjectElement", "HTMLSourceElement", "HTMLOutputElement", "HTMLFieldSetElement", "HTMLParamElement",
    ...URL_ELEMENTS],
  name: [...FORM_CONTROLS, "HTMLFormElement", "HTMLIFrameElement", "HTMLObjectElement", "HTMLMapElement", "HTMLMetaElement",
    "HTMLSlotElement", "HTMLOutputElement", "HTMLFieldSetElement", "HTMLParamElement", "HTMLAnchorElement", "HTMLImageElement",
    "HTMLEmbedElement", "HTMLFrameElement", "HTMLDetailsElement"],
  href: [...URL_ELEMENTS, "HTMLLinkElement", "HTMLBaseElement"],
  src: ["HTMLImageElement", "HTMLScriptElement", "HTMLIFrameElement", "HTMLMediaElement", "HTMLSourceElement", "HTMLTrackElement",
    "HTMLEmbedElement", "HTMLInputElement", "HTMLFrameElement"],
  alt: ["HTMLImageElement", "HTMLAreaElement", "HTMLInputElement"],
  placeholder: ["HTMLInputElement", "HTMLTextAreaElement"],
  readOnly: ["HTMLInputElement", "HTMLTextAreaElement"],
  maxLength: ["HTMLInputElement", "HTMLTextAreaElement"],
  minLength: ["HTMLInputElement", "HTMLTextAreaElement"],
  selectionStart: ["HTMLInputElement", "HTMLTextAreaElement"],
  selectionEnd: ["HTMLInputElement", "HTMLTextAreaElement"],
  selectionDirection: ["HTMLInputElement", "HTMLTextAreaElement"],
  setSelectionRange: ["HTMLInputElement", "HTMLTextAreaElement"],
  setRangeText: ["HTMLInputElement", "HTMLTextAreaElement"],
  select: ["HTMLInputElement", "HTMLTextAreaElement"],
  required: ["HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement"],
  min: ["HTMLInputElement", "HTMLMeterElement"], max: ["HTMLInputElement", "HTMLMeterElement", "HTMLProgressElement"],
  step: ["HTMLInputElement"],
  rel: [...URL_ELEMENTS, "HTMLLinkElement"], target: [...URL_ELEMENTS, "HTMLFormElement", "HTMLBaseElement"],
  htmlFor: ["HTMLLabelElement", "HTMLOutputElement"],
  defaultValue: ["HTMLInputElement", "HTMLTextAreaElement", "HTMLOutputElement"],
  origin: URL_ELEMENTS, protocol: URL_ELEMENTS, username: URL_ELEMENTS, password: URL_ELEMENTS, host: URL_ELEMENTS,
  hostname: URL_ELEMENTS, port: URL_ELEMENTS, pathname: URL_ELEMENTS, search: URL_ELEMENTS, hash: URL_ELEMENTS,
};
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const LIFECYCLE_EVENT_TYPES = new Set(["load", "DOMContentLoaded", "readystatechange"]);
// Classic scripts at least this long are prepared on the rewrite thread
// (see prepareOffThread); smaller ones cost less than the round trip.
const OFF_THREAD_SCRIPT_SIZE = 16 * 1024;
const BODY_WINDOW_EVENTS = [
  "gamepadconnected", "gamepaddisconnected",
  "blur", "error", "focus", "load", "move", "resize", "scroll", "afterprint", "beforeprint", "beforeunload",
  "hashchange", "languagechange", "message", "messageerror", "offline", "online", "pagehide",
  "pagereveal", "pageshow", "pageswap", "popstate", "rejectionhandled", "storage", "unhandledrejection", "unload",
];
// Trusted Types classifies content attribute names across all elements,
// including events only received by body, media or SVG animation elements.
const HANDLER_ATTRIBUTES = new Set([...INLINE_HANDLER_EVENTS, ...BODY_WINDOW_EVENTS,
  'encrypted','waitingforkey','begin','end','repeat']);
const WINDOW_HANDLER_EVENTS = new Set([...EVENT_HANDLER_NAMES, ...BODY_WINDOW_EVENTS, "search", "appinstalled", "beforeinstallprompt"]);
// Window uses a five-argument error handler.
WINDOW_HANDLER_EVENTS.delete("error");
const mediaConstraintNames = new WeakMap();
const hostStorage = new Map();
const mutationObservers = new WeakMap();
const documentStyleHooks = new WeakMap();
// SES's older intrinsic allow-list removes this standard method during
// lockdown; retain Bun's native brand check without replacing tamed errors.
const hostErrorIsError = Error.isError;


/**
 * @param {{
 *   window: object, document: object, mode: "ses" | "host",
 *   hooks: {
 *     touch(node?: object, stateFeatures?: string[]): void, afterTask(): void,
 *     boundsOf(element: object): { left: number, top: number, width: number, height: number } | null,
 *     viewport(): { width: number, height: number, scrollX: number, scrollY: number, devicePixelRatio: number },
 *     scrollTo(x: number, y: number): void,
 *     computedStyle(element: object, needsLayout?: boolean): object | null,
 *     customProperties?(element: object, updateStyle?: boolean): Map<string, string> | null,
 *     navigate(url: string): void,
 *     activateLink?(anchor: object): void,
 *     fetchScript(url: string, acceptPrepared?: boolean, moduleScript?: boolean, workerRequest?: object | null, classicElement?: object, module?: boolean): Promise<string | {result:object} | {preparedModule:object}>,
 *     rewriteScript?: ((source: string, options?: { type: "module", mode: "ses" | "host" }) => Promise<object>) | null,
 *     reportError(message: string): void,
 *     consoleMessage?: ((level: string, text: string) => void) | null,
 *     lifecycle?: (name: "DOMContentLoaded" | "load") => void,
 *     userAgent(): string,
 *   },
 * }} options
 */
export function createPageRealm({ window, document, mode, hooks }) {
  const exceptions=createDOMException(),{DOMException}=exceptions;
  documentStyleHooks.set(document, hooks);
  const unbindFocus = bindFrameFocus(document, hooks.frames?.self?.container?.());
  let sockets;
  // Happy DOM runs its own document lifecycle and fires load/DOMContentLoaded
  // on its own schedule; only the lifecycle events this realm dispatches
  // reach page listeners (see acceptEvent).
  const lifecycleEvents = new WeakSet();
  let pageShowing = false;
  let prerendering=hooks.prerendering===true;
  const speculationRules=new Map();
  let pendingSpeculations=false,documentRules=false;
  let hiddenForHistory=false,frozenTasks=null;
  // Parser scripts skipped for type or empty source can later be prepared.
  // Do not force insertion scans for static data blocks in the document.
  const dormantScripts = new WeakSet(), preparingScripts = new WeakSet();
  const createdScripts = new WeakSet();
  const pendingModuleLinks = new WeakSet(), moduleLinks = new WeakMap();
  let detachedModuleLinks = 0;
  // A detached, never-started script may be collected. An overcount costs a
  // scan, while zero proves no insertion can start a page-created script.
  let unstartedCreatedScripts = 0;
  const startedScripts = new WeakSet();
  // Scripts inserted before the load event delay it, as in HTML.
  const pendingLoads = new Set();
  let awaitingParserAsync = false;
  let orderedScriptTail = null;
  const consoleEntries = [];
  let nextTimerId = 1;
  let disposed = false,interest=null;
  let svgTiming, svgAnimationPrototype;
  let errorStacks=null;
  let networkContext=null,xhrContext=null,eventSources=null;
  // An inert sandbox exposes its document to a same-origin parent only
  // after parsing. It never runs the ordinary script lifecycle below.
  let readyState = hooks.scriptsBlocked || hooks.initialAboutBlank ? "complete" : "loading";
  // A document gets a fresh high-resolution time origin. Bun's
  // performance.now() is relative to the renderer process, which is commonly
  // pre-warmed several seconds before navigation. Page timestamps must use
  // the document's timeline rather than include that pre-warm interval.
  const clock = createPerformanceClock(hostPerformance, hooks.navigationTiming?.timeOrigin);
  const performanceMemory = createPerformanceMemory();
  const documentStarted = clock.offset;
  const documentTimeOrigin = clock.timeOrigin;
  const pageNow = clock.now;
  const activation = createUserActivation({ now: pageNow, self: hooks.frames?.self, onActivation:()=>closeWatchers.activate() });
  // Legacy timestamps are completed epoch milliseconds. Rounding up can
  // put navigationStart after timeOrigin, even before the first script.
  const timingStart = Math.floor(documentTimeOrigin);
  const timingMarks = { domLoading: Math.floor(documentTimeOrigin + pageNow()) };
  const metadata = hooks.navigationTiming;
  for (const name of ['requestStart','responseStart','responseEnd','unloadEventStart','unloadEventEnd'])
    if (metadata?.[name]) timingMarks[name] = Math.floor(metadata[name]);
  if (metadata?.redirectCount && metadata.redirectEnd) {
    if (metadata.redirectStart) timingMarks.redirectStart = Math.floor(metadata.redirectStart);
    timingMarks.redirectEnd = Math.floor(metadata.redirectEnd);
  }
  if (metadata?.fetchStart && !metadata.redirectCount) timingMarks.fetchStart = Math.floor(metadata.fetchStart);
  if (metadata?.secureConnectionStart) timingMarks.secureConnectionStart = Math.floor(metadata.secureConnectionStart);
  const navigationMarks = {};
  const markTiming = (...names) => {
    const elapsed = pageNow(), now = Math.floor(documentTimeOrigin + elapsed);
    for (const name of names) {timingMarks[name] = now;navigationMarks[name] = elapsed;}
  };
  const preParsedBody = document.body;
  let parsingHead = false;
  let currentScript = null,activeInlineStreamScript=null;
  let taskDepth = 0, checkingMicrotasks = false;
  // Frame callbacks have individual microtask checkpoints but share a
  // single rendering task, including observer delivery and synchronous paint.
  let recordLongTask, frameTaskStart = null, animationTiming = null, softNavigation = null;
  const animationClock = createAnimationClock({now:()=>hostPerformance.now(),
    inTask:()=>taskDepth > 0 || checkingMicrotasks});
  let pageGlobal = null;
  let computedStyleIterator = Array.prototype.values;
  let evaluate;
  // Runs a classic script already prepared off the main thread (SES mode only).
  let evaluatePrepared = null;
  let evaluateModuleCode;
  let importMap = null;
  let parsedHandlerReports;
  function reportPolicyViolation(fields,target) {
      if (parsedHandlerReports && fields.effectiveDirective==='script-src-attr') {
        parsedHandlerReports.push({fields,target});
        return;
      }
      if (!fields.lineNumber && (fields.effectiveDirective==='script-src-attr' || fields.blockedURI==='eval')) {
        const location=errorStacks?.currentPolicyLocation();
        if (location) fields={...fields,...location};
      }
      hostSetTimeout(()=>{
        if(disposed)return;
        runTask(()=>{
          const event=new uiEvents.SecurityPolicyViolationEvent('securitypolicyviolation',{
            bubbles:true,composed:true,documentURI:document.URL,referrer:document.referrer,
            statusCode:hooks.documentStatus,sourceFile:document.URL,...fields,
          });
          const native=realm.unwrapEvent(event);
          realm.markTrusted(native);
          if(target?.isConnected&&target.ownerDocument===document)target.dispatchEvent(native);
          else document.dispatchEvent(native);
        });
      },0);
  }
  const contentPolicy=documentPolicies(document,hooks,
    ()=>currentScript&&!createdScripts.has(currentScript)?currentScript:null,reportPolicyViolation);
  const fetchScriptModule = async (url, type, initiator, importer) => {
    const blocked = !initiator?.worklet && hooks.modulePolicy?.(url, initiator?.element, initiator?.parserInserted, initiator?.nonce);
    if (blocked) {
      // Queue violation events as tasks. The parser can install listeners
      // before a speculative dependency finishes loading.
      await new Promise(resolve => hostSetTimeout(resolve, 0));
      if (!disposed) runTask(() => {
        for (const fields of blocked) {
          const event = new uiEvents.SecurityPolicyViolationEvent("securitypolicyviolation", {
            bubbles:true, composed:true, documentURI:document.URL, referrer:document.referrer, ...fields,
          });
          const native = realm.unwrapEvent(event);
          realm.markTrusted(native);
          document.dispatchEvent(native);
        }
      });
      throw new pageGlobal.TypeError("Module blocked by Content Security Policy");
    }
    if (initiator?.worklet) return networkContext.fetch(url, {mode:"cors",credentials:initiator.credentials}, null, initiator.worklet+"Worklet");
    if(type!==null){
      // A prepared modulepreload keeps its original bytes. Never execute its
      // JavaScript transformation for a JSON, CSS or text request.
      const preloaded=new URL(url).origin===idbOrigin&&idbOrigin!=='null'&&hooks.takeModulePreload?.(url,initiator);
      let data;
      if(preloaded)data=await preloaded;
      else{
        const response=await networkContext.fetch(url,{mode:"cors",credentials:initiator?.credentials??"same-origin",
          referrerPolicy:initiator?.referrerPolicy??"",headers:{accept:moduleAccept(type)}},null,"script",undefined,type==="css"?"style":type);
        data=await networkContext.snapshotResponse(response);
      }
      const mime=(data.contentType??new HostModuleHeaders(data.headers).get("content-type"))?.split(";")[0].trim().toLowerCase()??"";
      if(!(data.ok??(data.status>=200&&data.status<300))||!acceptsModuleType(type,mime)||
          preloaded&&data.url&&new URL(data.url).origin!==idbOrigin)
        throw new pageGlobal.TypeError("Failed to load "+type+" module");
      return {source:new HostModuleDecoder().decode(data.body??undefined),url:data.url||url};
    }
    return hooks.fetchScript(url, false, mode === "ses", null, initiator?.element, true, importer, initiator);
  };
  const moduleGraph = createModuleGraph({
    realm:()=>pageGlobal,
    fetchModule:fetchScriptModule,
    createCSSModule:(source,url)=>moduleStyleSheet(absolutizeStyleSheetUrls(source,url)),
    prepare: source => prepareModuleOffThread(source, mode, hooks.rewriteScript),
    compile: (code,url) => evaluateModuleCode(code,url),
    resolve: (specifier, referrer) => resolveModuleSpecifier(specifier, referrer, importMap),
    invoke: (fn, context, url) => errorSourceContext.run({filename:url, muted:false}, () =>
      asIncumbent(hooks.frames?.self, () => Reflect.apply(fn, undefined, [context]))),
    releaseModule(url, release) {
      // Linking stops at await linked. Bracket the body job on either side
      // so a suspended top-level await cannot be charged to script time.
      let finish;
      hostQueueMicrotask(() => {
        if (!disposed) finish = animationTiming.startScript('module-script', url, {filename:url, muted:false}, null);
      });
      release();
      hostQueueMicrotask(() => finish?.());
    },
    afterTask: () => hooks.afterTask(),
    moduleDisposedError: () => new DOMException("The module's document was unloaded.", "AbortError"),
  });
  const {ensureFetched, loadGraph, evaluateGraph, importDynamic} = moduleGraph;
  function scriptOptions(script,parserInserted){
    return {nonce:elementNonce(script),parserInserted,
      credentials:script.getAttribute('crossorigin')?.toLowerCase()==='use-credentials'?'include':'same-origin',
      referrerPolicy:referrerPolicy(script.getAttribute('referrerpolicy'))};
  }
  const customElementConstructors = new Map();
  const customElementDefinitions = new WeakMap();
  const customConstruction = createCustomElementConstruction(customElementDefinitions);
  const allocateCustomElement = Symbol('allocate custom element');

  const reportError = (error, source = currentScript?.src) => {
    const detail = diagnosticError(error);
    const message = source ? `${source}: ${detail}` : detail;
    consoleEntries.push({ level: "error", text: message });
    if (consoleEntries.length > MAX_CONSOLE_ENTRIES) consoleEntries.splice(0, consoleEntries.length - MAX_CONSOLE_ENTRIES);
    hooks.reportError(message);
  };
  let errorReporting = null;
  const errorSourceContext = new AsyncLocalStorage();
  const classicScriptSources = new WeakMap();
  const classicScriptInfo = (script, sourceURL = script.src, parserInserted = true) => {
    const filename = sourceURL || document.URL;
    let muted = false;
    try {
      const url = new URL(filename);
      // Data scripts inherit their creator's access. Network classic scripts
      // from another origin must not disclose their exception to the page.
      muted = Boolean(script?.getAttribute('src')) && ['http:', 'https:'].includes(url.protocol)
        && url.origin !== new URL(document.URL).origin;
    } catch {}
    return {
      location: {filename, muted},
      baseURL: sourceURL || script.baseURI || document.URL,
      options: hooks.modulePolicy||script.hasAttribute('crossorigin')||script.hasAttribute('referrerpolicy')
        ?scriptOptions(script,parserInserted):null,
    };
  };
  const currentErrorLocation = () => errorSourceContext.getStore() ?? {filename:document.URL, muted:false};
  const initiatorUrl=()=>{
    const source=errorSourceContext.getStore();
    return source&&!source.muted&&/^https?:/.test(source.filename)?source.filename:document.URL;
  };
  const reportException = (error, source = errorSourceContext.getStore() ?? currentErrorLocation()) => {
    if (errorReporting) errorReporting.report(error, source);
    else reportError(error);
  };
  const callbackRealm = createCallbackRealm(reportException,hooks.frames?.self);
  const captureCallback = callback => {
    const source = errorSourceContext.getStore() ?? currentErrorLocation();
    return function (...args) {
      return errorSourceContext.run(source, () => {
        try { return Reflect.apply(callback, this, args); }
        catch (error) { reportException(error, source); }
      });
    };
  };

  // Event listeners need a checkpoint only after the captured author call,
  // exception reporting and error-source context restoration have completed.
  // Keep the ordinary captureCallback path unchanged for all other callers.
  const embeddingElement=hooks.frames?.self?.container?.();
  const currentEvent = {event:null, realm:null, reportException,embeddingElement};
  if (hooks.frames?.self) windowEventSlots.set(hooks.frames.self, currentEvent);
  const captureEventCallback = (callback,listener) => {
    const source = errorSourceContext.getStore() ?? currentErrorLocation();
    const self = hooks.frames?.self, caller = windowListenerOwner(self, listener);
    const slot = caller && caller !== self ? windowEventSlots.get(caller) ?? currentEvent : currentEvent;
    function invoke(event) {
      // An iframe can be removed synchronously before the embedder processes
      // its mutation records. Its callbacks must already stop running then.
      if(slot.embeddingElement&&!slot.embeddingElement.isConnected&&!unloading)return;
      // Window.event belongs to the callback's global and is not set for
      // invocation targets in a shadow tree. Keep the raw event private and
      // defer looking up its unique wrapper until the getter is actually read.
      const previous = slot.event, previousRealm = slot.realm;
      if (!invocationInShadowTree(event)) {
        slot.event = event;
        slot.realm = realm;
      }
      try {
        const call = () => errorSourceContext.run(source, () => {
          try { return Reflect.apply(callback, this, [event]); }
          catch (error) { slot.reportException(error, source); }
        });
        return animationTiming ? softNavigation.listener(event,
          () => animationTiming.listener(event, source, listener, call)) : call();
      } finally {
        slot.event = previous;
        slot.realm = previousRealm;
        checkpointTaskEvent(event);
      }
    }
    if (!self || !caller || caller === self) return invoke;
    return function(event) { return asIncumbent(caller, () => invoke.call(this, event)); };
  };

  // The document's MediaSource registry. Assigned before any script runs;
  // runTask publishes it so URL.createObjectURL reaches this document.
  let mediaScope = null;
  const idbTaskCleanups=new Set();
  const drainPageMicrotasks = () => { if (frameCheckpointSupported) drainMicrotasks(); };
  const microtaskCheckpoint = () => {
    if (disposed || checkingMicrotasks) return;
    checkingMicrotasks = true;
    try { pageMicrotaskCheckpoints.run(drainPageMicrotasks); }
    finally { checkingMicrotasks = false; }
  };

  /** Runs page code as a task: errors are reported, then the renderer may update. */
  const runTask = (task, source = currentErrorLocation(), checkPriority = true) => {
    if (disposed) return undefined;
    if(frozenTasks){
      if(frozenTasks.length<128)frozenTasks.push({task,source});
      else hooks.evictHistory?.();
      return;
    }
    // BUNINU_IDLE_PRIORITY: pending timed idle callbacks go before this task.
    if (!taskDepth && checkPriority) {
      runPriorityIdleCallbacks(true);
      if (disposed) return undefined;
    }
    const taskStart = !taskDepth && !checkingMicrotasks && frameTaskStart === null && recordLongTask ? hostPerformance.now() : null;
    if (taskStart !== null) animationTiming.beginTask(taskStart);
    taskDepth++;
    animationClock.enterTask();
    enterBusyPeriod();
    if (mediaScope) blobUrlFallback = mediaScope;
    try {
      const invoke = () => asIncumbent(hooks.frames?.self, task);
      return blobUrlContext.run(mediaScope, () => errorSourceContext.run(source,
        taskDepth === 1 && !checkingMicrotasks ? defaultTask(invoke) : invoke));
    } catch (error) {
      reportException(error, source);
      return undefined;
    } finally {
      // HTML's clean-up-after-running-script checkpoint happens before
      // restoring currentScript. Nested script calls must not drain early.
      try {
        taskDepth--;
        if (!taskDepth && !checkingMicrotasks) microtaskCheckpoint();
        if (taskStart !== null && !disposed) {
          const end = hostPerformance.now();
          recordLongTask(taskStart, end);
          animationTiming.endTask(taskStart, end);
          if (end - taskStart >= 16) idleCallbacks.noteOverrun();
        }
      } finally {
        if (!taskDepth && !checkingMicrotasks) animationClock.clearTask();
        leaveAnimationTask();
        leaveBusyPeriod();
      }
      hooks.afterTask();
    }
  };

  /** Calls a page function from the host (listeners, callbacks) without letting it throw out. */
  const callPage = (fn, thisArg, args) => {
    if (typeof fn !== "function") return undefined;
    try {
      return Reflect.apply(fn, thisArg, args);
    } catch (error) {
      reportException(error);
      return undefined;
    }
  };

  const inlineHandlerSources = new WeakMap();
  // Trustworthiness is fixed for this realm. Determine it once, before
  // installing secure-context APIs or exposing mutable Window properties.
  // The inert parser document of an isolated worker can be about:blank
  // (an opaque creator). Its URL does not determine the worker's security.
  const secureContext = hooks.dedicatedWorker?.secureContext ?? secureContextForDocument(document.URL, hooks.frames?.parent);
  const isolated=secureContext&&hooks.isolation?.isolated===true;
  let documentSelection,storageAccess;
  const realm = new BindingRealm(window, {
    pointerCapture:hooks.pointerCapture,
    domainPolicy:{origin:hooks.frames?.self.origin(),sandboxed:hooks.sandboxed,originKeyed:isolated||hooks.isolation?.originKeyed},
    prerendering:node=>!disposed&&node===document&&prerendering,
    tabVisible:()=>hooks.tabVisible?.()!==false,
    announce(node,text,priority){
      if(delegatedFeatureAllowed(hooks.frames?.self,'aria-notify'))hooks.announce?.(node,text,priority);
    },
    requestStorageAccess:(node,types)=>storageAccess.request(types,()=>realm.hooks.documentActive(node)),
    hasCookieAccess: () => secureContext && hooks.hasCookieAccess?.() === true,
    documentActive(node, requireFocus = false) {
      if (disposed || hiddenForHistory || node !== document || requireFocus && (!hasFrameFocus(node)||hooks.tabVisible?.()===false)) return false;
      for (let frame = hooks.frames?.self; frame; frame = frame.parent()) {
        const owner = frame.container();
        if (owner?.isConnected === false || frame.closed()) return false;
        if (requireFocus && owner && owner.ownerDocument[customElementSymbols.activeElement] !== owner) return false;
      }
      return true;
    },
    touch: (node, features, mutation) => {
      softNavigation?.mutations();
      if (node?.localName === "link") updateModuleLink(node);
      if (node?.localName === "audio" || node?.localName === "video") {
        if (mutation === "childList") {
          hooks.queueMediaSelection?.(node);
          for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
            if (child.tagName === "TRACK") textTracks.discover(realm.wrap(child));
          }
        } else hooks.resumeMediaSelection?.(node);
      }
      if (node?.localName === 'meta') contentPolicy.addMeta(node);
      if(mutation==='childList'||mutation==='attributes')interest?.changed();
      if (mutation==='childList'&&node?.localName==='head'){
        for(const child of node.getElementsByTagName('meta'))contentPolicy.addMeta(child);
      }
      if (node?.namespaceURI === SVG_NAMESPACE && (mutation === 'attributes' || mutation === 'childList'))
        svgTiming?.changed(node);
      if (!node || node === document || node.ownerDocument === document) hooks.touch(node, features, mutation);
      if (speculationRules.size) {
        if(mutation==='childList')refreshSpeculations();
        else if(documentRules)queueSpeculations();
      }
      if (node?.localName === 'script') {
        if (dormantScripts.delete(node)) queueUnstartedScript(node);
        if (mutation === 'childList' && unstartedCreatedScripts) startConnectedScript(node);
      }
    },
    atomicMove: node => {
      if (node.ownerDocument !== document) return;
      hooks.atomicMove?.(node);
      if (node.localName === "source" && ["video", "audio"].includes(node.parentElement?.localName))
        hooks.queueMediaSelection?.(node.parentElement, false, node);
    },
    shadowAttached: root => {
      const state = customElementStates.get(root.host);
      if (state && ['precustomized','custom'].includes(state.state)) state.availableShadow = root;
      if (root.ownerDocument === document) hooks.shadowAttached?.(root);
      if(documentRules)queueSpeculations();
    },
    customElementDefinition: node => customElementStates.get(node)?.definition
      ?? definitionForNode(node),
    boundsOf: hooks.boundsOf,
    offsetDimensions: hooks.offsetDimensions,
    clientMetrics: hooks.clientMetrics,
    activationState: hooks.activationState,
    activationChanged: hooks.activationChanged,
    mouseOffset: hooks.mouseOffset,
    mouseLayer: hooks.mouseLayer,
    computedStyle: hooks.computedStyle,
    firstTextLine: hooks.firstTextLine,
    animate(element, keyframes, options) {
      if(options!==null&&(typeof options==='object'||typeof options==='function')){
        const effect=keyframeEffects.createForAnimation(element,keyframes,options,animations.readOptions);
        return animations.animate(effect);
      }
      if(options!=null&&typeof options!=='number')options=animations.durationOption(options);
      const effect=keyframeEffects.create(element,keyframes,options);
      return animations.animate(effect);
    },
    getAnimations(element,subtree){
      // A style change can start a transition in this same script task.
      hooks.computedStyle?.(element,false);
      return Object.setPrototypeOf(hooks.getAnimations?.(element,animations.stylesheet,subtree)??[],realm.inputValueIntrinsics.ArrayPrototype);
    },
    // The engine clock's reading when this document's timeline started (see pageNow).
    timeOriginOffset: () => documentStarted,
    animationTimeline: node=>documentTimelines.forDocument(node,node===document),
    eventTime: clock.relative,
    viewport: hooks.viewport,
    scrollTo: hooks.scrollTo,
    elementScroll: hooks.elementScroll,
    focusableScroller: hooks.focusableScroller,
    elementAt: hooks.elementAt,
    rangeRects: hooks.rangeRects,
    caretAt: hooks.caretAt,
    inputRangeRects: hooks.inputRangeRects,
    inputCaretRect:(element,offset)=>hooks.inputRangeRects?.(element,offset,offset)[0]??null,
    elementsAt: hooks.elementsAt,
    setElementScroll: hooks.setElementScroll,
    scrollIntoView: hooks.scrollIntoView,
    mediaState: hooks.mediaState,
    playMedia: hooks.playMedia,
    pauseMedia: hooks.pauseMedia,
    seekMedia: hooks.seekMedia,
    reselectMedia(element) {
      mediaChangeQueues.delete(element);
      return hooks.reselectMedia?.(element);
    },
    attachMediaSrc: (element, value) => hooks.attachMediaSrc?.(element, value),
    trackSourceChanged: node => textTracks.sourceChanged(realm.wrap(node)),
    mediaReadyState: (element) => hooks.mediaReadyState?.(element) ?? 0,
    mediaNetworkState: (element) => hooks.mediaNetworkState?.(element) ?? 0,
    mediaError: (element) => hooks.mediaError?.(element) ?? null,
    mediaBuffered: (element) => hooks.mediaBuffered?.(element) ?? { length: 0, start: 0, end: 0 },
    call: callPage,
    captureCallback,
    captureEventCallback,
    microtaskCheckpoint,
    prepareEvent: prepareInlineEvent,
    prepareHandler: prepareInlineHandler,
    handlerAttributeChanged(element, type) {
      prepareInlineHandler(element, type, true);
    },
    readyState: () => readyState,
    hiddenParserBody: () => parsingHead ? preParsedBody : null,
    documentCookie: () => hooks.documentCookie?.() ?? "",
    setDocumentCookie: (value) => hooks.setDocumentCookie?.(value),
    currentScript: () => currentScript?.getRootNode()?.host?null:currentScript,
    pageGlobal: () => pageGlobal,
    defaultView: () => messaging?.defaultView()??pageGlobal,
    targetOf: (real) => real === window ? messaging?.defaultView()??pageGlobal : eventTargets.targetOf(real),
    created: (element) => {
      if (isScriptElement(element) && !startedScripts.has(element) && !createdScripts.has(element)) {
        if (element.namespaceURI === HTML_NAMESPACE) forceAsyncScripts.add(element);
        queueUnstartedScript(element);
      }
    },
    // A closing script token fixes the parser-approved text. Generic DOM
    // writes after this point must still undergo normal Trusted Types checks.
    prepareParsedScript(script) {
      if(script.namespaceURI===HTML_NAMESPACE&&!script.hasAttribute("async"))forceAsyncScripts.add(script);
      approvedScriptText.set(script,childScriptText(script));
      queueUnstartedScript(script);
    },
    parserActive:()=>!disposed,
    scriptingEnabled:doc=>doc===document&&!hooks.scriptsBlocked,
    prepareStreamedScript(script) {
      if(disposed||!script.isConnected||script.ownerDocument!==document)return null;
      approvedScriptText.set(script,childScriptText(script));
      return current=>{
        if(!current()||startedScripts.has(script)||!script.isConnected||script.ownerDocument!==document)return;
        if(scriptURLAttribute(script)!==null)return runInsertedScript(script,current);
        const previous=activeInlineStreamScript;
        activeInlineStreamScript=script;
        try{return runInsertedScript(script,current);}
        finally{activeInlineStreamScript=previous;}
      };
    },
    inserted: (nodes, steps) => startInsertedScripts(nodes, steps),
    execCommand: hooks.execCommand,
    queryCommand: hooks.queryCommand,
    copyEnabled: hooks.copyEnabled,
    consumeUserActivation: () => activation.consume(),
    pickInput: (element)=>{ activation.consume(); return hooks.pickInput?.(element); },
    activateLink: (anchor) => hooks.activateLink?.(anchor),
    submitForm: (form, submitter) => {
      modelContext?.submitting(form);
      return hooks.submitForm?.(form, submitter);
    },
    contentWindow: (node) => messaging.contentWindow(node),
    contentDocument: (node) => messaging.contentDocument(node),
    acceptEvent: (event) => !LIFECYCLE_EVENT_TYPES.has(event.type)
      || (event.target !== window && event.target !== document)
      || isScriptDispatchedEvent(event)
      || lifecycleEvents.has(event),
  });
  realm.queueDragTask = fn => hostSetTimeout(()=>{if (!disposed) runTask(fn);},0);
  const eventTargets = eventTargetConstructor(realm,
    (value) => value === pageGlobal || windowTarget(value)===pageGlobal || Boolean(nodeOf(value)),
    (value) => value == null || value === pageGlobal ? window : nodeOf(value));
  const closeWatchers = createCloseWatchers({activation, targets:eventTargets, DOMException,
    event:(type, init)=>new Event(type, init), active:()=>realm.hooks.documentActive(document),
    typeError:message=>new realm.inputValueIntrinsics.TypeError(message)});
  const inputConversionRealm={hooks:{pageGlobal:()=>realm.inputValueIntrinsics}};
  const keyframeEffects=createKeyframeEffectInterface({global:()=>pageGlobal,unwrap:nodeOf,wrap:node=>realm.wrap(node),
    number:value=>bindingNumber(value,inputConversionRealm,'animation timing')});
  const documentTimelines=createDocumentTimelineInterface({global:()=>pageGlobal,now:()=>animationClock.now(),offset:documentStarted,relative:clock.relative,active:()=>!disposed,
    scroll:{document,hooks,unwrap:nodeOf,wrap:node=>realm.wrap(node),typed:()=>typedOM}});
  const animationReady=createAnimationReadyInterface({global:()=>pageGlobal,timeOrigin:documentStarted,numericTime:value=>typedOM.animationTime(value),
    queue:{request:callback=>pendingAnimations.request(callback),cancel:callback=>pendingAnimations.cancel(callback)}});
  const animations=createAnimationInterface({global:()=>pageGlobal,EventTarget:eventTargets.EventTarget,effects:keyframeEffects,timelines:documentTimelines,ready:animationReady,
    start:(animation,target,prepared)=>hooks.animate(target,null,null,animation,(type,times)=>runTask(()=>eventTargets.dispatchTrusted(animation,new AnimationPlaybackEvent(type,times))),prepared)});
  const ScriptAnimation=animations.Animation;
  keyframeEffects.installAnimationPrototype(ScriptAnimation.prototype);
  animationReady.install(ScriptAnimation.prototype);
  for (const type of ['finish', 'cancel', 'remove']) eventTargets.defineHandler(ScriptAnimation.prototype, type);
  const documentBinding = realm.wrap(document);
  const DOMStringMap = function DOMStringMap() { throw new TypeError("Illegal constructor"); };
  realm.datasetPrototype = DOMStringMap.prototype;
  const DOMTokenList = function DOMTokenList() { throw new TypeError('Illegal constructor'); };
  DOMTokenList.prototype=mutableBindingPrototype(INTERFACES.DOMTokenList.prototype,Object.prototype);
  Object.defineProperty(DOMTokenList.prototype,'constructor',{value:DOMTokenList,writable:true,configurable:true});
  realm.tokenListPrototype=DOMTokenList.prototype;
  const validityMembers = {};
  for (const key of ["badInput", "customError", "patternMismatch", "rangeOverflow", "rangeUnderflow", "stepMismatch", "tooLong", "tooShort", "typeMismatch", "valid", "valueMissing"]) {
    Object.defineProperty(validityMembers, key, { get() { return Boolean(this[key]); }, enumerable: true });
  }
  const platformTypeError = message => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  const validity = platformObject("ValidityState", validityMembers, {typeError:platformTypeError});
  realm.wrapValidity = validity.create;
  const NodeInterface = function Node() { throw new TypeError("Illegal constructor"); };
  // Node.prototype inherits EventTarget.prototype (DOM §4.4), as Window.prototype does.
  NodeInterface.prototype = mutableBindingPrototype(INTERFACES.Node.prototype, eventTargets.EventTarget.prototype);
  const WindowInterface = function Window() { throw new TypeError("Illegal constructor"); };
  let messaging;
  // The encoding override is confined to legacy URL consumers. Fetch,
  // WebSocket and URL constructors still use the native UTF-8 parser.
  const parseURL=value=>parseDocumentURL(value,document.baseURI||document.URL,documentEncoding(document));
  let windowNames = windowNamedProperties(document, realm, eventTargets.EventTarget.prototype,
    index => messaging?.proxyFor(hooks.frames?.self.children()[index]));

  // qml handle begin: named-property Proxy stays off the host global prototype chain
  // window[id] lookups are for web pages. QML resolves its ids when the document is
  // compiled, never through the window, and the Proxy that serves those lookups sits in the
  // global prototype chain, where Bun 1.4.5's JavaScriptCore refuses to load any new module:
  // every cached QML component then failed to load and was compiled again, seconds each time.
  if (process.argv.includes("--buninu-qml-host")) windowNames = eventTargets.EventTarget.prototype;
  // qml handle end

  WindowInterface.prototype = Object.create(windowNames);
  Object.defineProperty(WindowInterface.prototype, "constructor", { value: WindowInterface, writable: true, configurable: true });
  Object.defineProperty(WindowInterface, Symbol.hasInstance, { value: (value) => value === pageGlobal || windowTarget(value)===pageGlobal });
  Object.defineProperty(NodeInterface.prototype, "constructor", { value: NodeInterface, writable: true, configurable: true });
  // Node.ELEMENT_NODE, Node.DOCUMENT_POSITION_FOLLOWING, ...
  for (const name of Object.keys(INTERFACES.Node)) {
    if (/^[A-Z_]+$/.test(name)) Object.defineProperty(NodeInterface, name, { value: INTERFACES.Node[name], enumerable: true });
  }
  realm.nodePrototype = NodeInterface.prototype;
  const AttrInterface = function Attr() { throw new TypeError('Illegal constructor'); };
  AttrInterface.prototype = mutableBindingPrototype(INTERFACES.Attr.prototype, NodeInterface.prototype);
  Object.defineProperty(AttrInterface.prototype, 'constructor', {value:AttrInterface,writable:true,configurable:true});
  realm.attrPrototype = AttrInterface.prototype;
  const NamedNodeMapInterface = function NamedNodeMap() { throw new TypeError('Illegal constructor'); };
  NamedNodeMapInterface.prototype = mutableBindingPrototype(INTERFACES.NamedNodeMap.prototype, Object.prototype);
  Object.defineProperty(NamedNodeMapInterface.prototype, 'constructor', {value:NamedNodeMapInterface,writable:true,configurable:true});
  realm.namedNodeMapPrototype = NamedNodeMapInterface.prototype;
  const parentPrototype = mutableBindingPrototype(Object.getPrototypeOf(INTERFACES.Element.prototype), NodeInterface.prototype);
  const elementDocumentCollections={};
  for(const name of ['getElementsByTagName','getElementsByTagNameNS','getElementsByClassName']) {
    elementDocumentCollections[name]=Object.getOwnPropertyDescriptor(parentPrototype,name);
    delete parentPrototype[name];
  }
  // The ParentNode mixin's members (children, querySelector, append, ...) are
  // own properties of Element.prototype, Document.prototype and
  // DocumentFragment.prototype, as WebIDL places them: ShadyDOM saves the
  // native accessors with Object.getOwnPropertyDescriptor on each of them.
  const withParentNodeMembers = (prototype) => {
    for (const key of Reflect.ownKeys(parentPrototype)) {
      if (key !== "constructor" && !Object.hasOwn(prototype, key)) {
        Object.defineProperty(prototype, key, Object.getOwnPropertyDescriptor(parentPrototype, key));
      }
    }
    return prototype;
  };
  const markUnscopables = (prototype, names) => {
    const table = Object.create(null);
    for (const name of names) table[name] = true;
    Object.defineProperty(prototype, Symbol.unscopables, {value: table, configurable: true});
  };
  const ElementInterface = function Element() { throw new TypeError("Illegal constructor"); };
  ElementInterface.prototype = withParentNodeMembers(mutableBindingPrototype(INTERFACES.Element.prototype, parentPrototype));
  Object.defineProperties(ElementInterface.prototype,elementDocumentCollections);
  Object.defineProperty(ElementInterface.prototype, "constructor", { value: ElementInterface, writable: true, configurable: true });
  // ARIAMixin nullable DOMString reflection applies to SVG and HTML alike.
  const ariaProperties = ["role", ...("Atomic AutoComplete BrailleLabel BrailleRoleDescription Busy Checked ColCount ColIndex ColIndexText ColSpan Current Description Disabled Expanded HasPopup Hidden Invalid KeyShortcuts Label Level Live Modal MultiLine MultiSelectable Orientation Placeholder PosInSet Pressed ReadOnly Relevant Required RoleDescription RowCount RowIndex RowIndexText RowSpan Selected SetSize Sort ValueMax ValueMin ValueNow ValueText".split(" ").map(suffix=>"aria"+suffix))];
  for (const key of ariaProperties) {
    const attribute = key==="role" ? key : "aria-"+key.slice(4).toLowerCase();
    Object.defineProperty(ElementInterface.prototype,key,{configurable:true,enumerable:true,
      get(){return this.getAttribute(attribute);},
      set(value){if(value==null)this.removeAttribute(attribute);else this.setAttribute(attribute,value);},
    });
  }
  installElementReflection(ElementInterface.prototype, realm, nodeOf, realmOf);
  // A construct trap avoids JavaScript allocating a throwaway `this` (and
  // reading newTarget.prototype) before HTMLConstructor's registry checks.
  // Construction stacks belong to definitions, so nested, different custom
  // element constructors can never receive one another's existing element.
  function htmlConstructor(target, localNames = null) {
    const illegal = () => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)('Illegal constructor');
    const Interface = new Proxy(target, {
      apply() { throw illegal(); },
      construct(_target, _args, newTarget) {
        const definition = customConstruction.definition(newTarget);
        if (newTarget === Interface || !definition
          || (definition.autonomous ? localNames !== null : !localNames?.includes(definition.localName))) throw illegal();
        let prototype = newTarget.prototype;
        if (prototype === null || typeof prototype !== 'object' && typeof prototype !== 'function') prototype = Interface.prototype;
        const stack = definition.stack;
        const entry = stack[stack.length - 1];
        if (entry?.constructed) throw illegal();
        const wrapper = entry ? entry.wrapper : realm.wrap(new definition.Adapter(allocateCustomElement));
        Object.setPrototypeOf(wrapper, prototype);
        if (entry) entry.constructed = true;
        return wrapper;
      },
    });
    return Interface;
  }
  const HTMLElementInterface = htmlConstructor(function HTMLElement() {});
  // HTMLElement.prototype inherits Element's members rather than copying
  // them, so what a page patches on Element.prototype (custom element
  // polyfills wrap setAttribute, appendChild...) reaches HTML elements; the
  // members HTMLElement itself defines move there.
  HTMLElementInterface.prototype = Object.create(ElementInterface.prototype);
  for (const key of Reflect.ownKeys(ElementInterface.prototype)) {
    if (typeof key !== "string" || !(HTML_ELEMENT_MEMBERS.has(key) || key.startsWith("on"))) continue;
    Object.defineProperty(HTMLElementInterface.prototype, key, Object.getOwnPropertyDescriptor(ElementInterface.prototype, key));
    delete ElementInterface.prototype[key];
  }
  Object.defineProperty(HTMLElementInterface.prototype, "constructor", { value: HTMLElementInterface, writable: true, configurable: true });
  for (const type of ["fullscreenchange", "fullscreenerror"])
    defineEventHandlerProperty(ElementInterface.prototype, type, receiver => {
      const node = nodeOf(receiver);
      if (node?.nodeType !== 1) throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return node;
    }, () => realm);
  Object.defineProperty(HTMLElementInterface.prototype, "accessKey", {
    configurable: true, enumerable: true,
    get() { return this.getAttribute("accesskey") ?? ""; },
    set(value) { this.setAttribute("accesskey", value); },
  });
  const htmlElementReceiver = receiver => {
    const node = nodeOf(receiver);
    if (node?.namespaceURI !== HTML_NAMESPACE)
      throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  };
  Object.defineProperty(HTMLElementInterface.prototype, "accessKeyLabel", {
    configurable:true, enumerable:true,
    get() { return accessKeyLabel(htmlElementReceiver(this), hooks.userAgent()); },
  });
  const setElementAttribute = ElementInterface.prototype.setAttribute;
  const setElementAttributeNS = ElementInterface.prototype.setAttributeNS;
  const removeElementAttribute = ElementInterface.prototype.removeAttribute;
  Object.defineProperty(ElementInterface.prototype, 'elementTiming', {
    configurable:true, enumerable:true,
    get() {
      const node = nodeOf(this);
      if (node?.nodeType !== 1) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node.getAttributeNS(null, 'elementtiming') ?? '';
    },
    set(value) { setElementAttributeNS.call(this, null, 'elementtiming', value); },
  });
  Object.defineProperties(HTMLElementInterface.prototype, {
    containerTiming: {
      configurable:true, enumerable:true,
      get() { return htmlElementReceiver(this).getAttributeNS(null, 'containertiming') ?? ''; },
      set(value) {
        htmlElementReceiver(this);
        setElementAttributeNS.call(this, null, 'containertiming', value);
      },
    },
    containerTimingIgnore: {
      configurable:true, enumerable:true,
      get() { return htmlElementReceiver(this).hasAttributeNS(null, 'containertimingignore'); },
      set(value) {
        htmlElementReceiver(this);
        if (value) setElementAttribute.call(this, 'containertimingignore', '');
        else removeElementAttribute.call(this, 'containertimingignore');
      },
    },
    headingOffset: {
      configurable: true, enumerable: true,
      get() { return headingOffset(htmlElementReceiver(this)); },
      set(value) {
        htmlElementReceiver(this);
        const n = bindingNumber(value, realm, 'headingOffset') >>> 0;
        // ReflectRange clamps the getter only.
        setElementAttribute.call(this, 'headingoffset', n > 0x7fffffff ? '0' : String(n));
      },
    },
    headingReset: {
      configurable: true, enumerable: true,
      get() { return htmlElementReceiver(this).hasAttributeNS(null, 'headingreset'); },
      set(value) {
        htmlElementReceiver(this);
        if (value) setElementAttribute.call(this, 'headingreset', '');
        else removeElementAttribute.call(this, 'headingreset');
      },
    },
  });
  // Both enumerated attributes inherit invalid and missing values. Spellcheck
  // crosses a shadow boundary, whereas translate follows only the element tree.
  for (const [key, yes, no] of [["translate", "yes", "no"], ["spellcheck", "true", "false"]]) {
    const spelling = key === "spellcheck";
    Object.defineProperty(HTMLElementInterface.prototype, key, {
      configurable: true, enumerable: true,
      get() {
        let node = htmlElementReceiver(this);
        while (node) {
          if (spelling || node.namespaceURI === HTML_NAMESPACE) {
            const state = node.getAttributeNS(null, key)?.toLowerCase();
            if (state === "" || state === yes) return true;
            if (state === no) return false;
            if (spelling && node.localName === "input" && node.type === "password") return false;
          }
          node = node.parentElement ?? (spelling ? node.parentNode?.host : null);
        }
        return true;
      },
      set(value) {
        htmlElementReceiver(this);
        setElementAttributeNS.call(this, null, key, value ? yes : no);
      },
    });
  }
  Object.defineProperty(HTMLElementInterface.prototype, "popover", {
    configurable: true, enumerable: true,
    get() {
      const value = htmlElementReceiver(this).getAttribute("popover");
      if (value === null) return null;
      if (!value || /^auto$/i.test(value)) return "auto";
      return /^hint$/i.test(value) ? "hint" : "manual";
    },
    set(value) {
      htmlElementReceiver(this);
      if (value == null) removeElementAttribute.call(this, "popover");
      else setElementAttribute.call(this, "popover", encodingString(value,
        (_name, message) => new realm.inputValueIntrinsics.TypeError(message)));
    },
  });
  function focusTopLayer(node,modal=false) {
    const target=topLayerFocusTarget(node,element=>hooks.computedStyle?.(element,false));
    if (target) focusControl(target);
    else if (modal) document[customElementSymbols.activeElement]?.blur();
  }
  const popovers = installPopovers({document, prototype:HTMLElementInterface.prototype, realm, receiver:htmlElementReceiver, closeWatchers,
    focus:focusTopLayer, restoreFocus:node=>interest.restore(()=>focusControl(node)), hiding:(node,changed)=>interest.hiding(node,changed),
    nodeOf, DOMException,
    fire(node, type, init) {
      const event = realm.unwrapEvent(new uiEvents.ToggleEvent(type, init));
      realm.markTrusted(event);
      return node.dispatchEvent(event);
    },
    enqueue(task) { hostSetTimeout(() => { if (!disposed) runTask(task); }, 0); },
  });
  interest=installInterest({document,popovers,styleOf:node=>hooks.computedStyle(node,false),
    task:callback=>{if(!disposed)runTask(callback);},
    touch:(node,features)=>realm.hooks.touch(node,features),
    fire(target,type,source,cancelable=true){
      const event=realm.unwrapEvent(new uiEvents.InterestEvent(type,{source:realm.wrap(source),cancelable,composed:true}));
      realm.markTrusted(event);
      return target.dispatchEvent(event);
    },
  });
  realm.elementPrototype = HTMLElementInterface.prototype;
  const platformFocus = HTMLElementInterface.prototype.focus;
  function focusControl(node) { Reflect.apply(platformFocus,realm.wrap(node),[]); }
  const disposeLabelFocus = installLabelFocus(document, (control, pointer) => {
    if (isFocusableTarget(control, node => hooks.computedStyle?.(node, false)) || shadowRootFor(control)?.delegatesFocus) {
      if (pointer) hooks.pointerFocus?.();
      Reflect.apply(platformFocus, realm.wrap(control), []);
    }
  }, hooks.pickSelect);
  const internals = createElementInternalsInterface({realm,nodeOf,
    definitionOf:node => customElementStates.get(node),
    shadowRootOf:node => {
      const root = node[customElementSymbols.shadowRoot];
      return root && (customElementStates.get(node)?.availableShadow === root || isInternalsAvailableShadowRoot(root)) ? root : null;
    },
    customStateChanged(node) {
      node[customElementSymbols.clearCache]();
      realm.hooks.touch(node, [':state']);
    },
    focusValidationAnchor(element, anchor) {
      const style = node => hooks.computedStyle?.(node, false);
      const target = isFocusableTarget(anchor, style) ? anchor : isFocusableTarget(element, style) ? element : null;
      // Use the captured platform binding: preserve modal/focus invalidation
      // without invoking an author override of HTMLElement.prototype.focus.
      if (target) Reflect.apply(platformFocus, realm.wrap(target), []);
    },
  });
  Object.defineProperty(HTMLElementInterface.prototype, 'attachInternals', {
    value:internals.attachInternals,writable:true,configurable:true,enumerable:true,
  });
  // HTMLDivElement.prototype, HTMLSlotElement.prototype, ...: each HTML
  // element's wrapper inherits its interface's prototype, so what a page adds
  // there (ShadyDOM patches HTMLSlotElement.prototype) reaches its elements.
  const elementInterfacePrototypes = new Map();
  const tagPrototypes = new Map();
  for (const tag of PLAIN_HTML_ELEMENTS) tagPrototypes.set(tag, HTMLElementInterface.prototype);
  const mediaStreams = createMediaStreamInterface({window, realm, eventTargets, DOMException, captureImage:hooks.captureImage, captureSound:hooks.captureSound,
    overconstrained:key => new OverconstrainedError(key, "Capture source cannot satisfy this constraint")});
  const mediaPrototype = Object.create(HTMLElementInterface.prototype);
  elementInterfacePrototypes.set("HTMLMediaElement", mediaPrototype);
  for (const [name, tags] of Object.entries(ELEMENT_INTERFACES)) {
    if (name === "HTMLMediaElement") continue;
    const prototype = Object.create(tags.every((tag) => ELEMENT_INTERFACES.HTMLMediaElement.includes(tag))
      ? mediaPrototype : HTMLElementInterface.prototype);
    elementInterfacePrototypes.set(name, prototype);
    for (const tag of tags) tagPrototypes.set(tag, prototype);
  }
  for (const [key, names] of Object.entries(INTERFACE_MEMBERS)) {
    const descriptor = Object.getOwnPropertyDescriptor(ElementInterface.prototype, key);
    if (!descriptor) continue;
    for (const name of names) {
      const prototype = elementInterfacePrototypes.get(name);
      // HTMLMediaElement's members reach audio and video through it.
      if (prototype && !Object.hasOwn(prototype, key)) Object.defineProperty(prototype, key, descriptor);
    }
    delete ElementInterface.prototype[key];
  }
  const unknownPrototype = Object.create(HTMLElementInterface.prototype);
  elementInterfacePrototypes.set("HTMLUnknownElement", unknownPrototype);
  // MathMLElement (MathML Core §2.1.2) is an Element with ElementCSSInlineStyle (style),
  // HTMLOrSVGElement (dataset, nonce, autofocus, tabIndex, focus, blur) and the event handlers,
  // as HTMLElement and SVGElement are: MathJax, for one, edits a token's inline style.
  const HTML_OR_SVG_MEMBERS = new Set(["style", "dataset", "nonce", "autofocus", "tabIndex", "focus", "blur"]);
  const svgPrototype = Object.create(ElementInterface.prototype);
  for (const key of ["ownerSVGElement", "viewportElement"]) {
    Object.defineProperty(svgPrototype, key, {
      configurable: true, enumerable: true,
      get() {
        const node = nodeOf(this);
        if (node?.namespaceURI !== SVG_NAMESPACE) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        for (let parent = node.parentNode; parent; parent = parent.parentNode ?? (parent.nodeType === 11 ? parent.host : null)) {
          if (parent.namespaceURI !== SVG_NAMESPACE) continue;
          if (parent.localName === "svg" || (key === "viewportElement" && (parent.localName === "image" || parent.localName === "symbol")))
            return realm.wrap(parent);
        }
        return null;
      },
    });
  }
  const svgTags = new Map();
  const mathmlPrototype = Object.create(ElementInterface.prototype);
  const mathAnchorPrototype = Object.create(mathmlPrototype);
  installMathAnchor(mathAnchorPrototype,nodeOf,setElementAttribute,platformTypeError);
  elementInterfacePrototypes.set('MathMLAnchorElement',mathAnchorPrototype);
  for (const key of Reflect.ownKeys(HTMLElementInterface.prototype)) {
    if (typeof key !== "string" || !(HTML_OR_SVG_MEMBERS.has(key) || key.startsWith("on"))) continue;
    Object.defineProperty(svgPrototype, key, Object.getOwnPropertyDescriptor(HTMLElementInterface.prototype, key));
    Object.defineProperty(mathmlPrototype, key, Object.getOwnPropertyDescriptor(HTMLElementInterface.prototype, key));
  }
  for (const [prototype, namespace] of [[HTMLElementInterface.prototype, HTML_NAMESPACE],
    [svgPrototype, SVG_NAMESPACE], [mathmlPrototype, MATHML_NAMESPACE]]) {
    const receiver = value => {
      const node = nodeOf(value);
      if (node?.nodeType !== 1 || node.namespaceURI !== namespace)
        throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node;
    };
    installFocusGroupAttributes(prototype,receiver,realm);
    Object.defineProperties(prototype,{
      tabIndex:{
        configurable:true,enumerable:true,
        get(){return tabIndexOf(receiver(this));},
        set(value){
          receiver(this);
          setElementAttribute.call(this,'tabindex',String(bindingNumber(value,realm,'tabIndex')|0));
        },
      },
      autofocus:{
        configurable:true,enumerable:true,
        get(){return receiver(this).hasAttributeNS(null,'autofocus');},
        set(value){
          receiver(this);
          if(value)setElementAttribute.call(this,'autofocus','');
          else removeElementAttribute.call(this,'autofocus');
        },
      },
    });
    Object.defineProperty(prototype, "nonce", Object.getOwnPropertyDescriptor({
      get nonce() { return elementNonce(receiver(this)); },
      set nonce(value) {
        setElementNonce(receiver(this), encodingString(value, (_, message) => new realm.inputValueIntrinsics.TypeError(message)));
      },
    }, "nonce"));
  }
  const isUnknownElement = node => node.namespaceURI === HTML_NAMESPACE
    && !tagPrototypes.has(node.localName) && !node.localName.includes("-");
  realm.elementPrototypeOf = (node) => {
    if (node.namespaceURI !== HTML_NAMESPACE) return node.namespaceURI === 'http://www.w3.org/2000/svg'
      ? svgTags.get(node.localName) ?? svgPrototype
      : node.namespaceURI === MATHML_NAMESPACE ? (node.localName==='a'?mathAnchorPrototype:mathmlPrototype) : ElementInterface.prototype;
    const name = node.localName;
    return tagPrototypes.get(name) ?? (name.includes("-") ? HTMLElementInterface.prototype : unknownPrototype);
  };
  function htmlInterfaceReceiver(self, tags) {
    const node = nodeOf(self);
    if (node?.namespaceURI !== HTML_NAMESPACE || !tags.includes(node.localName))
      throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  }
  for (const [name, attributes] of Object.entries(REFLECTED_ATTRIBUTES)) {
    const prototype = elementInterfacePrototypes.get(name);
    const tags = ELEMENT_INTERFACES[name];
    for (const [key, [attribute, type]] of Object.entries(attributes)) {
      const read = (element) => {
        const value = htmlInterfaceReceiver(element, tags).getAttributeNS(null, attribute);
        if (type === "priority") return fetchPriority(value);
        if (type === "destination") return value && /^(script|style|image|track|font|fetch)$/i.test(value) ? value.toLowerCase() : "";
        if (type === "string" || type === "legacyColor") return value ?? "";
        const digits = /^[\t\n\f\r ]*\+?([0-9]+)/.exec(value ?? "");
        const number = digits ? Number(digits[1]) : 0;
        if (type === "columnSpan") return Math.max(1, Math.min(1000, number));
        return number <= 2147483647 ? number : 0;
      };
      Object.defineProperty(prototype, key, {
        configurable: true,
        enumerable: true,
        get: Object.getOwnPropertyDescriptor({ get [key]() { return read(this); } }, key).get,
        set: Object.getOwnPropertyDescriptor({ set [key](value) {
          htmlInterfaceReceiver(this, tags);
          if (type === "legacyColor" && value === null) value = "";
          if (type === "unsigned" || type === "columnSpan") {
            const number = bindingNumber(value, realm, key) >>> 0;
            value = number <= 2147483647 ? number : type === "columnSpan" ? 1 : 0;
          }
          setElementAttributeNS.call(this, null, attribute, encodingString(value,
            (_name, message) => new realm.inputValueIntrinsics.TypeError(message)));
        } }, key).set,
      });
    }
  }
  // Interface-specific attributes Happy DOM implements (HTMLImageElement's
  // complete, naturalWidth, useMap, decoding...): each interface prototype
  // gets an accessor reading and writing the node. Only attributes whose
  // values are primitives are exposed this way; an engine object never
  // reaches the page through them.
  const dialogPrototype=elementInterfacePrototypes.get('HTMLDialogElement');
  const dialogFocus=new WeakMap();
  const closingDialogs=new WeakSet();
  function dialogToggle(node,open,source=null) {
    return popovers.fire(node,'beforetoggle',{oldState:open?'closed':'open',newState:open?'open':'closed',cancelable:open,source});
  }
  function dialogClosedBy(node) {
    const value=node.getAttribute('closedby')?.toLowerCase();
    if (value==='any' || value==='none' || value==='closerequest') return value;
    return modalDialogs(node.ownerDocument).includes(node)?'closerequest':'none';
  }
  Object.defineProperty(dialogPrototype,'closedBy',{enumerable:true,configurable:true,
    get(){return dialogClosedBy(nodeOf(this));},
    set(value){this.setAttribute('closedby',value);},
  });
  const dialogActions={
    present:node=>node.open && node.isConnected && node.ownerDocument===document,
    enabled:node=>dialogClosedBy(node)!=='none',
    cancel(node,cancelable) {
      const event=new window.Event('cancel',{cancelable});
      realm.markTrusted(event);
      return node.dispatchEvent(event);
    },
    close(node,request){closeDialog(node,request?.value,request?.source)},
  };
  const disposeDialogs=observeDialogs(document,(node,open)=>{
    if(open)closeWatchers.watch(node,dialogActions);
    else {
      closeWatchers.unwatch(node);
      dialogFocus.delete(node);
    }
  });
  function showModalDialog(node,source=null){
    if(!node.isConnected || !realm.hooks.documentActive(node.ownerDocument) || isPopoverOpen(node)
        || (node.open && !modalDialogs(node.ownerDocument).includes(node)))
      throw new DOMException('Dialog cannot be shown modally','InvalidStateError');
    if(node.open)return;
    if(!dialogToggle(node,true,source) || node.open || !node.isConnected || isPopoverOpen(node))return;
    dialogFocus.set(node,node.ownerDocument[customElementSymbols.activeElement]);
    node.showModal();
    pushModal(node);
    realm.hooks.touch(node,[],'childList');
    popovers.queueToggle(node,true,source);
    popovers.hideForDialog(node);
    focusTopLayer(node,true);
    autofocus.complete();
  }
  function closeDialog(node,value,source=null){
    if(!node.open || closingDialogs.has(node))return;
    closingDialogs.add(node);
    try { dialogToggle(node,false,source); } finally { closingDialogs.delete(node); }
    if(!node.open)return;
    const wasModal=modalDialogs(node.ownerDocument).includes(node);
    const previous=dialogFocus.get(node);
    dialogFocus.delete(node);
    if(value!==undefined)node.returnValue=''+value;
    closeWatchers.unwatch(node);
    popModal(node);
    node.removeAttribute('open');
    realm.hooks.touch(node,[],'childList');
    popovers.queueToggle(node,false,source);
    const active=node.ownerDocument[customElementSymbols.activeElement];
    if(wasModal || composedContains(node,active)) {
      if(previous?.isConnected)focusControl(previous);
      else active?.blur();
    }
    hostSetTimeout(()=>{if(!disposed)runTask(()=>{
      const event=new window.Event('close');
      realm.markTrusted(event);
      node.dispatchEvent(event);
    });},0);
  }
  function requestDialogClose(node,value,source=null){
    if(!node.open || !node.isConnected)return;
    if(!closeWatchers.watching(node))closeWatchers.watch(node,dialogActions);
    closeWatchers.request(node,{value,source});
  }
  for(const [name,method] of Object.entries({
    showModal(){showModalDialog(nodeOf(this))},
    show(){
      const node=nodeOf(this);
      if(node.open && modalDialogs(node.ownerDocument).includes(node))
        throw new DOMException('Dialog is already modal','InvalidStateError');
      if(node.open)return;
      if(!dialogToggle(node,true) || node.open)return;
      dialogFocus.set(node,node.ownerDocument[customElementSymbols.activeElement]);
      node.show();
      realm.hooks.touch(node,[],'attributes');
      popovers.queueToggle(node,true);
      popovers.hideForDialog(node);
      focusTopLayer(node);
      if(node.isConnected)autofocus.complete();
    },
    close(value=undefined){closeDialog(nodeOf(this),value)},
    requestClose(value=undefined){requestDialogClose(nodeOf(this),value)},
  }))Object.defineProperty(dialogPrototype,name,{value:method,enumerable:true,configurable:true,writable:true});
  const menuItems = installMenuItems(document, popovers, (node,features) => realm.hooks.touch(node,features),
    node => hooks.computedStyle(node,false));
  for (const [name,tag] of [['HTMLButtonElement','button'],['HTMLMenuItemElement','menuitem']])
    Object.defineProperty(elementInterfacePrototypes.get(name),'command',{
      enumerable:true,configurable:true,
      get(){return buttonCommand(htmlInterfaceReceiver(this,[tag]))},
      set(value){
        htmlInterfaceReceiver(this,[tag]);
        setElementAttribute.call(this,'command',value);
      },
    });
  for (const [name,tag] of [['HTMLMenuItemCheckboxElement','menuitemcheckbox'],['HTMLMenuItemRadioElement','menuitemradio']])
    Object.defineProperty(elementInterfacePrototypes.get(name),'checked',{
      enumerable:true,configurable:true,
      get(){return menuItemChecked(htmlInterfaceReceiver(this,[tag]));},
      set(value){setMenuItemChecked(htmlInterfaceReceiver(this,[tag]), Boolean(value));},
    });
  const detailsToggles=new WeakMap();
  const queueDetails=(node,open,source,previous)=>
    popovers.queueToggle(node,open,source,detailsToggles,previous);
  const disposeDetails=observeDetailsChanges(document,queueDetails,true);
  const disposeCommands=installButtonCommands(document,(button,target,command)=>{
    if(disposed||!realm.hooks.documentActive(document))return;
    const source=realm.wrap(button);
    const event=realm.unwrapEvent(new uiEvents.CommandEvent('command',{command,source,cancelable:true,composed:true}));
    realm.markTrusted(event);
    if(!target.dispatchEvent(event)||!target.isConnected||target.ownerDocument!==document||
        command.startsWith('--')||disposed||!realm.hooks.documentActive(document))return;
    if(target.localName==='details'&&command==='toggle')return toggleDisclosure(target,source);
    if(command.endsWith('-popover'))return popovers.invoke(target,button,command.slice(0,-8));
    if(isPopoverOpen(target))return;
    if(command==='show-modal'){
      if(!target.open)showModalDialog(target,source);
    }else if(target.open){
      const value=button.getAttributeNS(null,'value')??undefined;
      if(command==='close')closeDialog(target,value,source);
      else if(command==='request-close')requestDialogClose(target,value,source);
    }
  });

  for(const [prototype,name,attribute,keywords,fallback] of [
    [HTMLElementInterface.prototype,'inputMode','inputmode',['none','text','tel','url','email','numeric','decimal','search'],''],
    [HTMLElementInterface.prototype,'enterKeyHint','enterkeyhint',['enter','done','go','next','previous','search','send'],''],
    [elementInterfacePrototypes.get('HTMLImageElement'),'loading','loading',['lazy','eager'],'eager'],
    [mediaPrototype,'loading','loading',['lazy','eager'],'eager'],
    [elementInterfacePrototypes.get('HTMLIFrameElement'),'loading','loading',['lazy','eager'],'eager'],
  ])Object.defineProperty(prototype,name,{configurable:true,enumerable:true,
    get(){const value=this.getAttribute(attribute)?.toLowerCase();return keywords.includes(value)?value:fallback;},
    set(value){this.setAttribute(attribute,value);},
  });
  for (const [prototype, name, tag] of [
    [elementInterfacePrototypes.get('HTMLIFrameElement'), 'allowFullscreen', 'iframe'],
    [elementInterfacePrototypes.get('HTMLInputElement'), 'switch', 'input'],
    [elementInterfacePrototypes.get('HTMLIFrameElement'), 'credentialless', 'iframe'],
    [elementInterfacePrototypes.get('HTMLOListElement'), 'reversed', 'ol'],
    [elementInterfacePrototypes.get('HTMLImageElement'), 'isMap', 'img'],
    [elementInterfacePrototypes.get('HTMLFormElement'), 'noValidate', 'form'],
    [elementInterfacePrototypes.get('HTMLVideoElement'), 'playsInline', 'video'],
    [elementInterfacePrototypes.get('HTMLVideoElement'), 'disablePictureInPicture', 'video'],
    [elementInterfacePrototypes.get('HTMLScriptElement'), 'noModule', 'script'],
    [elementInterfacePrototypes.get('HTMLScriptElement'), 'defer', 'script'],
    [elementInterfacePrototypes.get('HTMLScriptElement'), 'async', 'script'],
    [elementInterfacePrototypes.get('HTMLLinkElement'), 'disabled', 'link'],
    [elementInterfacePrototypes.get('HTMLMenuItemElement'), 'disabled', 'menuitem'],
    [elementInterfacePrototypes.get('HTMLMenuItemCheckboxElement'), 'disabled', 'menuitemcheckbox'],
    [elementInterfacePrototypes.get('HTMLMenuItemRadioElement'), 'disabled', 'menuitemradio'],
    [elementInterfacePrototypes.get('HTMLMenuItemCheckboxElement'), 'defaultChecked', 'menuitemcheckbox'],
    [elementInterfacePrototypes.get('HTMLMenuItemRadioElement'), 'defaultChecked', 'menuitemradio'],
  ]) {
    const attribute = name.toLowerCase();
    const receiver = self => {
      const node = nodeOf(self);
      if (node?.namespaceURI !== HTML_NAMESPACE || (tag && node.localName !== tag))
        throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return node;
    };
    Object.defineProperty(prototype, name, {
      configurable: true, enumerable: true,
      get() {
        const node = receiver(this);
        return (name === 'async' && forceAsyncScripts.has(node)) || node.hasAttribute(attribute);
      },
      set(value) {
        const node = receiver(this);
        if (name === 'async') forceAsyncScripts.delete(node);
        if (value) setElementAttribute.call(this, attribute, '');
        else removeElementAttribute.call(this, attribute);
      },
    });
  }
  Object.defineProperty(elementInterfacePrototypes.get('HTMLInputElement'),'list',{configurable:true,enumerable:true,
    get(){
      const input=nodeOf(this),id=input.getAttribute('list');
      const root = input.getRootNode();
      // The root of an ordinary disconnected tree can itself be an Element.
      const target = id && (root.nodeType === 1 && root.getAttributeNS(null, 'id') === id
        ? root : elementById(root, id));
      const list=resolveReference(target);
      return list?.namespaceURI===HTML_NAMESPACE && list.localName==='datalist' ? realm.wrap(target) : null;
    },
  });
  Object.defineProperty(elementInterfacePrototypes.get('HTMLMapElement'), 'areas', {
    configurable: true, enumerable: true,
    get() {
      const node = nodeOf(this);
      if (node?.localName !== 'map' || node.namespaceURI !== HTML_NAMESPACE)
        throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return realm.live(node.areas);
    },
  });
  for (const [name, tag] of [['HTMLButtonElement','button'], ['HTMLInputElement','input'], ['HTMLSelectElement','select'],
    ['HTMLAnchorElement','a'], ['HTMLAreaElement','area'], ['HTMLMenuItemElement','menuitem'],
    ['HTMLMenuItemCheckboxElement','menuitemcheckbox'], ['HTMLMenuItemRadioElement','menuitemradio']])
    installElementReflection(elementInterfacePrototypes.get(name), realm, nodeOf, realmOf, tag);
  for (const name of URL_ELEMENTS) {
    const tag = ELEMENT_INTERFACES[name][0];
    Object.defineProperty(elementInterfacePrototypes.get(name), 'toString', {
      configurable: true, enumerable: true, writable: true,
      value: function toString() {
        const node = nodeOf(this);
        if (node?.namespaceURI !== HTML_NAMESPACE || node.localName !== tag)
          throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
        return node.toString();
      },
    });
  }
  installReflectedTokenLists(elementInterfacePrototypes,realm);
  for(const [name,methods] of [
    ['HTMLTableElement',['insertRow','deleteRow','createTBody','createTHead','deleteTHead','createTFoot','deleteTFoot','createCaption','deleteCaption']],
    ['HTMLTableSectionElement',['insertRow','deleteRow']],
    ['HTMLTableRowElement',['insertCell','deleteCell']],
  ]) {
    const proto=elementInterfacePrototypes.get(name);
    for(const method of methods) {
      const fn={ [method](...args){
        const node=nodeOf(this);
        if (!node || !(node instanceof window[name])) throw new TypeError('Illegal invocation');
        const result=args.length ? node[method](Number(args[0])|0) : node[method]();
        realm.hooks.touch(node,[],'childList');
        return result ? realm.wrap(result) : undefined;
      }}[method];
      Object.defineProperty(fn,'length',{value:['deleteRow','deleteCell'].includes(method)?1:0});
      Object.defineProperty(proto,method,{value:fn,writable:true,configurable:true,enumerable:true});
    }
  }
  for (const key of ["tHead", "tFoot"]) {
    const tag = key.toLowerCase();
    const section = table => {
      for (let child = table.firstElementChild; child; child = child.nextElementSibling)
        if (child.namespaceURI === HTML_NAMESPACE && child.localName === tag) return child;
      return null;
    };
    Object.defineProperty(elementInterfacePrototypes.get("HTMLTableElement"), key, {
      configurable:true, enumerable:true,
      get() { return realm.wrap(section(htmlInterfaceReceiver(this, ELEMENT_INTERFACES.HTMLTableElement))); },
      set(value) {
        const table = htmlInterfaceReceiver(this, ELEMENT_INTERFACES.HTMLTableElement);
        const next = value == null ? null : htmlInterfaceReceiver(value, ELEMENT_INTERFACES.HTMLTableSectionElement);
        if (next && next.localName !== tag)
          throw new DOMException("Incorrect table section", "HierarchyRequestError");
        withCustomElementReactions(() => {
          section(table)?.remove();
          if (next) {
            let before = null;
            if (key === "tHead") {
              before = table.firstElementChild;
              while (before?.namespaceURI === HTML_NAMESPACE &&
                (before.localName === "caption" || before.localName === "colgroup")) before = before.nextElementSibling;
            }
            table.insertBefore(next, before);
          }
          realm.hooks.touch(table, [], "childList");
        });
      },
    });
  }
  Object.defineProperty(elementInterfacePrototypes.get('HTMLTableElement'),'caption',{configurable:true,enumerable:true,
    get(){return realm.wrap(nodeOf(this).caption);},
    set(value){
      const caption=nodeOf(value);
      if(value!=null && caption?.tagName!=='CAPTION')throw new TypeError('Expected a table caption');
      nodeOf(this).caption=caption??null;
      realm.hooks.touch(nodeOf(this),[],'childList');
    },
  });
  installInputValueAccessors(elementInterfacePrototypes.get('HTMLInputElement'), realm);
  installLabelAccessors(elementInterfacePrototypes, realm);
  installFormAccessors(elementInterfacePrototypes, realm);
  installTextControlValueAccessors(elementInterfacePrototypes, realm);
  installTextSelectionAccessors(elementInterfacePrototypes, realm);
  installOptionValueAccessors(elementInterfacePrototypes.get('HTMLOptionElement'), realm);
  installSelectSizeAccessor(elementInterfacePrototypes.get('HTMLSelectElement'), realm);
  Object.defineProperty(elementInterfacePrototypes.get('HTMLSelectElement'),'showPicker',{
    configurable:true,enumerable:true,writable:true,
    value:{showPicker() {
      const node = htmlInterfaceReceiver(this,['select']);
      if (actuallyDisabled(node)) throw new DOMException('The select is disabled','InvalidStateError');
      const self = hooks.frames?.self;
      if (self && self !== self.top() && (self.origin() === 'null' || self.origin() !== self.top().origin()))
        throw new DOMException('Picker blocked in a cross-origin frame','SecurityError');
      if (!activation.isActive) throw new DOMException('showPicker requires transient user activation','NotAllowedError');
      if (!hooks.boundsOf(node)) throw new DOMException('The select is not being rendered','NotSupportedError');
      activation.consume();
      hooks.pickSelect?.(node);
    }}.showPicker,
  });
  const mediaReceiver = value => {
    const node = nodeOf(value);
    if (node?.namespaceURI !== HTML_NAMESPACE || !["audio", "video"].includes(node.localName))
      throw new (pageGlobal?.TypeError ?? TypeError)("Illegal invocation");
    return node;
  };
  Object.defineProperty(mediaPrototype, "captureStream", {
    configurable:true, enumerable:true, writable:true,
    value: {captureStream() {
      const node = mediaReceiver(this), state = hooks.mediaState?.(node);
      return mediaStreams.capture(node, state?.captureAudio, state?.captureVideo);
    }}.captureStream,
  });
  function queueCaptureEvent(target, type, track) {
    hostSetTimeout(() => {
      if (!disposed) runTask(() => eventTargets.dispatchTrusted(target, track
        ? new uiEvents.MediaStreamTrackEvent(type, {track}) : new Event(type)));
    }, 0);
  }
  const remoteByElement = new WeakMap(), remoteOwners = new WeakMap();
  const remoteOwner = self => {
    const node = remoteOwners.get(self);
    if (!node) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  };
  const requireRemoteEnabled = node => {
    if (node.hasAttribute("disableremoteplayback"))
      throw new DOMException("Remote playback is disabled on this element", "InvalidStateError");
  };
  const remoteKey = Symbol(), availabilityWatches = new WeakMap();
  let nextAvailabilityId = 1;
  class RemotePlayback extends eventTargets.EventTarget {
    constructor(key = undefined) {
      if (key !== remoteKey) throw new realm.inputValueIntrinsics.TypeError("Illegal constructor");
      super();
    }
    get state() { return remoteOwner(this).remote.state; }
    async watchAvailability(callback) {
      const node = remoteOwner(this);
      if (typeof callback !== "function") throw new realm.inputValueIntrinsics.TypeError("Expected a callback");
      requireRemoteEnabled(node);
      const watches = availabilityWatches.get(this);
      const id = nextAvailabilityId++;
      watches.add(id);
      // The headless backend has an empty output-device list.
      hostSetTimeout(() => {
        if (!disposed && watches.has(id) && !node.hasAttribute("disableremoteplayback"))
          runTask(() => callback(false));
      }, 0);
      return id;
    }
    async cancelWatchAvailability(id = undefined) {
      const node = remoteOwner(this);
      if (id !== undefined) id = bindingNumber(id, realm, "callback ID") | 0;
      requireRemoteEnabled(node);
      const watches = availabilityWatches.get(this);
      if (id === undefined) watches.clear();
      else if (!watches.delete(id)) throw new DOMException("Unknown availability callback", "NotFoundError");
    }
    async prompt() {
      requireRemoteEnabled(remoteOwner(this));
      if (!activation.isActive) throw new DOMException("User activation required", "InvalidAccessError");
      throw new DOMException("No remote playback device is available", "NotFoundError");
    }
  }
  Object.defineProperty(RemotePlayback.prototype, Symbol.toStringTag, {value:"RemotePlayback", configurable:true});
  for (const name of ["state", "watchAvailability", "cancelWatchAvailability", "prompt"])
    Object.defineProperty(RemotePlayback.prototype, name, {enumerable:true});
  for (const type of ["connecting", "connect", "disconnect"])
    eventTargets.defineHandler(RemotePlayback.prototype, type, remoteOwner);
  Object.defineProperty(mediaPrototype, "remote", {
    configurable: true, enumerable: true,
    get() {
      const node = mediaReceiver(this);
      let remote = remoteByElement.get(node);
      if (!remote) {
        remote = new RemotePlayback(remoteKey);
        remoteOwners.set(remote, node);
        availabilityWatches.set(remote, new Set());
        remoteByElement.set(node, remote);
      }
      return remote;
    },
  });
  for (const [property, attribute] of [
    ["disableRemotePlayback", "disableremoteplayback"],
    ["defaultMuted", "muted"],
  ]) {
    Object.defineProperty(mediaPrototype, property, {
      configurable: true, enumerable: true,
      get() { return mediaReceiver(this).hasAttribute(attribute); },
      set(value) {
        mediaReceiver(this);
        if (value) setElementAttribute.call(this, attribute, "");
        else removeElementAttribute.call(this, attribute);
      },
    });
  }
  Object.defineProperty(mediaPrototype, "preservesPitch", {
    configurable: true, enumerable: true,
    get() { return mediaReceiver(this).preservesPitch; },
    set(value) { mediaReceiver(this).preservesPitch = Boolean(value); },
  });
  const mediaChangeQueues = new WeakMap();
  function queueMediaChange(node, type) {
    let current = mediaChangeQueues.get(node);
    if (!current) mediaChangeQueues.set(node, current = {});
    hostSetTimeout(() => {
      if (!disposed && mediaChangeQueues.get(node) === current) runTask(() => node.dispatchEvent(new window.Event(type)));
    }, 0);
  }
  for (const property of ["playbackRate", "defaultPlaybackRate"]) {
    Object.defineProperty(mediaPrototype, property, {
      configurable: true, enumerable: true,
      get() { return mediaReceiver(this)[property]; },
      set(value) {
        const node = mediaReceiver(this);
        const rate = bindingNumber(value, realm, property);
        if (!Number.isFinite(rate)) throw new realm.inputValueIntrinsics.TypeError(property + " must be finite");
        if (rate === node[property]) return;
        node[property] = rate;
        queueMediaChange(node, "ratechange");
      },
    });
  }
  Object.defineProperty(mediaPrototype, "volume", {
    configurable: true, enumerable: true,
    get() { return mediaReceiver(this).volume; },
    set(value) {
      const node = mediaReceiver(this);
      const volume = bindingNumber(value, realm, "media volume");
      if (!Number.isFinite(volume)) throw new realm.inputValueIntrinsics.TypeError("Volume must be finite");
      if (volume < 0 || volume > 1) throw new DOMException("Volume must be between zero and one", "IndexSizeError");
      if (volume === node.volume) return;
      node.volume = volume;
      queueMediaChange(node, "volumechange");
    },
  });
  Object.defineProperty(mediaPrototype, "muted", {
    configurable: true, enumerable: true,
    get() {
      const node = mediaReceiver(this);
      return mediaElementMuted(node);
    },
    set(value) {
      const node = mediaReceiver(this);
      const previous = mediaElementMuted(node);
      const muted = Boolean(value);
      playbackMuted.set(node, muted);
      if (previous !== muted) queueMediaChange(node, "volumechange");
    },
  });
  Object.defineProperty(mediaPrototype, "canPlayType", {
    configurable: true, enumerable: true, writable: true,
    value: { canPlayType(type) {
      mediaReceiver(this);
      if (!arguments.length) throw new pageGlobal.TypeError("canPlayType requires a MIME type");
      const mime = encodingString(type, (_name, message) => new pageGlobal.TypeError(message));
      return mediaFileTypeSupported(mime) ? "maybe" : "";
    } }.canPlayType,
  });
  Object.defineProperty(mediaPrototype, "currentSrc", {
    configurable: true, enumerable: true,
    get() { const node = mediaReceiver(this); return hooks.mediaCurrentSrc?.(node) ?? ""; },
  });
  for (const key of ["controls", "autoplay", "loop", "preload"]) {
    Object.defineProperty(mediaPrototype, key, {
      configurable: true, enumerable: true,
      get() {
        const node = mediaReceiver(this);
        if (key !== "preload") return node.hasAttribute(key);
        const keyword = node.getAttribute(key)?.toLowerCase();
        return keyword === "none" || keyword === "metadata" ? keyword : "auto";
      },
      set(value) {
        mediaReceiver(this);
        if (key === "preload") setElementAttribute.call(this, key, value);
        else if (value) setElementAttribute.call(this, key, "");
        else removeElementAttribute.call(this, key);
      },
    });
  }
  function installCrossOrigin(prototype, namespace, tags) {
    const receiver = self => {
      const node = nodeOf(self);
      if (node?.namespaceURI !== namespace || !tags.includes(node.localName))
        throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node;
    };
    Object.defineProperty(prototype, "crossOrigin", {
      configurable: true, enumerable: true,
      get() {
        const value = receiver(this).getAttribute("crossorigin");
        if (value === null) return null;
        return value.toLowerCase() === "use-credentials" ? "use-credentials" : "anonymous";
      },
      set(value) {
        receiver(this);
        if (value == null) removeElementAttribute.call(this, "crossorigin");
        else setElementAttribute.call(this, "crossorigin", encodingString(value,
          (_name, message) => new realm.inputValueIntrinsics.TypeError(message)));
      },
    });
  }
  for (const name of ["HTMLMediaElement", "HTMLImageElement", "HTMLLinkElement", "HTMLScriptElement"])
    installCrossOrigin(elementInterfacePrototypes.get(name), HTML_NAMESPACE, ELEMENT_INTERFACES[name]);
  for (const name of ["HTMLAnchorElement", "HTMLAreaElement", "HTMLIFrameElement", "HTMLImageElement", "HTMLLinkElement", "HTMLScriptElement"]) {
    const prototype = elementInterfacePrototypes.get(name);
    if (!prototype) continue;
    const tags = ELEMENT_INTERFACES[name];
    Object.defineProperty(prototype, "referrerPolicy", {
      configurable:true, enumerable:true,
      get() { return referrerPolicy(htmlInterfaceReceiver(this, tags).getAttribute("referrerpolicy")); },
      set(value) {
        htmlInterfaceReceiver(this, tags);
        setElementAttribute.call(this, "referrerpolicy", value);
      },
    });
  }
  const interfaceOrder = Object.entries(ELEMENT_INTERFACES).sort(([a], [b]) => (b === "HTMLMediaElement") - (a === "HTMLMediaElement"));
  for (const [name, tags] of interfaceOrder) {
    const prototype = elementInterfacePrototypes.get(name);
    const EngineInterface = window[name];
    if (!prototype || typeof EngineInterface !== "function" || !tags.length) continue;
    let sample;
    let sampleWrapper;
    try {
      sample = document.createElement(tags[0]);
      sampleWrapper = Object.setPrototypeOf(realm.wrap(sample), prototype);
    } catch {
      continue;
    }
    const stop = window.HTMLElement?.prototype;
    for (let engine = EngineInterface.prototype; engine && engine !== stop; engine = Object.getPrototypeOf(engine)) {
      for (const key of Object.getOwnPropertyNames(engine)) {
        if (key === "constructor" || /^on/.test(key) || Object.hasOwn(prototype, key)) continue;
        // Output routing is installed explicitly below, with secure-context gating.
        if (key === "sinkId" && ["HTMLMediaElement", "HTMLAudioElement", "HTMLVideoElement"].includes(name)) continue;
        const descriptor = Object.getOwnPropertyDescriptor(engine, key);
        if (!descriptor?.get) continue;
        let value;
        try {
          value = descriptor.get.call(sample);
        } catch {
          continue;
        }
        // null is only a value of nullable string attributes; elsewhere it stands for an object.
        if (value === null ? !NULLABLE_STRING_ATTRIBUTES.has(key) : !["string", "number", "boolean"].includes(typeof value)) continue;
        // The bindings' own members (contentWindow, value, ...) stay, unless
        // they are another element's and read undefined here (img.name).
        if (key in prototype) {
          let own;
          try {
            own = Reflect.get(prototype, key, sampleWrapper);
          } catch {
            continue;
          }
          if (own !== undefined) continue;
        }
        const { get, set } = descriptor;
        const booleanValue = typeof value === "boolean";
        Object.defineProperty(prototype, key, {
          configurable: true,
          enumerable: true,
          get: Object.getOwnPropertyDescriptor({ get [key]() {
            const result = get.call(htmlInterfaceReceiver(this, tags));
            return result === null || ["string", "number", "boolean"].includes(typeof result) ? result : null;
          } }, key).get,
          set: set ? Object.getOwnPropertyDescriptor({ set [key](next) {
            const node = htmlInterfaceReceiver(this, tags);
            if(name==='HTMLIFrameElement'&&key==='srcdoc')
              next=realmOf(this).trustedTypes.convert('TrustedHTML',next,'HTMLIFrameElement srcdoc');
            if(name==='HTMLScriptElement'&&key==='text'){
              next=realmOf(this).trustedTypes.convert('TrustedScript',next===null?'':next,'HTMLScriptElement text');
              approvedScriptText.set(node,next);
            }
            const converted = booleanValue ? Boolean(next) :
              next === null || typeof next !== "object" ? next : String(next);
            set.call(node, converted);
            if (name === "HTMLScriptElement" && key === "text") realm.hooks.touch(node, [], 'childList');
            else realm.hooks.touch(node);
          } }, key).set : undefined,
        });
      }
    }
  }
  // HTMLCanvasElement width/height are the bitmap size (default 300×150), and
  // getContext("2d") is how pages sample colours and draw. Other elements do
  // not inherit these.
  const selections = selectionInterface(window, realm, nodeOf, () => hooks.selectionChanged?.());
  realm.selection = () => documentSelection ??= selections.create();
  const canvasTypeError=message=>new (realm.inputValueIntrinsics?.TypeError??TypeError)(message);
  const canvasDOMException=(message,name)=>new (realm.inputValueIntrinsics?.DOMException??DOMException)(message,name);
  const canvasRangeError=message=>new (realm.inputValueIntrinsics?.RangeError??RangeError)(message);
  const canvasArrayPrototype=()=>realm.inputValueIntrinsics?.ArrayPrototype??Array.prototype;
  const CanvasRenderingContext2D=canvasRenderingContextInterface('CanvasRenderingContext2D',canvasTypeError,canvasArrayPrototype);
  const canvasPrototype = elementInterfacePrototypes.get("HTMLCanvasElement");
  Object.defineProperty(canvasPrototype, "captureStream", {
    configurable:true, enumerable:true, writable:true,
    value: {captureStream(frameRate = undefined) {
      const node = htmlInterfaceReceiver(this, ["canvas"]);
      const rate = frameRate === undefined ? undefined : bindingNumber(frameRate, realm, "frameRate");
      if (rate !== undefined && !Number.isFinite(rate)) throw canvasTypeError("Expected a finite frame rate");
      if (rate < 0) throw canvasDOMException("Negative frame rate", "NotSupportedError");
      if (!canvasOriginClean(node)) throw canvasDOMException("Canvas is tainted", "SecurityError");
      return mediaStreams.canvasStream(node, rate, createCanvasCapture(node, rate, hooks.canvasCaptureFrame));
    }}.captureStream,
  });
  for (const name of ["width", "height"]) {
    Object.defineProperty(canvasPrototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        return nodeOf(this)[name];
      },
      set(value) {
        const node = nodeOf(this);
        if (placeholderNodes.has(node)) throw new DOMException("Canvas control was transferred","InvalidStateError");
        node[name] = value >>> 0;
        resetCanvas(node);
        realm.hooks.touch(node);
      },
    });
  }
  const placeholderNodes = new WeakSet();
  const canvasLinks=isolated?threadCanvasLinks(document,placeholderNodes,hooks.dedicatedWorker):null;
  const contextOwners = new WeakSet();
  const createCanvases = options => canvasRealm({
    document, hooks, canvasLinks, contextOwners, placeholderNodes, ...options,
  });
  const canvasTask=fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn);},0);
  const trackingAllowed=()=>delegatedFeatureAllowed(hooks.frames?.self,'xr-spatial-tracking');
  const xrAdapter=secureContext&&hooks.xrProvider?{available:()=>!!xr?.available(),trackingAllowed}:null;
  const canvases = createCanvases({
    xr:xrAdapter,queueTask:canvasTask,contextEvent:(type,init)=>new uiEvents.WebGLContextEvent(type,init),
    eventTargets, global:()=>pageGlobal, DOMException, exposeBlob:blob=>blobs.expose(blob), nodeOf,
    createMatrix:values=>matrices.fromValues(values),
    createRect:(...args)=>new geometry.interfaces.DOMRectReadOnly(...args),
    canvasTypeError, canvasRangeError, canvasArrayPrototype, CanvasRenderingContext2D,
    objectPrototype:()=>realm.inputValueIntrinsics?.ObjectPrototype??Object.prototype,
  });
  const {getCanvasContext, imageApi} = canvases;
  Object.defineProperty(canvasPrototype, "getContext", {
    configurable: true, enumerable: true, writable: true,
    value(type, attributes = undefined) {
      const node=nodeOf(this);
      if (placeholderNodes.has(node)) throw new DOMException("Canvas control was transferred","InvalidStateError");
      if(!arguments.length)throw new realm.inputValueIntrinsics.TypeError('Expected a canvas context type');
      const context=getCanvasContext(node,this,type,false,attributes);
      if (context) contextOwners.add(node);
      return context;
    }
  });
  Object.defineProperty(canvasPrototype, "transferControlToOffscreen", {
    configurable:true, enumerable:true, writable:true,
    value:function transferControlToOffscreen() {
      const node=nodeOf(this);
      if (!node || node.localName !== 'canvas') throw new TypeError('Illegal invocation');
      if (placeholderNodes.has(node) || contextOwners.has(node))
        throw new DOMException("Canvas already has a rendering context or placeholder","InvalidStateError");
      const canvas=canvases.fromNode(node);
      placeholderNodes.add(node);
      return canvas;
    }
  });
  Object.defineProperty(canvasPrototype, "toDataURL", {
    configurable: true, enumerable: true, writable: true,
    value(type, quality) {
      const encoded = encodeCanvas(nodeOf(this), type, quality);
      return encoded ? `data:${encoded.type};base64,${encoded.bytes.toBase64()}` : "data:,";
    },
  });
  Object.defineProperty(canvasPrototype, "toBlob", {
    configurable: true, enumerable: true, writable: true,
    value(callback, type, quality) {
      if (typeof callback !== "function") throw new TypeError("Canvas toBlob requires a callback");
      const encoded = encodeCanvas(nodeOf(this), type, quality);
      const blob = encoded ? blobs.expose(createNativeBlob([encoded.bytes], encoded.type)) : null;
      hostSetTimeout(() => { if (!disposed) runTask(() => callPage(callback, pageGlobal, [blob])); }, 0);
    },
  });
  // HTMLMediaElement. HAVE_* / NETWORK_* live on the prototype
  // and on the interface object (feature checks read either place).
  const MEDIA_CONSTANTS = {
    HAVE_NOTHING: 0, HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2, HAVE_FUTURE_DATA: 3, HAVE_ENOUGH_DATA: 4,
    NETWORK_EMPTY: 0, NETWORK_IDLE: 1, NETWORK_LOADING: 2, NETWORK_NO_SOURCE: 3,
  };
  const MEDIA_ERROR_CONSTANTS = {
    MEDIA_ERR_ABORTED: 1, MEDIA_ERR_NETWORK: 2, MEDIA_ERR_DECODE: 3, MEDIA_ERR_SRC_NOT_SUPPORTED: 4,
  };
  const mediaErrorViews = new WeakMap(), mediaErrorRecords = new WeakMap();
  function mediaErrorRecord(receiver) {
    const record = mediaErrorRecords.get(receiver);
    if (!record) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return record;
  }
  class MediaError {
    constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
    get code() { return mediaErrorRecord(this).code; }
    get message() { return mediaErrorRecord(this).message; }
  }
  Object.defineProperty(MediaError.prototype, Symbol.toStringTag, {value:"MediaError", configurable:true});
  for (const name of ["code", "message"])
    Object.defineProperty(MediaError.prototype, name, {enumerable:true});
  function mediaErrorView(node) {
    const record = realm.hooks.mediaError?.(node);
    if (!record) return null;
    let view = mediaErrorViews.get(record);
    if (!view) {
      view = Object.create(MediaError.prototype);
      mediaErrorRecords.set(view, record);
      mediaErrorViews.set(record, view);
    }
    return view;
  }
  for (const [name, value] of Object.entries(MEDIA_CONSTANTS)) {
    Object.defineProperty(mediaPrototype, name, { value, enumerable: true });
  }
  for (const [name, value] of Object.entries(MEDIA_ERROR_CONSTANTS)) {
    for (const target of [MediaError, MediaError.prototype])
      Object.defineProperty(target, name, {value, enumerable:true});
  }
  Object.defineProperty(mediaPrototype, "fastSeek", {
    configurable: true, enumerable: true, writable: true,
    value: { fastSeek(time) {
      const node = mediaReceiver(this);
      const seconds = bindingNumber(time, realm, "fastSeek time");
      if (!Number.isFinite(seconds)) throw new pageGlobal.TypeError("Expected a finite time");
      void realmOf(this).hooks.seekMedia?.(node, seconds);
    } }.fastSeek,
  });
  for (const type of ["encrypted", "waitingforkey"])
    defineEventHandlerProperty(mediaPrototype, type, mediaReceiver, () => realm);
  // The software playback backend has one user-agent default output. Expose
  // routing only in secure contexts; never claim an unknown device was selected.
  if (secureContext) {
    Object.defineProperties(mediaPrototype, {
      // Without a content decryption module, no genuine MediaKeys can be created.
      mediaKeys: {configurable:true, enumerable:true, get() { mediaReceiver(this); return null; }},
      setMediaKeys: {configurable:true, enumerable:true, writable:true, value: async function setMediaKeys(keys) {
        mediaReceiver(this);
        if (!arguments.length || keys != null)
          throw new realm.inputValueIntrinsics.TypeError("setMediaKeys requires a MediaKeys object or null");
      }},
      sinkId: {configurable:true, enumerable:true, get() { mediaReceiver(this); return ""; }},
      setSinkId: {configurable:true, enumerable:true, writable:true, value: async function setSinkId(sinkId) {
        mediaReceiver(this);
        if (!arguments.length || typeof sinkId === "symbol")
          throw new (pageGlobal?.TypeError ?? TypeError)("setSinkId requires a device ID string");
        const id = String(sinkId);
        if (id !== "") throw new DOMException("The requested audio output device was not found", "NotFoundError");
        // Already using the default output; do not restart or interrupt playback.
      }},
    });
  }
  const mediaSrcObjects = new WeakMap();
  for (const [name, get] of Object.entries({
    seeking: node => Boolean(realm.hooks.mediaState?.(node)?.seeking),
    readyState: (node) => realm.hooks.mediaReadyState?.(node) ?? 0,
    networkState: (node) => realm.hooks.mediaNetworkState?.(node) ?? 0,
    error: mediaErrorView,
    seekable: (node) => mediaScope.makeRanges(hooks.mediaSeekable?.(node) ?? []),
    played: (node) => mediaScope.makeRanges(hooks.mediaPlayed?.(node) ?? []),
    buffered: (node) => {
      const range = realm.hooks.mediaBuffered?.(node);
      return mediaScope.makeRanges(range?.length ? [[range.start, range.end]] : []);
    },
  })) {
    Object.defineProperty(mediaPrototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        return get(mediaReceiver(this));
      },
    });
  }
  const videoPrototype = elementInterfacePrototypes.get("HTMLVideoElement");
  const videoReceiver = receiver => {
    const node = mediaReceiver(receiver);
    if (node.localName !== "video") throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  };
  for (const type of ["enterpictureinpicture", "leavepictureinpicture"])
    defineEventHandlerProperty(videoPrototype, type, videoReceiver, () => realm);
  Object.defineProperty(videoPrototype, "poster", {
    configurable: true, enumerable: true,
    get() {
      const node = videoReceiver(this), value = node.getAttribute("poster");
      if (value === null) return "";
      try { return parseDocumentURL(value, documentBaseURL(node), documentEncoding(node.ownerDocument)).href; }
      catch { return value.toWellFormed(); }
    },
    set(value) {
      videoReceiver(this);
      const text = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
      setElementAttribute.call(this, "poster", text.toWellFormed());
    },
  });
  const videoQuality = installVideoPlaybackQuality({ prototype: videoPrototype, nodeOf, document, now: pageNow,
    read: node => hooks.mediaPlaybackQuality?.(node) ?? { totalVideoFrames: 0, droppedVideoFrames: 0, corruptedVideoFrames: 0 } });
  for (const name of ["videoWidth", "videoHeight"]) {
    Object.defineProperty(videoPrototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        const video = videoReceiver(this);
        return realm.hooks.mediaState?.(video)?.[name] ?? 0;
      },
    });
  }
  Object.defineProperty(mediaPrototype, "srcObject", {
    configurable: true,
    enumerable: true,
    get() {
      return mediaSrcObjects.get(mediaReceiver(this)) ?? null;
    },
    set(value) {
      const node = mediaReceiver(this);
      if (value != null && !isMediaStream(value) && !mediaScope.isMediaSource(value) && !isNativeBlob(value))
        throw new realm.inputValueIntrinsics.TypeError("Expected a media provider or null");
      mediaSrcObjects.set(node, value);
      realm.hooks.attachMediaSrc?.(node, value);
    },
  });
  function constructNode(newTarget, constructor, create) {
    if (!newTarget) throw new (pageGlobal?.TypeError ?? TypeError)('Constructor requires new');
    const node = realm.wrap(create());
    const prototype = newTarget.prototype;
    Object.setPrototypeOf(node, prototype !== null && (typeof prototype === 'object' || typeof prototype === 'function')
      ? prototype : constructor.prototype);
    return node;
  }
  const TextInterface = function Text(data = '') {
    return constructNode(new.target, TextInterface, () => document.createTextNode('' + data));
  };
  const CommentInterface = function Comment(data = '') {
    return constructNode(new.target, CommentInterface, () => document.createComment('' + data));
  };
  const CharacterDataInterface = function CharacterData() { throw new TypeError("Illegal constructor"); };
  CharacterDataInterface.prototype = mutableBindingPrototype(INTERFACES.CharacterData.prototype, NodeInterface.prototype);
  Object.defineProperty(CharacterDataInterface.prototype, "constructor", { value: CharacterDataInterface, writable: true, configurable: true });
  realm.characterDataPrototype = CharacterDataInterface.prototype;
  TextInterface.prototype = mutableBindingPrototype(INTERFACES.Text.prototype, CharacterDataInterface.prototype);
  Object.defineProperty(TextInterface.prototype, "constructor", { value: TextInterface, writable: true, configurable: true });
  realm.textPrototype = TextInterface.prototype;
  const CDATASectionInterface = function CDATASection() { throw new (pageGlobal?.TypeError ?? TypeError)('Illegal constructor'); };
  CDATASectionInterface.prototype = Object.create(TextInterface.prototype);
  Object.defineProperties(CDATASectionInterface.prototype, {
    constructor: {value: CDATASectionInterface, writable: true, configurable: true},
    [Symbol.toStringTag]: {value: 'CDATASection', configurable: true},
  });
  Object.setPrototypeOf(CDATASectionInterface, TextInterface);
  realm.cdataPrototype = CDATASectionInterface.prototype;
  CommentInterface.prototype = Object.create(CharacterDataInterface.prototype);
  Object.defineProperties(CommentInterface.prototype, {
    constructor: {value: CommentInterface, writable: true, configurable: true},
    [Symbol.toStringTag]: {value: 'Comment', configurable: true},
  });
  realm.commentPrototype = CommentInterface.prototype;
  // WebIDL conversion/missing-argument errors belong to the calling page's
  // realm. Do not wrap an exception already thrown by page conversion code.
  for (const [prototype, names] of [
    [CharacterDataInterface.prototype, ['substringData','appendData','insertData','deleteData','replaceData']],
    [TextInterface.prototype, ['splitText']],
  ]) for (const name of names) {
    const method = prototype[name];
    const wrapped = function (...args) {
      try { return Reflect.apply(method, this, args); }
      catch (error) {
        if (error instanceof TypeError && pageGlobal?.TypeError && !Function.prototype[Symbol.hasInstance].call(pageGlobal.TypeError, error)) {
          throw new pageGlobal.TypeError(error.message);
        }
        throw error;
      }
    };
    Object.defineProperties(wrapped, {name:{value:name},length:{value:method.length}});
    Object.defineProperty(prototype, name, {value:wrapped,writable:true,configurable:true});
  }
  const ProcessingInstructionInterface = function ProcessingInstruction() { throw new TypeError('Illegal constructor'); };
  ProcessingInstructionInterface.prototype = mutableBindingPrototype(INTERFACES.ProcessingInstruction.prototype, CharacterDataInterface.prototype);
  Object.defineProperty(ProcessingInstructionInterface.prototype, 'constructor', {value:ProcessingInstructionInterface,writable:true,configurable:true});
  realm.processingInstructionPrototype = ProcessingInstructionInterface.prototype;
  const DocumentTypeInterface = function DocumentType() { throw new TypeError('Illegal constructor'); };
  DocumentTypeInterface.prototype = mutableBindingPrototype(INTERFACES.DocumentType.prototype, NodeInterface.prototype);
  Object.defineProperty(DocumentTypeInterface.prototype, 'constructor', {value:DocumentTypeInterface,writable:true,configurable:true});
  realm.documentTypePrototype = DocumentTypeInterface.prototype;
  const DocumentFragmentInterface = function DocumentFragment() {
    return constructNode(new.target, DocumentFragmentInterface, () => document.createDocumentFragment());
  };
  DocumentFragmentInterface.prototype = withParentNodeMembers(mutableBindingPrototype(INTERFACES.DocumentFragment.prototype, parentPrototype));
  Object.defineProperty(DocumentFragmentInterface.prototype, "constructor", { value: DocumentFragmentInterface, writable: true, configurable: true });
  realm.fragmentPrototype = DocumentFragmentInterface.prototype;
  const childMutations = ['before', 'after', 'replaceWith', 'remove'];
  const parentMutations = ['prepend', 'append', 'replaceChildren', 'moveBefore'];
  markUnscopables(ElementInterface.prototype, [...childMutations, ...parentMutations]);
  markUnscopables(CharacterDataInterface.prototype, childMutations);
  markUnscopables(DocumentTypeInterface.prototype, childMutations);
  markUnscopables(DocumentFragmentInterface.prototype, parentMutations);
  realm.shadowRootPrototype = mutableBindingPrototype(INTERFACES.ShadowRoot.prototype, DocumentFragmentInterface.prototype);
  defineEventHandlerProperty(realm.shadowRootPrototype, "slotchange", receiver => {
    const node = nodeOf(receiver);
    if (!(node instanceof window.ShadowRoot)) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  }, () => realm);
  const documentPrototype = withParentNodeMembers(mutableBindingPrototype(INTERFACES.Document.prototype, parentPrototype));
  for(const prototype of [realm.shadowRootPrototype,documentPrototype])Object.defineProperty(prototype, "getAnimations", {
    enumerable: true, configurable: true, writable: true,
    value: function getAnimations() {
      const root = nodeOf(this);
      const host=prototype===documentPrototype?root?.nodeType===9&&root.documentElement:root instanceof window.ShadowRoot&&root.host;
      if (host===false) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      if(host)hooks.computedStyle?.(host,false);
      return Object.setPrototypeOf(hooks.getRootAnimations?.(root,animations.stylesheet) ?? [], realm.inputValueIntrinsics.ArrayPrototype);
    },
  });
  // [LegacyUnforgeable, PutForwards=href] is installed on each document,
  // including detached documents produced by DOMParser or new Document().
  realm.documentLocation={...Object.getOwnPropertyDescriptor(documentPrototype,'location'),configurable:false};
  delete documentPrototype.location;
  Object.defineProperty(documentBinding,'location',realm.documentLocation);
  const DocumentInterface = documentConstructor(window, realm, documentPrototype, () => pageGlobal ?? globalThis);
  for(const [prototype,type] of [[documentPrototype,9],[ElementInterface.prototype,1]]){
    Object.defineProperty(prototype,'ariaNotify',{enumerable:true,writable:true,configurable:true,
      value:function ariaNotify(announcement,options=undefined){
        const node=nodeOf(this);
        const error=(_name,message)=>new realm.inputValueIntrinsics.TypeError(message);
        if(node?.nodeType!==type)throw error(null,'Illegal invocation');
        if(!arguments.length)throw error(null,'An announcement is required');
        const text=encodingString(announcement,error);
        if(options!=null&&typeof options!=='function'&&typeof options!=='object')
          throw error(null,'Expected notification options');
        const raw=options?.priority;
        const priority=raw===undefined?'normal':encodingString(raw,error);
        if(priority!=='normal'&&priority!=='high')throw error(null,'Invalid announcement priority');
        realmOf(this).hooks.announce(node,text,priority);
      }});
  }
  // Resolve the current body on every access, including in detached documents.
  // Framesets have no HTMLBodyElement presentation attributes.
  const getBody = Object.getOwnPropertyDescriptor(documentPrototype, "body").get;
  function colorBody(receiver) {
    if (nodeOf(receiver)?.nodeType !== 9) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    const body = getBody.call(receiver);
    return nodeOf(body)?.localName === "body" ? body : null;
  }
  for (const [key, attribute] of Object.entries({bgColor:"bgcolor", fgColor:"text", linkColor:"link", vlinkColor:"vlink", alinkColor:"alink"})) {
    Object.defineProperty(documentPrototype, key, {
      enumerable: true, configurable: true,
      get() { return nodeOf(colorBody(this))?.getAttribute(attribute) ?? ""; },
      set(value) {
        const text = value === null ? "" : encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
        const body = colorBody(this);
        if (body) setElementAttribute.call(body, attribute, text);
      },
    });
  }
  function queryStorageAccess(receiver) {
    const node = nodeOf(receiver);
    const owner = node?.nodeType === 9 ? realmOf(receiver) : null;
    const intrinsics = (owner ?? realm).inputValueIntrinsics;
    return new intrinsics.Promise(resolve => {
      if (!owner) throw new intrinsics.TypeError("Illegal invocation");
      if (!owner.hooks.documentActive(node))
        throw new intrinsics.DOMException("Document is not fully active", "InvalidStateError");
      resolve(owner.hooks.hasCookieAccess());
    });
  }
  Object.defineProperties(documentPrototype, Object.getOwnPropertyDescriptors({
    requestStorageAccess(types=undefined) {
      const node=nodeOf(this);
      const owner=node?.nodeType===9?realmOf(this):null;
      const intrinsics=(owner??realm).inputValueIntrinsics;
      return new intrinsics.Promise(resolve=>{
        if(!owner)throw new intrinsics.TypeError('Illegal invocation');
        resolve(owner.hooks.requestStorageAccess(node,types));
      });
    },
    hasStorageAccess() { return queryStorageAccess(this); },
    hasUnpartitionedCookieAccess() { return queryStorageAccess(this); },
  }));
  // Inert documents have no presentation. A borrowed getter uses the
  // receiver's browsing context, but its own realm for conversion errors.
  const visibility = {
    hidden: visible => !visible,
    visibilityState: visible => visible ? "visible" : "hidden",
  };
  for (const [name, read] of Object.entries({
    ...visibility, webkitHidden: visibility.hidden, webkitVisibilityState: visibility.visibilityState,
    prerendering: null, wasDiscarded: null,
  })) {
    const getter = Object.getOwnPropertyDescriptor({
      get [name]() {
        const node = nodeOf(this);
        if (node?.nodeType !== 9) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        const owner=realmOf(this).hooks;
        if(name==='prerendering')return owner.prerendering(node);
        return read ? read(owner.documentActive(node)&&owner.tabVisible()&&!owner.prerendering(node)) : false;
      },
    }, name);
    Object.defineProperty(documentPrototype, name, getter);
  }
  const fullscreen = installFullscreen({
    document, window, elementPrototype:ElementInterface.prototype, documentPrototype, realm, nodeOf,
    frame:hooks.frames?.self, activation, popovers, permissions:hooks.permissions, prepareInlineEvent,
    scheduleHold(task) { return hostSetTimeout(() => { if (!disposed) runTask(task); }, 2000); },
    cancelHold:hostClearTimeout,
    enqueue(task) { hostSetTimeout(() => { if (!disposed) runTask(task); }, 0); },
    scheduleFrame() {
      if (animationFrames) animationFrames.requestService();
      else hostSetTimeout(() => { if (!disposed) runTask(fullscreen.flush); }, 0);
    },
  });
  // The renderer currently has no picture-in-picture window backend.
  for (const [prototype, key, isReceiver, value] of [
    [documentPrototype, "pictureInPictureEnabled", node => node?.nodeType === 9, false],
    [documentPrototype, "pictureInPictureElement", node => node?.nodeType === 9, null],
    [realm.shadowRootPrototype, "pictureInPictureElement", node => node instanceof window.ShadowRoot, null],
  ]) {
    Object.defineProperty(prototype, key, {
      configurable: true, enumerable: true,
      get() {
        if (!isReceiver(nodeOf(this))) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        return value;
      },
    });
  }
  Object.defineProperty(videoPrototype, "requestPictureInPicture", {
    configurable: true, enumerable: true, writable: true,
    value: async function requestPictureInPicture() {
      videoReceiver(this);
      throw new DOMException("Picture-in-picture is unavailable", "NotSupportedError");
    },
  });
  Object.defineProperty(documentPrototype, "exitPictureInPicture", {
    configurable: true, enumerable: true, writable: true,
    value: async function exitPictureInPicture() {
      if (nodeOf(this)?.nodeType !== 9) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      throw new DOMException("No element is in picture-in-picture mode", "InvalidStateError");
    },
  });
  const writtenDocuments=new WeakMap();
  let writtenGeneration=0, muteIframeLoad=false;
  let ignoreDestructiveWrites=0;
  const insertionPoints=new WeakMap();
  function htmlDocument(receiver) {
    const doc=nodeOf(receiver);
    if (!doc || doc.nodeType!==9) throw new TypeError('Illegal invocation');
    if (isXMLDocument(doc)) throw new DOMException('Requires an HTML document','InvalidStateError');
    return doc;
  }
  function openStream(doc) {
    if(doc===document && currentScript && currentScript!==activeInlineStreamScript)return;
    doc.open();
    if (doc===document) {
      writtenGeneration++;
      readyState='loading';
      if (hooks.frames?.self.iframeLoadInProgress) muteIframeLoad=true;
    }
    const generation=writtenGeneration;
    writtenDocuments.set(doc,documentStream(window,doc,runWrittenScript,null,
      ()=>doc!==document || (!disposed && generation===writtenGeneration)));
    realm.hooks.touch(doc,[],'childList');
  }
  function writeString(receiver,parts,kind){
    const tt=realmOf(receiver)?.trustedTypes??trustedTypes;
    const sink='Document '+kind;
    if(parts.length===1)return tt.convert('TrustedHTML',parts[0],sink);
    const allTrusted=parts.every(part=>tt.isHTML(part));
    const text=parts.map(part=>tt.isHTML(part)?tt.convert('TrustedHTML',part,sink):
      encodingString(part,(_name,message)=>platformTypeError(message))).join('');
    return allTrusted?text:tt.convert('TrustedHTML',text,sink);
  }
  function writeMarkup(receiver,markup) {
    const doc=htmlDocument(receiver);
    const point=doc===document && currentScript && insertionPoints.get(currentScript);
    if(!point && !writtenDocuments.has(doc)) {
      if(doc===document && (currentScript&&currentScript!==activeInlineStreamScript||ignoreDestructiveWrites))return;
      openStream(doc);
    }
    if(!point) {
      writtenDocuments.get(doc).write(markup);
      realm.hooks.touch(doc,[],'childList');
      return;
    }
    if(!point.stream){
      point.script=currentScript;
      if(parsingHead&&point.parent===doc.head)point.enterBody=()=>{parsingHead=false;};
      point.stream=documentStream(window,doc,runWrittenScript,point);
    }
    point.stream.write(markup);
    realm.hooks.touch(point.parent,[],'childList');
  }
  function endInsertion(script) {
    const point=insertionPoints.get(script);
    insertionPoints.delete(script);
    return point?.stream?.close();
  }
  function runWrittenScript(script,stream) {
    if(!script.isConnected || script.ownerDocument!==document || startedScripts.has(script))return;
    insertionPoints.set(script,{parent:script.parentNode,next:script.nextSibling,stream});
    const generation=writtenGeneration;
    let loading;
    try {
      approvedScriptText.set(script,childScriptText(script));
      loading=runInsertedScript(script,()=>!disposed && generation===writtenGeneration);
    } catch(error) {
      endInsertion(script);
      reportError(error);
      fireScriptEvent(script,'error');
      return;
    }
    if(loading && !script.hasAttribute('async') && !script.hasAttribute('defer'))
      return loading.then(()=>endInsertion(script),()=>endInsertion(script));
    return endInsertion(script);
  }

  for(const [name,method] of Object.entries({
    open(){const doc=htmlDocument(this);if(arguments.length>=3)return pageGlobal.open(...arguments);openStream(doc);return this;},
    write(...parts){writeMarkup(this,writeString(this,parts,'write'));},
    writeln(...parts){writeMarkup(this,writeString(this,parts,'writeln')+'\n');},
    close(){
      const doc=htmlDocument(this);
      const stream=writtenDocuments.get(doc);
      if(!stream)return;
      const drained=stream.close();
      writtenDocuments.delete(doc);
      if(doc===document){
        const generation=writtenGeneration;
        const finish=async()=>{
          if(drained)await drained;
          if(disposed || generation!==writtenGeneration)return;
          updateReadiness("interactive");
          if(disposed || generation!==writtenGeneration)return;
          fireLifecycle(doc,new window.Event('DOMContentLoaded',{bubbles:true}));
          if(disposed || generation!==writtenGeneration)return;
          hooks.lifecycle?.('DOMContentLoaded');
          while(!disposed && generation===writtenGeneration && pendingLoads.size)
            await Promise.allSettled([...pendingLoads]);
          if(disposed || generation!==writtenGeneration)return;
          updateReadiness("complete");
          if(disposed || generation!==writtenGeneration)return;
          fireLifecycle(window,new window.Event('load'));
          if(!disposed&&generation===writtenGeneration&&!muteIframeLoad)hooks.lifecycle?.('load');
        };
        void finish();
      }
    },
  }))Object.defineProperty(documentPrototype,name,{value:method,writable:true,enumerable:true,configurable:true});
  installCDATAFactory(documentPrototype, realm);
  installDocumentTransferMethods(documentPrototype, realm);
  const traversalInterfaces = installTraversalInterfaces(documentPrototype, realm);
  const xpath = xpathInterface({realm,nodeOf,documentPrototype,callbacks:callbackRealm});
  const XMLDocumentInterface = function XMLDocument() { throw new (pageGlobal?.TypeError ?? TypeError)("Illegal constructor"); };
  XMLDocumentInterface.prototype = Object.create(documentPrototype);
  Object.defineProperty(XMLDocumentInterface.prototype, "constructor", { value: XMLDocumentInterface, writable: true, configurable: true });
  Object.setPrototypeOf(XMLDocumentInterface, DocumentInterface);
  Object.defineProperties(DocumentInterface.prototype,elementDocumentCollections);
  Object.defineProperty(DocumentInterface.prototype, "constructor", { value: DocumentInterface, writable: true, configurable: true });
  Object.setPrototypeOf(documentBinding, isXMLDocument(document) ? XMLDocumentInterface.prototype : DocumentInterface.prototype);
  realm.documentPrototype = DocumentInterface.prototype;
  realm.documentPrototypeOf = node => isXMLDocument(node) ? XMLDocumentInterface.prototype : DocumentInterface.prototype;
  markUnscopables(DocumentInterface.prototype, [...parentMutations, "fullscreen"]);
  let parserWindow = null;
  const parsers = new WeakSet();
  class DOMParser {
    constructor() { parsers.add(this); }
    parseFromString(source, type) {
      if (!parsers.has(this)) throw new TypeError("Illegal invocation");
      const mime = String(type);
      if (!["text/html", "text/xml", "application/xml", "application/xhtml+xml", "image/svg+xml"].includes(mime)) {
        throw new TypeError("Invalid DOMParser MIME type.");
      }
      source=trustedTypes.convert('TrustedHTML',source,'DOMParser parseFromString');
      parserWindow ??= createInertWindow(document.URL);
      const parsed = mime === 'text/html'
        ? parseDetachedHTMLDocument(parserWindow,String(source),{declarative:false,scriptingEnabled:false})
        : parseDOMXMLDocument(parserWindow, String(source), mime);
      if (mime==='text/html') initializeDocumentMode(parsed);
      prepareDetachedDocument(parsed, {contentType: mime, url: document.URL, sourceDocument: document});
      observeDetailsChanges(parsed,queueDetails);
      return realm.wrap(parsed);
    }
  }
  const serializers = new WeakSet();
  class XMLSerializer {
    constructor() { serializers.add(this); }
    serializeToString(root) {
      if (!serializers.has(this)) throw new TypeError("Illegal invocation");
      const node = nodeOf(root);
      if (!node) throw new TypeError("XMLSerializer requires a Node.");
      return new window.XMLSerializer().serializeToString(node);
    }
  }

  /** In an iframe's document, parent and top are the embedding frames' windows. */
  const defineFrameWindows = (global) => {
    const parent = messaging.parent;
    const top = messaging.top;
    if (parent) Object.defineProperty(global, "parent", { value: parent, writable: true, configurable: true });
    if (top) Object.defineProperty(global, "top", { value: top, writable: true, configurable: true });
    Object.defineProperty(global, "frames", { value: messaging.framesOf(global), writable: true, configurable: true });
    // window.name is the frame's (browsing context's) name.
    const self = hooks.frames?.self;
    Object.defineProperty(global, "frameElement", {
      configurable:true, enumerable:true,
      get() {
        const container = self?.container(), parent = hooks.frames?.parent;
        if (disposed || !container?.isConnected || !parent || self.origin() === 'null'
            || self.origin() !== parent.origin() || nodeOf(parent.document()) !== container.ownerDocument)
          return null;
        return realm.wrap(container);
      },
    });
    Object.defineProperty(global, "closed", {
      get: () => self?.closed() ?? disposed, enumerable: true, configurable: true,
    });
    Object.defineProperty(global, "opener", {
      get: () => messaging.proxyFor(self?.opener?.()),
      set(value) {
        if(value===null)self?.disown?.();
        else Object.defineProperty(global, "opener", {
          value, writable: true, enumerable: true, configurable: true,
        });
      },
      enumerable: true, configurable: true,
    });
    for (const key of ["status", "defaultStatus"]) {
      let status = "";
      Object.defineProperty(global, key, {
        enumerable: true, configurable: true,
        get() { return status; },
        set(value) { status = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message)); },
      });
    }
    let ownName = "";
    Object.defineProperty(global, "name", {
      get: () => self ? self.name() : ownName,
      set: (value) => {
        if (self) self.setName(value);
        else ownName = String(value);
      },
      enumerable: true,
      configurable: true,
    });
  };

  const fireLifecycle = (target, event) => {
    lifecycleEvents.add(event);
    realm.markTrusted(event);
    // HTML's legacy target override keeps the listener path on Window.
    if (target === window && (event.type === "load" || event.type === "unload")) setLifecycleDocumentTarget(event, document);
    target.dispatchEvent(event);
  };

  function updateReadiness(state) {
    if (readyState === state) return;
    readyState = state;
    fireLifecycle(document, new window.Event("readystatechange"));
  }

  function firePageTransition(type,persisted=false) {
    const event = new uiEvents.PageTransitionEvent(type, {bubbles:true, cancelable:true,persisted});
    setLifecycleDocumentTarget(realm.unwrapEvent(event), document);
    eventTargets.dispatchTrusted(pageGlobal, event);
  }

  const timers = createTimers({
    measureNow: isIdlePriorityEnabled() ? () => hostPerformance.now() : null,
    beforeTask: cost => runPriorityIdleCallbacks(true, cost),
    invoke: callback => runTask(callback, undefined, false),
    invokeDrainsMicrotasks: frameCheckpointSupported,
    nextId: () => nextTimerId++,
    toNumber: value => bindingNumber(value, inputConversionRealm, "timer argument"),
  });
  const schedule = (handler, delay, args, repeat, timerTask = true) => {
    let code=null;
    if(typeof handler!=='function'){
      const kind=hooks.dedicatedWorker?'WorkerGlobalScope':'Window';
      code=trustedTypes.convert('TrustedScript',handler,kind+(repeat?' setInterval':' setTimeout'));
      if(!contentPolicy.allowEval(code))return 0;
    }
    const callback = typeof handler === "function"
      ? () => callPage(handler, pageGlobal, args)
      : () => evaluate(code, "timer");
    const source = typeof handler === 'function' ? currentErrorLocation() : null;
    const label = repeat ? 'TimerHandler:setInterval' : 'TimerHandler:setTimeout';
    const invoke = () => animationTiming.invoke('user-callback', label, source, handler, callback);
    return timers.schedule(timerTask ? softNavigation.capture(invoke) : callback, delay, repeat, timerTask, handler);
  };
  const cancel = id => timers.cancel(id);
  // Keep the registering script's error location while delivering one page
  // task per callback, including its incumbent frame and microtask checkpoint.
  const captureFrameTask = (callback, idle = false) => {
    const source = currentErrorLocation();
    const label = idle ? 'IdleRequestCallback' : 'FrameRequestCallback';
    const invoke = argument => animationTiming.invoke('user-callback', label, source, callback,
      () => callPage(callback, undefined, [argument]));
    if (idle) return softNavigation.capture(argument => runTask(() => runIdleTask(() => invoke(argument)), source));
    return softNavigation.capture(argument => runTask(() => invoke(argument), source));
  };
  let animationFrames=null,pendingAnimationWake=null;
  const videoFrames=installVideoFrameCallbacks({
    prototype:videoPrototype,receiver:videoReceiver,realm,now:pageNow,alive:()=>!disposed,
    request:flush=>animationFrames?animationFrames.requestVideoSteps(flush)
      :schedule(()=>flush(pageNow()),16,[],false,false),
    preview:node=>hooks.requestVideoPreview?.(node),
    capture(callback){
      const source=currentErrorLocation();
      return (timestamp,metadata)=>runTask(()=>callPage(callback,undefined,
        [timestamp,Object.setPrototypeOf(metadata,realm.inputValueIntrinsics.ObjectPrototype)]),source);
    },
  });
  let autofocusWake = null;
  const autofocus = installAutofocus({
    document,
    eligible() {
      if (disposed || hooks.scriptsBlocked || prerendering || !realm.hooks.documentActive(document)) return false;
      const origin = hooks.frames?.self.origin();
      for (let parent = hooks.frames?.parent; parent; parent = parent.parent())
        if (origin === 'null' || parent.origin() !== origin) return false;
      return true;
    },
    style: node => hooks.computedStyle?.(node, false),
    focus: node => runTask(() => Reflect.apply(platformFocus, realm.wrap(node), [])),
    requestFrame() {
      if (autofocusWake === null) autofocusWake = hostSetTimeout(flushAutofocus, 16);
    },
  });
  function flushAutofocus() {
    if (autofocusWake === null) return;
    hostClearTimeout(autofocusWake);
    autofocusWake = null;
    autofocus.flush();
  }
  const pendingAnimations=createAnimationReadyQueue({
    requestFrame(){
      if(animationFrames)animationFrames.requestService();
      else if(pendingAnimationWake===null)pendingAnimationWake=hostSetTimeout(()=>{
        pendingAnimationWake=null;pendingAnimations.flush(animationClock.now());
      },16);
    },
    cancelFrame(){
      if(animationFrames)animationFrames.cancelService();
      else if(pendingAnimationWake!==null){hostClearTimeout(pendingAnimationWake);pendingAnimationWake=null;}
    },
    invoke:runTask,report:reportException,
  });
  animationFrames = frameCheckpointSupported ? createAnimationFrames({
    // runTask already drains microtasks before the next frame callback.
    checkpoint: null,
    waitForPresentation: ready=>waitForWebGLPresentation(document,ready),
    invoke: (task, timestamp) => task(timestamp),
    now: () => hostPerformance.now(),
    toTimestamp: clock.relative,
    beforeFrame: previousWork => runPriorityIdleCallbacks(true, previousWork),
    beginFrame(time) {
      flushAutofocus();
      frameTaskStart = time;
      animationTiming.beginFrame(time);
      animationClock.beginSampling(time);
      documentTimelines.sample?.();
      enterBusyPeriod();
      fullscreen.flush();
    },
    beforeMeasurement(time) {
      animationTiming.styleStart(time);
      layoutObservers.requestIntrinsicMeasurement();
    },
    endFrame() {
      leaveBusyPeriod();
      animationClock.endSampling();
      const start = frameTaskStart;
      frameTaskStart = null;
      if (!disposed) {
        userTiming.eventTiming.frame();
        const end = hostPerformance.now();
        recordLongTask?.(start, end);
        animationTiming.endFrame(end);
      }
    },
    serviceFrame: time=>pendingAnimations.flush(time),
    afterFrame: () => hooks.afterAnimationFrame?.(),
  }) : null;
  const idleCallbacks = createIdleCallbacks({
    // Keep one host turn per priority wake without the minimum timer delay.
    queueTask: hostSetImmediate, clearTask: hostClearImmediate,
    // Keep the internal deadline monotonic at host precision. Rounding the
    // registration time down can report didTimeout before the full wait.
    now: () => hostPerformance.now() - clock.offset, setTimer: hostSetTimeout, clearTimer: hostClearTimeout,
    invoke: (task, deadline) => task(idleInterface.wrap(deadline)),
  });
  const idleInterface = createIdleCallbackInterface({
    timeOrigin: documentTimeOrigin,
    request: (callback, timeout) => idleCallbacks.request(idleCallbacks.nextHandle(), captureFrameTask(callback, true), timeout),
    cancel: handle => idleCallbacks.cancel(handle),
    requestFrame: callback => animationFrames
      ? animationFrames.request(captureFrameTask(callback))
      : schedule(() => {flushAutofocus();pendingAnimations.flush(animationClock.now());callPage(callback, undefined, [pageNow()]);}, 16, [], false, false),
    cancelFrame: handle => animationFrames ? animationFrames.cancel(handle) : cancel(handle),
    enqueueMicrotask: callback => hostQueueMicrotask(() => runTask(() => callPage(callback, undefined, []))),
  });

  function recordConsoleMessage(level,text) {
    if (!hooks.dedicatedWorker) {
      consoleEntries.push({ level, text });
      if (consoleEntries.length > MAX_CONSOLE_ENTRIES) consoleEntries.shift();
    }
    hooks.consoleMessage?.(level, text);
  }
  const pageConsole = Object.fromEntries(["log", "info", "warn", "error", "debug", "trace"].map((level) => [
    level,
    (...args) => recordConsoleMessage(level,args.map(formatConsoleValue).join(" ")),
  ]));
  // Each console method is its own function, as in browsers (and each prints
  // its own name). Grouping, timing and counting log a line or nothing.
  for (const name of ["table", "dir", "dirxml", "group", "groupCollapsed"]) {
    pageConsole[name] = (...args) => pageConsole.log(...args);
  }
  for (const name of ["groupEnd", "clear", "profile", "profileEnd", "timeStamp"]) pageConsole[name] = () => {};
  const consoleCounts = new Map();
  const consoleTimers = new Map();
  pageConsole.count = (label = "default") => {
    const count = (consoleCounts.get(String(label)) ?? 0) + 1;
    consoleCounts.set(String(label), count);
    pageConsole.info(`${label}: ${count}`);
  };
  pageConsole.countReset = (label = "default") => { consoleCounts.delete(String(label)); };
  pageConsole.time = (label = "default") => { consoleTimers.set(String(label), hostPerformance.now()); };
  pageConsole.timeLog = (label = "default", ...args) => {
    const start = consoleTimers.get(String(label));
    if (start !== undefined) pageConsole.info(`${label}: ${hostPerformance.now() - start} ms`, ...args);
  };
  pageConsole.timeEnd = (label = "default") => {
    pageConsole.timeLog(label);
    consoleTimers.delete(String(label));
  };
  pageConsole.assert = (condition = undefined, ...args) => {
    if (!condition) pageConsole.error("Assertion failed:", ...args);
  };
  Object.defineProperty(pageConsole, Symbol.toStringTag, { value: "console", configurable: true });

  const layoutObservers = createLayoutObservers({
    rangeError: message => new realm.inputValueIntrinsics.RangeError(message),
    arrayPrototype: () => realm.inputValueIntrinsics.ArrayPrototype,
    readOnlyRect: value => observerRectFrom(value), typeError: message => new realm.inputValueIntrinsics.TypeError(message),
    nodeOf, boundsOf: hooks.boundsOf, computedStyle: hooks.computedStyle, viewport: hooks.viewport,
    prepareResize: hooks.prepareResize,
    resizeBox: node => node.ownerDocument === document && node.namespaceURI === "http://www.w3.org/1999/xhtml"
      ? hooks.offsetDimensions(node, true) : hooks.boundsOf(node),
    visible: hooks.intersectionVisible,
    measure: animationFrames ? callback => animationFrames.requestMeasurement(() => runTask(callback, undefined, false)) : undefined,
    cancelMeasurement: animationFrames?.cancelMeasurement,
    checkpoint: microtaskCheckpoint,
    domException: (message,name) => new realm.inputValueIntrinsics.DOMException(message,name),
    schedule: (callback, delay=0) => schedule(callback, delay, [], false, false), cancel, now: pageNow,
    call: (callback, receiver, args, label) => animationTiming.invoke('user-callback', label,
      currentErrorLocation(), callback, () => callPage(callback, receiver, args)),
  });

  /** MutationObserver wraps Happy DOM records; layout observers use renderer geometry. */
  function observerConstructors() {
    const records = new WeakMap();
    class MutationRecord {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
    }
    Object.defineProperty(MutationRecord.prototype, Symbol.toStringTag, {value: "MutationRecord", configurable: true});
    for (const key of ["type", "target", "addedNodes", "removedNodes", "previousSibling", "nextSibling",
      "attributeName", "attributeNamespace", "oldValue"]) {
      Object.defineProperty(MutationRecord.prototype, key, {
        configurable: true, enumerable: true,
        get() {
          const state = records.get(this);
          if (!state) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
          const value = state.record[key];
          if (key === "addedNodes" || key === "removedNodes") return state[key] ??= realm.staticList(value);
          if (key === "target" || key === "previousSibling" || key === "nextSibling") return realm.wrap(value);
          return value ?? null;
        },
      });
    }
    function wrapRecord(record) {
      const wrapper = Object.create(MutationRecord.prototype);
      records.set(wrapper, {record});
      return wrapper;
    }
    function observerState(receiver) {
      const state = mutationObservers.get(receiver);
      if (!state) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return state;
    }
    class MutationObserver {
      constructor(callback) {
        if (typeof callback !== "function") throw new realm.inputValueIntrinsics.TypeError("MutationObserver callback must be a function");
        const real = new window.MutationObserver(records => {
          runTask(() => callPage(callback, this, [records.map(wrapRecord), this]));
        });
        mutationObservers.set(this, {real, wrapRecord});
      }
      observe(target, options = {}) {
        const {real} = observerState(this);
        const node = nodeOf(target);
        if (!node) throw new realm.inputValueIntrinsics.TypeError("MutationObserver.observe requires a Node");
        const normalized = {};
        const filter = options?.attributeFilter;
        if (filter !== undefined) {
          if (filter === null || (typeof filter !== "object" && typeof filter !== "function")) {
            throw new realm.inputValueIntrinsics.TypeError("MutationObserver attributeFilter must be iterable");
          }
          normalized.attributeFilter = [];
          for (const name of filter) normalized.attributeFilter.push(`${name}`);
        }
        // Omitted boolean members carry different semantics from false: e.g.
        // attributeOldValue:false with no attributes member enables attributes.
        for (const name of ["attributeOldValue", "attributes", "characterData", "characterDataOldValue", "childList", "subtree"]) {
          const value = options?.[name];
          if (value !== undefined) normalized[name] = Boolean(value);
        }
        real.observe(node, normalized);
      }
      disconnect() { observerState(this).real.disconnect(); }
      takeRecords() {
        const state = observerState(this);
        return state.real.takeRecords().map(state.wrapRecord);
      }
    }
    for (const key of ["observe", "disconnect", "takeRecords"])
      Object.defineProperty(MutationObserver.prototype, key, {enumerable:true});
    Object.defineProperty(MutationObserver.prototype, Symbol.toStringTag, {value:"MutationObserver", configurable:true});

    return { MutationObserver, MutationRecord, ResizeObserver: layoutObservers.ResizeObserver,
      ResizeObserverEntry: layoutObservers.ResizeObserverEntry, ResizeObserverSize: layoutObservers.ResizeObserverSize,
      IntersectionObserverEntry: layoutObservers.IntersectionObserverEntry, IntersectionObserver: layoutObservers.IntersectionObserver };
  }

  /**
   * fetch() and XMLHttpRequest. Requests are described as plain data and
   * sent through the controller (cookies, CORS, redirects); data: and blob:
   * URLs are read locally. Bodies are normalised with Bun's Response, which
   * also yields the right Content-Type (multipart boundaries included).
   */
  /**
   * performance (High Resolution Time, User Timing 3): marks and measures the
   * page records, with a separate observer-only history for long tasks.
   */
  function userTimingApi(timingClock = clock, includeNavigation = false, worker = null) {
    const timingRealm = worker?.realm ?? realm;
    const pageNow = timingClock.now, documentTimeOrigin = timingClock.timeOrigin;
    const entries = [];
    const observers = new Set();
    const SUPPORTED = Object.freeze(includeNavigation?["back-forward-cache-restoration", "container", "element", "event", "first-input", "interaction-contentful-paint", "largest-contentful-paint", "layout-shift", "long-animation-frame", "longtask", "mark", "measure", "navigation", "paint", "resource", "soft-navigation", "visibility-state"]:["mark", "measure", "resource"]);
    // All entries in the current document share an opaque navigation ID.
    // Store it on the private record so borrowed getters use the receiver's
    // timeline. Workers have no navigation.
    let navigationId = includeNavigation ? 100 + Math.floor(Math.random() * 9901) : 0;
    const navigationIncrement = includeNavigation ? 1 + Math.floor(Math.random() * 8) : 0;
    // Each timeline has its own sequence. Avoid exposing a count of
    // entries created by other globals, or even an exact count here.
    let lastEntryId = 100 + Math.floor(Math.random() * 9901);
    const entryData = {
      get: entry => performanceEntryData.get(entry),
      set(entry, state) {
        state.entryId = lastEntryId += 1 + Math.floor(Math.random() * 8);
        state.navigationId = navigationId;
        performanceEntryData.set(entry, state);
      },
    };
    const entryState=value=>{const state=entryData.get(value);if(!state)throw new timingRealm.inputValueIntrinsics.TypeError("Illegal invocation");return state;};
    const exposeRecord=value=>Object.setPrototypeOf(value,timingRealm.inputValueIntrinsics.ObjectPrototype);
    const exposeArray=value=>Object.setPrototypeOf(value,timingRealm.inputValueIntrinsics.ArrayPrototype);
    class PerformanceEntry {
      constructor() { throw new timingRealm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get id() { return entryState(this).entryId; }
      get name() { return entryState(this).name; }
      get entryType() { return entryState(this).entryType; }
      get startTime() { return entryState(this).startTime; }
      get duration() { return entryState(this).duration; }
      get navigationId() { return entryState(this).navigationId; }
      toJSON() {
        const { entryId:id, entryType, name, startTime, duration, navigationId } = entryState(this);
        return exposeRecord({ id, name, entryType, startTime, duration, navigationId });
      }
    }
    Object.defineProperty(PerformanceEntry.prototype, Symbol.toStringTag, {value:'PerformanceEntry', configurable:true});
    for(const name of ['id','name','entryType','startTime','duration','navigationId','toJSON'])Object.defineProperty(PerformanceEntry.prototype,name,{enumerable:true});
    const navigation=createNavigationTiming({PerformanceEntry,entryData,global:()=>timingRealm.inputValueIntrinsics,
      clock:timingClock,marks:includeNavigation?navigationMarks:null,url:document.URL,metadata:hooks.navigationTiming});
    if (includeNavigation) entries.push(navigation.entry);
    const timingError = message => new timingRealm.inputValueIntrinsics.TypeError(message);
    function timingName(value, count) {
      if (!count) throw timingError('Missing entry name');
      return encodingString(value, (_, message) => timingError(message));
    }
    function userEntry(prototype, entryType, name, startTime, duration, detail) {
      const record = uncloneableFacade(Object.create(prototype));
      const snapshot = detail == null ? null
        : timingRealm.exposeClonedData((worker?.ports ?? messaging.ports).structuredClone(detail));
      entryData.set(record, {entryType, name, startTime, duration, detail:snapshot});
      return record;
    }
    function makeMark(prototype, name, options) {
      if (options != null && typeof options !== 'object' && typeof options !== 'function')
        throw timingError('Expected mark options');
      const detail = options?.detail, raw = options?.startTime;
      const startTime = raw === undefined ? pageNow() : bindingNumber(raw, timingRealm, 'startTime');
      if (!Number.isFinite(startTime) || startTime < 0) throw timingError('Invalid mark start time');
      if (includeNavigation && NAVIGATION_TIMING_FIELDS.includes(name))
        throw new timingRealm.inputValueIntrinsics.DOMException('Reserved navigation timing name', 'SyntaxError');
      return userEntry(prototype, 'mark', name, startTime, 0, detail);
    }
    class PerformanceMark extends PerformanceEntry {
      constructor(name, options = undefined) {
        // Direct construction creates a standalone mark outside the timeline.
        const prototype = new.target.prototype;
        const custom = prototype !== null && (typeof prototype === 'object' || typeof prototype === 'function');
        return makeMark(custom ? prototype : PerformanceMark.prototype, timingName(name, arguments.length), options);
      }
    }
    class PerformanceMeasure extends PerformanceEntry {}
    for (const [C, type] of [[PerformanceMark,'mark'], [PerformanceMeasure,'measure']]) {
      Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
      const descriptor = Object.getOwnPropertyDescriptor({
        get detail() {
          const state = entryState(this);
          if (state.entryType !== type) throw timingError('Illegal invocation');
          return state.detail;
        },
      }, 'detail');
      Object.defineProperty(C.prototype, 'detail', descriptor);
    }
    // One delivery task per timeline. Entries created during a callback
    // can activate the observer again for the next delivery.
    let active = new Set();
    const dropped = new Map();
    const countDrop = type => dropped.set(type, (dropped.get(type) ?? 0) + 1);
    const schedule = (observer) => {
      const queued = active.size > 0;
      active.add(observer);
      if (!queued) hostSetTimeout(deliverObservers, 0);
    };
    function deliverObservers() {
      // One notification task includes all callbacks and their checkpoints.
      // Idle work can precede the batch but must not split it into tasks.
      (worker?.runTask ?? runTask)(() => {
        const batch = active;
        active = new Set();
        let delivered = false;
        for (const observer of batch) {
          if (delivered) (worker?.checkpoint ?? microtaskCheckpoint)();
          delivered = false;
          if (disposed || worker?.closed()) return;
          if (!observer.buffer.length || !observers.has(observer)) continue;
          const list = observer.buffer;
          observer.buffer = [];
          const options = {};
          if (observer.reportDrops) {
            let total = 0;
            for (const type of observer.types) total += dropped.get(type) ?? 0;
            options.droppedEntriesCount = total;
            observer.reportDrops = false;
          }
          const args = [entryList(list), observer.wrapper, exposeRecord(options)];
          if (worker) worker.call(observer.callback, observer.wrapper, args);
          else animationTiming.invoke('user-callback', 'PerformanceObserverCallback', currentErrorLocation(),
            observer.callback, () => callPage(observer.callback, observer.wrapper, args));
          delivered = true;
        }
      });
    }
    const notify = (recorded) => {
      const {entryType, duration} = entryState(recorded);
      for (const observer of observers) {
        if (!observer.types.has(entryType) || entryType === 'event' && duration < observer.eventThreshold) continue;
        observer.buffer.push(recorded);
        schedule(observer);
      }
    };
    const record = (recorded) => {
      entries.push(recorded);
      if (entries.length > 10_000) {
        const firstUserEntry = entries.findIndex(item => {
          const type = entryState(item).entryType;
          return type === 'mark' || type === 'measure';
        });
        if (firstUserEntry >= 0) {
          countDrop(entryState(entries[firstUserEntry]).entryType);
          latestMarks = null;
          entries.splice(firstUserEntry, 1);
        }
      }
      notify(recorded);
      return recorded;
    };
    const longTasks = includeNavigation ? createLongTaskTiming(PerformanceEntry, entryData, timingClock, notify,
      () => timingRealm.inputValueIntrinsics, countDrop, hooks.frames?.self) : null;
    const lifecycle = includeNavigation && createPageLifecycleTiming({
      PerformanceEntry, entryData, clock:timingClock, record, notify, countDrop, global:() => timingRealm.inputValueIntrinsics,
    });
    if (lifecycle) lifecycle.visibilityChange(!prerendering && hooks.tabVisible?.() !== false);
    const paint = includeNavigation && createPaintTiming(PerformanceEntry, entryData, timingClock, record, () => timingRealm.inputValueIntrinsics, isolated);
    if (paint && hooks.initialPaint) for (const args of hooks.initialPaint) paint.add(...args);
    const histories = new Map();
    if (longTasks) histories.set('longtask', longTasks.buffer);
    function queueEntry(entry, capacity) {
      const type = entryState(entry).entryType;
      let history = histories.get(type);
      if (!history) histories.set(type, history = []);
      if (history.length < capacity) history.push(entry);
      else countDrop(type);
      notify(entry);
    }
    const frameTiming = includeNavigation && {
      PerformanceEntry, entryData, clock:timingClock, queueEntry, document, paint,
      global:() => timingRealm.inputValueIntrinsics, wrap:node => timingRealm.wrap(node),
      readOnlyRect:rect => observerRectFrom(rect), active:() => realm.hooks.documentActive(document),
    };
    const layoutShift = includeNavigation && createLayoutShiftTiming(frameTiming);
    const softNavigation = includeNavigation && createSoftNavigationTiming({
      ...frameTiming, record, notify, countDrop, topLevel:!hooks.frames?.parent,
      advance:() => { navigationId += navigationIncrement; },
      observe:callback => new window.MutationObserver(callback),
    });
    const contentPaint = includeNavigation && createContentPaintTiming({...frameTiming, softNavigation});
    const eventTiming = includeNavigation && createEventTiming({
      ...frameTiming, record, notify, softNavigation,
      requestFrame(flush) {
        if (animationFrames) animationFrames.requestService();
        else hostSetTimeout(flush, 16);
      },
    });
    const frameObserver = includeNavigation && createLongAnimationFrameTiming({
      ...frameTiming, record, notify, countDrop, currentWindow:() => pageGlobal,
      owner:hooks.frames?.self, windowFor:handle => messaging.proxyFor(handle), targetOf:eventTargets.targetOf,
      visible:() => !disposed && !hiddenForHistory && !prerendering && hooks.tabVisible?.() !== false,
      renderingPending:() => animationFrames?.pending || hooks.framePending?.(),
      callbacksPending:() => !!animationFrames?.pending,
    });
    function recordFrame(frame) {
      frameObserver.present(frame);
      if (frame.presented != null) eventTiming.frame(timingClock.relative(frame.presented));
      layoutShift.frame(frame);
      contentPaint.frame(frame);
    }
    const initialFrame = includeNavigation && hooks.takeInitialFrame?.();
    if (initialFrame) recordFrame(initialFrame);
    let resourceLimit = 250, resourceCount = 0, overflow = null;
    function recordResource(timing) {
      const entry = navigation.resourceEntry(timing);
      // Observers receive even those entries that exceed the timeline buffer.
      notify(entry);
      if (!overflow && resourceCount < resourceLimit) {
        entries.push(entry);
        resourceCount++;
        return;
      }
      countDrop("resource");
      if (overflow) { overflow.push(entry); return; }
      overflow = [entry];
      hostSetTimeout(() => (worker?.runTask??runTask)(() => {
        if(disposed||worker?.closed())return;
        // Resource Timing §4.4. A listener can clear the primary buffer,
        // change its capacity and add synchronous entries to the secondary
        // buffer. Repeat only as long as the excess queue actually shrinks.
        while (overflow.length) {
          const before = overflow.length;
          if (resourceCount >= resourceLimit) {
            if(worker)worker.resourceBufferFull();
            else eventTargets.dispatchTrusted(platform.performance, timingRealm.wrapEvent(new window.Event("resourcetimingbufferfull")));
          }
          const count = Math.max(0, Math.min(overflow.length, resourceLimit - resourceCount));
          for (let i = 0; i < count; i++) entries.push(overflow[i]);
          resourceCount += count;
          overflow.splice(0,count);
          if (overflow.length >= before) break;
        }
        overflow = null;
      }), 0);
    }
    // A named measure uses the last mark in chronological order, even
    // when explicit start times were recorded out of order. Build the
    // lookup only for timelines that actually measure named intervals.
    let latestMarks = null;
    function clearUserEntries(type, name) {
      // Web IDL conversion may itself change the timeline. Perform it once
      // before scanning, even for an empty timeline.
      if (name !== undefined) name = timingName(name, 1);
      if (type === 'mark' && latestMarks) {
        if (name === undefined) latestMarks.clear();
        else latestMarks.delete(name);
      }
      let kept = 0;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i], state = entryState(entry);
        if (state.entryType === type && (name === undefined || state.name === name)) continue;
        if (kept !== i) entries[kept] = entry;
        kept++;
      }
      entries.length = kept;
    }
    function indexMark({name, startTime}) {
      if (startTime > (latestMarks.get(name) ?? -Infinity)) latestMarks.set(name, startTime);
    }
    function markTime(value) {
      if (typeof value === 'number') {
        if (value < 0 || !Number.isFinite(value)) throw timingError('Invalid measure timestamp');
        return value;
      }
      if (NAVIGATION_TIMING_FIELDS.includes(value)) {
        // User Timing §4.2 checks the global before looking up a named mark.
        if (!includeNavigation) throw timingError('Navigation timing requires a Window');
        const time = legacy.read(value);
        if (!time) throw new timingRealm.inputValueIntrinsics.DOMException('Navigation event has not occurred', 'InvalidAccessError');
        return time - timingStart;
      }
      if (!latestMarks) {
        latestMarks = new Map();
        for (const candidate of entries) {
          const state = entryState(candidate);
          if (state.entryType === 'mark') indexMark(state);
        }
      }
      const time = latestMarks.get(value);
      if (time === undefined) throw new timingRealm.inputValueIntrinsics.DOMException("Unknown performance mark", "SyntaxError");
      return time;
    }
    function measureBoundary(value) {
      return value === undefined || typeof value === 'number' ? value : timingName(value, 1);
    }
    const byStart = (a, b) => entryState(a).startTime - entryState(b).startTime;
    const chronological = (list) => exposeArray(list.sort(byStart));
    const recordsByList = new WeakMap();
    function listRecords(receiver, argumentCount = 1) {
      const records = recordsByList.get(receiver);
      if (!records) throw new timingRealm.inputValueIntrinsics.TypeError("Illegal invocation");
      if (!argumentCount) throw new timingRealm.inputValueIntrinsics.TypeError("Missing required argument");
      return records;
    }
    class PerformanceObserverEntryList {
      constructor() { throw timingError("Illegal constructor"); }
      getEntries() { return exposeArray([...listRecords(this)]); }
      getEntriesByType(type) {
        const records = listRecords(this, arguments.length);
        type = timingName(type, 1);
        return exposeArray(records.filter(entry => entryState(entry).entryType === type));
      }
      getEntriesByName(name, type = undefined) {
        const records = listRecords(this, arguments.length);
        name = timingName(name, 1);
        if (type !== undefined) type = timingName(type, 1);
        return exposeArray(records.filter(entry => entryState(entry).name === name && (type === undefined || entryState(entry).entryType === type)));
      }
    }
    const entryList = (records) => {
      const list = Object.create(PerformanceObserverEntryList.prototype);
      // Keep the private list independent of page Array prototype changes.
      recordsByList.set(list, records.sort(byStart));
      return list;
    };
    const legacy = includeNavigation && legacyNavigationTiming(
      timingStart, timingMarks, hooks.navigationTiming, timingError, exposeRecord);
    const performance = {
      now: pageNow,
      timeOrigin: documentTimeOrigin,
      ...(legacy && {timing:legacy.timing.instance, navigation:legacy.navigation.instance}),
      mark(name, options = undefined) {
        const mark = makeMark(PerformanceMark.prototype, timingName(name, arguments.length), options);
        if (latestMarks) indexMark(entryState(mark));
        return record(mark);
      },
      measure(name, start = undefined, end = undefined) {
        name = timingName(name, arguments.length);
        let detail, duration, from, to;
        const options = start != null && (typeof start === 'object' || typeof start === 'function');
        if (options) {
          // Read dictionary members once in Web IDL order.
          detail = start.detail;
          const rawDuration = start.duration;
          if (rawDuration !== undefined) {
            duration = bindingNumber(rawDuration, timingRealm, 'duration');
            if (!Number.isFinite(duration)) throw timingError('Invalid duration');
          }
          to = measureBoundary(start.end);
          from = measureBoundary(start.start);
        } else if (start != null) {
          from = timingName(start, 1);
        }
        if (end !== undefined) {
          const endMark = timingName(end, 1);
          if (options && (detail !== undefined || duration !== undefined || to !== undefined || from !== undefined))
            throw timingError('Cannot combine measure options and an end mark');
          to = endMark;
        }
        if (from === undefined && to === undefined && (duration !== undefined || detail !== undefined))
          throw timingError('A start or end is required');
        if (from !== undefined && to !== undefined && duration !== undefined)
          throw timingError('Cannot specify start, end and duration together');
        let endTime = to === undefined ? undefined : markTime(to);
        const startTime = from !== undefined ? markTime(from) : duration === undefined ? 0 : endTime - duration;
        if (endTime === undefined) endTime = duration === undefined ? pageNow() : startTime + duration;
        return record(userEntry(PerformanceMeasure.prototype, 'measure', name, startTime, endTime - startTime, detail));
      },
      clearMarks(name = undefined) {
        clearUserEntries('mark', name);
      },
      clearMeasures(name = undefined) {
        clearUserEntries('measure', name);
      },
      clearResourceTimings() {
        let kept = 0;
        for (const item of entries) if (entryState(item).entryType !== "resource") entries[kept++] = item;
        entries.length = kept;
        resourceCount = 0;
      },
      setResourceTimingBufferSize(maxSize) {
        if (!arguments.length) throw new timingRealm.inputValueIntrinsics.TypeError("A buffer size is required");
        resourceLimit = +maxSize >>> 0;
      },
      getEntries: () => chronological([...entries]),
      getEntriesByType(type) {
        type = timingName(type, arguments.length);
        return chronological(entries.filter(candidate => entryState(candidate).entryType === type));
      },
      getEntriesByName(name, type = undefined) {
        name = timingName(name, arguments.length);
        if (type !== undefined) type = timingName(type, 1);
        return chronological(entries.filter(candidate => entryState(candidate).name === name
          && (type === undefined || entryState(candidate).entryType === type)));
      },
      toJSON: () => exposeRecord(legacy
        ? {timeOrigin:documentTimeOrigin, timing:legacy.timing.instance, navigation:legacy.navigation.instance}
        : {timeOrigin:documentTimeOrigin}),
    };
    if (includeNavigation) Object.defineProperties(performance, {
      memory:{get() { return performanceMemory.snapshot(); }, enumerable:true, configurable:true},
      eventCounts:{get() { return eventTiming.counts; }, enumerable:true, configurable:true},
      interactionCount:{get() { return eventTiming.interactionCount(); }, enumerable:true, configurable:true},
    });
    function PerformanceObserver(callback) {
      if (!new.target) throw timingError("Constructor PerformanceObserver requires 'new'");
      if (typeof callback !== "function") throw timingError("PerformanceObserver: callback is not a function");
      performanceObserverStates.set(this, { callback, wrapper:this, mode:null, types:new Set(), buffer:[], reportDrops:false,
        observers, entries, histories, schedule, eventThreshold });
    }
    function observerState(receiver) {
      const state = performanceObserverStates.get(receiver);
      if (!state) throw new timingRealm.inputValueIntrinsics.TypeError("Illegal invocation");
      return state;
    }
    function observerTypes(sequence) {
      const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');
      const method = object(sequence) && sequence[Symbol.iterator];
      if (typeof method !== 'function') throw timingError('Expected a sequence of entry types');
      const iterator = Reflect.apply(method, sequence, []);
      if (!object(iterator)) throw timingError('Expected an iterator');
      const next = iterator.next, types = [];
      if (typeof next !== 'function') throw timingError('Expected iterator.next');
      // Convert each item before requesting the next one. A failed
      // conversion must not consume the rest of the author's iterator.
      while (true) {
        const step = Reflect.apply(next, iterator, []);
        if (!object(step)) throw timingError('Expected an iterator result');
        if (step.done) return types;
        types.push(timingName(step.value, 1));
      }
    }
    const observerMethods = {
      observe(options = undefined) {
        const state = observerState(this);
        const buffered = Boolean(options?.buffered);
        const rawThreshold = options?.durationThreshold;
        const threshold = rawThreshold === undefined ? eventThreshold : bindingNumber(rawThreshold, timingRealm, 'durationThreshold');
        if (!Number.isFinite(threshold)) throw timingError('Invalid duration threshold');
        const entryTypes = options?.entryTypes;
        const types = entryTypes === undefined ? undefined : observerTypes(entryTypes);
        const value = options?.type;
        const type = value === undefined ? undefined : timingName(value, 1);
        if ((type === undefined) === (types === undefined))
          throw timingError('Specify either type or entryTypes');
        // The first call fixes the mode even for unsupported entry types.
        // disconnect() clears registrations, but preserves this choice.
        const mode = types ? 'multiple' : 'single';
        if (state.mode && state.mode !== mode)
          throw new timingRealm.inputValueIntrinsics.DOMException('Cannot switch observer modes', 'InvalidModificationError');
        state.mode = mode;
        if (types) {
          const supported = types.filter(name => SUPPORTED.includes(name));
          if (!supported.length) return;
          state.types = new Set(supported);
        } else {
          if (!SUPPORTED.includes(type)) return;
          state.types.add(type);
          if (type === 'event') state.eventThreshold = Math.max(16, threshold);
        }
        state.reportDrops = true;
        state.observers.add(state);
        if (buffered && mode === 'single') {
          const history = state.histories.get(type) ?? state.entries;
          for (const existing of history) {
            const data = entryState(existing);
            if (data.entryType === type && (type !== 'event' || data.duration >= state.eventThreshold)) state.buffer.push(existing);
          }
          if (state.buffer.length) state.schedule(state);
        }
      },
      disconnect() {
        const state = observerState(this);
        state.observers.delete(state);
        state.types.clear();
        state.buffer.length = 0;
      },
      takeRecords() {
        const state = observerState(this), records = state.buffer;
        state.buffer = [];
        return exposeArray(records);
      },
    };
    Object.defineProperty(PerformanceObserver, "prototype", {writable:false});
    Object.defineProperties(PerformanceObserver.prototype, Object.getOwnPropertyDescriptors(observerMethods));
    for (const {prototype, name} of [PerformanceObserver, PerformanceObserverEntryList]) {
      Object.defineProperty(prototype, Symbol.toStringTag, {value:name, configurable:true});
      for (const key of [...Object.getOwnPropertyNames(prototype).filter(k => k !== 'constructor').sort(), 'constructor']) {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
        delete prototype[key];
        Object.defineProperty(prototype, key, {...descriptor, enumerable:key !== 'constructor'});
      }
    }
    // Array intrinsics are installed after the timing interfaces. Keep the
    // registration list private even if page code changes Array.prototype.
    let supportedTypes;
    Object.defineProperty(PerformanceObserver, "supportedEntryTypes", Object.getOwnPropertyDescriptor({
      get supportedEntryTypes() { return supportedTypes ??= Object.freeze(exposeArray([...SUPPORTED])); },
    }, 'supportedEntryTypes'));
    return { performance, PerformanceEntry, PerformanceMark, PerformanceMeasure, PerformanceObserver, PerformanceObserverEntryList, recordResource,
      longTasks, layoutShift, contentPaint, eventTiming, frameObserver, softNavigation, recordFrame,
      lifecycle, beginRestoration() {
        navigationId += navigationIncrement;
        return pageNow();
      },
      PerformancePaintTiming:paint?.PerformancePaintTiming, recordPaint:paint?.add,
      PerformanceTiming:legacy?.timing?.Interface, PerformanceNavigation:legacy?.navigation?.Interface,
      PerformanceResourceTiming:navigation?.PerformanceResourceTiming,PerformanceNavigationTiming:navigation?.PerformanceNavigationTiming,
      PerformanceServerTiming:navigation.PerformanceServerTiming,
      PerformanceTimingConfidence:navigation.PerformanceTimingConfidence,
      navigationFinished(){if(includeNavigation)notify(navigation.entry);},
    };
  }

  function networkApi() {
    networkContext=createNetworkContext({fetchPolicy:contentPolicy.fetchPolicy,global:()=>pageGlobal??globalThis,baseUrl:()=>document.baseURI||document.URL,
      clientOrigin:()=>idbOrigin,
      transport(request, upload, kind) {
        const started = hostPerformance.now();
        const source=initiatorUrl();
        const pending = hooks.pageFetch(request, upload);
        // The body can finish well after the response promise has settled.
        // Do not tee or consume it just to measure decoded bytes.
        pending.finished?.then(timing => {
          if (!disposed && timing) userTiming.recordResource({name:request.url, initiatorUrl:source, kind, started, ...timing});
        }, () => {});
        return pending;
      },
      lookupBlob:url=>mediaScope?.lookup(url),blobs,formData,abortSignals,isAlive:()=>!disposed,
      afterTask:()=>hooks.afterTask(),reportError:text=>{consoleEntries.push({level:'error',text});hooks.consoleMessage?.('error',text);},
    });
    const baseUrl=()=>document.baseURI||document.URL;
    xhrContext=createXMLHttpRequest({global:()=>pageGlobal??globalThis,eventTargets,Event,
      syncTransport:hooks.syncTransport,syncOptions:{contentPolicy,lookupBlob:url=>mediaScope?.lookup(url),
        recordResource:timing=>userTiming.recordResource({...timing,initiatorUrl:initiatorUrl()})},
      pause:call => animationTiming.pause(call),
      acceptCookies:hooks.acceptCookies,
      progressEvent:(type,init)=>new api.ProgressEvent(type,init),pageFetch:(url, init, upload)=>networkContext.fetch(url,init,upload,"xmlhttprequest"),parseURL,
      schedule,cancel,runTask,blobs,nodeOf,isAlive:()=>!disposed,
      serializeDocument:document=>new window.XMLSerializer().serializeToString(document),
      parseDocument:({bytes,responseType,metadata,url})=>{
        if(metadata.essence!=='text/html'&&!isXMLMimeType(metadata.essence))return null;
        parserWindow??=createInertWindow(document.URL);
        const parsed=xhrDocumentResponse({bytes,responseType,metadata,url,sourceDocument:document,window:parserWindow});
        return parsed?realm.wrap(parsed):null;
      },
    });
    eventSources=createEventSources({realm,eventTargets,Event,DOMException,runTask,parseURL,pageFetch:networkContext.fetch});
    sockets=createWebSockets({allowConnect:contentPolicy.allowConnect,realm,eventTargets,Event,DOMException,runTask,baseUrl,blobs,transport:hooks.webSockets});
    return {
      ...networkContext.interfaces,
      ...xhrContext.interfaces,
      FileReader:fileReaderInterface({EventTarget:eventTargets.EventTarget,realm,window,runTask,
        createProgressEvent:(type,init)=>new api.ProgressEvent(type,init)}),
      WebSocket:sockets.WebSocket,
      WebSocketStream:sockets.WebSocketStream,WebSocketError:sockets.WebSocketError,
      EventSource:eventSources.EventSource,
      stop() {
        navigationAPI.abort();
        eventSources.cancelRequests();
        networkContext.stop();
      },
      ...abortSignals.interfaces,...observables.interfaces,
      FormData:formData.FormData,
      FormDataEvent:formData.FormDataEvent,
      Blob:blobs.Blob,
      File:formData.File,
      FileList:realm.fileLists.FileList,
      DOMException,
    };
  }

  /**
   * Interface objects that exist for `instanceof` and feature checks. Each
   * is an illegal constructor whose Symbol.hasInstance tests the real node.
   */
  function typeCheckInterfaces() {
    const make = (name, test, tags=null) => {
      const target = function () {
        throw new TypeError("Illegal constructor");
      };
      const Interface=tags?htmlConstructor(target,tags):target;
      Object.defineProperty(Interface, "name", { value: name });
      Object.defineProperty(Interface, Symbol.hasInstance, {
        value(value) {
          // A subclass of a built-in element has its own prototype brand.
          if(this!==Interface)return Function.prototype[Symbol.hasInstance].call(this,value);
          if (value === pageGlobal) return name === "Window" || name === "EventTarget";
          const node = nodeOf(value);
          return Boolean(node) && test(node);
        },
      });
      return Interface;
    };
    const interfaces = {
      Window: WindowInterface,
      EventTarget: eventTargets.EventTarget,
      Comment: CommentInterface,
      CDATASection: CDATASectionInterface,
      ProcessingInstruction: ProcessingInstructionInterface,
      DocumentType: DocumentTypeInterface,
      ShadowRoot: make("ShadowRoot", (node) => node instanceof window.ShadowRoot),
      SVGElement: make("SVGElement", (node) => node.namespaceURI === SVG_NAMESPACE),

      HTMLUnknownElement: make("HTMLUnknownElement", isUnknownElement),
      MathMLElement: make("MathMLElement", (node) => node.namespaceURI === MATHML_NAMESPACE),
      MathMLAnchorElement: make("MathMLAnchorElement",node=>node.namespaceURI===MATHML_NAMESPACE&&node.localName==='a'),
    };
    interfaces.ShadowRoot.prototype = realm.shadowRootPrototype;
    Object.defineProperty(realm.shadowRootPrototype, "constructor", {value: interfaces.ShadowRoot, writable: true, configurable: true});
    interfaces.SVGElement.prototype = svgPrototype;
    Object.defineProperty(svgPrototype, "constructor", { value: interfaces.SVGElement, writable: true, configurable: true });
    for (const [name, parent, tag] of svgElementInterfaces) {
      const Interface = { [name]: function () { throw new (realm.inputValueIntrinsics?.TypeError ?? TypeError)("Illegal constructor"); } }[name];
      Object.setPrototypeOf(Interface, interfaces[parent]);
      // SVGElement has a custom namespace-wide instanceof check. Derived
      // interfaces use their actual prototype chain for the narrower brand.
      Object.defineProperty(Interface, Symbol.hasInstance, { value: Function.prototype[Symbol.hasInstance] });
      Object.setPrototypeOf(Interface.prototype, interfaces[parent].prototype);
      interfaces[name] = Interface;
      if (tag) svgTags.set(tag, Interface.prototype);
    }
    installElementReflection(interfaces.SVGAElement.prototype,realm,nodeOf,realmOf,'svg:a');
    svgAnimationPrototype = interfaces.SVGAnimationElement.prototype;
    const animationNode = receiver => {
      const node = nodeOf(receiver);
      if (!(node instanceof window.SVGAnimationElement)) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node;
    };
    for (const event of ["begin", "repeat", "end"])
      defineEventHandlerProperty(interfaces.SVGAnimationElement.prototype, event + "Event", animationNode, () => realm, "on" + event);
    Object.defineProperty(interfaces.SVGAnimationElement.prototype, "targetElement", {
      configurable: true, enumerable: true,
      get() {
        const node = animationNode(this);
        if (!node.isConnected) return null;
        const href = node.getAttribute("href") ?? node.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        let target = node.parentElement;
        if (href) {
          const doc = node.ownerDocument;
          let url;
          try { url = parseDocumentURL(href, documentBaseURL(doc), documentEncoding(doc)); }
          catch { return null; }
          if (!href.startsWith("#") && url.href.split("#", 1)[0] !== doc.URL.split("#", 1)[0]) return null;
          const fragment = url.hash.slice(1);
          if (!fragment) return null;
          let id;
          try { id = decodeURIComponent(fragment); } catch { id = fragment; }
          target = node.getRootNode().getElementById(id);
        }
        return target?.namespaceURI === SVG_NAMESPACE ? realm.wrap(target) : null;
      },
    });
    for (const [prototype, namespace, tag] of [
      [elementInterfacePrototypes.get("HTMLImageElement"), HTML_NAMESPACE, "img"],
      [interfaces.SVGImageElement.prototype, SVG_NAMESPACE, "image"],
    ]) {
      const receiver = self => {
        const node = nodeOf(self);
        if (node?.namespaceURI !== namespace || node.localName !== tag)
          throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        return node;
      };
      if(namespace===SVG_NAMESPACE) {
        disposeSvgImageLoading=installImageDecode(prototype,receiver,node=>hooks.touch(node),imageEncodingError);
      }
      Object.defineProperty(prototype, "decoding", {
        configurable: true, enumerable: true,
        get() {
          const keyword = receiver(this).getAttribute("decoding")?.toLowerCase();
          return keyword === "async" || keyword === "sync" ? keyword : "auto";
        },
        set(value) {
          receiver(this);
          setElementAttribute.call(this, "decoding", encodingString(value,
            (_name, message) => new realm.inputValueIntrinsics.TypeError(message)));
        },
      });
    }
    installCrossOrigin(interfaces.SVGImageElement.prototype, SVG_NAMESPACE, ["image"]);
    installCrossOrigin(interfaces.SVGFEImageElement.prototype, SVG_NAMESPACE, ["feImage"]);
    installCrossOrigin(interfaces.SVGScriptElement.prototype, SVG_NAMESPACE, ["script"]);
    const numberValues = new WeakMap();
    function checkSVGNumber(receiver) {
      if (!numberValues.has(receiver)) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    }
    class SVGNumber {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get value() { checkSVGNumber(this); return numberValues.get(this).data[0]; }
      set value(input) {
        checkSVGNumber(this);
        if (typeof input === "bigint" || typeof input === "symbol")
          throw new realm.inputValueIntrinsics.TypeError("Expected a finite float");
        const value = Math.fround(+input);
        if (!Number.isFinite(value)) throw new realm.inputValueIntrinsics.TypeError("Expected a finite float");
        const record = numberValues.get(this);
        if (record.write) record.write(0, value);
        else record.data[0] = value;
      }
    }
    function createNumber(value) {
      const result = Object.create(SVGNumber.prototype);
      numberValues.set(result, {data:[value],svgFloat:true});
      return result;
    }
    interfaces.SVGNumber = SVGNumber;
    Object.defineProperty(interfaces.SVGSVGElement.prototype, "createSVGNumber", {
      enumerable: true, configurable: true, writable: true,
      value: {createSVGNumber() {
        const node = nodeOf(this);
        if (node?.namespaceURI !== SVG_NAMESPACE || node.localName !== "svg")
          throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        return createNumber(0);
      }}.createSVGNumber,
    });
    const svgMatrix = svgMatrixInterface(realm, DOMException);
    interfaces.SVGMatrix = svgMatrix.SVGMatrix;
    for(const method of ['getBBox','getCTM','getScreenCTM']){
      Object.defineProperty(interfaces.SVGGraphicsElement.prototype,method,{
        configurable:true,writable:true,enumerable:true,value:{[method](options=undefined){
          const element=nodeOf(this);
          if(!(element instanceof window.SVGGraphicsElement)&&
              !(element?.namespaceURI===SVG_NAMESPACE&&element.localName==='a'))
            throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
          if(method==='getBBox'){
            if(options!=null&&typeof options!=='object'&&typeof options!=='function')
              throw new realm.inputValueIntrinsics.TypeError('Expected a bounding box dictionary');
            const flags={clipped:!!options?.clipped,fill:options?.fill,markers:!!options?.markers,stroke:!!options?.stroke};
            flags.fill=flags.fill===undefined||!!flags.fill;
            const bounds=hooks.svgGeometry?.(element,method,flags);
            return new PageRect(...(bounds??[]));
          }
          const values=hooks.svgGeometry?.(element,method);
          const result=svgMatrix.create();
          if(values)svgMatrix.replace(result,values);
          return result;
        }}[method],
      });
    }
    installSvgTransform(interfaces, realm, nodeOf, window, svgMatrix, ElementInterface.prototype.setAttribute);
    const svgAngle = svgAngleInterface(realm, DOMException);
    interfaces.SVGAngle = svgAngle.Interface;
    const markerAngles = new WeakMap(), animatedAngles = new WeakMap();
    const anglePair = receiver => {
      const pair = animatedAngles.get(receiver);
      if (!pair) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return pair;
    };
    class SVGAnimatedAngle {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get baseVal() { return anglePair(this).base; }
      get animVal() { return anglePair(this).animated; }
    }
    interfaces.SVGAnimatedAngle = SVGAnimatedAngle;
    const setSvgAttribute = ElementInterface.prototype.setAttribute;
    installSvgNumericLists(interfaces, realm, nodeOf, window, geometry, setSvgAttribute,
      value => bindingNumber(value, realm, "SVG list index"), {create:createNumber, record:value=>numberValues.get(value)});
    installSvgViewBox(interfaces, realm, nodeOf, window, geometry, setSvgAttribute);
    installSvgAspectRatio(interfaces, realm, nodeOf, window, setSvgAttribute, value => bindingNumber(value, realm, "SVG aspect ratio"));
    installSvgStringLists(interfaces, realm, nodeOf, window, setSvgAttribute, value => bindingNumber(value, realm, "SVG list index"));
    const animatedStates = new WeakMap();
    function animatedState(receiver, type) {
      const state = animatedStates.get(receiver);
      if (!state || state.type !== type) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return state;
    }
    function animatedScalar(type, convert) {
      return { [type]: class {
        constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
        get baseVal() { return animatedState(this, type).native.baseVal; }
        get animVal() {
          const state=animatedState(this,type);
          if((type==='SVGAnimatedNumber'||type==='SVGAnimatedBoolean')&&state.element){
            const animated=svgTiming?.value(nodeOf(state.element),state.attribute);
            if(animated!=null)return type==='SVGAnimatedBoolean'?animated==='true':Math.fround(Number(animated));
          }
          return state.native.animVal;
        }
        set baseVal(value) {
          const {element, attribute, write} = animatedState(this, type);
          if (write) write(value);
          else setSvgAttribute.call(element, attribute, convert(value));
        }
      } }[type];
    }
    interfaces.SVGAnimatedString = animatedScalar("SVGAnimatedString", value => value);
    interfaces.SVGAnimatedInteger = animatedScalar("SVGAnimatedInteger", value => value | 0);
    interfaces.SVGAnimatedBoolean = animatedScalar("SVGAnimatedBoolean", Boolean);
    interfaces.SVGAnimatedNumber = animatedScalar("SVGAnimatedNumber", value => {
      const number = Math.fround(+value);
      if (!Number.isFinite(number)) throw new realm.inputValueIntrinsics.TypeError("Expected a finite float");
      return number;
    });
    // SVGElement overrides Element.className with a live, read-only
    // SVGAnimatedString. The reflected content attribute is still "class".
    const classNames=new WeakMap();
    Object.defineProperty(svgPrototype,'className',{configurable:true,enumerable:true,get(){
      const node=nodeOf(this);
      if(node?.namespaceURI!==SVG_NAMESPACE)throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      let value=classNames.get(node);
      if(!value){
        value=Object.create(interfaces.SVGAnimatedString.prototype);
        const native={
          get baseVal(){return node.getAttributeNS(null,'class')??'';},
          get animVal(){return svgTiming?.value(node,'class')??this.baseVal;}
        };
        animatedStates.set(value,{type:'SVGAnimatedString',native,element:this,attribute:'class'});
        classNames.set(node,value);
      }
      return value;
    }});
    const hrefWrappers = new WeakMap();
    const xlinkNamespace = "http://www.w3.org/1999/xlink";
    const setNamespaced = ElementInterface.prototype.setAttributeNS;
    for (const [name, tags] of [
      ["SVGUseElement", ["use"]], ["SVGImageElement", ["image"]], ["SVGScriptElement", ["script"]],
      ["SVGPatternElement", ["pattern"]], ["SVGMPathElement", ["mpath"]], ["SVGTextPathElement", ["textPath"]],
      ["SVGGradientElement", ["linearGradient", "radialGradient"]], ["SVGFEImageElement", ["feImage"]],
      ["SVGFilterElement", ["filter"]], ["SVGAElement", ["a"]],
    ]) {
      Object.defineProperty(interfaces[name].prototype, "href", {
        enumerable: true, configurable: true,
        get() {
          const node = nodeOf(this);
          if (node?.namespaceURI !== SVG_NAMESPACE || !tags.includes(node.localName))
            throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
          let wrapper = hrefWrappers.get(node);
          if (!wrapper) {
            wrapper = Object.create(interfaces.SVGAnimatedString.prototype);
            const native = {
              get baseVal() { return node.getAttributeNS(null, "href") ?? node.getAttributeNS(xlinkNamespace, "href") ?? ""; },
              get animVal() { return this.baseVal; },
            };
            animatedStates.set(wrapper, {type:"SVGAnimatedString", native, write: value => {
              if (!node.hasAttributeNS(null, "href") && node.hasAttributeNS(xlinkNamespace, "href"))
                setNamespaced.call(this, xlinkNamespace, "xlink:href", value);
              else setSvgAttribute.call(this, "href", value);
            }});
            hrefWrappers.set(node, wrapper);
          }
          return wrapper;
        },
      });
    }
    const svgScalarNumbers = {
      stop: ["offset"],
      feOffset: ["dx", "dy"],
      feDropShadow: ["dx", "dy"],
      feTurbulence: ["seed"],
      feConvolveMatrix: ["bias", "divisor"],
      feDiffuseLighting: ["surfaceScale", "diffuseConstant"],
      feDisplacementMap: ["scale"],
      feSpecularLighting: ["specularConstant", "specularExponent", "surfaceScale"],
      fePointLight: ["x", "y", "z"],
      feDistantLight: ["azimuth", "elevation"],
      feSpotLight: ["x", "y", "z", "pointsAtX", "pointsAtY", "pointsAtZ", "specularExponent", "limitingConeAngle"],
    };
    const filterIntegers = {feConvolveMatrix: ["targetX", "targetY"], feTurbulence: ["numOctaves"]};
    const geometryTags = svgElementInterfaces.filter(([, parent]) => parent === "SVGGeometryElement").map(([, , tag]) => tag);
    const geometryElement=receiver=>{
      const element=nodeOf(receiver);
      if(element?.namespaceURI!==SVG_NAMESPACE||!geometryTags.includes(element.localName))
        throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return element;
    };
    installPathData(interfaces.SVGPathElement.prototype,realm,geometryElement,ElementInterface.prototype,
      value=>bindingNumber(value,realm,'SVG path coordinate'));
    Object.defineProperties(interfaces.SVGGeometryElement.prototype,{
      getTotalLength:{configurable:true,writable:true,enumerable:true,value:function getTotalLength(){
        return Math.fround(hooks.svgGeometry?.(geometryElement(this),'getTotalLength')??0);
      }},
      getPointAtLength:{configurable:true,writable:true,enumerable:true,value:function getPointAtLength(distance){
        const element=geometryElement(this);
        const n=Math.fround(bindingNumber(distance,realm,'distance'));
        if(!Number.isFinite(n))throw new realm.inputValueIntrinsics.TypeError('Expected a finite distance');
        const value=hooks.svgGeometry?.(element,'getPointAtLength',n);
        if(!value)throw new DOMException('Cannot find a point on an empty path','InvalidStateError');
        const point=geometry.createSVGPoint();
        point.x=value.x;point.y=value.y;
        return point;
      }},
    });
    const svgPointInit=point=>{
      if(point!=null&&typeof point!=='object'&&typeof point!=='function')
        throw new realm.inputValueIntrinsics.TypeError('Expected a DOMPointInit dictionary');
      const coords={};
      for(const name of ['w','x','y','z']){
        const value=point?.[name];
        coords[name]=value===undefined?(name==='w'?1:0):bindingNumber(value,realm,name);
      }
      return coords;
    };
    for(const method of ['isPointInFill','isPointInStroke']){
      Object.defineProperty(interfaces.SVGGeometryElement.prototype,method,{
        configurable:true,writable:true,enumerable:true,value:{[method](point=undefined){
          const element=geometryElement(this);
          const coords=svgPointInit(point);
          return !!hooks.svgGeometry?.(element,method,coords);
        }}[method],
      });
    }
    for(const method of ['getNumberOfChars','getComputedTextLength','getSubStringLength','getStartPositionOfChar',
      'getEndPositionOfChar','getExtentOfChar','getRotationOfChar','getCharNumAtPosition','selectSubString']){
      const arity=method==='getSubStringLength'||method==='selectSubString'?2:
        method==='getNumberOfChars'||method==='getComputedTextLength'||method==='getCharNumAtPosition'?0:1;
      const value={[method](first,second){
        const element=nodeOf(this);
        if(element?.namespaceURI!==SVG_NAMESPACE||!['text','tspan','textPath'].includes(element.localName))
          throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
        if(arguments.length<arity)throw new realm.inputValueIntrinsics.TypeError('Missing character argument');
        const options=method==='getCharNumAtPosition'?svgPointInit(first):{};
        if(arity)options.index=bindingNumber(first,realm,'charnum')>>>0;
        if(arity===2)options.count=bindingNumber(second,realm,'nchars')>>>0;
        const result=hooks.svgGeometry?.(element,method,options);
        if(result==null){
          if(!arity)return method==='getCharNumAtPosition'?-1:0;
          throw new DOMException('The character index is out of range','IndexSizeError');
        }
        if(method==='selectSubString'){
          const [start,a,end,b]=result;
          realm.selection().setBaseAndExtent(realm.wrap(start),a,realm.wrap(end),b);
          return;
        }
        if(method==='getExtentOfChar')return new PageRect(...result);
        if(method==='getStartPositionOfChar'||method==='getEndPositionOfChar'){
          const point=geometry.createSVGPoint();
          [point.x,point.y]=result;
          return point;
        }
        return arity||method==='getComputedTextLength'?Math.fround(result):result;
      }}[method];
      Object.defineProperty(value,'length',{value:arity});
      Object.defineProperty(interfaces.SVGTextContentElement.prototype,method,{configurable:true,writable:true,enumerable:true,value});
    }
    const scalarWrappers = new WeakMap();
    for (const [name, , tag] of svgElementInterfaces) {
      const transferFunction = name === "SVGComponentTransferFunctionElement";
      const geometry = name === "SVGGeometryElement";
      if (!geometry && !transferFunction && tag !== "stop" && !name.startsWith("SVGFE")) continue;
      const numbers = geometry ? ["pathLength"] : transferFunction ? ["slope", "intercept", "amplitude", "exponent", "offset"] : svgScalarNumbers[tag] ?? [];
      const receiverTags = geometry ? geometryTags : transferFunction ? ["feFuncR", "feFuncG", "feFuncB", "feFuncA"] : [tag];
      const integers = filterIntegers[tag] ?? [];
      for (const key of ["in1", "in2", "result", "preserveAlpha", ...integers, ...numbers]) {
        if (key === "in2" && !["feBlend", "feComposite", "feDisplacementMap"].includes(tag)) continue;
        if (!Object.hasOwn(window[name]?.prototype ?? {}, key)) continue;
        const type = integers.includes(key) ? "SVGAnimatedInteger" : numbers.includes(key) ? "SVGAnimatedNumber" : key === "preserveAlpha" ? "SVGAnimatedBoolean" : "SVGAnimatedString";
        Object.defineProperty(interfaces[name].prototype, key, {
          enumerable: true, configurable: true,
          get() {
            const node = nodeOf(this);
            if (node?.namespaceURI !== SVG_NAMESPACE || !receiverTags.includes(node.localName))
              throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
            const native = node[key];
            let wrapper = scalarWrappers.get(native);
            if (!wrapper) {
              wrapper = Object.create(interfaces[type].prototype);
              animatedStates.set(wrapper, {type, native, element: this, attribute: key === "in1" ? "in" : key});
              scalarWrappers.set(native, wrapper);
            }
            return wrapper;
          },
        });
      }
    }
    // SVG numbers may be adjacent when the next sign or decimal point
    // unambiguously starts a second number (e.g. "3-2").
    const pairNumber = /[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/y;
    const pairSeparator = /[\t\n\r ]*(?:,[\t\n\r ]*)?/y;
    for(const key of ['k1','k2','k3','k4']){
      const cache=new WeakMap();
      Object.defineProperty(interfaces.SVGFECompositeElement.prototype,key,{enumerable:true,configurable:true,get(){
        const node=svgNode(this,'feComposite');
        if(cache.has(node))return cache.get(node);
        const value=Object.create(interfaces.SVGAnimatedNumber.prototype);
        const native={
          get baseVal(){
            const text=(node.getAttribute(key)??'').replace(/^[\t\n\r ]+|[\t\n\r ]+$/g,'');
            pairNumber.lastIndex=0;
            const number=pairNumber.test(text)&&pairNumber.lastIndex===text.length?Math.fround(Number(text)):0;
            return Number.isFinite(number)?number:0;
          },
          get animVal(){return this.baseVal;}
        };
        animatedStates.set(value,{type:'SVGAnimatedNumber',native,element:this,attribute:key});
        cache.set(node,value);
        return value;
      }});
    }
    function readNumberPair(text) {
      if (!text) return null;
      pairNumber.lastIndex = /^[\t\n\r ]*/.exec(text)[0].length;
      const first = pairNumber.exec(text);
      if (!first) return null;
      pairSeparator.lastIndex = pairNumber.lastIndex;
      pairSeparator.exec(text);
      const x = Math.fround(Number(first[0]));
      if (!Number.isFinite(x)) return null;
      if (pairSeparator.lastIndex === text.length) return [x,x];
      pairNumber.lastIndex = pairSeparator.lastIndex;
      const second = pairNumber.exec(text);
      if (!second) return null;
      pairSeparator.lastIndex = pairNumber.lastIndex;
      pairSeparator.exec(text);
      const y = Math.fround(Number(second[0]));
      return pairSeparator.lastIndex === text.length && Number.isFinite(y) ? [x,y] : null;
    }
    for (const [name, attribute, initial] of [
      ["SVGFEGaussianBlurElement","stdDeviation",0], ["SVGFEDropShadowElement","stdDeviation",2],
      ["SVGFEMorphologyElement","radius",0], ["SVGFETurbulenceElement","baseFrequency",0],
      ["SVGFEDiffuseLightingElement","kernelUnitLength",0], ["SVGFESpecularLightingElement","kernelUnitLength",0],
      ["SVGFEConvolveMatrixElement","kernelUnitLength",0], ["SVGFEConvolveMatrixElement","order",3],
    ]) {
      const integer = attribute === "order";
      const type = integer ? "SVGAnimatedInteger" : "SVGAnimatedNumber";
      const format = integer ? String : serializeFloat;
      // Positive markup integers are parsed through single precision. IDL
      // writes retain the exact signed long, including zero or negative values.
      const directWrites = integer || attribute === "stdDeviation" ? new WeakMap() : null;
      const rememberPair = (node, pair) => {
        directWrites.get(node)?.observer.disconnect();
        const observer = new window.MutationObserver(() => {
          observer.disconnect();
          if (directWrites.get(node)?.observer === observer) directWrites.delete(node);
        });
        observer.observe(node,{attributes:true,attributeFilter:[attribute]});
        directWrites.set(node,{pair,observer});
      };
      const convert = value => {
        const input = bindingNumber(value,realm,"SVG filter component");
        if (integer) return input | 0;
        const number = Math.fround(input);
        if (!Number.isFinite(number)) throw new realm.inputValueIntrinsics.TypeError("Expected a finite float");
        return number;
      };
      const read = node => {
        const direct = directWrites?.get(node);
        if (direct && !direct.observer.takeRecords().length) return direct.pair.slice();
        if (direct) { direct.observer.disconnect(); directWrites.delete(node); }
        const pair = readNumberPair(node.getAttribute(attribute));
        if (pair) {
          if (!integer) return pair;
          if (pair[0] >= 1 && pair[1] >= 1) return pair.map(n => Math.min(2147483647, Math.trunc(n)));
        }
        return [initial,initial];
      };
      if (attribute === "stdDeviation") {
        Object.defineProperty(interfaces[name].prototype,"setStdDeviation",{
          configurable:true, enumerable:true, writable:true,
          value: {setStdDeviation(x,y) {
            const node = nodeOf(this);
            if (!(node instanceof window[name]) || arguments.length < 2)
              throw new realm.inputValueIntrinsics.TypeError("Expected a filter element and two deviations");
            // This legacy method updates the SVG values without setting a content attribute.
            rememberPair(node,[convert(x),convert(y)]);
            realm.hooks.touch(node);
          }}.setStdDeviation,
        });
      }
      for (const [index, suffix] of ["X","Y"].entries()) {
        const cache = new WeakMap();
        Object.defineProperty(interfaces[name].prototype,attribute + suffix,{
          configurable:true, enumerable:true, get() {
            const node = nodeOf(this);
            if (!(node instanceof window[name])) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
            if (!cache.has(node)) {
              const wrapper = Object.create(interfaces[type].prototype);
              const native = {
                get baseVal(){return read(node)[index];},
                get animVal(){
                  const sample=svgTiming?.value(node,attribute);
                  return (sample==null?null:readNumberPair(sample))?.[index]??read(node)[index];
                },
              };
              animatedStates.set(wrapper,{type,native,write:value=>{
                const number = convert(value);
                const pair = read(node);
                pair[index] = number;
                setSvgAttribute.call(this,attribute,pair[0] === pair[1] ? format(number) : pair.map(format).join(" "));
                if (integer) {
                  directWrites.get(node)?.observer.disconnect();
                  directWrites.delete(node);
                  if (pair.some(n => n <= 0 || Math.fround(n) !== n)) {
                    rememberPair(node,pair);
                  }
                }
              }});
              cache.set(node,wrapper);
            }
            return cache.get(node);
          },
        });
      }
    }
    const marker = interfaces.SVGMarkerElement;
    const markerNode = receiver => {
      const node = nodeOf(receiver);
      if (node?.namespaceURI !== SVG_NAMESPACE || node.localName !== "marker")
        throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node;
    };
    Object.defineProperty(marker.prototype, "orient", {
      enumerable:true, configurable:true,
      get() { return markerNode(this).getAttribute("orient") ?? ""; },
      set(value) {
        markerNode(this);
        const text = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
        setSvgAttribute.call(this, "orient", text);
      },
    });
    const angleText = Object.getOwnPropertyDescriptor(svgAngle.Interface.prototype, "valueAsString").get;
    const enumerations = new WeakMap(), animationEnums = new Map();
    const enumeration = receiver => {
      const state = enumerations.get(receiver);
      if (!state) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return state;
    };
    class SVGAnimatedEnumeration {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get baseVal() { return enumeration(this).read(); }
      get animVal() { return enumeration(this).read(true); }
      set baseVal(value) {
        const state = enumeration(this);
        const fail = message => { throw new realm.inputValueIntrinsics.TypeError(message); };
        const index = geometryNumber(value, fail) & 0xffff;
        if (!index || index >= state.tokens.length) fail("Invalid enumeration value");
        state.write(index);
      }
    }
    interfaces.SVGAnimatedEnumeration = SVGAnimatedEnumeration;
    class SVGUnitTypes {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
    }
    interfaces.SVGUnitTypes = SVGUnitTypes;
    function enumerationConstants(owner, prefix, names) {
      for (const [value, suffix] of names.entries()) for (const target of [owner, owner.prototype])
        Object.defineProperty(target, prefix + suffix, {value, enumerable:true});
    }
    enumerationConstants(SVGUnitTypes, "SVG_UNIT_TYPE_", ["UNKNOWN","USERSPACEONUSE","OBJECTBOUNDINGBOX"]);
    enumerationConstants(marker, "SVG_MARKER_ORIENT_", ["UNKNOWN","AUTO","ANGLE","AUTO_START_REVERSE"]);
    enumerationConstants(marker, "SVG_MARKERUNITS_", ["UNKNOWN","USERSPACEONUSE","STROKEWIDTH"]);
    enumerationConstants(interfaces.SVGGradientElement, "SVG_SPREADMETHOD_", ["UNKNOWN","PAD","REFLECT","REPEAT"]);
    const units = [null, "userSpaceOnUse", "objectBoundingBox"];
    const gradients = ["linearGradient", "radialGradient"];
    const edgeModes = ["duplicate", "wrap", "none"];
    const textPaths = ["textPath"];
    const extraProperties = [];
    for (const [owner, tags, keys, prefix, keywords, initial] of [
      [interfaces.SVGComponentTransferFunctionElement, ["feFuncR","feFuncG","feFuncB","feFuncA"], ["type"],
        "SVG_FECOMPONENTTRANSFER_TYPE_", ["identity","table","discrete","linear","gamma"], 1],
      [interfaces.SVGFEBlendElement, ["feBlend"], ["mode"], "SVG_FEBLEND_MODE_",
        ["normal","multiply","screen","darken","lighten","overlay","color-dodge","color-burn","hard-light",
          "soft-light","difference","exclusion","hue","saturation","color","luminosity"], 1],
      [interfaces.SVGFEColorMatrixElement, ["feColorMatrix"], ["type"], "SVG_FECOLORMATRIX_TYPE_",
        ["matrix","saturate","hueRotate","luminanceToAlpha"], 1],
      [interfaces.SVGFECompositeElement, ["feComposite"], ["operator"], "SVG_FECOMPOSITE_OPERATOR_",
        ["over","in","out","atop","xor","arithmetic","lighter"], 1],
      [interfaces.SVGFEConvolveMatrixElement, ["feConvolveMatrix"], ["edgeMode"], "SVG_EDGEMODE_", edgeModes, 1],
      [interfaces.SVGFEGaussianBlurElement, ["feGaussianBlur"], ["edgeMode"], "SVG_EDGEMODE_", edgeModes, 3],
      [interfaces.SVGFEDisplacementMapElement, ["feDisplacementMap"], ["xChannelSelector","yChannelSelector"],
        "SVG_CHANNEL_", ["R","G","B","A"], 4],
      [interfaces.SVGFEMorphologyElement, ["feMorphology"], ["operator"], "SVG_MORPHOLOGY_OPERATOR_", ["erode","dilate"], 1],
      [interfaces.SVGFETurbulenceElement, ["feTurbulence"], ["type"], "SVG_TURBULENCE_TYPE_", ["fractalNoise","turbulence"], 2],
      [interfaces.SVGFETurbulenceElement, ["feTurbulence"], ["stitchTiles"], "SVG_STITCHTYPE_", ["stitch","noStitch"], 2],
      [interfaces.SVGTextContentElement, ["text","tspan","textPath"], ["lengthAdjust"], "LENGTHADJUST_", ["spacing","spacingAndGlyphs"], 1],
      [interfaces.SVGTextPathElement, textPaths, ["method"], "TEXTPATH_METHODTYPE_", ["align","stretch"], 1],
      [interfaces.SVGTextPathElement, textPaths, ["spacing"], "TEXTPATH_SPACINGTYPE_", ["auto","exact"], 2],
      [interfaces.SVGTextPathElement, textPaths, ["side"], "TEXTPATH_SIDETYPE_", ["left","right"], 1],
    ]) {
      enumerationConstants(owner, prefix, ["UNKNOWN", ...keywords.map(word => word.replaceAll("-", "_").toUpperCase())]);
      const tokens = [null, ...keywords];
      for (const key of keys) extraProperties.push([owner, tags, key, tokens, initial]);
    }
    for (const [owner, tags, key, tokens, initial, attr = key] of [
      ...extraProperties,
      [marker, ["marker"], "orientType", [null,"auto","0","auto-start-reverse"], 2, "orient"],
      [marker, ["marker"], "markerUnits", [null,"userSpaceOnUse","strokeWidth"], 2],
      [interfaces.SVGGradientElement, gradients, "gradientUnits", units, 2],
      [interfaces.SVGGradientElement, gradients, "spreadMethod", [null,"pad","reflect","repeat"], 1],
      [interfaces.SVGClipPathElement, ["clipPath"], "clipPathUnits", units, 1],
      [interfaces.SVGFilterElement, ["filter"], "filterUnits", units, 2],
      [interfaces.SVGFilterElement, ["filter"], "primitiveUnits", units, 1],
      [interfaces.SVGMaskElement, ["mask"], "maskUnits", units, 2],
      [interfaces.SVGMaskElement, ["mask"], "maskContentUnits", units, 1],
      [interfaces.SVGPatternElement, ["pattern"], "patternUnits", units, 2],
      [interfaces.SVGPatternElement, ["pattern"], "patternContentUnits", units, 1],
    ]) {
      // Share the reflected keyword domain with SMIL. Attributes such as
      // operator and type have different valid values on different filters.
      if(attr!=='orient'){
        const byTag=animationEnums.get(attr)??new Map();
        for(const tag of tags)byTag.set(tag,{tokens,initial});
        animationEnums.set(attr,byTag);
      }
      const cache = new WeakMap();
      Object.defineProperty(owner.prototype, key, {enumerable:true, configurable:true, get() {
        const node = nodeOf(this);
        if (node?.namespaceURI !== SVG_NAMESPACE || !tags.includes(node.localName))
          throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        if (cache.has(node)) return cache.get(node);
        const view = Object.create(SVGAnimatedEnumeration.prototype);
        const read = animated => {
          const token = (animated?svgTiming?.value(node,attr):null)??node.getAttribute(attr);
          const index = tokens.indexOf(token);
          return index > 0 ? index : initial;
        };
        enumerations.set(view, {tokens, read, write:index => {
          if (key === "orientType" && index === 2 && read() === 2 && node.hasAttribute(attr)) return;
          setSvgAttribute.call(this, attr, tokens[index]);
        }});
        cache.set(node, view);
        return view;
      }});
    }
    for (const [key, method] of Object.entries({
      setOrientToAuto() { markerNode(this); setSvgAttribute.call(this, "orient", "auto"); },
      setOrientToAngle(angle) { markerNode(this); setSvgAttribute.call(this, "orient", angleText.call(angle)); },
    })) Object.defineProperty(marker.prototype, key, {value:method, configurable:true, writable:true, enumerable:true});
    Object.defineProperty(interfaces.SVGMarkerElement.prototype, "orientAngle", {
      configurable: true, enumerable: true,
      get() {
        const node = markerNode(this);
        let value = markerAngles.get(node);
        if (!value) {
          const read = () => node.getAttribute("orient");
          const write = text => setSvgAttribute.call(this, "orient", text);
          value = Object.create(SVGAnimatedAngle.prototype);
          animatedAngles.set(value, {base:svgAngle.create(read, write), animated:svgAngle.create(()=>svgTiming?.value(node,'orient')??read())});
          markerAngles.set(node, value);
        }
        return value;
      },
    });
    const svgLength = svgLengthInterface(realm, DOMException, hooks.cssUnit);
    const ownerViewport = Object.getOwnPropertyDescriptor(svgPrototype, "ownerSVGElement").get;
    const lengthScale = (receiver,node,key) => (unit,suffix) => {
      if (!node.isConnected) throw new DOMException("Could not resolve relative length","NotSupportedError");
      if (unit !== 2) return hooks.cssUnit?.(node,suffix);
      const owner = nodeOf(ownerViewport.call(receiver));
      const viewport = owner ?? (node.localName === "svg" ? node : null);
      if (!viewport) return 0;
      // The outer SVG uses its rendered viewport. Its viewBox establishes
      // the user coordinate system for descendants, not its own lengths.
      const box = owner && viewBoxCoordinates(svgTiming?.value(owner,"viewBox")??owner.getAttribute("viewBox"));
      const hasBox = box && box[2] > 0 && box[3] > 0;
      const metrics = hasBox ? null : owner ? svgViewportSize(owner,realm.hooks) : realm.hooks.clientMetrics?.(viewport,"width");
      const width = hasBox ? box[2] : metrics?.width ?? 0;
      const height = hasBox ? box[3] : metrics?.height ?? 0;
      if (key === "r" || key === "fr") return Math.hypot(width,height) / Math.SQRT2 / 100;
      return (key === "startOffset" || /x|width/i.test(key) ? width : height) / 100;
    };
    installSvgLengthLists(interfaces,realm,nodeOf,window,svgLength,setSvgAttribute,lengthScale,
      value => bindingNumber(value,realm,"SVG list index"));
    const targetOfAnimation=Object.getOwnPropertyDescriptor(interfaces.SVGAnimationElement.prototype,'targetElement').get;
    svgTiming=createSVGAnimations({
      interfaces,nodeOf,animationNode,animationEnums,DOMException,now:animationClock.now,
      targetOf:node=>nodeOf(targetOfAnimation.call(realm.wrap(node))),
      typeError:message=>new realm.inputValueIntrinsics.TypeError(message),
      elements:()=>hooks.svgAnimations?.()??[],
      measureMotion:hooks.measureMotion,
      invalidate:target=>hooks.invalidateSVG?.(target),
      currentColor:target=>hooks.canvasColor?.(target)??'black',
      inheritedPath:target=>target.parentElement&&hooks.computedStyle?.(target.parentElement,false)?.d,
      language:()=>window.navigator.language,
      queueEvent:(node,type)=>hostSetTimeout(()=>{
        if(disposed||!node.isConnected||node.ownerDocument!==document)return;
        runTask(()=>{
          const event=new window.Event(type);
          realm.markTrusted(event);
          node.dispatchEvent(event);
        });
      },0),
      requestFrame:callback=>animationFrames?animationFrames.request(callback):schedule(callback,16,[],false,false),
      lengthScale:(node,key,unit,suffix)=>lengthScale(realm.wrap(node),node,key)(unit,suffix),
    });
    const lengthPairs = new WeakMap();
    class SVGAnimatedLength {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get baseVal() { return lengthPairs.get(this).base; }
      get animVal() { return lengthPairs.get(this).animated; }
    }
    interfaces.SVGAnimatedLength = SVGAnimatedLength;
    const regionKeys = ["x","y","width","height"];
    const filterRegion = {x:"-10%", y:"-10%", width:"120%", height:"120%"};
    const primitiveRegion = {x:"0%", y:"0%", width:"100%", height:"100%"};
    const primitives = [
      "Blend","ColorMatrix","ComponentTransfer","Composite","ConvolveMatrix","DiffuseLighting",
      "DisplacementMap","DropShadow","Flood","GaussianBlur","Image","Merge","Morphology",
      "Offset","SpecularLighting","Tile","Turbulence",
    ];
    for (const [name, keys, defaults] of [
      ["SVGLinearGradientElement", ["x1","y1","x2","y2"], {x1:"0%", y1:"0%", x2:"100%", y2:"0%"}],
      ["SVGRadialGradientElement", ["cx","cy","r","fx","fy","fr"],
        {cx:"50%", cy:"50%", r:"50%", fx:"50%", fy:"50%", fr:"0%"}],
      ["SVGMarkerElement", ["refX","refY","markerWidth","markerHeight"], {markerWidth:"3", markerHeight:"3"}],
      ["SVGSVGElement", regionKeys, {width:"100%", height:"100%"}],
      ["SVGPatternElement", regionKeys],
      ["SVGFilterElement", regionKeys, filterRegion],
      ["SVGMaskElement", regionKeys, filterRegion],
      ...primitives.map(type => ["SVGFE" + type + "Element", regionKeys, primitiveRegion]),
      ["SVGTextContentElement", ["textLength"]],
      ["SVGTextPathElement", ["startOffset"]],
      ["SVGLineElement", ["x1","x2","y1","y2"]],
      ["SVGCircleElement", ["cx","cy","r"]],
      ["SVGEllipseElement", ["cx","cy","rx","ry"]],
      ["SVGRectElement", ["x","y","width","height","rx","ry"]],
      ["SVGImageElement", ["x","y","width","height"]],
      ["SVGUseElement", ["x","y","width","height"]],
      ["SVGForeignObjectElement", ["x","y","width","height"]],
    ]) for (const key of keys) {
      const cache = new WeakMap();
      Object.defineProperty(interfaces[name].prototype,key,{enumerable:true, configurable:true, get() {
        const node = nodeOf(this);
        if (name==='SVGTextContentElement' ?
            node?.namespaceURI!==SVG_NAMESPACE||!['text','tspan','textPath'].includes(node.localName) :
            !(node instanceof window[name])) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
        if (cache.has(node)) return cache.get(node);
        const nonnegative = /^(?:r[xy]?|width|height)$/.test(key) &&
          ['rect','circle','ellipse','image','foreignObject','use'].includes(node.localName);
        const read = () => {
          const value=node.getAttribute(key);
          if(key==='textLength'&&value==null)return String(hooks.svgGeometry?.(node,'getComputedTextLength')??0);
          if(nonnegative&&value!=null&&parseFloat(value)<0)return defaults?.[key];
          return value ?? defaults?.[key];
        };
        const scale = lengthScale(this,node,key);
        const pair = Object.create(SVGAnimatedLength.prototype);
        lengthPairs.set(pair, {
          base:svgLength.create(read, text => setSvgAttribute.call(this,key,text), scale, defaults?.[key]),
          animated:svgLength.create(()=>svgTiming.value(node,key)??read(), undefined, scale, defaults?.[key]),
        });
        cache.set(node,pair);
        return pair;
      }});
    }
    interfaces.SVGLength = svgLength.Interface;
    const factories = {createSVGLength: svgLength.create, createSVGPoint: geometry.createSVGPoint, createSVGRect: geometry.createSVGRect,
      createSVGMatrix: svgMatrix.create, createSVGAngle: svgAngle.create};
    for (const [name, create] of Object.entries(factories)) {
      Object.defineProperty(interfaces.SVGSVGElement.prototype, name, {
        enumerable: true, configurable: true, writable: true,
        value: {[name]() {
          const node = nodeOf(this);
          if (node?.namespaceURI !== SVG_NAMESPACE || node.localName !== "svg")
            throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
          return create();
        }}[name],
      });
    }
    const svgNode = (receiver, tag) => {
      const node = nodeOf(receiver);
      if (node?.namespaceURI !== SVG_NAMESPACE || node.localName !== tag)
        throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return node;
    };
    Object.defineProperty(interfaces.SVGSVGElement.prototype, "deselectAll", {
      configurable:true, enumerable:true, writable:true,
      value: {deselectAll() { clearDocumentSelection(svgNode(this, "svg").ownerDocument); }}.deselectAll,
    });
    const svgStyleNode = receiver => svgNode(receiver, "style");
    Object.defineProperty(interfaces.SVGStyleElement.prototype, "sheet", {
      configurable: true, enumerable: true,
      get() { return sheetFor(svgStyleNode(this)); },
    });
    installStyleDisabled(interfaces.SVGStyleElement.prototype, svgStyleNode);
    const setAttribute = ElementInterface.prototype.setAttribute;
    for (const [prototype, tag, attribute] of [
      [interfaces.SVGScriptElement.prototype, "script", "type"],
      ...["type", "media", "title"].map(name => [interfaces.SVGStyleElement.prototype, "style", name]),
    ]) {
      Object.defineProperty(prototype, attribute, {
        configurable: true, enumerable: true,
        get() { return svgNode(this, tag).getAttribute(attribute) ?? ""; },
        set(value) {
          svgNode(this, tag);
          const text = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
          setAttribute.call(this, attribute, text);
        },
      });
    }
    interfaces.HTMLUnknownElement.prototype = unknownPrototype;
    interfaces.MathMLAnchorElement.prototype=mathAnchorPrototype;
    Object.defineProperty(mathAnchorPrototype,'constructor',{value:interfaces.MathMLAnchorElement,writable:true,configurable:true});
    Object.defineProperty(mathAnchorPrototype,Symbol.toStringTag,{value:'MathMLAnchorElement',configurable:true});
    interfaces.MathMLElement.prototype = mathmlPrototype;
    Object.defineProperty(mathmlPrototype, "constructor", { value: interfaces.MathMLElement, writable: true, configurable: true });
    Object.defineProperty(unknownPrototype, "constructor", { value: interfaces.HTMLUnknownElement, writable: true, configurable: true });
    for (const [name, tags] of Object.entries(ELEMENT_INTERFACES)) {
      const Interface = make(name, (node) => node.nodeType === 1
        && node.namespaceURI === HTML_NAMESPACE && tags.includes(node.localName),tags);
      Interface.prototype = elementInterfacePrototypes.get(name);
      Object.defineProperty(Interface.prototype, "constructor", { value: Interface, writable: true, configurable: true });
      if (name === "HTMLMediaElement") {
        for (const [constant, value] of Object.entries(MEDIA_CONSTANTS)) {
          Object.defineProperty(Interface, constant, { value, enumerable: true });
        }
      }
      interfaces[name] = Interface;
    }
    for (const [child,parent] of [
      [WindowInterface,eventTargets.EventTarget],[NodeInterface,eventTargets.EventTarget],
      [ElementInterface,NodeInterface],[HTMLElementInterface,ElementInterface],
      [DocumentInterface,NodeInterface],[XMLDocumentInterface,DocumentInterface],
      [DocumentFragmentInterface,NodeInterface],[interfaces.ShadowRoot,DocumentFragmentInterface],
      [AttrInterface,NodeInterface],[DocumentTypeInterface,NodeInterface],[CharacterDataInterface,NodeInterface],
      [TextInterface,CharacterDataInterface],[CommentInterface,CharacterDataInterface],
      [CDATASectionInterface,TextInterface],[ProcessingInstructionInterface,CharacterDataInterface],
      [interfaces.SVGElement,ElementInterface],
      [interfaces.MathMLAnchorElement,interfaces.MathMLElement],
      [interfaces.MathMLElement,ElementInterface],[interfaces.HTMLUnknownElement,HTMLElementInterface],
    ]) Object.setPrototypeOf(child,parent);
    for (const name of Object.keys(ELEMENT_INTERFACES))
      Object.setPrototypeOf(interfaces[name], ['HTMLAudioElement','HTMLVideoElement'].includes(name) ? interfaces.HTMLMediaElement : HTMLElementInterface);
    return interfaces;
  }

  // Selector WebIDL errors are page-realm TypeErrors; preserve user-thrown values.
  for (const prototype of [ElementInterface.prototype, DocumentInterface.prototype, DocumentFragmentInterface.prototype]) {
    for (const name of ['querySelector','querySelectorAll','matches','closest']) {
      const method=prototype[name];if(typeof method!=='function')continue;
      const wrapped=function(...args){
        try{return Reflect.apply(method,this,args);}
        catch(error){
          if(error instanceof TypeError&&pageGlobal?.TypeError&&!Function.prototype[Symbol.hasInstance].call(pageGlobal.TypeError,error))throw new pageGlobal.TypeError(error.message);
          throw error;
        }
      };
      Object.defineProperties(wrapped,{name:{value:name},length:{value:method.length}});
      Object.defineProperty(prototype,name,{value:wrapped,writable:true,configurable:true,enumerable:true});
    }
  }
  Object.defineProperty(ElementInterface.prototype,'webkitMatchesSelector',{
    value:ElementInterface.prototype.matches,writable:true,configurable:true,enumerable:true,
  });

  const {adoption,moduleStyleSheet,StyleSheetList,CSSRuleList,MediaList,CSSRule,CSSNestedDeclarations,CSSNamespaceRule,CSSPropertyRule,CSSKeyframesRule,CSSKeyframeRule,CSSFontFaceRule,CSSStyleRule,CSSGroupingRule,CSSScopeRule,CSSConditionRule,CSSContainerRule,CSSSupportsRule,CSSMediaRule,StyleSheet,CSSStyleSheet,sheetFor,sheetsFor} = createStyleSheetBindings(window, realm, node => {
    if (!node?.isConnected) return null;
    const style = node.localName === 'style' && (node.namespaceURI === HTML_NAMESPACE || node.namespaceURI === SVG_NAMESPACE);
    if (!style && !(node.namespaceURI === HTML_NAMESPACE && node.localName === 'link')) return null;
    return hooks.styleSheetSource ? hooks.styleSheetSource(node) : (style &&
      (!node.getAttribute('type') || node.getAttribute('type').trim().toLowerCase() === 'text/css')
      ? {text:node.textContent??'',href:null,readable:true} : null);
  });
  function installStyleDisabled(prototype, styleNode) {
    const sheetDisabled = Object.getOwnPropertyDescriptor(StyleSheet.prototype, "disabled");
    Object.defineProperty(prototype, "disabled", {
      configurable: true, enumerable: true,
      get() {
        const sheet = sheetFor(styleNode(this));
        return sheet ? sheetDisabled.get.call(sheet) : false;
      },
      set(value) {
        const sheet = sheetFor(styleNode(this));
        if (sheet) sheetDisabled.set.call(sheet, value);
      },
    });
  }
  installStyleDisabled(elementInterfacePrototypes.get("HTMLStyleElement"), receiver => {
    const node = nodeOf(receiver);
    if (node?.namespaceURI !== HTML_NAMESPACE || node.localName !== "style")
      throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return node;
  });
  for (const name of ['HTMLStyleElement','HTMLLinkElement']) {
    Object.defineProperty(elementInterfacePrototypes.get(name),'sheet',{
      get(){return sheetFor(nodeOf(this));},enumerable:true,configurable:true,
    });
  }
  for (const prototype of [DocumentInterface.prototype, realm.shadowRootPrototype]) Object.defineProperty(prototype,'styleSheets',{
    get(){return sheetsFor(nodeOf(this));},enumerable:true,configurable:true,
  });

  // Observable adoption lists validate both assignment and subsequent mutations.
  for (const prototype of [DocumentInterface.prototype, realm.shadowRootPrototype]) {
    Object.defineProperty(prototype, 'adoptedStyleSheets', {
      get(){const node=nodeOf(this);if(!node)throw new TypeError('Illegal invocation');return adoption(node).view;},
      set(value){
        const node=nodeOf(this);if(!node)throw new TypeError('Illegal invocation');
        if(value==null||!['object','function'].includes(typeof value)||typeof value[Symbol.iterator]!=='function')throw new TypeError('Expected an iterable of stylesheets');
        adoption(node).replace(value);
      },enumerable:true,configurable:true,
    });
  }

  const origin = safeOrigin(document.URL);
  const idbOrigin=hooks.frames?.self.origin() ?? origin;
  // Local file documents retain the shell's existing file storage policy.
  // An opaque web document must never be handed its URL origin's mirror.
  const opaqueStorage = idbOrigin==='null'&&!document.URL.startsWith('file:');
  const storageDenied = opaqueStorage
    ? () => { throw new DOMException('Opaque documents cannot access storage','SecurityError'); } : null;
  const mirroredStorage = opaqueStorage ? {local:new Map(),session:new Map()} : hooks.webStorage?.(idbOrigin);
  if (!mirroredStorage && !hostStorage.has(idbOrigin)) hostStorage.set(idbOrigin, new Map());
  mediaScope = createMediaSourceScope({
    // about:blank/srcdoc inherit their creator's origin; sandboxed frames
    // can instead be opaque despite having an HTTP URL.
    origin:hooks.frames?.self.origin() ?? origin,
    typeError: message => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message),
    DOMException,
    // Zero delay, as a page task, so listeners registered in the same turn
    // (right after appendBuffer or setting src) still run.
    schedule: (fn) => hostSetTimeout(() => runTask(fn), 0),
    onAppend: (source) => hooks.mediaAppended?.(source),
    onDuration: (source, duration) => hooks.mediaDuration?.(source, duration),
  });
  blobUrlFallback = mediaScope;

  const viewportValue = (key) => () => hooks.viewport(key==='scrollX'||key==='scrollY')[key];
  const userAgent = hooks.userAgent();
  const chromeVersion = /(?:Chrome|Chromium)\/(\d+(?:\.\d+){0,3})/.exec(userAgent)?.[1] ?? "";
  const chromeMajor = chromeVersion.split(".")[0];
  const mobileUserAgent = /\bMobile\b/.test(userAgent);
  const uaBrands = Object.freeze([
    Object.freeze({ brand: "Not:A-Brand", version: "99" }),
    Object.freeze({ brand: "Chromium", version: chromeMajor }),
    Object.freeze({ brand: "Google Chrome", version: chromeMajor }),
  ]);
  const userAgentDataMembers = {
    brands: uaBrands,
    mobile: mobileUserAgent,
    platform: /Android/.test(userAgent) ? "Android" : /Windows/.test(userAgent) ? "Windows" : /Macintosh/.test(userAgent) ? "macOS" : "Linux",
    toJSON() { return { brands: uaBrands, mobile: mobileUserAgent, platform: this.platform }; },
    getHighEntropyValues(hints = []) {
      const values = this.toJSON();
      const available = {
        architecture: /(?:aarch64|arm64)/i.test(userAgent) ? "arm" : "x86",
        bitness: "64", model: "", platformVersion: "", uaFullVersion: chromeVersion,
        fullVersionList: uaBrands.map(({ brand, version }) => ({ brand, version: brand === "Not:A-Brand" ? version : chromeVersion })),
        wow64: false,
      };
      for (const hint of hints) if (Object.hasOwn(available, hint)) values[hint] = available[hint];
      return Promise.resolve(values);
    },
  };
  let disposeSvgImageLoading;
  const imageEncodingError=()=>new realm.inputValueIntrinsics.DOMException('The image cannot be decoded.','EncodingError');
  const disposeImageLoading=installImageLoadingAttributes(elementInterfacePrototypes.get("HTMLImageElement"), nodeOf, node=>hooks.touch(node), node=>{
    // HTMLImageElement reports the untransformed content dimensions. Both
    // block and inline replaced geometry now return the whole border box.
    // Alternative text contributes ordinary inline fragments.
    const rect=hooks.offsetDimensions(node);
    if(!rect)return null;
    const style=hooks.computedStyle(node);
    if(!style||style.display==='none')return null;
    const inset=i=>(style.borderWidths?.[i]??0)+(Number.isFinite(style.padding?.[i])?style.padding[i]:0);
    return {width:Math.max(0,rect.width-inset(1)-inset(3)),height:Math.max(0,rect.height-inset(0)-inset(2))};
  },imageEncodingError);
  const { Location, location, setHref } = locationBinding(document.URL, (url,options) => {
    // Location writes performed by a loading document without user intent
    // replace its entry. A link click or an explicit Navigation API push has
    // its own history behavior.
    if (!options && readyState!=='complete' && !activation.isActive)
      options={type:'replace'};
    hooks.navigate(url,options);
  }, realm, value=>messaging.entryURL(value));
  function fireTraversal(state,previous,url){
    const event=new uiEvents.PopStateEvent('popstate',{state});
    eventTargets.dispatchTrusted(pageGlobal,event);
    if(new URL(previous).hash!==new URL(url).hash)
      hostSetTimeout(()=>{if(!disposed)runTask(()=>fireLifecycle(window,new window.HashChangeEvent('hashchange',{oldURL:previous,newURL:url})))},0);
  }
  const historySeed=idbOrigin!=='null' && hooks.historySeed?.origin===idbOrigin ? hooks.historySeed : null;
  const { History, history, pushEntry, setLength, timeline } = historyBinding(location, () => document.baseURI, (url, replace,delta) => {
    softNavigation?.navigate(location.href, url, delta ? 'traverse' : replace ? 'replace' : 'push');
    // Keep the inert DOM (including relative link resolution) on the same URL.
    if (document.URL !== url) window.history.replaceState(null, "", url);
    setHref(url);
    if(documentRules)queueSpeculations();
    hooks.historyStateChanged?.(url,replace,delta);
  },hooks.traverseHistory,hooks.historyLength,{
    seed:historySeed,parseURL,
    serialize:value=>messaging.ports.serializeForStorage(value),
    deserialize:packet=>realm.exposeClonedData(messaging.ports.deserializeStorage(packet)),
    active:()=>realm.hooks.documentActive(document),
    error:(name,text)=>name==='TypeError'?new realm.inputValueIntrinsics.TypeError(text):new DOMException(text,name),
    queue:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn)},0),
    pop:fireTraversal,
  });
  const { Event, CustomEvent, ...uiEvents } = eventConstructors(realm, {
    secure:secureContext,
  });
  const abortSignals=createAbortAPI({targets:eventTargets,Event,report:reportException,runTask,isAlive:()=>!disposed});
  const observables=createObservable({targets:eventTargets,abortSignals,report:reportException,
    active:()=>!disposed&&!hiddenForHistory&&embeddingElement?.isConnected!==false});
  errorReporting = createErrorReporting({Event, realm, window, global:()=>pageGlobal ?? globalThis, log:reportError,
    currentLocation:()=>errorStacks?.currentLocation()});
  realm.htmlCollections = htmlCollectionInterface(() => pageGlobal ?? globalThis);
  realm.optionsCollections = optionsCollectionInterface({base:realm.htmlCollections, unwrap:nodeOf, wrap:node=>realm.wrap(node),
    global:()=>pageGlobal ?? globalThis,
    changed:(node, inserted)=>{ hooks.touch(node, [':state']); if (inserted) startInsertedScripts([inserted]); },
  });
  // Select's overload belongs on its own interface; Element.prototype.remove
  // must keep its ordinary no-argument behavior even when borrowed for a select.
  Object.defineProperty(elementInterfacePrototypes.get('HTMLSelectElement'), 'remove', {
    configurable:true, enumerable:true, writable:true, value:function remove(index) {
      const node = nodeOf(this);
      if (!node || node.namespaceURI !== HTML_NAMESPACE || node.localName !== 'select') throw new TypeError('Illegal invocation');
      if (!arguments.length) { node.parentNode?.removeChild(node); hooks.touch(node); }
      else realm.optionsCollections.remove(node, index, 1);
    },
  });
  realm.nodeLists = nodeListInterface(() => pageGlobal ?? globalThis);
  realm.formCollections = formControlsInterface({base:realm.htmlCollections, lists:realm.nodeLists,
    wrap:node=>realm.wrap(node), changed:node=>hooks.touch(node, [':state']), global:()=>realm.inputValueIntrinsics ?? globalThis});
  const observers = observerConstructors();
  const blobs = blobInterface({global:()=>pageGlobal ?? globalThis});
  const formData = formDataInterface({unwrap:nodeOf, realm, global:()=>pageGlobal ?? globalThis, blobs});
  realm.fileInterface = formData;
  realm.fileLists = fileListInterface({global:()=>pageGlobal??globalThis,exposeFile:formData.exposeFile});
  installInputFileAccessors(elementInterfacePrototypes,realm);
  realm.exposeClonedData = value => blobs.exposeClonedData(value,formData.exposeFile);
  let unloading=false;
  const navigationAPI=createNavigation({realm,timeline,targets:eventTargets,Event,ErrorEvent:errorReporting.ErrorEvent,
    unloading:()=>unloading,seed:historySeed,beforeUnload,cancelPending:hooks.cancelPendingNavigation,
    DOMException,AbortController:abortSignals.interfaces.AbortController,nodeOf,formData,
    baseURL:()=>document.baseURI,origin:idbOrigin,isTop:!hooks.frames?.parent,isInitial:()=>!!hooks.initialAboutBlank,
    queue:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn)},0),pop:fireTraversal,
    navigate:hooks.performNavigation,scroll:hooks.scrollToFragment,
    position:()=>{const {scrollX:x,scrollY:y}=hooks.viewport();return {x,y}},
    focus(...args) {
      const focused=document[customElementSymbols.activeElement];
      if (!args.length) return focused;
      if (focused===args[0]) focused?.blur();
    },
    consumeHistory:()=>activation.consumeHistoryAction(),
  });
  const matrices = createDOMMatrixInterfaces(() => pageGlobal ?? globalThis);
  const geometry = createGeometryInterfaces({global:()=>pageGlobal ?? globalThis,matrices});
  const xr=secureContext&&hooks.xrProvider?.({eventTargets,Event,DOMException,typeError:canvasTypeError,
    point:(...args)=>new geometry.interfaces.DOMPointReadOnly(...args),queueTask:canvasTask,
    schedule:flush=>animationFrames?animationFrames.request(flush):canvasTask(()=>flush(pageNow())),
    invoke:(fn,time,frame)=>runTask(()=>callPage(fn,undefined,[time,frame])),
    trackingAllowed,userActive:()=>activation.isActive});
  const PageRect = geometry.interfaces.DOMRect;
  realm.clientRect = r => r ? new PageRect(r.left, r.top, r.width, r.height) : new PageRect();
  realm.rectLists = rectListInterface(() => pageGlobal ?? globalThis, realm.clientRect);
  const observerRectFrom = geometry.interfaces.DOMRectReadOnly.fromRect;
  const cacheStorage = secureContext
    ? createCacheStorage({global:()=>pageGlobal??globalThis,origin:()=>idbOrigin,network:()=>networkContext,
      createScope:hooks.createIDBScope,isAlive:()=>!disposed}) : null;
  const webLocks = secureContext
    ? createWebLocks({origin:()=>idbOrigin,
      createScope:hooks.createIDBScope,isAlive:()=>!disposed,
      queueTask:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn);},0)}) : null;
  const mediaSession = createMediaSession(() => document.baseURI || document.URL);
  const keyboard = secureContext
    ? createKeyboard({isAlive:()=>!disposed,isTopLevel:()=>!hooks.frames?.parent,
      layoutAllowed:()=>keyboardLayoutAllowed(hooks.frames?.self),
      queueTask:fn=>hostSetTimeout(()=>runTask(fn),0)}) : null;
  const gpu = secureContext
    ? createGPUDiscovery({queueTask:fn=>hostSetTimeout(()=>runTask(fn),0)}) : null;
  const modelContext=secureContext&&!hooks.scriptsBlocked?createModelContext({
    document,Document:DocumentInterface,frame:hooks.frames?.self,origin:idbOrigin,eventTargets,Event,DOMException,
    global:()=>pageGlobal,proxyFor:frame=>messaging.proxyFor(frame),unwrap:nodeOf,
    alive:()=>!disposed&&!hiddenForHistory&&embeddingElement?.isConnected!==false,
    typeError:platformTypeError,abortSignals,enqueue:canvasTask,
    realm,SubmitEvent:uiEvents.SubmitEvent,scriptEvent:isScriptDispatchedEvent,
  }):null;
  const webnnAllowed=()=>delegatedFeatureAllowed(hooks.frames?.self,'webnn');
  const webnn=secureContext?createWebNN({DOMException,allowed:webnnAllowed,
    queueTask:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn)},0)}):null;
  const certificates=createCertificates({origin:idbOrigin,createScope:hooks.createIDBScope,
    EventTarget:eventTargets.EventTarget,expose:value=>realm.exposeClonedData(value)});
  let idbScope=null;
  const idb=createIDBPageAPI({targets:eventTargets,Event,storageAllowed:()=>idbOrigin!=='null',global:()=>pageGlobal??globalThis,
    geometry:geometryCloneAdapter(geometry,matrices),images:imageDataCloneAdapter(imageApi.ImageData,realm.exposeClonedData),fileLists:{snapshot:fileListFiles,create:realm.fileLists.create},
    certificates:certificates.adapter,
    uncloneable:value=>value===pageGlobal||isEventOrEventTarget(value)||isMessageObject(value)||isCustomElementRegistry(value),
    expose:value=>realm.exposeClonedData(value),queueTask:fn=>hostSetTimeout(fn,0),queueTransactionTask:hostSetImmediate,runTask,
    taskCleanup:fn=>pageMicrotaskCheckpoints.add(idbTaskCleanups,fn),
    rpc:message=>{
      if(idbOrigin==='null')return Promise.reject(new DOMException('Opaque origin cannot access IndexedDB','SecurityError'));
      if(!idbScope){idbScope=hooks.createIDBScope?.({origin:idbOrigin,transportError:idb.transportError});idbScope?.setReceiver(idb.receive);}
      return idbScope?idbScope.rpc(message):Promise.reject(new DOMException('IndexedDB transport unavailable','UnknownError'));
    },
  });
  const fontLoading = hooks.fonts ? createFontLoadingAPI({
    global:()=>pageGlobal??globalThis, targets:eventTargets, Event, callPage,
    queueTask:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn);},0),
    backend:hooks.fonts.backend, prepare:hooks.fonts.prepare, document,
    baseURL:()=>document.baseURI||document.URL,
  }) : null;
  if(fontLoading)Object.defineProperty(documentPrototype,'fonts',{enumerable:true,configurable:true,get(){
    const doc=nodeOf(this);
    if(doc?.nodeType!==9)throw new (pageGlobal?.TypeError??TypeError)('Illegal invocation');
    return fontLoading.getSet(doc);
  }});
  const network = networkApi();
  const userTiming = userTimingApi(clock,true);
  const showDialog = (type, message, value) => hooks.dialog &&
    animationTiming.pause(() => hooks.dialog(type, message, value));
  const removeEventTiming = installEventTiming(document, userTiming.eventTiming);
  softNavigation = userTiming.softNavigation;
  animationTiming = userTiming.frameObserver;
  recordLongTask = userTiming.longTasks.record;

  // postMessage, other frames' windows, MessageChannel (see messaging.js).
  messaging = createMessaging({
    realm, eventTargets, window, pageGlobal: () => pageGlobal, runTask, DOMException, isolated, frames: hooks.frames ?? null,
    navigate:hooks.navigate,parseURL,
    pageHideEvent:()=>new uiEvents.PageTransitionEvent('pagehide',{bubbles:true,persisted:false}),
    installPopup(proxy, handle, check) {
      installPopupHistory(proxy, History, handle, check, DOMException);
      idleInterface.popup(proxy, check, {
        request(callback, timeout) {
          check();
          const task = captureFrameTask(callback, true);
          return handle.requestIdle(deadline => {
            if (!disposed && !handle.closed()) task(idleInterface.wrap(deadline));
          }, timeout);
        },
        cancel(ticket) { check(); handle.cancelIdle(ticket); },
      });
    },
  });
  canvases.installTransfers(messaging.ports,realm.exposeClonedData);
  const broadcasts = createBroadcastChannels({
    origin: hooks.frames?.self.origin() ?? new URL(document.URL).origin,
    eventTargets, realm, runTask, DOMException, ports:messaging.ports,
  });

  const textTracks = textCueInterfaces({
    EventTarget:eventTargets.EventTarget, defineHandler:eventTargets.defineHandler, registerIndexedTarget:eventTargets.registerIndexedTarget,
    queueTask:fn=>hostSetTimeout(()=>{if (!disposed) runTask(fn);},0), Event, document:documentBinding, DOMException,
    TrackEvent:uiEvents.TrackEvent, dispatchTrusted:eventTargets.dispatchTrusted, mediaReceiver,
    toNumber:value => bindingNumber(value, realm, "cue value"),
    typeError:message => new realm.inputValueIntrinsics.TypeError(message),
    mediaPrototype, trackPrototype:elementInterfacePrototypes.get("HTMLTrackElement"),
    activeCuesAllowed: hooks.activeTextTrackCues,
    fetchResource:network.fetch, nodeOf, wrap:node=>realm.wrap(node), observe:callback => new window.MutationObserver(callback),
    isDisposed:() => disposed, captionsChanged:(node,text) => hooks.captionsChanged?.(node,text),
  });
  const worklets=secureContext&&mode==='ses'?createWorkletLoader({
    fetchModule:(url,credentials,worklet)=>fetchScriptModule(url,null,{credentials,worklet}),
    baseURL:()=>document.baseURI||document.URL,DOMException,console:pageConsole,
    typeError:platformTypeError,syntaxError:message=>new pageGlobal.SyntaxError(message),
  }):null;
  const mediaCapabilities=createMediaCapabilities({secure:secureContext,DOMException});
  const mediaDevices=secureContext?createMediaDevices({
    realm,DOMException,Event,eventTargets,mediaStreams,permissions:hooks.permissions,
    virtual:hooks.virtualMedia,microphone:hooks.microphone,origin:idbOrigin,publish:hooks.canvasCaptureFrame,
    allowed:name=>delegatedFeatureAllowed(hooks.frames?.self,name),
    enabled:()=>realm.hooks.documentActive(document),queueTask:canvasTask,
    overconstrained:key=>new OverconstrainedError(key,'Capture source cannot satisfy this constraint'),
  }):null;
  const recorders = createMediaRecorders({realm,mediaStreams,eventTargets,Event,enabled:()=>realm.hooks.documentActive(document),
    BlobEvent:uiEvents.BlobEvent,
    ErrorEvent:errorReporting.ErrorEvent,Blob:blobs.Blob,DOMException,queueTask:canvasTask});
  const webAudio = createWebAudioScope({
    CompletionEvent:uiEvents.OfflineAudioCompletionEvent,
    ProcessingEvent:uiEvents.AudioProcessingEvent, now:()=>userTiming.performance.now(),
    worklets:worklets ? audioWorkletFactory({
      loader:worklets,MessageChannel:messaging.MessageChannel,DOMException,
      clone:value=>messaging.ports.structuredClone(value),
    }) : null,
    streamDestination:mediaStreams.audioDestination, trackReader:mediaStreams.audioTrackReader,
    audio: hooks.audio, decodeAudio: hooks.decodeAudio, streamReader:mediaStreams.audioReader, EventTarget: eventTargets.EventTarget, Event, DOMException,
    schedule: fn => hostSetTimeout(() => runTask(fn), 0), reportError,
  });

  const clipboardItems = secureContext
    ? clipboardItemInterface(realm, blobs.Blob, DOMException) : null;
  const platform = platformObjects({
    exceptions,typeError:platformTypeError,Event,runTask,origin:idbOrigin,xr,
    permissions:hooks.dedicatedWorker?.permissions??mediaDevices?.permissionSource??hooks.permissions,
    clipboardItems, secure:secureContext, concurrency:isolated?availableWorkerThreads():1,
    activation, eventTargets, userAgent, userAgentDataMembers: chromeVersion ? userAgentDataMembers : null, mobile: mobileUserAgent, viewport: hooks.viewport,
    performance: userTiming.performance, storages: mirroredStorage ?? { local: hostStorage.get(idbOrigin), session: new Map() },
    clipboardRead: async () => {
      try {
        const url=new URL(document.URL);
        if (!(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) || !hooks.clipboardRead) throw Error('Clipboard unavailable');
        return await hooks.clipboardRead();
      } catch {throw new DOMException('Clipboard read was not allowed or failed','NotAllowedError');}
    },
    clipboardWrite: async text => {
      try {
        const url = new URL(document.URL);
        const secure = url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname));
        if (!secure || !hooks.clipboardWrite) throw Error('Clipboard unavailable');
        await hooks.clipboardWrite(text);
      }
      catch { throw new DOMException('Clipboard write was not allowed or failed', 'NotAllowedError'); }
    },
    sendBeacon:networkContext.beacon,
  });

  realm.htmlSanitizer=htmlSanitizerAPI(realm,HANDLER_ATTRIBUTES);
  const trustedTypes = trustedTypesApi(Object.prototype,platformTypeError,contentPolicy,HANDLER_ATTRIBUTES,realm.htmlSanitizer);
  realm.trustedTypes=trustedTypes;

  /** Web APIs placed on the page's global object (bindings plus hardened host utilities). */
  const AnimationPlaybackEvent=createAnimationPlaybackEvent(Event,()=>typedOM,message=>new realm.inputValueIntrinsics.TypeError(message));
  const paths = createPath2DInterface({getKit:canvasKit,global:()=>pageGlobal??globalThis});
  const typedOM = createTypedOM({global:()=>pageGlobal ?? globalThis, matrices,
    supports:supportsDeclaration,pending:pendingStyleValue,inlineStyleRecord,
    declaration:()=>document.createElement('div').style,
    computed(element) {
      const node=nodeOf(element);
      if(!node?.isConnected)return typedComputedDeclaration(null,null,null);
      const target=node.ownerDocument===document?hooks:documentStyleHooks.get(node.ownerDocument);
      target?.prepareStyleRead?.();
      const style=target?.computedStyle(node,false);
      return typedComputedDeclaration(style,node,style?target?.customProperties?.(node,false):null);
    },
    registration(element,name) {
      const node = nodeOf(element);
      if (!node?.isConnected) return null;
      const target = node.ownerDocument === document ? hooks : documentStyleHooks.get(node.ownerDocument);
      return target?.registeredProperty?.(name);
    },
  });
  function styleMapElement(receiver) {
    if(nodeOf(receiver)?.nodeType!==1)throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
    return receiver;
  }
  Object.defineProperties(ElementInterface.prototype,{
    attributeStyleMap:{configurable:true,enumerable:true,get(){return typedOM.inline(styleMapElement(this));}},
    computedStyleMap:{configurable:true,enumerable:true,writable:true,value:function computedStyleMap(){return typedOM.computed(styleMapElement(this));}},
  });
  Object.defineProperty(CSSStyleRule.prototype,'styleMap',{
    configurable:true,enumerable:true,get(){
      if(!isStyleRule(this))throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
      return typedOM.inline(this);
    },
  });
  function customElementOperations(record) {
    const customElementConstructors = record.constructors, customElementDefinitions = record.definitions;
    return {
      define(name, constructor, options = undefined, errors) {
        const typeError = message => errors ? errors('TypeError', message) : new realm.inputValueIntrinsics.TypeError(message);
        const tag = encodingString(name, (_name, message) => typeError(message));
        if (typeof constructor !== 'function') throw typeError('Custom element constructor must be a constructor');
        // Test [[Construct]] without invoking author code or consulting its
        // prototype before the definition algorithm reaches that step.
        try { Reflect.construct(new Proxy(constructor, {construct: () => ({})}), []); }
        catch { throw typeError('Custom element constructor must be a constructor'); }
        if (options != null && typeof options !== 'object' && typeof options !== 'function') throw typeError('Invalid definition options');
        const extensionValue = options?.extends;
        const extension = extensionValue === undefined ? null : encodingString(extensionValue, (_name, message) => typeError(message));
        if (!CustomElementUtility.isValidCustomElementName(tag)) throw errors('SyntaxError', 'Invalid custom element name');
        if (customElementConstructors.has(tag) || customElementDefinitions.has(constructor)) throw errors("NotSupportedError", "Custom element already defined");
        if (extension !== null && (!tagPrototypes.has(extension) || CustomElementUtility.isValidCustomElementName(extension)))
          throw errors('NotSupportedError', 'Invalid extended element name');
        if (record.defining) throw errors('NotSupportedError', 'A definition is already being processed');
        let definition, Adapter;
        record.defining = true;
        try {
          const prototype = constructor.prototype;
          if (prototype === null || typeof prototype !== 'object' && typeof prototype !== 'function') throw typeError('Custom element prototype must be an object');
          const localName = extension ?? tag;
          // The host registry installs the ASCII-folded autonomous name on
          // the Adapter before upgrading candidates. Only customized built-ins
          // use a different (standard HTML) tag name.
          const extendedTagName = extension?.toUpperCase();
          const nativeName = extension === null ? 'HTMLElement'
            : Object.keys(ELEMENT_INTERFACES).find(name => name !== 'HTMLMediaElement' && ELEMENT_INTERFACES[name].includes(extension)) ?? 'HTMLElement';
          definition = {name:tag,localName,autonomous:extension === null,stack:[],Adapter:null,registry:record.native};
          let captureUpgrade;
          Adapter = class extends (window[nativeName] ?? window.HTMLElement) {
            constructor(allocation, creationDocument = window.document) {
              if (allocation !== allocateCustomElement && !Adapter[customElementSymbols.customElementUpgradeTarget]) {
                // A fresh document.createElement follows the same author
                // constructor path as `new MyElement()`. Only upgrades reuse a
                // construction-stack element; fresh recursive new calls allocate.
                let wrapper;
                if (!record.global) {
                  // Scoped synchronous creation publishes the real native target
                  // and registry before super() can expose it to author code.
                  const target = new Adapter(allocateCustomElement, creationDocument);
                  const existing = realm.wrap(target), state = customElementStates.get(target);
                  state.state = 'precustomized';
                  definition.stack.push({wrapper:existing,constructed:false});
                  try {
                    wrapper = customConstruction.run(constructor, definition, () => Reflect.construct(constructor, []));
                    if (wrapper !== existing) throw typeError('Custom element constructor returned a different object');
                    state.state = 'custom';
                    target[customElementSymbols.clearCache]();
                  } catch (error) { state.state = 'failed'; target[customElementSymbols.clearCache](); throw error; }
                  finally { definition.stack.pop(); }
                } else if (customConstruction.hasActiveConstruction()) {
                  // Reentry through createElement must shadow a scoped definition
                  // of the same constructor, then restore it for the outer super().
                  wrapper = customConstruction.run(constructor, definition, () => Reflect.construct(constructor, []));
                } else wrapper = Reflect.construct(constructor, []);
                const element = nodeOf(wrapper);
                if (!element || customElementStates.get(element)?.definition !== definition)
                  throw typeError('Custom element constructor returned a different object');
                if (definition.formAssociated) initializeCustomElementForm(element);
                return element;
              }
              super();
              // Native super() has consumed the in-place target. Do not leave it
              // visible while author code reenters createElement/cloneNode for the
              // same Adapter: that nested construction needs a fresh node. The
              // native upgrade caller still restores its previous target finally.
              if (Adapter[customElementSymbols.customElementUpgradeTarget] === this)
                Adapter[customElementSymbols.customElementUpgradeTarget] = null;
              if (allocation === allocateCustomElement) this[customElementSymbols.ownerDocument] = creationDocument;
              if (!record.global) assignRegistry(this, record.native);
              this[customElementSymbols.localName] = localName;
              this[customElementSymbols.tagName] = extendedTagName ?? Adapter.prototype[customElementSymbols.tagName];
              this[customElementSymbols.isValue] = extension === null ? null : tag;
              const state = {definition,autonomous:definition.autonomous,disableInternals:definition.disableInternals,
                state:allocation === allocateCustomElement ? 'custom' : 'precustomized',availableShadow:null};
              customElementStates.set(this, state);
              if (allocation === allocateCustomElement) {
                // Direct `new MyControl()` has no outer Adapter invocation after
                // the author constructor. Register its initially empty host now;
                // subsequent constructor/tree mutations then share FACE hooks.
                if (definition.formAssociated) initializeCustomElementForm(this);
                return;
              }
              // :defined is already observable by the constructor. Signal
              // the actual upgraded instance, including closed-tree nodes and
              // customized built-ins whose local name is not their definition.
              documentStyleHooks.get(this.ownerDocument)?.definedChanged?.(this);
              const finishUpgrade = captureUpgrade?.(this);
              const wrapper = realm.wrap(this);
              definition.stack.push({wrapper,constructed:false});
              try {
                if (customConstruction.run(constructor, definition, () => Reflect.construct(constructor, [])) !== wrapper) throw typeError('Custom element constructor returned a different object');
                state.state = 'custom';
                this[customElementSymbols.clearCache]();
              }
              catch (error) {
                state.state = 'failed';
                this[customElementSymbols.clearCache]();
                documentStyleHooks.get(this.ownerDocument)?.definedChanged?.(this);
                throw error;
              }
              finally { definition.stack.pop(); }
              finishUpgrade?.();
              if (definition.formAssociated) initializeCustomElementForm(this);
            }
          };
          definition.Adapter = Adapter;
          const reaction = name => {
            const callback = prototype[name];
            if (callback !== undefined && typeof callback !== "function")
              throw typeError("Custom element lifecycle callback must be callable");
            return callback;
          };
          const connect = reaction("connectedCallback");
          const disconnect = reaction("disconnectedCallback");
          const move = reaction("connectedMoveCallback");
          const adopted = reaction("adoptedCallback");
          if (adopted) definition.adopted = function (from, to) {
            callPage(adopted, realm.wrap(this), [realm.wrap(from), realm.wrap(to)]);
          };
          // The registry retains the methods present at definition time. An
          // element without a callback needs no host-to-page reaction at all.
          if (disconnect) Adapter.prototype.disconnectedCallback = function () {
            // Host window destruction unlinks nodes after the document has
            // been discarded. Those are not DOM removals in a live realm.
            if (!disposed) callPage(disconnect, realm.wrap(this), []);
          };
          const attributeChanged = reaction("attributeChangedCallback");
          const observed = attributeChanged && definitionStringSequence(constructor.observedAttributes, typeError);
          if (connect || observed?.length)
            captureUpgrade = installUpgradeReactions(Adapter, connect, attributeChanged, observed, realm, callPage);
          const disabled = definitionStringSequence(constructor.disabledFeatures, typeError);
          definition.disableInternals = disabled?.includes('internals') ?? false;
          definition.disableShadow = disabled?.includes('shadow') ?? false;
          definition.formAssociated = Boolean(constructor.formAssociated);
          if (definition.formAssociated) {
            const callbacks = Object.fromEntries(['formAssociatedCallback','formDisabledCallback','formResetCallback','formStateRestoreCallback']
              .map(name => [name, reaction(name)]));
            const pending = [];
            let draining = false, scheduled = false;
            const drain = () => {
              if (draining) return;
              draining = true;
              try {
                for (let index = 0; index < pending.length; index++) {
                  const job = pending[index];
                  try { callPage(job.callback, realm.wrap(job.element), job.args); }
                  catch (error) { reportException(error); }
                }
              } finally { pending.length = 0; draining = false; }
            };
            definition.enqueueFormReactions = (element, reactions, defer = false) => {
              for (const [name, args] of reactions) {
                const callback = callbacks[name];
                if (callback) pending.push({element, callback, args:name === 'formAssociatedCallback' ? [realm.wrap(args[0])] : args});
              }
              if (!defer) return drain();
              if (!pending.length || scheduled) return;
              scheduled = true;
              hostQueueMicrotask(() => {scheduled = false; if (!disposed) runTask(drain); else pending.length = 0;});
            };
            definition.enqueueFormReaction = (element, name, args, defer = false) => definition.enqueueFormReactions(element, [[name,args]], defer);
          }
          if (move || connect || disconnect) registerConnectedMoveCallback(Adapter, function() {
            const wrapper = realm.wrap(this);
            if (move) callPage(move, wrapper, []);
            else {
              if (disconnect) callPage(disconnect, wrapper, []);
              if (connect) callPage(connect, wrapper, []);
            }
          });
        } finally { record.defining = false; }
        customElementConstructors.set(tag, constructor);
        customElementDefinitions.set(constructor, definition);
        // The host collects connected candidates up until define(). Settle the
        // page promise at registration before upgrades can queue microtasks.
        const pending = record.promises.get(tag);
        if (pending) {
          const callbacks = record.native[customElementSymbols.callbacks];
          const settle = () => {
            record.promises.delete(tag);
            pending.resolve(constructor);
          };
          const upgrades = callbacks.get(tag);
          if (upgrades) upgrades.unshift(settle);
          else callbacks.set(tag, [settle]);
        }
        try { record.native.define(tag, Adapter, extension === null ? undefined : {extends:extension}); }
        catch (error) {
          // The definition is observable while existing elements upgrade.
          // Validation failures happen before registration; constructor errors
          // can happen afterward and must not erase that registered identity.
          if (record.native.get(tag) !== Adapter) {
            customElementConstructors.delete(tag);
            customElementDefinitions.delete(constructor);
          }
          throw error;
        }
      },
      upgrade(element) {
        if (customElementStates.has(element)) return;
        const name = element[customElementSymbols.isValue] ?? element.localName;
        const definition = customElementDefinitions.get(customElementConstructors.get(name));
        if (!definition || definition.localName !== element.localName) return;
        const Adapter = definition.Adapter;
        Object.setPrototypeOf(element, Adapter.prototype);
        const previous = Adapter[customElementSymbols.customElementUpgradeTarget];
        Adapter[customElementSymbols.customElementUpgradeTarget] = element;
        try {
          new Adapter();
          element[customElementSymbols.customElementDefineCallback] = null;
          if (element.isConnected) element[customElementSymbols.connectedToDocument]();
        } catch (error) { reportException(error); }
        finally { Adapter[customElementSymbols.customElementUpgradeTarget] = previous; }
      },
    };
  }
  const customRegistries = createCustomElementRegistryInterface({window, nodeOf,
    definitionOperations:customElementOperations,
    globalConstructors:customElementConstructors, globalDefinitions:customElementDefinitions});

  // The frontend owns the viewport of ordinary tabs and embedded frames.
  // There are currently no script-created auxiliary windows to resize.
  function requestWindowResize(method, count, width, height) {
    if (count < 2) throw new realm.inputValueIntrinsics.TypeError(method + " requires two arguments");
    bindingNumber(width, realm, method);
    bindingNumber(height, realm, method);
  }
  const mediaQueryMatches = createViewportMediaMatcher();
  const mediaQueries = new WeakMap(), watchedQueries = new Map();
  function queryOf(list) {
    if (!mediaQueries.has(list)) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return mediaQueries.get(list);
  }
  const queryKey = Symbol();
  class MediaQueryList extends eventTargets.EventTarget {
    constructor(key, query) {
      if (key !== queryKey) throw new realm.inputValueIntrinsics.TypeError("Illegal constructor");
      super();
      mediaQueries.set(this, query);
      eventTargets.observeListeners(this, ["change"], active => {
        if (!active) watchedQueries.delete(this);
        else if (!watchedQueries.has(this)) watchedQueries.set(this, mediaQueryMatches(query, hooks.viewport()));
      });
    }
    get media() { return queryOf(this); }
    get matches() { return mediaQueryMatches(queryOf(this), hooks.viewport()); }
    addListener(listener) { queryOf(this); super.addEventListener("change", listener); }
    removeListener(listener) { queryOf(this); super.removeEventListener("change", listener); }
  }
  eventTargets.defineHandler(MediaQueryList.prototype, "change", queryOf);
  Object.defineProperty(MediaQueryList.prototype, Symbol.toStringTag, {value:"MediaQueryList", configurable:true});
  class OverconstrainedError extends DOMException {
    constructor(constraint, message = "") {
      const typeError = (_name, text) => new realm.inputValueIntrinsics.TypeError(text);
      if (!arguments.length) throw typeError("TypeError","A constraint name is required");
      const name = encodingString(constraint,typeError);
      super(encodingString(message,typeError),"OverconstrainedError");
      mediaConstraintNames.set(this,name);
    }
    get constraint() {
      if (!mediaConstraintNames.has(this)) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return mediaConstraintNames.get(this);
    }
  }
  Object.defineProperty(OverconstrainedError.prototype,"constraint",{enumerable:true});
  Object.defineProperty(OverconstrainedError.prototype,Symbol.toStringTag,{value:"OverconstrainedError",configurable:true});
  let cookieStore,CookieStore,stopCookieObserver;
  if (secureContext) {
    ({CookieStore,cookieStore}=createCookieStore({
      targets:eventTargets, fail:message=>new realm.inputValueIntrinsics.TypeError(message), DOMException,
      url:()=>disposed?null:hooks.cookieStoreUrl(),
      write:assignment=>hooks.writeStoreCookie(assignment),
      read:()=>hooks.cookieStoreRecords(),expose:value=>realm.exposeClonedData(value),
    }));
    eventTargets.defineHandler(CookieStore.prototype, "change", self => {
      if (self !== cookieStore) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    });
    eventTargets.observeListeners(cookieStore, ["change"], active => {
      if (active && !stopCookieObserver) {
        stopCookieObserver = hooks.observeStoreCookies((changed, deleted, stillCurrent) => {
          hostSetTimeout(() => {
            if (disposed || !stillCurrent()) return;
            runTask(() => eventTargets.dispatchTrusted(cookieStore, new uiEvents.CookieChangeEvent("change", {
              changed:changed.map(cookie => cookieItem(cookie)), deleted:deleted.map(cookie => cookieItem(cookie, true))
            })));
          }, 0);
        });
      } else if (!active) {
        stopCookieObserver?.();
        stopCookieObserver = undefined;
      }
    });
  }
  const textEncoder = createTextEncoderInterface();
  const api = {
    OverconstrainedError,
    ...(cookieStore && {CookieStore, cookieStore}),
    Option: optionConstructor(document, realm, elementInterfacePrototypes.get('HTMLOptionElement'), () => pageGlobal ?? globalThis),
    ...webAudio.api,
    ...textTracks.interfaces,
    ...fontLoading?.interfaces,
    isSecureContext: secureContext,
    credentialless: !!hooks.credentialless,
    ...(clipboardItems && {ClipboardItem:clipboardItems.ClipboardItem}),
    // window.origin (HTML §7.2.2.4): the document's origin, which an about:blank or
    // about:srcdoc frame inherits and a sandboxed one has opaque.
    origin: hooks.frames?.self.origin() ?? new URL(document.URL).origin,
    document: documentBinding,
    Location, location,
    navigator: platform.navigator,
    ...xr?.interfaces,
    History,
    history,
    ...navigationAPI.interfaces,
    screen: platform.screen,
    visualViewport: platform.visualViewport,
    ...certificates.interfaces,
    ...idb.interfaces,
    indexedDB:idb.indexedDB,
    ...cacheStorage?.interfaces,
    ...webLocks?.interfaces,
    ...keyboard?.interfaces,
    ...mediaSession.interfaces,
    MediaCapabilities:mediaCapabilities.MediaCapabilities,
    ...mediaDevices?.interfaces,
    ...gpu?.interfaces,
    ...webnn?.interfaces,
    ...modelContext?.interfaces,
    localStorage: platform.localStorage,
    sessionStorage: platform.sessionStorage,
    console: pageConsole,
    setTimeout: (handler, delay = 0, ...args) => schedule(handler, delay, args, false),
    setInterval: (handler, delay = 0, ...args) => schedule(handler, delay, args, true),
    // Each is its own function with its Web IDL length (handles are optional for the clears).
    clearTimeout: (id = undefined) => cancel(id),
    clearInterval: (id = undefined) => cancel(id),
    ...idleInterface.api,
    CanvasRenderingContext2D, ...canvases.interfaces, Path2D:paths.Path2D,
    structuredClone: (value, options = undefined) => realm.exposeClonedData(messaging.ports.structuredClone(value, options)),
    atob: (value) => hostAtob(String(value)),
    btoa: (value) => hostBtoa(String(value)),
    TextEncoder: textEncoder.TextEncoder,
    TextDecoder: textDecoderInterface(() => pageGlobal ?? globalThis),
    Origin:createOriginInterface({global:()=>pageGlobal,origin:idbOrigin,typeError:platformTypeError,
      windowOrigin:messaging.windowOrigin,unwrap:nodeOf}),
    URL,
    URLSearchParams,
    // SES rewrites dynamic import() in evaluated classic scripts to this
    // hook. Resolve it through the same module loader and network boundary as
    // parser-inserted modules.
    __importSource__: (specifier) => moduleGraph.importSource(specifier, currentScript?.src || document.baseURI || document.URL),
    __import__: (specifier,options) => importDynamic(specifier, currentScript?.src || document.baseURI || document.URL,options),
    performance: platform.performance,
    PerformancePaintTiming: userTiming.PerformancePaintTiming,
    ...userTiming.layoutShift.interfaces,
    ...userTiming.contentPaint.interfaces,
    ...userTiming.eventTiming.interfaces,
    ...softNavigation.interfaces,
    ...animationTiming.interfaces,
    ...userTiming.lifecycle.interfaces,
    PerformanceLongTaskTiming: userTiming.longTasks.PerformanceLongTaskTiming,
    TaskAttributionTiming: userTiming.longTasks.TaskAttributionTiming,
    PerformanceEntry: userTiming.PerformanceEntry,
    PerformanceMark: userTiming.PerformanceMark,
    PerformanceMeasure: userTiming.PerformanceMeasure,
    PerformanceResourceTiming: userTiming.PerformanceResourceTiming,
    PerformanceServerTiming: userTiming.PerformanceServerTiming,
    PerformanceTimingConfidence: userTiming.PerformanceTimingConfidence,
    PerformanceNavigationTiming: userTiming.PerformanceNavigationTiming,
    PerformanceTiming: userTiming.PerformanceTiming,
    PerformanceNavigation: userTiming.PerformanceNavigation,
    PerformanceObserver: userTiming.PerformanceObserver,
    PerformanceObserverEntryList: userTiming.PerformanceObserverEntryList,
    crypto: platform.crypto,
    ...platform.interfaces,
    CSSStyleDeclaration: cssStyleDeclarationInterface(realm),
    Animation:ScriptAnimation,CSSAnimation:animations.CSSAnimation,CSSTransition:animations.CSSTransition,AnimationPlaybackEvent,AnimationTimeline:documentTimelines.AnimationTimeline,DocumentTimeline:documentTimelines.DocumentTimeline,
    ScrollTimeline:documentTimelines.ScrollTimeline,ViewTimeline:documentTimelines.ViewTimeline,
    CloseWatcher:closeWatchers.CloseWatcher,
    AnimationEffect:keyframeEffects.AnimationEffect,KeyframeEffect:keyframeEffects.KeyframeEffect,
    ...typedOM.interfaces,
    ...matrices.interfaces,
    ...geometry.interfaces,
    DOMRectList: realm.rectLists.DOMRectList,
    SVGPoint:geometry.interfaces.DOMPoint,
    SVGRect:geometry.interfaces.DOMRect,
    ValidityState: validity.Interface,
    ...trustedTypes.interfaces,
    Sanitizer: realm.htmlSanitizer.Sanitizer,
    trustedTypes: trustedTypes.trustedTypes,
    Event,
    ErrorEvent: errorReporting.ErrorEvent,
    reportError: function reportError(error) {
      if (!arguments.length) throw new pageGlobal.TypeError('reportError requires an error argument');
      errorReporting.report(error, {filename:(errorSourceContext.getStore() ?? currentErrorLocation()).filename});
    },
    ProgressEvent: progressEventInterface(Event, () => pageGlobal ?? globalThis),
    CustomEvent,
    ...uiEvents,
    ...rangeInterfaces(realm,elementInterfacePrototypes,rangeConstructor(realm)),
    CaretPosition: caretPositionConstructor(realm),
    // new Audio(src): an <audio> element, not in the document (HTML §4.8.11).
    Audio: legacyElementFactory('Audio',elementInterfacePrototypes.get('HTMLAudioElement'),realm,([src])=>{
      if(src!==undefined)src=encodingString(src,(_name,message)=>new realm.inputValueIntrinsics.TypeError(message));
      const audio = document.createElement("audio");
      audio.setAttribute("preload", "auto");
      if (src !== undefined) {
        audio.setAttribute("src", src);
        hooks.queueMediaSelection?.(audio);
      }
      return realm.wrap(audio);
    }),
    TimeRanges: mediaScope.TimeRanges,
    MediaSource: mediaScope.MediaSource,
    SourceBuffer: mediaScope.SourceBuffer,
    MediaError,
    RemotePlayback,
    MediaRecorder: recorders.MediaRecorder,
    MediaStream: mediaStreams.MediaStream,
    MediaStreamTrack: mediaStreams.MediaStreamTrack,
    CanvasCaptureMediaStreamTrack: mediaStreams.CanvasCaptureMediaStreamTrack,
    VideoPlaybackQuality: videoQuality.VideoPlaybackQuality,
    ...observers,
    ...network,
    ...(secureContext ? {ImageCapture:mediaStreams.imageCaptureInterface(imageApi.adoptBitmap)} : {}),
    CSS: Object.defineProperty({
      ...typedOM.factories,
      registerProperty(definition) {
        const error = (name,message) => name === 'TypeError'
          ? new pageGlobal.TypeError(message) : new pageGlobal.DOMException(message,name);
        if (definition == null) definition = {};
        if (!['object','function'].includes(typeof definition)) throw error('TypeError','A property definition is required');
        // Web IDL dictionaries read members in lexicographic order, once each.
        const inherits = definition.inherits;
        if (inherits === undefined) throw error('TypeError','inherits is required');
        const initial = definition.initialValue;
        const initialValue = initial === undefined ? undefined : encodingString(initial,error);
        const rawName = definition.name;
        if (rawName === undefined) throw error('TypeError','name is required');
        const name = encodingString(rawName,error);
        const rawSyntax = definition.syntax;
        const syntax = rawSyntax === undefined ? '*' : encodingString(rawSyntax,error);
        ensurePropertyRegistry(document).register({name,syntax,inherits:Boolean(inherits),initialValue},
          {error,supports:supportsDeclaration,baseURL:document.baseURI});
        hooks.propertyRegistryChanged?.();
      },
      escape(value) {
        if (!arguments.length) throw new pageGlobal.TypeError('CSS.escape requires a string');
        return cssEscape(encodingString(value, (_name, message) => new pageGlobal.TypeError(message)));
      },
      supports(property, value = undefined) {
        if (arguments.length === 0) throw new (pageGlobal?.TypeError ?? TypeError)("CSS.supports requires an argument");
        return arguments.length === 1 ? supportsCSS(String(property), true)
          : supportsDeclaration(String(property), String(value));
      },
    }, Symbol.toStringTag, {value: 'CSS', configurable: true}),
    CSSRule,
    CSSKeyframesRule,
    CSSKeyframeRule,
    CSSFontFaceRule,
    CSSStyleRule,
    CSSNestedDeclarations,
    CSSNamespaceRule,
    CSSPropertyRule,
    CSSGroupingRule,
    MediaList,
    CSSConditionRule,
    CSSScopeRule,
    CSSContainerRule,
    CSSSupportsRule,
    CSSMediaRule,
    StyleSheet,
    CSSStyleSheet, StyleSheetList, CSSRuleList,
    NodeFilter,
    // Collections are represented by snapshot arrays internally. Expose the
    // standard collection prototypes used by compatibility shims; their
    // Array methods are generic and work with those snapshots.
    NodeList: realm.nodeLists.NodeList,
    HTMLCollection: realm.htmlCollections.HTMLCollection,
    HTMLOptionsCollection: realm.optionsCollections.HTMLOptionsCollection,
    HTMLFormControlsCollection: realm.formCollections.HTMLFormControlsCollection,
    RadioNodeList: realm.formCollections.RadioNodeList,
    Image: legacyElementFactory('Image',elementInterfacePrototypes.get('HTMLImageElement'),realm,([width,height])=>{
      const dimension=value=>{
        const number=bindingNumber(value,realm,'image dimension')>>>0;
        return number<=2147483647?number:0;
      };
      if(width!==undefined)width=dimension(width);
      if(height!==undefined)height=dimension(height);
      const image = document.createElement("img");
      if (width !== undefined) image.setAttribute("width", String(width));
      if (height !== undefined) image.setAttribute("height", String(height));
      return realm.wrap(image);
    }),
    ...customRegistries.globals,
    ...INTERFACES,
    ...traversalInterfaces,
    ...xpath.globals,
    ...internals.globals,
    DOMTokenList,
    DOMStringMap,
    Node: NodeInterface,
    Attr: AttrInterface,
    NamedNodeMap: NamedNodeMapInterface,
    Text: TextInterface,
    CharacterData: CharacterDataInterface,
    ProcessingInstruction: ProcessingInstructionInterface,
    DocumentType: DocumentTypeInterface,
    Element: ElementInterface,
    HTMLElement: HTMLElementInterface,
    Document: DocumentInterface,
    XMLDocument: XMLDocumentInterface,
    DOMImplementation: realm.DOMImplementation,
    HTMLDocument: DocumentInterface,
    DocumentFragment: DocumentFragmentInterface,
    DOMParser,
    XMLSerializer,
    ...typeCheckInterfaces(),
    getComputedStyle: (element, pseudoElement = null) => {
      const node = nodeOf(element);
      const pseudoText = pseudoElement == null ? '' : normalizeSelectorPseudos(encodingString(pseudoElement, (_name,message)=>new pageGlobal.TypeError(message)));
      const pseudo = !pseudoText.startsWith(':') ? null : /^::picker\(\s*select\s*\)$/i.test(pseudoText) ? 'picker(select)'
        : /^::[a-z-]+$|^:(?:before|after|first-line|first-letter)$/.test(pseudoText) ? pseudoText.replace(/^::?/, '') : '\0';
      const ownerHooks = () => {
        const target = node?.ownerDocument === document ? hooks : documentStyleHooks.get(node?.ownerDocument);
        target?.prepareStyleRead?.();
        return target;
      };
      return computedStyleBinding((needsLayout) => {
        // Detached elements have no resolved values, even if the style engine
        // still retains their last connected style. Check every live read so
        // an existing declaration also empties on removal and revives on attach.
        if (!node?.isConnected) return { style: null, bounds: null, element: node };
        const target = ownerHooks();
        const style = target?.computedStyle(node, needsLayout, pseudo);
        if (!pseudo && needsLayout && style && style.display!=='none' &&
          node.namespaceURI==='http://www.w3.org/2000/svg' && ['rect','image','foreignObject'].includes(node.localName)) {
          const viewport=svgViewportSize(node.ownerSVGElement,target);
          const used=key=>Math.max(0,Number(resolveLength(style[key],viewport[key]))||0);
          return {style,element:node,bounds:{svgGeometry:true,width:used('width'),height:used('height')}};
        }
        return {
          style,
          bounds: !pseudo && needsLayout && style && style.display !== "none" && node?.isConnected ? (target.layoutBounds?.(node) ?? target.boundsOf(node)) : null,
          element: node,
        };
      }, name => supportsStyleProperty(element.style, name),
      () => node?.isConnected ? ownerHooks()?.computedStyle(node, false, pseudo) : null,
      (updateStyle = true) => node?.isConnected ? ownerHooks()?.customProperties?.(node, updateStyle, pseudo) : null, computedStyleIterator,
      name => ownerHooks()?.registeredProperty?.(name), realm.cssStyleDeclaration.prototype, realm.inputValueIntrinsics.DOMException);
    },
    Selection: selections.Selection,
    getSelection: () => realm.selection(),
    MediaQueryList,
    matchMedia(query) {
      if (!arguments.length) throw new realm.inputValueIntrinsics.TypeError("matchMedia requires a query");
      return new MediaQueryList(queryKey, mediaText(encodingString(query, (_, message) => new realm.inputValueIntrinsics.TypeError(message))));
    },
    scrollTo: (x = undefined, y = undefined) => scrollArguments(hooks, x, y, false, platformTypeError),
    scroll: (x = undefined, y = undefined) => scrollArguments(hooks, x, y, false, platformTypeError),
    scrollBy: (x = undefined, y = undefined) => scrollArguments(hooks, x, y, true, platformTypeError),
    alert: (message = "") => { showDialog("alert", String(message), ""); },
    confirm: (message = "") => Boolean(showDialog("confirm", String(message), "")),
    prompt: (message = "", value = "") => showDialog("prompt", String(message), String(value)) ?? null,
    print: () => {},
    focus: () => {},
    blur: () => {},
    close: () => hooks.frames?.self.close?.(),
    open(url='',target='_blank',features=''){
      const name=String(target)||'_blank';
      const input=String(url);
      let href;
      try{href=messaging.entryURL(input||'about:blank').href;}
      catch{throw new DOMException('Invalid window URL','SyntaxError');}
      const flags=new Map();
      for(const [,key,value] of String(features).toLowerCase().matchAll(/([^\s,=]+)(?:\s*=\s*([^\s,=]*))?/g))
        flags.set(key,!value||value==='yes'||value==='true'||parseInt(value,10)!==0&&Number.isFinite(parseInt(value,10)));
      const noreferrer=flags.get('noreferrer')===true;
      const noopener=noreferrer||flags.get('noopener')===true;
      return messaging.open(this,{url:href,empty:!input,name:name.toLowerCase()==='_blank'?'':name,noopener,noreferrer});
    },
    resizeTo(width, height) { requestWindowResize("resizeTo", arguments.length, width, height); },
    resizeBy(x, y) { requestWindowResize("resizeBy", arguments.length, x, y); },
    postMessage: messaging.postMessage,
    MessageChannel: messaging.MessageChannel,
    MessagePort: messaging.MessagePort,
    BroadcastChannel: broadcasts.BroadcastChannel,
    Notification: notificationInterface({global:()=>pageGlobal,baseURL:()=>document.baseURI,targets:eventTargets,Event,
      queueTask:fn=>hostSetTimeout(()=>{if(!disposed)runTask(fn)},0),
      clone:value=>realm.exposeClonedData(messaging.ports.cloneForStorage(value))}),
  };
  Object.defineProperty(api.HTMLScriptElement,'supports',{configurable:true,writable:true,enumerable:true,
    value:function supports(type){
      if(!arguments.length)throw new TypeError('A script type is required');
      return ['classic','module','importmap','speculationrules'].includes(''+type);
    }});
  Object.setPrototypeOf(api.FormDataEvent, api.Event);
  Object.setPrototypeOf(api.XMLHttpRequestEventTarget, api.EventTarget);
  Object.setPrototypeOf(api.XMLHttpRequestUpload, api.XMLHttpRequestEventTarget);
  Object.setPrototypeOf(api.XMLHttpRequest, api.XMLHttpRequestEventTarget);
  for (const [value,name] of ["NONE","LOADING","LOADED","ERROR"].entries())
    for (const target of [api.HTMLTrackElement,api.HTMLTrackElement.prototype])
      Object.defineProperty(target,name,{value,enumerable:true});
  const accessors = {
    innerWidth: viewportValue("width"),
    innerHeight: viewportValue("height"),
    outerWidth: viewportValue("width"),
    outerHeight: viewportValue("height"),
    screenX: viewportValue("screenX"),
    screenLeft: viewportValue("screenX"),
    screenY: viewportValue("screenY"),
    screenTop: viewportValue("screenY"),
    devicePixelRatio: viewportValue("devicePixelRatio"),
    scrollX: viewportValue("scrollX"),
    scrollY: viewportValue("scrollY"),
    pageXOffset: viewportValue("scrollX"),
    pageYOffset: viewportValue("scrollY"),
    // Indexed access uses the same child browsing contexts.
    length: () => hooks.frames?.self.children().length ?? 0,
  };

  let workers = null;
  const rejectionListener={};
  const promiseOwner=rejectionOwner(rejectionListener,()=>errorSourceContext.getStore()?.muted);
  if (mode === "ses") {
    hardenBindings();
    // Dedicated workers get a compartment each, with these of the page's utilities.
    workers = createWorkers({
      createCanvases,webnnAllowed,contentPolicy,trustedTypes,
      realm, eventTargets, ErrorEvent:errorReporting.ErrorEvent,
      documentUrl: () => document.URL, parseURL,
      fetchScript:(url,request)=>hooks.fetchScript(url,false,false,request),runTask,reportError,DOMException,
      recordResource:userTiming.recordResource,initiatorUrl,
      pageFetch:hooks.pageFetch,syncTransport:hooks.syncTransport,webSockets:hooks.webSockets,
      threadServices:{permissions:hooks.permissions,consoleMessage:recordConsoleMessage,presentCanvas:canvasLinks?.present},
      createBlobScope:hooks.dedicatedWorker?.createBlobScope??function createBlobScope(origin, freshOpaque = false){
        // An opaque origin is an identity, not the shared string "null".
        // A blob worker inherits its creator; a data worker gets a new one.
        const token=origin==='null'&&freshOpaque?Symbol('worker blob origin'):origin,owned=new Set();
        return {
          fork:(origin,fresh)=>createBlobScope(fresh?origin:token,fresh),
          create(blob){const url=mediaScope.create(blob,token);owned.add(url);return url;},
          lookup:url=>mediaScope.lookup(url,token),
          revoke(url){mediaScope.revoke(url,token);owned.delete(String(url));},
          dispose(){for(const url of owned)mediaScope.revoke(url,token);owned.clear();},
        };
      },
      constructorHelper,
      pagePorts: messaging.ports,isolated,isolation:hooks.isolation,userAgent,
      sharedChannel:hooks.sharedChannel,sharedRequest:hooks.sharedRequest,lookupBlob:url=>mediaScope.lookup(url),
      createIDBScope:hooks.createIDBScope,documentOrigin:()=>idbOrigin,
      createNavigator:platform.createWorkerNavigator,
      checkpoint:()=>{if(frameCheckpointSupported)drainMicrotasks();},
      createPerformance(timingClock, typeError, worker) {
        const {performance, PerformanceEntry, PerformanceMark, PerformanceMeasure,
          PerformanceObserver, PerformanceObserverEntryList, PerformanceResourceTiming, PerformanceServerTiming, recordResource} = userTimingApi(timingClock, false, worker);
        const {instance, Interface} = platformObject("Performance", performance, {typeError,
          parent:worker.EventTarget.prototype,base(prototype){
            function Target(){}
            Target.prototype=prototype;
            return Reflect.construct(worker.EventTarget,[],Target);
          }});
        Object.setPrototypeOf(Interface, worker.EventTarget);
        worker.installResourceRecorder(recordResource,instance);
        return {performance:instance, Performance:Interface, PerformanceEntry, PerformanceMark,
          PerformanceMeasure, PerformanceObserver, PerformanceObserverEntryList, PerformanceResourceTiming, PerformanceServerTiming};
      },
      globals: Object.fromEntries(["console", "atob", "btoa", "TextEncoder", "TextDecoder", "URL", "URLSearchParams",
        "structuredClone", "performance", "crypto", "isSecureContext", "navigator", "fetch", "Headers", "Request", "Response", "Blob",
        "File", "FormData", "AbortController", "AbortSignal", "DOMException"]
        .filter((name) => api[name] !== undefined).map((name) => [name, api[name]])
        .concat([["Math", Math], ["Date", Date], ["Intl", Intl], ...Object.entries(HOST_LANGUAGE_GLOBALS),
          ...Object.entries(HOST_STREAM_GLOBALS)])),
    });
    api.Worker = workers.Worker;
    if(hooks.sharedChannel)api.SharedWorker=workers.SharedWorker;
    // Host utilities are hardened before a page can see them: the engine
    // itself uses URL, TextEncoder and Intl, so pages must not change them.
    for (const value of [TextEncoder, TextDecoder, URL, URLSearchParams, Intl, Headers, Request, Response,
      AbortController, AbortSignal, FormData, Blob, File, NativeDOMException,
      ...Object.values(HOST_LANGUAGE_GLOBALS), ...Object.values(HOST_STREAM_GLOBALS)]) {
      harden(value);
    }
    // Everything in `api` is created per document; only shared host classes
    // (above) and the binding classes need hardening.
    const documentLexicals = Object.create(null);
    const compartment = new Compartment({
      __globalLexicals__: documentLexicals,
      globals: { ...api, Math, Date, Intl, ...HOST_LANGUAGE_GLOBALS, ...HOST_STREAM_GLOBALS },
      __options__: true,
    });
    pageGlobal = compartment.globalThis;
    worklets?.installCSS(api.CSS);
    // SES's own globals are not Web APIs; a browser has none of them.
    // (__import__ stays, hidden: SES rewrites import() in classic scripts to it.)
    for (const name of ["Compartment", "harden", "lockdown", "assert"]) {
      if (Object.getOwnPropertyDescriptor(pageGlobal, name)?.configurable) delete pageGlobal[name];
    }
    Object.defineProperty(pageGlobal, "__import__", { enumerable: false });
    Object.defineProperty(pageGlobal, "__importSource__", { enumerable: false });
    // window → Window.prototype → EventTarget.prototype, as in browsers.
    Object.setPrototypeOf(pageGlobal, WindowInterface.prototype);
    const PageArray=installRealmArray(pageGlobal,()=>ArrayRangeError),arrayPrototype=PageArray.prototype;
    Object.defineProperty(pageGlobal,ARRAY_LITERAL_HELPER,{value:array=>Object.setPrototypeOf(array,arrayPrototype)});
    errorStacks=createPageErrorStacks(()=>pageGlobal,()=>currentScript?.src||document.URL);
    pageGlobal.Error=errorInterface(pageGlobal.Error,exceptions.isError,undefined,errorStacks.expose);
    for(const name of ['EvalError','RangeError','ReferenceError','SyntaxError','TypeError','URIError','AggregateError'])
      pageGlobal[name] = errorInterface(pageGlobal[name],undefined,pageGlobal.Error,errorStacks.expose);
    pageGlobal.SuppressedError=suppressedErrorInterface(pageGlobal.Error,errorStacks.expose);
    const ArrayRangeError = pageGlobal.RangeError;
    errorStacks.initialize(pageGlobal.Error);
    const evaluateScript = createScriptEvaluator(compartment, pageGlobal, documentLexicals);
    installRealmNamespaces(pageGlobal);
    const member = installPagePrimitiveBuiltins(compartment, pageGlobal, () => helper.Function.prototype);
    // These algorithms always create a fresh intrinsic array. Species-aware
    // methods can return arbitrary author objects and must keep their identity.
    for (const [owner, key] of [[pageGlobal.Reflect, 'ownKeys'],
      ...['toReversed', 'toSorted', 'toSpliced', 'with'].map(key => [arrayPrototype, key])]) {
      const operation = owner[key];
      const value = {[key](...args) {
        return Object.setPrototypeOf(Reflect.apply(operation, this, args), arrayPrototype);
      }}[key];
      Object.defineProperty(value, 'length', {value: operation.length});
      Object.defineProperty(owner, key, {value});
    }
    Object.defineProperty(pageGlobal,CAUGHT_ERROR_HELPER,{value:caughtErrorAdopter(pageGlobal)});
    Object.defineProperty(pageGlobal,OBJECT_LITERAL_HELPER,{value:installPageObject(pageGlobal,()=>functionLiterals)});
    installPageCollections(pageGlobal);
    installPageDate(pageGlobal);
    Object.defineProperty(pageGlobal,REGEXP_LITERAL_HELPER,{value:installPageRegExp(pageGlobal,member)});
    Object.defineProperty(pageGlobal, MEMBER_HELPER, {value: member});
    const compilation=stringCompilation(trustedTypes,contentPolicy,pageGlobal.EvalError);
    const {evalSource}=compilation;
    const helper = constructorHelper(compartment, member, callbackRealm.register,undefined,
      code=>errorStacks.source(code,'<anonymous>'),compilation);
    Object.defineProperty(pageGlobal, CONSTRUCTOR_HELPER, { value: helper });
    // Indirect eval runs code as a classic script does: in the global scope,
    // its var and function declarations becoming globals, and its own direct
    // evals rewritten. A method has no prototype, like the built-in.
    const pageEval = { eval(source) {
      const code = evalSource(source);
      return code === undefined ? source : evaluatePrepared(prepareClassicScript(code), null, false);
    } }.eval;
    Object.defineProperty(pageGlobal, "eval", { value: markNative(pageEval, "eval"), writable: true, configurable: true });
    Object.defineProperty(pageGlobal, MAKE_EVAL_ENV, { value: (parent,lexical,onBinding) => evalEnvironment(pageGlobal,parent,lexical,onBinding) });
    Object.defineProperty(pageGlobal, DIRECT_EVAL_HELPER, { value: directEvalHelper(evaluateScript, pageGlobal, evalSource,
      code=>errorStacks.source(code,'<anonymous>')) });
    // A sloppy-mode function called without a receiver must see the page
    // global, never the engine's: the rewrite routes every such `this` here.
    const hostGlobal = globalThis;
    Object.defineProperty(pageGlobal, THIS_HELPER, {
      value: (value) => value === undefined || value === null || value === hostGlobal ? pageGlobal : value,
    });
    Object.defineProperty(pageGlobal, REFERENCE_HELPER, { value: referenceHelper(pageGlobal) });
    Object.defineProperty(pageGlobal, "Function", { value: helper.Function, writable: true, configurable: true });
    Object.setPrototypeOf(pageGlobal.Object,helper.Function.prototype);
    Object.setPrototypeOf(helper.Function.prototype,pageGlobal.Object.prototype);
    const iterators=installPageIterators(pageGlobal);
    installPageBinary(pageGlobal);
    installPageWeakReferences(pageGlobal);
    installPageIntl(pageGlobal);
    computedStyleIterator = PageArray.prototype.values;
    realm.nodeLists.setArrayMethods(PageArray.prototype);
    Object.defineProperty(realm.htmlCollections.HTMLCollection.prototype, Symbol.iterator, {
      value: PageArray.prototype.values, writable:true, configurable:true,
    });
    Object.defineProperty(elementInterfacePrototypes.get('HTMLSelectElement'), Symbol.iterator, {
      value: PageArray.prototype.values, writable:true, configurable:true,
    });
    Object.defineProperty(uiEvents.TouchList.prototype, Symbol.iterator, {
      value: PageArray.prototype.values, writable:true, configurable:true,
    });
    // DOMTokenList's value iterator methods are the page's Array operations;
    // numeric access remains live through the binding's indexed properties.
    for (const key of ['keys', 'values', 'entries', 'forEach', Symbol.iterator]) {
      Object.defineProperty(DOMTokenList.prototype, key, {
        value: PageArray.prototype[key], writable: true, configurable: true, enumerable: true,
      });
    }
    const functionLiterals=createPageFunctionLiterals(pageGlobal,helper,
      fn => animationTiming.capture(callbackRealm.register(fn), errorSourceContext.getStore()),iterators);
    installPagePromise(pageGlobal,promiseOwner.register);
    installPageAtomics(pageGlobal);
    installPageWebAssembly(pageGlobal);
    Object.defineProperty(pageGlobal,FUNCTION_LITERAL_HELPER,{value:functionLiterals.adopt});
    Object.setPrototypeOf(pageGlobal.Error,helper.Function.prototype);
    installGlobalAccessors(pageGlobal, accessors);
    for (const alias of ["window", "self", "top", "parent", "frames"]) {
      Object.defineProperty(pageGlobal, alias, { value: pageGlobal, writable: true, configurable: true });
    }
    defineFrameWindows(pageGlobal);
    installWindowAttributes(pageGlobal,storageDenied);
    installGlobalIsolation(pageGlobal,undefined,isolated,hooks.isolation);
    // document.currentScript can be null or point to a different script
    // when a callback imports a module. Bind the referrer at evaluation time
    // and keep the shared SES evaluator for scripts without imports.
    function classicImports(code, info) {
      if (!info || !code.includes("import") || !/\bimport\s*(?:\(|\/[/*])|__importSource__/.test(code)) return;
      const {baseURL, options} = info;
      return {
        __import__: (specifier,attributes) => importDynamic(specifier,baseURL,attributes,options),
        __importSource__: specifier => moduleGraph.importSource(specifier, baseURL, options),
      };
    }
    evaluatePrepared = (prepared, info, publish = true, position = null) => evaluateScript(prepared.code, {
        sloppyGlobalsMode: true,
        __moduleShimLexicals__: classicImports(prepared.code, info),
        // Classic scripts are sloppy-mode code, as in browsers, once the
        // rewrite has given every sloppy function's `this` the page global.
        __sloppyCode__: prepared.parsed && !prepared.strict,
        __evadeImportExpressionTest__: true,
        __evadeHtmlCommentTest__: true,
        // `eval(...)` in page code still goes through the compartment's safe
        // evaluator; rejecting every source that mentions it breaks real sites.
        __rejectSomeDirectEvalExpressions__: false,
      }, errorStacks.sourceSuffix(prepared.code, undefined, position), publish);
    evaluate = (source) => {
      return evaluatePrepared(prepareClassicScript(source));
    };
    // Capture the immutable, page-local member helper once per module. Looking
    // it up through the compartment scope on every rewritten property access
    // dominates loops such as CSS tokenization. Keep the module function in
    // its own scope so its top-level this and declarations retain ESM semantics.
    evaluateModuleCode = (code,url) => {
      const expression = escapeSesHtmlComments(code, "script");
      return compartment.evaluate(errorStacks.source(`(() => { const { ${MEMBER_HELPER} } = this; return ${expression} })()`,url), {
        __evadeHtmlCommentTest__: true,
        __evadeImportExpressionTest__: true,
        __rejectSomeDirectEvalExpressions__: false,
      });
    };
  } else {
    // Host mode: the renderer's own global object becomes the page global.
    pageGlobal = globalThis;
    // The page's APIs replace the engine's on this shared global; keep the
    // engine's own (fetch, timers, Headers...) for engine code first.
    preserveEngineGlobals(Object.keys(api));
    // Bun installs its own global event methods. Let the page inherit the
    // methods backed by this document's Window, including after navigation.
    for (const name of ['addEventListener','removeEventListener','dispatchEvent']) delete pageGlobal[name];
    Object.setPrototypeOf(pageGlobal, WindowInterface.prototype);
    for (const [name, value] of Object.entries(api)) defineGlobalValue(globalThis, name, value);
    installGlobalAccessors(globalThis, accessors);
    for (const alias of ["window", "self", "top", "parent", "frames"]) defineGlobalValue(globalThis, alias, globalThis);
    defineFrameWindows(globalThis);
    installWindowAttributes(globalThis,storageDenied);
    installGlobalIsolation(globalThis,undefined,isolated,hooks.isolation);
    Object.defineProperty(globalThis, REFERENCE_HELPER, { value: referenceHelper(globalThis), configurable: true });
    // No SES: constructors are the real ones.
    Object.defineProperty(globalThis, CONSTRUCTOR_HELPER, {
      value: (value, call = false) => call ? (...args) => Reflect.apply(value.constructor, value, args) : value.constructor,
      configurable: true,
    });
    // Indirect eval: sloppy mode in the global scope, exactly like a <script>.
    evaluate = (source) => (0, eval)(source);
    evaluateModuleCode = (code) => (0, eval)(code);
  }

  // Typed input APIs create fresh page Date values and errors using captured
  // intrinsics, even if page script later replaces the global constructors.
  callbackRealm.initialize(pageGlobal, mode === 'ses');
  exceptions.initialize(pageGlobal);
  eventTargets.registerIndexedTarget(pageGlobal,pageGlobal);
  Object.defineProperty(pageGlobal, 'event', {configurable:true, enumerable:true,
    get() { return currentEvent.realm?.wrapEvent(currentEvent.event); },
    set(value) { Object.defineProperty(this, 'event', {value,writable:true,configurable:true,enumerable:true}); },
  });
  realm.inputValueIntrinsics = { Promise: pageGlobal.Promise, Date: pageGlobal.Date, TypeError: pageGlobal.TypeError, RangeError: pageGlobal.RangeError, ArrayPrototype:pageGlobal.Array.prototype, ObjectPrototype:pageGlobal.Object.prototype, DOMException };
  platform.initialize(pageGlobal);
  textEncoder.initialize(pageGlobal);
  installWindowBars(pageGlobal, () => !disposed);
  performanceMemory.initialize(pageGlobal);
  matrices.initialize(pageGlobal);
  keyframeEffects.initialize(pageGlobal);
  animationReady.initialize(pageGlobal);
  documentTimelines.initialize(pageGlobal);
  animations.initialize(pageGlobal);
  const timelineMembers={get timeline(){
    const node=nodeOf(this);
    if(node?.nodeType!==9)throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
    return realmOf(this).hooks.animationTimeline(node);
  }};
  const timelineDescriptor=Object.getOwnPropertyDescriptor(timelineMembers,'timeline');
  Object.setPrototypeOf(timelineDescriptor.get,pageGlobal.Function.prototype);
  Object.defineProperty(DocumentInterface.prototype,'timeline',{...timelineDescriptor,enumerable:true});
  geometry.initialize(pageGlobal);
  if(xr)xr.initialize(pageGlobal,!prerendering&&hooks.tabVisible?.()!==false);
  userTiming.eventTiming.initialize(pageGlobal);
  imageApi.initialize(pageGlobal);
  paths.initialize(pageGlobal);
  typedOM.initialize(pageGlobal);
  fontLoading?.initialize(pageGlobal);
  installAncestorOrigins(location, pageGlobal, hooks.frames?.self, idb.createStringList, () => !disposed);
  installKeyboardEventMethods(realm);
  installLegacyEventFactory(DocumentInterface.prototype, realm);
  installNodeTextAccessors(NodeInterface.prototype, CharacterDataInterface.prototype, realm);
  installOuterHTMLAccessor(ElementInterface.prototype, realm);
  // The script-specific setters are separate from the generic Node and
  // HTMLElement operations, which can still be called on script elements.
  for(const [prototype,key] of [[NodeInterface.prototype,'textContent'],[HTMLElementInterface.prototype,'innerText']]){
    const descriptor=Object.getOwnPropertyDescriptor(prototype,key);
    if(!descriptor?.set)continue;
    Object.defineProperty(elementInterfacePrototypes.get('HTMLScriptElement'),key,{
      configurable:true,enumerable:true,
      ...Object.getOwnPropertyDescriptor({
        get [key](){htmlInterfaceReceiver(this,['script']);return descriptor.get.call(this)},
        set [key](value){
          htmlInterfaceReceiver(this,['script']);
          const text=realmOf(this).trustedTypes.convert('TrustedScript',value===null?'':value,'HTMLScriptElement '+key);
          approvedScriptText.set(nodeOf(this),text);
          descriptor.set.call(this,text);
        },
      },key),
    });
  }
  installNodeQueryMethods(NodeInterface.prototype, DocumentInterface.prototype, DocumentFragmentInterface.prototype, svgTags.get("svg"), realm);
  installNodeComparisonMethods(NodeInterface.prototype, realm);
  installMoveBeforeMethods([[ElementInterface.prototype,1],[DocumentInterface.prototype,9],[DocumentFragmentInterface.prototype,11]], realm);
  installHTMLParsingMethods(ElementInterface.prototype, realm.shadowRootPrototype,
    elementInterfacePrototypes.get('HTMLTemplateElement'), DocumentInterface, realm, (markup,options) => {
      parserWindow ??= createInertWindow(document.URL);
      const parsed=prepareDetachedDocument(parseDetachedHTMLDocument(parserWindow,markup,options), {
        contentType:'text/html', sourceDocument:document,
      });
      observeDetailsChanges(parsed,queueDetails);
      return parsed;
    });
  const Pattern = urlPatternInterface(() => pageGlobal);
  if (Pattern) Object.defineProperty(pageGlobal, 'URLPattern', {value:Pattern, writable:true, configurable:true});
  idleInterface.initialize(pageGlobal);
  const disposeScheduler = installTaskScheduler(pageGlobal, runTask, eventTargets, pageGlobal,
    callback => animationTiming.invoke('user-callback', 'SchedulerPostTaskCallback',
      currentErrorLocation(), callback, () => Reflect.apply(callback, undefined, [])));
  videoQuality.initialize(pageGlobal);
  videoFrames.initialize(pageGlobal);
  formData.initialize(pageGlobal);
  realm.fileLists.initialize(pageGlobal);
  realm.rectLists.initialize(pageGlobal);
  abortSignals.initialize(pageGlobal);
  observables.initialize(pageGlobal);
  broadcasts.initialize(pageGlobal);
  networkContext.initialize(pageGlobal);xhrContext.initialize(pageGlobal);
  xpath.initialize(pageGlobal);
  internals.initialize(pageGlobal);
  customRegistries.initializeIntrinsics(pageGlobal);

  const windowEventReceiver=receiver=>{
    if(receiver!=null && receiver!==pageGlobal && receiver!==realm.hooks.defaultView?.())
      throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
    return window;
  };
  for (const type of WINDOW_HANDLER_EVENTS) {
    defineEventHandlerProperty(pageGlobal, type, windowEventReceiver, () => realm);
  }
  for (const prototype of [ElementInterface.prototype, DocumentInterface.prototype])
    for (const type of ["search", "beforecopy", "beforecut", "beforepaste"])
      defineEventHandlerProperty(prototype, type, nodeOf, () => realm);
  for (const type of ["webkitfullscreenchange", "webkitfullscreenerror"])
    defineEventHandlerProperty(DocumentInterface.prototype, type, nodeOf, () => realm);
  const secureRawPointer = secureContext;
  if (secureRawPointer) {
    for (const [prototype,namespace] of [[HTMLElementInterface.prototype,HTML_NAMESPACE],[svgPrototype,SVG_NAMESPACE],
        [mathmlPrototype,MATHML_NAMESPACE],[DocumentInterface.prototype,null]]) {
      defineEventHandlerProperty(prototype,'pointerrawupdate',receiver=>{
        const node=nodeOf(receiver);
        if(namespace ? node?.namespaceURI!==namespace : node?.nodeType!==9)
          throw new realm.inputValueIntrinsics.TypeError('Illegal invocation');
        return node;
      },()=>realm);
    }
    defineEventHandlerProperty(pageGlobal, "pointerrawupdate", windowEventReceiver, () => realm);
    for (const type of ["devicemotion", "deviceorientation", "deviceorientationabsolute"])
      defineEventHandlerProperty(pageGlobal, type, () => window, () => realm);
  }
  for (const [name, tag] of [["HTMLBodyElement", "body"], ["HTMLFrameSetElement", "frameset"]]) {
    const ownerWindow = receiver => {
      const node = nodeOf(receiver);
      if (node?.namespaceURI !== HTML_NAMESPACE || node.localName !== tag)
        throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      const owner = realmOf(receiver);
      return node.ownerDocument === owner.window.document ? owner.hooks.pageGlobal() : null;
    };
    for (const type of BODY_WINDOW_EVENTS) {
      const key = "on" + type;
      Object.defineProperty(elementInterfacePrototypes.get(name), key, {
        configurable: true, enumerable: true,
        get() { return ownerWindow(this)?.[key] ?? null; },
        set(value) { const target = ownerWindow(this); if (target) target[key] = value; },
      });
    }
  }
  errorReporting.installOnError();
  // Unhandled rejections become events on the window (HTML §8.1.5.7): a page
  // that cancels unhandledrejection handles the rejection itself.
  const { PromiseRejectionEvent } = uiEvents;
  const reportedRejections = new WeakMap();
  Object.assign(rejectionListener,{
    unhandled: (reason, promise) => {
      if (disposed) return false;
      if (promise && typeof promise === "object") reportedRejections.set(promise, reason);
      return runTask(() => {
        const event = new PromiseRejectionEvent("unhandledrejection", { cancelable: true, promise, reason });
        eventTargets.dispatchTrusted(pageGlobal,event);
        return event.defaultPrevented;
      }) === true;
    },
    handled: (promise) => {
      if (disposed || !reportedRejections.has(promise)) return;
      const reason = reportedRejections.get(promise);
      reportedRejections.delete(promise);
      hostSetTimeout(() => {
        if(!disposed)runTask(() => eventTargets.dispatchTrusted(pageGlobal,new PromiseRejectionEvent("rejectionhandled", { promise, reason })));
      },0);
    },
  });
  const stopRejectionEvents=onPromiseRejection(rejectionListener);
  // Before any page script: the Web APIs print and name themselves as built-ins,
  // and the global has a browser's tags and enumerability.
  if(mode==='ses')rebasePageObjectInterfaces(pageGlobal);
  const disposeServiceWorker=mode==='ses' && secureContext && hooks.serviceChannel && idbOrigin!=='null'
    ? installServiceWorkerContainer({channel:hooks.serviceChannel,global:pageGlobal,navigator:platform.navigator,trustedTypes,contentPolicy,
        realm,targets:eventTargets,ports:messaging.ports,href:document.URL,base:()=>document.baseURI || document.URL,
        nested:!!hooks.frames?.parent,runTask})
    : null;
  const storageBuckets=secureContext?installStorageBuckets({global:pageGlobal,navigator:platform.navigator,
    origin:idbOrigin,createScope:hooks.createIDBScope,idb,cacheStorage,ports:messaging.ports,runTask}):null;
  if(secureContext)installFilePickers({global:pageGlobal,origin:idbOrigin,frame:hooks.frames?.self,
    activation,active:()=>!disposed&&!hiddenForHistory});
  storageAccess=installStorageAccess({global:pageGlobal,origin:idbOrigin,secure:secureContext,
    frame:hooks.frames?.self,hooks,idb,getDirectory:storageBuckets?.getDirectory});
  webLocks?.attachNavigator(platform.navigator);
  webLocks?.initialize(pageGlobal);
  keyboard?.attachNavigator(platform.navigator);
  keyboard?.initialize(pageGlobal);
  mediaSession.initialize(pageGlobal, platform.navigator);
  mediaCapabilities.initialize(pageGlobal,platform.navigator);
  mediaDevices?.initialize(pageGlobal,platform.navigator);
  gpu?.attachNavigator(platform.navigator);
  gpu?.initialize(pageGlobal);
  webnn?.initialize(pageGlobal,platform.navigator);
  webAudio.initialize(pageGlobal);
  if(mode==='ses')localizePageApiFunctions(pageGlobal);
  // IDB's Web IDL conversion captures the document's final intrinsic methods.
  idb.initialize(pageGlobal);
  certificates.initialize(pageGlobal);
  markNativeApi(pageGlobal);
  // The legacy Web Audio alias keeps the standard constructor's name.
  markNative(webAudio.api.AudioContext, "AudioContext");
  applyGlobalShape(pageGlobal, [Object.prototype, Function.prototype, Array.prototype, Error.prototype,
    Promise.prototype, pageGlobal.Promise?.prototype, RegExp.prototype, Date.prototype, Map.prototype, Set.prototype]);

  function queueUnstartedScript(script) {
    if(createdScripts.has(script)||startedScripts.has(script))return;
    createdScripts.add(script);
    unstartedCreatedScripts++;
  }
  scriptCloned.set(document,(source,copy)=>{
    if(createdScripts.has(source)||dormantScripts.has(source))queueUnstartedScript(copy);
  });
  function markScriptStarted(script) {
    dormantScripts.delete(script);
    startedScripts.add(script);
    if (createdScripts.delete(script)) unstartedCreatedScripts--;
  }

  // An empty script stays eligible after insertion. Only later children or a
  // src assignment can start it, not arbitrary attribute changes.
  scriptSourceChanged.set(document, startConnectedScript);
  function startConnectedScript(script) {
    if (!disposed && createdScripts.has(script) && script.isConnected && script.ownerDocument === document)
      runInsertedScript(script);
  }

  function updateModuleLink(link) {
    if (disposed || hooks.scriptsBlocked || link.namespaceURI !== HTML_NAMESPACE || link.ownerDocument !== document) return;
    const matches = link.getAttribute("rel")?.toLowerCase().split(/\s+/).includes("modulepreload")
      && !!link.getAttribute("href");
    if (!link.isConnected) {
      if (matches && !pendingModuleLinks.has(link)) {
        pendingModuleLinks.add(link);
        detachedModuleLinks++;
      }
      return;
    }
    if (pendingModuleLinks.delete(link)) detachedModuleLinks--;
    if (!matches) { moduleLinks.delete(link); return; }
    let url;
    try { url = new URL(link.getAttribute("href"), link.baseURI || document.URL).href; }
    catch { queueScriptSourceError(link); return; }
    if (moduleLinks.get(link)?.url === url) return;
    const request = {url};
    moduleLinks.set(link, request);
    const notify = ok => hostSetTimeout(() => {
      if (!disposed && link.isConnected && moduleLinks.get(link) === request)
        fireScriptEvent(link, ok ? "load" : "error");
    }, 0);
    moduleGraph.preload(url, {element:link}).then(result => notify(!result.error), () => notify(false));
  }

  function startInsertedScripts(nodes, steps) {
    for (const node of nodes) {
      if (node.localName === "video" || node.localName === "audio") hooks.mediaInserted?.(node);
    }
    if (detachedModuleLinks) for (const node of nodes) {
      if (node.nodeType !== 1 || !node.isConnected) continue;
      if (node.localName === "link") updateModuleLink(node);
      else if (node.firstElementChild) for (const link of node.getElementsByTagNameNS(HTML_NAMESPACE, "link"))
        updateModuleLink(link);
    }
    if (steps) {
      // Build the post-connection list before a script can mutate it. Check
      // connectedness again before each operation, including nested scripts.
      const actions = [];
      const stack = [...nodes].reverse();
      while (stack.length) {
        const node = stack.pop();
        if (node.nodeType !== 1 || !node.isConnected) continue;
        if (steps.has(node) || createdScripts.has(node)) actions.push(node);
        const children = node[customElementSymbols.elementArray];
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      for (const node of actions) if (node.isConnected) {
        if (steps.has(node)) steps.get(node)();
        else startConnectedScript(node);
      }
      return;
    }
    if (!unstartedCreatedScripts) return;
    for (const node of nodes) {
      // A detached subtree will be checked when it is connected. A leaf
      // can only start a script if it is itself one created by the page.
      if (node.nodeType !== 1 || !node.isConnected ||
          (!node.firstElementChild && !createdScripts.has(node))) continue;
      for (const script of [node, ...node.getElementsByTagNameNS("*", "script")]) {
        startConnectedScript(script);
      }
    }
  }

  /**
   * A script element inserted by page code: inline scripts run during the
   * insertion, external ones once fetched, followed by load or error.
   */
  function fireScriptEvent(script, type) {
    runTask(() => {
      prepareInlineHandler(script,type);
      const event = new window.Event(type);
      realm.markTrusted(event);
      script.dispatchEvent(event);
    });
  }

  function queueScriptSourceError(script) {
    hostSetTimeout(() => { if (!disposed) fireScriptEvent(script, 'error'); }, 0);
  }

  function publishSpeculations(){
    if(disposed||prerendering)return;
    const rules=selectSpeculations(speculationRules.values(),document.baseURI||document.URL,document.URL,document,hooks.computedStyle);
    hooks.speculate?.(rules);
  }
  function queueSpeculations(){
    if(pendingSpeculations)return;
    pendingSpeculations=true;
    hostQueueMicrotask(()=>{
      pendingSpeculations=false;
      if(documentRules)publishSpeculations();
    });
  }
  function refreshSpeculations(changed=false){
    for(const script of speculationRules.keys()){
      if(!script.isConnected||script.ownerDocument!==document){
        speculationRules.delete(script);
        changed=true;
      }
    }
    if(changed)documentRules=Array.from(speculationRules.values()).some(set=>set.dynamic);
    if(documentRules)queueSpeculations();
    else if(changed)publishSpeculations();
  }
  function prepareSpeculations(script,source=script.textContent){
    if(prerendering||hooks.scriptsBlocked||!secureContext||hooks.frames?.parent||mode!=='ses'||!script.isConnected||
        script.namespaceURI!==HTML_NAMESPACE||hooks.credentialless)return;
    if(script.hasAttribute('src'))return queueScriptSourceError(script);
    if(speculationRules.size>=32)return;
    const set=parseSpeculations(source);
    if(!set)return;
    speculationRules.set(script,set);
    refreshSpeculations(true);
  }
  // Run the default policy before inspecting type or src. It may change
  // either, or detach the element, while preparing this same script.
  function prepareScriptText(script) {
    const text=childScriptText(script);
    if(text===(approvedScriptText.get(script)??'')||!trustedTypes.required())return text;
    preparingScripts.add(script);
    try {
      return trustedTypes.convert('TrustedScript',text,script.namespaceURI===SVG_NAMESPACE
        ? 'SVGScriptElement text' : 'HTMLScriptElement text');
    } catch {
      // Preparation aborts without propagating an exception to insertion.
      return null;
    } finally {
      preparingScripts.delete(script);
    }
  }

  function registerImportMap(source,base) {
    const map=JSON.parse(source);
    if(!map||typeof map!=='object'||Array.isArray(map))throw new TypeError('Invalid import map');
    if(!map.imports)return;
    const imports=(importMap??={imports:Object.create(null)}).imports;
    for(const [key,value] of Object.entries(map.imports)){
      if(!key||Object.hasOwn(imports,key)||typeof value!=='string')continue;
      try { imports[key]=new URL(value,base).href; } catch {}
    }
  }

  function runInsertedScript(script, stillCurrent=()=>!disposed) {
    if(hooks.scriptsBlocked||preparingScripts.has(script))return;
    const source=prepareScriptText(script);
    if(source===null||!script.isConnected||script.ownerDocument!==document||!stillCurrent())return;
    const type = (script.getAttribute("type") ?? "").trim().toLowerCase();
    const src = scriptURLAttribute(script);
    if (src === null && !source) return;
    if(type==='speculationrules'||type==='importmap'){
      markScriptStarted(script);
      if(src===null&&!contentPolicy.allowInline(script,source,'element',!createdScripts.has(script)))return;
      if(type==='speculationrules')return prepareSpeculations(script,source);
      if(src!==null)return queueScriptSourceError(script);
      try { registerImportMap(source,script.baseURI||document.URL); }
      catch(error){ reportException(error); }
      return;
    }
    if (type !== "module" && !CLASSIC_SCRIPT_TYPES.has(type)) return;
    // Snapshot ordering at preparation. Parser-inserted document.write
    // scripts have their own stream, and inline classics run synchronously.
    const dynamic = createdScripts.has(script);
    const ordered = src && dynamic && script.namespaceURI === HTML_NAMESPACE &&
      !forceAsyncScripts.has(script) && !script.hasAttribute("async");
    markScriptStarted(script);
    if (type !== "module" && script.namespaceURI === HTML_NAMESPACE && script.hasAttribute("nomodule")) return;
    // A present but empty src is an external script failure. Mark it
    // started first so later text or URL writes cannot restart it.
    if (src === "") return queueScriptSourceError(script);
    if (!src && !contentPolicy.allowInline(script, source, "element", !dynamic)) return;
    if (type === "module") {
      trackPendingLoad(runModuleScript(script, ordered ? reserveScriptTurn() : null, !dynamic, source));
      return;
    }
    if (!src) {
      runClassic(script, source, null, !dynamic);
      return;
    }
    let sourceURL;
    try { sourceURL = new URL(src, script.baseURI || document.URL).href; }
    catch { return queueScriptSourceError(script); }
    if (!contentPolicy.allowClassic(script, sourceURL, !dynamic)) return queueScriptSourceError(script);
    classicScriptSources.set(script, classicScriptInfo(script, sourceURL, !dynamic));
    const turn = ordered ? reserveScriptTurn() : null;
    const fetched = dynamic && hooks.needsScriptTask(sourceURL, script)
      ? fetchDynamicClassic(sourceURL, script) : fetchClassic(sourceURL, script);
    // Observe early failures while the preceding script is still loading.
    // Both successful evaluation and error delivery must wait for its turn.
    if (turn?.previous) fetched.catch(() => {});
    const ready = turn?.previous ? turn.previous.then(() => fetched) : fetched;
    const pending = ready.then(
      ({source, result:prepared}) => {
        if(!stillCurrent())return;
        runClassic(script,source,prepared);
        fireScriptEvent(script, 'load');
      },
      (error) => {
        if (!stillCurrent()) return;
        reportError(error);
        fireScriptEvent(script, 'error');
      },
    );
    if (turn) pending.then(turn.release, turn.release);
    trackPendingLoad(pending);
    return pending;
  }

  async function fetchDynamicClassic(url, script) {
    // Even a local URL or an already completed preload finishes in a later
    // task. Do not execute script or fire error inside the inserting task's
    // microtask checkpoint. Queue each completion independently of its turn.
    try { return await fetchClassic(url, script); }
    finally { await new Promise(resolve => hostSetTimeout(resolve, 0)); }
  }

  function reserveScriptTurn() {
    const previous = orderedScriptTail;
    const {promise, resolve} = Promise.withResolvers();
    orderedScriptTail = promise;
    return {previous, release() {
      if (orderedScriptTail === promise) orderedScriptTail = null;
      resolve();
    }};
  }

  function trackPendingLoad(pending) {
    if (readyState === "complete") return;
    pendingLoads.add(pending);
    pending.finally(() => pendingLoads.delete(pending));
  }

  // --- ES modules -------------------------------------------------------
  // A record is fetched and transformed once per (URL, type). Each prepared
  // record starts its dependencies immediately, without waiting for siblings.
  // Its own fetched promise never waits for dependencies (cycles must not
  // deadlock); loadGraph joins the graph before the two execution phases.

  /** Runs a <script type="module"> (external or inline); external ones fire load/error. */
  async function runModuleScript(script, turn = null, parserInserted = true, inlineSource) {
    const src = scriptURLAttribute(script);
    const baseURL = parserInserted ? parserBaseURL(script) : script.baseURI || document.URL;
    let root, sourceURL = baseURL;
    try {
      sourceURL = src ? new URL(src, baseURL).href : baseURL;
      root = await ensureFetched(sourceURL, null, src ? null : inlineSource ?? childScriptText(script), false,
        {element:script,...scriptOptions(script,parserInserted)});
      await loadGraph(root);
    } catch (error) {
      if (turn?.previous) await turn.previous;
      turn?.release();
      if (disposed) return;
      reportError(error, sourceURL);
      fireScriptEvent(script, 'error');
      return;
    }
    if (turn?.previous) await turn.previous;
    if (disposed) { turn?.release(); return; }
    // A later script may resolve a top-level await in this module.
    // Releasing a linked module queues its synchronous body. Ignore writes
    // that would implicitly open this document until that job completes.
    // Later tasks, dynamic imports and code resumed after await are separate.
    const evaluation = evaluateGraph(root,()=>{
      ignoreDestructiveWrites++;
      hostQueueMicrotask(()=>{ignoreDestructiveWrites--;});
    });
    turn?.release();
    try { await evaluation; }
    catch (error) { if (!disposed) errorReporting.report(error, {filename:moduleGraph.parseLocation(error)??sourceURL}); }
    // As with classic scripts, a runtime exception does not turn a successful
    // resource load into script.onerror. Dynamic import bypasses this path and
    // retains its ordinary rejected promise instead of firing window.error.
    if (src && !disposed) fireScriptEvent(script, 'load');
  }

  /**
   * Starts preparing a large classic script on the rewrite thread; resolves
   * to { source, result } (result null when it could not), or is null when
   * the script is prepared on the main thread as it runs.
   */
  function prepareOffThread(source) {
    if (!evaluatePrepared || !hooks.rewriteScript || typeof source !== "string" || source.length < OFF_THREAD_SCRIPT_SIZE) return null;
    return hooks.rewriteScript(source).then((result) => ({ source, result }), () => ({ source, result: null }));
  }

  /** The prepared form of `source` from a prepareOffThread promise, or null. */
  async function preparedFor(pending, source) {
    const prepared = await pending;
    return prepared && prepared.source === source ? prepared.result : null;
  }

  async function fetchClassic(url, script) {
    const fetched = await hooks.fetchScript(url, Boolean(evaluatePrepared), false, null, script);
    if (typeof fetched !== "string") return evaluatePrepared ? fetched : {source:fetched.source, result:null};
    return await prepareOffThread(fetched) ?? {source:fetched, result:null};
  }

  function runClassic(script, source, prepared = null, parserInserted = true) {
    const previous = currentScript;
    currentScript = script;
    try {
      const info = classicScriptSources.get(script) ?? classicScriptInfo(script, null, parserInserted);
      animationTiming.remember(info.location, source);
      const position=typeof source==='string' && contentPolicy.policies.length ? {source,sourceFile:info.location.filename,
        startLine:scriptURLAttribute(script)===null ? scriptSourceLines.get(script)??1 : 1} : null;
      runTask(() => animationTiming.invoke('classic-script', info.location.filename,
        info.location, null, () => evaluatePrepared ? evaluatePrepared(prepared ?? prepareClassicScript(source), info, true, position)
          : evaluate(source)), info.location);
    } finally {
      currentScript = previous;
    }
  }

  // Compile lazily so innerHTML, cloned nodes and changed attributes work too.
  // Remember source rather than overwriting a later element.onclick assignment.
  function prepareInlineHandler(element, type, changed = false) {
    if(hooks.scriptsBlocked)return;
    if (type === "pointerrawupdate" && !secureRawPointer) return;
    const bodyWindow = element?.namespaceURI === HTML_NAMESPACE &&
      (element.localName === "body" || element.localName === "frameset") && BODY_WINDOW_EVENTS.includes(type);
    if (element?.ownerDocument !== document) return;
    const animationHandler=(type==='begin'||type==='end'||type==='repeat'||type==='beginEvent'||type==='endEvent'||type==='repeatEvent')
      && element instanceof window.SVGAnimationElement;
    if(animationHandler)type=type.replace(/Event$/,'');
    const mediaHandler=(type==='encrypted'||type==='waitingforkey') && element instanceof window.HTMLMediaElement;
    if (!element?.getAttribute || (!bodyWindow && !animationHandler && !mediaHandler && !INLINE_HANDLER_EVENTS.has(type))
      || (element.namespaceURI !== HTML_NAMESPACE && element.namespaceURI !== SVG_NAMESPACE
        && element.namespaceURI !== "http://www.w3.org/1998/Math/MathML")) return;
    const code = element.getAttributeNS(null, `on${type}`);
    let sources = inlineHandlerSources.get(element);
    if (code === null && !sources?.has(type)) return;
    if (!changed && sources?.get(type) === code) return;
    if (!sources) inlineHandlerSources.set(element, sources = new Map());
    sources.set(type, code);
    // CSP checks the attribute mutation, even if the handler never fires.
    const compile = code === null || !contentPolicy.allowInline(element, code, "handler", !changed) ? null : () => {
      const parameters = bodyWindow && type === "error" ? "event, source, lineno, colno, error" : "event";
      try { return evaluate(`(function (${parameters}) {\n${code}\n})`); }
      catch (error) { reportException(error); return null; }
    };
    if (bodyWindow && type === 'error') { pageGlobal.onerror = compile?.() ?? null; return; }
    const prototype=bodyWindow ? pageGlobal : animationHandler ? svgAnimationPrototype :
      mediaHandler ? mediaPrototype : type==='pointerrawupdate' ?
        (element.namespaceURI===SVG_NAMESPACE ? svgPrototype : element.namespaceURI===HTML_NAMESPACE ? realm.elementPrototype : mathmlPrototype)
        : ElementInterface.prototype;
    setInlineHandler(bodyWindow ? pageGlobal : realm.wrap(element), 'on'+type, compile, prototype);
  }
  function prepareInlineEvent(target, type) {
    if (!INLINE_HANDLER_EVENTS.has(type)) return;
    for (let node = target; node; node = node.parentNode) prepareInlineHandler(node, type);
  }
  function compileInlineHandlers() {
    for (const element of Array.from(document.getElementsByTagName('*'))) {
      if (!element.hasAttributes()) continue;
      for (const name of element.getAttributeNames()) {
        if (name.startsWith('on')) prepareInlineHandler(element, name.slice(2));
      }
    }
  }

  function updateVisibility() {
    const visible = !hiddenForHistory && !prerendering && hooks.tabVisible?.() !== false;
    if (!visible) { userTiming.eventTiming.hidden(); animationTiming.hidden(); softNavigation.stop(); }
    if(xr)xr.documentVisibility(visible);
    if (userTiming.lifecycle.visibilityChange(visible))
      fireLifecycle(document, new window.Event('visibilitychange', {bubbles:true}));
  }

  function beforeUnload(){
    if(disposed||unloading||hiddenForHistory||prerendering)return;
    // The headless embedder proceeds without presenting a confirmation.
    runTask(()=>{
      const event=realm.createLegacyEvent('BeforeUnloadEvent');
      event.initEvent('beforeunload',false,true);
      unloading=true;
      try { eventTargets.dispatchTrusted(pageGlobal,event); }
      finally { unloading=false; }
    });
  }
  return {
    upgradeInsecure:contentPolicy.upgradeInsecure,
    reportPolicyViolation,
    get imagePolicy(){return contentPolicy.imagePolicy;},
    policyLocation:()=>errorStacks?.currentPolicyLocation(),
    prefetchPolicy:url=>contentPolicy.fetchPolicy(url,'prefetch'),
    navigationPolicies:contentPolicy.snapshot,
    objectPolicy:contentPolicy.objectPolicy,
    inheritedPolicies(){
      const result=[];
      for(const rule of contentPolicy.policies)
        if(rule.disposition==='enforce'&&contentPolicy.active(rule))result.push(rule.policy);
      return result;
    },
    formEntries:formData.collect,
    defaultAriaValue(element,key){
      const value=internals.defaultAriaValue(element,key);
      return key.endsWith('Elements')&&value?Array.from(value,nodeOf):value;
    },
    nextHistory:navigationAPI.nextHistory,
    requestNavigation(url,options){
      return navigationAPI.request(url,options);
    },
    svgAnimationChanged:()=>svgTiming?.changed(),
    animationTime: animationClock.now,
    bindStyleTimeline(state,styleOf,apply){
      documentTimelines.bindStyle(state,styleOf,attachment=>apply(attachment,animations.stylesheet));
    },
    beginAnimationSampling: animationClock.beginSampling,
    endAnimationSampling: animationClock.endSampling,
    startSharedWorker:(request,events)=>workers.startShared(request,events),
    startDedicatedWorker:(request,events)=>workers.startDedicated(request,events),
    get pageGlobal() {
      return pageGlobal;
    },

    /** The page's document object (what a same-origin frame's contentDocument is). */
    get documentBinding() {
      return documentBinding;
    },

    get console() {
      return consoleEntries.slice();
    },

    /**
     * Runs parser-inserted scripts and dispatches document lifecycle events.
     */
    beforeUnload,
    hideDocument() {
      if (disposed || hiddenForHistory || unloading) return;
      const shown = pageShowing;
      pageShowing = false;
      unloading = true;
      let timing;
      runTask(() => {
        if (shown) firePageTransition("pagehide");
        hiddenForHistory = true;
        updateVisibility();
        // Only the outgoing document's own unload listener dispatch counts.
        // A descendant's teardown happens separately in its own realm.
        const unloadEventStart = hostPerformance.timeOrigin + hostPerformance.now();
        fireLifecycle(window, new window.Event('unload'));
        const unloadEventEnd = hostPerformance.timeOrigin + hostPerformance.now();
        if (!hooks.initialAboutBlank) timing = {unloadEventStart, unloadEventEnd};
      });
      return timing;
    },
    activatePrerender(length,href){
      if(!prerendering||disposed)return false;
      // Matching by No-Vary-Search changes the committed URL. This does
      // not create another history entry or another load event.
      if(href&&href!==location.href){
        window.history.replaceState(null,'',href);
        setHref(href);
        timeline.current().url=href;
      }
      prerendering=false;
      if(Number.isSafeInteger(length))setLength(length);
      markTiming('activationStart');
      runTask(()=>{
        fireLifecycle(document,new window.Event('prerenderingchange'));
        updateVisibility();
      });
      return true;
    },
    tabVisibilityChanged(visible){
      if(disposed||hiddenForHistory||prerendering)return;
      runTask(()=>{
        if(!visible)fireLifecycle(window,new window.Event('blur'));
        updateVisibility();
        if(visible)fireLifecycle(window,new window.Event('focus'));
      });
    },
    async freezeForHistory(){
      if(!pageShowing||disposed||workers&&!workers.canFreeze||frozenTasks)return false;
      pageShowing=false;
      unloading=true;
      runTask(()=>{
        firePageTransition('pagehide',true);
        hiddenForHistory=true;
        updateVisibility();
        fireLifecycle(document,new window.Event('freeze',{bubbles:true}));
      });
      timers.pause();
      let timeout;
      try{
        const settled=await Promise.race([
          Promise.all([idb.settleForHistory(),workers?.settleForHistory()??true]),
          new Promise(resolve=>{timeout=hostSetTimeout(resolve,1000,null)})]);
        if(!settled?.every(Boolean)||disposed||workers&&!workers.canFreeze)return false;
        workers?.pauseForHistory(hooks.evictHistory);
        frozenTasks=[];
        return true;
      }finally{hostClearTimeout(timeout)}
    },
    restoreFromHistory(length){
      if(!frozenTasks||disposed)return false;
      unloading=false;
      const startTime = userTiming.beginRestoration();
      const deferred=frozenTasks;
      frozenTasks=null;
      setLength(length);
      runTask(()=>{
        fireLifecycle(document,new window.Event('resume',{bubbles:true}));
        hiddenForHistory=false;
        updateVisibility();
        pageShowing=true;
        const pageshowEventStart = pageNow();
        firePageTransition('pageshow',true);
        userTiming.lifecycle.restored(startTime, pageshowEventStart);
      });
      timers.resume();
      workers?.resumeFromHistory();
      for(const {task,source} of deferred)hostSetTimeout(()=>runTask(task,source),0);
      return true;
    },
    get hasPendingScripts() {
      return awaitingParserAsync || pendingLoads.size > 0;
    },
    async runDocumentScripts() {
      for (const source of hooks.initScripts?.() ?? []) {
        if (disposed) return;
        try {
          evaluate(source);
        } catch (error) {
          reportError(error);
        }
      }
      if (hooks.initialAboutBlank) {
        // The initial empty document is complete on creation. Its iframe
        // receives load, but there is no subsequent Window load or pageshow.
        pageShowing = true;
        hooks.lifecycle?.("DOMContentLoaded");
        hooks.lifecycle?.("load");
        return;
      }
      // The initial scan happens before parser scripts run. Keep its reports
      // until earlier scripts have had a chance to register their listeners.
      const pendingHandlers=contentPolicy.policies.length ? [] : null;
      parsedHandlerReports=pendingHandlers;
      try { compileInlineHandlers(); }
      finally { parsedHandlerReports=null; }
      svgTiming?.prepare();
      const all = [...document.getElementsByTagNameNS("*", "script")]
        .filter(script => isScriptElement(script) && !generatedScriptCopies.has(script));
      // Deferred scripts keep document order. Async scripts may execute
      // independently as their resources become available.
      const parserScripts = [];
      const deferred = [];
      const asynchronous = new Set();
      for (const script of all) {
        const type = (script.getAttribute("type") ?? "").trim().toLowerCase();
        const external = scriptURLAttribute(script)!==null;
        const module = type === "module";
        if(type==='importmap'){
          markScriptStarted(script);
          if(external)queueScriptSourceError(script);
          else {
            const source=childScriptText(script);
            if(!contentPolicy.allowInline(script,source,"element",true))continue;
            try { registerImportMap(source,parserBaseURL(script)); } catch(error){reportError(error)}
          }
          continue;
        }
        const inert=type!=='speculationrules'&&!module&&!CLASSIC_SCRIPT_TYPES.has(type);
        if(inert||!external&&!script.firstChild){
          approvedScriptText.set(script,childScriptText(script));
          dormantScripts.add(script);
          continue;
        }
        if(contentPolicy.hasTrustedSinks)approvedScriptText.set(script,childScriptText(script));
        if(type==='speculationrules'){parserScripts.push(script);continue}
        if (!module && script.hasAttribute("nomodule")) {markScriptStarted(script);continue}
        if ((module || external) && script.hasAttribute("async")) asynchronous.add(script);
        else if (module || (external && script.hasAttribute("defer"))) {
          deferred.push(script);
          continue;
        }
        parserScripts.push(script);
      }
      // Like a preload scanner: fetch every external script (and module graph)
      // up front, in parallel; execution order is unchanged.
      const preloaded = new Map();
      // Classic scripts being prepared on the rewrite thread meanwhile.
      const prepared = new Map();
      for (const script of [...parserScripts, ...deferred]) {
        if((script.getAttribute("type")??"").trim().toLowerCase()==='speculationrules')continue;
        const src = scriptURLAttribute(script);
        if (src === "") continue;
        if (!src) {
          if ((script.getAttribute("type") ?? "").trim().toLowerCase() !== "module") {
            const pending = prepareOffThread(script.textContent ?? "");
            if (pending) prepared.set(script, pending);
          }
          continue;
        }
        try {
          const url = new URL(src, parserBaseURL(script)).href;
          if (hooks.modulePolicy?.(url, script, true)) continue;
          if ((script.getAttribute("type") ?? "").trim().toLowerCase() === "module") {
            const target = resolveModuleSpecifier(url, document.URL, importMap);
            const initiator = {element:script,...scriptOptions(script,true)};
            // Fetch the entry in parallel, but a speculative traversal of
            // its imports could deliver CSP events before an earlier
            // parser-blocking script has installed its listeners.
            if (hooks.modulePolicy) moduleGraph.preload(target, initiator).catch(() => {});
            else ensureFetched(target, null, null, false, initiator).then(loadGraph).catch(() => {});
          } else {
            classicScriptSources.set(script, classicScriptInfo(script, url));
            const source = fetchClassic(url, script);
            source.catch(() => {});
            preloaded.set(script, source);
          }
        } catch {
          // An unresolvable src is reported when the script runs.
        }
      }
      const run = async (script, parserBlocking = false) => {
        if (disposed) return;
        const inlineSource=contentPolicy.hasTrustedSinks&&approvedScriptText.has(script)?prepareScriptText(script):undefined;
        if(inlineSource===null)return;
        markScriptStarted(script);
        const src = scriptURLAttribute(script);
        if (src === null && contentPolicy.policies.length &&
          !contentPolicy.allowInline(script, inlineSource ?? childScriptText(script), "element", true)) return;
        if((script.getAttribute("type")??"").trim().toLowerCase()==='speculationrules')return prepareSpeculations(script,inlineSource);
        if (src === "") return queueScriptSourceError(script);
        if ((script.getAttribute("type") ?? "").trim().toLowerCase() === "module") return runModuleScript(script,null,true,inlineSource);
        let source, ready;
        try {
          if (src) {
            const url = new URL(src,parserBaseURL(script)).href;
            if (contentPolicy.policies.length && !contentPolicy.allowClassic(script,url,true))
              return queueScriptSourceError(script);
            if (!preloaded.has(script)) classicScriptSources.set(script, classicScriptInfo(script,url));
            ({source, result:ready} = await (preloaded.get(script) ?? fetchClassic(url, script)));
          } else {
            source = inlineSource ?? childScriptText(script);
            ready = prepared.has(script) ? await preparedFor(prepared.get(script), source) : null;
          }
        } catch (error) {
          if (!disposed) {
            reportError(error);
            fireScriptEvent(script, 'error');
          }
          return;
        }
        if (disposed) return;
        if (parserBlocking && script.parentNode) insertionPoints.set(script, {parent: script.parentNode, next: script.nextSibling});
        try { runClassic(script, source, ready); }
        finally { const drained = endInsertion(script); if (drained) await drained; }
        if (src && !disposed) fireScriptEvent(script, "load");
      };
      const pendingAsync = [];
      try {
        for (const script of parserScripts) {
          if (disposed) return;
          parsingHead = document.head?.contains(script);
          if (hooks.parserMediaBefore?.(script)) await Promise.resolve();
          if (asynchronous.has(script)) pendingAsync.push(run(script).catch(error => {
            if (!disposed) reportError(error);
          }));
          else await run(script, true);
        }
      } finally {
        parsingHead = false;
      }
      if (disposed) return;
      // Head scripts may still be blocking when the pre-parsed body exists.
      // Let preceding inline scripts install their handlers before toggle.
      flushParsedDetails(document);
      markTiming("domInteractive");
      runTask(() => updateReadiness("interactive"), undefined, false);
      if (disposed) return;
      hooks.parserScriptsComplete?.();
      if (pendingHandlers) for (const {fields,target} of pendingHandlers) reportPolicyViolation(fields,target);
      for (const script of deferred) await run(script);
      if (disposed) return;
      // The parser queues DOMContentLoaded and load as separate tasks.
      // Script-created microtasks and rejected promises get a checkpoint
      // before each. Keep the empty-document path synchronous.
      const scripted=parserScripts.length||deferred.length;
      if(scripted)await new Promise(hostSetImmediate);
      if (disposed) return;
      markTiming("domContentLoadedEventStart");
      runTask(() => fireLifecycle(document, new window.Event("DOMContentLoaded", { bubbles: true })));
      markTiming("domContentLoadedEventEnd");
      hooks.lifecycle?.("DOMContentLoaded");
      autofocus.start();
      awaitingParserAsync = pendingAsync.length > 0;
      try { await Promise.all(pendingAsync); }
      finally { awaitingParserAsync = false; }
      if (disposed) return;
      // Scripts inserted so far (and any they insert in turn) delay load.
      while (pendingLoads.size && !disposed) await Promise.allSettled([...pendingLoads]);
      // The document's images delay load too (HTML "the end", step 8).
      await hooks.whenImagesLoaded?.();
      await hooks.whenMediaLoaded?.();
      await hooks.whenFramesLoaded?.();
      if(scripted)await new Promise(resolve=>hostSetTimeout(resolve,0));
      if (disposed) return;
      markTiming("domComplete");
      runTask(() => updateReadiness("complete"), undefined, false);
      if (disposed) return;
      runTask(() => {
        markTiming("loadEventStart");
        svgTiming?.start();
        fireLifecycle(window, new window.Event("load"));
      });
      markTiming("loadEventEnd");
      userTiming.navigationFinished();
      if (!disposed) runTask(() => {
        pageShowing = true;
        firePageTransition("pageshow");
      });
      hooks.lifecycle?.("load");
    },

    /** Dispatches a trusted-looking input event at a real element; returns whether default was prevented. */
    mediaKey(key) { mediaSession.dispatch(key, (fn, details) => runTask(() => callPage(fn, undefined, [details]))); },
    dismissPopover(target) {
      return openPopovers(document).length > 0 && runTask(() => popovers.dismiss(target));
    },
    noteInput: idleCallbacks.noteInput,
    // Popup requests share the destination scheduler, with private negative
    // keys so their tickets cannot override this global's own idle callbacks.
    requestPopupIdle(ticket, timeout, deliver) {
      idleCallbacks.request(-ticket, deadline => deliver(idleInterface.unwrap(deadline)), timeout);
    },
    cancelPopupIdle(ticket) { idleCallbacks.cancel(-ticket); },
    fullscreenEscape(phase) { return fullscreen.escape(phase); },
    menuKey:menuItems.key, menuPress:menuItems.press, menuPick:menuItems.pick,
    processCloseWatchers(){runTask(()=>{if(!interest.dismiss())closeWatchers.process();});},
    lightDismissDialog(node){runTask(()=>requestDialogClose(node));},
    closeFormDialog:closeDialog,
    updateMediaQueries() {
      if (!watchedQueries.size) return;
      const viewport = hooks.viewport();
      for (const [list, previous] of [...watchedQueries]) {
        const media = queryOf(list), matches = mediaQueryMatches(media, viewport);
        if (matches === previous || !watchedQueries.has(list)) continue;
        watchedQueries.set(list, matches);
        runTask(() => eventTargets.dispatchTrusted(list, new uiEvents.MediaQueryListEvent("change", {media, matches})));
      }
    },
    resizeVisualViewport() {
      runTask(() => eventTargets.dispatchTrusted(platform.visualViewport, new Event("resize")));
    },
    get rawPointerUpdates(){return secureContext&&realm.rawPointerUpdates},
    dispatchTouch(target,type,contact,contacts,cancelable){
      const points=new Map();
      const point=p=>{
        if(!points.has(p))points.set(p,new uiEvents.Touch({
          identifier:p.pointerId,target:realm.wrap(p.target),
          clientX:p.clientX,clientY:p.clientY,screenX:p.screenX,screenY:p.screenY,
          pageX:p.clientX+pageGlobal.scrollX,pageY:p.clientY+pageGlobal.scrollY,
          radiusX:p.width/2,radiusY:p.height/2,force:p.pressure,
        }));
        return points.get(p);
      };
      const event=new uiEvents.TouchEvent(type,{
        bubbles:true,cancelable:cancelable&&type!=='touchcancel',composed:true,
        altKey:contact.altKey,ctrlKey:contact.ctrlKey,metaKey:contact.metaKey,shiftKey:contact.shiftKey,
        changedTouches:[point(contact)],touches:contacts.map(point),
        targetTouches:contacts.filter(p=>p.target===target).map(point),
      });
      return this.dispatch(target,realm.unwrapEvent(event));
    },
    dispatchTransition(target,type,detail) {
      const event=new uiEvents.TransitionEvent(type,{bubbles:true,...detail});
      this.dispatch(target,realm.unwrapEvent(event));
    },
    dispatchSnap(target,type,block,inline) {
      const event=new uiEvents.SnapEvent(type,{
        bubbles:target===document,snapTargetBlock:block?realm.wrap(retargetShadowNode(block,target)):null,
        snapTargetInline:inline?realm.wrap(retargetShadowNode(inline,target)):null,
      });
      this.dispatch(target,realm.unwrapEvent(event));
    },
    dispatch(target, event, detail = undefined) {
      let prevented = false;
      runTask(() => {
        // Engine CustomEvent payloads stay in the binding, just like payloads
        // supplied through the page constructor. Callers explicitly provide
        // safe page-facing data instead of exposing arbitrary host objects.
        if (detail !== undefined) realm.wrapEvent(event, detail);
        prepareInlineEvent(target, event.type);
        activation.notify(event);
        userTiming.layoutShift.input(event);
        userTiming.contentPaint.input(event);
        realm.markTrusted(event);
        target.dispatchEvent(event);
        prevented = event.defaultPrevented;
      });
      return prevented;
    },

    /**
     * Same-document navigation to a fragment (HTML §7.4.2.3.3): updates
     * location and document.URL, adds a history entry and fires popstate
     * at once; when the fragment changed, Happy DOM then fires hashchange
     * from a zero-delay timer. The promise settles after it.
     */
    traverseSameDocument(delta,url){
      let handled=false;
      runTask(()=>{handled=timeline.traverse(delta,url)});
      return handled;
    },
    navigateToFragment(url) {
      const same = url === location.href;
      softNavigation.navigate(location.href, url, same ? 'replace' : 'push');
      setHref(url);
      pushEntry(same);
      runTask(() => window.dispatchEvent(new window.PopStateEvent("popstate", { state: null })));
      window.happyDOM?.setURL?.(url);
      return new Promise((resolve) => hostSetTimeout(resolve, 0));
    },

    /** Runs a classic script (a javascript: URL); errors are reported, not thrown. */
    run(source) {
      if(hooks.scriptsBlocked||!contentPolicy.allowNavigationScript(source))return;
      const result=runTask(() => evaluate(String(source), "javascript: URL"));
      if(typeof result==='string')return result.toWellFormed();
    },

    /** Evaluates an expression in the page (CDP Runtime.evaluate). */
    evaluate(source, onStart) {
      return runTask(() => {
        onStart?.();
        return evaluate(source);
      });
    },

    /** A message posted to this document's window by a frame of the page (see messaging.js). */
    receiveMessage(message) {
      messaging.receive(message);
    },

    recordResource: userTiming.recordResource,initiatorUrl,
    serviceClient:disposeServiceWorker?.fetchClient,
    videoFramePresented:videoFrames.presented,
    videoFrameRequested:videoFrames.requested,
    recordPaint: userTiming.recordPaint,
    recordFrame: userTiming.recordFrame,
    recordStylePeriod: animationTiming.period,
    beginRenderPhase: animationTiming.beginRenderPhase,
    requestScrollSteps(callback) {
      if (animationFrames) animationFrames.requestScrollSteps(callback);
      else hostSetTimeout(() => { if(!disposed) callback(); }, 0);
    },
    flushAnimationFrame(onlyDue = false) {
      if (taskDepth || checkingMicrotasks) return false;
      return animationFrames?.flush(onlyDue) !== false;
    },

    /** The renderer completed layout or changed a scroll offset. */
    layoutChanged(version, paint, observeIntrinsic = false) {
      const viewport = hooks.viewport();
      layoutObservers.observeIntrinsic(observeIntrinsic);
      layoutObservers.update(version, viewport.scrollX, viewport.scrollY, viewport.width, viewport.height, viewport.devicePixelRatio);
      layoutObservers.updateVisibility(paint);
    },
    visibilityChanged() { layoutObservers.updateVisibility({}); },
    observeLazy:layoutObservers.observeLazy,

    /** A MediaSource object, or the one registered at a blob URL. */
    mediaCaptureChanged(element, audio, video) { mediaStreams.updateCapture(element, audio, video, queueCaptureEvent); },
    textTrackTimeChanged(element, advancing, time) { textTracks.timeChanged(element,advancing,time); },
    discoverTextTrack(element) { textTracks.discover(realm.wrap(element)); },
    pendingTextTracks(element) { return textTracks.pending(element); },
    isMediaSource(value) {
      return mediaScope.isMediaSource(value);
    },
    mediaSourceAt(url) {
      return mediaScope.mediaSourceAt(url);
    },
    blobEntry(url) {
      return mediaScope.lookup(url);
    },

    dispose() {
      if (disposed) return;
      unbindFocus?.();
      scriptSourceChanged.delete(document);
      scriptCloned.delete(document);
      disposed = true;
      navigationAPI.dispose();
      modelContext?.dispose();
      webnn?.dispose();
      errorStacks?.dispose();
      stopCookieObserver?.();
      selections.dispose();
      disposeDialogs();
      disposeCommands();
      menuItems.dispose();
      disposeDetails();
      fullscreen.dispose();
      interest.dispose();
      popovers.dispose();
      autofocus.dispose();
      if (autofocusWake !== null) hostClearTimeout(autofocusWake);
      disposeLabelFocus();
      internals.dispose();
      disposeImageLoading();
      disposeSvgImageLoading?.();
      mediaSession.dispose();
      certificates.dispose();
      abortSignals.dispose();webLocks?.dispose();keyboard?.dispose();cacheStorage?.dispose();idb.dispose();idbScope?.dispose();pageMicrotaskCheckpoints.forget(idbTaskCleanups);
      fontLoading?.dispose();
      if (documentStyleHooks.get(document) === hooks) documentStyleHooks.delete(document);
      moduleGraph.dispose();
      activation.dispose();
      if (windowEventSlots.get(hooks.frames?.self) === currentEvent) windowEventSlots.delete(hooks.frames.self);
      closeWatchers.dispose();
      eventSources?.dispose();xhrContext?.dispose();networkContext?.dispose();
      disposeDocumentCanvases(document);
      stopRejectionEvents();
      promiseOwner.dispose();
      layoutObservers.dispose();
      parserWindow?.happyDOM?.close?.();
      if (blobUrlFallback === mediaScope) blobUrlFallback = null;
      messaging.dispose();
      broadcasts.dispose();
      recorders.dispose();
      mediaDevices?.dispose();
      webAudio.dispose();
      worklets?.dispose();
      storageBuckets?.dispose();
      storageAccess.dispose();
      platform.disposePermissions();
      disposeServiceWorker?.();
      workers?.dispose();
      // Leaving the document closes its WebSockets (1001 "going away").
      sockets.dispose();
      timers.dispose();
      removeEventTiming();
      softNavigation.dispose();
      animationTiming.dispose();
      userTiming.longTasks.dispose();
      animationFrames?.dispose();
      svgTiming?.dispose();
      pendingAnimations.dispose();
      idleCallbacks.dispose();
      disposeScheduler();
    },
  };
}

const NAVIGATION_TIMING_FIELDS = [
  "navigationStart", "unloadEventStart", "unloadEventEnd", "redirectStart", "redirectEnd", "fetchStart",
  "domainLookupStart", "domainLookupEnd", "connectStart", "connectEnd", "secureConnectionStart", "requestStart",
  "responseStart", "responseEnd", "domLoading", "domInteractive", "domContentLoadedEventStart",
  "domContentLoadedEventEnd", "domComplete", "loadEventStart", "loadEventEnd",
];
// Unmeasured network phases share the final fetch boundary. Cross-origin
// redirects have no exposed redirectEnd and retain the navigation start.
const AT_FETCH = new Set(["fetchStart", "domainLookupStart", "domainLookupEnd", "connectStart", "connectEnd",
  "requestStart", "responseStart", "responseEnd"]);

// Legacy Window timing objects share the document lifecycle data with
// User Timing. Public expandos must not change named measure boundaries.
function legacyNavigationTiming(start, marks, metadata, typeError, exposeRecord) {
  const options = {typeError, base: prototype => uncloneableFacade(Object.create(prototype))};
  const fetchStart = marks.redirectEnd ?? marks.fetchStart ?? start;
  const read = field => field === "navigationStart" ? start : marks[field] ?? (AT_FETCH.has(field) ? fetchStart : 0);
  const fields = {};
  for (const field of NAVIGATION_TIMING_FIELDS)
    Object.defineProperty(fields, field, {enumerable:true, get: () => read(field)});
  fields.toJSON = () => exposeRecord(Object.fromEntries(NAVIGATION_TIMING_FIELDS.map(field => [field,read(field)])));
  const timing = platformObject("PerformanceTiming", fields, options);
  const type = metadata?.type === "reload" ? 1 : metadata?.type === "back_forward" ? 2 : 0;
  const redirectCount = metadata?.redirectCount ?? 0;
  const constants = {TYPE_NAVIGATE:0, TYPE_RELOAD:1, TYPE_BACK_FORWARD:2, TYPE_RESERVED:255};
  const navigation = platformObject("PerformanceNavigation", {
    type, redirectCount, ...constants, toJSON: () => exposeRecord({type,redirectCount}),
  }, options);
  for (const [key,value] of Object.entries(constants)) {
    Object.defineProperty(navigation.Interface, key, {value, enumerable:true});
    Object.defineProperty(navigation.prototype, key, {value, enumerable:true, configurable:false, writable:false});
  }
  return {timing, navigation, read};
}

function installGlobalAccessors(target, accessors) {
  for (const [name, get] of Object.entries(accessors)) {
    // [Replaceable] (innerWidth, scrollX, length...): assigning shadows the
    // attribute with a plain data property.
    Object.defineProperty(target, name, { get, set: replaceableSetter(target, name), configurable: true, enumerable: true });
  }
}

function replaceableSetter(target, name) {
  return Object.getOwnPropertyDescriptor({ set [name](value) {
    Object.defineProperty(target, name, { value, writable: true, enumerable: true, configurable: true });
  } }, name).set;
}

/**
 * The window's object-valued attributes as Web IDL defines them: accessors
 * on the global (window.document is a getter, not a data property), the
 * [LegacyUnforgeable] ones non-configurable, the [Replaceable] ones with a
 * setter that shadows them, and location's setter navigating.
 */
const WINDOW_ATTRIBUTES = {
  window: "unforgeable", document: "unforgeable", top: "unforgeable", location: "unforgeable",
  self: "replaceable", frames: "replaceable", parent: "replaceable", screen: "replaceable", origin: "replaceable",
  visualViewport: "replaceable", performance: "replaceable",
  customElements: "readonly", history: "readonly", navigator: "readonly", trustedTypes: "readonly",
  crypto: "readonly", caches: "readonly", cookieStore: "readonly", localStorage: "readonly", sessionStorage: "readonly", isSecureContext: "readonly", credentialless: "readonly",
};

/**
 * The current values behind a global's [LegacyUnforgeable] accessors. Those
 * accessors are non-configurable, so a global that shows another document
 * (host mode reuses the renderer's own global, as HTML reuses the initial
 * about:blank's Window) keeps them and only their values change.
 */
const unforgeableValues = new WeakMap();

/** Defines a page global's value, or updates an installed unforgeable attribute's. */
function defineGlobalValue(global, name, value) {
  const current = unforgeableValues.get(global);
  if (current && Object.hasOwn(current, name)) current[name] = value;
  else Object.defineProperty(global, name, { value, writable: true, configurable: true });
}

const readonlyWindowAttributes=new WeakMap();
function installWindowAttributes(global,storageDenied) {
  const {TypeError,DOMException}=global, readers=Object.create(null);
  readonlyWindowAttributes.set(global,readers);
  let current = unforgeableValues.get(global);
  for (const [name, kind] of Object.entries(WINDOW_ATTRIBUTES)) {
    const unforgeable = kind === "unforgeable";
    // Already installed: defineGlobalValue has updated its value.
    if (unforgeable && current && Object.hasOwn(current, name)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(global, name);
    if (!descriptor || !("value" in descriptor) || !descriptor.configurable) continue;
    const { value } = descriptor;
    if (name === 'performance') {
      installGlobalPerformance(global, value);
      continue;
    }
    if (unforgeable) {
      if (!current) unforgeableValues.set(global, current = Object.create(null));
      current[name] = value;
    }
    const read = storageDenied && (name==='localStorage'||name==='sessionStorage') ? storageDenied
      : unforgeable ? () => current[name] : () => value;
    if(kind==='readonly')readers[name]=read;
    const get = Object.getOwnPropertyDescriptor({ get [name]() {
      if(kind!=='readonly'||this==null||this===global)return read();
      const target=windowTarget(this);
      if(!target)throw new TypeError('Illegal invocation');
      const borrowed=readonlyWindowAttributes.get(target)?.[name];
      if(!borrowed)throw new DOMException('Blocked access to a cross-origin Window','SecurityError');
      return borrowed();
    } }, name).get;
    let set;
    if (kind === "replaceable") set = replaceableSetter(global, name);
    // [PutForwards=href]
    if (name === "location") set = Object.getOwnPropertyDescriptor({ set location(href) { read().href = href; } }, name).set;
    Object.defineProperty(global, name, { get, set, enumerable: true, configurable: !unforgeable });
  }
}

function scrollArguments(hooks, x, y, relative, typeError) {
  let behavior = "auto";
  let left = x;
  let top = y;
  if (x !== null && typeof x === "object") {
    const value = x.behavior;
    if (value !== undefined) behavior = encodingString(value, (_name, message) => typeError(message));
    if (!["auto","instant","smooth"].includes(behavior)) throw typeError("Invalid scroll behavior");
    left = x.left;
    top = x.top;
  }
  const { scrollX, scrollY } = hooks.viewport(true);
  const targetX = Number.isFinite(Number(left)) ? Number(left) + (relative ? scrollX : 0) : scrollX;
  const targetY = Number.isFinite(Number(top)) ? Number(top) + (relative ? scrollY : 0) : scrollY;
  hooks.scrollTo(targetX, targetY, {relative, behavior});
}

/**
 * `value.constructor` for rewritten page code (see rewriteConstructorReads).
 * Under SES the Function, AsyncFunction, GeneratorFunction and
 * AsyncGeneratorFunction constructors reached through prototypes are inert;
 * these stand-ins compile the same function text in the page's compartment
 * and share the real prototypes, so instanceof and prototype checks hold.
 */
function constructorHelper(compartment, member, register = value => value, prepare = rewriteClassicScriptSource, labelSource=code=>code, compilation) {
  const {TypeError:PageTypeError,SyntaxError:PageSyntaxError}=compartment.globalThis;
  const error=(name,message)=>new (name==='TypeError'?PageTypeError:PageSyntaxError)(message);
  const kinds = [
    [function () {}, "function"],
    [async function () {}, "async function"],
    [function* () {}, "function*"],
    [async function* () {}, "async function*"],
  ];
  const replacements = new Map();
  for (const [sample, keyword] of kinds) {
    const inert = Object.getPrototypeOf(sample).constructor;
    // Functions made from source are sloppy-mode code like classic scripts
    // (see rewriteClassicScript): Function("return this")() is the global.
    const create = (args,target) => {
      const source = dynamicFunctionSource(keyword,args,error,compilation);
      const classic = prepare(source, true);
      const result=compartment.evaluate(labelSource(classic.code), {
        sloppyGlobalsMode: true,
        __sloppyCode__: classic.parsed && !classic.strict,
        __evadeImportExpressionTest__: true,
        __evadeHtmlCommentTest__: true,
        __rejectSomeDirectEvalExpressions__: false,
      });
      const prototype=target.prototype;
      Object.setPrototypeOf(result,prototype!==null&&(typeof prototype==='object'||typeof prototype==='function')
        ?prototype:Constructor.prototype);
      return register(result);
    };
    // Ordinary JS [[Construct]] would read newTarget.prototype before the
    // body runs. Built-in Function does that after conversion and parsing.
    const Constructor=new Proxy(function(...args){return create(args,Constructor);},{
      construct(_target,args,newTarget){return create(args,newTarget);},
    });
    const sharedPrototype = Object.getPrototypeOf(sample);
    const prototype = keyword === 'function' ? { ['']() {} }[''] : sharedPrototype;
    if (prototype !== sharedPrototype) {
      for (const key of Reflect.ownKeys(sharedPrototype)) {
        if (key === 'constructor' || key === 'arguments' || key === 'caller') continue;
        const original=Object.getOwnPropertyDescriptor(sharedPrototype,key);
        const restricted=key===Symbol.hasInstance;
        const source=Reflect.get(sharedPrototype,key);
        const value=restricted?{[Symbol.hasInstance](value){return Reflect.apply(source,this,[value]);}}[Symbol.hasInstance]
          :key==='toString'?{toString(){
            // Reject before inspecting the receiver or invoking user code.
            // SES's shared intrinsic would otherwise create a backend error
            // with a foreign prototype and a hidden stack.
            if(typeof this!=='function') {
              throw new PageTypeError("Function.prototype.toString requires that 'this' be a Function");
            }
            return nativeProxySource(this) ?? Reflect.apply(source,originalWindowFunction(this),[]);
          }}.toString:key==='bind'?{bind(...args){
            return registerBoundFunction(Reflect.apply(source,this,args),this);
          }}.bind:source;
        if(key==='bind')Object.defineProperty(value,'length',{value:source.length,configurable:true});
        if(restricted)Object.setPrototypeOf(value,prototype);
        const descriptor={value,enumerable:original.enumerable,writable:!restricted&&key!=='length'&&key!=='name',configurable:!restricted};
        Object.defineProperty(prototype,key,descriptor);
      }
      Object.defineProperty(prototype,'constructor',{value:Constructor,writable:true,configurable:true});
      Object.defineProperty(Constructor,Symbol.hasInstance,{value(value){return typeof value==='function';}});
    }
    Object.defineProperty(Constructor, "prototype", { value: prototype });
    Object.defineProperty(Constructor, "name", { value: inert.name });
    Object.defineProperty(Constructor, "length", { value: 1 });
    replacements.set(inert, Constructor);
  }
  // call: `value.constructor(...)`, where an ordinary constructor keeps `value` as `this`.
  const helper = (value, call = false) => {
    const primitiveName={number:"Number",string:"String",boolean:"Boolean"}[typeof value];
    const constructor = primitiveName ? member(value,"constructor") : value.constructor;
    const replacement = replacements.get(constructor);
    if (replacement) return replacement;
    return call && typeof constructor === "function" ? (...args) => Reflect.apply(constructor, value, args) : constructor;
  };
  /** The global Function constructor for the compartment. */
  helper.Function = replacements.get(Object.getPrototypeOf(function () {}).constructor);
  return helper;
}

/**
 * What a direct `eval(...)` in page code calls (see rewriteDirectEval):
 * the caller's names arrive as accessors and become lexical bindings of the
 * evaluated code. As in browsers, a page that replaced `eval` gets an
 * ordinary call of its replacement, and an argument that is neither a
 * string nor a TrustedScript is returned.
 */
function directEvalHelper(evaluateScript, pageGlobal, evalSource, labelSource=code=>code) {
  const prepare = createDirectEvalPreparation();
  const intrinsicEval = pageGlobal.eval;
  const PageSyntaxError = pageGlobal.SyntaxError;
  const withBindings=createWithEvalBindings(pageGlobal);
  Object.defineProperty(pageGlobal,MAKE_WITH_EVAL,{value:withBindings.make});
  Object.defineProperty(pageGlobal,RESOLVE_WITH_EVAL,{value:withBindings.callee});
  // The scope of the direct eval being evaluated: its program reads it once,
  // first (DIRECT_EVAL_SCOPE_HELPER), so nested evals only need it restored.
  let currentScope = null;
  Object.defineProperty(pageGlobal, DIRECT_EVAL_SCOPE_HELPER, { value: () => currentScope });
  return function (scope, ...args) {
    const reference=scope[DIRECT_EVAL_REFERENCE];
    const target = reference?reference.value:scope[DIRECT_EVAL_TARGET];
    if (target !== intrinsicEval) return Reflect.apply(target, reference?.receiver, args);
    const source = evalSource(args[0]);
    // Anything but a string or a TrustedScript is returned unchanged.
    if (source === undefined) return args[0];
    if (scope[DIRECT_EVAL_ARGUMENTS]) Object.defineProperty(scope,'arguments',{
      ...scope[DIRECT_EVAL_ARGUMENTS],enumerable:true,configurable:true,
    });
    const environment = scope[DIRECT_EVAL_ENV];
    // Only sloppy var and function declarations can add caller bindings.
    // Both keywords require their literal spelling. The normal preparation
    // below still parses the source and handles syntax errors on cache misses.
    const strict = scope[DIRECT_EVAL_STRICT] === true;
    const declarations = !strict && (source.includes("var") || source.includes("function"))
      ? evalDeclarations(source, false, scope[DIRECT_EVAL_LEXICAL])
      : { source, names: [] };
    for (const name of declarations.names) if (scope[DIRECT_EVAL_LEXICAL]
      && Array.prototype.includes.call(scope[DIRECT_EVAL_LEXICAL],name))
      throw new PageSyntaxError(`Identifier '${name}' has already been declared`);
    const lowered = environment ? declarations : {source,names:[]};
    const dynamicBindings = new Set();
    if (environment && (lowered.names.length || mayHaveEvalBindings(environment))) {
      const locals = new Set(), names = scope[DIRECT_EVAL_LOCALS];
      for (let index=0;index<(names?.length ?? 0);index++) locals.add(names[index]);
      for (const name of lowered.names) if (!locals.has(name)) declareEvalBinding(environment,name);
      const bindings = evalBindingNames(environment);
      for (const name of lowered.names) bindings.add(name);
      for (const name of bindings) {
        if (!locals.has(name)) {
          dynamicBindings.add(name);
          Object.defineProperty(scope,name,{
            get:()=>environment[name],set:value=>{environment[name]=value;},enumerable:true,configurable:true,
          });
        }
      }
    }
    const names = Object.keys(scope);
    const context=scope[DIRECT_EVAL_WITH],parentScope=scope[DIRECT_EVAL_PARENT_SCOPE];
    const dynamicWith=Boolean(context||parentScope);
    const prepared = prepare(lowered.source, names, strict, dynamicWith);
    // The prepared code reaches the caller's variables only through the scope
    // object, so every direct eval shares the compartment's sloppy evaluator.
    const previous = currentScope;
    if (dynamicWith) {
      currentScope = withBindings.install(scope,{context,parentScope,environment,dynamicBindings,
        locals:scope[DIRECT_EVAL_WITH_LOCALS],strict:prepared.strict});
    } else if (!dynamicBindings.size) {
      // Caller accessors stay live but cannot be deleted. Without dynamic
      // names, ordinary property lookup already implements the scope's has
      // semantics and closures need no proxy on every variable read.
      currentScope = Object.seal(scope);
    } else {
      currentScope = new Proxy(scope,{
        has:(target,name)=>dynamicBindings.has(name)?name in environment:Reflect.has(target,name),
        deleteProperty:(_target,name)=>dynamicBindings.has(name)?Reflect.deleteProperty(environment,name):false,
      });
    }
    try {
      return evaluateScript(labelSource(prepared.code), {
        sloppyGlobalsMode: true,
        __sloppyCode__: prepared.parsed && !prepared.strict,
        __evadeImportExpressionTest__: true,
        __evadeHtmlCommentTest__: true,
        __rejectSomeDirectEvalExpressions__: false,
      });
    } finally {
      currentScope = previous;
    }
  };
}

/** window.location; `setHref` moves it for same-document (fragment) navigations. */
function locationBinding(href, navigate, realm, entryURL) {
  class Location {
    constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
  }
  Object.defineProperty(Location.prototype, Symbol.toStringTag, {value: "Location", configurable: true});
  const url = () => new URL(href);
  const resolve = value => {
    const input=encodingString(value,(_name,message)=>new realm.inputValueIntrinsics.TypeError(message));
    try {return entryURL(input).href;}
    catch {throw new realm.inputValueIntrinsics.DOMException('Invalid navigation URL','SyntaxError');}
  };
  const location = {
    get href() {
      return href;
    },
    set href(value) {
      navigate(resolve(value));
    },
    get protocol() {
      return url().protocol;
    },
    set protocol(value) {
      const input = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
      const scheme = input.split(":", 1)[0].replace(/[\t\n\r]/g, "");
      if (!/^[A-Za-z][A-Za-z0-9+.\-]*$/.test(scheme))
        throw new realm.inputValueIntrinsics.DOMException("Invalid URL scheme", "SyntaxError");
      const next = url();
      next.protocol = scheme;
      if (next.protocol === "http:" || next.protocol === "https:") navigate(next.href);
    },
    get hash() {
      return url().hash;
    },
    set hash(value) {
      const next = url();
      next.hash = String(value);
      navigate(next.href);
    },
    get origin() {
      return url().origin;
    },
    assign: (value) => navigate(resolve(value)),
    replace: (value) => navigate(resolve(value),{type:'replace'}),
    reload: () => navigate(href,{type:'reload'}),
    toString: () => href,
  };
  for (const component of ["host", "hostname", "port", "pathname", "search"]) {
    Object.defineProperty(location, component, {
      enumerable: true, configurable: false,
      get() { return url()[component]; },
      set(value) {
        const next = url();
        next[component] = value;
        navigate(next.href);
      },
    });
  }
  Object.setPrototypeOf(location, Location.prototype);
  return { Location, location, setHref: (value) => { href = value; } };
}

/** navigator.platform as Chromium reports it for the user agent's OS. */
function navigatorPlatform(userAgent) {
  if (/Android/.test(userAgent)) return "Linux armv81";
  if (/Windows/.test(userAgent)) return "Win32";
  if (/Macintosh/.test(userAgent)) return "MacIntel";
  if (/CrOS/.test(userAgent)) return "Linux x86_64";
  return `Linux ${/Linux (x86_64|aarch64|armv\w+|i686)/.exec(userAgent)?.[1] ?? "x86_64"}`;
}

/**
 * navigator, screen, visualViewport, the storages, performance and crypto as
 * platform objects (see interfaces.js), with the interface objects the page
 * global exposes for them. Desktop Chromium lists five PDF viewer plugins
 * and their two MIME types whatever is installed (HTML §8.9.1.6).
 */
function platformObjects({ exceptions, xr, clipboardItems, secure, concurrency, activation, eventTargets, Event, runTask, origin, permissions, userAgent, userAgentDataMembers, mobile, viewport, performance, storages, sendBeacon, clipboardWrite, clipboardRead, typeError }) {
  let promisePrototype;
  // Capture the document prototype at initialization; author replacement of
  // the global Promise must not affect platform-created promises.
  const promiseAdapter = promise => promisePrototype ? Object.setPrototypeOf(promise, promisePrototype) : promise;
  const EventTargetPrototype = eventTargets.EventTarget.prototype;
  // An instance an event target's listeners can be added to.
  const eventTarget = (prototype) => {
    const Target = function () {};
    Target.prototype = prototype;
    return Reflect.construct(eventTargets.EventTarget, [], Target);
  };
  const targetOptions = { parent: EventTargetPrototype, base: eventTarget };
  const interfaces = {};
  const define = (name, members, options) => {
    const made = platformObject(name, members, {...options, typeError, promiseAdapter});
    if (options?.parent === EventTargetPrototype) Object.setPrototypeOf(made.Interface, eventTargets.EventTarget);
    interfaces[name] = made.Interface;
    return made;
  };
  // Indexed members are own, enumerable properties; named ones are own and not enumerable.
  const listObject = (made, slots, items, nameOf) => {
    const list = made.create(slots);
    items.forEach((item, index) => Object.defineProperty(list, index, { value: item, enumerable: true, configurable: true }));
    for (const item of items) {
      const name = nameOf(item);
      if (!Object.hasOwn(list, name)) Object.defineProperty(list, name, { value: item, configurable: true });
    }
    return list;
  };
  // Templates are merged by descriptor: spreading would read their getters.
  const members = (...parts) => Object.defineProperties({}, Object.assign({},
    ...parts.map((part) => Object.getOwnPropertyDescriptors(part))));
  const listMembers = {
    get length() { return this.items?.length ?? 0; },
    item(index) { return this.items?.[Number(index) >>> 0] ?? null; },
    namedItem(name) { return this.items?.find((item) => this.nameOf(item) === String(name)) ?? null; },
  };

  const pdfNames = mobile ? [] : ["PDF Viewer", "Chrome PDF Viewer", "Chromium PDF Viewer", "Microsoft Edge PDF Viewer", "WebKit built-in PDF"];
  const MimeType = define("MimeType", {
    get type() { return this.type; },
    get suffixes() { return "pdf"; },
    get description() { return "Portable Document Format"; },
    get enabledPlugin() { return this.plugin(); },
  });
  const Plugin = define("Plugin", members({
    get name() { return this.name; },
    get filename() { return "internal-pdf-viewer"; },
    get description() { return "Portable Document Format"; },
  }, listMembers));
  const PluginArray = define("PluginArray", members(listMembers, { refresh() {} }));
  const MimeTypeArray = define("MimeTypeArray", listMembers);
  for (const made of [Plugin, PluginArray, MimeTypeArray]) {
    Object.defineProperty(made.prototype, Symbol.iterator, { value: Array.prototype.values, writable: true, configurable: true });
  }
  let firstPlugin = null;
  const mimeTypeList = pdfNames.length ? ["application/pdf", "text/pdf"].map((type) => MimeType.create({ type, plugin: () => firstPlugin })) : [];
  const mimeTypeOf = (item) => Object.getOwnPropertyDescriptor(MimeType.prototype, "type").get.call(item);
  const pluginList = pdfNames.map((name) => listObject(Plugin, { name, items: mimeTypeList, nameOf: mimeTypeOf }, mimeTypeList, mimeTypeOf));
  firstPlugin = pluginList[0] ?? null;
  const pluginName = (item) => Object.getOwnPropertyDescriptor(Plugin.prototype, "name").get.call(item);
  const plugins = listObject(PluginArray, { items: pluginList, nameOf: pluginName }, pluginList, pluginName);
  const mimeTypes = listObject(MimeTypeArray, { items: mimeTypeList, nameOf: mimeTypeOf }, mimeTypeList, mimeTypeOf);

  const Permissions=permissionObjects({targets:eventTargets,Event,typeError,promiseAdapter,source:permissions,runTask});
  Object.assign(interfaces,Permissions.interfaces);
  const NetworkInformation = define("NetworkInformation", {
    effectiveType: "4g", rtt: 50, downlink: 10, saveData: false, onchange: null,
  }, targetOptions);
  const NavigatorUAData = userAgentDataMembers ? define("NavigatorUAData", userAgentDataMembers) : null;
  const languages = Object.freeze(["en-US"]);
  let navigatorLanguages;
  // FrozenArray values retain their owner's Array prototype. Select it on a
  // fresh array before freezing, without altering a shared engine prototype.
  const languageSnapshot = prototype => Object.freeze(Object.setPrototypeOf([...languages], prototype));
  const Clipboard = define('Clipboard', {
    ...(clipboardItems && {
      read() { return clipboardItems.read(clipboardRead); },
      write(items) { return clipboardItems.write(items, clipboardWrite); },
    }),
    readText() { return clipboardRead(); },
    writeText(text) { return clipboardWrite(text); },
  }, { ...targetOptions, promiseOperations: ['read', 'write', 'readText', 'writeText'], operationArguments: {
    writeText(args) {
      if (!args.length) throw typeError('writeText requires text');
      return [encodingString(args[0], (_kind, message) => typeError(message))];
    },
  } });
  const UserActivation = define("UserActivation", {
    get hasBeenActive() { return activation.hasBeenActive; },
    get isActive() { return activation.isActive; },
  });
  const Navigator = define("Navigator", {
    userActivation: UserActivation.instance,
    ...(xr ? { xr:xr.system } : {}),
    userAgent,
    appCodeName: "Mozilla",
    appName: "Netscape",
    appVersion: userAgent.replace(/^Mozilla\//, ""),
    platform: navigatorPlatform(userAgent),
    product: "Gecko",
    productSub: "20030107",
    vendor: userAgentDataMembers ? "Google Inc." : /AppleWebKit\//.test(userAgent) ? "Apple Computer, Inc." : "",
    vendorSub: "",
    language: languages[0],
    get languages() { return navigatorLanguages; },
    onLine: true,
    cookieEnabled: true,
    webdriver: false,
    doNotTrack: null,
    hardwareConcurrency: concurrency,
    deviceMemory: 8,
    maxTouchPoints: mobile ? 5 : 0,
    pdfViewerEnabled: pdfNames.length > 0,
    plugins,
    mimeTypes,
    ...(NavigatorUAData ? { userAgentData: NavigatorUAData.instance } : {}),
    connection: NetworkInformation.instance,
    permissions: Permissions.instance,
    clipboard: Clipboard.instance,
    sendBeacon(url, data = null) {
      if(!arguments.length)throw typeError('Missing URL');
      return sendBeacon(url, data);
    },
    javaEnabled() { return false; },
    getGamepads() { return [null, null, null, null]; },
  });

  const ScreenOrientation = define("ScreenOrientation", {
    get type() { return viewport().width >= viewport().height ? "landscape-primary" : "portrait-primary"; },
    get angle() { return 0; },
    onchange: null,
  }, targetOptions);
  const Screen = define("Screen", {
    get width() { return viewport().width; },
    get height() { return viewport().height; },
    get availWidth() { return viewport().width; },
    get availHeight() { return viewport().height; },
    availLeft: 0,
    availTop: 0,
    colorDepth: 24,
    pixelDepth: 24,
    orientation: ScreenOrientation.instance,
    isExtended: false,
    onchange: null,
  }, targetOptions);
  // No pinch zoom; `scale` is the --mobile scale-up (client CSS pixels per page CSS pixel).
  const VisualViewport = define("VisualViewport", {
    offsetLeft: 0,
    offsetTop: 0,
    get pageLeft() { return viewport().scrollX; },
    get pageTop() { return viewport().scrollY; },
    get width() { return viewport().width; },
    get height() { return viewport().height; },
    get scale() { return viewport().pageScale ?? 1; },
    onscroll: null,
    onscrollend: null,
  }, targetOptions);
  eventTargets.defineHandler(VisualViewport.prototype, "resize");
  const Performance = define("Performance", performance, targetOptions);
  eventTargets.defineHandler(Performance.prototype, "resourcetimingbufferfull");
  const webCrypto = createWebCrypto({secure, ...exceptions, typeError});
  Object.assign(interfaces, webCrypto.interfaces);
  const storage = storageInterface(Object.prototype, typeError);
  interfaces.Storage = storage.Storage;
  // Snapshot trusted platform values before page code can replace Navigator
  // accessors. Every worker gets its own branded navigator and lock manager.
  const workerNavigatorMembers = Object.fromEntries([
    'userAgent','appCodeName','appName','appVersion','platform','product',
    'language','languages','onLine','hardwareConcurrency','deviceMemory',
    'connection',...(NavigatorUAData?['userAgentData']:[]),
  ].map(key=>[key,key==='languages'?languages:Navigator.instance[key]]));
  return {
    interfaces,
    initialize(page) {
      promisePrototype = page.Promise.prototype;
      navigatorLanguages = languageSnapshot(page.Array.prototype);
    },
    navigator: Navigator.instance,
    disposePermissions:Permissions.dispose,
    createWorkerNavigator(typeError,workerOrigin) {
      let workerLanguages,api;
      const made = platformObject('WorkerNavigator', {
        ...workerNavigatorMembers, get languages() { return workerLanguages; },
        get permissions(){return api.instance},
      }, {typeError});
      return {...made, initialize(page,targets,Event,runTask) {
        workerLanguages = languageSnapshot(page.Array.prototype);
        const proto=page.Promise.prototype;
        api=permissionObjects({targets,Event,typeError,runTask,source:workerOrigin===origin?permissions:null,
          promiseAdapter:value=>Object.setPrototypeOf(value,proto)});
        const {Permissions}=api.interfaces;
        Object.setPrototypeOf(Permissions,page.Function.prototype);
        Object.setPrototypeOf(Permissions.prototype,page.Object.prototype);
        for(const [name,Interface] of Object.entries(api.interfaces)){
          Object.defineProperty(page,name,{value:Interface,configurable:true,writable:true});
          for(const d of Object.values(Object.getOwnPropertyDescriptors(Interface.prototype)))
            for(const fn of [d.get,d.set,d.value])if(typeof fn==='function'&&fn!==Interface)Object.setPrototypeOf(fn,page.Function.prototype);
        }
      },dispose(){api?.dispose()}};
    },
    screen: Screen.instance,
    visualViewport: VisualViewport.instance,
    performance: Performance.instance,
    crypto: webCrypto.crypto,
    localStorage: storage.create(storages.local),
    sessionStorage: storage.create(storages.session),
  };
}

// CSSOM returns a live declaration. Like Blink's CSSComputedStyleDeclaration,
// resolve style first and update layout only for layout-dependent properties.
const COMPUTED_LAYOUT_PROPERTIES = new Set([
  "width", "height", "top", "right", "bottom", "left", "transform", "transformOrigin", "perspectiveOrigin",
  "inset", "insetBlock", "insetInline", "insetBlockStart", "insetBlockEnd", "insetInlineStart", "insetInlineEnd",
  "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
  "marginBlock", "marginInline", "marginBlockStart", "marginBlockEnd", "marginInlineStart", "marginInlineEnd",
  "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "paddingBlock", "paddingInline", "paddingBlockStart", "paddingBlockEnd", "paddingInlineStart", "paddingInlineEnd",
]);
const isNumber = value => typeof value === "number";
const COMPUTED_BOX_SIDES = new Map([
  ["margin", -1], ["marginTop", 0], ["marginRight", 1], ["marginBottom", 2], ["marginLeft", 3],
  ["marginBlock", -1], ["marginInline", -1], ["marginBlockStart", -1], ["marginBlockEnd", -1], ["marginInlineStart", -1], ["marginInlineEnd", -1],
  ["padding", -1], ["paddingTop", 0], ["paddingRight", 1], ["paddingBottom", 2], ["paddingLeft", 3],
  ["paddingBlock", -1], ["paddingInline", -1], ["paddingBlockStart", -1], ["paddingBlockEnd", -1], ["paddingInlineStart", -1], ["paddingInlineEnd", -1],
]);
// Populated once from the snapshot's fixed internal fields, never from page
// input. Reuse the CSS/JS spelling table across elements and live snapshots.
const COMPUTED_CSS_PROPERTIES = new Map();
const variantFields = fontVariants.map(name=>keywordProperties.get(name).idl);
const fontResetFields = Array.from(fontResets,([name,initial])=>[keywordProperties.get(name).idl,initial]);

// Typed OM reads computed values, not CSSOM's used geometry. Capture one
// immutable style per operation, and serialize values only if requested.
// In particular, size/keys must not walk layout boxes or build typed values.
function typedComputedDeclaration(style,element,custom) {
  if(computedStylePropertyNames===null)
    computedStyleSnapshot(style??computeElementStyle(COMPUTED_STYLE_SCHEMA_ELEMENT));
  const normalNames=style?computedStylePropertyNames:[];
  let names,values,customValues;
  const customValue=name=>{
    customValues??=new Map();
    if(!customValues.has(name))customValues.set(name,resolveCustomProperty(name,custom));
    return customValues.get(name);
  };
  const propertyNames=()=>{
    if(names)return names;
    names=normalNames;
    if(custom?.size){
      names=[...normalNames];
      for(const name of custom.keys())if(customValue(name)!==null)names.push(name);
    }
    return names;
  };
  return {
    get length(){return propertyNames().length;},
    item(index){return propertyNames()[index]??'';},
    hasProperty(name){return name.startsWith('--')?customValue(name)!==null:style!=null&&COMPUTED_CSS_PROPERTIES.has(name);},
    getPropertyValue(name){
      if(name.startsWith('--'))return customValue(name)??'';
      if(!style)return '';
      if(name==='transform')return typedComputedTransform(style.transform);
      // Typed OM exposes computed keywords, getComputedStyle exposes the resolved color.
      if(name==='caret-color')return serializeCaretColor(style,false);
      if(name==='line-height'&&style.lineHeightFactor!=null)return String(style.lineHeightFactor);
      if(name==='animation-duration'&&!style.cssAnimationLonghands?.duration&&!style.cssAnimations?.length)return 'auto';
      const field=COMPUTED_CSS_PROPERTIES.get(name);
      if(field===undefined)return '';
      const imageBase=hasStyleURL(style)?element?.baseURI:undefined;
      values??=computedStyleSnapshot(style,{},imageBase);
      return values[field] ?? logicalBorderValue(values, style, field);
    },
  };
}
// Aliases remain supported by name. CSSOM indexes are canonical longhands.
const computedAliases=new Set(['font-stretch','word-wrap','grid-row-gap','grid-column-gap']);
let computedStylePropertyNames = null;
let computedStyleAccessorNames = null;
// Register aliases once, in CSSOM enumeration order. Resolve only the requested
// alias against the same immutable style that produced the physical borders.
const logicalBorders = new Map();
for (const axis of ["block", "inline"]) {
  const prefix = axis === "block" ? "borderBlock" : "borderInline";
  for (const part of ["", "Width", "Style", "Color"]) {
    const fields = ["Top", "Right", "Bottom", "Left"].map(side => "border" + side + part);
    logicalBorders.set(prefix + "Start" + part, {axis, fields, edge:0});
    logicalBorders.set(prefix + "End" + part, {axis, fields, edge:1});
    logicalBorders.set(prefix + part, {axis, fields, pair:part !== ""});
  }
}
function logicalBorderValue(values, style, name) {
  const alias = logicalBorders.get(name);
  if (!style || !alias) return "";
  const sides = borderAxisSides(style, alias.axis);
  // Memoize on the private snapshot so repeated reads stay simple lookups.
  if (alias.edge !== undefined) {
    values[name] = values[alias.fields[sides[alias.edge]]];
  } else {
    const a = values[alias.fields[sides[0]]], b = values[alias.fields[sides[1]]];
    values[name] = a === b ? a : alias.pair ? a + " " + b : "";
  }
  return values[name];
}
const COMPUTED_STYLE_SCHEMA_ELEMENT = Object.freeze({
  tagName: "DIV", getAttribute: () => null, hasAttribute: () => false,
});
// Computed styles and custom-property maps retain their identities until
// restyle changes them. Share serialization across repeated declarations;
// Keep one style-only and one used-geometry snapshot per immutable style.
// Geometry keys contain only dimensions, never an element/document reference.
const computedFontStretchNames = new Map([[50,"ultra-condensed"],[62.5,"extra-condensed"],[75,"condensed"],
  [87.5,"semi-condensed"],[100,""],[112.5,"semi-expanded"],[125,"expanded"],[150,"extra-expanded"],[200,"ultra-expanded"]]);
const computedStyleSnapshots = new WeakMap();

// SVG percentages are relative to the nearest viewport in user units.
// An inner svg can have its own dimensions without owning a CSS layout box.
function svgViewportSize(viewport,hooks) {
  const nested=[];
  let size;
  while(viewport){
    const box=viewBoxCoordinates(viewport.getAttribute('viewBox'));
    if(box&&box[2]>0&&box[3]>0){size={width:box[2],height:box[3]};break;}
    if(!viewport.ownerSVGElement){
      size=hooks.layoutBounds?.(viewport)??hooks.clientMetrics?.(viewport,'width');
      if(!size||viewport===viewport.ownerDocument.documentElement)nested.push(viewport);
      break;
    }
    nested.push(viewport);
    viewport=viewport.ownerSVGElement;
  }
  size??={width:0,height:0};
  for(let i=nested.length-1;i>=0;i--){
    const node=nested[i],style=hooks.computedStyle?.(node,false);
    const used=key=>{
      const value=resolveLength(style?.[key],size[key]);
      if(Number.isFinite(value))return value;
      const text=node.getAttribute(key)?.trim(),n=parseFloat(text);
      return !Number.isFinite(n)?size[key]:text.endsWith('%')?n*size[key]/100:n;
    };
    size={width:used('width'),height:used('height')};
  }
  return size;
}
// Each declaration keeps its own live reader, but hundreds of named CSS
// accessors share their functions and descriptors. Weak keys do not retain a
// discarded declaration or its document. Register both the private target and
// public proxy because property access supplies the proxy as the receiver.
const computedStyleReaders = new WeakMap();
let computedStyleDescriptors = null;
// These functions cross declaration/document boundaries. Freeze their own
// properties and use non-constructible methods, without a mutable prototype
// object on which a page could leave state for the next document.
const computedStyleReadOnly = Object.freeze({readOnly() {
  const reader=computedStyleReaders.get(this);
  if(!reader)throw new TypeError('Illegal invocation');
  reader.readOnly();
}}.readOnly);
function computedStyleNamedDescriptors(declaration) {
  if (computedStyleDescriptors) return computedStyleDescriptors;
  const descriptors = Object.create(null);
  const accessor = (key, name) => {
    const descriptor = {
      enumerable:true, configurable:true,
      get() {
        const readProperty = computedStyleReaders.get(this);
        if (!readProperty) throw new TypeError('Illegal invocation');
        return readProperty.read(key, name);
      },
      set:computedStyleReadOnly,
    };
    Object.freeze(descriptor.get);
    return descriptor;
  };
  for (const name of computedStyleAccessorNames) descriptors[name] = accessor(name, name);
  // Keep the existing IDL-then-CSS own-property order and alias spelling.
  for (const [cssName, name] of COMPUTED_CSS_PROPERTIES) {
    if (!Object.hasOwn(declaration, cssName) && !Object.hasOwn(descriptors, cssName))
      descriptors[cssName] = accessor(cssName, name);
  }
  descriptors.cssFloat = accessor("float", "float");
  for (const [alias, css] of webkitStyleNames) {
    const name = COMPUTED_CSS_PROPERTIES.get(css);
    if (name && !Object.hasOwn(descriptors, alias)) descriptors[alias] = accessor(name, name);
  }
  return computedStyleDescriptors = descriptors;
}

function overflowShorthand(x, y) {
  return x === y ? x : `${x} ${y}`;
}

// The grid algorithm owns track sizing. Serialize the used lengths only on a CSSOM read.
const computedTrackCache=new WeakMap();
function computedGridTracks(tracks,length) {
  if(!tracks)return 'none';
  const cached=computedTrackCache.get(tracks);
  if(cached!==undefined)return cached;
  const breadth=value=>value?.fr!=null?value.fr+'fr':length(value);
  const parts=[];
  for(let index=0;index<=tracks.length;index++){
    const names=tracks.lineNames?.[index];
    if(names?.length)parts.push('['+names.join(' ')+']');
    if(index===tracks.length)break;
    const {min,max,repeat,tracks:inner}=tracks[index];
    if(repeat)parts.push('repeat('+repeat+', '+computedGridTracks(inner,length)+')');
    else if(max?.fitContent!=null)parts.push('fit-content('+length(max.fitContent)+')');
    else if(min===max||min==='auto'&&max?.fr!=null)parts.push(breadth(max));
    else parts.push('minmax('+breadth(min)+', '+breadth(max)+')');
  }
  const result=parts.join(' ');
  if(Object.isFrozen(tracks))computedTrackCache.set(tracks,result);
  return result;
}
function resolvedGridTracks({sizes, names}) {
  const parts = [];
  for (let i = 0; i <= sizes.length; i++) {
    if (names[i]?.length) parts.push('[' + names[i].join(' ') + ']');
    if (i < sizes.length) parts.push(Number(sizes[i].toFixed(3)) + 'px');
  }
  return parts.join(' ') || 'none';
}

const insetSideNames = ['top','right','bottom','left'];
const computedStyleCustomNames = new WeakMap();
const computedStyleCustomValues = new WeakMap();
const emptyComputedStyleNames = [];

function computedStyleBinding(read, supportsProperty, readStyle, readCustom, iterator, registration, prototype, Exception) {
  // A declaration first obtained while detached still exposes the ordinary
  // named accessors. Derive their schema once from the same serializer, without
  // resolving the detached node or duplicating its supported-property list.
  if (computedStyleAccessorNames === null) {
    computedStyleSnapshot(computeElementStyle(COMPUTED_STYLE_SCHEMA_ELEMENT));
  }
  // Enumerating names needs style/custom-property state, never used geometry
  // or value serialization. Immutable custom maps share their filtered names.
  const names = () => {
    if (!readStyle()) return emptyComputedStyleNames;
    const custom=readCustom(false);
    if (!custom?.size) return computedStylePropertyNames;
    let keys=computedStyleCustomNames.get(custom);
    if (!keys) {
      const variables=[];
      for (const name of custom.keys()) if (resolveCustomProperty(name,custom)!==null) variables.push(name);
      keys=variables.length ? [...computedStylePropertyNames,...variables] : computedStylePropertyNames;
      computedStyleCustomNames.set(custom,keys);
    }
    return keys;
  };
  // Creating a live declaration does not query its values. Like Blink's
  // CSSComputedStyleDeclaration, defer style resolution until a value is read.
  const snapshots = [null, null];
  const snapshot = name => {
    const property = COMPUTED_CSS_PROPERTIES.get(name) ?? name;
    let layout = COMPUTED_LAYOUT_PROPERTIES.has(property);
    let state;
    const side = COMPUTED_BOX_SIDES.get(property);
    if (side !== undefined) {
      state = read(false);
      const style = state.style;
      if (style && property.startsWith("margin")) {
        // With no unresolved edges the renderer uses the computed box values
        // directly. Auto, percentage and math margins keep the layout path.
        if (style.margin.every(isNumber) && style.padding.every(isNumber)) layout = false;
      } else if (style && (side < 0 ? style.padding.every(isNumber) : isNumber(style.padding[side]))) {
        layout = false;
      }
    }
    if (!state || layout) state = read(layout);
    const imageBase = hasStyleURL(state.style)
      ? state.element?.baseURI : undefined;
    const prior = snapshots[Number(layout)];
    const bounds = state.bounds;
    if (prior && prior.imageBase === imageBase && prior.style === state.style
      && (prior.bounds === bounds || (prior.bounds && bounds
        && prior.bounds.width === bounds.width && prior.bounds.height === bounds.height))) return prior;
    const value = computedStyleSnapshot(state.style, state, imageBase);
    const entry = { ...state, imageBase, value };
    snapshots[Number(layout)] = entry;
    return entry;
  };
  const readProperty = (key, name) => {
    const side = insetSideNames.indexOf(name);
    // A fallback can flip an anchor from the opposite side into this
    // otherwise-auto inset. Use the selected layout placement in that case.
    const insetStyle = side >= 0 ? readStyle() : null;
    if (insetStyle && (insetStyle.inset[side]?.unit === 'anchor' ||
        insetStyle.positionTryFallbacks !== 'none' && insetStyle.inset[(side+2)%4]?.unit === 'anchor')) {
      const used = read(true).bounds?.usedInsets?.[side];
      return used == null ? 'auto' : Number(used.toFixed(3)) + 'px';
    }
    if (name === 'gridTemplateColumns' || name === 'gridTemplateRows') {
      const state = read(true);
      const tracks = state.bounds?.[name === 'gridTemplateColumns' ? 'gridColumns' : 'gridRows'];
      // Only grid containers have used track lengths. Other boxes keep
      // their computed track list, including relative units and repeats.
      return tracks ? resolvedGridTracks(tracks) : snapshot(key).value[name] ?? 'none';
    }
    // Visibility and clipping probes commonly walk an entire ancestor
    // chain. Read only the requested field from each live style, without
    // serializing unrelated colors, transforms and font properties.
    switch (name) {
      case "display": case "position": case "contentVisibility": case "boxSizing":
        return readStyle()?.[name] ?? "";
      case "visibility": case "opacity": case "pointerEvents": {
        const style = readStyle();
        if (!style) return "";
        if (name === "opacity") return String(style.opacity ?? 1);
        if (name === "visibility") return style.visibility ?? "visible";
        return style.pointerEvents ?? "auto";
      }
      case "overflowX": return readStyle()?.overflowValueX ?? "";
      case "overflowY": return readStyle()?.overflowValueY ?? "";
      case "overflow": {
        const style = readStyle();
        return style ? overflowShorthand(style.overflowValueX, style.overflowValueY) : "";
      }
    }
    const {value, style} = snapshot(key);
    return value[name] ?? logicalBorderValue(value, style, name);
  };
  const readOnly = () => {throw new Exception('Computed styles are read-only.', 'NoModificationAllowedError');};
  const declaration = {
    get length() { return names().length; },
    item(index) { index=(+index)>>>0; return names()[index] ?? ""; },
    getPropertyValue(name) {
      const key = String(name);
      if (key.startsWith("--")) {
        const custom = readCustom(), value = resolveCustomProperty(key,custom);
        if (value === null) return '';
        const registered = registration(key);
        if (!registered || registered.syntax.universal) return value;
        let cache = computedStyleCustomValues.get(custom);
        const prior = cache?.get(key);
        if (prior?.registration === registered && prior.value === value) return prior.text;
        const text = serializeRegisteredPropertyValue(registered.syntax,value);
        if (!cache) computedStyleCustomValues.set(custom,cache = new Map());
        cache.set(key,{registration:registered,value,text});
        return text;
      }
      const css = canonicalCssProperty(key.toLowerCase());
      const field = COMPUTED_CSS_PROPERTIES.get(css);
      return field === undefined ? "" : readProperty(css, field);
    },
    getPropertyPriority() { return ""; },
    get cssText() { return ""; },
    set cssText(value) { readOnly(); },
    get parentRule() { return null; },
    setProperty(property, value, priority = '') { readOnly(); },
    removeProperty(property) { readOnly(); },
  };
  Object.setPrototypeOf(declaration, prototype);
  Object.defineProperty(declaration,Symbol.iterator,{value:iterator,writable:true,configurable:true});
  const reader={read:readProperty,readOnly};
  computedStyleReaders.set(declaration, reader);
  const proxy = lazyOwnAccessors(declaration, computedStyleNamedDescriptors(declaration), (target, property) => {
    if (typeof property === 'string' && !Object.hasOwn(target, property) && supportsProperty(property)) readOnly();
  }, names);
  computedStyleReaders.set(proxy, reader);
  return proxy;
}

/**
 * The page's CSSStyleDeclaration for getComputedStyle (CSSOM §9): resolved
 * values for the longhands the engine computes, by camelCase name and by
 * getPropertyValue, plus the element's custom properties. Width and height
 * are used values (layout's box) when the element is rendered; percentages
 * that depend on layout read as specified otherwise.
 */
function hasStyleURL(style){
  return style&&(style.cursor?.includes('url(')||style.backgroundImage?.includes('url(')||style.maskImage?.includes('url(')||style.borderImageSource?.includes('url(')||style.listStyleImage?.includes('url(')||style.contentImage?.includes('url(')
    ||style.fill?.startsWith('url(')||style.stroke?.startsWith('url(')
    ||style.markerStart?.startsWith('url(')||style.markerMid?.startsWith('url(')||style.markerEnd?.startsWith('url('));
}
function computedContent(style) {
  const content=style.content;
  if(content==null)return style.contentNone?'none':'normal';
  if(typeof content==='string')return serializeCssString(content);
  return content.map(part=>{
    if(typeof part==='string')return serializeCssString(part);
    if(part.quote)return part.quote;
    const args=[cssEscape(part.counter)];
    if(part.separator!==undefined)args.push(serializeCssString(part.separator));
    if(part.format!=='decimal')args.push(cssEscape(part.format));
    return (part.separator===undefined?'counter(':'counters(')+args.join(', ')+')';
  }).join(' ');
}

function computedStyleSnapshot(style, { bounds = null, element = null } = {}, imageBase) {
  // Normalize before lookup: a non-replaced inline has no used width/height,
  // even if a caller supplies its layout bounds. Translation percentages use
  // the same normalized box as width/height serialization below.
  if (!bounds?.svgGeometry && style?.display === "inline" && !["IMG", "VIDEO", "CANVAS", "IFRAME", "OBJECT", "EMBED", "INPUT", "SELECT", "TEXTAREA", "BUTTON"]
    .includes(element?.tagName)) bounds = null;
  let cache = style && computedStyleSnapshots.get(style);
  const slot = bounds ? "geometry" : "computed";
  const cached = cache?.[slot];
  if (cached && cached.imageBase === imageBase && (!bounds
    || cached.width === bounds.width && cached.height === bounds.height)) return cached.value;
  const reusable = cache || style && Object.isFrozen(style);
  const px = (value) => `${Math.round(value * 1000) / 1000}px`;
  const length = (value) => typeof value === "number" ? px(value)
    : value?.unit === "fit-content" ? `fit-content(${length(value.limit)})`
    : value?.unit === "anchor" || value?.unit === "anchor-size" ? value.source
    : value?.unit === "%" ? `${value.value}%`
      : value?.unit === "math" && value.kind === "calc" ? value.px===0?`${value.percent}%`
        : `calc(${value.percent}% ${value.px<0?'-':'+'} ${Math.abs(value.px)}px)`
        : value == null ? "auto" : String(value);
  const values = {};
  if (style) {
    const imageLength=unit=>computedLength(unit,style,true);
    const imageList=value=>computedImageList(value,style.color,imageBase,imageLength);
    const svgPaint=value=>value?.startsWith('url(')?absolutizeStyleSheetUrls(value,imageBase)
      :serializeComputedColor(value==='currentcolor'?style.color:value);
    const d=style.d&&serializePathData(parsePathData(style.d));
    const sides = ["Top", "Right", "Bottom", "Left"];
    const borderColor = (index) => serializeComputedColor(style.borderColors?.[index] ?? style.color);
    const borderBox = style.boxSizing === "border-box";
    const horizontal = (style.padding[1] ?? 0) + (style.padding[3] ?? 0) + (style.borderWidths[1] ?? 0) + (style.borderWidths[3] ?? 0);
    const vertical = (style.padding[0] ?? 0) + (style.padding[2] ?? 0) + (style.borderWidths[0] ?? 0) + (style.borderWidths[2] ?? 0);
    const transform = style.transform;
    const translate = (value, size) => {
      if (typeof value === "number") return value;
      if (value?.unit === "%") return value.value / 100 * size;
      if (value?.unit !== "math") return 0;
      if (value.kind === "calc") return value.px + value.percent / 100 * size;
      if (value.kind === "scale") return value.factor * translate(value.value, size);
      const parts = value.values.map(part => translate(part, size));
      if (value.kind === "sum") return parts.reduce((sum, part) => sum + part, 0);
      if (value.kind === "min") return Math.min(...parts);
      if (value.kind === "max") return Math.max(...parts);
      return Math.max(parts[0], Math.min(parts[1], parts[2]));
    };
    Object.assign(values, {
      animationName: animationEnumValue(style, 'animation-name'),
      animationDuration: animationEnumValue(style, 'animation-duration'),
      animationDelay: animationEnumValue(style, 'animation-delay'),
      animationIterationCount: animationEnumValue(style, 'animation-iteration-count'),
      animationDirection: animationEnumValue(style, 'animation-direction'),
      animationFillMode: animationEnumValue(style, 'animation-fill-mode'),
      animationPlayState: animationEnumValue(style, 'animation-play-state'),
      animationComposition: animationEnumValue(style, 'animation-composition'),
      animationTimingFunction: animationEnumValue(style, 'animation-timing-function'),
      overflowWrap: style.overflowWrap ?? 'normal',
      wordWrap: style.overflowWrap ?? 'normal',
      wordBreak: style.wordBreak ?? 'normal',
      lineBreak: style.lineBreak ?? 'auto',
      display: style.display,
      direction: style.direction,
      listStyleType: style.listStyleType,
      listStyleImage: imageList(style.listStyleImage),
      textDecorationLine: Array.isArray(style.textDecorationLine) ? style.textDecorationLine.join(" ") : style.textDecorationLine,
      textDecorationColor: serializeComputedColor(style.textDecorationColor ?? style.color),
      textDecorationStyle: style.textDecorationStyle,
      textDecorationThickness: serializeBackgroundLength(style.textDecorationThickness ?? 'auto',length),
      textDecorationInset: !style.textDecorationInset || (style.textDecorationInset.length === 1 && style.textDecorationInset[0] === 0)
        ? '0px' : style.textDecorationInset === 'auto' ? 'auto' : (() => {
          const [a,b] = style.textDecorationInset.map(value=>serializeBackgroundLength(value,length));
          return !b || a===b ? a : a+' '+b;
        })(),
      fill: svgPaint(style.fill),
      stroke: svgPaint(style.stroke),
      marker:style.markerStart===style.markerMid&&style.markerMid===style.markerEnd?svgPaint(style.markerStart):'',
      markerStart:svgPaint(style.markerStart),markerMid:svgPaint(style.markerMid),markerEnd:svgPaint(style.markerEnd),
      paintOrder:style.paintOrder,shapeRendering:style.shapeRendering,textRendering:style.textRendering,
      colorInterpolation:style.colorInterpolation,
      strokeWidth: length(style.strokeWidth),
      d:d?'path("'+d+'")':'none',pathLength:length(style.pathLength),
      strokeLinecap:style.strokeLinecap,strokeLinejoin:style.strokeLinejoin,
      strokeMiterlimit:String(style.strokeMiterlimit),
      strokeDasharray:Array.isArray(style.strokeDasharray)?style.strokeDasharray.map(length).join(', '):style.strokeDasharray,
      strokeDashoffset:length(style.strokeDashoffset),
      vectorEffect: style.vectorEffect,
      cx: length(style.cx), cy: length(style.cy),
      x: length(style.x), y: length(style.y),
      r: length(style.r), rx: length(style.rx), ry: length(style.ry),
      stopColor: serializeComputedColor(style.stopColor === "currentcolor" ? style.color : style.stopColor),
      stopOpacity: String(style.stopOpacity),
      fillOpacity: String(style.fillOpacity),
      strokeOpacity: String(style.strokeOpacity),
      fillRule: style.fillRule,
      position: style.position,
      willChange: style.willChange,
      float: style.float,
      touchAction: style.touchAction,
      ...timelineSnapshot(style),
      ...scrollSnapshot(style,length),
      ...keywordSnapshot(style),
      userSelect: style.userSelect,
      accentColor: serializeComputedColor(style.accentColor === "currentcolor" ? style.color : style.accentColor),
      caretColor: serializeCaretColor(style),
      color: serializeComputedColor(style.color),
      backgroundColor: serializeComputedColor(style.backgroundColor),
      boxShadow: serializeBoxShadows(style.boxShadow, px),
      ...serializeShadowLists(style,px),
      backgroundBlendMode: style.backgroundBlendMode,
      borderImageSource: imageList(style.borderImageSource),
      borderImageSlice:style.borderImageSlice, borderImageWidth:style.borderImageWidth,
      borderImageOutset:style.borderImageOutset, borderImageRepeat:style.borderImageRepeat,
      backgroundImage: imageList(style.backgroundImage),
      content: style.contentImage ? imageList(style.contentImage) : computedContent(style),
      clipPath: imageList(style.clipPathValue),
      shapeOutside: imageList(style.shapeOutside),
      shapeInside: style.shapeInside, shapeSubtract: style.shapeSubtract,
      shapeMargin: style.shapeMargin,
      shapeImageThreshold: String(style.shapeImageThreshold),
      maskComposite: style.maskComposite,
      maskMode: style.maskMode,
      maskClip: style.maskClip,
      maskOrigin: style.maskOrigin,
      maskPosition: serializeBackgroundSizes((style.maskPosition?.[0] ?? INITIAL_BACKGROUND_POSITIONS).map((x,i) => [x,style.maskPosition?.[1][i] ?? INITIAL_BACKGROUND_POSITIONS[0]]), length),
      maskImage: imageList(style.maskImage),
      maskRepeat: style.maskRepeat,
      maskSize: serializeBackgroundSizes(style.maskSize ?? INITIAL_BACKGROUND_SIZES, length),
      backgroundSize: serializeBackgroundSizes(style.backgroundSizeValues ?? INITIAL_BACKGROUND_SIZES, length),
      backgroundPositionX: (style.backgroundPositionXValues ?? INITIAL_BACKGROUND_POSITIONS).map(value => serializeBackgroundLength(value,length)).join(', '),
      backgroundPositionY: (style.backgroundPositionYValues ?? INITIAL_BACKGROUND_POSITIONS).map(value => serializeBackgroundLength(value,length)).join(', '),
      backgroundPosition: (() => {const x=style.backgroundPositionXValues??INITIAL_BACKGROUND_POSITIONS,y=style.backgroundPositionYValues??INITIAL_BACKGROUND_POSITIONS;return serializeBackgroundSizes(Array.from({length:Math.max(x.length,y.length)},(_,i)=>[x[i%x.length],y[i%y.length]]),length);})(),
      backgroundRepeat: style.backgroundRepeat ?? 'repeat',
      backgroundOrigin: style.backgroundOrigin ?? 'padding-box',
      backgroundClip: style.backgroundClip ?? 'border-box',
      backgroundAttachment: style.backgroundAttachment ?? 'scroll',
      fontSize: px(style.fontSize),
      fontWeight: String(Number(Number(style.fontWeight).toPrecision(12))),
      fontStyle: style.fontStyle ?? "normal",
      fontStretch: `${style.fontStretch ?? 100}%`,
      fontWidth: `${style.fontStretch ?? 100}%`,
      fontFamily: (style.fontFamily ?? []).join(", "),
      translate: style.translate ? (style.translate.y === 0 ? length(style.translate.x)
        : `${length(style.translate.x)} ${length(style.translate.y)}`) : "none",
      lineHeight: style.lineHeight == null ? "normal" : px(style.lineHeight),
      letterSpacing: style.letterSpacing === "normal" || style.letterSpacing === 0 ? "normal" : serializeBackgroundLength(style.letterSpacing,length),
      wordSpacing: serializeBackgroundLength(style.wordSpacing,length),
      textTransform: style.textTransform,
      textShadow: style.textShadow?.map(shadow =>
        [serializeComputedColor(shadow.currentColor ? style.color : shadow.color),
          px(shadow.x), px(shadow.y), px(shadow.blur)].join(" ")).join(", ") || "none",
      textAlign: style.textAlign,
      textAlignAll: style.textAlign,
      textAlignLast: style.textAlignLast,
      textIndent: style.textIndent?.unit==='indent'?length(style.textIndent.length)+style.textIndent.suffix:length(style.textIndent),
      gridTemplateColumns: computedGridTracks(style.gridTemplateColumns,length),
      gridTemplateRows: computedGridTracks(style.gridTemplateRows,length),
      whiteSpace: style.whiteSpace,
      tableLayout: style.tableLayout,
      borderCollapse: style.borderCollapse,
      borderSpacing: style.borderSpacing[0] === style.borderSpacing[1] ? px(style.borderSpacing[0])
        : style.borderSpacing.map(px).join(' '),
      WebkitLineClamp: style.webkitLineClamp == null ? "none" : String(style.webkitLineClamp),
      WebkitTextStrokeWidth: length(style.webkitTextStrokeWidth),
      WebkitTextStrokeColor: serializeComputedColor(style.webkitTextStrokeColor === "currentcolor" ? style.color : style.webkitTextStrokeColor),
      WebkitTapHighlightColor: serializeComputedColor(style.webkitTapHighlightColor === "currentcolor" ? style.color : style.webkitTapHighlightColor),
      WebkitTextFillColor: serializeComputedColor(style.webkitTextFillColor === "currentcolor" ? style.color : style.webkitTextFillColor),
      WebkitFontSmoothing: style.webkitFontSmoothing,
      WebkitBoxOrient: style.webkitBoxOrient,
      verticalAlign: typeof style.verticalAlign === "number" ? px(style.verticalAlign) : String(style.verticalAlign),
      textOverflow: style.textOverflow,
      boxSizing: style.boxSizing,
      aspectRatio: style.aspectRatio ? `${style.aspectRatio.auto ? "auto " : ""}${style.aspectRatio.numerator} / ${style.aspectRatio.denominator}` : "auto",
      // A rendered box reads its used size; one that is not reads as computed.
      width: bounds ? px(Math.max(0, bounds.width - (borderBox ? 0 : horizontal))) : length(style.width),
      height: bounds ? px(Math.max(0, bounds.height - (borderBox ? 0 : vertical))) : length(style.height),
      minWidth: length(style.minWidth),
      maxWidth: style.maxWidth === "none" ? "none" : length(style.maxWidth),
      minHeight: length(style.minHeight),
      maxHeight: style.maxHeight === "none" ? "none" : length(style.maxHeight),
      anchorName: style.anchorName, positionAnchor: style.positionAnchor,
      positionArea: style.positionArea, positionTryFallbacks: style.positionTryFallbacks, positionVisibility: style.positionVisibility,
      top: length(style.inset[0]),
      right: length(style.inset[1]),
      bottom: length(style.inset[2]),
      left: length(style.inset[3]),
      zIndex: String(style.zIndex),
      order: String(style.order),
      readingFlow: style.readingFlow,
      readingOrder: String(style.readingOrder),
      flexDirection: style.flexDirection,
      flexWrap: style.flexWrap,
      flexGrow: String(style.flexGrow),
      flexShrink: String(style.flexShrink),
      flexBasis: length(style.flexBasis),
      justifyContent: style.justifyContent,
      alignContent: style.alignContent,
      alignItems: style.alignItems,
      alignSelf: style.alignSelf,
      justifyItems: style.justifyItems,
      justifySelf: style.justifySelf,
      placeContent: serializeAlignment(style.alignContent,style.justifyContent),
      placeItems: serializeAlignment(style.alignItems,style.justifyItems),
      placeSelf: serializeAlignment(style.alignSelf,style.justifySelf),
      rowGap: style.rowGapNormal ? "normal" : length(style.rowGap),
      columnGap: style.columnGapNormal ? "normal" : length(style.columnGap),
      transform: !transform ? "none"
        : transform.affine ? `matrix(${Object.values(resolveAffine(transform.affine,bounds?.width??0,bounds?.height??0)).join(", ")})`
        : `matrix(${transform.scaleX ?? 1}, 0, 0, ${transform.scaleY ?? 1}, ${translate(transform.x, bounds?.width ?? 0)}, ${translate(transform.y, bounds?.height ?? 0)})`,
      perspective: style.perspective == null ? 'none' : px(style.perspective),
      backfaceVisibility: style.backfaceVisibility,
      transformStyle: style.transformStyle,
      outlineColor: style.outlineColor==='auto'&&style.outlineStyle==='auto'?'auto':
        serializeComputedColor(style.outlineColor==='auto'?style.color:style.outlineColor??style.color),
      outlineWidth: px(style.outlineWidth),
      outlineStyle: style.outlineStyle,
      outlineOffset: style.outlineOffset==='inset'?'inset':px(style.outlineOffset),
      contentVisibility: style.contentVisibility,
      contain: style.contain,
      containerName: style.containerName,
      containerType: style.containerType,
      writingMode: style.writingMode,
      textOrientation: style.textOrientation,
      gridAutoFlow: style.gridAutoFlow.column?(style.gridAutoFlow.dense?'column dense':'column')
        :style.gridAutoFlow.dense?'dense':'row',
      gridAutoRows: computedGridTracks(style.gridAutoRows,length),
      gridAutoColumns: computedGridTracks(style.gridAutoColumns,length),
      gridTemplateAreas: style.gridTemplateAreas?.text??'none',
      quotes: Array.isArray(style.quotes)?style.quotes.map(serializeCssString).join(' '):style.quotes,
      container: style.containerType === "normal" ? style.containerName : style.containerName + " / " + style.containerType,
      filter: style.filter,
      backdropFilter: style.backdropFilter,
      isolation: style.isolation,
      imageRendering: style.imageRendering,
      objectFit: style.objectFit,
      objectPosition: style.objectPosition?.map(value=>serializeBackgroundLength(value,length)).join(' ') ?? '50% 50%',
      textSizeAdjust: style.textSizeAdjust,
      transition: computedTransition(style),
      interestDelayStart:style.interestDelayStart, interestDelayEnd:style.interestDelayEnd,
      transitionProperty: style.transitionProperty, transitionDuration: style.transitionDuration, transitionDelay: style.transitionDelay,
      transitionTimingFunction: style.transitionTimingFunction, transitionBehavior: style.transitionBehavior,
      mixBlendMode: style.mixBlendMode,
      counterReset: style.counterReset, counterIncrement: style.counterIncrement, counterSet: style.counterSet,
      appearance: style.appearance,
      visibility: style.visibility ?? "visible",
      opacity: String(style.opacity ?? 1),
      pointerEvents: style.pointerEvents ?? "auto",
      cursor: style.cursor?.includes('url(') ? absolutizeStyleSheetUrls(style.cursor,imageBase) : style.cursor ?? "auto",
      // Computed keywords remain distinct from paint clipping and wheel policy.
      overflowX: style.overflowValueX,
      overflowY: style.overflowValueY,
    });
    const [originX, originY, originZ] = style.transformOrigin;
    const originAxis = (value, extent) => bounds ? px(transformLength(value, extent)) : serializeBackgroundLength(value, length);
    const [perspectiveX, perspectiveY] = style.perspectiveOrigin;
    values.perspectiveOrigin = originAxis(perspectiveX, bounds?.width) + ' ' + originAxis(perspectiveY, bounds?.height);
    const plane = parallelPlane(transform);
    if (plane) {
      const {a,b,c,d,e,f} = resolveAffine(transform.affine ?? transform, bounds?.width ?? 0, bounds?.height ?? 0);
      values.transform = 'matrix3d(' + [a,b,0,0,c,d,0,0,0,0,plane.scale,0,e,f,plane.depth,1].join(', ') + ')';
    }
    values.transformOrigin = originAxis(originX, bounds?.width) + " " + originAxis(originY, bounds?.height)
      + (originZ ? " " + px(originZ) : "");
    const stretch = computedFontStretchNames.get(style.fontStretch);
    const fontSize = values.fontSize + (values.lineHeight === "normal" ? "" : " / " + values.lineHeight);
    values.fontVariant=serializeFlow('font-variant',variantFields.map(field=>values[field]));
    const fontExtras=style.inheritedKeywords&&fontResetFields.some(([field,initial])=>{
      const value=values[field];
      return value!==initial&&!(field==='fontVariantCaps'&&value==='small-caps');
    });
    values.font = stretch === undefined || fontExtras ? "" : [
      values.fontStyle === "normal" ? "" : values.fontStyle,
      values.fontVariantCaps==='small-caps'?'small-caps':'',
      style.fontWeight === 400 ? "" : values.fontWeight,
      stretch, fontSize, values.fontFamily,
    ].filter(Boolean).join(" ");
    values.textDecoration = serializeDecoration([values.textDecorationLine, values.textDecorationThickness,
      values.textDecorationStyle, style.textDecorationColor == null ? 'currentcolor' : values.textDecorationColor]);
    values.outline = `${values.outlineWidth} ${values.outlineStyle} ${values.outlineColor}`;
    values.flex = `${values.flexGrow} ${values.flexShrink} ${values.flexBasis}`;
    values.interestDelay = serializeFlow('interest-delay',[values.interestDelayStart,values.interestDelayEnd]);
    values.textBox = serializeFlow('text-box',[values.textBoxTrim,values.textBoxEdge]);
    values.textSpacing = serializeFlow('text-spacing',[values.textSpacingTrim,values.textAutospace]);
    values.textWrap = serializeFlow('text-wrap',[values.textWrapMode,values.textWrapStyle]);
    values.fontSynthesis = serializeFlow('font-synthesis',[values.fontSynthesisWeight,values.fontSynthesisStyle,
      values.fontSynthesisSmallCaps,values.fontSynthesisPosition]);
    values.flexFlow = `${values.flexDirection} ${values.flexWrap}`;
    values.gap=values.rowGap===values.columnGap?values.rowGap:`${values.rowGap} ${values.columnGap}`;
    values.gridGap=values.gap;
    values.gridRowGap=values.rowGap;
    values.gridColumnGap=values.columnGap;
    const rs=values.gridRowStart=serializeGridLine(style.gridRowStart);
    const re=values.gridRowEnd=serializeGridLine(style.gridRowEnd);
    const cs=values.gridColumnStart=serializeGridLine(style.gridColumnStart);
    const ce=values.gridColumnEnd=serializeGridLine(style.gridColumnEnd);
    values.gridRow=serializeGridPlacement([rs,re]);
    values.gridColumn=serializeGridPlacement([cs,ce]);
    values.gridArea=serializeGridPlacement([rs,cs,re,ce]);
    values.gridTemplate=!style.gridTemplateRows&&!style.gridTemplateColumns&&!style.gridTemplateAreas?'none'
      :serializeGridShorthand([values.gridTemplateRows,values.gridTemplateColumns,values.gridTemplateAreas])??'';
    values.grid=values.gridAutoRows==='auto'&&values.gridAutoColumns==='auto'&&values.gridAutoFlow==='row'
      ?values.gridTemplate:serializeGridShorthand([values.gridTemplateRows,values.gridTemplateColumns,
        values.gridTemplateAreas,values.gridAutoRows,values.gridAutoColumns,values.gridAutoFlow])??'';
    values.background=serializeBackground(Object.fromEntries(Object.keys(BACKGROUND_DEFAULTS).map(name=>[name,
      {value:values[name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())],important:false}])) )?.value??'';
    const cornerNames = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"];
    const cornerLengths = cornerNames.map(corner => (style[`border${corner}Radius`]
      ?? [style.borderRadius, style.borderRadius]).map(length));
    cornerNames.forEach((corner, index) => {
      const [x, y] = cornerLengths[index];
      values[`border${corner}Radius`] = x === y ? x : `${x} ${y}`;
    });
    const compress = ([a, b, c, d]) => a === c && b === d ? a === b ? a : `${a} ${b}`
      : b === d ? `${a} ${b} ${c}` : `${a} ${b} ${c} ${d}`;
    const horizontalRadius = compress(cornerLengths.map(pair => pair[0]));
    const verticalRadius = compress(cornerLengths.map(pair => pair[1]));
    values.borderRadius = horizontalRadius === verticalRadius ? horizontalRadius : `${horizontalRadius} / ${verticalRadius}`;
    values.inset = compress([values.top,values.right,values.bottom,values.left]);
    const sideRadii=(name,a,b)=>{
      const [x,y]=cornerLengths[a],[u,v]=cornerLengths[b];
      const h=x===u?x:x+' '+u,w=y===v?y:y+' '+v;
      values[name]=h===w?h:h+' / '+w;
    };
    sideRadii('borderTopRadius',0,1);
    sideRadii('borderRightRadius',1,2);
    sideRadii('borderBottomRadius',3,2);
    sideRadii('borderLeftRadius',0,3);
    const ss=logicalCorner(style,'start','start'),se=logicalCorner(style,'start','end');
    const es=logicalCorner(style,'end','start'),ee=logicalCorner(style,'end','end');
    sideRadii('borderBlockStartRadius',ss,se);
    sideRadii('borderBlockEndRadius',es,ee);
    sideRadii('borderInlineStartRadius',ss,es);
    sideRadii('borderInlineEndRadius',se,ee);
    values.borderStartStartRadius=values['border'+cornerNames[ss]+'Radius'];
    const verticalWriting=style.writingMode?.startsWith('vertical')||style.writingMode?.startsWith('sideways');
    values.overflowInline=verticalWriting?values.overflowY:values.overflowX;
    values.overflowBlock=verticalWriting?values.overflowX:values.overflowY;
    values.inlineSize=verticalWriting?values.height:values.width;
    values.blockSize=verticalWriting?values.width:values.height;
    values.minInlineSize=verticalWriting?values.minHeight:values.minWidth;
    values.minBlockSize=verticalWriting?values.minWidth:values.minHeight;
    values.maxInlineSize=verticalWriting?values.maxHeight:values.maxWidth;
    values.maxBlockSize=verticalWriting?values.maxWidth:values.maxHeight;
    const intrinsicSize = size => (size?.auto ? "auto " : "") + (size?.length == null ? "none" : px(size.length));
    values.containIntrinsicWidth = intrinsicSize(style.containIntrinsicWidth);
    values.containIntrinsicHeight = intrinsicSize(style.containIntrinsicHeight);
    values.containIntrinsicInlineSize = verticalWriting ? values.containIntrinsicHeight : values.containIntrinsicWidth;
    values.containIntrinsicBlockSize = verticalWriting ? values.containIntrinsicWidth : values.containIntrinsicHeight;
    values.containIntrinsicSize = serializeFlow("contain-intrinsic-size", [values.containIntrinsicWidth, values.containIntrinsicHeight]);
    values.borderStartEndRadius=values['border'+cornerNames[se]+'Radius'];
    values.borderEndStartRadius=values['border'+cornerNames[es]+'Radius'];
    values.borderEndEndRadius=values['border'+cornerNames[ee]+'Radius'];
    values.overflow = overflowShorthand(values.overflowX, values.overflowY);
    sides.forEach((side, index) => {
      values[`margin${side}`] = serializeBackgroundLength(style.margin[index],length);
      values[`padding${side}`] = length(style.padding[index]);
      values[`border${side}Width`] = px(style.borderWidths[index] ?? 0);
      values[`border${side}Style`] = style.borderStyles[index] ?? "none";
      values[`border${side}Color`] = borderColor(index);
      values[`border${side}`] = ['Width', 'Style', 'Color'].map(part => values[`border${side}${part}`]).join(' ');
    });
    values.listStyle=serializeListStyle([values.listStylePosition,values.listStyleImage,values.listStyleType]);
    values.borderImage=serializeBorderImage([values.borderImageSource,values.borderImageSlice,
      values.borderImageWidth,values.borderImageOutset,values.borderImageRepeat]);
    // Resolved border is representable only when all four resolved sides agree.
    // Reset-only border-image members constrain specified CSSOM serialization,
    // but are not part of the computed shorthand (as in Chromium's Border).
    values.border = sides.every(side => values[`border${side}`] === values.borderTop) ? values.borderTop : '';
    for (const part of ['Width', 'Style', 'Color']) values[`border${part}`] = compress(sides.map(side => values[`border${side}${part}`]));
    values.margin = compress(sides.map((side) => values[`margin${side}`]));
    values.padding = compress(sides.map((side) => values[`padding${side}`]));
    for (const axis of ["Block", "Inline"]) {
      const [first,last] = borderAxisSides(style,axis.toLowerCase());
      for (const property of ["margin","padding","inset"]) {
        const prefix = property + axis;
        const start = values[property === "inset" ? sides[first].toLowerCase() : property + sides[first]];
        const end = values[property === "inset" ? sides[last].toLowerCase() : property + sides[last]];
        values[prefix + "Start"] = start;
        values[prefix + "End"] = end;
        values[prefix] = start === end ? start : `${start} ${end}`;
      }
    }
  }
  if (style) values.animation = computedAnimation(values);
  if (style) resolveMaskLayers(values, animationLists);
  if (style) values.WebkitTextStroke = values.WebkitTextStrokeWidth + " " + values.WebkitTextStrokeColor;
  if (style && computedStylePropertyNames === null) {
    const fields = Object.keys(values);
    fields.splice(fields.indexOf("border"), 0, ...logicalBorders.keys());
    computedStyleAccessorNames = [...fields, "webkitLineClamp", "webkitBoxOrient"];
    computedStylePropertyNames = fields.map(name => {
      const cssName = name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
      COMPUTED_CSS_PROPERTIES.set(cssName, name);
      return cssName;
    }).filter(name=>!computedAliases.has(name)&&!isDeclarationShorthand(name))
      .sort((a,b)=>Number(a.startsWith('-'))-Number(b.startsWith('-'))||(a<b?-1:a>b?1:0));
  }
  const names = style ? computedStylePropertyNames : [];
  const result = {
    ...values,
    webkitLineClamp: values.WebkitLineClamp,
    webkitBoxOrient: values.WebkitBoxOrient,
    length: names.length,
    item: (index) => names[Number(index)] ?? "",
    getPropertyPriority: () => "",
    get cssText() {
      return "";
    },
  };
  if (reusable) {
    if (!cache) computedStyleSnapshots.set(style, cache = {});
    // Bounded even when an element is continuously resized. Old snapshots are
    // retained only by live declarations that still need them.
    cache[slot] = {imageBase, width:bounds?.width, height:bounds?.height, value:result};
  }
  return result;
}

function formatConsoleValue(value) {
  if (typeof value === "string") return value;
  if (hostErrorIsError?.(value)) return diagnosticError(value);
  try {
    // Console previews must not execute page getters or toJSON, or recursively
    // serialize an unbounded object graph just to record a diagnostic.
    return inspectConsoleValue(value, {getters:false, customInspect:false, depth:2,
      maxArrayLength:100, maxStringLength:2000, colors:false});
  } catch {
    return "[Uninspectable]";
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function safeOrigin(href) {
  try {
    return new URL(href).origin;
  } catch {
    return "null";
  }
}
