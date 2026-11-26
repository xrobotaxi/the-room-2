// The view out of the big windows: the painted black hole (Higgsfield) brought to life in a WebGL shader.
// What it does, following how Interstellar's black hole is made (Thorne / DNEG) and real-time renderers like Bruneton's:
//  - the lensed disk flows: the inner disk orbits faster than the outer, the near side runs one way and the far side the other, so streaks slide and shear
//  - bright and dim patches (Doppler beaming) ride along with it
//  - stars behind the hole are bent around it (an inverse lens), pile up into a sparkling ring at the edge of the shadow and slowly drift
//  - threads of light spiral in toward the shadow, and the glow at the photon ring breathes
export function createSpaceView(img) {
  const out = { ok: false, canvas: null, render() { return null; } };
  try {
    const cv = document.createElement('canvas'); cv.width = 1344; cv.height = 576;
    const gl = cv.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false }); if (!gl) return out;
    const vs = 'attribute vec2 a; varying vec2 vUv; void main(){ vUv = a * .5 + .5; gl_Position = vec4(a, 0., 1.); }';
    const fs = `precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform float uT;
const vec2 C = vec2(.629, .479); const float A = 2.3333;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= .5; } return s; }
vec3 flowSample(vec2 uv, float ph){
  vec2 p = (uv - C) * vec2(A, 1.);
  float q = mix(.10, 1., smoothstep(.03, .12, abs(p.y)));
  vec2 P = vec2(p.x, p.y / q);
  float r = length(P), w = .9 / (pow(r, 1.4) + .25), an = w * ph, cs = cos(an), sn = sin(an);
  vec2 R = vec2(cs * P.x - sn * P.y, sn * P.x + cs * P.y);
  return texture2D(uTex, C + vec2(R.x, R.y * q) / vec2(A, 1.)).rgb;
}
vec3 stars(vec2 p){
  float rho = length(p), thE = .30; if (rho < thE * 1.03) return vec3(0.);
  vec2 dir = p / rho; float beta = rho - thE * thE / rho; vec2 s = dir * beta; vec3 col = vec3(0.);
  for (int L = 0; L < 2; L++) {
    float sc = L == 0 ? 34. : 62., fl = float(L);
    vec2 g = (s + vec2(uT * .003 * (1. + fl), 0.)) * sc, id = floor(g), f = fract(g) - .5; float h = hash(id + fl * 17.);
    if (h > .90 + .03 * fl) {
      vec2 o = (vec2(hash(id + 3.1), hash(id + 7.7)) - .5) * .6; vec2 d2 = f - o;
      float mag = 1. + 1.6 * thE * thE / max(beta * beta + .02, .02); d2.x /= (1. + .5 * (mag - 1.)); // stretched around the ring
      float d = length(d2), sz = (.05 + .05 * hash(id + 9.)) * min(mag, 3.5);
      float tw = .85 + .15 * sin(uT * (1.5 + h * 4.) + h * 40.);
      vec3 sc2 = mix(vec3(.7, .8, 1.), vec3(1., .85, .65), hash(id + 5.));
      col += sc2 * smoothstep(sz, 0., d) * tw * (.5 + 1.2 * hash(id + 1.)) * smoothstep(thE * 1.03, thE * 1.25, rho);
    }
  }
  return col;
}
void main(){
  vec2 uv = vUv; uv = C + (uv - C) * (1. - .004 * sin(uT * .35));
  vec2 p = (uv - C) * vec2(A, 1.); float r = length(p), thE = .30;
  vec3 base = texture2D(uTex, uv).rgb;
  float ph1 = fract(uT / 8.), ph2 = fract(uT / 8. + .5), w1 = 1. - abs(2. * ph1 - 1.);
  vec3 fl = flowSample(uv, (ph1 - .5) * .3) * w1 + flowSample(uv, (ph2 - .5) * .3) * (1. - w1);
  float m = smoothstep(.08, .3, base.r - base.b * .9); m = max(m, smoothstep(.15, .5, max(fl.r - fl.b * .9, 0.)));
  vec3 col = mix(base, fl, m);
  float band = 1. - smoothstep(.04, .22, abs(p.y));
  float th = atan(p.y, p.x);
  float nb = fbm(vec2(p.x * 7. + uT * .35 * (p.y >= 0. ? 1. : -1.), p.y * 34.));
  float na = fbm(vec2(th * 5. + uT * .4, r * 16.));
  col *= 1. + (.5 * (mix(na, nb, band) - .5) * 1.1) * m;
  col += stars(p) * (1. - m) * .9;
  // light falling in: thin spiral threads that wind toward the shadow
  if (r > thE * .98) {
    float ph = th * 4. - log(r) * 9. + uT * .7, line = smoothstep(.92, 1., sin(ph) * .5 + .5), nz = fbm(vec2(ph * .6, r * 18. - uT * .5));
    col += vec3(1., .58, .24) * line * nz * exp(-(r - thE) * 5.5) * .3;
  }
  col += vec3(1., .5, .18) * .035 * exp(-pow((r - thE) * 7., 2.)) * (.5 + .5 * sin(uT * .8));
  gl_FragColor = vec4(col, 1.);
}`;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link'); gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const uT = gl.getUniformLocation(pr, 'uT'); gl.viewport(0, 0, cv.width, cv.height); let lastT = -1;
    out.ok = true; out.canvas = cv;
    out.render = (t) => { if (t !== lastT) { lastT = t; gl.uniform1f(uT, t); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } return cv; };
  } catch { out.ok = false; }
  return out;
}
