import type { Take } from "./studio-quest-progress";

function openTakes() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("studio-private-takes", 1);
    open.onupgradeneeded = () => {
      const store = open.result.createObjectStore("takes", { keyPath: ["scope", "id"] });
      store.createIndex("scope", "scope");
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
}

// Let the browser commit the file and progress together. Never award a take on a failed write.
type TakeEdit = { add: Take } | { remove: string } | { attach: string; clip: File };
export async function privateTakes(scope: string, edit?: TakeEdit) {
  const db = await openTakes();
  try {
    return await new Promise<Take[]>((resolve, reject) => {
      const tx = db.transaction("takes", edit ? "readwrite" : "readonly");
      const store = tx.objectStore("takes");
      tx.onabort = () => reject(tx.error);
      if (edit && "add" in edit) store.add({ ...edit.add, scope });
      if (edit && "remove" in edit) store.delete([scope, edit.remove]);
      let list: IDBRequest<Take[]>;
      const refresh = () => {
        list = store.index("scope").getAll(scope);
      };
      if (edit && "attach" in edit) {
        // Read and update in one transaction so a second tab cannot overwrite
        // a newly attached file or bring back a deleted take.
        const lookup = store.get([scope, edit.attach]);
        lookup.onsuccess = () => {
          const row: Take | undefined = lookup.result;
          if (!row || row.clip) {
            reject(new Error("This take changed. Reopen the mission to see the latest copy."));
            tx.abort();
            return;
          }
          store.put({ ...row, clip: edit.clip });
          refresh();
        };
      } else refresh();
      tx.oncomplete = () => resolve(list.result.sort((a, b) => b.loggedAt - a.loggedAt));
    });
  } finally {
    db.close();
  }
}
