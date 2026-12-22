// The tree view owns the clock. Resize separately so even a still, reduced-
// motion scene follows layout changes without redrawing the tree mesh.
function createScenery(canvas, landscape) {
  let paint, seed, theme, time;

  function resize() {
    if (canvas.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const density = Math.min(devicePixelRatio, 2, Math.sqrt(2200000 / (w * h)));
    const width = Math.round(w * density), height = Math.round(h * density);
    if (paint && width === canvas.width && height === canvas.height) return;
    canvas.width = width;
    canvas.height = height;
    paint = buildScenery(canvas, seed, theme);
    paint(time);
  }
  new ResizeObserver(resize).observe(canvas);

  return {
    draw(treeSeed, wind) {
      const background = landscape.dataset.background;
      if (paint && seed === treeSeed && theme === background) {
        if (wind === undefined || wind === time) return;
        time = wind;
        return paint(time);
      }
      time = wind ?? 0;
      seed = treeSeed;
      theme = background;
      paint = null;
      landscape.hidden = true;
      canvas.hidden = false;
      resize();
    },
    hide() {
      landscape.hidden = false;
      if (canvas.hidden) return;
      canvas.hidden = true;
      paint = null;
      canvas.width = canvas.height = 0;
    },
  };
}

// A continuous field sampled at different scales for rock folds, the
// broken edges of clouds, and fine variations in the light on foliage.
function landscapeNoise(seed) {
  const random = randomRange(seed ^ 0x53acd6);
  const field = Float32Array.from({ length: 256 * 256 }, () => random(-1, 1));
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    const a = i & 255, b = (i + 1) & 255;
    const c = (j & 255) * 256, d = ((j + 1) & 255) * 256;
    let u = x - i, v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    const top = field[c + a] * (1 - u) + field[c + b] * u;
    const bottom = field[d + a] * (1 - u) + field[d + b] * u;
    return top * (1 - v) + bottom * v;
  };
}

function buildScenery(canvas, seed, theme) {
  const random = randomRange(seed ^ 0x517cc1b7);
  const noise = landscapeNoise(seed);
  const scale = Math.min(canvas.width / 780, canvas.height / 900);
  const w = canvas.width / scale, h = canvas.height / scale;
  const shore = Math.round(.715 * canvas.height) / scale;
  const blossom = theme === "blossom", moon = theme === "moonrise";
  const noel = theme === "noel", evergreen = theme === "evergreen", stars = theme === "starlight";
  const snow = noel || evergreen || stars;
  const valley = !snow && !blossom && !moon;
  const lightX = (moon || stars ? .16 : .8) * w;
  const lightY = h * (w < h ? .33 : .305);
  const unit = Math.min(1, w / 1300);
  const [paper, sky, haze, water, ridge, wood, pine] =
    moon ? ["#eff0fb", "#8586ad", "#f9e5db", "#97a4bf", "#757698", "#484e6d", "#242940"] :
    stars ? ["#e6f0fa", "#456495", "#e4dae8", "#7a9ab7", "#686889", "#465773", "#253d57"] :
    noel ? ["#fff4e9", "#edb9a3", "#ffedda", "#cdaea0", "#a37974", "#825c56", "#4d4340"] :
    evergreen ? ["#f6f8ed", "#a5c1bc", "#fef5e0", "#8caca6", "#7c9792", "#506a5d", "#213b35"] :
    blossom ? ["#fff6ea", "#eec1b4", "#fff2dd", "#c7aea1", "#bb8079", "#896a60", "#473131"] :
    ["#fbf8ef", "#cedad2", "#fff0cf", "#99b1a9", "#718c8d", "#466460", "#203d35"];

  const screen = canvas.getContext("2d");
  screen.setTransform(scale, 0, 0, scale, 0, 0);
  let ctx = screen;
  function layer(width, height, paint) {
    const surface = document.createElement("canvas");
    surface.width = Math.ceil(width * scale);
    surface.height = Math.ceil(height * scale);
    ctx = surface.getContext("2d");
    ctx.scale(scale, scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    paint();
    ctx = screen;
    return surface;
  }

  function gradient(top, bottom, ...colors) {
    const wash = ctx.createLinearGradient(0, top, 0, bottom);
    colors.forEach((color, i) => wash.addColorStop(i / (colors.length - 1), color));
    return wash;
  }

  function oval(x, y, rx, ry, color, tilt = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
    ctx.fill();
  }

  function glow(x, y, radius, color) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, color);
    light.addColorStop(1, color.slice(0, 7) + "00");
    oval(x, y, radius, radius, light);
  }

  function line(x, y, endX, endY, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  }

  function star(x, y, r) {
    glow(x, y, r * 2.6, "#ffd28993");
    glow(x, y, r * .6, "#fff5beec");
    oval(x, y, r * .075, r * .075, "#fffef2");
    for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      oval(x, y, a === 0 ? r : a === Math.PI / 2 ? 1.48 * r : r * .55, .65, "#fffce4cb", a);
    }
  }

  // Render the terrain once, back to front, a slice at a time. The slope
  // between adjacent samples gives the surface normal for the low sun.
  function mountains() {
    const width = Math.min(1800, Math.round(w * 1.18));
    const height = 460;
    const terrain = document.createElement("canvas");
    terrain.width = width;
    terrain.height = height;
    const brush = terrain.getContext("2d");
    const pixels = brush.createImageData(width, height);
    const data = pixels.data;
    const rgb = color => color.slice(1).match(/../g).map(value => parseInt(value, 16));
    const mist = rgb(haze);
    const peaks = new Uint16Array(width);
    let last = new Float32Array(width), row = new Float32Array(width);
    for (let range = 0; range < 3; range++) {
      const ice = stars && !range;
      const shade = rgb([ridge, wood, pine][range]);
      const sun = rgb(ice ? "#fffaff" : snow ? "#ffe9cb" : valley ? "#e4d691" : "#fdc299");
      const rise = (valley ? 294 : stars ? 188 : moon ? 130 : 158) * (1 - range * .24);
      const strength = [.52, .61, .78][range];
      const size = [188, 134, 88][range];
      const envelope = new Float32Array(width);
      for (let i = 0; i < width; i++) {
        const side = Math.abs((i / width - .5) * 2);
        const slope = .24 + .76 * side ** (1.25 + range * .52);
        const outcrop = noise(i / width * 7 + 4.1, 43.2 * range);
        envelope[i] = rise * Math.max(0, slope + .17 * outcrop - .075 * range);
      }
      peaks.fill(0);
      data.fill(0);
      last.fill(0);
      for (let step = 0; step <= 128; step++) {
        const z = step * 1.65 / size + 17 * range;
        const fall = 1 - (step / 128) ** 1.65;
        for (let i = 0; i < width; i++) {
          const x = i * w / width / size;
          // Absolute noise leaves sharp crests and softer gullies. Rotate
          // each finer octave to keep the terrain free of grid lines.
          let a = x, b = z, fold = 0, weight = .51;
          for (let j = 0; j < 6; j++) {
            fold += weight * (.38 - Math.abs(noise(a, b)));
            const u = a * 1.8 - b * 1.05;
            b = a * 1.05 + b * 1.8;
            a = u;
            weight *= .52;
          }
          row[i] = Math.min(height - 1, envelope[i] * fall * (1 + fold * (ice ? 1.18 : .73)));
        }
        for (let i = 0; i < width; i++) {
          const upper = Math.round(last[i]), lower = Math.round(row[i]);
          if (upper <= lower) continue;
          peaks[i] = Math.max(peaks[i], upper);
          const dx = (last[Math.min(i + 1, width - 1)] - last[Math.max(0, i - 1)]) * width / (2 * w);
          const dz = (last[i] - row[i]) / 1.65;
          const diffuse = (.46 + (moon ? .86 : -.86) * dx + .06 * dz) / Math.hypot(1, dx, dz);
          const light = Math.max(0, diffuse) * (ice ? .99 : .58);
          const opacity = strength * Math.min(1, upper / (70 + rise * .32)) * (.86 + .14 * step / 128);
          const at = ((height - upper) * width + i) * 4;
          for (let c = 0; c < 3; c++) {
            const lit = shade[c] + light * (sun[c] - shade[c]);
            data[at + c] = mist[c] + (lit - mist[c]) * opacity;
          }
          data[at + 3] = 255;
          for (let j = 1; j < upper - lower; j++) {
            const next = at + j * width * 4;
            data[next] = data[at];
            data[next + 1] = data[at + 1];
            data[next + 2] = data[at + 2];
            data[next + 3] = 255;
          }
        }
        [last, row] = [row, last];
      }
      brush.putImageData(pixels, 0, 0);
      ctx.drawImage(terrain, 0, shore - height, w, height);
      if (!ice) {
        for (let i = 0; i < width; i++) {
          const x = i * w / width;
          const size = random(.4, 2.6 + 4 * range) * Math.min(1, peaks[i] / 48);
          if (size > .5) oval(x, shore - peaks[i] - size * .14, size * .19, size * .7, wood + "48");
        }
      }
      ctx.fillStyle = gradient(shore - 201, shore, haze + "00", haze + "17", haze + "b5");
      ctx.fillRect(0, shore - 201, w, 201);
    }
  }

  // Scatter whole sprays along the limbs of each fir. Reuse several
  // different trees at a distance rather than drawing each needle again.
  function conifer(lit) {
    const lean = random(-7, 7);
    line(65, 299, 65 + lean, 6, 3, pine);
    for (let i = 0; i < 116; i++) {
      const u = 1 - i / 116;
      const x = 65 + lean * (1 - u), y = 5 + 234 * u;
      const side = i % 2 ? 1 : -1;
      const reach = (4 + u * 50) * random(.38, 1.09);
      const drop = (6 + u * 42) * random(.45, 1);
      const bright = random(0, 1) + (side > 0 ? .15 : 0);
      const color = bright < .54 ? pine : bright < .93 ? wood : ridge;
      for (let j = 0; j < 36; j++) {
        const t = j / 36;
        const a = x + side * t * reach;
        const b = y + drop * t * (1.6 - .69 * t) + random(-2, 2);
        const length = random(.09, .36) * (30 * u + 9);
        line(a, b, a + side * length * random(-.32, .89), b + length, 1.6 + 2.5 * u, color + "cb");
        if (snow && j % 2 === 0) {
          oval(a, b - 1.5, random(1, 2 + 4 * u), 1 + 2 * u,
            bright > .75 ? "#fffefaee" : "#e5edf8a3", side * .36);
        }
      }
      if (lit && i % 3 === 1) {
        const a = x + side * reach * .81, b = y + drop * .9;
        glow(a, b, 11, "#ffc56ed2");
        oval(a, b, 1.25, 1.25, "#fffbd5");
      }
    }
  }

  const forest = Array.from({ length: stars || noel ? 4 : 3 }, (_, i) => layer(130, 300, () => conifer(i === 3)));
  function fir(x, y, height, lit = false) {
    const tree = forest[lit ? 3 : Math.floor(random(0, 3))];
    ctx.drawImage(tree, x - .217 * height, y - height, .434 * height, height);
  }

  // Build up dappled leaf clusters in shadow, then add the sunlit tips.
  function leaves(colors) {
    return layer(110, 84, () => {
      for (let j = 0; j < 29; j++) {
        const x = random(-34, 34);
        const y = random(-18, 17) + x * x * .008;
        for (let i = 0; i < 87; i++) {
          const a = random(-15, 15), b = random(-9, 9);
          const tone = Math.max(0, Math.min(3, Math.floor(1.48 - b * .12 - y * .04 + random(-1, 1))));
          oval(55 + x + a, 38 + y + b, random(.7, 3.7), random(.7, 2.4), colors[tone] + "ae", a);
        }
      }
    });
  }

  const grove = leaves(snow ? [wood, ridge, "#c4ccc8", "#fffdf4"] :
    [pine, wood, moon ? ridge : "#839156", moon ? "#a19cb2" : "#cfb165"]);
  const cherries = blossom && leaves(["#a15b63", "#df8f93", "#ffbebe", "#fff3ea"]);

  // Thin, uneven forks and overlapping crowns break up the shore.
  function limb(x, y, dx, dy, width) {
    const split = random(.27, .74);
    const a = x + dx * split + random(-1.2, 1.2) * width;
    const b = y + dy * split + random(-1.2, 1.2) * width;
    line(x, y, a, b, width, pine);
    line(a, b, x + dx, y + dy, width * .68, pine);
    if (width > 2) {
      line(x, y - width * .25, a, b - width * .25, width * .27, "#d2b18c8c");
      line(a, b - width * .25, x + dx, y + dy, width * .18, "#d2b18c8c");
    }
  }

  function tree(x, y, size, crown) {
    function fork(x, y, dx, dy, order) {
      limb(x, y, dx, dy, size * .038 * .56 ** order);
      x += dx;
      y += dy;
      if (order < (size > 68 ? 4 : 2)) {
        const length = size * .27 * .69 ** order;
        for (const side of [-1, 1]) {
          fork(x, y, length * random(.26, 1.05) * side + dx * .27, -length * random(.18, 1.22), order + 1);
        }
      } else {
        for (let j = 0; j < 4; j++) {
          const r = size * random(.084, .24) * (size > 68 ? 1 : 1.64);
          const h = r * (crown === cherries ? .95 : random(.34, .68));
          ctx.drawImage(crown, x - r * random(.15, .85), y - h * random(.55, 1), r, h);
        }
      }
    }
    fork(x, y, size * random(.04, .22), -size * .29, 0);
  }

  function cottage(x, y, size, steeple) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    // The eaves shelter the timber walls. Light spills from the panes
    // onto the snow below each window.
    ctx.fillStyle = gradient(-34, 0, "#543d39", "#987568", "#644944");
    ctx.fillRect(-23, -34, 74, 34);
    for (let i = -32; i < 0; i += 3) line(-23, i, 51, i, .7, "#4821189e");
    ctx.fillStyle = "#68392c";
    ctx.fillRect(31, -71, 7, 24);
    line(30, -71, 39, -71, 3, "#fff9e9");
    for (let i = 0; i < 33; i++) {
      const v = i / 33;
      const a = -25 + 25 * v;
      line(a, -34 - i, -a, -34 - i, 1.6, "#725144");
      line(-a, -34 - i, 56 - 22 * v, -34 - i, 2, i % 4 ? "#c6bcc0" : "#d5cacc");
    }
    for (const side of [-1, 1]) {
      line(0, -68, side * 28, -31, 7, "#674944");
      line(0, -69, side * 28, -32, 5, "#fffaf2");
    }
    line(0, -69, 35, -69, 4, "#fffcf4");
    line(26, -34, 56, -34, 4, "#f9f1e9");
    if (steeple) {
      ctx.fillStyle = "#b7957e";
      ctx.fillRect(8, -103, 19, 35);
      for (let i = 0; i < 60; i++) {
        const r = 12 * (1 - i / 60) ** 1.4;
        line(17 - r, -103 - i, 17 + r, -103 - i, 1.4, "#635663");
        line(17 - r, -103 - i, 17 - r * .65, -103 - i, 1, "#efdacb");
      }
      star(17, -163, 6);
    }
    for (const [a, b] of [[-13, -18], [5, -18], [30, -18], [44, -18], [0, -43], ...(steeple ? [[17, -85]] : [])]) {
      glow(a, b, 21, "#ff9e30cf");
      ctx.fillStyle = "#623524";
      ctx.fillRect(a - 4.5, b - 7, 9, 14);
      ctx.fillStyle = "#ffecaa";
      for (const dx of [-3.5, .5]) for (const dy of [-6, .5]) ctx.fillRect(a + dx, b + dy, 3, 5);
      line(a - 6, b + 7, a + 6, b + 7, 1.8, "#e9d9c7");
      glow(a, b, 12, "#ffd27e91");
    }
    ctx.restore();
  }

  function bridge(x) {
    const height = i => shore - 26 * (1 - (i / 80) ** 2);
    for (let i = -80; i <= 80; i += 10) {
      line(x + i, height(i), x + i, height(i) - 21, 2, "#8e5142");
      oval(x + i, height(i) - 21, 1.7, 1.7, "#dbb478");
    }
    for (const [rise, size, color] of [[0, 6, "#754137"], [3, 2, "#ce7c60"], [12, 1, "#9f5141"],
      [18, 3, "#b95439"], [20, 1.5, snow ? paper : "#fab989"]]) {
      ctx.beginPath();
      ctx.moveTo(x - 80, shore - rise);
      ctx.quadraticCurveTo(x, shore - 52 - rise, x + 80, shore - rise);
      ctx.lineWidth = size;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }

  function bank(right) {
    const length = w * (moon ? .145 : right ? .24 : .27);
    for (let i = 0; i < 86; i++) {
      const x = random(-20, length);
      const size = (1 - x / length) * random(8, snow ? 181 : 96) + 5;
      ctx.globalAlpha = .3 + i * .006;
      fir(x, shore + 3, size, stars && i % 9 === 0);
    }
    ctx.globalAlpha = 1;
    if (noel) {
      cottage(w * .173, shore - 4, .46, false);
      cottage(w * .119, shore - 5, .84, !right);
      cottage(w * .052, shore - 6, 1.16, false);
      if (right) {
        fir(w * .195, shore, 166, true);
        star(w * .195, shore - 165, 9);
      }
    }
    if ((blossom && !right) || (evergreen && right)) bridge(w * .175);
    for (let i = 0; i < 29; i++) {
      const x = random(0, length);
      if (noel || ((blossom || evergreen) && x > w * .1 && x < w * .225)) continue;
      tree(x, shore, random(9, 58) * (1.25 - x / length), blossom && i % 2 ? cherries : grove);
    }
    if (snow) {
      fir(w * .023, shore + 3, (stars ? 355 : noel ? 210 : 163) * unit, stars);
      if (stars) fir(.079 * w, shore, (right ? 178 : 247) * unit, true);
    } else {
      tree(19, shore - 19, (right ? 185 : 147) * unit, blossom ? cherries : grove);
      tree(79 * unit, shore, 97 * unit, grove);
    }
    // A sloping bank of stone, moss and snow meets the water. Keep the
    // shore broken by irregular gaps between the low outcrops.
    for (let i = 0; i < 149; i++) {
      const x = random(-14, length);
      const land = Math.max(0, 1 - x / length);
      const r = random(4, 18) * (.21 + land);
      const slope = snow ? 16 : 46;
      const y = shore - land * land * slope * (1 - i / 149);
      const tilt = random(-.26, .26);
      oval(x, y + 4, r * 1.9, r * .83, gradient(y - r, y + r, ridge, pine), tilt);
      if (snow) {
        oval(x, y - r * .24, r * 1.93, r * .53, gradient(y - r, y + r * .34, paper, "#d5dbe5"), tilt);
      } else {
        ctx.drawImage(grove, x - r * 1.4, y - r * 1.22, r * 3.2, r * 1.51);
      }
    }
  }

  // A slight variation in the edge and pigment density softens both
  // the silhouettes and their reflections. Only run it on cached layers.
  function soften() {
    const { width, height } = ctx.canvas;
    const image = ctx.getImageData(0, 0, width, height);
    const src = image.data.slice(), dst = image.data;
    const grain = surfaceGrain();
    const scatter = randomRange(seed ^ 0x84aed);
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const i = (y * width + x) * 4;
        if (!src[i + 3]) continue;
        const n = grain[(y & 255) * 256 + (x & 255)];
        const dx = Math.round(1.6 * n + scatter(-1, 1));
        const dy = Math.round(1.5 * grain[(x & 255) * 256 + (y & 255)] + scatter(-1, 1));
        const j = i + (dx + dy * width) * 4;
        if (!src[j + 3]) continue;
        const value = .54 + .046 * n + scatter(-.021, .021);
        for (let c = 0; c < 3; c++) dst[i + c] = src[i + c] * .46 + src[j + c] * value;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  const land = layer(w, shore, () => {
    mountains();
    for (const right of [false, true]) {
      ctx.save();
      if (right) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      bank(right);
      ctx.restore();
    }
    soften();
    ctx.fillStyle = gradient(shore - 265, shore, haze + "00", haze + "3c", haze + "77");
    ctx.fillRect(0, shore - 265, w, 265);
  });

  function ornament({ x, y: start }, length, radius, gold) {
    const y = start + length;
    ctx.fillStyle = "#ac7e3f";
    ctx.fillRect(x - 1, start, 1.5, y - start);
    ctx.fillRect(x - 5, y - radius - 5, 10, 10);
    const ball = ctx.createRadialGradient(x - radius * .36, y - radius * .54, 1, x, y, radius);
    ball.addColorStop(0, "#fff7cd");
    ball.addColorStop(.26, gold ? "#f6d47d" : "#ce3446");
    ball.addColorStop(.64, gold ? "#966025" : "#5a0815");
    ball.addColorStop(.71, gold ? "#e5ae51" : "#a61a2f");
    ball.addColorStop(.93, gold ? "#af7042" : "#5a0a1a");
    ball.addColorStop(1, gold ? "#ebbc68" : "#d63945");
    oval(x, y, radius, radius, ball);
    oval(x - radius * .38, y - radius * .53, radius * .26, radius * .12, "#fffff5ca", -.49);
    oval(x + radius * .57, y - radius * .34, radius * .13, radius * .06, "#ffffffc2", .77);
  }

  // Render the flowering twigs much closer to the camera. Short stalks
  // hold individual buds, half-open flowers and translucent, cupped petals.
  function flower(x, y, r) {
    const tilt = random(-1.4, 1.4), opening = random(.21, 1);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.scale(r, r * opening);
    const petal = gradient(-2, .1, "#fff6eef0", "#f6a6b6d9", "#ad3e5685");
    for (let j = 0; j < 5; j++) {
      ctx.rotate(1.257 + random(-.13, .13));
      oval(0, -1, random(.54, .84), random(.92, 1.19), petal);
      line(0, -.15, .08, -1.53, .05, "#ffffff80");
    }
    for (let j = 0; j < 9; j++) {
      const a = random(-.6, .6), b = random(-.69, .29);
      line(0, 0, a, b, .037, "#9a374cbd");
      oval(a, b, .069, .069, "#f7c579");
    }
    ctx.restore();
  }

  function spray(x, y, length, angle, level) {
    const dx = length * Math.cos(angle), dy = length * Math.sin(angle);
    const tipX = x + dx, tipY = y + dy;
    const width = length * (.026 + .019 * level);
    limb(x, y, dx * .54, dy * .54, width);
    limb(x + dx * .54, y + dy * .54, dx * .46, dy * .46, width * .72);
    if (level > 0) {
      let next;
      for (const turn of [-.73, 0, .71]) {
        const fork = turn ? .54 : 1;
        const sprig = spray(x + dx * fork, y + dy * fork, length * random(.51, .86),
          angle + turn + random(-.32, .32), level - 1);
        if (!turn) next = sprig;
      }
      if (level > 1) return { x: tipX, y: tipY, next };
    }
    if (blossom) {
      for (let i = 0; i < 9; i++) {
        const bx = tipX + random(-24, 24), by = tipY + random(-21, 26);
        line(tipX, tipY, bx, by, random(.5, 1.2), "#884235aa");
        if (i % 3) flower(bx, by, random(3, 9));
        else oval(bx, by, 2.8, 5.6, gradient(by - 6, by + 6, "#ffd6dc", "#b64d65"), random(-1.2, 1.2));
      }
    } else {
      for (let i = 0; i < 155; i++) {
        const u = random(0, 1), a = angle + random(-1.24, 1.24);
        const l = random(13, 38);
        const bx = x + u * dx, by = y + u * dy;
        line(bx, by, bx + l * Math.cos(a), by + l * Math.sin(a), random(.48, 1.67),
          [pine, wood, "#8a9a73", "#394b25"][i % 4]);
      }
      for (let i = 0; i < 10; i++) {
        const u = random(0, 1);
        oval(x + u * dx, y + u * dy - random(3, 11), random(5, 18), random(2, 6), "#fffff1a3", angle);
      }
    }
  }

  const foreground = (blossom || evergreen) && layer(w, shore, () => {
    for (const right of [false, true]) {
      ctx.save();
      ctx.translate(right ? w + 42 : -42, h * (right ? .38 : .33));
      ctx.scale(right ? -unit : unit, unit);
      spray(0, 0, 151, -.62, 3);
      const branch = spray(0, 0, 137, .14, 3);
      if (evergreen) {
        ornament(branch, 98, 24, false);
        ornament(branch.next, 59, 18, true);
      }
      ctx.restore();
    }
    soften();
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = gradient(h * .10, h * .29, "#0000", "#000c");
    ctx.fillRect(0, 0, w, h);
  });

  const skyLayer = layer(w, shore, () => {
    ctx.fillStyle = gradient(0, shore, paper, sky, haze);
    ctx.fillRect(0, 0, w, shore);
    if (moon || stars) {
      for (let i = 0; i < 320; i++) {
        const r = random(.24, 1.12);
        oval(random(0, w), random(0, shore), r, r, "#fffdedc4");
      }
    }
    if (moon || valley) {
      const r = Math.min(w * .059, moon ? 58 : 35);
      const color = moon ? "#fcf8ff" : "#fff8c7";
      glow(lightX, lightY, r * 8, moon ? "#f6e6f499" : "#ffd298e3");
      glow(lightX, lightY, r * 3, color);
      oval(lightX, lightY, r, r, color);
      if (moon) {
        for (let y = -r; y < r; y++) {
          for (let x = -r; x < r; x++) {
            if (x * x + y * y > r * r) continue;
            const craters = noise(x / 14, y / 14) + .72 * noise(x / 5, y / 5) + .4 * noise(x / 2, y / 2);
            ctx.globalAlpha = Math.max(0, .089 + .171 * craters);
            ctx.fillStyle = "#7976a3";
            ctx.fillRect(lightX + x, lightY + y, 1.1, 1.1);
          }
        }
        ctx.globalAlpha = 1;
      }
    }
    glow(w * .5, h * .24, Math.min(w * .49, h * .51), paper);
  });

  // Thin cloud banks with ragged edges, drifting on the breeze.
  const clouds = document.createElement("canvas");
  clouds.width = Math.ceil((w + 172) / 2);
  clouds.height = Math.ceil(shore / 2);
  const cloud = clouds.getContext("2d");
  const vapor = cloud.createImageData(clouds.width, clouds.height);
  for (let y = 0; y < clouds.height; y++) {
    for (let x = 0; x < clouds.width; x++) {
      const u = x / 105, v = y / 25 + .47 * noise(u * 1.7, y / 72);
      const n = noise(u, v) + .54 * noise(2 * u, 2 * v) + .31 * noise(5 * u, 4 * v) +
        .19 * noise(11 * u, 8 * v) + .11 * noise(24 * u, 14 * v) + .06 * noise(66 * u, 23 * v);
      const i = (y * clouds.width + x) * 4;
      vapor.data[i] = 255;
      vapor.data[i + 1] = 250;
      vapor.data[i + 2] = 241;
      vapor.data[i + 3] = (n + .24) * (stars ? 38 : 75);
    }
  }
  cloud.putImageData(vapor, 0, 0);

  const motes = Array.from({ length: Math.ceil(w / 8) }, () => ({
    x: random(0, w), y: random(0, h), size: random(.4, 1.7), phase: random(0, 6.28),
  }));

  const curtain = gradient(-281, 4, "#8ee5ff00", "#78fbe227", "#7afcd25a", "#aaffedb6", "#bdfff300");
  function aurora(time) {
    ctx.save();
    ctx.fillStyle = curtain;
    for (let x = -94; x < w + 6; x += 2) {
      const phase = x / w * 12 + .18 * time;
      const y = lightY + 78 * Math.sin(phase) + 32 * Math.sin(phase * 2.4 - .36 * time) + 14 * noise(phase * 3, time * .29);
      ctx.globalAlpha = .51 + .23 * noise(phase * 4, time * .15) + .11 * noise(phase * 61, time * .28);
      ctx.save();
      ctx.transform(1, 0, -.24 + .07 * Math.sin(phase), 1, x, y);
      ctx.fillRect(0, -281, 2.5, 285);
      ctx.restore();
    }
    ctx.restore();
  }

  const lakeWash = gradient(shore, h, water, paper, paper);
  // Sample the actual shore in the water. Ripples widen and the reflected
  // light breaks up as the lake gets closer to the viewer.
  function lake(time) {
    ctx.fillStyle = lakeWash;
    ctx.fillRect(0, shore, w, h - shore);
    ctx.save();
    ctx.translate(0, shore);
    ctx.scale(1, -1);
    const rows = Math.ceil(186 * scale);
    for (let i = 0; i < rows; i++) {
      const progress = i / rows;
      const y = i / scale;
      const wave = noise(y / 2.8, time * .64) + .37 * noise(y * 3, time * .46);
      const drift = wave * (2 + 21 * progress);
      const source = Math.max(0, y * 1.24 + wave * (2 + 28 * progress));
      ctx.globalAlpha = .60 * (1 - progress) ** 2;
      const margin = 3 + 28 * progress;
      ctx.drawImage(land, 0, (shore - source) * scale - 2, land.width, 2,
        drift - margin, -(i + 1) / scale, w + 2 * margin, 1 / scale);
    }
    ctx.restore();
    for (const { x, y, phase, size } of motes) {
      const depth = y / h;
      const wave = Math.sin(time * 1.8 + phase);
      const row = shore + 3 + depth ** 2 * 165;
      oval(x + wave * 6, row, size * (12 + 8 * wave), .46, "#fffef980");
      if (valley || moon || stars) {
        const dx = (x / w - .5) * (60 + depth * 132);
        oval(lightX + dx + wave * 6, row, size * (7 + wave * 5), .78, "#fffae2cc");
      }
    }
  }

  function birds(time) {
    for (let i = 0; i < 4; i++) {
      const x = w * .18 + i * 25 + 34 * Math.sin(time * .12);
      const y = lightY + 17 * Math.cos(i * 2) + 6 * Math.sin(time * .57 - i);
      const span = 7 + i * 1.8;
      const dy = 3 + 5 * Math.sin(time * 2.6 - i);
      for (const side of [-span, span]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + side * .38, y - 4, x + side, y - dy);
        ctx.quadraticCurveTo(x + side * .45, y - 2, x, y + 1.95);
        ctx.fillStyle = "#56604abf";
        ctx.fill();
      }
    }
  }

  function boat(time) {
    ctx.save();
    ctx.translate(w * .81 + 32 * Math.sin(.1 * time), shore + 14 + .94 * Math.sin(1.3 * time));
    ctx.scale(unit, unit);
    ctx.lineCap = "round";
    ctx.globalAlpha = .73;
    // A low hull, a curved battened sail and its broken reflection.
    for (let i = 1; i < 60; i++) {
      const x = 4 * Math.sin(1.6 * time + i * .87);
      line(x - 11, i, x + 12, i, .85, "#fff6de4f");
      if (i < 6) line(x - 25, i, x + 21, i, .75, pine + "5a");
    }
    line(-4, -69, -4, -2, 1.3, pine);
    line(-4, -65, 28, -6, .56, pine);
    line(-4, -57, -29, -8, .53, pine);
    for (let i = 0; i < 49; i++) {
      const t = i / 49;
      const low = -58 + i;
      const x = -14 - 6 * Math.sin(t * Math.PI);
      line(x, low, 10 - 3 * Math.sin(t * Math.PI), low - 12 * (1 - t), 1.43,
        i % 8 === 0 ? "#797584" : "#f6e5ce");
    }
    for (let i = 0; i < 6; i++) {
      line(-29 + i * 2, i - 6, 31 - i * 2, i - 6, 1.45, pine);
    }
    line(-30, -8, -11, -5, 1.5, wood);
    line(32, -9, 14, -5, 1.5, wood);
    line(-22, -6, -22, -15, .8, pine);
    glow(-22, -13, 7, "#ffcd74");
    oval(-22, -13, 1.4, 2, "#ffffbc");
    ctx.restore();
  }

  return time => {
    ctx.drawImage(skyLayer, 0, 0, w, shore);
    if (stars) {
      aurora(time);
      star(lightX, lightY, 33 + 3 * Math.sin(time));
    }
    ctx.drawImage(clouds, -86 + 82 * Math.sin(time * .056), 0, w + 172, shore);
    if (valley) birds(time);
    ctx.drawImage(land, 0, 0, w, shore);
    lake(time);
    if (moon) boat(time);
    if (foreground) ctx.drawImage(foreground, 0, 0, w, shore);
    if (snow || blossom) {
      for (const { x, y, size, phase } of motes) {
        const flutter = phase + time * .76;
        const px = x + size * 19 * Math.sin(flutter);
        const py = (y + time * size * 23) % h;
        if (snow) oval(px, py, size * 1.31, size * 1.31, "#ffffffbf");
        else oval(px, py, size * 3, size * (1.3 + Math.sin(flutter)), "#f4979e94", flutter);
      }
    }
  };
}
