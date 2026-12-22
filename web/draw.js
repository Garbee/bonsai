function brushes(ctx) {
  function fill(color, stroke, width, path) {
    ctx.fillStyle = color;
    ctx.fill(path);
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke(path);
    }
  }

  function oval(x, y, rx, ry, color, stroke, width) {
    const path = new Path2D();
    path.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    fill(color, stroke, width, path);
  }

  return { fill, oval };
}

function drawHolder(ctx, holder, random) {
  const { fill, oval } = brushes(ctx);
  const ink = "#30291c";

  function glaze(...colors) {
    const gradient = ctx.createLinearGradient(190, 0, 810, 0);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    return gradient;
  }

  // Give every finish the same number of flecks so the subsequent bark and
  // foliage still use exactly the original sequence of brush strokes.
  function bowl(path, color) {
    const shape = new Path2D(path);
    fill(color, ink, 4, shape);
    ctx.save();
    ctx.clip(shape);
    const shade = ctx.createLinearGradient(0, 680, 0, 775);
    shade.addColorStop(0, "#091c1eca");
    shade.addColorStop(.38, "#ffffff09");
    shade.addColorStop(.83, "#1518136e");
    shade.addColorStop(1, "#080c0aee");
    fill(shade, null, 0, shape);
    for (let i = 0; i < 3800; i++) {
      ctx.fillStyle = i % 2 ? "#ffe4a92b" : "#081a1a3b";
      ctx.fillRect(random(193, 807), random(690, 773), random(.5, 3), random(.5, 2));
    }
    ctx.restore();
  }

  if (holder === "terracotta") {
    const clay = glaze("#753421", "#d27749", "#cf6a40", "#b35030", "#69291d");
    const edge = glaze("#9a4329", "#ffb779", "#e48250", "#b35030");
    fill(clay, ink, 4, new Path2D("M239 744 H761 L766 777 L749 788 H251 L234 777Z"));
    fill("#53271c", null, 0, new Path2D("M234 775 H766 L749 786 H251Z"));
    bowl("M190 658 H810 L772 759 L750 770 H250 L228 759Z", clay);
    fill("#5c211c66", null, 0, new Path2D("M210 681 L242 700 L251 768 L229 757Z M790 681 L758 700 L749 768 L771 757Z"));
    fill("#84362252", "#e39361", 3, new Path2D("M268 710 H732 L723 753 H277Z"));
    fill(clay, ink, 4, new Path2D("M164 653 H836 L829 678 L795 696 H205 L171 678Z"));
    fill(edge, ink, 3, new Path2D("M164 653 L209 622 H791 L836 653 L799 677 H201Z"));
    fill("#41231a", "#783221", 3, new Path2D("M192 651 L220 629 H780 L808 651 L783 671 H217Z"));
    return;
  }

  if (holder === "porcelain") {
    const cobalt = glaze("#131e3e", "#3866a1", "#21477e", "#111934");
    const china = glaze("#736f6b", "#f1e6cf", "#fffdf1", "#ebe2d2", "#a4a6ad", "#625f62");
    fill(cobalt, ink, 4, new Path2D("M350 739 H650 Q646 761 673 777 C663 797 337 797 327 777 Q354 761 350 739Z"));
    bowl("M177 656 C210 741 354 770 500 770 S790 741 823 656Z", china);
    fill(cobalt, null, 0, new Path2D("M210 692 C310 745 690 745 790 692 C695 756 305 756 210 692"));
    fill(cobalt, null, 0, new Path2D("M233 714 C338 760 662 760 767 714 C649 778 351 778 233 714"));
    oval(500, 657, 330, 47, cobalt, ink, 3);
    oval(500, 652, 328, 41, china, "#23467c", 3);
    oval(500, 652, 307, 31, "#33261b", "#31558c", 4);
    return;
  }

  const festive = festiveHolder(holder);
  if (festive) {
    const { foot, base, shoulder, lip, body, rim, trim } = festive;
    function finish(rgb) {
      return glaze(...[.45, .97, 1.16, .89, .68, .38].map(light =>
        `rgb(${rgb.map(c => c * light)})`));
    }
    const edge = finish(rim), metal = finish(trim);
    fill(edge, ink, 4, new Path2D(`M${500 - foot} 729 h${2 * foot} v42
      c0 23 ${-2 * foot} 23 ${-2 * foot} 0Z`));
    bowl(`M${500 - shoulder} 660 H${500 + shoulder} L${500 + base} 731
      C${500 + base - 16} 783 ${500 - base + 16} 783 ${500 - base} 731Z`, finish(body));
    wrapPattern(festive, (color, points) => {
      if (points[0].z < 0) return;
      const path = new Path2D();
      for (const { x, y, z } of points) path.lineTo(500 + x, 702 + y + z * .11);
      fill(`rgb(${color})`, null, 0, path);
    });
    oval(500, 664, lip, 40, metal, ink, 3);
    oval(500, 658, lip, 40, edge, ink, 3);
    oval(500, 650, lip, 39, edge, metal, 5);
    oval(500, 651, 301, 31, "#33261b", metal, 4);
    return;
  }

  const ceramic = glaze("#142e2d", "#216364", "#438080", "#236666", "#163f40", "#102527");
  for (const x of [300, 700]) {
    ctx.fillStyle = "#193637";
    ctx.beginPath();
    ctx.roundRect(x - 42, 759, 84, 30, 7);
    ctx.fill();
    ctx.fillStyle = "#584530";
    ctx.fillRect(x - 36, 785, 72, 5);
  }
  bowl("M191 669 Q210 756 266 764 C378 778 622 778 734 764 Q790 756 809 669Z", ceramic);
  const rim = new Path2D("M181 657 H819 L816 674 C796 716 204 716 184 674Z");
  fill(ceramic, ink, 4, rim);
  fill("#dca759", null, 0, new Path2D("M187 673 C227 707 773 707 813 673 C783 712 217 712 187 673"));
  oval(500, 657, 319, 35, glaze("#255258", "#9bb7a1", "#395e56"), ink, 3);
  oval(500, 657, 301, 26, "#33261b", "#eed8a0", 3);
}

function drawBonsai(canvas, tree, crown) {
  let ctx = canvas.getContext("2d");
  const random = randomRange(tree.seed ^ 0xa55a);
  function prepare() {
    ctx.setTransform(canvas.width / 1000, 0, 0, canvas.height / 800, 0, 0);
    ctx.clearRect(0, 0, 1000, 800);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    return brushes(ctx);
  }
  let { fill, oval } = prepare();

  // Interpolate both the centerline and thickness through each timber joint.
  // The bark and its highlights follow the same curve as the wood underneath.
  function wood(joints, tension = .5) {
    const line = sampleBranch(joints, tension);
    for (let i = 0; i < line.length - 1; i++) line[i].r *= random(.95, 1.05);
    const last = line.length - 1;
    line.forEach((point, i) => {
      const a = line[Math.max(0, i - 3)], b = line[Math.min(last, i + 3)];
      const dx = b.x - a.x, dy = b.y - a.y;
      const scale = point.r / (Math.hypot(dx, dy) || 1);
      point.nx = -dy * scale;
      point.ny = dx * scale;
    });

    function ribbon(color, center, width, wave = 0, start = 0, end = last) {
      const shape = new Path2D();
      const phase = random(0, 6);
      for (const side of [-1, 1]) {
        for (let i = start; i <= end; i++) {
          const k = side < 0 ? i : end - i + start;
          const p = line[k];
          const taper = end - start < last ? Math.sin((i - start) / (end - start) * Math.PI) : 1;
          const offset = center + wave * Math.sin(k * .18 + phase) + side * width * taper;
          shape.lineTo(p.x + p.nx * offset, p.y + p.ny * offset);
        }
      }
      fill(color, null, 0, shape);
    }
    ribbon("#34231d", 0, 1);
    ribbon("#633823", -.03, .84, .06);
    ribbon("#925734", -.18, .61, .12);
    ribbon("#ba7643", -.34, .31, .26);
    const thickness = Math.max(joints[0].r, joints[1].r);
    const grain = ["#28190fb5", "#4b291bb5", "#6e351ac2", "#f7bb73a9", "#f5d1917d"];
    for (let i = 0; i < thickness * 3; i++) {
      const start = Math.floor(random(0, last - 4));
      ribbon(grain[i % grain.length], random(-.83, .82), random(.01, .09), random(.03, .19),
        start, Math.min(last, start + Math.floor(random(5, 33))));
    }
  }

  function forkTwigs({ x, y, rx, fork }) {
    const joint = {
      x: (fork.x + x) / 2 + random(-11, 11),
      y: y + random(45, 61), r: Math.min(fork.r, random(4, 7)),
    };
    wood([{ ...fork, r: Math.min(fork.r, 10) }, joint, { x, y, r: 2 }], .8);
    for (const side of [-1, 1]) {
      const end = x + side * rx * .84;
      const middle = { x: (joint.x + end) / 2, y: y + random(44, 68), r: 2.7 };
      wood([joint, middle, { x: end, y, r: 1 }], .85);
      wood([middle, { x: middle.x - side * 10, y: y + 7, r: .7 }]);
      wood([middle, { x: middle.x + side * 25, y: y + 19, r: .8 }]);
    }
  }

  function roots() {
    const [base, ankle] = tree.trunk;
    for (const i of [-3, 3, -2, 2, -1, 1]) {
      const x = base.x + i * random(48, 65);
      wood([
        { x: ankle.x + i * 8, y: ankle.y + random(-21, 24), r: .5 },
        { x: base.x + i * 17, y: random(594, 613), r: random(13, 21) },
        { x: (base.x + x) / 2 + random(-22, 22), y: random(627, 645), r: random(7, 15) },
        { x, y: random(648, 672), r: 1 },
      ]);
    }
  }

  const foliage = [
    "#16342b", "#1f4836", "#2c5c38", "#437331", "#639137",
    "#88a930", "#aabc3c", "#c5ce4a", "#e1e070", "#f8f3a5",
  ];
  function leaves(x, y, rx, ry, size, tone) {
    oval(x, y, rx * .92, ry * .9, foliage[tone]);
    for (let i = 0; i < 36; i++) {
      const angle = random(0, Math.PI * 2);
      const dist = Math.sqrt(random(0, 1));
      const dx = Math.cos(angle) * dist, dy = Math.sin(angle) * dist;
      const light = Math.round(tone + random(-1, 1.2) - dy * 1.5 - dx * .7);
      const color = foliage[Math.max(0, Math.min(light, foliage.length - 1))];
      const length = size * random(.55, 1.25);
      ctx.save();
      ctx.translate(x + rx * dx, y + ry * dy);
      ctx.rotate(Math.atan2(dy - .65, dx) + random(-.55, .55));
      const leaf = new Path2D();
      leaf.moveTo(-length, 0);
      leaf.quadraticCurveTo(-length * .1, -length, length, 0);
      leaf.quadraticCurveTo(0, length * 1.2, -length, 0);
      fill(color, "#1e351d80", size * .1, leaf);
      ctx.fillStyle = "#fff5a64d";
      ctx.fillRect(-length * .5, -length * .14, length, length * .12);
      ctx.restore();
    }
  }

  function groundCover(x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    for (let i = 0; i < 12; i++) {
      const tip = random(-55, 55);
      const height = random(26, 68);
      const blade = new Path2D();
      blade.moveTo(0, 0);
      blade.quadraticCurveTo(tip * .3, -height, tip, -height * .85);
      blade.quadraticCurveTo(tip * .32, -height * .8, Math.sign(tip) * 5, 0);
      fill(foliage[i % 6 + 2], "#474c20", .7, blade);
    }
    fill("#4f4c3c", "#383127", 2, new Path2D("M-52 2 L-42 -20 -20 -34 7 -26 22 -2Z"));
    fill("#898570", null, 0, new Path2D("M-50 0 L-41 -20 -19 -33 6 -25 -23 -22Z"));
    fill("#bab496", null, 0, new Path2D("M-40 -18 L-20 -34 -12 -30Z"));
    leaves(-37, -5, 18, 10, 4, 4);
    ctx.restore();
  }

  function canopy({ x, y, rx, ry }) {
    oval(x, y, rx * .84, ry * .78, foliage[1]);
    const sprays = [];
    for (let i = 0; i < 26; i++) {
      const angle = Math.PI * 2 * i / 15 + random(-.14, .14);
      const radius = i < 15 ? random(.69, .84) : random(0, .55);
      sprays.push({ dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius * .84 });
    }
    // Dark undersides first, then the sunlit foliage along the upper edges.
    sprays.sort((a, b) => b.dy - a.dy);
    for (const { dx, dy } of sprays) {
      const tone = Math.round(3.5 - dy * 4 - dx + random(-.6, .6));
      const cx = Math.max(54, Math.min(946, x + rx * dx));
      leaves(cx, y + ry * dy, random(24, 38), random(14, 24), 10, tone);
    }
  }

  drawHolder(ctx, tree.holder, random);
  oval(500, 638, 242, 37, "#3b491e");
  for (let i = 0; i < 80; i++) {
    const x = random(229, 771);
    leaves(x, 604 + (x - 500) ** 2 * .00067 + random(-3, 15), 28, 13, 5, Math.floor(random(2, 7)));
  }
  tree.branches.forEach(limb => wood(limb));
  tree.pads.forEach(forkTwigs);
  wood(tree.trunk, .74);
  roots();
  groundCover(322, 648, random(.75, 1.15));
  groundCover(713, 654, random(.68, 1.04));
  for (let i = 0; i < 38; i++) {
    const x = random(245, 755);
    leaves(x, 664 - (x - 500) ** 2 * .0002 + random(-6, 3), 24, 10, 4, Math.floor(random(2, 6)));
  }
  // Only the live view separates the moving leaves from the trunk and pot.
  if (crown) {
    ctx = crown.getContext("2d");
    ({ fill, oval } = prepare());
  }
  // Back every future bloom with leaves, including those near a pad's edge.
  for (const { x, y } of tree.flowers) leaves(x, y, 23, 16, 9, 3);
  tree.pads.forEach(canopy);
}
