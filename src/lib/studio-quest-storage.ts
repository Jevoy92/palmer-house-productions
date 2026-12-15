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
export async function privateTakes(scope: string, edit?: { add: Take } | { remove: string }) {
  const db = await openTakes();
  try {
    return await new Promise<Take[]>((resolve, reject) => {
      const tx = db.transaction("takes", edit ? "readwrite" : "readonly");
      const store = tx.objectStore("takes");
      tx.onabort = () => reject(tx.error);
      if (edit && "add" in edit) store.add({ ...edit.add, scope });
      if (edit && "remove" in edit) store.delete([scope, edit.remove]);
      const list = store.index("scope").getAll(scope);
      tx.oncomplete = () =>
        resolve((list.result as Take[]).sort((a, b) => b.loggedAt - a.loggedAt));
    });
  } finally {
    db.close();
  }
}
