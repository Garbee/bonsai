// Shared data lives separately from bookmarks and legacy private messages.
function openTreeDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("bonsai", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("trees", { keyPath: ["id", "number"] });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Tree database is blocked"));
  });
}

function loadSnapshots(db, id) {
  return new Promise((resolve, reject) => {
    const store = db.transaction("trees").objectStore("trees");
    const request = store.getAll(id && IDBKeyRange.bound([id, 1], [id, 0xffffffff]));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveSnapshots(db, trees) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("trees", "readwrite");
    const store = tx.objectStore("trees");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    for (const tree of trees) {
      // Messages are append-only. A delayed POST or another tab can deliver
      // an earlier snapshot after a newer one has already been saved.
      const request = store.get([tree.id, tree.number]);
      request.onsuccess = () => {
        if (!request.result || request.result.messages.length <= tree.messages.length) {
          store.put(tree);
        }
      };
    }
  });
}

// Only public rendering data crosses into the local database. Message array
// order is the server's flower order, including on a completed tree.
function publicTree(id, tree) {
  const { number, seed, title, limit, background, holder, writable, messages } = tree;
  if (tree.id !== id || !Number.isSafeInteger(number) || number < 1 ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
      typeof title !== "string" || typeof background !== "string" || typeof holder !== "string" ||
      !Number.isInteger(limit) || limit < 1 || limit > 25 ||
      !Array.isArray(messages) || messages.length > limit ||
      !messages.every(m => typeof m.text === "string" && typeof m.sender === "string")) {
    throw new Error("Invalid tree snapshot");
  }
  return {
    id, number, seed, title, limit, background, holder, writable: writable === true,
    messages: messages.map(({ text, sender }) => ({ text, sender })),
  };
}

// A POST can arrive on a successor before its predecessor finishes syncing.
// Resume at the first gap, or recheck the most recent tree for new flowers.
function syncStart(saved) {
  let first = 1;
  while (saved.has(first) && saved.has(first + 1)) {
    const tree = saved.get(first);
    if (tree.messages.length < tree.limit) break;
    first++;
  }
  return first;
}

function pause(seconds) {
  return new Promise(resolve => setTimeout(resolve, seconds * 1000));
}

async function watchTrees(id, first, signal, receive, unavailable) {
  let tag;
  while (!signal.aborted) {
    let trees;
    try {
      const response = await fetch(`/api/trees/${id}/sync/${first}`, {
        headers: tag ? { "If-None-Match": tag } : {},
        signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
      });
      if (signal.aborted) return;
      if (response.status === 304) continue;
      // Too many readers are waiting for news at once. The server found
      // nothing new for this one, so check again later.
      if (response.status === 429 && tag) {
        await pause(Number(response.headers.get("Retry-After")) || 10);
        continue;
      }
      if (response.status === 404) return unavailable(true);
      if (!response.ok) throw new Error("Sync failed");
      trees = (await response.json()).map(tree => publicTree(id, tree));
      if (!trees.length || trees.some((tree, i) => tree.number !== first + i)) {
        throw new Error("Unexpected tree numbers");
      }
      // Follow rollovers without moving the reader off the selected tree.
      // A tag is valid only for the same page of the same link.
      tag = trees.length === 1 ? response.headers.get("ETag") : null;
      first = trees.at(-1).number;
    } catch {
      if (signal.aborted) return;
      unavailable(false);
      tag = null;
      await pause(5);
      continue;
    }
    if (signal.aborted) return;
    receive(trees);
    // Avoid a tight loop if an intermediary strips conditional headers.
    if (trees.length === 1 && !tag) await pause(5);
  }
}
