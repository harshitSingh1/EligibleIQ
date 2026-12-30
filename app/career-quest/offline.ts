export type Snapshot={version:string;data:string;pending:boolean;stamp:string}
export function record(version:string,data:string,pending:boolean):Snapshot{
 return {version,data,pending,stamp:crypto.randomUUID()}
}
export async function journal(owner:string,update?:{expected?:string;next?:Snapshot}){
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const open=indexedDB.open('eligibleiq-quest',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('progress')
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>resolve(open.result)
 })
 try {
  return await new Promise<Snapshot|undefined>((resolve,reject)=>{
   const tx=db.transaction('progress',update?'readwrite':'readonly')
   const store=tx.objectStore('progress'),read=store.get(owner)
   let value:Snapshot|undefined
   read.onsuccess=()=>{
    value=read.result
    if(!update)return
    if(value?.stamp!==update.expected){reject(Error('409'));tx.abort();return}
    value=update.next
    if(value)store.put(value,owner)
    else store.delete(owner)
   }
   tx.oncomplete=()=>resolve(value)
   tx.onabort=()=>reject(tx.error||Error('Local storage unavailable'))
  })
 }finally{db.close()}
}
