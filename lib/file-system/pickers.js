import {encodingString} from '../renderer/encoding-string.js';
import {handles} from './handles.js';

const directories=new Set(['desktop','documents','downloads','music','pictures','videos']);
const token=/^[!#$%&'*+.^_\x60|~A-Za-z0-9-]+$/;
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// A page can ask for a picker in a secure, active same-origin document.
// The headless shell grants no host file capabilities. A valid request
// without a selection has the same outcome as dismissing the dialog.
export function installFilePickers({global,origin,frame,activation,active}){
  const {TypeError,DOMException,Promise}=global;
  const fail=message=>new TypeError(message);
  const string=value=>encodingString(value,(_,message)=>fail(message));
  const dictionary=value=>{
    if(value!=null&&!object(value))throw fail('Expected an options dictionary');
    return value??{};
  };
  function acceptTypes(types,exclude){
    if(types===undefined)types=[];
    if(!object(types)||typeof types[Symbol.iterator]!=='function')throw fail('Expected a sequence of types');
    let count=0;
    for(const value of types){
      const {accept,description}=dictionary(value);
      if(description!==undefined)string(description);
      if(accept===undefined)continue;
      if(!object(accept))throw fail('Expected a record of MIME types');
      for(const [mime,suffixes] of Object.entries(accept)){
        const parts=mime.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g,'').split('/');
        if(parts.length!==2||!parts.every(part=>token.test(part)))throw fail('Invalid MIME type');
        const list=object(suffixes)&&suffixes[Symbol.iterator]!=null?suffixes:[suffixes];
        for(const suffix of list){
          const ext=string(suffix);
          if(!/^\.[A-Za-z0-9+.]{1,15}$/.test(ext)||ext.endsWith('.'))throw fail('Invalid file extension');
        }
        count++;
      }
    }
    if(!count&&exclude)throw fail('At least one file type is required');
  }
  function request(kind,value){
    try{
      const options=dictionary(value);
      const directory=kind==='directory';
      const exclude=!directory&&options.excludeAcceptAllOption;
      const id=options.id;
      if(id!==undefined&&!/^[A-Za-z0-9_-]{0,32}$/.test(string(id)))throw fail('Invalid directory ID');
      if(directory){
        const mode=options.mode;
        if(mode!==undefined&&!['read','readwrite'].includes(string(mode)))throw fail('Invalid permission mode');
      }
      const start=options.startIn;
      if(start!==undefined&&!handles.has(start)&&!directories.has(string(start)))throw fail('Invalid starting directory');
      if(!directory){
        acceptTypes(options.types,exclude);
        if(kind==='save'){
          const name=options.suggestedName;
          if(name!=null)string(name);
        }else void options.multiple;
      }
      if(!active()||origin==='null'||frame&&frame.top().origin()!==origin||!activation.isActive)
        throw new DOMException('An active same-origin document and user activation are required','SecurityError');
      throw new DOMException('No file or directory was selected','AbortError');
    }catch(error){return Promise.reject(error)}
  }
  const operations={
    showDirectoryPicker(options=undefined){return request('directory',options)},
    showOpenFilePicker(options=undefined){return request('open',options)},
    showSaveFilePicker(options=undefined){return request('save',options)},
  };
  for(const [key,value] of Object.entries(operations))
    Object.defineProperty(global,key,{value,writable:true,enumerable:true,configurable:true});
}
