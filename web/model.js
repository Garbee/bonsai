// Extend the planted silhouette into the third dimension without consuming
// any randomness from the layout or changing the saved message order.
function modelBonsai(tree) {
  const layout = randomRange(tree.seed ^ 0x3d);
  const random = randomRange(tree.seed ^ 0xa55a);
  const vertices = [], triangles = [];
  const turn = Math.PI * 2;

  function vertex(x, y, z, color, light = 1, surface = null, flower = 0) {
    const [r, g, b] = color;
    return vertices.push({ x, y, z, r: r * light, g: g * light, b: b * light, surface, flower }) - 1;
  }

  // Connect successive rings of the bowl or a branch.
  function band(start, count) {
    for (let j = 0; j < count; j++) {
      const a = start + j, b = start + (j + 1) % count;
      triangles.push(a, b, b - count, b - count, a - count, a);
    }
  }

  // Low, rounded volumes for the shaded insides of the pads and the stones.
  function mound(x, y, z, rx, ry, rz, color, stone = false) {
    const sides = 14;
    for (const dy of [-1, -.91, -.66, 0, .66, 1]) {
      const start = vertices.length;
      for (let j = 0; j < sides; j++) {
        const angle = j * turn / sides, radius = Math.sqrt(1 - dy * dy);
        const dx = Math.cos(angle) * radius, dz = Math.sin(angle) * radius;
        const r = dy === 1 || dy === -1 ? 1 : random(.87, 1.13);
        const surface = {
          normal: unit(dx, dy, dz), grain: stone ? .46 : .68,
          u: x + (dx + dy) * rx, v: z + (dy + dz) * ry,
        };
        vertex(x + rx * dx * r, y + ry * dy * r, z + rz * dz * r,
          color, stone ? .89 - dy * .19 : .93, surface);
      }
      if (dy > -1) band(start, sides);
    }
  }

  function pot() {
    const jade = [44, 113, 111], gold = [240, 187, 100], moss = [70, 88, 36];
    const clay = [204, 99, 57], china = [248, 241, 222], cobalt = [43, 77, 140];
    const festive = festiveHolder(tree.holder);
    function festiveProfile({ foot, base, shoulder, lip, body, rim, trim }) {
      return [
        [foot - 5, 743, rim, .4], [foot, 738, rim, .8], [foot, 722, rim, 1],
        [foot - 5, 719, rim, .45], [base - 12, 714, body, .49], [base, 705, body, .87],
        [shoulder, 645, body, 1.18], [shoulder, 643, body, .37],
        [lip - 4, 642, trim, .85], [lip, 638, trim, 1.2], [lip, 634, rim, .74],
        [lip, 622, rim, 1.25], [lip - 3, 619, trim, 1.2], [304, 619, rim, 1],
        [301, 621, trim, 1], [300, 636, rim, .45],
      ];
    }
    // Sweep each cross section from the foot up to the inside of the lip.
    const rectangular = tree.holder === "terracotta";
    const profile = festive ? festiveProfile(festive) : rectangular ? [
      [250, 727, clay, .36], [267, 721, clay, .58], [268, 713, clay, .85],
      [259, 710, clay, .4], [272, 707, clay, .65], [275, 701, clay, 1.15],
      [276, 697, clay, .9], [293, 657, clay, 1], [295, 649, clay, .55],
      [323, 647, clay, .65], [333, 642, clay, .95], [336, 621, clay, 1.1],
      [333, 618, clay, 1.36], [306, 618, clay, 1.1], [300, 636, clay, .38],
    ] : tree.holder === "porcelain" ? [
      [173, 755, cobalt, .42], [177, 748, cobalt, .86], [148, 736, cobalt, 1.25],
      [141, 720, cobalt, .52], [189, 714, china, .55], [239, 701, china, .8],
      [260, 691, cobalt, .82], [267, 687, cobalt, 1], [271, 685, china, .9],
      [283, 678, china, 1], [286, 676, cobalt, 1], [290, 673, cobalt, 1],
      [294, 670, china, 1], [313, 649, china, .98], [323, 635, china, .82],
      [330, 633, cobalt, .85], [332, 625, cobalt, 1.2], [328, 620, china, 1.1],
      [309, 620, china, 1], [305, 621, cobalt, 1], [300, 636, cobalt, .42],
    ] : [
      [192, 750, jade, .26], [203, 746, jade, .52], [205, 726, jade, .45],
      [218, 725, gold, .68], [238, 720, jade, .42], [270, 708, jade, .75],
      [295, 682, jade, 1], [308, 650, jade, .62], [308, 646, jade, .28],
      [321, 645, gold, .86], [323, 641, gold, 1], [324, 640, jade, .9],
      [328, 626, jade, 1], [326, 620, jade, 1.35], [306, 620, jade, .9],
      [303, 625, gold, 1], [300, 636, jade, .35],
    ];
    // Closely spaced rings carry the uneven moss and shadows between the roots.
    for (let r = 298; r > 0; r -= 9) {
      profile.push([r, 593 + 38 * (r / 298) ** 2, moss, Math.min(1, .54 + (298 - r) / 36)]);
    }
    profile.push([0, 593, moss, .6]);
    const count = 112;
    const foot = [];
    for (const [i, [radius, y, color, light]] of profile.entries()) {
      const start = vertices.length;
      const ground = color === moss;
      const metal = color === gold || color === festive?.trim;
      const gloss = ground || rectangular ? 0 : metal ? 1.4 : light ** 2;
      for (let j = 0; j < count; j++) {
        const x = Math.cos(j * turn / count), z = Math.sin(j * turn / count);
        // A superellipse gives the clay tray flat sides and rounded corners.
        const r = rectangular ? radius / (x ** 6 + z ** 6) ** (1 / 6) : radius;
        const normal = ground ? unit(x * .2, -1, z * .3)
          : rectangular ? unit(x ** 5, 0, z ** 5 / .65) : unit(x, 0, z / .65);
        const u = r * x, v = r * z * .65;
        const height = ground && r ? y + random(-3, 3) : y;
        vertex(500 + u, height, v, color, light, {
          normal, gloss, grain: ground ? .72 : rectangular ? .13 : .08,
          u: ground ? u * 1.6 : j * 16, v: ground ? v * 1.6 : y * 1.8,
        });
        if (!i) foot.push(vertices.at(-1));
      }
      if (i) band(start, count);
    }
    if (festive) {
      wrapPattern(festive, (color, points) => {
        const start = vertices.length;
        for (const { x, y, z } of points) {
          vertex(500 + x, 675 + y, z * .65, color, 1.07, { normal: unit(x, 0, z / .65), gloss: .6 });
        }
        for (let i = 2; i < points.length; i++) triangles.push(start, start + i - 1, start + i);
      });
    }
    return foot;
  }

  function unit(x, y, z) {
    const length = Math.hypot(x, y, z) || 1;
    return { x: x / length, y: y / length, z: z / length };
  }

  function cross(a, b) {
    return unit(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }

  function wood(joints, count, tension = .5) {
    const line = sampleBranch(joints, tension, count > 20 ? 17 : count > 10 ? 8 : 4);
    const grain = Array.from({ length: count }, () => random(.8, 1.15));
    const twist = random(-.5, .5);
    let distance = random(0, 256);
    let axis = { x: 0, y: 0, z: 1 };
    for (const [i, p] of line.entries()) {
      const a = line[i - 1] || p, b = line[i + 1] || p;
      distance += Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
      const tangent = unit(b.x - a.x, b.y - a.y, b.z - a.z);
      const side = cross(tangent, axis);
      axis = cross(side, tangent);
      const start = vertices.length;
      for (let j = 0; j < count; j++) {
        const offset = j * turn / count;
        const angle = offset + twist * Math.sin(i * .13) + .09 * Math.sin(i * .29);
        const c = Math.cos(angle), s = Math.sin(angle);
        const x = axis.x * c + side.x * s;
        const y = axis.y * c + side.y * s;
        const z = axis.z * c + side.z * s;
        // Uneven flutes swell and recede as they wind around the trunk.
        const ridge = Math.sin(angle * 5 + i * .19) + .54 * Math.sin(offset * 9 - i * .21);
        const radius = p.r * (.7 + .3 * grain[j] + .074 * ridge) * random(.97, 1.03);
        vertex(p.x + radius * x, p.y + radius * y, p.z + radius * z,
          [126, 88, 62], grain[j] * (1 + .16 * ridge) * random(.88, 1.12), {
            normal: { x, y, z }, grain: .67, u: 256 * j / count, v: distance * .24,
          });
      }
      if (i) band(start, count);
    }
  }

  const greens = [
    [15, 44, 34], [23, 66, 40], [37, 91, 46], [57, 113, 50],
    [86, 136, 52], [116, 156, 54], [153, 178, 66], [193, 202, 92],
  ];

  // Stagger the leaves up a shoot. Each blade arches over its central vein,
  // with one half catching more sky light than the other.
  function spray(x, y, z, size, tone, count, bearing, slope, flexible = true) {
    const reach = Math.sqrt(1 - slope * slope) * size;
    const sx = Math.cos(bearing) * reach, sy = -size * slope, sz = Math.sin(bearing) * reach;
    const stem = vertex(x + sx, y + sy, z + sz, greens[2]);
    const shoot = { x, y, z };
    if (flexible) vertices[stem].shoot = shoot;
    const left = vertex(x - Math.sin(bearing), y, z + Math.cos(bearing), greens[0]);
    const right = vertex(x + Math.sin(bearing), y, z - Math.cos(bearing), greens[0]);
    triangles.push(stem, left, right);
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const angle = bearing + i * 2.4 + random(-.4, .4);
      const c = Math.cos(angle), s = Math.sin(angle);
      const rise = random(-.48, .87) + slope * .26;
      const length = size * random(.62, 1.13);
      const width = length * random(.18, .31);
      const roll = random(-.75, .75);
      const color = greens[Math.max(0, Math.min(7, Math.round(
        tone + t * 1.8 + rise + random(-.9, .9))))];
      const ax = x + sx * t, ay = y + sy * t, az = z + sz * t;
      const dx = c * length * .86, dy = -rise * length, dz = s * length * .86;
      const base = vertex(ax, ay, az, color, .49);
      const mid = vertex(ax + dx * .51, ay + dy * .51 - width * .72, az + dz * .51, color, 1.13);
      const tip = vertex(ax + dx, ay + dy, az + dz, color, 1.17);
      for (const side of [-1, 1]) {
        const wx = s * width * side, wy = width * (.31 + roll * side), wz = -c * width * side;
        const light = .89 + side * (.14 + roll * .18);
        const a = vertex(ax + dx * .31 + wx * .8, ay + dy * .31 + wy - width * .51,
          az + dz * .31 + wz * .8, color, light * .76);
        const b = vertex(ax + dx * .66 + wx, ay + dy * .66 + wy - width * .55,
          az + dz * .66 + wz, color, light);
        triangles.push(base, a, mid, a, b, mid, mid, b, tip);
      }
      // The blade and its base travel with the shoot. Only the blade
      // flutters about the vein's attachment point.
      if (flexible) {
        const leaf = { x: ax, y: ay, z: az, c, s, phase: angle, speed: 8 + roll * 3 };
        for (let j = base; j < vertices.length; j++) {
          vertices[j].shoot = shoot;
          vertices[j].leaf = leaf;
        }
      }
    }
  }

  function canopy({ x, y, z, rx, ry, rz }) {
    mound(x, y - ry * .11, z, rx * .71, ry * .69, rz * .71, greens[1]);
    // Spread shoots over the pad, clustering their ends at different heights.
    const shoots = 64;
    for (let i = 0; i < shoots; i++) {
      const dy = (i + .5) * 2 / shoots - 1, span = Math.sqrt(1 - dy * dy);
      const angle = i * 2.4 + random(-.22, .22);
      const dx = Math.cos(angle) * span, dz = Math.sin(angle) * span;
      const r = random(.51, .66);
      const size = random(21, 32);
      spray(x + rx * dx * r, y + ry * dy * .66, z + rz * dz * r,
        size, 2.24 - dy * 2.1 + random(-.85, .85), 12, angle, .14 - .72 * dy);
    }
  }

  // Give each message its own stream so changes in the foliage or the
  // number of petals on one bloom can't change any other bloom.
  function blossom(site, index) {
    const { x, y, z, normal } = site;
    const vary = randomRange(tree.seed ^ Math.imul(index + 1, 0x9e3779b9));
    const count = Math.floor(vary(5, 10));
    const double = vary(0, 1) < .4;
    const phase = vary(0, turn);
    const step = turn / count;

    // A more tightly cupped flower has less reach across the canopy.
    const tilt = vary(.14, .54);
    const length = vary(29, 35);
    const radius = length * Math.cos(tilt);
    const cup = length * Math.sin(tilt);
    const width = radius * step * vary(.3, .43);
    const shade = vary(-12, 12);
    const rose = [169, 31 + shade, 68 + shade];
    const blush = [255, 145 + shade, 158 + shade];
    const tip = [255, 227 + shade, 217 + shade];

    const right = unit(normal.z, 0, -normal.x);
    const down = cross(normal, right);
    function point(u, v, height, color, light = 1) {
      return vertex(x + right.x * u + down.x * v + normal.x * height,
        y + down.y * v + normal.y * height,
        z + right.z * u + down.z * v + normal.z * height, color, light, null, index + 1);
    }

    // Move the shoulders and the center of the tip relative to each
    // other for pointed, rounded or deeply notched petals.
    const notch = vary(-.19, .19);
    const shoulder = 1 + Math.min(0, notch);
    const outline = [
      [0, 0, 0, rose], [-.65, .32, .22, rose], [-1, .62, .55, blush],
      [-.92, shoulder * .82, .76, tip], [-.68, shoulder * .95, .94, tip],
      [-.34, shoulder, 1, tip], [0, 1 - Math.max(0, notch), .83, tip],
      [.34, shoulder, 1, tip], [.68, shoulder * .95, .94, tip],
      [.92, shoulder * .82, .76, tip], [1, .62, .55, blush], [.65, .32, .22, rose],
    ];
    function petal(angle, reach, span, lift) {
      angle += vary(-.04, .04);
      reach *= vary(.94, 1.06);
      lift += vary(-2, 2);
      const c = Math.cos(angle), s = Math.sin(angle);
      // Bend in the petal's own plane, with a little give across its width.
      const radial = { x: c * right.x + s * down.x, y: s * down.y, z: c * right.z + s * down.z };
      const motion = {
        site, radial, side: cross(normal, radial), phase: angle, speed: 7 + 1.4 * Math.sin(3 * angle),
      };
      function petalPoint(u, v, height, color, light) {
        const id = point(c * v * reach - s * u * span, s * v * reach + c * u * span, height, color, light);
        // The rim catches more wind than the fold near the flower's heart.
        const p = vertices[id];
        p.petal = motion;
        p.flex = v * v * reach;
        p.edge = v * u * span;
        p.lift = v * height;
        return id;
      }
      // A shallow fold runs up the middle, with one edge curling up over
      // its neighbor. Thin, pale margins catch light around the rim.
      const center = petalPoint(0, .44, lift * .12, blush);
      const inner = [], rim = [];
      for (const [u, v, h, color] of outline) {
        const height = h * lift + u * 2.7;
        inner.push(petalPoint(u * .76, v * .76, height * .45, v < .48 ? rose : blush, 1 - u * .13));
        rim.push(petalPoint(u, v, height, color, 1 - u * .06));
      }
      for (let i = 0; i < rim.length; i++) {
        const j = (i + 1) % rim.length;
        triangles.push(center, inner[i], inner[j], inner[i], rim[i], rim[j], inner[i], rim[j], inner[j]);
      }
    }

    const stem = point(0, 0, -30, greens[1]);
    const heart = point(0, 0, 9, [255, 238, 115]);
    const ring = [];
    for (let i = 0; i < count; i++) {
      const angle = phase + i * step;
      const c = Math.cos(angle), s = Math.sin(angle);
      const left = point(c * 4 - s * 3, s * 4 + c * 3, -2, greens[4]);
      const right = point(c * 4 + s * 3, s * 4 - c * 3, -2, greens[2]);
      const sepal = point(c * 13, s * 13, 0, greens[5]);
      triangles.push(stem, left, right, left, sepal, right);

      petal(angle, radius, width, cup);
      // Stagger the shorter inner petals between the outer ones.
      if (double) petal(angle + step / 2, radius * .66, width * .75, cup + 6);

      // Each stamen rises from the center to a bright grain of pollen.
      const r = vary(6, 9), h = vary(9, 13);
      const base = point(c * 4, s * 4, 2, [212, 100, 31]);
      const a = point(c * r - s * 1.5, s * r + c * 1.5, h, [255, 182, 42]);
      const b = point(c * r + s * 1.5, s * r - c * 1.5, h, [255, 229, 81]);
      const pollen = point(c * (r + 2), s * (r + 2), h + 1, [255, 249, 168]);
      const top = point(c * r, s * r, h + 2, [255, 246, 124]);
      triangles.push(base, a, b, a, b, pollen, a, top, pollen, b, top, pollen);
      ring.push(base);
    }
    ring.forEach((a, j) => triangles.push(heart, a, ring[(j + 1) % ring.length]));
  }

  const foot = pot();
  const [base] = tree.trunk;
  for (const [x, z, size] of [[309, 12, 42], [342, 46, 24], [683, 37, 38], [707, 13, 25], [382, -101, 33]]) {
    mound(x, 605, z, size, size * .78, size * .76, [135, 132, 113], true);
  }
  for (let i = 0; i < 290; i++) {
    const angle = random(0, turn), r = Math.sqrt(random(.03, 1));
    spray(500 + Math.cos(angle) * 271 * r, 593 + 31 * r ** 2, Math.sin(angle) * 172 * r,
      random(7, 16), random(.7, 3.8), 7, angle, .65, false);
  }
  for (let i = 0; i < 10; i++) {
    const angle = i * turn / 10 + random(-.17, .17);
    const dx = Math.cos(angle), dz = Math.sin(angle) * .7;
    const reach = random(114, 189);
    wood([
      { x: base.x, y: 534, z: 0, r: 22 },
      { x: base.x + dx * 58, y: random(567, 587), z: dz * 62, r: random(16, 27) },
      { x: base.x + dx * 97 + random(-15, 15), y: 593, z: dz * 97 + random(-18, 18), r: random(8, 16) },
      { x: base.x + dx * reach, y: 614, z: dz * reach, r: 1 },
    ], 17);
  }

  const joints = new Map();
  function extend(p, z) {
    const joint = { ...p, z };
    joints.set(p, joint);
    return joint;
  }
  const depths = [0, 0, layout(45, 92), layout(-104, -44), layout(14, 53), 0];
  const trunk = tree.trunk.map((p, i) => extend(p, depths[i]));
  // A short bough may fork directly from a copy of a trunk joint.
  const trunkAt = p => trunk.find(t => t.x === p.x && t.y === p.y);
  wood(trunk, 92, .74);
  const limbs = tree.branches.map((limb, i) => {
    const origin = trunkAt(limb[0]);
    const end = (i % 2 ? 1 : -1) * layout(90, 165);
    return limb.map((p, j) => extend(p, origin.z + (end - origin.z) * j / (limb.length - 1)));
  });

  const pads = tree.pads.map((pad, i) => {
    const { y, rx, fork } = pad, start = joints.get(fork) || trunkAt(fork);
    const depth = start.z * .68 + (i % 2 ? 1 : -1) * layout(70, 132);
    // Keep the full sweep of each pad inside the canvas, including its tips.
    const scale = Math.min(1, (450 - rx * .82) / Math.hypot(pad.x - 500, depth));
    const x = 500 + (pad.x - 500) * scale, z = depth * scale;
    const joint = { x: (start.x + x) / 2, y: y + random(39, 61),
      z: (start.z + z) / 2, r: Math.min(6, start.r * .8) };
    // Every limb terminates in a pad. Carry its curve right through that
    // last fork to avoid a sharp elbow where the branch turns upward.
    const limb = limbs.find(points => points.at(-1) === start);
    const tip = { x, y, z, r: 1.5 };
    if (limb) {
      const prev = limb.at(-2);
      const bend = { r: start.r * 1.3 };
      for (const k of ["x", "y", "z"]) bend[k] = start[k] * .5 + (prev[k] + joint[k]) * .25;
      wood([...limb.slice(0, -1), bend, joint, tip], 18, .67);
    } else {
      wood([{ ...start, r: Math.min(11, start.r) }, joint, tip], 9, .8);
    }
    for (const side of [-1, 1]) {
      const fork = { x: x + side * rx * random(.27, .57), y: y + random(29, 53),
        z: z + random(-29, 29), r: 3 };
      wood([joint, fork, { x: x + side * rx * .72, y, z: z + side * 29, r: 1 }], 7, .85);
      wood([fork, { x: fork.x - side * 19, y: y + 21, z, r: 1.6 },
        { x: fork.x - side * 10, y, z: z - side * 35, r: .6 }], 5);
    }
    return { ...pad, x, z, rz: rx * .85 };
  });
  pads.forEach(canopy);

  // Find the original leaf pad for each site, then move it with that pad.
  const flowers = tree.flowers.map(({ x, y }, index) => {
    // Alternate sides so a walk around the tree reveals new blooms.
    const face = index % 2 ? -1 : 1;
    let best = Infinity, site, pad;
    for (const [i, original] of tree.pads.entries()) {
      const dx = x - original.x;
      const d = (dx / original.rx) ** 2 + ((y - original.y) / original.ry) ** 2;
      if (d < best) {
        best = d;
        pad = pads[i];
        const depth = Math.sqrt(Math.max(0, 1 - d));
        const normal = unit(dx / pad.rx, (y - pad.y) / pad.ry * .75 - .23, face * Math.max(.5, depth));
        site = { x: pad.x + dx, y, z: pad.z + face * pad.rz * .8 * depth, normal };
      }
    }
    // Reach sites near the edge with a leafy twig, even before they bloom.
    const fork = { x: (pad.x + site.x) / 2, y: (pad.y + y) / 2 + 12, z: (pad.z + site.z) / 2 };
    wood([{ ...fork, r: 2.8 }, { ...site, r: 1.4 }], 5);
    const { normal } = site;
    const bearing = Math.atan2(normal.z, normal.x);
    spray(site.x - 18 * normal.x, y - 18 * normal.y, site.z - 18 * normal.z,
      24, 2 - normal.y, 15, bearing, -normal.y);
    return { x: site.x + normal.x * 24, y: site.y + normal.y * 24, z: site.z + normal.z * 24, normal };
  });
  // Last in the mesh, in message order, so the renderer can stop at the
  // current bloom count without moving or rebuilding the tree.
  flowers.forEach(blossom);
  return { vertices, triangles, flowers, foot };
}
