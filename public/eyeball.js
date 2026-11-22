// A real 3D eyeball: a textured sphere drawn with WebGL (public/haunt/eyeball.webp wraps around it, iris at the front, veins thickening at the back).
// create(canvas) -> { look(dx, dy), spinRate, stop() } or null if WebGL is not available. look() turns the iris toward a direction (-1..1);
// spinRate (degrees per second) spins it around its vertical axis, which brings the veined back round.
const VS = `attribute vec3 p; attribute vec2 t; uniform mat3 R; varying vec2 uv; varying vec3 n;
void main() { vec3 q = R * p; n = q; uv = t; gl_Position = vec4(q.x * .96, q.y * .96, -q.z * .5, 1.0); }`;
const FS = `precision mediump float; uniform sampler2D tex; varying vec2 uv; varying vec3 n;
void main() {
  vec3 N = normalize(n), L = normalize(vec3(-.45, .55, .7)), V = vec3(0., 0., 1.);
  float d = max(dot(N, L), 0.);
  vec3 c = texture2D(tex, uv).rgb * (.38 + .78 * d);
  float s = pow(max(dot(reflect(-L, N), V), 0.), 46.) * .55;      // the wet shine
  c = c * (1. - .35 * pow(1. - max(N.z, 0.), 2.)) + vec3(s);      // darker toward the rim
  gl_FragColor = vec4(c, 1.);
}`;

export function create(canvas, src = '/haunt/eyeball.webp') {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true }) || canvas.getContext('experimental-webgl');
  if (!gl) return null;
  const sh = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS); if (!vs || !fs) return null;
  const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  const LAT = 36, LON = 64, pos = [], tex = [], idx = [];
  for (let i = 0; i <= LAT; i++) { const v = i / LAT, th = v * Math.PI; for (let j = 0; j <= LON; j++) { const u = j / LON, ph = u * 2 * Math.PI;
    // u = .5 is the front (facing the viewer); the seam (u = 0 and 1) is the back
    pos.push(Math.sin(th) * Math.sin(ph - Math.PI), Math.cos(th), Math.sin(th) * Math.cos(ph - Math.PI)); tex.push(u, v); } }
  for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++) { const a = i * (LON + 1) + j, b = a + LON + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const buf = (data, attr, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); const l = gl.getAttribLocation(prog, attr); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
  buf(pos, 'p', 3); buf(tex, 't', 2);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  const uR = gl.getUniformLocation(prog, 'R'), texture = gl.createTexture();
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.clearColor(0, 0, 0, 0);
  const api = { yaw: 0, pitch: 0, spin: 0, spinRate: 0, ready: false, dead: false };
  const draw = () => {
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const y = api.yaw + api.spin, cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(api.pitch), sp = Math.sin(api.pitch);
    // R = Rx(pitch) * Ry(yaw), column-major; the front faces +z toward the viewer
    gl.uniformMatrix3fv(uR, false, new Float32Array([cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]));
    gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
  };
  let raf = 0, last = 0;
  const frame = (t) => {
    raf = 0; if (api.dead) return;
    if (api.spinRate) { api.spin += (api.spinRate * Math.PI / 180) * Math.min(0.05, (t - last) / 1000); last = t; draw(); raf = requestAnimationFrame(frame); } else { last = 0; draw(); }
  };
  const kick = () => { if (!raf && !api.dead) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const img = new Image();
  img.onload = () => {
    if (api.dead) return;
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    api.ready = true; kick(); draw();
  };
  img.src = src;
  api.look = (dx, dy) => { api.yaw = Math.max(-1, Math.min(1, dx)) * 0.62; api.pitch = Math.max(-1, Math.min(1, dy)) * 0.45; if (api.ready) { if (api.spinRate) kick(); else draw(); } };
  api.setSpin = (rate) => { api.spinRate = rate; if (rate) kick(); };
  api.stop = () => { api.dead = true; cancelAnimationFrame(raf); try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone */ } };
  return api;
}
