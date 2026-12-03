// Loaded only on the first IndexedDB message, outside the renderer sandbox.
// Shared by renderer hosts so same-origin tabs coordinate versions correctly.
import {IDBStorageService} from './storage-service.js';
import {IDBHostChannel} from './channel.js';
const service=new IDBStorageService();
export function browserIDBChannel({origin,send}){return new IDBHostChannel({service,origin,send});}
