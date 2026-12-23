// Look slightly down on the pot. The flower buttons and the valley share this
// projection in the painting's own 1000 × 800 coordinates.
function treeCamera(angle, { tilt, reach, size, middle }) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const level = Math.sqrt(1 - tilt * tilt);
  return ({ x, y, z }) => {
    const depth = z * c - (x - 500) * s;
    const distance = level * depth - tilt * (y - 400);
    const scale = size / (1 - distance / reach);
    return {
      x: 500 + scale * ((x - 500) * c + z * s),
      y: middle + scale * ((y - 400) * level + depth * tilt),
      z: distance,
    };
  };
}

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function createTreeView(canvas, flowers, toggle, rotation, leaves, mode, onChange, world) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const { ownerDocument: doc } = canvas;
  // The switch sets threeD at once. The valley opens behind the painting and
  // closes after the painting has covered it again.
  let threeD = mode === "3d" && !!world, opened = false;
  // How far the view has gone from the painting, at 0, into the valley, at 1.
  let depth = 0, crossing;
  let tree, model, drag, frame, picking, drawnAngle, blooming, turning, printing;
  let angle = 0, windTime = 0, lastDraw = 0;

  // The styles fade the painting out over the first part of the way, while
  // the camera waits where the painted and the living tree match.
  function setDepth(value) {
    depth = value;
    doc.body.style.setProperty("--depth", depth);
    doc.body.classList.toggle("in-valley", depth > .15);
  }
  const approach = () => smooth((depth - .4) / .6);

  function positionFlowers(windOnly = false) {
    const near = printing ? 0 : approach();
    const project = near && treeCamera(angle, lensAt(near));
    Array.from(flowers.children).forEach((button, i) => {
      // Leaves and branches can cover a flower only in the valley.
      const hidden = !printing && depth === 1 && !picking.visible[i + 1];
      if (button.hidden !== hidden) button.hidden = hidden;
      if (windOnly && button.style.left) return;
      const painted = tree.flowers[i], { x, y } = project ? project(model.flowers[i]) : painted;
      button.style.left = (painted.x + (x - painted.x) * near) / 10 + "%";
      button.style.top = (painted.y + (y - painted.y) * near) / 8 + "%";
    });
  }

  function draw({ now = performance.now(), grown, bloom = 1, windOnly = false } = {}) {
    // Limit the step after a pause or a slow frame so leaves don't jump.
    windTime += Math.max(0, Math.min(100, now - lastDraw)) / 1000;
    lastDraw = now;
    picking = world.draw({
      tree, model, frame: canvas, lens: lensAt(approach()), angle, count: flowers.childElementCount,
      grown, bloom, time: reducedMotion.matches ? undefined : windTime,
    });
    drawnAngle = angle;
    blooming = bloom < 1 && grown !== undefined;
    positionFlowers(windOnly);
  }

  // One frame loop owns crossings, turns, blooms and wind. With reduced
  // motion, hold a still scene until something changes.
  function schedule() {
    cancelAnimationFrame(frame);
    if (!opened || doc.hidden) return;
    if (crossing || turning || (drag ? angle !== drawnAngle : !reducedMotion.matches)) {
      frame = requestAnimationFrame(step);
    }
  }

  function step(now) {
    const moving = crossing || turning || drag;
    let arrived = false, growth;
    if (crossing) {
      const { from, to, turned, duration } = crossing;
      crossing.start ??= now;
      const t = reducedMotion.matches || !duration ? 1 : Math.min(1, (now - crossing.start) / duration);
      if (t === 1) {
        crossing = null;
        if (!to) return close();
        arrived = true;
      }
      setDepth(t === 1 ? to : from + (to - from) * smooth(t));
      // Face the front again before the painting starts to show.
      if (!to) angle = turned * smooth(2 * depth / from - 1);
    }
    if (turning) {
      const { start, duration, from, by, grown } = turning;
      const t = reducedMotion.matches ? 1 : Math.max(0, Math.min(1, (now - start) / duration));
      const progress = 1 - (1 - t) ** 3;
      angle = from + by * progress;
      growth = { grown, bloom: progress };
      if (t === 1) turning = null;
    }
    draw({ now, windOnly: !moving, ...growth });
    if (arrived) {
      const selected = flowers.querySelector("[aria-current]") ?? flowers.querySelector(".mine");
      if (selected) reveal(Array.from(flowers.children).indexOf(selected));
    }
    schedule();
  }

  // Head for whichever side the switch shows, from wherever the view is now.
  function cross() {
    const to = Number(threeD);
    const turned = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (!to) drag = turning = null;
    const duration = 1500 * Math.abs(to - depth) + (to ? 0 : 160 * Math.abs(turned));
    crossing = { from: depth, to, turned, duration };
    schedule();
  }

  // Compile the valley and draw its first frame out of sight. Nothing is
  // left to hold up the picture once it starts to move.
  async function enter() {
    const ready = await world.open();
    if (!threeD || opened) return;
    if (!ready) return retreat();
    model ??= modelBonsai(tree);
    opened = true;
    update();
    draw();
    await world.settled();
    if (threeD && opened && !crossing && !depth) cross();
  }

  function close() {
    cancelAnimationFrame(frame);
    crossing = turning = drag = null;
    opened = false;
    angle = 0;
    setDepth(0);
    world.hide();
    update();
    positionFlowers();
  }

  // Return to the painting when WebGPU fails. The switch lets someone retry.
  function retreat() {
    threeD = false;
    close();
    onChange?.();
  }

  function update() {
    const live = threeD && opened;
    canvas.style.cursor = "";
    canvas.classList.toggle("rotatable", live);
    if (live) canvas.tabIndex = 0;
    else canvas.removeAttribute("tabindex");
    rotation.hidden = !opened;
    rotation.inert = !live;
    toggle.setAttribute("aria-checked", String(threeD));
    toggle.setAttribute("aria-busy", String(threeD && !opened));
    const holder = {
      jade: "a teal ceramic pot",
      terracotta: "a rectangular terracotta tray",
      porcelain: "a blue and white porcelain bowl",
      cranberry: "a cranberry red bowl with gold stars",
      holly: "an ivory pot with green holly leaves and red berries",
      frost: "a blue bowl with white snowflakes",
    }[tree.holder] ?? "a ceramic pot";
    const description = `Bonsai with a twisting trunk and green foliage in ${holder}.`;
    canvas.setAttribute("aria-label", live
      ? `3D ${description} Drag or use the left and right arrow keys to rotate. Press Home to reset.`
      : description);
  }

  if (world) {
    world.onpick = missed => {
      if (!opened) return;
      if (missed && reducedMotion.matches) draw();
      else positionFlowers(true);
    };
    world.onlost = () => {
      if (opened) retreat();
    };
    // Get a head start on compiling while the pointer is on its way.
    toggle.onpointerenter = () => { world.open(); };
    toggle.onclick = () => {
      threeD = !threeD;
      update();
      if (opened) cross();
      else if (threeD) enter();
      onChange?.();
    };
    // The frame loop follows layout changes on its own. A still scene
    // needs a new frame when the tree moves or the window changes shape.
    const observer = new ResizeObserver(() => {
      if (opened && reducedMotion.matches) draw();
    });
    observer.observe(canvas);
    observer.observe(doc.body);
    reducedMotion.onchange = schedule;
    doc.addEventListener("visibilitychange", schedule);
    // Paper always gets the painting, with every flower in its place.
    for (const event of ["beforeprint", "afterprint"]) {
      addEventListener(event, () => {
        printing = event === "beforeprint";
        if (opened) positionFlowers();
      });
    }
  }

  function turn(by, grown) {
    turning = { start: performance.now(), duration: grown === undefined ? 250 : 580, from: angle, by, grown };
    schedule();
  }

  const increment = Math.PI / 6;
  rotation.querySelector("#rotate-left").onclick = () => turn(-increment);
  rotation.querySelector("#rotate-right").onclick = () => turn(increment);
  canvas.onkeydown = event => {
    if (!threeD || !opened) return;
    if (event.key === "ArrowLeft") turn(-increment);
    else if (event.key === "ArrowRight") turn(increment);
    else if (event.key === "Home") turn(-angle);
    else return;
    event.preventDefault();
  };

  // Keep DOM buttons for keyboard access. Pointer selection uses the actual
  // visible petals, including when two flowers overlap or leaves cover them.
  function flowerAt(event) {
    const rect = canvas.getBoundingClientRect();
    const { width, height } = picking;
    const x = Math.floor((event.clientX - rect.left) * width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * height / rect.height);
    if (x < 0 || x >= width || y < 0 || y >= height) return 0;
    return picking.hits[y * width + x];
  }

  canvas.onpointerdown = event => {
    if (!threeD || !opened || !event.isPrimary || event.button !== 0) return;
    turning = null;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, angle, flower: flowerAt(event) };
    // Hold the petals still under a pressed pointer until it moves.
    schedule();
  };
  canvas.onpointermove = event => {
    if (!threeD || !opened) return;
    if (!drag) {
      canvas.style.cursor = flowerAt(event) ? "pointer" : "";
      return;
    }
    if (drag.id !== event.pointerId) return;
    if (drag.flower && Math.abs(event.clientX - drag.x) < 4) return;
    drag.flower = 0;
    canvas.style.cursor = "";
    angle = drag.angle + (event.clientX - drag.x) * Math.PI / canvas.clientWidth;
    schedule();
  };
  canvas.onpointerup = event => {
    if (drag?.id !== event.pointerId || !drag.flower || drag.flower !== flowerAt(event)) return;
    const flower = flowers.children[drag.flower - 1];
    drag = null;
    if (blooming) draw();
    schedule();
    flower.click();
  };
  canvas.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    if (angle !== drawnAngle || blooming) draw();
    schedule();
  };

  function reveal(index) {
    // On the way in, the selected flower waits until the view arrives.
    if (!threeD || depth < 1 || drag) return;
    // Turn toward a bloom when only a sliver is visible. A POST can arrive
    // before the first frame of growth, when the picking buffer is still old.
    const { visible, width } = picking;
    const growing = visible.length - 1;
    if (visible[index + 1] >= width ** 2 * .00035) return;
    const { normal } = model.flowers[index];
    const delta = Math.atan2(-normal.x, normal.z) - angle;
    turn(Math.atan2(Math.sin(delta), Math.cos(delta)), index >= growing ? growing : undefined);
  }

  function render(seed, holder = "jade", grown) {
    world?.supported.then(ok => { toggle.hidden = !ok; });
    if (tree?.seed === seed && tree.holder === holder) {
      if (!opened) return positionFlowers();
      if (depth === 1 && !crossing && grown < flowers.childElementCount && !drag && !reducedMotion.matches) {
        return turn(0, grown);
      }
      return draw();
    }
    tree = generateBonsai(seed);
    tree.holder = holder;
    model = drag = turning = null;
    angle = 0;
    if (crossing) crossing.turned = 0;
    drawBonsai(canvas, tree, leaves);
    update();
    if (opened) {
      model = modelBonsai(tree);
      draw();
      schedule();
    } else {
      positionFlowers();
      if (threeD) enter();
    }
  }

  return { render, reveal, get threeD() { return threeD; } };
}
