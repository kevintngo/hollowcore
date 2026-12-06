import { SHADOW_COMMON } from './keylight';

export const LIGHT_COMMON = `
uniform sampler2D uLight;
uniform vec2 uLmSize;
uniform vec3 uAmbient;
uniform vec3 uFog;
uniform float uFogDensity;
uniform vec4 uDynPos[8];
uniform vec4 uDynCol[8];
uniform int uDynN;
uniform float uBand;

vec3 dynLight(vec3 p, vec3 n, float omni) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uDynN) break;
    vec4 L = uDynPos[i];
    vec3 d = L.xyz - p;
    float d2 = dot(d, d);
    float r2 = L.w * L.w;
    if (d2 > r2) continue;
    float f = 1.0 - d2 / r2;
    float ndl = mix(max(dot(n, d * inversesqrt(max(d2, 1e-4))), 0.0) * 0.85 + 0.15, 1.0, omni);
    acc += uDynCol[i].rgb * (f * f) * ndl;
  }
  return acc;
}

vec3 band(vec3 L) {
  float l = dot(L, vec3(0.3, 0.55, 0.15));
  if (l < 1e-4) return L;
  float s = 3.5;
  float f = l * s;
  float fi = floor(f);
  float q = (fi + smoothstep(0.3, 0.7, f - fi)) / s;
  return L * mix(1.0, q / l, uBand);
}

vec3 applyFog(vec3 col, vec3 p) {
  float d = length(p - cameraPosition) * uFogDensity;
  float fog = 1.0 - exp(-d * d);
  return mix(col, uFog, clamp(fog, 0.0, 1.0));
}
`;

export const WORLD_VERT = `
attribute float layer;
attribute float ceilH;
attribute float wet;
attribute float alt;
attribute float deep;
varying vec2 vUv;
varying float vLayer;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vCeil;
varying float vWet;
varying float vAlt;
varying float vDeep;
void main() {
  vUv = uv;
  vLayer = layer;
  vCeil = ceilH;
  vWet = wet;
  vAlt = alt;
  vDeep = deep;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const WORLD_FRAG = `
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform sampler2D uRefl;
uniform sampler2D uNoise;
uniform mat4 uReflMat;
uniform float uReflOn;
uniform float uTime;
uniform float uWallLift;
uniform float uRipple;
uniform vec3 uGrime;
uniform float uPatch;
uniform float uPatchWet;
uniform float uBump;
uniform float uRelief;
varying vec2 vUv;
varying float vLayer;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vCeil;
varying float vWet;
varying float vAlt;
varying float vDeep;
${LIGHT_COMMON}
${SHADOW_COMMON}
float lumi(vec3 c) {
  return dot(c, vec3(0.3, 0.55, 0.15));
}
vec3 rimOf(vec2 f, int m) {
  vec3 r = vec3(9.0, 0.0, 0.0);
  if ((m & 1) != 0 && 1.0 - f.x < r.x) r = vec3(1.0 - f.x, 1.0, 0.0);
  if ((m & 2) != 0 && f.x < r.x) r = vec3(f.x, -1.0, 0.0);
  if ((m & 4) != 0 && 1.0 - f.y < r.x) r = vec3(1.0 - f.y, 0.0, 1.0);
  if ((m & 8) != 0 && f.y < r.x) r = vec3(f.y, 0.0, -1.0);
  float c = max(1.0 - f.x, 1.0 - f.y);
  if ((m & 16) != 0 && c < r.x) r = vec3(c, 0.7071, 0.7071);
  c = max(f.x, 1.0 - f.y);
  if ((m & 32) != 0 && c < r.x) r = vec3(c, -0.7071, 0.7071);
  c = max(1.0 - f.x, f.y);
  if ((m & 64) != 0 && c < r.x) r = vec3(c, 0.7071, -0.7071);
  c = max(f.x, f.y);
  if ((m & 128) != 0 && c < r.x) r = vec3(c, -0.7071, -0.7071);
  return r;
}
vec3 dynGlint(vec3 p, vec3 n, vec3 V, float shine) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uDynN) break;
    vec4 L = uDynPos[i];
    vec3 d = L.xyz - p;
    float d2 = dot(d, d);
    float r2 = L.w * L.w;
    if (d2 > r2) continue;
    float f = 1.0 - d2 / r2;
    vec3 H = normalize(d * inversesqrt(max(d2, 1e-4)) + V);
    acc += uDynCol[i].rgb * (f * f) * pow(max(dot(n, H), 0.0), shine);
  }
  return acc;
}
vec2 rippleSlope(vec2 w) {
  vec2 a = texture(uNoise, w * 0.31 + uTime * vec2(0.019, 0.011)).gb - 0.5;
  vec2 b = texture(uNoise, w * 0.73 + uTime * vec2(-0.013, 0.023)).bg - 0.5;
  return a * 0.22 + b * 0.16;
}
void main() {
  vec3 N = normalize(vNormal);
  if (vWet < -0.5 && vWet > -1.5) {
    vec3 rim = rimOf(vUv, int(vAlt + 0.5));
    float d = rim.x * 3.0;
    vec2 w = vWorld.xz;
    vec3 paint = texture(uTex, vec3(w / 3.0, vLayer)).rgb;
    vec3 broad = texture(uTex, vec3(w / 9.0, vLayer), 8.0).rgb;
    float n1 = texture(uNoise, w * 0.031).r;
    float n2 = texture(uNoise, w * 0.13 + 0.41).g;
    float coping = 1.0 - smoothstep(0.3, 0.34, d);
    vec3 alb = mix(broad * (0.84 + 0.32 * n1), paint, coping * 0.8);
    vec3 lr = d < 2.9 ? texture(uLight, (w + rim.yz * (d + 0.35)) / uLmSize).rgb : vec3(0.0);
    float spill = coping * 0.8 + (1.0 - coping) * 0.4 * exp(-d / 0.8);
    vec3 light = band(uAmbient * 1.25 + lr * spill) + dynLight(vWorld, N, 0.0);
    float bevel = 1.0 - smoothstep(0.035, 0.07, d);
    vec3 col = alb * light * (1.0 + 0.7 * bevel);
    col *= 1.0 - 0.3 * (smoothstep(0.3, 0.34, d) - smoothstep(0.36, 0.48, d));
    col *= mix(1.0, 0.16, smoothstep(0.4, 7.5, vDeep * 3.0)) * (0.93 + 0.14 * n2);
    gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
    return;
  }
  bool btop = vWet < -1.5;
  int bm = btop ? int(vAlt + 0.5) : 0;
  bool turned = (bm & 256) != 0;
  vec2 tuv = turned ? vec2(vUv.y, 1.0 - vUv.x) : vUv;
  vec3 albedo = texture(uTex, vec3(tuv, vLayer)).rgb;
  vec3 raw = albedo;
  vec4 lm = texture(uLight, (vWorld.xz + N.xz * 0.26) / uLmSize);
  float sh = keyShadow(vWorld, N);
  vec3 Lt = lm.rgb * mix(uShadowK, 1.0, sh);
  float ao = lm.a;
  float patchK = 0.0;
  if (btop) {
    ao = mix(ao, 1.0, 0.75);
    albedo *= 0.88 + 0.24 * texture(uNoise, vWorld.xz * 0.077 + 0.31).g;
  } else if (N.y > 0.5) {
    vec2 w = vWorld.xz;
    float n1 = texture(uNoise, w * 0.021).r;
    float n2 = texture(uNoise, w * 0.077 + 0.31).g;
    float n3 = texture(uNoise, w * 0.29 + 0.67).b;
    if (vAlt > -0.5) {
      float m = n1 * 0.72 + n2 * 0.28 + (n3 - 0.5) * 0.07;
      if (uPatchWet > 0.5) {
        vec2 bend = rippleSlope(w) * 0.05;
        patchK = smoothstep(uPatch, uPatch + 0.004, m);
        float depth = smoothstep(uPatch + 0.004, uPatch + 0.1, m);
        float damp = smoothstep(uPatch - 0.035, uPatch, m) * (1.0 - patchK);
        if (patchK > 0.0) {
          vec3 under = texture(uTex, vec3(vUv + bend * 0.6, vLayer)).rgb * vec3(0.42, 0.52, 0.52);
          vec3 deep = texture(uTex, vec3(vUv + vec2(0.37, 0.61) + bend, vAlt)).rgb;
          albedo = mix(albedo, mix(under, deep, depth), patchK);
          albedo *= 1.0 + 0.5 * patchK * (1.0 - smoothstep(uPatch + 0.004, uPatch + 0.009, m));
        }
        albedo *= 1.0 - 0.3 * damp;
      } else {
        patchK = smoothstep(uPatch, uPatch + 0.03, m);
        if (patchK > 0.0) albedo = mix(albedo, texture(uTex, vec3(vUv + vec2(0.37, 0.61), vAlt)).rgb, patchK);
        albedo *= 1.0 - 0.35 * smoothstep(0.0, 0.5, patchK) * smoothstep(1.0, 0.5, patchK);
      }
    }
    float g = clamp(smoothstep(0.45, 0.85, n1 * 0.5 + n2 * 0.35 + n3 * 0.15) * 0.75 + (1.0 - ao) * 0.9, 0.0, 1.0);
    albedo *= mix(vec3(1.0), uGrime, g);
    albedo *= 0.9 + 0.2 * n2;
    float l = dot(albedo, vec3(0.3, 0.55, 0.15));
    albedo = mix(vec3(l), albedo, 0.88 + 0.24 * n1);
  } else if (N.y > -0.5) {
    float nw = texture(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 1.7) * 0.083).g;
    albedo *= 0.9 + 0.2 * nw;
  }
  vec3 Np = N;
  if (N.y > -0.5) {
    vec3 T = N.y > 0.5 ? (turned ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 B = N.y > 0.5 ? (turned ? vec3(-1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)) : vec3(0.0, 1.0, 0.0);
    float e = max(1.5 / 1024.0, length(fwidth(tuv)) * 0.7);
    float h0 = lumi(raw);
    float hu = lumi(texture(uTex, vec3(tuv + vec2(e, 0.0), vLayer)).rgb);
    float hv = lumi(texture(uTex, vec3(tuv + vec2(0.0, e), vLayer)).rgb);
    float k = uBump * (1.0 - patchK) * (1.5 / 1024.0) / e;
    Np = normalize(N - k * ((hu - h0) * T + (hv - h0) * B));
    Lt *= clamp(1.0 + uRelief * (dot(Np, uKeyDir) - dot(N, uKeyDir)), 0.55, 1.45);
  }
  float waterK = 0.0;
  if (N.y > 0.5 && !btop) {
    float n0 = texture(uNoise, vWorld.xz * 0.045).r;
    waterK = vWet > 0.99 ? 1.0 : max(smoothstep(0.45, 0.6, n0) * max(vWet, 0.0), patchK * uPatchWet);
  }
  vec2 slope = waterK > 0.01 ? rippleSlope(vWorld.xz) : vec2(0.0);
  if (waterK > 0.01) Np = normalize(mix(Np, normalize(vec3(-slope.x, 1.0, -slope.y)), waterK));
  if (abs(N.y) < 0.5) {
    float y = vWorld.y;
    float k = mix(0.6, 1.0, smoothstep(0.0, 1.1, y));
    k *= 1.0 - 0.5 * smoothstep(3.2, max(vCeil, 3.3), y) * step(3.6, vCeil);
    k *= 1.0 - 0.3 * smoothstep(vCeil - 0.7, vCeil, y);
    Lt *= k * uWallLift;
    ao = mix(1.0, ao, 0.3);
  } else if (N.y < -0.5) {
    Lt *= 0.5;
  }
  vec3 light = band(Lt + uAmbient * (0.6 + 0.4 * ao));
  light += dynLight(vWorld, Np, 0.0);
  vec3 col = albedo * light * mix(0.6, 1.0, ao);
  vec3 V = normalize(cameraPosition - vWorld);
  float gloss = (N.y > 0.5 ? 0.22 : 0.1) + 0.6 * waterK;
  float shine = mix(18.0, 60.0, waterK);
  col += pow(max(dot(Np, normalize(uKeyDir + V)), 0.0), shine) * gloss * sh * (Lt * 0.8 + uAmbient);
  col += dynGlint(vWorld, Np, V, shine * 1.5) * gloss * 1.6;
  if (btop) {
    float d = rimOf(vUv, bm & 255).x * 3.0;
    col *= 1.0 + 0.55 * (1.0 - smoothstep(0.03, 0.06, d));
    col *= 1.0 - 0.28 * (smoothstep(0.075, 0.09, d) - smoothstep(0.11, 0.13, d));
  }

  if (N.y > 0.5 && uReflOn > 0.5) {
    float wet = vWet;
    float puddle = waterK;
    if (puddle > 0.01) {
      vec2 rip = slope * (wet > 0.99 ? 0.07 : 0.025) * uRipple;
      vec4 rp = uReflMat * vec4(vWorld, 1.0);
      vec3 refl = texture(uRefl, rp.xy / rp.w + rip).rgb;
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.3 + 0.7 * pow(1.0 - max(V.y, 0.0), 3.0);
      float k = puddle * fres * (wet > 0.99 ? 0.85 : 0.7);
      col = mix(col, col * 0.3 + refl * 0.95, k);
    }
  }
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}
`;

export const PROP_VERT = `
attribute float layer;
attribute vec4 tint;
attribute vec4 edge;
attribute float glow;
varying vec2 vUv;
varying float vLayer;
varying vec4 vTint;
varying vec4 vEdge;
varying float vGlow;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vUv = uv;
  vLayer = layer;
  vTint = tint;
  vEdge = edge;
  vGlow = glow;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const PROP_FRAG = `
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTex;
uniform float uTime;
uniform float uInk;
varying vec2 vUv;
varying float vLayer;
varying vec4 vTint;
varying vec4 vEdge;
varying float vGlow;
varying vec3 vWorld;
varying vec3 vNormal;
${LIGHT_COMMON}
${SHADOW_COMMON}
void main() {
#ifdef SHARD
  if (vWorld.y < -0.003) discard;
#endif
  vec3 tex = texture(uTex, vec3(vUv, vLayer)).rgb;
  float lum = dot(tex, vec3(0.3, 0.55, 0.15));
  vec3 alb = vTint.a > 1.5 ? vTint.rgb : mix(tex * vTint.rgb, lum * vTint.rgb * 2.0, vTint.a);
  vec3 N = normalize(vNormal);
  vec4 lm = texture(uLight, (vWorld.xz + N.xz * 0.3) / uLmSize);
#ifdef SHARD
  if (!gl_FrontFacing) {
    gl_FragColor = vec4(applyFog(alb * 0.2 * (lm.rgb + uAmbient), vWorld), 1.0);
    return;
  }
#endif
  float k = mix(0.62, 1.0, smoothstep(0.0, 1.2, vWorld.y));
  k *= N.y > 0.5 ? 1.12 : (N.y < -0.5 ? 0.5 : 0.92 + 0.08 * N.x);
  vec3 light = band(lm.rgb * k * mix(uShadowK, 1.0, keyShadow(vWorld, N)) + uAmbient * (0.7 + 0.3 * lm.a));
  light += dynLight(vWorld, N, 0.0);
  vec3 col = alb * light;
  float dE = min(min(vEdge.x, 1.0 - vEdge.x) * vEdge.z, min(vEdge.y, 1.0 - vEdge.y) * vEdge.w);
  float aa = fwidth(dE);
  float far = length(vWorld - cameraPosition);
  float ink = (1.0 - smoothstep(0.012, 0.012 + aa * 1.5, dE)) * (1.0 - smoothstep(9.0, 24.0, far));
  col *= 1.0 - ink * uInk;
#ifndef SHARD
  if (vGlow > 0.0) {
    float hum = 0.95 + 0.05 * sin(uTime * 6.0 + vWorld.x * 2.3 + vWorld.z);
    col = mix(col, alb * 1.15 * hum, vGlow);
  }
#endif
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}
`;

export const GLOW_VERT = `
attribute vec3 color;
varying vec3 vCol;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vCol = color;
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
export const GLOW_FRAG = `
precision highp float;
uniform vec3 uFog;
uniform float uFogDensity;
uniform float uGain;
varying vec3 vCol;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  float across = abs(vUv.y - 0.5) * 2.0;
  float along = min(vUv.x, 1.0 - vUv.x);
  float tube = smoothstep(0.62, 0.42, across) * smoothstep(0.0, 0.04, along);
  vec3 housing = vec3(0.16, 0.18, 0.18);
  vec3 col = mix(housing, vCol * uGain, tube);
  float d = length(vWorld - cameraPosition) * uFogDensity;
  col = mix(col, uFog, clamp(1.0 - exp(-d * d), 0.0, 1.0) * 0.7);
  gl_FragColor = vec4(col, 1.0);
}
`;

export const DECAL_VERT = `
attribute float glow;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vGlow;
void main() {
  vUv = uv;
  vGlow = glow;
  vNormal = normal;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
export const DECAL_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vGlow;
${LIGHT_COMMON}
void main() {
  vec4 t = texture(uTex, vUv);
  if (t.a < 0.03) discard;
  vec3 col;
  if (vGlow > 0.5) {
    float hum = 0.94 + 0.06 * sin(uTime * 7.0 + vWorld.x * 3.1) * sin(uTime * 2.3 + vWorld.z);
    if (vGlow > 1.5) {
      float ph = fract(vGlow);
      float cyc = 4.5 + ph * 5.0;
      float burst = step(mod(uTime + ph * 37.0, cyc), 0.4);
      float on = step(0.42, fract(sin(floor(uTime * 17.0) * 12.9898 + ph * 78.233) * 43758.5453));
      hum *= mix(1.0, 0.12 + 0.88 * on, burst);
    }
    col = t.rgb * 1.25 * hum;
    float d = length(vWorld - cameraPosition) * uFogDensity * 0.8;
    col = mix(col, uFog, clamp(1.0 - exp(-d * d), 0.0, 1.0));
  } else {
    vec4 lm = texture(uLight, (vWorld.xz + vNormal.xz * 0.26) / uLmSize);
    vec3 light = band(lm.rgb + uAmbient) + dynLight(vWorld, normalize(vNormal), 0.0);
    col = applyFog(t.rgb * light, vWorld);
  }
  gl_FragColor = vec4(col, t.a);
}
`;

export const SPRITE_VERT = `
attribute vec3 iPos;
attribute vec4 iRect;
attribute vec4 iGeom;
attribute vec4 iFx;
attribute vec4 iTint;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
varying vec2 vUv;
varying vec3 vWorld;
varying vec4 vFx;
varying vec4 vTint;
void main() {
  vec2 c = position.xy;
  float right = (c.x - iGeom.z) * iGeom.x * iFx.z;
  float up = (iGeom.w - (1.0 - c.y)) * iGeom.y;
  vec3 upv = iTint.w > 0.5 ? uCamUp : vec3(0.0, 1.0, 0.0);
  vec3 wp = iPos + uCamRight * right + upv * up;
  vWorld = wp;
  vUv = vec2(mix(iRect.x, iRect.z, c.x), mix(iRect.y, iRect.w, c.y));
  vFx = iFx;
  vTint = iTint;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
export const SPRITE_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform float uMinLight;
varying vec2 vUv;
varying vec3 vWorld;
varying vec4 vFx;
varying vec4 vTint;
${LIGHT_COMMON}

vec4 bicubic(vec2 uv, vec2 size) {
  vec2 sp = uv * size;
  vec2 p1 = floor(sp - 0.5) + 0.5;
  vec2 f = sp - p1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (p1 - 1.0) / size;
  vec2 p3 = (p1 + 2.0) / size;
  vec2 p12 = (p1 + w2 / w12) / size;
  vec4 c = vec4(0.0);
  c += textureLod(uTex, vec2(p0.x, p0.y), 0.0) * w0.x * w0.y;
  c += textureLod(uTex, vec2(p12.x, p0.y), 0.0) * w12.x * w0.y;
  c += textureLod(uTex, vec2(p3.x, p0.y), 0.0) * w3.x * w0.y;
  c += textureLod(uTex, vec2(p0.x, p12.y), 0.0) * w0.x * w12.y;
  c += textureLod(uTex, vec2(p12.x, p12.y), 0.0) * w12.x * w12.y;
  c += textureLod(uTex, vec2(p3.x, p12.y), 0.0) * w3.x * w12.y;
  c += textureLod(uTex, vec2(p0.x, p3.y), 0.0) * w0.x * w3.y;
  c += textureLod(uTex, vec2(p12.x, p3.y), 0.0) * w12.x * w3.y;
  c += textureLod(uTex, vec2(p3.x, p3.y), 0.0) * w3.x * w3.y;
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec2 size = vec2(textureSize(uTex, 0));
  vec2 du = dFdx(vUv);
  vec2 dv = dFdy(vUv);
  float texels = max(length(du * size), length(dv * size));
  vec4 t = texels < 0.85 ? bicubic(vUv, size) : textureGrad(uTex, vUv, du * 0.8, dv * 0.8);
  float a = t.a * vFx.y;
  if (a < 0.08) discard;
  vec3 col = t.rgb;
  if (vFx.w > 0.5) {
    vec4 lm = texture(uLight, vWorld.xz / uLmSize);
    float ground = mix(0.68, 1.0, smoothstep(0.0, 0.45, vWorld.y));
    vec3 light = band(lm.rgb * 1.15 + uAmbient * 1.2) * ground;
    vec3 V = normalize(cameraPosition - vWorld);
    light += dynLight(vWorld, normalize(V + vec3(0.0, 0.3, 0.0)), 0.25);
    light = max(light, vec3(uMinLight));
    col *= light;
  }
  col *= vTint.rgb;
  col = mix(col, vec3(1.0, 0.97, 0.92), vFx.x);
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, smoothstep(0.35, 0.65, a));
}
`;
export const FX_FRAG = `
precision highp float;
uniform sampler2D uTex;
varying vec2 vUv;
varying vec3 vWorld;
varying vec4 vFx;
varying vec4 vTint;
${LIGHT_COMMON}
void main() {
  vec4 t = texture(uTex, vUv);
  float a = t.a * vFx.y;
  if (a < 0.01) discard;
  vec3 col = t.rgb * vTint.rgb;
  if (vFx.w > 0.5) {
    vec4 lm = texture(uLight, vWorld.xz / uLmSize);
    col *= max(band(lm.rgb + uAmbient * 1.2) + dynLight(vWorld, vec3(0.0), 1.0), vec3(0.12));
  }
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, a);
}
`;

export const LINE_VERT = `
attribute vec4 lCol;
attribute vec2 lSoft;
varying vec4 vCol;
varying vec2 vSoft;
void main() {
  vCol = lCol;
  vSoft = lSoft;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`;
export const LINE_FRAG = `
precision highp float;
varying vec4 vCol;
varying vec2 vSoft;
void main() {
  float e = 1.0 - abs(vSoft.x);
  gl_FragColor = vec4(vCol.rgb, vCol.a * mix(1.0, e * e, vSoft.y));
}
`;

export const FS_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const BRIGHT_FRAG = `
precision highp float;
uniform sampler2D uScene;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThreshold, uThreshold + 0.6, l);
  gl_FragColor = vec4(c * k, 1.0);
}
`;

export const BLUR_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 s = texture(uTex, vUv).rgb * 0.227;
  s += texture(uTex, vUv + uDir * 1.385).rgb * 0.316;
  s += texture(uTex, vUv - uDir * 1.385).rgb * 0.316;
  s += texture(uTex, vUv + uDir * 3.23).rgb * 0.07;
  s += texture(uTex, vUv - uDir * 3.23).rgb * 0.07;
  gl_FragColor = vec4(s, 1.0);
}
`;

const VIEW_POS = `
uniform sampler2D uDepth;
uniform mat4 uProjInv;
vec3 viewPos(vec2 uv) {
  float d = texture(uDepth, uv).r;
  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
`;

export const AO_FRAG = `
precision highp float;
${VIEW_POS}
uniform vec2 uTexel;
uniform float uRadius;
uniform float uProjScale;
uniform float uIntensity;
varying vec2 vUv;
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 uv = (floor(vUv / uTexel - 0.5) + 0.5) * uTexel;
  if (texture(uDepth, uv).r >= 1.0) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec3 P = viewPos(uv);
  vec3 a1 = viewPos(uv + vec2(uTexel.x, 0.0)) - P;
  vec3 a0 = P - viewPos(uv - vec2(uTexel.x, 0.0));
  vec3 b1 = viewPos(uv + vec2(0.0, uTexel.y)) - P;
  vec3 b0 = P - viewPos(uv - vec2(0.0, uTexel.y));
  vec3 N = normalize(cross(abs(a1.z) < abs(a0.z) ? a1 : a0, abs(b1.z) < abs(b0.z) ? b1 : b0));
  float rPx = uProjScale * uRadius / max(-P.z, 0.1);
  float spin = hash12(gl_FragCoord.xy) * 6.2831853;
  float sum = 0.0;
  float R2 = uRadius * uRadius;
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + 0.5) / 12.0;
    float th = t * 7.0 * 6.2831853 + spin;
    vec3 Q = viewPos(uv + vec2(cos(th), sin(th)) * (t * rPx) * uTexel);
    vec3 v = Q - P;
    float vv = dot(v, v);
    float f = max(R2 - vv, 0.0);
    sum += f * f * f * max((dot(v, N) - 0.0015 * -P.z) / (vv + 0.01), 0.0);
  }
  float ao = max(0.0, 1.0 - sum * uIntensity * 5.0 / (R2 * R2 * R2 * 12.0));
  gl_FragColor = vec4(ao, 0.0, 0.0, 1.0);
}
`;

export const AO_BLUR_FRAG = `
precision highp float;
${VIEW_POS}
uniform sampler2D uAO;
uniform vec2 uDir;
uniform vec2 uTexel;
varying vec2 vUv;
float zAt(vec2 uv) {
  return viewPos((floor(uv / uTexel - 0.5) + 0.5) * uTexel).z;
}
void main() {
  float z0 = zAt(vUv);
  float acc = 0.0;
  float wsum = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec2 uv = vUv + uDir * float(i);
    float z = zAt(uv);
    float w = exp(-float(i * i) / 8.0) * max(0.0, 1.0 - abs(z - z0) * 6.0 / max(-z0, 0.5));
    acc += texture(uAO, uv).r * w;
    wsum += w;
  }
  gl_FragColor = vec4(acc / max(wsum, 1e-4), 0.0, 0.0, 1.0);
}
`;

export const POST_FRAG = `
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uBloom2;
uniform vec2 uRes;
uniform float uFrame;
uniform float uBloomK;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSat;
uniform float uFade;
uniform vec4 uFlash;
uniform float uHurt;
uniform vec2 uHurtDir;
uniform float uGrain;
uniform sampler2D uAO;
uniform float uAOK;
uniform float uInkK;
uniform float uSharp;
uniform vec2 uTexel;
uniform float uDebug;
uniform float uMist;
uniform float uMistTop;
uniform vec3 uMistCol;
uniform mat4 uViewInv;
uniform sampler2D uLight;
uniform vec2 uLmSize;
uniform vec3 uAmbient;
uniform sampler2D uNoise;
uniform float uTime;
${VIEW_POS}
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  vec2 ca = c * r2 * 0.0065;
  vec3 col;
  col.r = texture(uScene, uv + ca).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv - ca).b;
  if (uSharp > 0.0) {
    vec3 n0 = texture(uScene, uv + vec2(uTexel.x, 0.0)).rgb;
    vec3 n1 = texture(uScene, uv - vec2(uTexel.x, 0.0)).rgb;
    vec3 n2 = texture(uScene, uv + vec2(0.0, uTexel.y)).rgb;
    vec3 n3 = texture(uScene, uv - vec2(0.0, uTexel.y)).rgb;
    vec3 lo = min(min(n0, n1), min(n2, n3));
    vec3 hi = max(max(n0, n1), max(n2, n3));
    col = clamp(col + (col - (n0 + n1 + n2 + n3) * 0.25) * uSharp, min(lo, col), max(hi, col));
  }
  if (uMist > 0.0 && texture(uDepth, uv).r < 1.0) {
    vec3 W = (uViewInv * vec4(viewPos(uv), 1.0)).xyz;
    vec3 cam = (uViewInv * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float top = uMistTop;
    if (W.y < top) {
      vec3 ray = W - cam;
      float inLayer = (top - W.y) / max(-ray.y / length(ray), 0.15);
      vec2 q = W.xz * 0.055 + uTime * vec2(0.011, 0.006);
      float n = texture(uNoise, q).r * 0.6 + texture(uNoise, q * 2.7 + uTime * vec2(-0.009, 0.012)).g * 0.4;
      float dens = uMist * (0.08 + 0.5 * smoothstep(0.4, 0.85, n));
      float a = 1.0 - exp(-dens * inLayer);
      vec3 lit = texture(uLight, W.xz / uLmSize).rgb * 0.5 + uAmbient * 1.6;
      col = mix(col, lit * uMistCol, clamp(a, 0.0, 0.3));
    }
  }
  float l0 = dot(col, vec3(0.299, 0.587, 0.114));
  if (uAOK > 0.0) {
    float ao = texture(uAO, uv).r;
    col *= mix(1.0, ao, uAOK * (1.0 - smoothstep(0.9, 2.2, l0)));
  }
  if (uInkK > 0.0) {
    float z0 = -viewPos(uv).z;
    float zl = -viewPos(uv - vec2(uTexel.x, 0.0)).z;
    float zr = -viewPos(uv + vec2(uTexel.x, 0.0)).z;
    float zu = -viewPos(uv + vec2(0.0, uTexel.y)).z;
    float zd = -viewPos(uv - vec2(0.0, uTexel.y)).z;
    float jump = (max(max(zl, zr), max(zu, zd)) - z0) / z0;
    col *= 1.0 - uInkK * smoothstep(0.018, 0.04, jump) * step(texture(uDepth, uv).r, 0.9999);
  }
  col += (texture(uBloom, uv).rgb * 0.6 + texture(uBloom2, uv).rgb * 0.4) * uBloomK;
  col = mix(col / (1.0 + col * 0.22) * 1.12, aces(col * 0.9), 0.65);
  col = uLift + col * (uGain - uLift);
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSat);
  float side = 0.6 + 0.8 * max(0.0, dot(c * inversesqrt(max(r2, 1e-5)), uHurtDir));
  col = mix(col, col * vec3(1.25, 0.45, 0.4) + vec3(0.06, 0.0, 0.0), clamp(uHurt * side, 0.0, 1.0) * smoothstep(0.08, 0.5, r2));
  col *= 1.0 - 0.42 * smoothstep(0.14, 0.8, r2);
  float g = hash(uv * uRes + fract(uFrame * 0.6180339) * 100.0) - 0.5;
  col += g * uGrain * (0.6 + 0.6 * (1.0 - clamp(l, 0.0, 1.0)));
  col = mix(col, uFlash.rgb, uFlash.a);
  col *= uFade;
  if (uDebug > 0.5) {
    float z0 = -viewPos(uv).z;
    float jump = (max(max(-viewPos(uv - vec2(uTexel.x, 0.0)).z, -viewPos(uv + vec2(uTexel.x, 0.0)).z), max(-viewPos(uv + vec2(0.0, uTexel.y)).z, -viewPos(uv - vec2(0.0, uTexel.y)).z)) - z0) / z0;
    vec3 P = viewPos(uv);
    vec3 nx = viewPos(uv + vec2(uTexel.x, 0.0)) - P;
    vec3 ny = viewPos(uv + vec2(0.0, uTexel.y)) - P;
    col = uDebug < 1.5 ? vec3(texture(uAO, uv).r) : uDebug < 2.5 ? vec3(1.0 - smoothstep(0.018, 0.04, jump))
      : uDebug < 3.5 ? vec3(fract(-P.z * 4.0)) : normalize(cross(nx, ny)) * 0.5 + 0.5;
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
