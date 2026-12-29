import {encodingString} from './encoding-string.js';
import {canvasTextMetrics} from './canvas-text-metrics.js';
import {createWebGLInterfaces} from './webgl/interfaces.js';
import {bitmapSnapshot,hydrateBitmap} from './bitmap-transfer.js';
import {imageDataRecord,imageDataBytes,imageDataCloneAdapter} from './image-data.js';
import {isVideoFrame,videoFrameInterfaces} from './video-frame.js';
import {codecDataInterfaces} from './codec-data.js';
import {imageBitmapInterface} from './image-bitmap.js';
import {createNativeBlob,isNativeBlob} from './blob.js';
import {transferableCanvas} from './messaging.js';
import {canvasRenderingContextInterface,canvasPaintInterfaces,canvasKit,canvasContext,loseCanvasContext,canvasResource,takeCanvasBitmap,resetCanvas,encodeCanvas} from './canvas-2d.js';
import {inheritedLanguage} from '../happy-dom/selector-language.js';
import {currentImageState} from './image-loading.js';
import {isSvgImageElement} from './responsive-images.js';

// OffscreenCanvas captures the language at creation, even if the document
// language changes before the context is opened or transferred to a Worker.
const offscreenLanguages = new WeakMap();

// The rendering backend belongs to the renderer, but each Window and
// Worker owns its constructors, event targets, errors and public objects.
export function canvasRealm({
  document, hooks, eventTargets, global, DOMException, exposeBlob, nodeOf, canvasLinks,
  canvasTypeError, canvasRangeError, canvasArrayPrototype, objectPrototype,
  xr,queueTask,contextEvent,exposeFrames=true, contextOwners, placeholderNodes, CanvasRenderingContext2D, createMatrix, createRect, workerText,
}) {
  const canvasDOMException = (message, name) => new DOMException(message, name);
  const textMetrics=canvasTextMetrics({typeError:canvasTypeError,domError:canvasDOMException,
    arrayPrototype:canvasArrayPrototype,createRect});
  const paints=canvasPaintInterfaces(canvasTypeError,canvasDOMException);
  const offscreenNodes = new WeakMap();
  const placeholderToken = Symbol();
  function ownedCanvas(canvas) {
    const node=offscreenNodes.get(canvas);
    if (!node) throw new DOMException('OffscreenCanvas is detached','InvalidStateError');
    return node;
  }
  const codecs=exposeFrames?codecDataInterfaces({DOMException,typeError:canvasTypeError,rangeError:canvasRangeError}):null;
  const video=exposeFrames?videoFrameInterfaces({DOMException,typeError:canvasTypeError,
    createRect,objectPrototype,arrayPrototype:canvasArrayPrototype,canvasKit,
    resolve(value){
      const bitmap=imageApi.bitmapResource(value);
      if(bitmap)return bitmap;
      const node=offscreenNodes.has(value)?ownedCanvas(value):nodeOf(value);
      if(node?.tagName==='CANVAS')return canvasResource(node)??{blankCanvas:true,width:node.width,height:node.height};
      if(['IMG','IMAGE','VIDEO'].includes(node?.tagName)){
        const resource=hooks.canvasImage?.(node);
        if(!resource)throw canvasDOMException('The image is not available','InvalidStateError');
        if(node.tagName==='VIDEO'){
          if(resource.frameTime==null)throw canvasDOMException('There is no video frame','InvalidStateError');
          return {...resource,width:resource.image.width(),height:resource.image.height(),
            timestamp:Math.round(resource.frameTime*1e6)};
        }
        return resource;
      }
    }}):null;
  const webgl=createWebGLInterfaces({typeError:canvasTypeError,arrayPrototype:canvasArrayPrototype,
    objectPrototype,domError:canvasDOMException,xr,queueTask,
    dispatch(canvas,type,cancelable){
      return eventTargets.dispatchTrusted(canvas,contextEvent(type,{cancelable}));
    },
    isTextureSource(value){
      if(video&&isVideoFrame(value)||imageDataRecord(value)||offscreenNodes.has(value)||imageApi.bitmapResource(value))return true;
      const node=nodeOf(value);
      return node?.namespaceURI==='http://www.w3.org/1999/xhtml'&&['img','canvas','video'].includes(node.localName);
    }});
  const imageApi = imageBitmapInterface({ nodeOf:value => offscreenNodes.get(value) ?? nodeOf(value), canvasImage: (node) => hooks.canvasImage?.(node), isBlob: isNativeBlob,
    DOMException, global, frameImage:value=>video&&isVideoFrame(value)?video.resource(value,false,true):null });
  const OffscreenCanvasRenderingContext2D = canvasRenderingContextInterface("OffscreenCanvasRenderingContext2D",canvasTypeError,canvasArrayPrototype);
  function getCanvasContext(node, canvas, type, offscreen, attributes) {
    if(typeof type==='symbol')throw canvasTypeError('Invalid canvas context type');
    type = String(type);
    // OffscreenRenderingContextId is an enum. The HTMLCanvasElement
    // overload accepts arbitrary DOMStrings and returns null for unknowns.
    if(offscreen&&!['2d','bitmaprenderer','webgl','webgl2','webgpu'].includes(type))
      throw canvasTypeError('Invalid offscreen canvas context type');
    const gl=type==='webgl'||type==='webgl2'||type==='experimental-webgl';
    const options={
      attributes,objectPrototype,
      offscreen:offscreen && !placeholderNodes.has(node), canvas,
      alpha:gl&&attributes?.alpha,
      depth:gl&&attributes?.depth,
      stencil:gl&&attributes?.stencil,
      xrCompatible:gl&&Boolean(attributes?.xrCompatible),
      preserveDrawingBuffer:gl && Boolean(attributes?.preserveDrawingBuffer),
      prototype:(offscreen ? OffscreenCanvasRenderingContext2D : CanvasRenderingContext2D).prototype,
      resolveImage:(source,pattern=false) => {
        if(video&&isVideoFrame(source))return video.resource(source,gl);
        if(gl){
          const data=imageDataRecord(source);
          if(data)return {pixels:imageDataBytes(data),width:data.width,height:data.height};
        }
        const bitmap = imageApi.bitmapResource(source);
        if (bitmap) return bitmap;
        const offscreen = offscreenNodes.has(source);
        const element = offscreen ? ownedCanvas(source) : nodeOf(source);
        const imageElement=element?.tagName==='IMG'||isSvgImageElement(element);
        if(gl&&imageElement&&!currentImageState(element)?.complete)return {unavailable:true};
        if(gl&&element?.tagName==='CANVAS')
          return canvasResource(element)??{blankCanvas:true,width:element.width,height:element.height};
        if (type === "2d" && element?.tagName === "CANVAS") {
          if (!element.width || !element.height) throw canvasDOMException("The source canvas has no pixels", "InvalidStateError");
          return canvasResource(element) ?? {blankCanvas:true, width:element.width, height:element.height};
        }
        if(type==='2d'&&imageElement){
          // The load task can still own the old decoded bitmap after a
          // synchronous src mutation. Only expose the current request.
          const status=currentImageState(element);
          if(!status?.complete)return {unavailable:true};
          if(!status.decoded)throw canvasDOMException('The source image is broken','InvalidStateError');
          if(!status.width||!status.height)return {unavailable:true};
        }
        const resource=offscreen ? canvasResource(element) : hooks.canvasImage?.(element);
        if(!resource&&type==='2d'){
          if(!['img','image','video','canvas'].includes(element?.localName))
            throw canvasTypeError('Expected a CanvasImageSource');
          if(pattern)return {unavailable:true};
        }
        return resource;
      },
      ImageData:imageApi.ImageData,makeImageData:imageApi.makeImageData,imageSettings:imageApi.imageSettings,createMatrix,
      paints,
      currentColor:offscreen?null:()=>hooks.canvasColor?.(node),
      parseFont:value => hooks.canvasFont?.(node,value,offscreen),
      textMetrics,
      text(request) {
        const lang = request.settings.lang;
        request.locale = lang === 'inherit'
          ? (offscreen ? offscreenLanguages.get(node) : inheritedLanguage(node)) : lang;
        return workerText ? workerText(request) : hooks.canvasText?.(node,request);
      },
      typeError:canvasTypeError,
      domException:canvasDOMException,
      rangeError:canvasRangeError,
    };
    const context=canvasContext(node,type,options);
    if(!gl||!context)return context;
    return webgl.context(context,options,raw=>loseCanvasContext(node,raw));
  }
  function offscreenDimension(value) {
    if(typeof value==='bigint'||typeof value==='symbol')throw canvasTypeError('Invalid canvas dimension');
    const n=Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 0 || n > 0xffffffff) throw canvasTypeError("Invalid canvas dimension");
    return n;
  }
  const canvasTransfer={
    release(canvas) {
      const node = ownedCanvas(canvas);
      offscreenNodes.set(canvas, null);
      return node;
    },
    adopt(canvas, source) {
      const node = source.release(canvas);
      Object.setPrototypeOf(canvas, OffscreenCanvas.prototype);
      eventTargets.registerIndexedTarget(new eventTargets.EventTarget(), canvas);
      offscreenNodes.set(canvas, node);
    },
    describe(canvas) {
      const node=ownedCanvas(canvas);
      return {...canvasLinks.describe(node),language:offscreenLanguages.get(node)};
    },
    check(canvas) {
      const node=offscreenNodes.get(canvas);
      if (!node) throw new DOMException('Canvas already transferred','DataCloneError');
      if (contextOwners.has(node)) throw new DOMException('Canvas has a rendering context','InvalidStateError');
    },
    move(canvas) {
      const next=new OffscreenCanvas(ownedCanvas(canvas),undefined,placeholderToken);
      offscreenNodes.set(canvas,null);
      return next;
    }
  };
  class OffscreenCanvas extends eventTargets.EventTarget {
    constructor(width,height) {
      super();
      const placeholder=arguments[2]===placeholderToken;
      const node=placeholder ? width : document.createElement('canvas');
      if (!placeholder) {
        node.width=offscreenDimension(width);
        node.height=offscreenDimension(height);
      }
      if (!offscreenLanguages.has(node)) {
        offscreenLanguages.set(node,inheritedLanguage(placeholder ? node : document.documentElement) ?? '');
      }
      const canvas=transferableCanvas(Object.getPrototypeOf(this),canvasTransfer);
      eventTargets.registerIndexedTarget(this,canvas);
      offscreenNodes.set(canvas,node);
      return canvas;
    }
    get width() {return offscreenNodes.get(this)?.width ?? 0;}
    set width(value) {
      const node=ownedCanvas(this);
      node.width=offscreenDimension(value);
      resetCanvas(node);
    }
    get height() {return offscreenNodes.get(this)?.height ?? 0;}
    set height(value) {
      const node=ownedCanvas(this);
      node.height=offscreenDimension(value);
      resetCanvas(node);
    }
    getContext(type, attributes = undefined) {
      const node=ownedCanvas(this), context=getCanvasContext(node,this,type,true,attributes);
      if (context) contextOwners.add(node);
      return context;
    }
    transferToImageBitmap() {return imageApi.adoptBitmap(takeCanvasBitmap(ownedCanvas(this)));}
    async convertToBlob(options) {
      const node=ownedCanvas(this);
      if (!node.width || !node.height) throw new DOMException("The canvas is empty","IndexSizeError");
      const encoded=encodeCanvas(node,options?.type,options?.quality);
      if (!encoded) throw new DOMException("Image encoding failed","EncodingError");
      return exposeBlob(createNativeBlob([encoded.bytes],encoded.type));
    }
  }

  Object.defineProperty(OffscreenCanvas.prototype,Symbol.toStringTag,{value:'OffscreenCanvas',configurable:true});
  const fromNode = node => new OffscreenCanvas(node, undefined, placeholderToken);
  const interfaces = {...video?.interfaces,...codecs?.interfaces, ...textMetrics.interfaces, OffscreenCanvas, OffscreenCanvasRenderingContext2D, ...paints, ...webgl.interfaces,
    ImageData:imageApi.ImageData, ImageBitmap:imageApi.ImageBitmap,
    createImageBitmap:function createImageBitmap(image,...rest){return imageApi.createImageBitmap(image,...rest)}};
  return {
    interfaces, imageApi, getCanvasContext, fromNode, fontAssets:hooks.workerFontAssets,
    installTransfers(ports,exposePixels) {
      ports.imageData=imageDataCloneAdapter(imageApi.ImageData,exposePixels);
      ports.snapshotBitmap=(value,error)=>bitmapSnapshot(canvasKit(),value,error);
      ports.restoreBitmap=(target,bitmap,error)=>hydrateBitmap(canvasKit(),imageApi.ImageBitmap.prototype,target,bitmap,error);
      if(video)ports.hydrateCodecData=(target,record)=>record.kind
        ?codecs.hydrate(target,record):video.hydrate(target,record);
      ports.canvasTransfer = canvasTransfer;
      if (canvasLinks) ports.hydrateCanvas = info => {
        const node = canvasLinks.restore(info);
        offscreenLanguages.set(node,info.language ?? '');
        return fromNode(node);
      };
    },
    initializeWorker(scope) {
      imageApi.initialize(scope);
      const status=new WeakMap();
      class WebGLContextEvent extends scope.Event {
        constructor(type,init=undefined){
          if(!arguments.length)throw canvasTypeError('Event type required');
          super(type,init);
          const message=init?.statusMessage;
          status.set(this,message===undefined?'':encodingString(message,(_kind,text)=>canvasTypeError(text)));
        }
        get statusMessage(){
          if(!status.has(this))throw canvasTypeError('Illegal invocation');
          return status.get(this);
        }
      }
      contextEvent=(type,init)=>new WebGLContextEvent(type,init);
      Object.defineProperty(WebGLContextEvent.prototype,'statusMessage',{enumerable:true});
      Object.defineProperty(WebGLContextEvent.prototype,Symbol.toStringTag,{value:'WebGLContextEvent',configurable:true});
      Object.defineProperty(scope,'WebGLContextEvent',{value:WebGLContextEvent,configurable:true,writable:true});
      for (const ctor of Object.values(interfaces)) {
        if (ctor === OffscreenCanvas || Object.getPrototypeOf(ctor) === webgl.interfaces.WebGLObject) continue;
        Object.setPrototypeOf(ctor, scope.Function.prototype);
        if (ctor.prototype) Object.setPrototypeOf(ctor.prototype, scope.Object.prototype);
      }
    },
  };
}
