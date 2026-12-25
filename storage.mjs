import {initialState} from './model.mjs';
let opening;
function database(){
  if(!opening)opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open('ruokahuolto-phone',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('records');
    req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
    req.onerror=()=>{opening=null;reject(req.error);};
  });
  return opening;
}
export async function read(key){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('records','readonly').objectStore('records').get(key);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
export async function write(key,value){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readwrite');tx.objectStore('records').put(value,key);
    tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(tx.error);
  });
}
export async function change(mutator){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('records','readwrite'), store=tx.objectStore('records'), req=store.get('state');
    let result, failure;
    req.onsuccess=()=>{try{result=req.result??initialState();mutator(result);store.put(result,'state');}
      catch(e){failure=e;tx.abort();}};
    tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(failure||tx.error);
  });
}
