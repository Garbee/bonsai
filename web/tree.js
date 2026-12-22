const get = id => document.getElementById(id);
const warnStorage = () => { get("storage-warning").hidden = false; };
const localPreview = location.protocol === "file:";
const garden = loadGarden(warnStorage, localPreview);
const renderTree = createTreeView(
  document.querySelector("main .bonsai"), get("flowers"), get("view-3d"), get("rotation"),
);
const plant = get("plant");
const plantForm = plant.querySelector("form");
const compose = get("compose");
const collection = get("collection");
const created = get("created");
const messageForm = compose.querySelector("form");
const { message, accessKey } = messageForm.elements;

function nameOf(tree) {
  const name = tree.number === 1 ? tree.title : `${tree.title} · ${tree.number}`;
  return localPreview || tree.id ? name : `${name} · Private copy`;
}

function treeHint(tree) {
  if (!localPreview && !tree.id) return "Only this browser can see these earlier messages.";
  if (!localPreview && !tree.writable) return "This tree is read-only.";
  if (tree.messages.length === tree.limit) return "This tree is full. Select a flower to read its message.";
  if (tree.messages.length) return "Select a flower to read its message.";
  return localPreview ? "Each message adds a flower to this tree." : "You need an access key to add a flower.";
}

function showTree(tree) {
  if (tree.id) rememberTree(garden, tree);
  saveGarden(garden, warnStorage);
  if (!localPreview) {
    const number = tree.number > 1 ? `&number=${tree.number}` : "";
    history.replaceState(null, "", tree.id ? `/?tree=${tree.id}${number}` : "/");
  }
  const count = tree.messages.length;
  const full = count === tree.limit;
  document.title = `${nameOf(tree)} · Bonsai`;
  get("title").textContent = nameOf(tree);
  get("my-trees").hidden = false;
  document.querySelector(".progress").hidden = false;
  get("count").textContent = `${count} of ${tree.limit} ${tree.limit === 1 ? "flower" : "flowers"}`;
  get("previous").hidden = !tree.id || tree.number === 1;
  get("write").hidden = full || (!localPreview && !tree.writable);
  get("next").hidden = !full || (!tree.id && tree.next === undefined);
  get("hint").textContent = treeHint(tree);
  get("flowers").replaceChildren(...tree.messages.map(flower));
  get("landscape").dataset.background = tree.background ?? "valley";
  renderTree(tree.seed, tree.holder);
}

async function openShared(id, number = 1) {
  const controls = ["my-trees", "write", "previous", "next"].map(get);
  for (const button of controls) button.disabled = true;
  try {
    if (!/^[0-9a-f]{32}$/.test(id) || !Number.isSafeInteger(number) || number < 1) {
      throw new Error("Invalid tree link");
    }
    const response = await fetch(`/api/trees/${id}/${number}`);
    if (!response.ok) throw new Error("Tree not found");
    showTree(await response.json());
  } catch {
    get("hint").textContent = "Couldn’t open this tree. Check the link and try again.";
  } finally {
    for (const button of controls) button.disabled = false;
  }
}

function visit(index) {
  const tree = garden.trees[index];
  if (tree.id) return openShared(tree.id, tree.number);
  garden.current = index;
  showTree(tree);
}

function flower({ text, sender }, index) {
  const button = document.createElement("button");
  button.className = "flower";
  button.setAttribute("aria-label", `Read message ${index + 1} from ${sender}`);
  button.setAttribute("aria-haspopup", "dialog");
  button.onclick = () => {
    get("read-title").textContent = `From ${sender}`;
    get("message").textContent = text;
    get("read").showModal();
  };
  return button;
}

for (const close of document.querySelectorAll(".close")) {
  close.onclick = () => close.closest("dialog").close();
}

// Keep a pending submission attached to its dialog and the selected tree.
function setSending(dialog, sending) {
  for (const field of dialog.querySelectorAll("button, textarea, input")) field.disabled = sending;
  dialog.oncancel = sending ? event => event.preventDefault() : null;
}

get("my-trees").onclick = () => {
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
    if (response.status !== 201) throw new Error("Tree creation failed");
    const { accessKey } = await response.json();
    get("public-link").textContent = new URL(response.headers.get("Location"), location.origin).href;
    get("private-key").textContent = accessKey;
    plant.close();
    created.showModal();
  } catch {
    get("plant-error").hidden = false;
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

get("write").onclick = () => compose.showModal();
message.oninput = () => message.setCustomValidity(message.value.trim() ? "" : "Enter a message.");
compose.onclose = () => {
  messageForm.reset();
  message.setCustomValidity("");
  get("message-error").hidden = true;
};

async function submitSharedMessage(id, text, sender) {
  const error = get("message-error");
  error.hidden = true;
  setSending(compose, true);
  try {
    const response = await fetch(`/api/trees/${id}/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessKey.value.trim()}` },
      body: JSON.stringify({ text, sender }),
    });
    if (response.status === 201) return await response.json();
    if (response.status === 403) {
      error.textContent = "That access key didn’t work. Check the key for this tree and try again.";
      accessKey.value = "";
    } else {
      error.textContent = "Couldn’t add this message. Please try again.";
    }
  } catch {
    error.textContent = "Couldn’t confirm your message. Check the tree before trying again.";
  } finally {
    setSending(compose, false);
  }
  error.hidden = false;
  if (!accessKey.value) accessKey.focus();
}

messageForm.onsubmit = async event => {
  event.preventDefault();
  const tree = garden.trees[garden.current];
  const sender = messageForm.elements.sender.value.trim();
  const text = message.value.trim();
  if (localPreview) {
    addLocalMessage(garden, { text, sender: sender || "Anonymous" });
    showTree(tree);
  } else {
    const updated = await submitSharedMessage(tree.id, text, sender);
    if (!updated) return;
    showTree(updated);
  }
  compose.close();
  get("flowers").lastElementChild.classList.add("bloom");
  if (!get("next").hidden) get("next").focus();
};

get("previous").onclick = () => {
  const tree = garden.trees[garden.current];
  openShared(tree.id, tree.number - 1);
};

get("next").onclick = async () => {
  const tree = garden.trees[garden.current];
  if (tree.id) await openShared(tree.id, tree.number + 1);
  else visit(tree.next);
  get("write").focus();
};

async function start() {
  if (localPreview) {
    get("key-label").hidden = accessKey.disabled = true;
    get("visibility").textContent = "Saved in this browser only.";
    collection.querySelector(".note").textContent = "This list and your messages are saved in this browser.";
    get("storage-warning").textContent = "Storage unavailable. Changes will be lost on reload.";
    return visit(garden.current);
  }

  const params = new URLSearchParams(location.search);
  get("my-trees").hidden = !garden.trees.length;
  try {
    const response = await fetch("/api/config");
    if (response.ok && (await response.json()).allowPublicTreeCreation === true) {
      get("new-tree").hidden = false;
    }
  } catch {
    // A missing configuration never grants creation access.
  }
  if (params.has("tree")) return openShared(params.get("tree"), Number(params.get("number") ?? 1));
  if (garden.trees.length) return visit(garden.current);

  renderTree(42);
  get("hint").textContent = get("new-tree").hidden
    ? "Open a tree link to read messages."
    : "Choose New tree to get started.";
}

start();
