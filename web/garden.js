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

function rememberTree(garden, { id, title, limit, number, messages }) {
  const index = garden.trees.findIndex(tree => tree.id === id && tree.number === number);
  garden.current = index === -1 ? garden.trees.length : index;
  garden.trees[garden.current] = { id, title, limit, number, count: messages.length };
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
