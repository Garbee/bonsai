// All geometry lives in a 1000 × 800 drawing, independent of screen size.
// Keep the layout's random stream separate from decorative brush strokes.
function randomRange(seed) {
  // Mulberry32 keeps even neighboring seed numbers visually distinct.
  let state = seed;
  return (min, max) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return min + (max - min) * ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function generateBonsai(seed) {
  const random = randomRange(seed);
  // A compact canopy can crowd the last flowers. Try another silhouette
  // from this same stream until even a 24px button fits on a 294px tree.
  let best;
  for (let attempt = 0; attempt < 16; attempt++) {
    const tree = growBranches(random);
    const { sites, spacing } = flowerSites(tree.pads, random);
    if (!best || spacing > best.spacing) best = { ...tree, seed, flowers: sites, spacing };
    if (spacing >= 82) break;
  }
  return best;
}

function growBranches(random) {
  const side = random(0, 1) < .5 ? -1 : 1;
  const base = 500 + random(-65, 65);
  const apex = 500 + side * random(-122, 148);
  const bend = side * random(44, 152);

  // Each joint has a center and a radius. Successive bends alternate sides.
  const trunk = [
    { x: base, y: 626, r: random(60, 77) },
    { x: base + bend * random(-.15, .43), y: 542, r: 49 },
    { x: 500 + bend, y: random(412, 465), r: random(37, 46) },
    { x: 500 - side * random(8, 105), y: random(271, 325), r: 30 },
    { x: apex + side * random(-20, 65), y: random(160, 216), r: 18 },
    { x: apex, y: 82, r: 6 },
  ];
  const branches = [];
  const pads = [];

  // A low, spreading bough supports a series of smaller upward forks.
  function bough(joint, direction, height, reach, slope) {
    const origin = trunk[joint];
    const radius = origin.r * .58;
    const limb = [{ ...origin, r: radius }];
    const count = reach > random(309, 362) ? 3 : 2;
    const spacing = random(95, 135);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const x = 500 + direction * (reach - (count - i - 1) * spacing);
      const y = height + slope * (t - .5) + random(-15, 15);
      const prev = limb.at(-1);
      const span = direction * (x - prev.x) - random(38, 79);
      if (span > 52) {
        const fork = {
          x: prev.x + span * direction,
          y: y + random(69, 95),
          r: radius * (.78 - .54 * t),
        };
        limb.push({
          x: (prev.x + fork.x) / 2,
          y: (prev.y + fork.y) / 2 + (span > 152 ? random(10, 50) : random(-12, 14)),
          r: (prev.r + fork.r) / 2,
        }, fork);
      }
      pads.push({
        x, y, rx: Math.min(random(99, 138), x - 27, 973 - x),
        ry: random(47, 64), fork: limb.at(-1),
      });
    }
    if (limb.length > 1) branches.push(limb);
  }

  bough(2, -side, random(420, 453), random(365, 400), random(-29, 124));
  bough(3, side, random(310, 374), random(322, 398), random(-75, 108));
  bough(3, -side, random(208, 270), random(230, 330), random(-42, 110));
  bough(4, side, random(153, 196), random(207, 313), random(-30, 71));

  // The uppermost fans overlap to form a single, off-center crown.
  for (const direction of [-1, 1]) {
    pads.push({
      x: apex + direction * random(72, 123), y: random(102, 134),
      rx: random(88, 122), ry: random(44, 59), fork: trunk[4],
    });
  }
  pads.push({ x: apex, y: 82, rx: random(104, 136), ry: 59, fork: trunk[5] });

  return { trunk, branches, pads };
}

// Choose the full sequence at planting time. Start on a random leaf pad,
// then fill gaps among the leaves, favoring the center of each pad first.
function flowerSites(pads, random) {
  const candidates = [];
  for (const pad of pads) {
    for (let i = 0; i < 64; i++) {
      const angle = random(0, Math.PI * 2);
      const distance = Math.sqrt(random(0, 1));
      const x = Math.round(pad.x + distance * pad.rx * Math.cos(angle));
      const y = Math.round(pad.y + distance * pad.ry * Math.sin(angle));
      if (x >= 48 && x <= 952 && y >= 48) {
        // Cap the score near the edges so early flowers don't hug the outline.
        candidates.push({ x, y, score: (450 - 220 * distance) ** 2 });
      }
    }
  }

  const first = pads[Math.floor(random(0, pads.length))];
  const sites = [{ x: Math.round(first.x), y: Math.round(first.y) }];
  let next;
  while (sites.length < 25) {
    const { x, y } = sites.at(-1);
    next = candidates[0];
    for (const point of candidates) {
      point.score = Math.min(point.score, (point.x - x) ** 2 + (point.y - y) ** 2);
      if (point.score > next.score) next = point;
    }
    sites.push({ x: next.x, y: next.y });
  }
  // The largest remaining gap can only shrink, so the last is the minimum.
  return { sites, spacing: Math.sqrt(next.score) };
}

// Hermite interpolation keeps the bends and taper consistent in both views.
function sampleBranch(joints, tension = .5, steps = 16) {
  const line = [];
  for (let i = 1; i < joints.length; i++) {
    const b = joints[i - 1], c = joints[i];
    const a = joints[i - 2] || b, d = joints[i + 1] || c;
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      function curve(k) {
        if (k === "z" && b.z === undefined) return 0;
        const start = (c[k] - a[k]) * tension, end = (d[k] - b[k]) * tension;
        return b[k] + (c[k] - b[k]) * t * t * (3 - 2 * t)
          + t * (1 - t) * (start * (1 - t) - end * t);
      }
      line.push({ x: curve("x"), y: curve("y"), z: curve("z"), r: curve("r") });
    }
  }
  line.push({ ...joints.at(-1) });
  return line;
}
