// path-shaders.js: the GLSL behind path-scene.js. Light is added up in a float buffer, then bloomed,
// smeared along the direction of travel and tone-mapped onto the page background.

export const NEAR = 0.6;
export const FLOOR = -7;

const COMMON = `#version 300 es
precision highp float;
uniform vec3 uC, uR, uU, uF, uCenter, uTint, uCold, uMoodA, uMoodB, uHalo;
uniform vec2 uFocal, uShift, uRes, uPointer;
uniform float uTime, uReveal, uWeak, uBack, uGate, uFar, uMirror, uWarp, uFocus, uId, uSwirl, uSpin, uCore, uGrid, uCell, uSize;
#define TAU 6.2831853
vec3 toView(vec3 p) { p -= uC; return vec3(dot(p, uR), dot(p, uU), dot(p, uF)); }
float grown(float z) { return smoothstep(0.0, 34.0, uReveal * (uFar + 34.0) + z); }
vec3 reflectDown(vec3 p) {
  if (uMirror < 0.5) return p;
  p.y = ${2 * FLOOR}.0 - p.y;
  p.x += sin(p.y * 1.7 + uTime * 1.6 + p.z * 0.4) * 0.16;
  return p;
}
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// Bits of a tower: 1 = in the weak domain, 2 = not cleared.
float spotlight(float bits) {
  float weak = mod(bits, 2.0), back = step(2.0, bits);
  return mix(1.0, mix(0.07, 2.4, weak), uWeak) * mix(1.0, mix(0.07, 2.4 + 0.9 * sin(uTime * 4.0), back), uBack);
}
float aside() { return 1.0 - 0.75 * max(uWeak, uBack); }`;

// Lines: instanced quads. 1 path walked, 2 path ahead, 3 tower, 4 gate tick, 5 constellation, 6 strand, 7 star, 8 rail.
export const LINE_VS = `${COMMON}
in vec2 aCorner; in vec3 aA, aB; in vec4 aColor; in vec4 aMeta; // width, kind, id, param
out vec2 vUv; out vec4 vColor; out vec3 vMeta;
void main() {
  float kind = aMeta.y, light = 1.0;
  vec3 a = aA, b = aB;
  if (kind == 7.0) {                                           // stars follow the camera and stretch with speed
    if (uMirror > 0.5) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
    a.z = uC.z + 30.0 - mod(uC.z + 30.0 - a.z, 260.0);
    a.x += floor((uC.x - a.x) / 220.0 + 0.5) * 220.0;
    b = a - uF * (0.05 + uWarp * 26.0 * (0.4 + aMeta.w));
    light = (0.35 + 0.65 * abs(sin(uTime * 0.5 + aMeta.w * 60.0))) * (1.0 + uWarp * 1.6);
  }
  else if (kind == 3.0) { float g = grown(a.z); b.y = mix(a.y, b.y, g); light = spotlight(aMeta.z) * g; }
  else if (kind == 5.0) light = max(uWeak, 0.0);
  else {
    light = grown(max(a.z, b.z));
    if (kind != 4.0 && kind != 8.0) light *= aside();
  }
  if (kind == 4.0 || kind == 8.0) {
    float d = uGate - aMeta.z;                       // -1 = one gate away, 0 = here
    float sweep = smoothstep(-0.8, -0.06, d);
    float frac = fract(aMeta.w), role = floor(aMeta.w);  // 0 rest, 1 now, 2 gap
    light *= mix(0.12, 1.0, step(frac, sweep)) * smoothstep(-3.4, -1.0, d);
    light *= 1.0 + 3.0 * exp(-pow((sweep - frac) * 26.0, 2.0)) * step(d, -0.07);   // the hand that draws the ring
    float pass = smoothstep(0.24, 0.46, d);                                       // going through closes the gap
    if (role == 2.0) light *= mix(0.55 + 0.9 * exp(-40.0 * pow(fract(uTime * 0.28) - frac, 2.0)), 2.4, pass);
    if (role == 0.0) { light *= 0.32; if (kind == 4.0) b = mix(aA, aB, 0.4); }
  }
  if (kind == 6.0) {                                 // strands glow brighter where they open into a gate
    float d = uGate - aMeta.z;
    light *= 0.55 + 0.75 * exp(-d * d * 1.8);
  }
  a = reflectDown(a); b = reflectDown(b);
  vec3 va = toView(a), vb = toView(b);
  vUv = aCorner; vColor = aColor; vMeta = vec3(kind, aMeta.w, 0.0);
  if (va.z < ${NEAR} && vb.z < ${NEAR}) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  if (va.z < ${NEAR}) va = mix(va, vb, (${NEAR} - va.z) / (vb.z - va.z));
  if (vb.z < ${NEAR}) vb = mix(vb, va, (${NEAR} - vb.z) / (va.z - vb.z));
  vec2 half_ = uRes * 0.5;
  vec2 sa = (va.xy * uFocal / va.z + uShift) * half_, sb = (vb.xy * uFocal / vb.z + uShift) * half_;
  vec2 along = sb - sa; float len = max(length(along), 0.001); along /= len;
  float z = aCorner.x < 0.5 ? va.z : vb.z;
  float px = uFocal.y * half_.y / z;
  float thin = kind == 6.0 || kind == 7.0 ? 0.0006 : 0.0009;
  float w = clamp(aMeta.x * px, uRes.y * thin, uRes.y * (kind == 3.0 ? 0.02 : 0.006)) * 3.0;   // 3x: room for the glow
  vec2 p = mix(sa, sb, aCorner.x) + vec2(-along.y, along.x) * aCorner.y * w;
  float fog = exp(-z * 0.0085) * smoothstep(${NEAR}, 4.0, z);
  vColor.a *= light * fog * (uMirror > 0.5 ? 0.2 : 1.0);
  vMeta.z = aCorner.x;
  gl_Position = vec4(p / half_, 0.0, 1.0);
}`;
export const LINE_FS = `${COMMON}
in vec2 vUv; in vec4 vColor; in vec3 vMeta; out vec4 o;
void main() {
  float d = abs(vUv.y);
  float a = smoothstep(0.42, 0.22, d) + 0.2 * exp(-d * d * 7.0) * (1.0 - d);
  if (vMeta.x == 2.0) a *= 0.3 + 1.1 * smoothstep(0.35, 0.65, abs(fract(vMeta.y + vMeta.z * 0.5 - uTime * 0.6) - 0.5) * 2.0);
  if (vMeta.x == 3.0) a *= 0.1 + 0.9 * vMeta.z * vMeta.z;               // a tower fades into the sea
  if (vMeta.x == 5.0) a *= 0.9 + 1.6 * pow(0.5 + 0.5 * sin(vMeta.z * 9.0 - uTime * 3.4), 6.0);
  if (vMeta.x == 6.0) a *= 0.4 + 2.6 * pow(0.5 + 0.5 * cos((vMeta.y - uTime * 0.42) * TAU), 14.0);  // pulses run ahead
  if (vMeta.x == 7.0) a *= mix(1.0, 1.0 - vMeta.z, clamp(uWarp * 4.0, 0.0, 1.0));
  if (vMeta.x == 8.0) a *= (1.0 - vMeta.z) * (1.0 - vMeta.z);
  o = vec4(vColor.rgb * vColor.a * a, 1.0);
}`;

// Points: 0 light in a tower, 1 tower top, 2 spark on the path, 3 the light at the end, 4 light of a gate.
export const POINT_VS = `${COMMON}
in vec3 aPos, aFrom; in vec4 aColor; in vec4 aMeta; // size, kind, bits, seed
in float aRise;
out vec4 vColor; out float vKind, vBlur;
void main() {
  float kind = aMeta.y, seed = aMeta.w, light = 1.0; vec3 p = aPos; vec3 tint = aColor.rgb;
  if (kind == 0.0) {
    float g = grown(p.z), k = smoothstep(0.0, 1.0, clamp(g * 1.5 - seed * 0.5, 0.0, 1.0));
    float h = fract(aRise + uTime * (0.015 + 0.03 * seed));
    vec3 home = vec3(p.x, ${FLOOR}.0 + (p.y - ${FLOOR}.0) * h, p.z);
    vec3 orb = aFrom; orb.xy = turn(uTime * (0.05 + 0.07 * seed)) * orb.xy;
    orb += vec3(sin(uTime * 0.7 + seed * 50.0), cos(uTime * 0.6 + seed * 80.0), sin(uTime * 0.5 + seed * 30.0)) * 0.7;
    orb.x *= uFocal.y / uFocal.x > 1.0 ? 1.55 : 0.72;
    orb = uHalo + orb * mix(1.0, 0.02, uCore);
    p = mix(orb, home, k);
    p.xy += vec2(sin(k * 3.1416 + seed * 40.0), cos(seed * 55.0)) * sin(k * 3.1416) * 9.0;
    light = mix(1.9 + uCore * 1.5, (0.25 + 0.75 * h) * spotlight(aMeta.z), k);
    tint = mix(mix(tint, vec3(1.0), 0.25), tint, k);
  } else if (kind == 1.0) { float g = grown(p.z); p.y = mix(${FLOOR}.0, p.y, g); light = g * spotlight(aMeta.z); }
  else if (kind == 2.0) light = grown(p.z) * aside();
  else if (kind == 3.0) light = smoothstep(0.75, 1.0, uReveal) * aside();
  else {
    float d = uGate - uId;                                                        // 0 = standing in front of it
    float k = smoothstep(0.0, 1.0, clamp((d + 1.3 - seed * 0.42) / 0.78, 0.0, 1.0));  // the lights gather
    float burst = smoothstep(0.3, 0.92, d);                                       // and burst as you go through
    vec3 q = mix(aFrom, aPos, k);
    q.xy = turn((1.0 - k) * 2.6 * uSwirl + uTime * uSpin + burst * (0.6 + seed)) * q.xy;
    q += (1.0 - k) * vec3(sin(uTime * 0.6 + seed * 90.0), cos(uTime * 0.5 + seed * 70.0), sin(uTime * 0.4 + seed * 50.0)) * 1.4;
    q += normalize(q + 0.001) * sin(uTime * 1.4 + seed * 9.0) * 0.07 * k;
    q.xy *= 1.0 + burst * (0.5 + 2.2 * seed);
    q.z += burst * (fract(seed * 7.7) - 0.25) * 30.0;
    p = uCenter + q;
    tint = mix(uCold, uTint, k); tint = mix(tint, vec3(1.0), aColor.r * 0.75);
    light = mix(0.3, 1.0, k) * smoothstep(-3.2, -1.1, d) * (1.0 + 0.9 * exp(-pow((k - 0.86) * 9.0, 2.0)));
    light *= 0.72 + 0.28 * sin(uTime * 2.0 + seed * 140.0);
  }
  p = reflectDown(p);
  vec3 v = toView(p);
  vColor = vec4(tint, aColor.a); vKind = kind; vBlur = 0.0;
  if (v.z < ${NEAR} || (uMirror > 0.5 && kind == 3.0)) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; return; }
  float fog = kind == 3.0 ? smoothstep(460.0, 40.0, v.z) : exp(-v.z * 0.0085) * smoothstep(${NEAR}, 3.0, v.z);
  float px = uFocal.y * uRes.y * 0.5 / v.z, size = max(aMeta.x * px, 1.3);
  if (kind != 3.0 && kind != 1.0) {                                               // out of focus: larger and fainter
    float blur = min(uRes.y * 0.03, abs(1.0 / v.z - 1.0 / uFocus) * uRes.y * 0.075);
    vBlur = clamp(blur / 9.0, 0.0, 1.0);
    light *= mix(1.0, pow(size / (size + blur), 1.35), 0.96);
    size += blur;
  }
  vColor.a *= light * fog * (uMirror > 0.5 ? 0.22 : 1.0);
  gl_PointSize = min(size, uRes.y * (kind == 3.0 ? 1.1 : 0.05));
  vec2 at = v.xy * uFocal / v.z + uShift;
  if (kind == 4.0 || kind == 0.0) {                                               // the pointer parts the lights
    vec2 away = (at - uPointer) * vec2(uRes.x / uRes.y, 1.0);
    at += away / (length(away) + 0.02) * exp(-dot(away, away) * 26.0) * 0.07;
  }
  gl_Position = vec4(at, 0.0, 1.0);
}`;
export const POINT_FS = `${COMMON}
in vec4 vColor; in float vKind, vBlur; out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
  float a = vKind == 3.0 ? pow(1.0 - d, 2.6) * 0.55 : mix(exp(-d * d * 4.5), smoothstep(1.0, 0.72, d) * (0.55 + 0.45 * d), vBlur);
  o = vec4(vColor.rgb * vColor.a * a, 1.0);
}`;

// The sea: a grid of points that travels with the camera, so it never ends.
export const SEA_VS = `${COMMON}
uniform vec4 uRing; // x, z, radius, strength of the wave a gate sends out
out vec4 vColor; out float vKind, vBlur;
void main() {
  float n = uGrid; vec2 cell = vec2(mod(float(gl_VertexID), n), floor(float(gl_VertexID) / n)) - n * 0.5;
  vec2 at = (cell + floor(uC.xz / uCell)) * uCell;
  float far = length(at - uC.xz);
  float wave = sin(at.x * 0.21 + uTime * 0.9) * 0.5 + sin(at.y * 0.17 - uTime * 0.7 + at.x * 0.09) * 0.65 + sin((at.x + at.y) * 0.43 + uTime * 1.3) * 0.22;
  float r = length(at - uRing.xy);
  float ripple = uRing.w * exp(-pow((r - uRing.z) * 0.16, 2.0));
  wave += ripple * 2.6;
  vec3 v = toView(vec3(at.x, ${FLOOR}.0 - 0.4 + wave * 0.7, at.y));
  vKind = 5.0; vBlur = 0.0;
  if (v.z < ${NEAR}) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; return; }
  float crest = smoothstep(-0.2, 1.5, wave);
  vColor = vec4(mix(uMoodA, uMoodB, crest) * (0.7 + crest) + ripple * uTint * 0.8, 1.0);
  vColor.a = (0.16 + 1.5 * crest * crest) * exp(-far * 0.013) * smoothstep(uGrid * uCell * 0.5, uGrid * uCell * 0.32, far) * smoothstep(${NEAR}, 7.0, v.z)
    * mix(0.25, 1.0, smoothstep(0.0, 0.3, uReveal)) * mix(1.0, 0.55, max(uWeak, uBack));
  gl_PointSize = clamp((0.1 + 0.13 * crest) * uFocal.y * uRes.y * 0.5 / v.z, 1.0, uRes.y * 0.012);
  gl_Position = vec4(v.xy * uFocal / v.z + uShift, 0.0, 1.0);
}`;

const SCREEN = `#version 300 es
precision highp float;
in vec2 aCorner; out vec2 vUv;
void main() { vUv = vec2(aCorner.x, aCorner.y * 0.5 + 0.5); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`;
export const SCREEN_VS = SCREEN;

// The sky: slow silk of light in the colours of the chapter, mirrored in the sea.
export const SKY_FS = `${COMMON}
in vec2 vUv; out vec4 o;
void main() {
  vec2 s = (vUv * 2.0 - 1.0 - uShift) / uFocal;
  vec3 d = normalize(uF + uR * s.x + uU * s.y);
  float below = smoothstep(0.03, -0.05, d.y), h = sqrt(d.y * d.y + 0.0006);
  vec2 p = d.xz / (h + 0.42) * 1.25 + vec2(0.0, -uC.z * 0.006);
  float drift = uTime * 0.045;
  for (float i = 1.0; i < 5.0; i += 1.0) p += vec2(sin(p.y * 1.25 * i + drift * i + 1.7), cos(p.x * 1.1 * i - drift * i)) * 0.62 / i;
  float silk = pow(0.5 + 0.5 * sin(p.x * 1.6 + p.y * 1.1), 5.0), veil = pow(0.5 + 0.5 * cos(p.y * 1.3 - p.x * 0.7 + 1.0), 3.0);
  float lift = smoothstep(0.0, 0.2, h) * smoothstep(1.1, 0.25, h);
  vec3 c = (uMoodA * veil * 0.2 + uMoodB * silk * 0.24) * lift;
  c += mix(uMoodA, uMoodB, 0.5) * exp(-h * 11.0) * 0.2;
  o = vec4(c * mix(1.0, 0.42, below) * mix(0.35, 1.0, smoothstep(0.0, 0.5, uReveal)), 1.0);
}`;

export const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uMap; uniform vec2 uStep; uniform float uFirst;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(uMap, vUv).rgb * 4.0;
  c += texture(uMap, vUv + uStep).rgb + texture(uMap, vUv - uStep).rgb;
  c += texture(uMap, vUv + vec2(uStep.x, -uStep.y)).rgb + texture(uMap, vUv - vec2(uStep.x, -uStep.y)).rgb;
  c /= 8.0;
  if (uFirst > 0.5) c = min(c, vec3(6.0)) * smoothstep(0.05, 0.75, max(c.r, max(c.g, c.b)));   // only what is bright
  o = vec4(c, 1.0);
}`;
export const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uMap; uniform vec2 uStep; uniform float uGain;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  for (float x = -1.0; x < 1.5; x += 1.0) for (float y = -1.0; y < 1.5; y += 1.0)
    c += texture(uMap, vUv + vec2(x, y) * uStep).rgb * (2.0 - abs(x)) * (2.0 - abs(y));
  o = vec4(c / 16.0 * uGain, 1.0);
}`;

// Onto the page: a shock wave bends the picture, speed smears it and splits its colours.
export const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uMap, uGlow; uniform vec2 uCenter2, uSize2; uniform vec3 uBg; uniform vec2 uShock; uniform float uSpeed, uFlash, uTime, uTaps;
in vec2 vUv; out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 aspect = vec2(uSize2.x / uSize2.y, 1.0), out_ = vUv - uCenter2;
  float r = length(out_ * aspect);
  float wave = uShock.y * exp(-pow((r - uShock.x) * 9.0, 2.0));
  vec2 uv = vUv - normalize(out_ + 0.0001) * wave * 0.045;
  float amount = uSpeed * 0.085 * smoothstep(0.02, 0.7, r) + wave * 0.05 + 0.0016 * r;
  float grain = hash(gl_FragCoord.xy + fract(uTime) * 61.0);
  vec3 c = vec3(0.0), sum = vec3(0.0);
  for (float i = 0.0; i < uTaps; i += 1.0) {
    float t = (i + grain) / uTaps;
    vec3 w = vec3(1.0 - t, 1.0 - abs(t * 2.0 - 1.0) + 0.15, t) + 0.12;
    c += texture(uMap, uv - (uv - uCenter2) * amount * (t - 0.35)).rgb * w; sum += w;
  }
  c /= sum;
  c += texture(uGlow, uv).rgb + uFlash * vec3(0.8, 1.0, 0.5) * exp(-r * 3.4) * 0.5;
  c = max(mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 1.28), 0.0);
  c = 1.0 - exp(-c * 1.35);
  c = max(mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 1.12), 0.0);
  c *= 1.0 - 0.38 * smoothstep(0.45, 1.25, length((vUv - 0.5) * aspect));
  c = uBg + c * (1.0 - uBg);
  o = vec4(c + (grain - 0.5) * 0.014, 1.0);
}`;
