import type { StudyNoteFile } from '@/services/customizePreferencesService';

type LocalNote = {id:string; owner:string; file:File; subject:string};
export function noteStore(owner:string,change?:{id:string;file?:File;subject?:string}) {
  return new Promise<StudyNoteFile[]>((resolve,reject)=>{
    const open=indexedDB.open('boardly-private-notes',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('notes',{keyPath:['owner','id']}).createIndex('owner','owner');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      try {
        const tx=db.transaction('notes',change?'readwrite':'readonly');
        tx.onabort=()=>reject(tx.error);
        const store=tx.objectStore('notes');
        if(change?.file) store.put({...change,owner});
        else if(change) store.delete([owner,change.id]);
        const list=store.index('owner').getAll(owner);
        tx.oncomplete=()=>resolve((list.result as LocalNote[]).map(({id,file,subject})=>({
          id,name:file.name,subject,mimeType:file.type,sizeBytes:file.size,source:'upload' as const,
          url:URL.createObjectURL(file),useInAiMentors:false,uploadedAt:new Date(file.lastModified).toISOString()
        })));
      } catch(error){reject(error)} finally{db.close()}
    };
  });
}
