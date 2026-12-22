// Camera above the pot, looking slightly down. The flower buttons and
// the mesh share this projection in the original 1000 × 800 coordinates.
function treeCamera(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const tilt = .19, level = Math.sqrt(1 - tilt * tilt);
  return ({ x, y, z }) => {
    const depth = z * c - (x - 500) * s;
    const distance = level * depth - tilt * (y - 400);
    const scale = .96 / (1 - distance / 4300);
    return {
      x: 500 + scale * ((x - 500) * c + z * s),
      y: 417 + scale * ((y - 400) * level + depth * tilt),
      z: distance,
    };
  };
}

function drawModel(canvas, model, angle, count = 0, grown = count, bloom = 1) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(width, height);
  const depth = new Float32Array(width * height).fill(-Infinity);
  // Zero means background or tree. A positive ID matches a message button.
  const hits = new Uint8Array(width * height);
  const visible = new Uint32Array(count + 1);
  const pixels = image.data;
  const project = treeCamera(angle);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const points = model.vertices.map(vertex => {
    let point = vertex;
    if (bloom < 1 && vertex.flower > grown && vertex.flower <= count) {
      const site = model.flowers[vertex.flower - 1];
      point = {
        x: site.x + (vertex.x - site.x) * bloom,
        y: site.y + (vertex.y - site.y) * bloom,
        z: site.z + (vertex.z - site.z) * bloom,
      };
    }
    const { x, y, z } = project(point);
    const { normal, r, g, b } = vertex;
    let light = 1, gloss = 0;
    if (normal) {
      const side = cos * normal.x + sin * normal.z;
      const front = cos * normal.z - sin * normal.x;
      light = .57 + .69 * Math.max(0, .53 * front - .56 * side - .64 * normal.y);
      if (normal.gloss) gloss = 42 * Math.max(0, .94 * front - .34 * side) ** 32;
    }
    return { x: x * width / 1000, y: y * height / 800, z,
      r: r * light + gloss, g: g * light + gloss, b: b * light + gloss };
  });

  // Interpolate depth and color across each triangle. A depth buffer keeps
  // crossed branches and overlapping leaves in order at every viewing angle.
  const { triangles } = model;
  for (let i = 0; i < triangles.length; i += 3) {
    const id = model.vertices[triangles[i]].flower;
    if (id > count) break;
    const a = points[triangles[i]], b = points[triangles[i + 1]], c = points[triangles[i + 2]];
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const area = bx * cy - by * cx;
    if (!area) continue;
    const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
    const right = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)));
    const bottom = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y)));
    const du = cy / area, dv = -by / area;
    for (let y = top; y <= bottom; y++) {
      let u = ((left - a.x) * cy - (y - a.y) * cx) / area;
      let v = ((y - a.y) * bx - (left - a.x) * by) / area;
      for (let x = left; x <= right; x++, u += du, v += dv) {
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const index = y * width + x;
        const z = a.z * w + b.z * u + c.z * v;
        if (z <= depth[index]) continue;
        depth[index] = z;
        if (id) {
          if (hits[index]) visible[hits[index]]--;
          hits[index] = id;
          visible[id]++;
        }
        pixels[index * 4] = a.r * w + b.r * u + c.r * v;
        pixels[index * 4 + 1] = a.g * w + b.g * u + c.g * v;
        pixels[index * 4 + 2] = a.b * w + b.b * u + c.b * v;
        pixels[index * 4 + 3] = 255;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return { hits, visible };
}

function createTreeView(canvas, flowers, toggle, rotation, leaves) {
  const fullWidth = canvas.width;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let tree, model, drag, frame, picking;
  let angle = 0;

  function positionFlowers() {
    const sites = model ? model.flowers.map(treeCamera(angle)) : tree.flowers;
    Array.from(flowers.children).forEach((button, i) => {
      button.hidden = !!model && !picking.visible[i + 1];
      const { x, y } = sites[i];
      button.style.left = x / 10 + "%";
      button.style.top = y / 8 + "%";
    });
  }

  function draw(moving = false, grown, bloom) {
    // Draw fewer pixels during a drag and restore full detail at rest,
    // including when the switch interrupts a turn.
    const width = moving ? 700 : fullWidth;
    if (width !== canvas.width) {
      canvas.width = width;
      canvas.height = width * .8;
    }
    picking = model && drawModel(canvas, model, angle, flowers.childElementCount, grown, bloom);
    if (!model) drawBonsai(canvas, tree, leaves);
    positionFlowers();
  }

  function reset() {
    cancelAnimationFrame(frame);
    drag = null;
    canvas.style.cursor = "";
    angle = 0;
    model = rotation.hidden ? null : modelBonsai(tree);
    leaves.hidden = !!model;
    const holder = {
      jade: "a teal ceramic pot",
      terracotta: "a rectangular terracotta tray",
      porcelain: "a blue and white porcelain bowl",
      cranberry: "a cranberry red bowl with gold stars",
      holly: "an ivory pot with green holly leaves and red berries",
      frost: "a blue bowl with white snowflakes",
    }[tree.holder] ?? "a ceramic pot";
    const description = `Bonsai with a twisting trunk and green foliage in ${holder}.`;
    canvas.setAttribute("aria-label", model
      ? `3D ${description} Drag or use the left and right arrow keys to rotate. Press Home to reset.`
      : description);
    draw();
  }

  toggle.onclick = () => {
    rotation.hidden = !rotation.hidden;
    toggle.setAttribute("aria-checked", String(!rotation.hidden));
    canvas.classList.toggle("rotatable", !rotation.hidden);
    if (rotation.hidden) canvas.removeAttribute("tabindex");
    else canvas.tabIndex = 0;
    reset();
    const selected = flowers.querySelector("[aria-current]") ?? flowers.querySelector(".mine");
    if (selected) reveal(Array.from(flowers.children).indexOf(selected));
  };

  function turn(by, grown) {
    cancelAnimationFrame(frame);
    const start = performance.now(), from = angle;
    const duration = grown === undefined ? 250 : 580;
    function step(now) {
      const t = reducedMotion.matches ? 1 : Math.max(0, Math.min(1, (now - start) / duration));
      const progress = 1 - (1 - t) ** 3;
      angle = from + by * progress;
      draw(t < 1, grown, progress);
      if (t < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }

  const increment = Math.PI / 6;
  rotation.querySelector("#rotate-left").onclick = () => turn(-increment);
  rotation.querySelector("#rotate-right").onclick = () => turn(increment);
  canvas.onkeydown = event => {
    if (!model) return;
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
    const x = Math.floor((event.clientX - rect.left) * canvas.width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * canvas.height / rect.height);
    if (x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) return 0;
    return picking.hits[y * canvas.width + x];
  }

  canvas.onpointerdown = event => {
    if (!model || !event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(frame);
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, angle, flower: flowerAt(event) };
  };
  canvas.onpointermove = event => {
    if (!model) return;
    if (!drag) {
      canvas.style.cursor = flowerAt(event) ? "pointer" : "";
      return;
    }
    if (drag.id !== event.pointerId) return;
    if (drag.flower && Math.abs(event.clientX - drag.x) < 4) return;
    drag.flower = 0;
    canvas.style.cursor = "";
    angle = drag.angle + (event.clientX - drag.x) * Math.PI / canvas.clientWidth;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw(true));
  };
  canvas.onpointerup = event => {
    if (drag?.id !== event.pointerId || !drag.flower || drag.flower !== flowerAt(event)) return;
    const flower = flowers.children[drag.flower - 1];
    drag = null;
    if (canvas.width !== fullWidth) draw();
    flower.click();
  };
  canvas.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return;
    const turned = angle !== drag.angle;
    drag = null;
    cancelAnimationFrame(frame);
    if (turned || canvas.width !== fullWidth) draw();
  };

  function reveal(index) {
    if (!model || drag) return;
    // Turn toward a bloom when only a sliver is visible. A POST can arrive
    // before the first frame of growth, when the picking buffer is still old.
    const growing = picking.visible.length - 1;
    if (picking.visible[index + 1] >= canvas.width ** 2 * .00035) return;
    const { normal } = model.flowers[index];
    const delta = Math.atan2(-normal.x, normal.z) - angle;
    turn(Math.atan2(Math.sin(delta), Math.cos(delta)), index >= growing ? growing : undefined);
  }

  function render(seed, holder = "jade", grown) {
    toggle.hidden = false;
    if (tree?.seed === seed && tree.holder === holder) {
      if (!model) return positionFlowers();
      if (grown < flowers.childElementCount && !drag && !reducedMotion.matches) {
        return turn(0, grown);
      }
      return draw();
    }
    tree = generateBonsai(seed);
    tree.holder = holder;
    reset();
  }
  return { render, reveal };
}
