const names=new Set(['AbortError','ConstraintError','DataCloneError','DataError','InvalidAccessError','InvalidStateError','NotFoundError','QuotaExceededError','ReadOnlyError','SecurityError','SyntaxError','TransactionInactiveError','UnknownError','TypeMismatchError','NotAllowedError','InvalidModificationError','NoModificationAllowedError','VersionError','TypeError']);
export function wireError(error){
 let name=error?.name;
 if(name==='SQLiteError')name=String(error.code).startsWith('SQLITE_CONSTRAINT')?'ConstraintError':error.code==='SQLITE_FULL'?'QuotaExceededError':'UnknownError';
 if(!names.has(name))name='UnknownError';
 return {name,message:`IndexedDB operation failed (${name})`};
}

// Count the encoded keys and value envelopes. A larger single value keeps
// using the ordinary request path.
export const maxBatchWrites=32;
export const maxBatchBytes=256*1024;
export const writeBytes=args=>(args[1]?.byteLength??0)+args[2].byteLength;

export function validateWrites(writes){
 if(!Array.isArray(writes)||writes.length<2||writes.length>maxBatchWrites)
  throw new TypeError('Invalid IndexedDB write count');
 let bytes=0;
 for(const row of writes){
  if(!Array.isArray(row)||row.length!==4||!Number.isSafeInteger(row[0])||row[0]<1||
     row[1]!==null&&!(row[1] instanceof Uint8Array)||!(row[2] instanceof Uint8Array)||
     typeof row[3]?.overwrite!=='boolean')throw new TypeError('Invalid IndexedDB write');
  bytes+=writeBytes(row);
  if(bytes>maxBatchBytes)throw new TypeError('Oversized IndexedDB write batch');
 }
}
