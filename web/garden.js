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

function loadGarden(onError) {
  let garden;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) garden = JSON.parse(saved);
  } catch {
    onError();
    return { trees: [newTree("Gratitude Tree", 25)], current: 0 };
  }
  if (garden && garden.trees.every(tree => tree.seed != null)) return garden;

  // Persist the first seed immediately, including when upgrading older trees.
  garden ??= { trees: [newTree("Gratitude Tree", 25)], current: 0 };
  for (const tree of garden.trees) tree.seed ??= newSeed();
  saveGarden(garden, onError);
  return garden;
}

function addMessage(garden, message) {
  const tree = garden.trees[garden.current];
  tree.messages.push(message);
  if (tree.messages.length === tree.limit) {
    // Keep the completed tree visible so the last flower can be read.
    tree.next = garden.trees.length;
    garden.trees.push(newTree(tree.title, tree.limit, tree.number + 1));
  }
}
