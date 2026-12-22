// Internal RPC endpoint for ONE host-bound storage client. Wire messages never
// select origin, partition or backing-store filename. No handles from another
// endpoint are accepted, even when both endpoints access the same database.
import {validateWrites,wireError} from './wire-format.js';

export class IDBHostEndpoint {
  #client;
  #emit;
  #connections=new Map();
  #transactions=new Map();
  #prefix=crypto.randomUUID();
  #next=0;
  #closed=false;
  constructor(client,emit){this.#client=client;this.#emit=emit;}
  #id(){return this.#prefix+':'+(++this.#next);}
  #get(map,id){
    const entry=map.get(id);
    if(!entry)throw new DOMException('Unknown IndexedDB handle','InvalidStateError');
    return entry;
  }
  #transaction(transaction,finishUpgrade=null){
    const id=this.#id(),entry={transaction,finishUpgrade,finishing:false};
    this.#transactions.set(id,entry);
    transaction.done.then(()=>this.#transactions.delete(id),()=>this.#transactions.delete(id));
    return id;
  }
  async handle(message){
    if(this.#closed)throw new DOMException('IndexedDB endpoint closed','InvalidStateError');
    if(!message||typeof message!=='object')throw new TypeError('Invalid IndexedDB message');
    const {action}=message;
    if(action==='databases')return this.#client.databases();
    if(action==='open'){
      if(typeof message.name!=='string')throw new TypeError('Expected database name');
      const id=this.#id();let upgradeId;
      try{
        const connection=await this.#client.open(message.name,{
          version:message.version,
          notify:event=>this.#emit({...event,connection:id,request:message.request}),
          blocked:event=>this.#emit({type:'blocked',request:message.request,...event}),
          upgrade:async({oldVersion,newVersion,transaction,connection})=>{
            this.#connections.set(id,connection);
            let finish;const ready=new Promise(resolve=>{finish=resolve;});
            upgradeId=this.#transaction(transaction,finish);
            await this.#emit({type:'upgradeneeded',request:message.request,connection:id,transaction:upgradeId,oldVersion,newVersion,schema:connection.schema()});
            await ready;
          },
        });
        if(this.#closed){connection.close();throw new DOMException('Endpoint closed','AbortError');}
        this.#connections.set(id,connection);
        return {connection:id,version:connection.version,schema:connection.schema()};
      }catch(error){
        this.#connections.delete(id);if(upgradeId)this.#transactions.delete(upgradeId);throw error;
      }
    }
    if(action==='delete'){
      if(typeof message.name!=='string')throw new TypeError('Expected database name');
      return {oldVersion:await this.#client.delete(message.name,{blocked:event=>this.#emit({type:'blocked',request:message.request,...event})})};
    }
    if(action==='close'){
      const connection=this.#get(this.#connections,message.connection);
      this.#connections.delete(message.connection);connection.close();return null;
    }
    if(action==='transaction'){
      if(!Array.isArray(message.scope)||!message.scope.every(id=>Number.isSafeInteger(id)&&id>0))throw new TypeError('Invalid transaction scope');
      const connection=this.#get(this.#connections,message.connection);
      const transaction=connection.transaction(message.scope,message.mode);
      return {transaction:this.#transaction(transaction)};
    }
    if(['request','putValues','commit','abort'].includes(action)){
      const entry=this.#get(this.#transactions,message.transaction);
      if(entry.finishing)throw new DOMException('Transaction is finishing','TransactionInactiveError');
      if(action==='putValues'){
        const {writes}=message;
        validateWrites(writes);
        // Preserve operation authorization, index checks and the savepoint
        // for each write. Stop before later writes on a recoverable error.
        const rows=[];
        for(const args of writes){
          try{rows.push(await entry.transaction.request('putValue',...args))}
          catch(error){return {rows,error:wireError(error)}}
        }
        return {rows};
      }
      if(action==='request'){
        if(typeof message.operation!=='string'||!Array.isArray(message.args))throw new TypeError('Invalid storage request');
        return entry.transaction.request(message.operation,...message.args);
      }
      entry.finishing=true;
      if(action==='abort'){
        entry.transaction.abort();entry.finishUpgrade?.();return null;
      }
      if(entry.finishUpgrade){entry.finishUpgrade();await entry.transaction.done;return null;}
      await entry.transaction.commit();return null;
    }
    throw new TypeError('Unknown IndexedDB action');
  }
  close(){
    if(this.#closed)return;this.#closed=true;
    this.#client.close();
    for(const entry of this.#transactions.values())entry.finishUpgrade?.();
    this.#transactions.clear();this.#connections.clear();
  }
}
