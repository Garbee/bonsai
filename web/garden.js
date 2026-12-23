const storageKey = "bonsai.garden.v1";

function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

function newTree(title, limit, number = 1) {
  return { title, limit, number, seed: newSeed(), messages: [] };
}

function saveGarden(garden, onError) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(garden));
  } catch {
    onError();
  }
}

function loadGarden(onError, localPreview = false) {
  const empty = () => ({ trees: localPreview ? [newTree("Gratitude Tree", 25)] : [], current: 0 });
  let garden;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) garden = JSON.parse(saved);
  } catch {
    onError();
    return empty();
  }
  if (!garden && !localPreview) return empty();
  let changed = !garden;
  garden ??= empty();
  garden.trees.forEach((tree, index) => {
    // Older versions kept messages on the public link's local copy. Preserve
    // those trees and their rollover indices without ever uploading a draft.
    if (tree.id && tree.messages && !localPreview) {
      const bookmark = { id: tree.id, title: tree.title, limit: tree.limit, number: 1 };
      if (tree.messages.length) {
        delete tree.id;
        garden.trees.push(bookmark);
      } else {
        garden.trees[index] = bookmark;
      }
      changed = true;
    }
    if (!tree.id && tree.seed == null) {
      tree.seed = newSeed();
      changed = true;
    }
  });
  if (changed) saveGarden(garden, onError);
  return garden;
}

function bookmark({ id, title, limit, number, messages }) {
  return { id, title, limit, number, count: messages.length };
}

function rememberTree(garden, tree) {
  const index = garden.trees.findIndex(t => t.id === tree.id && t.number === tree.number);
  garden.current = index === -1 ? garden.trees.length : index;
  garden.trees[garden.current] = bookmark(tree);
}

// Include rollovers and trees synced in other tabs without changing the
// current selection or the indices that link older private copies.
function includeSavedTrees(garden, snapshots) {
  const key = tree => tree.id + "/" + tree.number;
  const indices = new Map(garden.trees.map((tree, i) => [key(tree), i]));
  for (const tree of snapshots) {
    const index = indices.get(key(tree)) ?? garden.trees.length;
    garden.trees[index] = bookmark(tree);
  }
}

function addLocalMessage(garden, message) {
  const tree = garden.trees[garden.current];
  tree.messages.push(message);
  if (tree.messages.length === tree.limit) {
    // Keep the completed tree visible so the last flower can be read.
    tree.next = garden.trees.length;
    garden.trees.push(newTree(tree.title, tree.limit, tree.number + 1));
  }
}

// Numbered trees share a posting destination. A draft follows the link even
// if its last spot fills while someone is writing. Never store the access key.
const drafts = new Map();
function draftKey(tree) {
  return `bonsai.draft.${tree.id ?? tree.seed}`;
}

function loadDraft(tree) {
  const key = draftKey(tree);
  if (drafts.has(key)) return drafts.get(key);
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function saveDraft(tree, text, sender, haiku = false) {
  const draft = text || sender ? { text, sender } : null;
  if (draft && haiku) draft.haiku = true;
  const sent = loadDraft(tree)?.sent;
  if (draft && sent) draft.sent = sent;
  storeDraft(tree, draft);
}

function storeDraft(tree, draft) {
  const key = draftKey(tree);
  drafts.set(key, draft);
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // If storage is unavailable the draft still survives closing the dialog.
  }
}

// Send a message under the same key until the server confirms it, even after a
// reload. The server then adds one flower however many attempts get through.
// A changed message is a new one.
function submissionKey(tree, text, sender) {
  const draft = loadDraft(tree) ?? { text, sender };
  if (draft.sent?.text !== text || draft.sent.sender !== sender) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const key = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    draft.sent = { key, text, sender };
    storeDraft(tree, draft);
  }
  return draft.sent.key;
}
