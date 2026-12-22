// Both renderers wrap the same strip of painted polygons around the bowl.
// Each polygon fans out from its first point so it can also be drawn as a mesh.
function festiveHolder(holder) {
  const gold = [255, 213, 119], red = [189, 31, 52], green = [24, 105, 73];
  const silver = [209, 234, 248], white = [250, 254, 255], blue = [56, 116, 168];
  const pattern = [];

  function rays(count, color, points) {
    for (let i = 0; i < count; i++) {
      const angle = i * 2 * Math.PI / count;
      const c = Math.cos(angle), s = Math.sin(angle);
      pattern.push([color, points.map(([x, y]) => [x * c - y * s, x * s + y * c])]);
    }
  }

  if (holder === "cranberry") {
    rays(4, gold, [[0, 0], [-5, -5], [0, -25], [5, -5]]);
    rays(4, gold, [[0, 0], [1, -6], [16, -16], [6, -1]]);
    for (const x of [-38, 38]) {
      pattern.push([gold, [[x, -7], [x + 5, 0], [x, 7], [x - 5, 0]]]);
    }
    return { foot: 181, base: 261, shoulder: 309, lip: 324, body: red, rim: red, trim: gold, pattern };
  }

  if (holder === "holly") {
    for (const side of [-1, 1]) {
      const leaf = [[9, 4], [19, -15], [29, -10], [37, -19], [42, -13], [56, -16],
        [49, -5], [52, 1], [39, 3], [36, 10], [24, 6], [20, 12]];
      pattern.push([green, leaf.map(([x, y]) => [x * side, y])]);
      pattern.push([gold, [[12 * side, 4], [45 * side, -10], [25 * side, 2]]]);
    }
    for (const [x, y] of [[0, -10], [-10, 7], [10, 7]]) {
      const berry = Array.from({ length: 12 }, (_, i) => {
        const a = i * Math.PI / 6;
        return [x + 9 * Math.cos(a), y + 9 * Math.sin(a)];
      });
      pattern.push([red, berry]);
    }
    return { foot: 267, base: 292, shoulder: 299, lip: 339, body: [255, 246, 215], rim: green, trim: gold, pattern };
  }

  if (holder === "frost") {
    rays(6, white, [[-2, 0], [-2, -24], [2, -24], [2, 0]]);
    for (const side of [-1, 1]) {
      rays(6, white, [[0, -10], [9 * side, -17], [9 * side, -21], [0, -15]]);
      const x = side * 43;
      pattern.push([white, [[x, -5], [x + 4, 0], [x, 5], [x - 4, 0]]]);
    }
    return { foot: 208, base: 225, shoulder: 313, lip: 331, body: blue, rim: blue, trim: silver, pattern };
  }
}

// The painted section tapers linearly over 60 units between shoulder and base.
function wrapPattern({ shoulder, base, pattern }, paint) {
  const radius = (shoulder + base) / 2;
  for (let i = 0; i < 14; i++) {
    const angle = i * Math.PI / 7;
    for (const [color, points] of pattern) {
      paint(color, points.map(([u, v]) => {
        const a = angle + u / radius;
        // Lift the flat facets just above the curved glaze.
        const r = radius + v * (base - shoulder) / 60 + 2;
        return { x: r * Math.sin(a), y: v, z: r * Math.cos(a) };
      }));
    }
  }
}
