// Motor 3D mínimo em WebGL2: poucas formas arredondadas, desenhadas em lote,
// com luz suave, sombra projetada, brilho de contorno e a luz quente da fogueira.
(function () {
  const UB = (globalThis.UB = globalThis.UB || {});
  const FLOATS = 18; // 3 linhas da matriz, cor e transparência, luz própria e brilho
  const SHADOW = 2048;

  // ---- Matrizes 4x4 em colunas ----
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  }
  function look(eye, target) {
    const n = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = n(eye.map((v, i) => v - target[i]));
    const x = n(cross([0, 1, 0], z));
    const y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  }
  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  }
  function ortho(s, near, far) {
    return new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]);
  }
  UB.mat = { mul, look, perspective };

  // ---- Formas ----
  function lathe(profile, sides, flat = false, turn = 0) {
    const pos = [];
    const nor = [];
    const idx = [];
    const slope = (i) => {
      const a = profile[Math.max(0, i - 1)];
      const b = profile[Math.min(profile.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    };
    for (let s = 0; s < sides; s++) {
      const base = pos.length / 3;
      const edges = [s, s + 1].map((k) => (k / sides) * Math.PI * 2 + turn);
      const mid = (edges[0] + edges[1]) / 2;
      profile.forEach(([r, y], i) => {
        const [nr, ny] = slope(i);
        for (const w of edges) {
          const m = flat ? mid : w;
          pos.push(Math.cos(w) * r, y, Math.sin(w) * r);
          nor.push(Math.cos(m) * nr, ny, Math.sin(m) * nr);
        }
        if (i) {
          const k = base + i * 2;
          idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
        }
      });
    }
    return { pos, nor, idx };
  }
  function ball(rows, sides) {
    return lathe(Array.from({ length: rows + 1 }, (_, i) => [Math.sin((i / rows) * Math.PI) * 0.5, Math.cos((i / rows) * Math.PI) * 0.5]), sides);
  }
  function roundBox(r = 0.14, n = 5) {
    const pos = [];
    const nor = [];
    const idx = [];
    for (let axis = 0; axis < 3; axis++) {
      for (const side of [-1, 1]) {
        const base = pos.length / 3;
        for (let i = 0; i <= n; i++) {
          for (let j = 0; j <= n; j++) {
            const p = [0, 0, 0];
            p[axis] = side * 0.5;
            p[(axis + 1) % 3] = i / n - 0.5;
            p[(axis + 2) % 3] = j / n - 0.5;
            // Concentra os pontos nos cantos, onde está a curva.
            for (const k of [(axis + 1) % 3, (axis + 2) % 3]) p[k] = Math.sign(p[k]) * 0.5 * (1 - (1 - Math.abs(p[k]) * 2) ** 2.2);
            const core = p.map((v) => Math.max(-0.5 + r, Math.min(0.5 - r, v)));
            const d = p.map((v, k) => v - core[k]);
            const l = Math.hypot(...d) || 1;
            const m = d.map((v) => v / l);
            pos.push(...core.map((v, k) => v + m[k] * r));
            nor.push(...m);
            if (i < n && j < n) {
              const a = base + i * (n + 1) + j;
              const q = [a, a + 1, a + n + 1, a + n + 2];
              if (side > 0) idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
              else idx.push(q[0], q[1], q[2], q[1], q[3], q[2]);
            }
          }
        }
      }
    }
    return { pos, nor, idx };
  }
  function ring(thick, sides, tube) {
    const pos = [];
    const nor = [];
    const idx = [];
    for (let i = 0; i <= sides; i++) {
      for (let j = 0; j <= tube; j++) {
        const [a, b] = [(i / sides) * Math.PI * 2, (j / tube) * Math.PI * 2];
        const r = 0.5 - thick + Math.cos(b) * thick;
        pos.push(Math.cos(a) * r, Math.sin(b) * thick, Math.sin(a) * r);
        nor.push(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b));
        if (i < sides && j < tube) {
          const k = i * (tube + 1) + j;
          idx.push(k, k + 1, k + tube + 1, k + 1, k + tube + 2, k + tube + 1);
        }
      }
    }
    return { pos, nor, idx };
  }
  const SHAPES = {
    ball: () => ball(14, 20),
    orb: () => ball(7, 10),
    box: () => roundBox(),
    cyl: () => lathe([[0, 0.5], [0.4, 0.5], [0.47, 0.48], [0.5, 0.42], [0.5, -0.42], [0.47, -0.48], [0.4, -0.5], [0, -0.5]], 16),
    cone: () => lathe([[0, 0.5], [0.05, 0.47], [0.27, 0.02], [0.49, -0.42], [0.48, -0.48], [0.4, -0.5], [0, -0.5]], 14),
    bell: () => lathe([[0, 0.5], [0.2, 0.48], [0.3, 0.38], [0.36, 0.15], [0.44, -0.2], [0.5, -0.42], [0.47, -0.5], [0, -0.5]], 18),
    hex: () => lathe([[0, 0.5], [0.42, 0.5], [0.421, 0.5], [0.49, 0.47], [0.5, 0.4], [0.5, -0.5]], 6, true, Math.PI / 6),
    gem: () => lathe([[0, 0.5], [0.001, 0.5], [0.4, 0.12], [0.4, 0.119], [0.001, -0.5], [0, -0.5]], 6, true),
    ring: () => ring(0.07, 24, 8),
    aro: () => ring(0.0045, 72, 6), // contorno fino, para mostrar o alcance
  };

  const VERT = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 p; layout(location=1) in vec3 n;
  layout(location=2) in vec4 r0; layout(location=3) in vec4 r1; layout(location=4) in vec4 r2;
  layout(location=5) in vec4 color; layout(location=6) in vec2 glow;
  uniform mat4 view, light;
  out vec3 world, normal; out vec4 tint; out vec2 shine; out vec4 shade;
  void main() {
    vec4 q = vec4(p, 1.);
    world = vec3(dot(r0, q), dot(r1, q), dot(r2, q));
    vec3 m = n / max(r0.xyz * r0.xyz + r1.xyz * r1.xyz + r2.xyz * r2.xyz, 1e-6);
    normal = vec3(dot(r0.xyz, m), dot(r1.xyz, m), dot(r2.xyz, m));
    tint = color; shine = glow; shade = light * vec4(world, 1.);
    gl_Position = view * vec4(world, 1.);
  }`;
  const FRAG = `#version 300 es
  precision highp float; precision highp sampler2DShadow;
  in vec3 world, normal; in vec4 tint; in vec2 shine; in vec4 shade;
  uniform vec3 eye, sun, sky, ground, fire, fog, center; uniform float fireOn, reach, painted;
  uniform sampler2DShadow shadow; uniform sampler2D paint; uniform vec4 area;
  out vec4 color;
  float lit(vec3 N) {
    vec3 s = shade.xyz / shade.w * .5 + .5;
    if (any(lessThan(s, vec3(0.))) || any(greaterThan(s, vec3(1.)))) return 1.;
    float v = 0.;
    for (int i = 0; i < 4; i++) v += texture(shadow, vec3(s.xy + vec2(i & 1, i >> 1) * 1.4 / ${SHADOW}. - .0004, s.z - .0016));
    return v * .25;
  }
  void main() {
    vec3 N = normalize(normal), V = normalize(eye - world);
    vec3 base = tint.rgb;
    if (painted > .5) base = pow(texture(paint, (world.xz - area.xy) / area.zw).rgb, vec3(2.2));
    float wrap = smoothstep(-.25, .85, dot(N, sun));
    float s = lit(N);
    vec3 l = mix(ground, sky, N.y * .5 + .5) * .8 + vec3(.80, .70, .55) * wrap * mix(.12, 1., s);
    vec3 f = fire - world;
    l += vec3(1.5, .62, .18) * (painted > .5 ? .45 : 1.) * fireOn * max(0., dot(N, normalize(f)) * .7 + .3) / (1. + dot(f, f) * .9);
    vec3 c = base * l;
    float spec = pow(max(dot(N, normalize(sun + V)), 0.), mix(12., 70., shine.y));
    c += spec * shine.y * .55 * s;
    if (painted < .5) c += base * pow(1. - max(dot(N, V), 0.), 3.) * vec3(.35, .4, .6);
    c = mix(c, tint.rgb * 1.5, shine.x);
    float far = smoothstep(reach, reach * 1.75, length(world.xz - center.xz));
    c = mix(c, fog, far * (1. - shine.x));
    c = c / (1. + max(0., max(c.r, max(c.g, c.b)) - 1.) * .6);
    color = vec4(pow(max(c, 0.), vec3(1. / 2.2)), 1.) * tint.a;
  }`;
  const DEPTH = `#version 300 es
  precision highp float; void main() {}`;

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(p, i);
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }

  const colors = new Map();
  UB.rgb = function (hex) {
    if (!colors.has(hex)) colors.set(hex, [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2));
    return colors.get(hex);
  };

  UB.Engine = class {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = (this.gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true }));
      if (!gl) throw new Error('Este navegador não tem WebGL2.');
      this.main = program(gl, VERT, FRAG);
      this.depth = program(gl, VERT, DEPTH);
      this.meshes = {};
      for (const [name, make] of Object.entries(SHAPES)) {
        const { pos, nor, idx } = make();
        const data = new Float32Array(pos.length * 2);
        for (let i = 0; i < pos.length / 3; i++) data.set([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], i * 6);
        const v = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, v);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        const e = gl.createBuffer();
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
        this.meshes[name] = { v, e, count: idx.length };
      }
      this.layers = { still: {}, live: {}, clear: {} };
      this.stack = [];
      this.m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      this.alpha = 1;
      this.target('live');
      this.shadowMap = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.shadowBuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.paint = gl.createTexture();
      this.painted = null;
    }

    // ---- Montagem da cena ----
    target(name) {
      this.layer = this.layers[name];
      return this;
    }
    clear(name) {
      for (const b of Object.values(this.layers[name])) b.n = 0;
    }
    batch(shape) {
      let b = this.layer[shape];
      if (b) return b;
      const { gl } = this;
      b = this.layer[shape] = { data: new Float32Array(FLOATS * 64), n: 0, buffer: gl.createBuffer(), vao: gl.createVertexArray(), dirty: true };
      const mesh = this.meshes[shape];
      gl.bindVertexArray(b.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.v);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      [[2, 4, 0], [3, 4, 16], [4, 4, 32], [5, 4, 48], [6, 2, 64]].forEach(([loc, size, at]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, at);
        gl.vertexAttribDivisor(loc, 1);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.e);
      gl.bindVertexArray(null);
      return b;
    }
    compose(x, y, z, sx, sy, sz, rx, ry, rz) {
      const m = this.m;
      const [cx, snx, cy, sny, cz, snz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
      // Giro: em Z, depois X, depois Y.
      const a = [
        (cy * cz + sny * snx * snz) * sx, (-cy * snz + sny * snx * cz) * sy, sny * cx * sz,
        cx * snz * sx, cx * cz * sy, -snx * sz,
        (-sny * cz + cy * snx * snz) * sx, (sny * snz + cy * snx * cz) * sy, cy * cx * sz,
      ];
      const o = [];
      for (let r = 0; r < 12; r += 4) {
        for (let c = 0; c < 3; c++) o.push(m[r] * a[c] + m[r + 1] * a[3 + c] + m[r + 2] * a[6 + c]);
        o.push(m[r] * x + m[r + 1] * y + m[r + 2] * z + m[r + 3]);
      }
      return o;
    }
    // Desenha com um sistema de coordenadas próprio, para articular partes.
    group([x, y, z], [rx, ry, rz], size, draw) {
      const old = this.m;
      const [sx, sy, sz] = Array.isArray(size) ? size : [size, size, size];
      this.m = this.compose(x, y, z, sx, sy, sz, rx, ry, rz);
      draw();
      this.m = old;
    }
    add(shape, color, [x, y, z], [sx, sy, sz], turn, glow = 0, gloss = 0.25) {
      const b = this.batch(shape);
      if ((b.n + 1) * FLOATS > b.data.length) {
        const bigger = new Float32Array(b.data.length * 2);
        bigger.set(b.data);
        b.data = bigger;
      }
      const at = b.n++ * FLOATS;
      b.data.set(this.compose(x, y, z, sx, sy, sz, ...(turn || [0, 0, 0])), at);
      b.data.set(UB.rgb(color), at + 12);
      b.data[at + 15] = this.alpha;
      b.data[at + 16] = glow;
      b.data[at + 17] = gloss;
      b.dirty = true;
    }

    setPaint(image) {
      const { gl } = this;
      gl.bindTexture(gl.TEXTURE_2D, this.paint);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    drawLayer(name, at) {
      const { gl } = this;
      for (const [shape, b] of Object.entries(this.layers[name])) {
        if (!b.n) continue;
        gl.bindVertexArray(b.vao);
        if (b.dirty) {
          gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
          gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, b.n * FLOATS), name === 'still' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
          b.dirty = false;
        }
        if (at && at.painted) gl.uniform1f(at.painted, 0);
        gl.drawElementsInstanced(gl.TRIANGLES, this.meshes[shape].count, gl.UNSIGNED_SHORT, 0, b.n);
      }
    }

    // scene: view, eye, center, reach, fire, fireOn, sky, ground, fog, area (chão pintado)
    render(scene) {
      const { gl } = this;
      const sun = [-0.42, 0.8, 0.43];
      const c = scene.center;
      const lightView = look([c[0] + sun[0] * 30, 30 * sun[1], c[2] + sun[2] * 30], [c[0], 0, c[2]]);
      const light = mul(ortho(scene.reach, 1, 60), lightView);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth.p);
      gl.uniformMatrix4fv(this.depth.at.view, false, light);
      this.drawLayer('still');
      this.drawLayer('live');

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      const { at } = this.main;
      gl.clearColor(...(scene.area ? [...scene.fog.map((v) => v ** (1 / 2.2)), 1] : [0, 0, 0, 0]));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.main.p);
      gl.uniformMatrix4fv(at.view, false, scene.view);
      gl.uniformMatrix4fv(at.light, false, light);
      const l = Math.hypot(...sun);
      gl.uniform3fv(at.sun, sun.map((v) => v / l));
      for (const k of ['eye', 'center', 'sky', 'ground', 'fog', 'fire']) gl.uniform3fv(at[k], scene[k]);
      gl.uniform1f(at.reach, scene.reach);
      gl.uniform1f(at.fireOn, scene.fireOn);
      gl.uniform4fv(at.area, scene.area || [0, 0, 1, 1]);
      gl.uniform1f(at.painted, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
      gl.uniform1i(at.shadow, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.paint);
      gl.uniform1i(at.paint, 1);
      if (scene.area) this.floor(scene, at);
      this.drawLayer('still', at);
      this.drawLayer('live', at);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.drawLayer('clear', at);
      gl.depthMask(true);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0);
    }

    // O chão é uma caixa achatada cuja face de cima recebe a pintura.
    floor(scene, at) {
      const { gl } = this;
      if (!this.layers.floor) {
        this.layers.floor = {};
        const old = this.layer;
        this.target('floor');
        const [x, z, w, h] = scene.area;
        this.add('box', '#ffffff', [x + w / 2, -2, z + h / 2], [w * 1.6, 4, h * 1.6], null, 0, 0);
        this.layer = old;
      }
      const b = this.layers.floor.box;
      gl.bindVertexArray(b.vao);
      if (b.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, FLOATS), gl.STATIC_DRAW);
        b.dirty = false;
      }
      gl.uniform1f(at.painted, 1);
      gl.drawElementsInstanced(gl.TRIANGLES, this.meshes.box.count, gl.UNSIGNED_SHORT, 0, 1);
      gl.uniform1f(at.painted, 0);
    }
  };
})();
