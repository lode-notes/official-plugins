const ImageSearchCache = (() => {
  async function open() {
    const request = indexedDB.open('lode-images-search', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('images', { keyPath: ['project', 'path'] }).createIndex('project', 'project');
    };
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function transact(mode, operation) {
    const db = await open();
    try {
      const transaction = db.transaction('images', mode);
      return await new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve(request?.result);
        transaction.onabort = () => reject(transaction.error);
        const request = operation(transaction.objectStore('images'));
      });
    } finally {
      db.close();
    }
  }

  return {
    list: (project) => transact('readonly', (store) => store.index('project').getAll(project)),
    put: (row) => transact('readwrite', (store) => store.put(row)),
    remove: (project, paths) => transact('readwrite', (store) => {
      for (const path of paths) store.delete([project, path]);
    }),
  };
})();
