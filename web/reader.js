// A visit starts when a numbered tree is displayed, not when sync downloads it.
function visitFlowers(tree, onError) {
  const fresh = new Set();
  const key = tree.id && `bonsai.seen.${tree.id}.${tree.number}`;
  let count = tree.messages.length;
  if (key) {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null && Number.isInteger(+saved) && +saved >= 0) count = +saved;
    } catch {
      onError();
    }
  }
  return {
    fresh,
    update(total, posted) {
      if (total > count) {
        for (let i = count; i < total; i++) fresh.add(i);
        count = total;
      }
      // A sync delivery can precede the response to our own POST.
      fresh.delete(posted);
      if (!key) return;
      try {
        const saved = localStorage.getItem(key);
        if (saved === null || !Number.isInteger(+saved) || +saved < count) {
          localStorage.setItem(key, String(count));
        }
      } catch {
        onError();
      }
    },
  };
}

function createReader(view) {
  const panel = get("read");
  const letter = panel.querySelector(".letter");
  const flowers = get("flowers");
  const recent = get("new-messages");
  const all = get("read-all");
  const back = get("back"), forward = get("forward");
  let messages, visit, origin, highlightTimer;
  let index = -1;

  function showOverflow() {
    const more = letter.scrollHeight - letter.clientHeight - letter.scrollTop > 1;
    letter.classList.toggle("more", more);
    letter.tabIndex = letter.scrollHeight > letter.clientHeight ? 0 : -1;
  }
  letter.onscroll = showOverflow;
  new ResizeObserver(showOverflow).observe(letter);

  function updateControls() {
    const count = visit.fresh.size;
    recent.hidden = !count;
    recent.textContent = count ? `${count} new` : "";
    recent.setAttribute("aria-label", `Read ${count} new ${count === 1 ? "message" : "messages"}`);
    if (index < 0) return;
    get("position").textContent = `${index + 1} of ${messages.length}`;
    const focused = document.activeElement;
    back.disabled = index === 0;
    forward.disabled = index === messages.length - 1;
    if (focused === back && back.disabled) forward.focus();
    if (focused === forward && forward.disabled) back.focus();
  }

  function select(next, trigger) {
    if (next < 0 || next >= messages.length) return;
    if (trigger) origin = trigger;
    flowers.children[index]?.removeAttribute("aria-current");
    index = next;
    const flower = flowers.children[index];
    flower.setAttribute("aria-current", "true");
    visit.fresh.delete(index);
    panel.hidden = false;
    const { sender, text } = messages[index];
    get("read-title").textContent = `From ${sender}`;
    get("read-title").classList.toggle("long", sender.length > 26);
    get("message").textContent = text;
    letter.scrollTop = 0;
    showOverflow();
    updateControls();
    view.reveal(index);
    if (trigger) get("close-reader").focus({ preventScroll: true });
  }

  function close(returnFocus = true) {
    flowers.children[index]?.removeAttribute("aria-current");
    index = -1;
    panel.hidden = true;
    if (returnFocus) (origin?.hidden ? all : origin)?.focus();
    origin = null;
  }

  get("close-reader").onclick = () => close();
  all.onclick = () => select(0, all);
  recent.onclick = () => select(visit.fresh.values().next().value, recent);
  back.onclick = () => select(index - 1);
  forward.onclick = () => select(index + 1);
  document.addEventListener("keydown", event => {
    if (panel.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector("dialog[open]")) return;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowLeft") select(index - 1);
    else if (event.key === "ArrowRight") select(index + 1);
    else return;
    event.preventDefault();
  });

  let swipe;
  panel.onpointerdown = event => {
    if (!event.isPrimary || event.pointerType === "mouse" || event.target.closest("button")) return;
    swipe = event;
    panel.setPointerCapture(event.pointerId);
  };
  panel.onpointercancel = () => { swipe = null; };
  panel.onpointerup = event => {
    if (event.pointerId !== swipe?.pointerId) return;
    const dx = event.clientX - swipe.clientX, dy = event.clientY - swipe.clientY;
    swipe = null;
    if (Math.abs(dx) > 44 && Math.abs(dx) > 2 * Math.abs(dy)) select(index + Math.sign(-dx));
  };

  function reset() {
    clearTimeout(highlightTimer);
    close(false);
    visit = null;
    recent.hidden = true;
    flowers.replaceChildren();
  }

  function show(tree, posted) {
    messages = tree.messages;
    const start = flowers.childElementCount;
    const arriving = !!visit;
    visit ??= visitFlowers(tree, warnStorage);
    visit.update(messages.length, posted);
    // Keep existing buttons and the reader in place when new flowers arrive.
    for (let i = start; i < messages.length; i++) {
      const button = document.createElement("button");
      button.className = "flower";
      button.setAttribute("aria-label", `Read message ${i + 1} from ${messages[i].sender}`);
      button.setAttribute("aria-controls", "read");
      button.onclick = () => select(i, button);
      flowers.append(button);
      if (arriving || visit.fresh.has(i) || i === posted) {
        button.classList.add("bloom");
        setTimeout(() => button.classList.remove("bloom"), 650);
      }
    }
    updateControls();
    if (!arriving || messages.length > start) {
      view.render(tree.seed, tree.holder, arriving ? start : undefined);
    }
    if (posted !== undefined) {
      clearTimeout(highlightTimer);
      flowers.querySelector(".mine")?.classList.remove("mine");
      const mine = flowers.children[posted];
      mine.classList.add("mine");
      highlightTimer = setTimeout(() => mine.classList.remove("mine"), 4000);
      view.reveal(posted);
    }
  }
  return { reset, show };
}
