function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function openStore() {
  const request = indexedDB.open('lode-browser-editor', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('project');
    request.result.createObjectStore('notes', { keyPath: 'path' });
  };
  const db = await result(request);
  db.onversionchange = () => db.close();

  function persist(store, value, key) {
    const transaction = db.transaction(store, 'readwrite', { durability: 'strict' });
    return new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore(store).put(value, key);
    });
  }

  return {
    project: () => result(db.transaction('project').objectStore('project').get('active')),
    notes: () => result(db.transaction('notes').objectStore('notes').getAll()),
    saveProject: (project) => persist('project', project, 'active'),
    saveNote: (note) => persist('notes', note),
  };
}
