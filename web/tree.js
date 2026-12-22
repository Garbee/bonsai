const get = id => document.getElementById(id);
const warnStorage = () => { get("storage-warning").hidden = false; };
const localPreview = location.protocol === "file:";
const garden = loadGarden(warnStorage, localPreview);
const canvas = document.querySelector(".bonsai");
let drawing;
const plant = get("plant");
const compose = get("compose");
const collection = get("collection");

function nameOf(tree) {
  return tree.number === 1 ? tree.title : `${tree.title} · ${tree.number}`;
}

function showTree(index) {
  garden.current = index;
  const tree = garden.trees[index];
  if (!localPreview) history.replaceState(null, "", tree.id ? `/?tree=${tree.id}` : "/");
  if (drawing?.seed !== tree.seed) {
    drawing = generateBonsai(tree.seed);
    drawBonsai(canvas, drawing);
  }
  const count = tree.messages.length;
  const full = count === tree.limit;
  document.title = `${nameOf(tree)} · Bonsai`;
  get("title").textContent = nameOf(tree);
  get("my-trees").hidden = false;
  document.querySelector(".progress").hidden = false;
  get("count").textContent = `${count} of ${tree.limit} ${tree.limit === 1 ? "flower" : "flowers"}`;
  get("write").hidden = full;
  get("next").hidden = !full;
  get("hint").textContent = full ? "This tree is full. Select a flower to read its message."
    : count ? "Select a flower to read its message."
    : "Each message adds a flower to this tree.";
  get("flowers").replaceChildren(...tree.messages.map(flower));
}

function flower({ text, sender }, index) {
  const { x, y } = drawing.flowers[index];
  const button = document.createElement("button");
  button.className = "flower";
  button.style.left = x / 1000 * 100 + "%";
  button.style.top = y / 800 * 100 + "%";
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

get("my-trees").onclick = () => {
  const list = get("trees");
  list.replaceChildren();
  garden.trees.forEach((tree, index) => {
    const button = document.createElement("button");
    button.textContent = nameOf(tree);
    const count = document.createElement("span");
    count.textContent = `${tree.messages.length} / ${tree.limit}`;
    button.append(count);
    if (index === garden.current) button.setAttribute("aria-current", "true");
    button.onclick = () => {
      collection.close();
      showTree(index);
      saveGarden(garden, warnStorage);
    };
    list.prepend(button);
  });
  collection.showModal();
};

get("new-tree").onclick = () => {
  get("plant-error").hidden = true;
  plant.showModal();
};
plant.querySelector("form").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const { title, limit } = form.elements;
  const submit = form.querySelector("button");
  submit.disabled = true;
  try {
    const response = await fetch("/api/trees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.value.trim(), limit: limit.valueAsNumber }),
    });
    if (response.status !== 201) throw new Error("Tree creation failed");
    location.assign(response.headers.get("Location"));
  } catch {
    get("plant-error").hidden = false;
    submit.disabled = false;
  }
};

get("write").onclick = () => compose.showModal();
const message = compose.querySelector("textarea");
message.oninput = () => message.setCustomValidity(message.value.trim() ? "" : "Enter a message.");
compose.querySelector("form").onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  const tree = garden.trees[garden.current];
  const sender = form.elements.sender.value.trim() || "Anonymous";
  addMessage(garden, { text: message.value.trim(), sender });
  compose.close();
  form.reset();
  saveGarden(garden, warnStorage);
  showTree(garden.current);
  get("flowers").lastElementChild.classList.add("bloom");
  if (tree.next !== undefined) get("next").focus();
};

get("next").onclick = () => {
  showTree(garden.trees[garden.current].next);
  saveGarden(garden, warnStorage);
  get("write").focus();
};

async function start() {
  if (localPreview) return showTree(garden.current);

  const id = new URLSearchParams(location.search).get("tree");
  get("my-trees").hidden = !garden.trees.length;
  try {
    const response = await fetch("/api/config");
    if (response.ok && (await response.json()).allowPublicTreeCreation === true) {
      get("new-tree").hidden = false;
    }
  } catch {
    // A missing configuration never grants creation access.
  }
  if (id !== null) {
    try {
      const response = await fetch(`/api/trees/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error("Tree not found");
      openTree(garden, await response.json());
      saveGarden(garden, warnStorage);
    } catch {
      get("hint").textContent = "Couldn’t open this tree. Check the link and try again.";
      return;
    }
  }
  if (garden.trees.length) return showTree(garden.current);

  drawBonsai(canvas, generateBonsai(42));
  get("hint").textContent = get("new-tree").hidden
    ? "Open a tree link to leave a message."
    : "Choose New tree to get started.";
}

start();
