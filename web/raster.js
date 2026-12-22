// Keep the visible canvas in 2D for the painted view. Use a separate WebGL
// context for the two pixel-heavy passes of the 3D software renderer.
function createRasterizer(width, height, grain) {
  const buffer = document.createElement("canvas");
  buffer.width = width;
  buffer.height = height;
  const gl = buffer.getContext("webgl2", { antialias: false, depth: false, premultipliedAlpha: false });
  if (!gl) return null;

  function program(vertex, fragment) {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, `#version 300 es
        precision highp float;
        precision highp sampler2D;
        const vec2 size = vec2(${width}, ${height});
        ${source}`);
      gl.compileShader(shader);
      gl.attachShader(result, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
    return result;
  }

  const tree = program(`
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 color;
    layout(location=2) in vec3 surface;
    out vec4 tint;
    out vec4 grain;
    void main() {
      gl_Position = vec4((position.xy + 0.5) * 2.0 / size - 1.0, -position.z / 1024.0, 1.0);
      tint = color / 255.0;
      // Interpolate around the seam where the bark wraps back onto itself.
      float angle = surface.x * (6.2831853 / 256.0);
      grain = vec4(cos(angle), sin(angle), surface.yz);
    }`, `
    uniform sampler2D noise;
    in vec4 tint;
    in vec4 grain;
    out vec4 pixel;
    void main() {
      pixel = tint;
      if (grain.w > 0.0) {
        vec2 uv = vec2(atan(grain.y, grain.x) * (256.0 / 6.2831853), grain.z);
        float roughness = texture(noise, (uv + 0.5) / 256.0).r * 4.0 - 2.0;
        float flecks = texelFetch(noise, ivec2(uv * vec2(3, 4)) & 255, 0).r * 4.0 - 2.0;
        pixel.rgb *= 1.0 + (roughness + 0.52 * flecks) * grain.w;
      }
    }`);

  // One triangle covers the entire color and depth textures. Sample the
  // same eight neighboring depths as contactShadows in the CPU fallback.
  const shadows = program(`
    void main() {
      gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0, 1);
    }`, `
    uniform sampler2D colors;
    uniform sampler2D depths;
    out vec4 pixel;
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      pixel = texelFetch(colors, p, 0);
      if (pixel.a == 0.0) return;
      float z = texelFetch(depths, p, 0).r;
      int n = int(round(size.x * 0.004)), f = int(round(size.x * 0.009));
      ivec2 offsets[8] = ivec2[8](ivec2(n,0), ivec2(-n,0), ivec2(0,n), ivec2(0,-n),
        ivec2(f,f), ivec2(-f,-f), ivec2(-f,f), ivec2(f,-f));
      float shade = 0.0;
      for (int i = 0; i < 8; i++) {
        float gap = (z - texelFetch(depths, p + offsets[i], 0).r) * 2048.0;
        if (gap > 3.0 && gap < 90.0) shade += min(1.0, (gap - 3.0) / 9.0) * (1.0 - gap / 90.0);
      }
      pixel.rgb *= 1.0 - 0.086 * shade;
    }`);

  function texture(unit, format, w, h, filter) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    return texture;
  }

  gl.disable(gl.DITHER);
  texture(0, gl.R8, 256, 256, gl.LINEAR);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RED, gl.UNSIGNED_BYTE,
    Uint8Array.from(grain, x => Math.round((x + 2) * 255 / 4)));
  const scene = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D,
    texture(1, gl.RGBA8, width, height, gl.NEAREST), 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D,
    texture(2, gl.DEPTH_COMPONENT24, width, height, gl.NEAREST), 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
  gl.useProgram(shadows);
  gl.uniform1i(gl.getUniformLocation(shadows, "colors"), 1);
  gl.uniform1i(gl.getUniformLocation(shadows, "depths"), 2);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  for (const [index, size, offset] of [[0, 3, 0], [1, 4, 3], [2, 3, 7]]) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 40, offset * 4);
  }

  let mesh, data;
  return (points, triangles, { pixels, hits, visible }, count) => {
    if (gl.isContextLost()) return false;
    if (mesh !== triangles) {
      mesh = triangles;
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(triangles), gl.STATIC_DRAW);
      data = new Float32Array(points.length * 10);
      for (let i = 0; i < points.length; i++) {
        const { surface, flower } = points[i];
        data[i * 10 + 6] = flower || 255;
        if (!surface?.grain) continue;
        data[i * 10 + 7] = surface.u;
        data[i * 10 + 8] = surface.v;
        data[i * 10 + 9] = surface.grain;
      }
    }
    for (let i = 0; i < points.length; i++) {
      const p = points[i], j = i * 10;
      if (p.flower > count) break;
      data[j] = p.x;
      data[j + 1] = p.y;
      data[j + 2] = p.z;
      data[j + 3] = p.r;
      data[j + 4] = p.g;
      data[j + 5] = p.b;
    }
    let end = triangles.length;
    while (end && points[triangles[end - 1]].flower > count) end -= 3;
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
    gl.useProgram(tree);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, end, gl.UNSIGNED_INT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(shadows);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Read back color and the exact winning flower ID together. Alpha is
    // zero for empty space, 255 for the tree, and 1–25 for visible petals.
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer));
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return false;
    if (count) {
      for (let i = 0; i < hits.length; i++) {
        const a = i * 4 + 3, id = pixels[a];
        if (!id || id === 255) continue;
        hits[i] = id;
        visible[id]++;
        pixels[a] = 255;
      }
    }
    return true;
  };
}
