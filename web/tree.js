const get = id => document.getElementById(id);
const warnStorage = () => { get("storage-warning").hidden = false; };
const localPreview = location.protocol === "file:";
const params = new URLSearchParams(location.search);
const garden = loadGarden(warnStorage, localPreview);
const database = !localPreview && openTreeDatabase().catch(warnStorage);
let shared, currentTree;
const view = createTreeView(
  document.querySelector("main .bonsai"), get("flowers"), get("view-3d"), get("rotation"),
  get("leaves"), params.get("view"), updateUrl,
  navigator.gpu && createWorld(get("world"), get("landscape")),
);
const reader = createReader(view);
const plant = get("plant");
const plantForm = plant.querySelector("form");
const compose = get("compose");
const collection = get("collection");
const created = get("created");
const fontDialog = get("fonts");
const messageForm = compose.querySelector("form");
const { message, accessKey } = messageForm.elements;
const haiku = get("haiku");
const haikuCounts = get("haiku-counts");
const messagePlaceholder = message.placeholder;

function linkWithView(path) {
  const url = new URL(path, location.origin);
  if (view.threeD) url.searchParams.set("view", "3d");
  else url.searchParams.delete("view");
  return url.href;
}

function updateUrl(path = location.href) {
  if (!localPreview) history.replaceState(null, "", linkWithView(path));
}

function showLandscape(background) {
  get("landscape").dataset.background = background ?? "valley";
  get("landscape").hidden = false;
}

function nameOf(tree) {
  const name = tree.number === 1 ? tree.title : `${tree.title} · ${tree.number}`;
  return localPreview || tree.id ? name : `${name} · Private copy`;
}

function treeHint(tree) {
  if (!localPreview && !tree.id) return "Only this browser can see these earlier messages.";
  if (tree.id && !localPreview && !shared.connected) return "Showing a saved tree. Connect for updates.";
  if (!localPreview && !tree.writable) return "This tree is read-only.";
  if (tree.messages.length === tree.limit) return "";
  if (!localPreview) return "You’ll need an access key to add a flower.";
  return "Each message adds a flower to this tree.";
}

function updateActions(tree) {
  const full = tree.messages.length === tree.limit;
  const writing = document.activeElement === get("write");
  get("previous").hidden = !tree.id || tree.number === 1;
  get("write").hidden = full || (!localPreview && (!shared?.connected || !tree.writable));
  get("next").hidden = !full || (!tree.id && tree.next === undefined);
  get("complete").hidden = get("keepsake").hidden = !full;
  const read = get("read-all");
  read.hidden = !tree.messages.length;
  read.classList.toggle("primary", get("write").hidden);
  read.classList.toggle("outline", !get("write").hidden);
  read.querySelector("span").textContent = full ? "Read all messages" : "Read messages";
  if (writing && get("write").hidden && !read.hidden) read.focus();
  get("hint").textContent = treeHint(tree);
}

function showTree(tree, posted) {
  const same = tree.id ? tree.id === currentTree?.id && tree.number === currentTree.number : tree === currentTree;
  if (!same) {
    reader.reset();
    get("download-error").hidden = true;
  }
  currentTree = tree;
  if (tree.id) rememberTree(garden, tree);
  saveGarden(garden, warnStorage);
  const number = tree.number > 1 ? `&number=${tree.number}` : "";
  updateUrl(tree.id ? `/?tree=${tree.id}${number}` : "/");
  const count = tree.messages.length;
  document.title = `${nameOf(tree)} · Bonsai`;
  get("title").textContent = nameOf(tree);
  get("my-trees").hidden = false;
  document.querySelector(".progress").hidden = false;
  get("count").textContent = `${count} of ${tree.limit} ${tree.limit === 1 ? "flower" : "flowers"}`;
  updateActions(tree);
  showLandscape(tree.background);
  reader.show(tree, posted);
}

function stopWatching() {
  shared?.controller?.abort();
  shared = null;
}

function receiveTrees(trees, posted = false) {
  if (posted) shared.number = trees[0].number;
  const { db, saved, number } = shared;
  const previous = saved.get(number);
  for (const tree of trees) {
    if (!saved.has(tree.number) || saved.get(tree.number).messages.length <= tree.messages.length) {
      saved.set(tree.number, tree);
    }
  }
  if (db) saveSnapshots(db, trees).catch(warnStorage);
  const selected = saved.get(number);
  const reconnected = !shared.connected;
  shared.connected = true;
  if (selected) {
    if (posted || selected !== previous) showTree(selected, posted ? trees[0].messages.length - 1 : undefined);
    else if (reconnected) updateActions(selected);
  } else if (trees.at(-1).messages.length < trees.at(-1).limit) {
    disconnected(true);
  }
}

function disconnected(missing) {
  shared.connected = false;
  const tree = shared.saved.get(shared.number);
  if (tree) updateActions(tree);
  else get("hint").textContent = missing
    ? "Couldn’t open this tree. Check the link and try again."
    : "This tree isn’t saved here yet. Connect to open it.";
}

function connect() {
  shared.controller?.abort();
  shared.controller = new AbortController();
  if (!navigator.onLine) return disconnected(false);
  watchTrees(shared.id, syncStart(shared.saved), shared.controller.signal, receiveTrees, disconnected);
}

async function openShared(id, number = 1) {
  if (!/^[0-9a-f]{32}$/.test(id) || !Number.isInteger(number) || number < 1 || number > 0xffffffff) {
    get("hint").textContent = "Couldn’t open this tree. Check the link and try again.";
    return;
  }
  if (shared?.id === id && shared.saved.has(number)) {
    shared.number = number;
    return showTree(shared.saved.get(number));
  }

  stopWatching();
  const saved = new Map();
  const link = { id, number, saved, connected: false };
  shared = link;
  reader.reset();
  currentTree = null;
  for (const name of ["write", "previous", "next", "read-all", "keepsake", "complete", "download-error"]) {
    get(name).hidden = true;
  }
  get("hint").textContent = "Opening tree…";
  const db = await database;
  if (db) {
    const trees = await loadSnapshots(db, id).catch(warnStorage);
    for (const tree of trees ?? []) saved.set(tree.number, tree);
  }
  if (shared !== link) return;
  link.db = db;
  if (saved.has(number)) showTree(saved.get(number));
  else {
    document.title = get("title").textContent = "Bonsai";
    document.querySelector(".progress").hidden = true;
    showLandscape();
    view.render(42);
  }
  connect();
}

function visit(index) {
  const tree = garden.trees[index];
  if (tree.id) return openShared(tree.id, tree.number);
  stopWatching();
  garden.current = index;
  showTree(tree);
}

get("keepsake").onclick = async () => {
  const tree = currentTree;
  get("keepsake").disabled = true;
  get("download-error").hidden = true;
  try {
    await downloadKeepsake(tree, nameOf(tree));
  } catch {
    if (tree === currentTree) get("download-error").hidden = false;
  } finally {
    get("keepsake").disabled = false;
  }
};

for (const close of document.querySelectorAll("dialog .close")) {
  close.onclick = () => close.closest("dialog").close();
}

get("choose-font").onclick = () => {
  fontDialog.querySelector(`[value="${currentFont()}"]`).checked = true;
  fontDialog.showModal();
};
fontDialog.oninput = event => chooseFont(event.target.value, warnStorage);

// Keep a pending submission attached to its dialog and the selected tree.
function setSending(dialog, sending) {
  for (const field of dialog.querySelectorAll("button, textarea, input")) field.disabled = sending;
  dialog.oncancel = sending ? event => event.preventDefault() : null;
}

async function refreshBookmarks() {
  const db = await database;
  if (db) {
    const snapshots = await loadSnapshots(db).catch(warnStorage);
    if (snapshots) includeSavedTrees(garden, snapshots);
  }
}

get("my-trees").onclick = async () => {
  await refreshBookmarks();
  const list = get("trees");
  list.replaceChildren();
  garden.trees.forEach((tree, index) => {
    const button = document.createElement("button");
    button.textContent = nameOf(tree);
    const count = document.createElement("span");
    count.textContent = `${tree.messages?.length ?? tree.count ?? "–"} / ${tree.limit}`;
    button.append(count);
    if (index === garden.current) button.setAttribute("aria-current", "true");
    button.onclick = () => {
      collection.close();
      visit(index);
    };
    list.prepend(button);
  });
  collection.showModal();
};

// Only build the sample and paint the holder thumbnails if the dialog is used.
let sample;
function previewTree() {
  const { title, background, holder } = plantForm.elements;
  const scene = plant.querySelector(".scene");
  if (!sample) {
    sample = generateBonsai(42);
    for (const layer of get("landscape").children) scene.append(layer.cloneNode(true));
    for (const option of holder) {
      const canvas = option.nextElementSibling;
      const ctx = canvas.getContext("2d");
      // Frame the pot around (500, 700) in the full tree drawing.
      const scale = canvas.width / 750;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(scale, scale);
      ctx.translate(-500, -700);
      ctx.lineJoin = "round";
      drawHolder(ctx, option.value, randomRange(42));
    }
  }
  get("preview-title").textContent = title.value.trim() || title.placeholder;
  scene.dataset.background = background.value;
  if (sample.holder !== holder.value) {
    sample.holder = holder.value;
    drawBonsai(plant.querySelector(".bonsai"), sample);
  }
}

get("new-tree").onclick = () => {
  get("plant-error").hidden = true;
  previewTree();
  plant.showModal();
};
plantForm.oninput = previewTree;
plantForm.onsubmit = async event => {
  event.preventDefault();
  const { title, limit, background, holder } = plantForm.elements;
  const error = get("plant-error");
  error.hidden = true;
  error.textContent = "Couldn’t create a tree. Try refreshing the page.";
  setSending(plant, true);
  try {
    const response = await fetch("/api/trees", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.value.trim(), limit: limit.valueAsNumber,
        background: background.value, holder: holder.value,
      }),
    });
    if (response.status === 429) {
      const minutes = Math.ceil(response.headers.get("Retry-After") / 60) || 5;
      error.textContent = `You can create one tree every 5 minutes. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
    }
    if (response.status !== 201) throw new Error("Tree creation failed");
    const { accessKey } = await response.json();
    get("public-link").textContent = linkWithView(response.headers.get("Location"));
    get("private-key").textContent = accessKey;
    plant.close();
    created.showModal();
  } catch {
    error.hidden = false;
  } finally {
    setSending(plant, false);
  }
};

for (const button of created.querySelectorAll("[data-copy]")) {
  button.onclick = async () => {
    const target = get(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(target.textContent);
      get("copy-status").textContent = target.id === "private-key" ? "Access key copied." : "Link copied.";
    } catch {
      window.getSelection().selectAllChildren(target);
      get("copy-status").textContent = "Text selected. Use your device’s Copy command.";
    }
  };
}

created.oncancel = event => event.preventDefault();
get("open-tree").onclick = () => {
  const link = get("public-link").textContent;
  get("private-key").textContent = "";
  created.close();
  location.assign(link);
};

const prompts = [
  "What’s something they did that stayed with you?",
  "When did they make a difficult day easier?",
  "What’s a small moment you’d love to relive together?",
  "What have you learned from them?",
];
let promptIndex = 0;
get("suggest").onclick = () => {
  get("prompt").textContent = prompts[promptIndex++ % prompts.length];
  get("suggest").textContent = "Another prompt";
};

function setHaiku(enabled) {
  haiku.setAttribute("aria-checked", String(enabled));
  haikuCounts.hidden = get("haiku-hint").hidden = !enabled;
  if (!enabled) haikuCounts.replaceChildren();
  message.placeholder = enabled ? "Write your first line…" : messagePlaceholder;
  const description = localPreview ? "message-count" : "message-count key-hint";
  message.setAttribute("aria-describedby", enabled ? description + " haiku-hint" : description);
}

function updateDraft() {
  get("message-length").textContent = `${message.value.length} of ${message.maxLength}`;
  get("discard").hidden = !message.value && !messageForm.elements.sender.value;
  message.setCustomValidity(message.value && !message.value.trim() ? "Enter a message." : "");
  if (!haikuCounts.hidden) showHaikuCounts(message, haikuCounts);
}

function editDraft() {
  updateDraft();
  saveDraft(currentTree, message.value, messageForm.elements.sender.value, !haikuCounts.hidden);
}

get("write").onclick = () => {
  const draft = loadDraft(currentTree);
  message.value = draft?.text ?? "";
  messageForm.elements.sender.value = draft?.sender ?? "";
  setHaiku(draft?.haiku === true);
  updateDraft();
  compose.showModal();
};
message.oninput = messageForm.elements.sender.oninput = editDraft;
message.onscroll = () => { haikuCounts.scrollTop = message.scrollTop; };
haiku.onclick = () => {
  setHaiku(haikuCounts.hidden);
  editDraft();
  message.focus();
};
get("discard").onclick = () => {
  message.value = messageForm.elements.sender.value = "";
  editDraft();
  message.focus();
};
compose.onclose = () => {
  messageForm.reset();
  haikuCounts.replaceChildren();
  message.setCustomValidity("");
  get("prompt").textContent = "";
  get("suggest").textContent = "Give me a prompt";
  get("message-error").hidden = true;
};

async function submitSharedMessage(tree, text, sender) {
  const error = get("message-error");
  error.hidden = true;
  setSending(compose, true);
  try {
    const response = await fetch(`/api/trees/${tree.id}/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessKey.value.trim()}`,
        "Idempotency-Key": submissionKey(tree, text, sender),
      },
      body: JSON.stringify({ text, sender }),
    });
    if (response.status === 201) return publicTree(tree.id, await response.json());
    if (response.status === 403) {
      error.textContent = "That access key didn’t work. Check the key for this tree and try again.";
      accessKey.value = "";
    } else {
      error.textContent = "Couldn’t add this message. Please try again.";
    }
  } catch {
    error.textContent = "Couldn’t confirm your message. Try again. It won’t be added twice.";
  } finally {
    setSending(compose, false);
  }
  error.hidden = false;
  if (!accessKey.value) accessKey.focus();
}

messageForm.onsubmit = async event => {
  event.preventDefault();
  let tree = garden.trees[garden.current];
  const sender = messageForm.elements.sender.value.trim();
  const text = message.value.trim();
  if (localPreview) {
    addLocalMessage(garden, { text, sender: sender || "Anonymous" });
    showTree(tree, tree.messages.length - 1);
  } else {
    tree = await submitSharedMessage(tree, text, sender);
    if (!tree) return;
    receiveTrees([tree], true);
  }
  saveDraft(currentTree, "", "");
  compose.close();
  if (get("write").hidden) get("read-all").focus();
};

get("previous").onclick = () => {
  const tree = garden.trees[garden.current];
  openShared(tree.id, tree.number - 1);
};

get("next").onclick = async () => {
  const tree = garden.trees[garden.current];
  if (tree.id) await openShared(tree.id, tree.number + 1);
  else visit(tree.next);
  (get("write").hidden ? get("read-all") : get("write")).focus();
};

async function checkCreation() {
  let allowed = false;
  try {
    const response = await fetch("/api/config", { signal: AbortSignal.timeout(10000) });
    allowed = response.ok && (await response.json()).allowPublicTreeCreation === true;
  } catch {
    // A missing configuration never grants creation access.
  }
  get("new-tree").hidden = !allowed;
  if (!shared && !garden.trees.length && !new URLSearchParams(location.search).has("tree")) {
    get("hint").textContent = allowed
      ? "Choose New tree to get started."
      : "Open a tree link to read messages.";
  }
}

// An installed app opens on the last tree this browser showed. Apple's browsers
// give installed apps empty storage of their own, so leave the manifest out
// there. The app then opens at the address of the tree it was installed from.
function offerInstall() {
  if (navigator.vendor.startsWith("Apple")) return;
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = "manifest.webmanifest";
  document.head.append(link);
}

async function start() {
  if (localPreview) {
    get("key-hint").hidden = true;
    get("key-label").hidden = accessKey.disabled = true;
    get("visibility").textContent = "Saved in this browser only.";
    collection.querySelector(".note").textContent = "This list and your messages are saved in this browser.";
    get("storage-warning").textContent = "Storage unavailable. Changes will be lost on reload.";
    return visit(garden.current);
  }

  offerInstall();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(warnStorage);
  } else warnStorage();
  window.addEventListener("offline", () => {
    get("new-tree").hidden = true;
    if (shared?.controller) {
      shared.controller.abort();
      disconnected(false);
    }
  });
  window.addEventListener("online", () => {
    checkCreation();
    if (shared?.controller) connect();
  });

  if (!params.has("tree") && !garden.trees.length) await refreshBookmarks();
  if (navigator.onLine) checkCreation();
  get("my-trees").hidden = !garden.trees.length;
  if (params.has("tree")) return openShared(params.get("tree"), Number(params.get("number") ?? 1));
  if (garden.trees.length) return visit(garden.current);

  showLandscape();
  view.render(42);
  get("hint").textContent = "Open a tree link to read messages.";
}

start();
