// Camera above the pot, looking slightly down. The flower buttons and
// the mesh share this projection in the original 1000 × 800 coordinates.
function treeCamera(angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const tilt = .19, level = Math.sqrt(1 - tilt * tilt);
  return ({ x, y, z }) => {
    const depth = z * c - (x - 500) * s;
    const distance = level * depth - tilt * (y - 400);
    // Allow for the near edge of the widest pot as it turns end-on.
    const scale = .94 / (1 - distance / 4300);
    return {
      x: 500 + scale * ((x - 500) * c + z * s),
      y: 411 + scale * ((y - 400) * level + depth * tilt),
      z: distance,
    };
  };
}

// A small repeating field of value noise. Mapping it along the grain of the
// wood stretches the same fine detail that speckles stones, glaze and moss.
let grain;
function surfaceGrain() {
  const random = randomRange(831);
  const field = new Float32Array(256 * 256);
  for (let step = 16; step >= 1; step /= 2) {
    const size = 256 / step;
    const grid = Float32Array.from({ length: size ** 2 }, () => random(-.39, .39));
    for (let y = 0; y < 256; y++) {
      const top = Math.floor(y / step), bottom = (top + 1) % size;
      const v = y / step - top;
      for (let x = 0; x < 256; x++) {
        const left = Math.floor(x / step), right = (left + 1) % size;
        const u = x / step - left;
        const a = grid[top * size + left] * (1 - u) + grid[top * size + right] * u;
        const b = grid[bottom * size + left] * (1 - u) + grid[bottom * size + right] * u;
        field[y * 256 + x] += a * (1 - v) + b * v;
      }
    }
  }
  return field;
}

function sampleGrain(x, y) {
  const a = Math.floor(x), b = Math.floor(y);
  const u = x - a, v = y - b;
  const left = a & 255, right = (a + 1) & 255;
  const top = (b & 255) * 256, bottom = ((b + 1) & 255) * 256;
  const upper = grain[top + left] * (1 - u) + grain[top + right] * u;
  const lower = grain[bottom + left] * (1 - u) + grain[bottom + right] * u;
  return upper * (1 - v) + lower * v;
}

// Reuse the projected vertices while turning the tree. The sunlight stays
// fixed on the model, so we can also keep the shadow amount on each point.
const projections = new WeakMap();
function prepareProjection(model) {
  // Look down the sun's rays from above and to the left. Only permanent
  // geometry casts shadows here. Blooms get contact shadows when visible.
  const size = 640;
  const points = model.vertices.map(({ x, y, z, flower, surface, r, g, b }) => ({
    x: size / 2 + (x - 500 - .55 * (y - 400)) / 2,
    y: size / 2 + (z + .5 * (y - 400)) / 2,
    z: -y, flower, surface, r, g, b, sun: NaN,
  }));
  const depth = rasterize(points, model.triangles, size, size);
  // Average a disc of depth comparisons for soft, dappled edges.
  const offsets = Array.from({ length: 24 }, (_, i) => {
    const r = Math.sqrt(i) * 1.52;
    return Math.round(r * Math.cos(i * 2.4)) + size * Math.round(r * Math.sin(i * 2.4));
  });
  for (const p of points) {
    const center = Math.round(p.x) + size * Math.round(p.y);
    let shade = 0;
    for (const offset of offsets) if (depth[center + offset] > p.z + 9) shade++;
    p.sun = 1 - shade / offsets.length;
    // Thin leaves and petals transmit light from either side.
    if (!p.surface) {
      const light = p.flower ? .93 + .11 * p.sun : .81 + .36 * p.sun;
      p.r *= light;
      p.g *= light;
      p.b *= light;
    }
  }
  projections.set(model, points);
  return points;
}

// Keep the full-resolution image and picking buffer across turns. Recreating
// them for each frame would allocate 16 MB each time the pointer moves.
function modelTarget(canvas) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d");
  grain ??= surfaceGrain();
  let rasterizer;
  try {
    if (typeof createRasterizer === "function") rasterizer = createRasterizer(width, height, grain);
  } catch (error) {
    console.warn("Using software rendering", error);
  }
  return {
    ctx, rasterizer, image: ctx.createImageData(width, height),
    hits: new Uint8Array(width * height),
  };
}

function drawModel(canvas, model, angle, count = 0, grown = count, bloom = 1, target = modelTarget(canvas)) {
  const { width, height } = canvas;
  const { ctx, image, hits } = target;
  // Zero means background or tree. A positive ID matches a message button.
  hits.fill(0);
  const visible = new Uint32Array(count + 1);
  const project = treeCamera(angle);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const points = projections.get(model) ?? prepareProjection(model);
  for (let i = 0; i < points.length; i++) {
    const p = points[i], vertex = model.vertices[i];
    if (p.flower > count) break;
    let point = vertex;
    if (bloom < 1 && vertex.flower > grown) {
      const site = model.flowers[vertex.flower - 1];
      point = {
        x: site.x + (vertex.x - site.x) * bloom,
        y: site.y + (vertex.y - site.y) * bloom,
        z: site.z + (vertex.z - site.z) * bloom,
      };
    }
    const { x, y, z } = project(point);
    p.x = x * width / 1000;
    p.y = y * height / 800;
    p.z = z;
    if (!p.surface) continue;
    const n = p.surface.normal;
    const side = cos * n.x + sin * n.z;
    const front = cos * n.z - sin * n.x;
    const diffuse = Math.max(0, .4 * n.z - .44 * n.x - .8 * n.y);
    const fill = Math.max(0, .68 * front - .42 * side - .6 * n.y);
    const light = .49 + .46 * fill + .56 * p.sun * diffuse;
    let shine = 0;
    if (p.surface.gloss) {
      const key = Math.max(0, .92 * front - .39 * side);
      const rim = Math.max(0, .48 * front + .88 * side);
      shine = p.surface.gloss * (32 * key ** 16 + 49 * key ** 170 + 28 * rim ** 42);
    }
    p.r = vertex.r * light + shine;
    p.g = vertex.g * light + shine;
    p.b = vertex.b * light + shine;
  }
  const frame = { pixels: image.data, hits, visible };
  if (!target.rasterizer?.(points, model.triangles, frame, count)) {
    // A lost WebGL context can fall back on this same frame, at the same size.
    target.rasterizer = null;
    image.data.fill(0);
    const depth = rasterize(points, model.triangles, width, height, frame, count);
    contactShadows(image.data, depth, width);
  }
  ctx.putImageData(image, 0, 0);
  return { hits, visible };
}

// Nearby surfaces block soft skylight where leaves overlap or roots meet
// moss. Ignore distant branches and the background across a silhouette.
function contactShadows(pixels, depth, width) {
  const near = Math.max(1, Math.round(width * .004));
  const far = Math.max(1, Math.round(width * .009));
  const offsets = [near, -near, near * width, -near * width,
    far * (width + 1), -far * (width + 1), far * (width - 1), -far * (width - 1)];
  for (let i = 0; i < depth.length; i++) {
    const z = depth[i];
    if (z === -Infinity) continue;
    let shade = 0;
    for (const offset of offsets) {
      const gap = depth[i + offset] - z;
      if (gap > 3 && gap < 90) shade += Math.min(1, (gap - 3) / 9) * (1 - gap / 90);
    }
    const light = 1 - shade * .086;
    pixels[i * 4] *= light;
    pixels[i * 4 + 1] *= light;
    pixels[i * 4 + 2] *= light;
  }
}

// The sun and the camera use the same triangle coverage and depth test.
// Only the camera needs interpolated colors, texture and message IDs.
function rasterize(points, triangles, width, height, frame, count = 0) {
  const depth = new Float32Array(width * height).fill(-Infinity);
  const { hits, visible, pixels } = frame ?? {};
  for (let i = 0; i < triangles.length; i += 3) {
    let a = points[triangles[i]], b = points[triangles[i + 1]], c = points[triangles[i + 2]];
    const id = a.flower;
    if (id > count) break;
    // Walk the long edge from top to bottom and switch short edges at b.
    // This avoids scanning empty rectangles around long, thin leaves.
    if (a.y > b.y) [a, b] = [b, a];
    if (b.y > c.y) [b, c] = [c, b];
    if (a.y > b.y) [a, b] = [b, a];
    const top = Math.max(0, Math.ceil(a.y));
    const bottom = Math.min(height - 1, Math.floor(c.y));
    if (top > bottom) continue;
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const area = bx * cy - by * cx;
    if (!area) continue;
    const ac = cx / cy, ab = bx / by, bc = (cx - bx) / (cy - by);
    const du = cy / area, dv = -by / area;
    const texture = frame && a.surface?.grain;
    let su, sv, tu, tv;
    if (texture) {
      // Take the shortest path across the texture seam around a branch.
      su = b.surface.u - a.surface.u;
      tu = c.surface.u - a.surface.u;
      su -= Math.round(su / 256) * 256;
      tu -= Math.round(tu / 256) * 256;
      sv = b.surface.v - a.surface.v;
      tv = c.surface.v - a.surface.v;
    }
    for (let y = top; y <= bottom; y++) {
      const x1 = a.x + (y - a.y) * ac;
      const x2 = y < b.y || b.y === c.y ? a.x + (y - a.y) * ab : b.x + (y - b.y) * bc;
      const left = Math.max(0, Math.ceil(Math.min(x1, x2) - 1e-8));
      const right = Math.min(width - 1, Math.floor(Math.max(x1, x2) + 1e-8));
      let u = ((left - a.x) * cy - (y - a.y) * cx) / area;
      let v = ((y - a.y) * bx - (left - a.x) * by) / area;
      for (let x = left; x <= right; x++, u += du, v += dv) {
        const w = 1 - u - v;
        const index = y * width + x;
        const z = a.z * w + b.z * u + c.z * v;
        if (z <= depth[index]) continue;
        depth[index] = z;
        if (!frame) continue;
        if (id) {
          if (hits[index]) visible[hits[index]]--;
          hits[index] = id;
          visible[id]++;
        }
        let light = 1;
        if (texture) {
          const col = a.surface.u + su * u + tu * v;
          const row = a.surface.v + sv * u + tv * v;
          const roughness = sampleGrain(col, row);
          const flecks = grain[((row * 4 & 255) * 256) + (col * 3 & 255)];
          light += (roughness + .52 * flecks) * texture;
        }
        pixels[index * 4] = (a.r * w + b.r * u + c.r * v) * light;
        pixels[index * 4 + 1] = (a.g * w + b.g * u + c.g * v) * light;
        pixels[index * 4 + 2] = (a.b * w + b.b * u + c.b * v) * light;
        pixels[index * 4 + 3] = 255;
      }
    }
  }
  return depth;
}

function createTreeView(canvas, flowers, toggle, rotation, leaves) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let tree, model, drag, frame, picking, target, drawnAngle, blooming;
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

  function positionShadow() {
    const foot = model.foot.map(treeCamera(angle));
    const bottom = Math.max(...foot.map(p => p.y));
    const width = Math.max(...foot.map(p => p.x)) - Math.min(...foot.map(p => p.x));
    const style = canvas.parentElement.style;
    style.setProperty("--foot-bottom", 100 - bottom / 8 + "%");
    style.setProperty("--foot-width", width / 10 + "%");
  }

  function draw(grown, bloom = 1) {
    if (model) {
      target ??= modelTarget(canvas);
      picking = drawModel(canvas, model, angle, flowers.childElementCount, grown, bloom, target);
      drawnAngle = angle;
      blooming = bloom < 1 && grown !== undefined;
      positionShadow();
    } else {
      drawBonsai(canvas, tree, leaves);
    }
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
      draw(grown, progress);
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
    frame = requestAnimationFrame(() => draw());
  };
  canvas.onpointerup = event => {
    if (drag?.id !== event.pointerId || !drag.flower || drag.flower !== flowerAt(event)) return;
    const flower = flowers.children[drag.flower - 1];
    drag = null;
    if (blooming) draw();
    flower.click();
  };
  canvas.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    cancelAnimationFrame(frame);
    if (angle !== drawnAngle || blooming) draw();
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
