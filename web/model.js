// Extend the planted silhouette into the third dimension without consuming
// any randomness from the layout or changing the saved message order.
function modelBonsai(tree) {
  const layout = randomRange(tree.seed ^ 0x3d);
  const random = randomRange(tree.seed ^ 0xa55a);
  const vertices = [], triangles = [];
  const turn = Math.PI * 2;

  function vertex(x, y, z, color, light = 1, normal = null, flower = 0) {
    const [r, g, b] = color;
    return vertices.push({ x, y, z, r: r * light, g: g * light, b: b * light, normal, flower }) - 1;
  }

  // Connect successive rings of the bowl or a branch.
  function band(start, count) {
    for (let j = 0; j < count; j++) {
      const a = start + j, b = start + (j + 1) % count;
      triangles.push(a, b, b - count, b - count, a - count, a);
    }
  }

  // Low, rounded volumes for the shaded insides of the pads and the stones.
  function mound(x, y, z, rx, ry, rz, color) {
    const sides = 10;
    for (const dy of [-1, -.66, 0, .66, 1]) {
      const start = vertices.length;
      for (let j = 0; j < sides; j++) {
        const angle = j * turn / sides, radius = Math.sqrt(1 - dy * dy);
        const dx = Math.cos(angle) * radius, dz = Math.sin(angle) * radius;
        vertex(x + rx * dx, y + ry * dy, z + rz * dz, color, .8 - dy * .52 - dx * .24);
      }
      if (dy > -1) band(start, sides);
    }
  }

  function pot() {
    const jade = [44, 113, 111], gold = [240, 187, 100], moss = [85, 110, 38];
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
    profile.push([298, 631, moss, .48], [257, 612, moss, 1], [160, 600, moss, .89], [0, 592, moss, .4]);
    const count = 112;
    for (const [i, [radius, y, color, light]] of profile.entries()) {
      const start = vertices.length;
      const glossy = color === jade || color === china || color === cobalt
        || color === festive?.body || color === festive?.rim;
      for (let j = 0; j < count; j++) {
        const x = Math.cos(j * turn / count), z = Math.sin(j * turn / count);
        // A superellipse gives the clay tray flat sides and rounded corners.
        const r = rectangular ? radius / (x ** 6 + z ** 6) ** (1 / 6) : radius;
        const normal = rectangular ? unit(x ** 5, 0, z ** 5) : { x, y: 0, z, gloss: glossy };
        vertex(500 + r * x, y, r * z * .65, color, light, normal);
      }
      if (i) band(start, count);
    }
    if (festive) {
      wrapPattern(festive, (color, points) => {
        const start = vertices.length;
        for (const { x, y, z } of points) {
          vertex(500 + x, 675 + y, z * .65, color, 1.16, unit(x, 0, z));
        }
        for (let i = 2; i < points.length; i++) triangles.push(start, start + i - 1, start + i);
      });
    }
  }

  function unit(x, y, z) {
    const length = Math.hypot(x, y, z) || 1;
    return { x: x / length, y: y / length, z: z / length };
  }

  function cross(a, b) {
    return unit(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }

  function wood(joints, count, tension = .5) {
    const line = sampleBranch(joints, tension, count > 10 ? 9 : 4);
    const grain = Array.from({ length: count }, () => random(.38, 1.32));
    let axis = { x: 0, y: 0, z: 1 };
    for (const [i, p] of line.entries()) {
      const a = line[i - 1] || p, b = line[i + 1] || p;
      const tangent = unit(b.x - a.x, b.y - a.y, b.z - a.z);
      const side = cross(tangent, axis);
      axis = cross(side, tangent);
      const start = vertices.length;
      for (let j = 0; j < count; j++) {
        const angle = j * turn / count + .26 * Math.sin(i * .29) + .54 * Math.sin(i * .11);
        const c = Math.cos(angle), s = Math.sin(angle);
        const x = axis.x * c + side.x * s;
        const y = axis.y * c + side.y * s;
        const z = axis.z * c + side.z * s;
        const radius = p.r * (.89 + .11 * grain[j]) * random(.97, 1.03);
        vertex(p.x + radius * x, p.y + radius * y, p.z + radius * z,
          [159, 94, 54], grain[j] * random(.74, 1.24), { x, y, z });
      }
      if (i) band(start, count);
    }
  }

  const greens = [
    [10, 43, 36], [18, 63, 41], [33, 84, 46], [57, 112, 47],
    [89, 138, 46], [129, 164, 51], [171, 189, 64], [209, 212, 89],
  ];

  // Fold each leaf along its midrib. A spray grows outwards and upwards
  // from a single point, with the lighter new leaves on its upper surface.
  function spray(x, y, z, size, tone, count) {
    const base = vertex(x, y, z, greens[Math.max(0, Math.round(tone) - 1)], .6);
    for (let i = 0; i < count; i++) {
      const angle = random(0, turn), c = Math.cos(angle), s = Math.sin(angle);
      const rise = random(-.36, 1);
      const reach = Math.sqrt(1 - rise * rise) * size * random(.68, 1.15);
      const dx = c * reach, dy = -rise * size * .74, dz = s * reach;
      const width = size * random(.18, .34);
      const color = greens[Math.max(0, Math.min(7, Math.round(tone + rise * 2 + random(-1, 1))))];
      const tip = vertex(x + dx, y + dy, z + dz, color, 1.12);
      for (const sign of [-1, 1]) {
        const edge = vertex(x + dx * .55 + s * width * sign, y + dy * .55 + width * .24,
          z + dz * .55 - c * width * sign, color, sign === 1 ? .72 : 1.13);
        triangles.push(base, tip, edge);
      }
    }
  }

  function canopy({ x, y, z, rx, ry, rz }) {
    mound(x, y, z, rx * .78, ry * .7, rz * .78, greens[2]);
    // A spiral on an ellipsoid distributes the sprays over all sides.
    for (let i = 0; i < 40; i++) {
      const dy = i / 20 - 1, span = Math.sqrt(1 - dy * dy);
      const angle = i * 2.4 + random(-.18, .18);
      const dx = Math.cos(angle) * span, dz = Math.sin(angle) * span;
      spray(x + rx * dx * .77, y + ry * dy * .7, z + rz * dz * .77,
        random(27, 39), 2.65 - dy * 2.6 - dx * .94 + random(-.7, .7), 27);
    }
  }

  // Give each message its own stream so changes in the foliage or the
  // number of petals on one bloom can't change any other bloom.
  function blossom({ x, y, z, normal }, index) {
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
    const rose = [190, 45 + shade, 78 + shade];
    const blush = [255, 152 + shade, 163 + shade];
    const tip = [255, 222 + shade, 212 + shade];

    const right = unit(normal.z, 0, -normal.x);
    const down = cross(normal, right);
    function point(u, v, height, color) {
      return vertex(x + right.x * u + down.x * v + normal.x * height,
        y + down.y * v + normal.y * height,
        z + right.z * u + down.z * v + normal.z * height, color, 1, null, index + 1);
    }

    // Move the shoulders and the center of the tip relative to each
    // other for pointed, rounded or deeply notched petals.
    const notch = vary(-.19, .19);
    const shoulder = 1 + Math.min(0, notch);
    const outline = [
      [0, 0, 0, rose], [-.65, .32, .22, rose], [-1, .62, .55, blush],
      [-.8, shoulder * .89, .85, tip], [-.37, shoulder, 1, tip],
      [0, 1 - Math.max(0, notch), .83, notch > 0 ? blush : tip],
      [.37, shoulder, 1, tip], [.8, shoulder * .89, .85, tip],
      [1, .62, .55, blush], [.65, .32, .22, rose],
    ];
    function petal(angle, reach, span, lift) {
      angle += vary(-.04, .04);
      reach *= vary(.94, 1.06);
      lift += vary(-2, 2);
      const c = Math.cos(angle), s = Math.sin(angle);
      const center = point(c * reach * .54, s * reach * .54, lift * .21, blush);
      const rim = outline.map(([u, v, h, color]) => point(
        c * v * reach - s * u * span, s * v * reach + c * u * span, h * lift, color));
      rim.forEach((a, j) => triangles.push(center, a, rim[(j + 1) % rim.length]));
    }

    const stem = point(0, 0, -30, greens[1]);
    const heart = point(0, 0, 9, [255, 216, 65]);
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
      const r = vary(6, 9), h = vary(8, 12);
      const base = point(c * 5, s * 5, 2, [179, 55, 26]);
      const a = point(c * r - s * 1.4, s * r + c * 1.4, h, [255, 172, 35]);
      const b = point(c * r + s * 1.4, s * r - c * 1.4, h, [255, 219, 76]);
      const pollen = point(c * (r + 1.7), s * (r + 1.7), h + 1, [255, 249, 168]);
      triangles.push(base, a, b, a, b, pollen);
      ring.push(base);
    }
    ring.forEach((a, j) => triangles.push(heart, a, ring[(j + 1) % ring.length]));
  }

  pot();
  const [base] = tree.trunk;
  for (const [x, z, size] of [[309, 12, 42], [342, 46, 24], [683, 37, 38], [707, 13, 25], [382, -101, 33]]) {
    mound(x, 607, z, size, size * .78, size * .76, [130, 128, 101]);
  }
  for (let i = 0; i < 290; i++) {
    const angle = random(0, turn), r = Math.sqrt(random(.03, 1));
    spray(500 + Math.cos(angle) * 271 * r, 591 + 29 * r ** 2, Math.sin(angle) * 172 * r,
      random(12, 26), random(.7, 3.8), 10);
  }
  for (let i = 0; i < 10; i++) {
    const angle = i * turn / 10;
    const dx = Math.cos(angle), dz = Math.sin(angle) * .67;
    wood([
      { x: base.x, y: 552, z: 0, r: 26 },
      { x: base.x + dx * 63, y: 585, z: dz * 63, r: random(15, 25) },
      { x: base.x + dx * 123, y: 598, z: dz * 123, r: random(8, 14) },
      { x: base.x + dx * 198, y: 616, z: dz * 198, r: 1 },
    ], 12);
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
  for (const [i, limb] of tree.branches.entries()) {
    const origin = trunkAt(limb[0]);
    const end = (i % 2 ? 1 : -1) * layout(90, 165);
    wood(limb.map((p, j) => extend(p, origin.z + (end - origin.z) * j / (limb.length - 1))), 18);
  }

  const pads = tree.pads.map((pad, i) => {
    const { y, rx, fork } = pad, start = joints.get(fork) || trunkAt(fork);
    const depth = start.z * .68 + (i % 2 ? 1 : -1) * layout(70, 132);
    // Keep the full sweep of each pad inside the canvas, including its tips.
    const scale = Math.min(1, (450 - rx * .82) / Math.hypot(pad.x - 500, depth));
    const x = 500 + (pad.x - 500) * scale, z = depth * scale;
    const joint = { x: (start.x + x) / 2, y: y + 54, z: (start.z + z) / 2, r: 5 };
    wood([{ ...start, r: Math.min(11, start.r) }, joint, { x, y, z, r: 2 }], 9);
    for (const side of [-1, 1]) {
      wood([joint, { x: x + side * rx * .5, y: y + 48, z, r: 3 },
        { x: x + side * rx * .72, y, z: z + side * 29, r: 1 }], 6);
    }
    return { ...pad, x, z, rz: rx * .85 };
  });
  pads.forEach(canopy);

  // Find the original leaf pad for each site, then move it with that pad.
  const flowers = tree.flowers.map(({ x, y }, index) => {
    // Alternate sides so a walk around the tree reveals new blooms.
    const face = index % 2 ? -1 : 1;
    let best = Infinity, site;
    for (const [i, pad] of tree.pads.entries()) {
      const dx = x - pad.x;
      const d = (dx / pad.rx) ** 2 + ((y - pad.y) / pad.ry) ** 2;
      if (d < best) {
        best = d;
        const p = pads[i];
        const depth = Math.sqrt(Math.max(0, 1 - d));
        const normal = unit(dx / p.rx, (y - p.y) / p.ry * .75 - .23, face * Math.max(.5, depth));
        site = { x: p.x + dx, y, z: p.z + face * p.rz * .8 * depth, normal };
      }
    }
    spray(site.x, site.y, site.z, 27, 3, 16);
    const { normal } = site;
    return { x: site.x + normal.x * 24, y: site.y + normal.y * 24, z: site.z + normal.z * 24, normal };
  });
  // Last in the mesh, in message order, so the renderer can stop at the
  // current bloom count without moving or rebuilding the tree.
  flowers.forEach(blossom);
  return { vertices, triangles, flowers };
}
