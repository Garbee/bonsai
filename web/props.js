// The shore bends in and out by the same sines as the shader, so buildings
// and boats can be placed without reading the terrain back from the GPU.
function shoreline(angle, [x, y, z, w]) {
  return 96 + 17 * Math.sin(2 * angle + x) + 11 * Math.sin(3 * angle + y)
    + 5 * Math.sin(7 * angle + z) + 2 * Math.sin(17 * angle + w);
}

// Build one shared mesh for everything around the lake. Each vertex holds a
// position and material, a normal and its give in the wind, and a tint whose
// alpha is the share of open sky it sees.
function buildProps() {
  const random = randomRange(0x51ab);
  const vertices = [], indices = [], meshes = {};
  const plain = 0, foliage = 1, lamp = 2, stone = 3, wing = 5;
  const turn = Math.PI * 2;

  function add(p, n, [r, g, b], open = 1, material = plain, sway = 0) {
    const length = Math.hypot(...n) || 1;
    const tint = (r | g << 8 | b << 16 | Math.round(255 * Math.min(1, open)) << 24) >>> 0;
    return vertices.push([...p, material, n[0] / length, n[1] / length, n[2] / length, sway, tint]) - 1;
  }

  function mesh(name, build) {
    const first = indices.length, base = vertices.length;
    build();
    for (let i = first; i < indices.length; i++) indices[i] -= base;
    meshes[name] = { first, count: indices.length - first, base };
  }

  function face(points, color, open = 1, material = plain) {
    const [a, b, c] = points;
    const u = b.map((v, i) => v - a[i]), v = c.map((v, i) => v - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const start = points.map(p => add(p, n, color, open, material))[0];
    for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i);
  }

  function box(x, y, z, w, h, d, color, open = 1, material = plain) {
    const at = (i, j, k) => [x + i * w / 2, y + j * h, z + k * d / 2];
    face([at(-1, 0, 1), at(1, 0, 1), at(1, 1, 1), at(-1, 1, 1)], color, open, material);
    face([at(1, 0, -1), at(-1, 0, -1), at(-1, 1, -1), at(1, 1, -1)], color, open, material);
    face([at(1, 0, 1), at(1, 0, -1), at(1, 1, -1), at(1, 1, 1)], color, open, material);
    face([at(-1, 0, -1), at(-1, 0, 1), at(-1, 1, 1), at(-1, 1, -1)], color, open, material);
    face([at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1)], color, open, material);
  }

  // Sweep [radius, height] pairs around the y axis.
  function lathe(profile, sides, color, open = 1, material = plain, x = 0, z = 0) {
    for (let i = 1; i < profile.length; i++) {
      const [r1, y1] = profile[i - 1], [r2, y2] = profile[i];
      const start = vertices.length;
      for (let j = 0; j <= sides; j++) {
        const a = j * turn / sides, c = Math.cos(a), s = Math.sin(a);
        const n = [c * (y2 - y1), r1 - r2, s * (y2 - y1)];
        add([x + r1 * c, y1, z + r1 * s], n, color, open, material);
        add([x + r2 * c, y2, z + r2 * s], n, color, open, material);
        if (j) indices.push(start + 2 * j - 2, start + 2 * j - 1, start + 2 * j, start + 2 * j, start + 2 * j - 1, start + 2 * j + 1);
      }
    }
  }

  function gem(x, y, z, r, color) {
    const tips = [[r, 0, 0], [0, 0, r], [-r, 0, 0], [0, 0, -r]].map(([a, b, c]) => [x + a, y + b, z + c]);
    tips.forEach((p, i) => {
      face([p, tips[(i + 1) % 4], [x, y + r, z]], color, 1, lamp);
      face([p, tips[(i + 1) % 4], [x, y - r, z]], color, 1, lamp);
    });
  }

  // Each bough droops from the trunk like a narrow roof. Its uneven width
  // breaks up the outline without needing a texture of needles.
  function fir(lit) {
    lathe([[.022, 0], [.014, .4], [.002, .98]], 5, [92, 70, 56], .5);
    const lights = [];
    for (let i = 0; i < 13; i++) {
      const t = i / 13, y = .1 + .84 * t + random(-.01, .01);
      const reach = .215 * (1 - t) ** .82 + .018;
      const count = i > 9 ? 6 : 9;
      for (let j = 0; j < count; j++) {
        const a = (j + (i % 2) / 2) * turn / count + random(-.2, .2);
        const c = Math.cos(a), s = Math.sin(a);
        const length = reach * random(.72, 1.1), drop = random(.28, .52), tone = random(.72, 1.1);
        const green = [70, 128 * tone, 78];
        let last;
        for (const [k, width] of [.24, .5, .28, .34, 0].entries()) {
          const u = k / 4, r = length * u, w = length * width * .62;
          const h = y + length * (.12 * u - drop * u * u);
          const sky = Math.min(1, .28 + .8 * u) * (.62 + .38 * t);
          const row = [
            add([c * r - s * w, h - w * .55, s * r + c * w], [c * .5 - s * .6, .75, s * .5 + c * .6], green, sky * .8, foliage, y),
            add([c * r, h, s * r], [c * .45, 1, s * .45], green, sky, foliage, y),
            add([c * r + s * w, h - w * .55, s * r - c * w], [c * .5 + s * .6, .75, s * .5 - c * .6], green, sky * .8, foliage, y),
          ];
          if (last) {
            for (const m of [0, 1]) indices.push(last[m], last[m + 1], row[m], row[m], last[m + 1], row[m + 1]);
          }
          last = row;
        }
        if (lit && random(0, 1) < .8) lights.push([c * length * .92, y + length * (.13 - drop * .85), s * length * .92]);
      }
    }
    for (const [i, [x, y, z]] of lights.entries()) gem(x, y, z, .0085, i % 4 ? [255, 206, 120] : [255, 172, 92]);
    if (lit) gem(0, 1.0, 0, .022, [255, 224, 158]);
  }
  mesh("fir", () => fir(false));
  mesh("litFir", () => fir(true));

  mesh("farFir", () => {
    for (let i = 0; i < 6; i++) {
      const t = i / 6, y = .06 + .76 * t, r = .22 * (1 - t) ** .85 + .02;
      const top = add([0, y + .27 - .08 * t, 0], [0, 1, 0], [70, 118, 78], .9, foliage, y);
      const ring = Array.from({ length: 12 }, (_, j) => {
        const a = (j + i * .4) * turn / 12, k = r * (j % 2 ? .66 : 1.06) * random(.86, 1.12);
        return add([Math.cos(a) * k, y - (j % 2 ? 0 : .035), Math.sin(a) * k], [Math.cos(a), .55, Math.sin(a)],
          [70, 116, 78], .5 + .4 * t, foliage, y);
      });
      ring.forEach((a, j) => indices.push(top, a, ring[(j + 1) % 12]));
    }
  });

  // Flat clusters of leaves share the normals of the round crown they fill.
  function broadleaf(cards, size) {
    const crowns = [[0, .72, 0, .25], [.2, .6, .06, .2], [-.19, .57, .09, .2], [.04, .56, -.2, .19], [-.05, .88, -.02, .16]];
    for (const [x, y, z] of crowns) {
      const n = [1, .2, 0], w = .018;
      const foot = [[-w, 0, 0], [w, 0, 0], [0, 0, w]].map(p => add(p, n, [94, 76, 66], .6));
      const top = [[x - w / 3, y, z], [x + w / 3, y, z], [x, y, z + w / 3]].map(p => add(p, n, [94, 76, 66], .4));
      for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) indices.push(foot[i], foot[j], top[i], top[i], foot[j], top[j]);
    }
    for (const [cx, cy, cz, radius] of crowns) {
      for (let i = 0; i < cards; i++) {
        const dy = 1 - 2 * (i + .5) / cards, span = Math.sqrt(1 - dy * dy), a = i * 2.4 + random(-.3, .3);
        const out = [Math.cos(a) * span, dy, Math.sin(a) * span];
        const r = radius * random(.62, 1.02);
        const x = cx + out[0] * r, y = cy + out[1] * r * .72, z = cz + out[2] * r;
        const b = random(0, turn), tip = random(-.7, .7);
        const u = [Math.cos(b), Math.sin(tip) * .6, Math.sin(b)], v = [-Math.sin(b) * Math.sin(tip), Math.cos(tip), Math.cos(b) * Math.sin(tip)];
        const sky = .42 + .3 * dy + .4 * (r / radius - .5), tone = random(92, 168);
        const start = vertices.length;
        for (let k = 0; k < 7; k++) {
          const w = k * turn / 7, l = size * random(.55, 1.15);
          add([0, 1, 2].map(m => [x, y, z][m] + l * (Math.cos(w) * u[m] + Math.sin(w) * v[m])),
            [out[0] + .25 * Math.cos(w), out[1] + .3, out[2] + .25 * Math.sin(w)], [tone, tone, tone], sky, foliage, .8 * y);
          if (k > 1) indices.push(start, start + k - 1, start + k);
        }
      }
    }
  }
  mesh("broadleaf", () => broadleaf(64, .054));
  mesh("farBroadleaf", () => broadleaf(28, .078));

  // Displace a sphere and shear off its crown for weathered boulders.
  function boulder() {
    const bumps = Array.from({ length: 7 }, () => {
      const a = random(0, turn), y = random(-.3, 1), s = Math.sqrt(1 - y * y);
      return [Math.cos(a) * s, y, Math.sin(a) * s, random(.62, .92)];
    });
    const rows = 18, sides = 30, points = [];
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j < sides; j++) {
        const b = i * Math.PI / rows, a = j * turn / sides;
        const d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
        let r = 1;
        // Flat facets cut across the sphere where planes slice through it.
        for (const [x, y, z, cut] of bumps) {
          const facing = d[0] * x + d[1] * y + d[2] * z;
          if (facing > .05) r = Math.min(r, cut / facing + .03 * Math.sin(9 * a + 5 * b));
        }
        points.push([d[0] * r, d[1] * r * .7, d[2] * r]);
      }
    }
    const start = vertices.length;
    points.forEach(([x, y, z], i) => {
      const j = i % sides, row = i - j;
      const l = points[row + (j + sides - 1) % sides], r = points[row + (j + 1) % sides];
      const u = points[Math.max(j, i - sides)], d = points[Math.min(points.length - sides + j, i + sides)];
      const a = r.map((v, k) => v - l[k]), b = u.map((v, k) => v - d[k]);
      const n = [a[2] * b[1] - a[1] * b[2], a[0] * b[2] - a[2] * b[0], a[1] * b[0] - a[0] * b[1]];
      const outward = n[0] * x + n[1] * y + n[2] * z < 0 ? -1 : 1;
      add([x, y, z], Math.hypot(...n) < 1e-9 ? [x, y, z] : n.map(v => v * outward), [150, 150, 150], .62 + .38 * Math.max(0, y + .4), stone);
      if (i >= sides) indices.push(i - sides, i, row + (j + 1) % sides, i - sides, row + (j + 1) % sides, row - sides + (j + 1) % sides);
    });
    for (let i = indices.length - 1, end = meshStart; i >= end; i--) indices[i] += start;
  }
  let meshStart;
  for (const name of ["boulder", "slab", "pebble"]) {
    mesh(name, () => {
      meshStart = indices.length;
      boulder();
    });
  }

  // A stone garden lantern, a meter tall before scaling.
  mesh("lantern", () => {
    const granite = [168, 168, 168], glow = [255, 196, 108];
    lathe([[0, 0], [.27, 0], [.27, .07], [.19, .11], [.1, .15], [.085, .3], [.1, .32], [.082, .34], [.085, .47], [.13, .51], [.24, .56], [.24, .6], [0, .6]], 24, granite, .9, stone);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(x * .125, .6, z * .125, .055, .2, .055, granite, .8, stone);
    box(0, .61, 0, .2, .18, .2, glow, 1, lamp);
    for (const y of [.6, .775]) box(0, y, 0, .3, .03, .3, granite, .7, stone);
    lathe([[0, .8], [.33, .795], [.345, .825], [.23, .87], [.1, .935], [.05, .95], [.045, .965], [.07, .99], [.062, 1.025], [0, 1.06]], 6, granite, 1, stone);
  });

  mesh("float", () => {
    // A paper lantern on a small wooden raft.
    box(0, -.02, 0, 1.1, .1, 1.1, [120, 84, 58]);
    box(0, .08, 0, .8, .95, .8, [255, 176, 92], 1, lamp);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(x * .41, .06, z * .41, .06, 1.02, .06, [86, 58, 42]);
  });

  function house(steeple) {
    const timber = [112, 74, 58], roof = [92, 72, 68], trim = [168, 146, 134], light = [255, 184, 88];
    box(0, -.6, 0, 1.24, 1.26, .92, timber, .8);
    for (const x of [-.62, .62]) face([[x, .66, .46], [x, .66, -.46], [x, 1.32, 0]], timber, .8);
    for (const side of [-1, 1]) {
      face([[-.78, .5, side * .64], [.78, .5, side * .64], [.78, 1.42, 0], [-.78, 1.42, 0]], roof);
      face([[-.78, .43, side * .64], [.78, .43, side * .64], [.78, .5, side * .64], [-.78, .5, side * .64]], trim, .7);
      for (const x of [-.36, .36]) {
        box(x, .17, side * .465, .2, .25, .02, light, 1, lamp);
        box(x, .285, side * .478, .2, .018, .012, [70, 46, 38]);
        box(x, .17, side * .478, .018, .25, .012, [70, 46, 38]);
        box(x, .13, side * .48, .27, .035, .05, trim);
      }
      box(0, 0, side * .465, .2, .38, .02, [84, 44, 38]);
      box(side * .625, .2, 0, .02, .24, .2, light, 1, lamp);
      box(side * .625, .8, 0, .02, .18, .14, light, 1, lamp);
    }
    box(.34, .9, -.18, .15, .66, .15, [138, 86, 72]);
    if (steeple) {
      box(-.84, -.6, 0, .46, 2.5, .46, [170, 146, 126], .9);
      lathe([[.36, 1.88], [.2, 2.28], [.02, 3.3]], 4, roof, 1, plain, -.84, 0);
      for (const z of [-1, 1]) box(-.84, 1.36, z * .235, .14, .3, .02, light, 1, lamp);
      box(-1.075, 1.36, 0, .02, .3, .14, light, 1, lamp);
      gem(-.84, 3.4, 0, .11, [255, 226, 150]);
    }
  }
  mesh("house", () => house(false));
  mesh("church", () => house(true));

  mesh("bridge", () => {
    const red = [196, 62, 42], deck = [140, 92, 70];
    const arch = x => .3 * (1 - x * x) - .02;
    for (let i = 0; i < 24; i++) {
      const a = -1 + i / 12, b = a + 1 / 12, y = arch(a), z = arch(b);
      face([[a, y, .15], [b, z, .15], [b, z, -.15], [a, y, -.15]], deck);
      face([[a, y - .035, .15], [b, z - .035, .15], [b, z - .035, -.15], [a, y - .035, -.15]], deck, .3);
      for (const side of [-.15, .15]) {
        face([[a, y - .04, side], [b, z - .04, side], [b, z + .005, side], [a, y + .005, side]], red, .8);
        for (const [low, high] of [[.055, .066], [.105, .122]]) {
          face([[a, y + low, side], [b, z + low, side], [b, z + high, side], [a, y + high, side]], red);
          face([[a, y + high, side - .008], [b, z + high, side - .008], [b, z + high, side + .008], [a, y + high, side + .008]], red);
        }
        if (i % 3 === 0 || i === 23) {
          const x = i === 23 ? b : a;
          box(x, arch(x) - .02, side, .018, .165, .018, red);
          lathe([[.014, arch(x) + .145], [.016, arch(x) + .16], [0, arch(x) + .185]], 6, [226, 178, 96], 1, plain, x, side);
        }
      }
    }
    for (const x of [-.55, 0, .55]) for (const z of [-.12, .12]) box(x, -.3, z, .035, arch(x) + .28, .035, red, .5);
  });

  mesh("boat", () => {
    const hull = [104, 72, 54], sail = [240, 220, 190];
    const rows = [[-1, .3, .02], [-.75, .14, .15], [-.3, .05, .22], [.3, .05, .22], [.75, .13, .16], [1, .26, .04]];
    for (let i = 1; i < rows.length; i++) {
      const [x1, y1, w1] = rows[i - 1], [x2, y2, w2] = rows[i];
      for (const side of [-1, 1]) {
        face([[x1, y1 + .1, side * w1], [x2, y2 + .1, side * w2], [x2, -.08, side * w2 * .5], [x1, -.08 + y1 * .4, side * w1 * .5]], hull, .9);
      }
      face([[x1, y1 + .04, w1], [x2, y2 + .04, w2], [x2, y2 + .04, -w2], [x1, y1 + .04, -w1]], [130, 96, 70], .5);
    }
    box(0, 0, 0, .03, 1.6, .03, [90, 64, 48]);
    // Battens hold the sail in shallow panels that belly in the breeze.
    for (let i = 0; i < 6; i++) {
      const y = .3 + i * .2, w = .52 - .035 * i;
      for (let j = 0; j < 6; j++) {
        const a = -w * .55 + w * 1.5 * j / 6, b = -w * .55 + w * 1.5 * (j + 1) / 6;
        const belly = x => .1 * Math.sin(Math.PI * (x + w * .55) / (w * 1.5));
        face([[a, y, belly(a)], [b, y, belly(b)], [b, y + .19, belly(b)], [a, y + .19, belly(a)]], sail, .95, foliage);
      }
      box(w * .2, y - .012, .05, w * 1.52, .016, .016, [110, 78, 56]);
    }
    box(-.74, .24, 0, .012, .3, .012, [80, 56, 44]);
    box(-.74, .4, 0, .09, .13, .09, [255, 186, 96], 1, lamp);
  });

  mesh("bird", () => {
    const ink = [92, 92, 84];
    for (const side of [-1, 1]) {
      const p = [[0, 0, -.12], [0, 0, .13], [side * .28, 0, .06], [side * .3, 0, -.12], [side * .62, 0, .05]];
      const i = p.map(q => add(q, [0, 1, 0], ink, 1, wing));
      indices.push(i[0], i[1], i[2], i[0], i[2], i[3], i[3], i[2], i[4]);
    }
    face([[-.03, 0, .1], [.03, 0, .1], [0, 0, .3]], ink);
  });

  // Nine words per vertex: eight floats and a packed color.
  const data = new Float32Array(vertices.length * 9);
  const tints = new Uint32Array(data.buffer);
  vertices.forEach((v, i) => {
    data.set(v.slice(0, 8), i * 9);
    tints[i * 9 + 8] = v[8];
  });
  return { vertices: data, indices: new Uint32Array(indices), meshes };
}

// How much open sky reaches each point of the canopy. March outward through
// a coarse grid of leaf density, giving the light overhead the most weight.
function skyLight({ vertices }) {
  const cell = 25, nx = 44, ny = 36, nz = 44;
  const index = (x, y, z) => (z * ny + y) * nx + x;
  const density = new Float32Array(nx * ny * nz);
  for (const v of vertices) {
    if (!v.leaf) continue;
    const x = Math.floor((v.x + 50) / cell), y = Math.floor((v.y + 50) / cell), z = Math.floor((v.z + 550) / cell);
    if (x >= 0 && x < nx && y >= 0 && y < ny && z >= 0 && z < nz) density[index(x, y, z)] += .0075;
  }
  const rays = [[0, -1, 0, 2], [1, -1, 0, 1], [-1, -1, 0, 1], [0, -1, 1, 1], [0, -1, -1, 1],
    [1, 0, 0, .5], [-1, 0, 0, .5], [0, 0, 1, .5], [0, 0, -1, .5], [0, 1, 0, .4]];
  const total = rays.reduce((sum, ray) => sum + ray[3], 0);
  const light = new Float32Array(density.length);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const here = index(x, y, z);
        let sum = 0;
        for (let r = 0; r < rays.length; r++) {
          const ray = rays[r], step = index(ray[0], ray[1], ray[2]);
          let a = x, b = y, c = z, at = here, depth = density[here] * .3;
          for (let i = 0; i < 8; i++) {
            a += ray[0];
            b += ray[1];
            c += ray[2];
            if (a < 0 || a >= nx || b < 0 || b >= ny || c < 0 || c >= nz) break;
            depth += density[at += step];
          }
          sum += ray[3] * Math.exp(-depth);
        }
        light[here] = sum / total;
      }
    }
  }
  return vertex => {
    const x = Math.max(0, Math.min(nx - 1.001, (vertex.x + 50) / cell - .5));
    const y = Math.max(0, Math.min(ny - 1.001, (vertex.y + 50) / cell - .5));
    const z = Math.max(0, Math.min(nz - 1.001, (vertex.z + 550) / cell - .5));
    const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z);
    const u = x - a, v = y - b, at = index(a, b, c);
    const row = i => light[i] * (1 - u) + light[i + 1] * u;
    const slice = i => row(i) * (1 - v) + row(i + nx) * v;
    return slice(at) * (1 - z + c) + slice(at + nx * ny) * (z - c);
  };
}

// Lay out the tree's mesh for the GPU. Rest positions stay in the tree's own
// units until the wind has moved them.
function packTree(model) {
  const { vertices, triangles, flowers } = model;
  const count = vertices.length;
  const rest = new Float32Array(count * 12), words = new Uint32Array(rest.buffer);
  const paint = new Float32Array(count * 6), colors = new Uint32Array(paint.buffer);
  const normals = new Float32Array(count * 3);

  for (let i = 0; i < triangles.length; i += 3) {
    const a = vertices[triangles[i]], b = vertices[triangles[i + 1]], c = vertices[triangles[i + 2]];
    const ux = b.x - a.x, uy = a.y - b.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = a.y - c.y, vz = c.z - a.z;
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    // The two halves of a leaf or petal wind in opposite directions. Point
    // them the same way so their shared vein doesn't cancel out.
    let facing = 1;
    if (a.flower) {
      const { normal } = flowers[a.flower - 1];
      facing = x * normal.x - y * normal.y + z * normal.z;
    } else if (!a.surface) facing = y;
    if (facing < 0) [x, y, z] = [-x, -y, -z];
    for (let j = 0; j < 3; j++) {
      const at = triangles[i + j] * 3;
      normals[at] += x;
      normals[at + 1] += y;
      normals[at + 2] += z;
    }
  }

  // The model roughens its bark one vertex at a time. The valley's lights
  // turn that into a rope, so even out each ring and leave the fine grain to
  // the shader.
  const even = new Float32Array(count * 7);
  for (let i = 0; i < triangles.length; i += 3) {
    if (!vertices[triangles[i]].surface?.bark) continue;
    for (let j = 0; j < 9; j++) {
      const at = triangles[i + j % 3] * 7, near = triangles[i + Math.floor(j / 3)];
      const { r, g, b } = vertices[near];
      const x = normals[near * 3], y = normals[near * 3 + 1], z = normals[near * 3 + 2];
      const length = Math.hypot(x, y, z) || 1;
      even[at] += r;
      even[at + 1] += g;
      even[at + 2] += b;
      even[at + 3]++;
      even[at + 4] += x / length;
      even[at + 5] += y / length;
      even[at + 6] += z / length;
    }
  }

  // Motion 0 never moves. The next ones hold each flower to its site while
  // it grows. Leaves and petals follow, one entry for each.
  const motions = [Array(16).fill(0)];
  const spot = p => [p.x, p.y, p.z];
  for (const site of flowers) motions.push([...spot(site), 0, ...Array(12).fill(0)]);
  const known = new Map();
  function motionOf(v) {
    const key = v.petal ?? v.leaf ?? v.shoot;
    if (!key) return v.flower;
    if (!known.has(key)) {
      known.set(key, motions.length);
      if (v.petal) {
        const { site, radial, side, phase, speed } = v.petal;
        motions.push([...spot(site), 2, ...spot(site.normal), phase, ...spot(radial), speed, ...spot(side), 0]);
      } else {
        const { x, y, z, c, s, phase, speed } = v.leaf ?? { ...v.shoot, c: 0, s: 0, phase: 0, speed: 0 };
        motions.push([...spot(v.shoot), 1, x, y, z, phase, c, 0, s, speed, 0, 0, 0, 0]);
      }
    }
    return known.get(key);
  }

  const light = skyLight(model);
  const byte = c => Math.max(0, Math.min(255, Math.round(c)));
  for (let i = 0; i < count; i++) {
    const v = vertices[i], { surface } = v, at = i * 12, p = i * 6;
    const [from, start] = surface?.bark ? [even, i * 7 + 4] : [normals, i * 3];
    const x = from[start], y = from[start + 1], z = from[start + 2];
    const length = Math.hypot(x, y, z) || 1;
    rest[at] = v.x;
    rest[at + 1] = v.y;
    rest[at + 2] = v.z;
    words[at + 3] = motionOf(v);
    rest[at + 4] = x / length;
    rest[at + 5] = y / length;
    rest[at + 6] = z / length;
    words[at + 7] = v.flower;
    rest[at + 8] = v.flex ?? 0;
    rest[at + 9] = v.edge ?? 0;
    rest[at + 10] = v.lift ?? 0;
    let { r, g, b } = v;
    const shared = even[i * 7 + 3];
    if (shared) [r, g, b] = [even[i * 7] / shared, even[i * 7 + 1] / shared, even[i * 7 + 2] / shared];
    colors[p] = (byte(r) | byte(g) << 8 | byte(b) << 16 | byte(255 * light(v)) << 24) >>> 0;
    if (surface) {
      paint[p + 1] = surface.u ?? 0;
      paint[p + 2] = surface.v ?? 0;
      paint[p + 3] = surface.grain ?? 0;
      paint[p + 4] = surface.gloss ?? 0;
    }
    paint[p + 5] = surface ? surface.bark ? 0 : -1 : v.flower ? 2 : 1;
  }

  // Flowers come last and in order, so each message count is a prefix.
  const ends = Array(flowers.length + 1).fill(0);
  for (let i = 0; i < triangles.length; i += 3) ends[vertices[triangles[i]].flower] = i + 3;
  for (let i = 1; i < ends.length; i++) ends[i] = Math.max(ends[i], ends[i - 1]);
  return { rest, paint, motions: new Float32Array(motions.flat()), indices: new Uint32Array(triangles), ends };
}
