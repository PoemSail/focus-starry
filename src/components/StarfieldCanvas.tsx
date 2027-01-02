import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CompanionAnimal, StarRecord, Vec3 } from '@shared/types';
import {
  CONSTELLATIONS,
  getConstellationNodeWorldPos,
  getGemVariantDef,
  type ConstellationDef,
} from '@shared/astronomy';

export interface StarfieldCanvasProps {
  stars: StarRecord[];
  theme?: 'aurora' | 'midnight';
  companionAnimal?: CompanionAnimal;
  focusConstellationId?: string | null;
  highlightStarId?: string | null;
  show3DConstellations?: boolean;
  onSelectStar?: (star: StarRecord) => void;
  compact?: boolean;
  paused?: boolean;
  lowPower?: boolean;
  className?: string;
}

interface HoveredStarInfo {
  star: StarRecord;
  screenX: number;
  screenY: number;
}

const CONSTELLATION_MAP = new Map<string, ConstellationDef>(
  CONSTELLATIONS.map((c) => [c.id, c])
);

const CONSTELLATION_QUAT_MAP = new Map<string, THREE.Quaternion>();
const CONSTELLATION_SKY_CENTER_MAP = new Map<string, THREE.Vector3>();

// Precompute rigid elevation lift for each constellation so all 12 constellations
// preserve 100% of their authentic astronomical geometry while sitting gracefully
// in the upper celestial sky dome cleanly above the Aurora Mirror Lake horizon (y = 0).
(function initConstellationSkyTransforms() {
  const up = new THREE.Vector3(0, 1, 0);
  for (const c of CONSTELLATIONS) {
    const centerVec = new THREE.Vector3(c.center[0], c.center[1], c.center[2]);
    const r = centerVec.length() || 40;
    const rawEl = Math.asin(Math.max(-1, Math.min(1, centerVec.y / r)));
    // Map constellation centers into +0.30..+0.54 rad (+17 deg .. +31 deg above lake horizon)
    const norm = Math.max(0, Math.min(1, (rawEl + 0.38) / 1.16));
    const targetEl = 0.30 + norm * 0.24;
    const deltaEl = targetEl - rawEl;

    const horizDir = new THREE.Vector3(centerVec.x, 0, centerVec.z);
    if (horizDir.lengthSq() < 1e-4) {
      horizDir.set(0, 0, -1);
    } else {
      horizDir.normalize();
    }
    // Right-hand axis perpendicular to horizDir & up: positive rotation lifts horizDir toward +Y
    const rightAxis = new THREE.Vector3().crossVectors(horizDir, up).normalize();
    const quat = new THREE.Quaternion().setFromAxisAngle(rightAxis, deltaEl);
    CONSTELLATION_QUAT_MAP.set(c.id, quat);

    const liftedCenter = centerVec.clone().applyQuaternion(quat);
    CONSTELLATION_SKY_CENTER_MAP.set(c.id, liftedCenter);
  }
})();

function mapConstellationPointToSkyDome(constellationId: string, raw: Vec3): THREE.Vector3 {
  const v = new THREE.Vector3(raw.x, raw.y, raw.z);
  const q = CONSTELLATION_QUAT_MAP.get(constellationId);
  if (q) {
    v.applyQuaternion(q);
  }
  return v;
}

function mapStarToSkyDome(star: StarRecord): THREE.Vector3 {
  if (star.constellationNodeIndex >= 0 && CONSTELLATION_QUAT_MAP.has(star.constellationId)) {
    return mapConstellationPointToSkyDome(star.constellationId, star.position);
  }
  // Free deep-space star: remap full sphere smoothly into upper sky dome (+0.14..+1.06 rad)
  const r = Math.hypot(star.position.x, star.position.y, star.position.z) || 42;
  const az = Math.atan2(star.position.x, -star.position.z);
  const rawEl = Math.asin(Math.max(-1, Math.min(1, star.position.y / r)));
  const norm = (rawEl + Math.PI * 0.5) / Math.PI;
  const liftedEl = 0.14 + norm * 0.92;
  const cosEl = Math.cos(liftedEl);
  return new THREE.Vector3(
    r * Math.sin(az) * cosEl,
    r * Math.sin(liftedEl),
    -r * Math.cos(az) * cosEl
  );
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function directionToAngles(x: number, y: number, z: number): { yaw: number; pitch: number } {
  const len = Math.hypot(x, y, z) || 1;
  const nx = x / len;
  const ny = y / len;
  const nz = z / len;
  const pitch = Math.asin(Math.max(-1, Math.min(1, ny)));
  const yaw = Math.atan2(nx, -nz);
  return { yaw, pitch };
}

function showcasePitch(fovY: number) {
  // At d.y = 0, projected y is -tan(pitch) / tan(fovY / 2) = -0.44 NDC.
  return Math.atan(0.44 * Math.tan((fovY * Math.PI) / 360));
}

// Paths share a 260 × 310 plate. The contact point is at 296, leaving room
// for the halo outside the feet without lifting them off the horizon.
const companions: Record<CompanionAnimal, { outline: string; facets: string; tint: string }> = {
  cat: {
    outline: `M73 296 Q63 292 74 284 L86 279 C90 249 89 224 83 199 Q73 169 88 144
      Q95 129 77 120 L63 114 Q51 110 50 95 L43 86 L59 79 Q62 69 69 65
      L65 31 Q74 32 94 52 L108 52 L137 29 Q140 35 133 76
      Q147 100 126 124 Q124 144 146 170 C174 202 195 240 172 276
      C204 283 220 265 208 238 C193 199 223 188 231 206
      C212 208 228 231 232 247 Q243 296 178 296 L103 296 L100 264 L97 296Z`,
    facets: `M121 64 L132 42 L117 53 M64 87 Q73 81 77 89 M82 135 Q99 153 125 123
      M86 194 Q103 209 103 252 M159 215 Q112 212 116 279 L104 288
      M134 171 Q163 214 145 226 L118 247 M77 114 L61 104 L88 109`,
    tint: '#81dafa',
  },
  shiba: {
    outline: `M55 296 Q44 289 62 281 L72 279 L72 219 Q49 194 64 153 Q71 140 57 131
      Q36 126 23 94 L26 88 L50 88 L65 65 L69 32 Q79 31 98 54 L117 58
      Q145 40 150 45 L143 88 Q159 122 141 141 L154 162 L146 157
      C162 176 180 189 182 216 C211 184 244 213 237 251 C233 270 204 279 196 255
      Q214 263 216 241 C217 221 183 225 193 257 Q198 278 179 295
      L121 296 L119 288 L109 296 L93 296 L92 253 L86 296Z`,
    facets: `M37 107 Q63 119 87 103 M63 90 L76 87 M70 75 L79 73 M120 75 L141 56 L134 82Z
      M54 120 Q108 141 143 95 L133 122 L114 131 L87 182 L66 152
      M74 213 L90 228 L108 207 L111 281 M162 220 Q123 213 127 263 L137 279 L123 284
      M175 246 L192 227 M77 156 L97 201 L133 168`,
    tint: '#ffcb93',
  },
  fox: {
    outline: `M46 296 Q36 288 56 280 L67 208 L54 184 L65 187 L48 161 L56 164
      L54 136 Q44 124 16 98 L14 88 L50 92 Q61 79 72 75 L71 30 L100 65
      L110 66 L145 31 L139 91 L149 118 L138 115 L148 132 L132 129
      Q122 157 158 189 Q177 212 163 244 C180 229 165 182 195 157
      Q224 131 218 102 C257 149 224 176 241 185 L234 183
      C248 251 211 297 149 296 L93 296 L88 275 L81 296Z`,
    facets: `M57 103 L79 97 L70 104 M115 84 L136 50 L130 91Z M39 108 L82 119 L126 106 L90 139
      L114 136 L72 192 M66 201 L86 230 L98 184 M152 214 Q106 212 106 277
      M99 290 Q107 267 163 244 M187 175 L192 198 L202 183 L214 212 L225 198 L236 216
      M142 286 L191 259 L221 221`,
    tint: '#ffb49a',
  },
  rabbit: {
    outline: `M46 296 Q33 284 60 279 L77 271 Q70 244 74 211 Q60 199 67 178
      Q27 175 29 150 Q42 127 55 112 Q70 100 84 103
      C71 66 69 14 86 13 Q112 21 107 107 C133 20 176 1 164 49
      Q146 99 119 125 Q124 145 114 160 Q181 156 191 223
      C222 191 248 244 215 259 L193 259 Q189 284 161 295 L96 296 L89 288 L82 296Z`,
    facets: `M92 96 Q78 31 87 25 Q100 55 99 94 M121 98 Q147 31 156 35 L147 61 L112 119
      M58 135 L65 132 L67 140 L60 140Z M32 152 L57 161 L87 147 L68 177
      M116 203 C155 178 182 238 145 266 L109 272 L94 287
      M74 206 L99 233 L89 270 M122 171 L139 199 L171 197 M192 223 L193 259`,
    tint: '#cfbdfa',
  },
  owl: {
    outline: `M53 39 Q82 55 102 51 Q130 46 158 54 L204 37 L191 81
      Q212 118 187 150 C213 202 171 249 160 268 L168 293 L133 283 L105 296
      L103 271 Q62 245 62 213 L51 223 Q46 186 68 145 Q44 122 60 79Z
      M32 276 L77 271 L56 252 L93 270 L223 263 L214 272 L36 284Z`,
    facets: `M58 71 Q92 48 124 89 Q160 53 192 79 M66 88 C38 140 104 163 123 113
      C151 168 205 131 186 89 M76 104 A17 17 0 1 0 110 104 A17 17 0 1 0 76 104
      M137 104 A17 17 0 1 0 171 104 A17 17 0 1 0 137 104 M117 127 L123 144 L131 127
      M72 154 Q103 196 70 234 M178 153 Q142 190 171 245
      M93 166 L110 178 L126 168 L141 178 L157 165 M105 199 L124 211 L144 197
      M108 228 L125 238 L140 224 M90 275 L92 263 L108 263 L111 275 M137 275 L139 263 L157 263 L159 275`,
    tint: '#9bead9',
  },
};

// Rasterize once per species. Chamfer distance provides a smooth inner bevel
// and outer falloff at every contour (including the hollow of the curled tail).
function crystalTexture(animal: CompanionAnimal) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = 520, h = canvas.height = 620;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(2, 2);
  const { outline, facets } = companions[animal];
  ctx.fill(new Path2D(outline));
  const mask = ctx.getImageData(0, 0, w, h).data;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D(facets));
  const pixels = ctx.getImageData(0, 0, w, h);
  const dist = new Float32Array(w * h);
  for (let i = 0; i < dist.length; i++) {
    const j = i * 4 + 3;
    dist[i] = (mask[j] >= 128) !== (mask[j - 4] >= 128) ||
      (mask[j] >= 128) !== (mask[j - w * 4] >= 128) ? 0 : 1000;
  }
  for (const step of [1, -1]) {
    for (let p = w + 1; p < dist.length - w - 1; p++) {
      const i = step > 0 ? p : dist.length - p - 1;
      const up = i - step * w;
      dist[i] = Math.min(dist[i], dist[i - step] + 1, dist[up] + 1,
        dist[up - 1] + Math.SQRT2, dist[up + 1] + Math.SQRT2);
    }
  }
  for (let i = 0; i < dist.length; i++) {
    const j = 4 * i;
    const d = dist[i];
    pixels.data[j] = mask[j + 3];
    pixels.data[j + 1] = Math.max(pixels.data[j + 3] * 0.54, 255 * Math.exp(-d * d / 23));
    pixels.data[j + 2] = 255 * Math.exp(-d / 21);
    pixels.data[j + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

function crystalMaterial(animal: CompanionAnimal, time: THREE.IUniform<number>) {
  return new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: {
      uPlate: { value: crystalTexture(animal) },
      uTint: { value: new THREE.Color(companions[animal].tint).convertLinearToSRGB() },
      uTime: time, uOpacity: { value: 0 },
      uRun: { value: 0 }, uPhase: { value: 0 }, uFacing: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uRun, uPhase, uFacing;
      varying vec2 vUv;
      void main() {
        // Flip plate cleanly to face running direction; smoothly foreshorten mid-turn
        float turnScale = mix(0.28, 1.0, abs(uFacing));
        vUv = vec2(uFacing >= 0.0 ? uv.x : 1.0 - uv.x, uv.y);

        vec3 p = position;
        // Feet contact the horizon at y = -2.82 (296 / 310 on the 6.2-unit plate)
        float h = clamp((p.y + 2.82) / 5.92, 0.0, 1.0);
        float bounce = abs(sin(uPhase));

        // Running squash-and-stretch + serene idle breathing pivoted at the paws
        float stretchY = 1.0 + uRun * (0.08 * (bounce - 0.42)) + (1.0 - uRun) * 0.008 * sin(uTime * 1.9);
        float squashX = 1.0 - uRun * (0.06 * (bounce - 0.42));
        p.x *= turnScale * squashX;
        p.y = -2.82 + (p.y + 2.82) * stretchY;

        // Forward lean in the direction of pursuit (+x when running right, -x when running left)
        float runDir = uFacing >= 0.0 ? -1.0 : 1.0;
        p.x += runDir * uRun * 0.54 * (h * h);

        // Agile stride ripple along spine & tail while running; soft breath sway when seated
        float tailSide = uFacing >= 0.0 ? uv.x : (1.0 - uv.x);
        p.y += uRun * 0.14 * sin(uPhase * 2.0 - tailSide * 2.8) * smoothstep(0.15, 0.85, h);
        p.x += (1.0 - uRun) * 0.045 * sin(uTime * 1.7 + h * 2.0) * h * tailSide;

        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPlate;
      uniform float uTime, uOpacity, uRun;
      uniform vec3 uTint;
      varying vec2 vUv;
      void main() {
        vec3 glass = texture2D(uPlate, vUv).rgb;
        float facet = abs(fract(vUv.x * 2. + vUv.y * 3.6) - .5);
        float sheen = .14 + facet * .24 + .068 * sin(8. * vUv.y + .7 * uTime) + uRun * .07;
        vec3 col = uTint * (glass.r * sheen + glass.b * (.17 + uRun * .06));
        col += mix(uTint, vec3(1.), .76) * glass.g * (1.18 + uRun * .12);
        vec2 edge = min(vUv, 1. - vUv);
        gl_FragColor = vec4(col, uOpacity * smoothstep(0., .048, min(edge.x, edge.y)));
      }`,
  });
}

// Delicate luminous stardust motes kicked up behind the companion's paws while chasing.
function companionChaseTrail(clock: LightClock) {
  const count = 32;
  const positions = new Float32Array(count * 3);
  const lives = new Float32Array(count);
  const sizes = new Float32Array(count);
  const velY = new Float32Array(count);
  let cursor = 0;

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const lifeAttr = new THREE.BufferAttribute(lives, 1);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('aLife', lifeAttr);
  geometry.setAttribute('aSize', sizeAttr);

  const tintUniform = { value: new THREE.Color('#81dafa').convertLinearToSRGB() };
  const material = new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    uniforms: { ...clock, uTint: tintUniform },
    vertexShader: /* glsl */ `
      attribute float aLife, aSize;
      uniform float uSize;
      varying float vLife;
      void main() {
        vLife = aLife;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aLife > 0.001 ? aSize * (0.55 + 0.45 * aLife) * uSize : 0.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying float vLife;
      void main() {
        if (vLife <= 0.001) discard;
        vec2 p = 2.0 * gl_PointCoord - 1.0;
        float r2 = dot(p, p);
        float core = exp(-14.0 * r2);
        float halo = exp(-4.0 * r2) * 0.45;
        vec3 col = mix(uTint, vec3(1.0), core * 0.78);
        gl_FragColor = vec4(col, vLife * vLife * (core + halo) * 0.85);
      }`,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;

  return {
    points,
    spawn(x: number, y: number, z: number, hexTint: string) {
      const i = cursor;
      cursor = (cursor + 1) % count;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      lives[i] = 1;
      sizes[i] = 5.5 + Math.random() * 5.0;
      velY[i] = 0.42 + Math.random() * 0.55;
      tintUniform.value.set(hexTint).convertLinearToSRGB();
      points.visible = true;
    },
    update(dt: number) {
      let anyAlive = false;
      for (let i = 0; i < count; i++) {
        if (lives[i] > 0) {
          lives[i] = Math.max(0, lives[i] - dt * 1.35);
          positions[i * 3 + 1] += velY[i] * dt;
          if (lives[i] > 0) anyAlive = true;
        }
      }
      points.visible = anyAlive;
      if (anyAlive) {
        posAttr.needsUpdate = true;
        lifeAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
      }
    },
  };
}


// The repeatable noise tile supplies both curtain detail and independent wave
// slopes. Mip levels keep the receding ripples stable at grazing incidence.
function noiseTile() {
  const random = mulberry32(31217);
  const tile = new THREE.DataTexture(Uint8Array.from({ length: 256 * 256 * 4 }, () => random() * 256), 256, 256);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

const skyVertex = /* glsl */ `
  uniform mat3 uBasis;
  uniform vec2 uFrustum;
  varying vec3 vRay;
  varying vec2 vScreen;
  void main() {
    vRay = uBasis * vec3(position.xy * uFrustum, -1.);
    vScreen = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

const skyFragment = /* glsl */ `
  uniform float uTime, uNight;
  uniform vec2 uPointer;
  uniform sampler2D uNoise, uLights;
  uniform mat4 uProject;
  varying vec3 vRay;
  varying vec2 vScreen;

  float noise(vec2 p) {
    return textureLod(uNoise, p, 0.).r;
  }

  // Periodic in azimuth. The thin green lower border gives way to taller,
  // softer violet rays. Parallax is confined to the emitting curtains.
  vec3 aurora(float az, float h) {
    float a = az + uPointer.x * .014 + .018 * sin(.09 * uTime);
    float fold = a + .084 * sin(5. * a + .11 * uTime) + .031 * sin(9. * a - .06 * uTime);
    float base = .305 + .112 * sin(3. * fold + 1.35) + .056 * sin(7. * fold + .3)
      + .029 * sin(11. * fold - .043 * uTime);
    float z = h - base - .009 * uPointer.y;
    float x = fold * .15915494 + h * .022;
    float filaments = noise(vec2(x * 8., .23 + z * .03 - .008 * uTime));
    float gauze = noise(vec2(x, .47 + z * .056 - .003 * uTime));
    float height = .065 + .14 * gauze;
    float drape = smoothstep(-.035, .022, z) * exp(-max(z, 0.) / height);
    float filament = .44 + .43 * gauze + .19 * filaments;
    float arch = exp(-abs(z) * 31.) * .23 + drape * filament;
    float depth = .51 + .43 * sin(4. * a - 1.26) + .06 * cos(13. * a);
    vec3 glow = mix(vec3(.085, .56, .52), vec3(.34, .18, .49), smoothstep(.025, .23, z));
    return glow * (arch + .13 * exp(-abs(z) * 7.)) * depth
      * (1. - smoothstep(.61, .91, h)) * mix(.94, .16, uNight);
  }

  // Project world directions into the same exposure used for the direct sky.
  // The plate includes the animal, pinpoints, earned stars and meteor.
  vec3 lights(vec3 d) {
    vec4 p = uProject * vec4(d, 0.);
    vec2 uv = .5 + .5 * p.xy / max(.001, p.w);
    if (p.w <= 0. || any(greaterThan(abs(uv - .5), vec2(.5)))) return vec3(0.);
    return texture2D(uLights, uv).rgb;
  }

  vec3 evalSky(vec3 d) {
    float h = max(d.y, 0.);
    float az = atan(d.x, -d.z);
    float turn = az * .15915494;
    float sun = .5 + .5 * cos(3. * az - .36);
    vec3 dusk = mix(vec3(.81, .61, .83), vec3(1., .764, .673), sun);
    vec3 sky = mix(dusk, vec3(.37, .43, .81), smoothstep(.01, .205, h));
    sky = mix(sky, vec3(.106, .203, .51), smoothstep(.09, .44, h));
    sky = mix(sky, vec3(.019, .046, .174), smoothstep(.31, .78, h));
    vec3 night = mix(vec3(.126, .199, .36), vec3(.021, .042, .115), smoothstep(.0, .38, h));
    night = mix(night, vec3(.007, .013, .045), smoothstep(.27, .83, h));
    sky = mix(sky, night, uNight);

    vec2 cloudUV = d.xy * .087 + d.z * vec2(.067, -.042);
    float dust = noise(cloudUV) * .55 + .28 * noise(cloudUV * 2.8) + .17 * noise(cloudUV * 8.3);
    float band = dot(d, vec3(.48, .795, .366)) + .13 * (dust - .5);
    sky += vec3(.124, .142, .24) * exp(-abs(band) * 7.) * (.35 + dust)
      * smoothstep(.055, .39, h);
    sky += (dust - .5) * .024;
    sky += aurora(az, h);
    sky += vec3(.21, .108, .052) * exp(-32. * h) * sun * (1. - uNight);

    // Low, layered ridges. Keep a slim, luminous line of mist at the waterline.
    float ridge = noise(vec2(turn * 2., .71)) * .012 + noise(vec2(turn * 8., .62)) * .004;
    float peaks = .028 + .014 * sin(10. * az) + .013 * sin(19. * az + .8)
      + .006 * sin(59. * az - 1.9) + ridge;
    float nearHills = .009 + .005 * sin(15. * az + 2.) + .006 * sin(26. * az) + .57 * ridge;
    vec3 haze = mix(vec3(.67, .54, .77), vec3(.08, .116, .234), uNight);
    sky = mix(haze, sky, smoothstep(peaks - .001, peaks + .001, h));
    sky = mix(haze * .58, sky, smoothstep(nearHills - .001, nearHills + .001, h));
    sky += mix(vec3(.27, .214, .243), vec3(.046, .086, .12), uNight) * exp(-h * 240.);
    // Preserve spectral colour and the edge of the glass against bright dusk.
    vec3 display = sky + lights(d) * (1. - .88 * sky);
    return display * display;
  }

  vec3 waveNormal(vec3 d) {
    float slope = max(.0005, -d.y);
    vec2 water = d.xz / slope;
    float t = uTime * .005;
    float lod = max(0., log2(.057 / slope));
    vec2 swell = textureLod(uNoise, water * .021 + vec2(.4, -.8) * t, lod).rg - .5;
    vec2 chop = textureLod(uNoise, water * .067 + vec2(-1., .53) * t, lod + .45).ba - .5;
    vec2 ripple = textureLod(uNoise, water * .182 + vec2(.93, 1.7) * t, lod + .9).rg - .5;
    vec2 gradient = (.025 * swell + .014 * chop + .008 * ripple) * smoothstep(.001, .067, slope);
    return normalize(vec3(-gradient.x, 1., -gradient.y));
  }

  void main() {
    vec3 d = normalize(vRay);
    vec3 radiance;
    if (d.y >= 0.) {
      radiance = evalSky(d);
    } else {
      vec3 N = waveNormal(d);
      vec3 reflDir = reflect(d, N);
      float cosTheta = clamp(dot(-d, N), 0., 1.);
      float F = .04 + .96 * pow(1. - cosTheta, 5.);
      float deep = smoothstep(.022, .236, -d.y);
      vec3 depth = mix(vec3(.041, .102, .257), vec3(.009, .024, .081), uNight);
      vec3 reflection = evalSky(reflDir);
      radiance = mix(depth * depth, reflection, F);
      // Sheltered, dark foreground below the distant band of clear reflection.
      radiance *= mix(.97, .36, deep);
    }
    vec3 color = sqrt(max(radiance, vec3(0.)));
    color *= 1. - .12 * smoothstep(.23, .73, length(vScreen - .5));
    float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584)))) - .5;
    gl_FragColor = vec4(color + grain / 255., 1.);
  }`;


type LightClock = {
  uTime: THREE.IUniform<number>;
  uSize: THREE.IUniform<number>;
  uNight: THREE.IUniform<number>;
};

function skyPoints(
  positions: number[], colors: number[], sizes: number[], gains: number[],
  clock: LightClock, earned = false,
) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  geom.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geom.setAttribute('aGain', new THREE.Float32BufferAttribute(gains, 1));
  const mat = new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: { ...clock, uHover: { value: -1 } },
    defines: earned ? { EARNED: 1 } : {},
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aGain, aSize;
      uniform float uTime, uSize, uHover;
      varying vec3 vColor;
      varying float vGain;
      void main() {
        float phase = dot(position, vec3(4.21, 7.13, 12.7));
        float twinkle = .91 + .09 * sin(phase + uTime * (1.1 + .64 * sin(phase)));
        float hover = float(gl_VertexID) == uHover ? 1.36 : 1.;
        vColor = aColor;
        vGain = aGain * twinkle * hover;
        gl_PointSize = max(2., aSize * uSize * hover);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vGain;
      void main() {
        vec2 p = 2. * gl_PointCoord - 1.;
        float r = length(p);
        if (r >= 1.) discard;
        #ifdef EARNED
          // Airy intensity [2 J1(x) / x]^2. Use the power series inside
          // the first minimum, then the faint asymptotic diffraction rings.
          float x = r * 24.;
          float t = min(x * x * .25, 3.671);
          float jinc = 1. - t * (.5 - t * (.08333333 - t * (.00694444
            - t * (.00034722 - t * (.00001157 - t * .000000276)))));
          float lobe = cos(x - 2.35619) - .375 * sin(x - 2.35619) / max(1., x);
          float airy = x < 3.832 ? jinc * jinc : 2.54648 * lobe * lobe / (x * x * x);
          float glare = .135 * exp(-5.6 * r) + .088 * exp(-14. * r * r);
          vec3 col = mix(vColor, vec3(1.), .73) * (1.86 * airy) + vColor * glare;
        #else
          vec3 col = vColor * (exp(-14. * r * r) + .088 * exp(-4.6 * r * r));
        #endif
        gl_FragColor = vec4(col, vGain * (1. - smoothstep(.72, 1., r)));
      }`,
  });
  return new THREE.Points(geom, mat);
}

function backgroundStars(clock: LightClock) {
  const random = mulberry32(20261224);
  const pos: number[] = [], colors: number[] = [], sizes: number[] = [], gains: number[] = [];
  const palette = [0xffdfb5, 0xc2dcff, 0x9fbfff, 0xe5edff, 0xf7f9ff, 0xe9dafb]
    .map(hex => new THREE.Color(hex).convertLinearToSRGB());
  for (let i = 0; i < 4600; i++) {
    const az = random() * Math.PI * 2;
    const y = .068 + .932 * random();
    const r = Math.sqrt(1 - y * y);
    pos.push(120 * Math.sin(az) * r, 120 * y, -120 * Math.cos(az) * r);
    palette[Math.floor(random() * palette.length)].toArray(colors, i * 3);
    const bright = random() ** 6;
    sizes.push(3.1 + 6.2 * bright);
    gains.push((.25 + bright * .85) * Math.min(1, y * 5.4));
  }
  return skyPoints(pos, colors, sizes, gains, clock);
}

function constellationLayer(stars: StarRecord[], clock: LightClock) {
  const group = new THREE.Group();
  const positions = stars.map(mapStarToSkyDome);
  const colors: number[] = [];
  const sizes: number[] = [];
  const lit = new Map<string, Set<number>>();
  for (const [i, star] of stars.entries()) {
    new THREE.Color(star.colorHex).convertLinearToSRGB().toArray(colors, i * 3);
    sizes.push((star.isGem ? 54 : 41) + star.magnitude * 6);
    if (star.constellationNodeIndex < 0) continue;
    if (!lit.has(star.constellationId)) lit.set(star.constellationId, new Set());
    lit.get(star.constellationId)!.add(star.constellationNodeIndex);
  }

  const guide: number[] = [], tints: number[] = [], guideSizes: number[] = [], lines: number[] = [];
  const beams: Array<{ a: THREE.Vector3; b: THREE.Vector3; color: THREE.Color }> = [];
  for (const c of CONSTELLATIONS) {
    const color = new THREE.Color(c.accentColor);
    const nodes = c.nodes.map((node, i) => {
      const p = mapConstellationPointToSkyDome(c.id, getConstellationNodeWorldPos(c, i));
      if (!lit.get(c.id)?.has(i)) {
        guide.push(p.x, p.y, p.z);
        tints.push(.68, .81, 1);
        guideSizes.push(10 + 2 * node.magnitude);
      }
      return p;
    });
    for (const [i, j] of c.edges) {
      const a = nodes[i], b = nodes[j];
      if (lit.get(c.id)?.has(i) && lit.get(c.id)?.has(j)) beams.push({ a, b, color });
      else lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  if (lines.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const material = new THREE.LineDashedMaterial({
      color: 0xcbe4ff, transparent: true, opacity: .18, dashSize: .54, gapSize: .41,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    group.add(new THREE.LineSegments(geometry, material).computeLineDistances());
  }
  if (beams.length) {
    const { ribbonMesh, coreLines } = buildGlowingEdgeMesh(beams, clock.uTime, clock.uNight);
    group.add(ribbonMesh, coreLines);
  }
  if (guide.length) group.add(skyPoints(guide, tints, guideSizes, guideSizes.map(() => .54), clock));
  const points = skyPoints(positions.flatMap(p => p.toArray()), colors, sizes, sizes.map(() => 1), clock, true);
  group.add(points);
  return { group, positions, lit, hover: points.material.uniforms.uHover };
}

function buildGlowingEdgeMesh(
  segments: Array<{ a: THREE.Vector3; b: THREE.Vector3; color: THREE.Color }>,
  pulseUniform: { value: number },
  themeUniform: { value: number }
): { ribbonMesh: THREE.Mesh; coreLines: THREE.LineSegments } {
  const ribbonPositions: number[] = [];
  const ribbonUvs: number[] = [];
  const ribbonColors: number[] = [];
  const ribbonIndices: number[] = [];

  const corePositions: number[] = [];
  const coreColors: number[] = [];

  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const side1 = new THREE.Vector3();
  const side2 = new THREE.Vector3();
  const halfWidth = 0.22;

  let vertexCursor = 0;

  for (const seg of segments) {
    // Crisp luminous ice-white/cyan hairline core
    corePositions.push(seg.a.x, seg.a.y, seg.a.z, seg.b.x, seg.b.y, seg.b.z);
    const brightColor = seg.color.clone().lerp(new THREE.Color('#f0fbff'), 0.68);
    coreColors.push(
      brightColor.r,
      brightColor.g,
      brightColor.b,
      brightColor.r,
      brightColor.g,
      brightColor.b
    );

    // Dual perpendicular glow ribbons so edge shimmers softly from every viewing angle
    dir.subVectors(seg.b, seg.a).normalize();
    mid.addVectors(seg.a, seg.b).multiplyScalar(0.5).normalize();
    side1.crossVectors(dir, mid);
    if (side1.lengthSq() < 1e-4) {
      side1.set(0, 1, 0).cross(dir);
    }
    side1.normalize();
    side2.crossVectors(dir, side1).normalize();

    const axes = [side1, side2];
    const glowTint = seg.color.clone().lerp(new THREE.Color('#8be9ff'), 0.45);
    for (const axis of axes) {
      const ox = axis.x * halfWidth;
      const oy = axis.y * halfWidth;
      const oz = axis.z * halfWidth;

      ribbonPositions.push(
        seg.a.x - ox, seg.a.y - oy, seg.a.z - oz,
        seg.a.x + ox, seg.a.y + oy, seg.a.z + oz,
        seg.b.x + ox, seg.b.y + oy, seg.b.z + oz,
        seg.b.x - ox, seg.b.y - oy, seg.b.z - oz
      );
      ribbonUvs.push(0, 0, 0, 1, 1, 1, 1, 0);
      for (let k = 0; k < 4; k++) {
        ribbonColors.push(glowTint.r, glowTint.g, glowTint.b);
      }
      ribbonIndices.push(
        vertexCursor,
        vertexCursor + 1,
        vertexCursor + 2,
        vertexCursor,
        vertexCursor + 2,
        vertexCursor + 3
      );
      vertexCursor += 4;
    }
  }

  const ribbonGeom = new THREE.BufferGeometry();
  ribbonGeom.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPositions, 3));
  ribbonGeom.setAttribute('uv', new THREE.Float32BufferAttribute(ribbonUvs, 2));
  ribbonGeom.setAttribute('color', new THREE.Float32BufferAttribute(ribbonColors, 3));
  ribbonGeom.setIndex(ribbonIndices);

  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: pulseUniform,
      uThemeMix: themeUniform,
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uThemeMix;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        float across = abs(vUv.y - 0.5) * 2.0;
        float glow = exp(-across * across * 6.8);
        float core = exp(-across * across * 32.0);
        float endFade = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));
        float travel = 0.84 + 0.16 * sin(vUv.x * 6.2831 - uTime * 1.5);
        float boost = mix(1.08, 0.92, uThemeMix);
        float alpha = (glow * 0.17 + core * 0.29) * endFade * travel * boost;
        vec3 col = mix(vColor, vec3(1.0), core * 0.68);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });

  const ribbonMesh = new THREE.Mesh(ribbonGeom, ribbonMat);

  const coreGeom = new THREE.BufferGeometry();
  coreGeom.setAttribute('position', new THREE.Float32BufferAttribute(corePositions, 3));
  coreGeom.setAttribute('color', new THREE.Float32BufferAttribute(coreColors, 3));

  const coreMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const coreLines = new THREE.LineSegments(coreGeom, coreMat);
  return { ribbonMesh, coreLines };
}

function formatStarTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getStarAstroLabel(star: StarRecord): string {
  const c = CONSTELLATION_MAP.get(star.constellationId);
  if (c && star.constellationNodeIndex >= 0 && star.constellationNodeIndex < c.nodes.length) {
    const node = c.nodes[star.constellationNodeIndex];
    return `${c.name} · ${node.name} (${node.bayer})`;
  }
  return `深空星域 · ${star.spectralClass} 型恒星`;
}



// One batched parabolic trail, followed by a short radial shower on arrival.
function birthArc(clock: LightClock) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(112 * 3), 3));
  const material = new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: {
      ...clock, uStart: { value: 0 }, uEnd: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uStart, uSize;
      uniform vec3 uEnd, uRight;
      varying float vAlpha;
      void main() {
        float t = uTime - uStart;
        float i = float(gl_VertexID);
        float tail = i / 83.;
        float age = t - tail * .32;
        float x = 1. - clamp(age / .93, 0., 1.);
        vec3 p = uEnd + uRight * (x * 22.) + vec3(0., x * (24. - 12. * x), 0.);
        float size = i == 0. ? 29. : 8. * (1. - tail * .84);
        vAlpha = (1. - tail) * smoothstep(.0, .13, age) * (1. - smoothstep(.92, 1.02, age));
        if (i >= 84.) {
          float f = clamp((t - .93) / .9, 0., 1.);
          vec3 radial = uRight * cos(i * 2.4) + vec3(0., sin(i * 2.4), 0.);
          p = uEnd + radial * (1. - (1. - f) * (1. - f)) * (1.8 + sin(7. * i));
          size = 6. + 2. * cos(i);
          vAlpha = smoothstep(.93, .98, t) * (1. - f) * (1. - f);
          if (i == 84.) {
            p = uEnd;
            size = 98.;
          }
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        gl_PointSize = size * uSize;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 p = 2. * gl_PointCoord - 1.;
        float r2 = dot(p, p);
        float core = exp(-21. * r2);
        gl_FragColor = vec4(mix(uColor, vec3(1.), core), vAlpha * (core + .28 * exp(-5. * r2)));
      }`,
  });
  const meteor = new THREE.Points(geometry, material);
  meteor.frustumCulled = false;
  meteor.visible = false;
  return meteor;
}

// Delicate periodic ambient shooting star streaking softly across the twilight/night sky.
function ambientShootingStar(clock: LightClock) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(56 * 3), 3));
  const material = new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...clock,
      uStart: { value: -10 },
      uOrigin: { value: new THREE.Vector3(18, 42, -72) },
      uDelta: { value: new THREE.Vector3(-28, -16, 4) },
      uDuration: { value: 1.05 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uStart, uSize, uDuration;
      uniform vec3 uOrigin, uDelta;
      varying float vAlpha;
      varying float vHead;
      void main() {
        float i = float(gl_VertexID);
        float frac = i / 55.0;
        float t = (uTime - uStart) / uDuration;
        float localT = t - frac * 0.24;
        vec3 p = uOrigin + uDelta * clamp(localT, 0.0, 1.0);
        float life = smoothstep(0.0, 0.12, localT) * (1.0 - smoothstep(0.72, 1.0, localT));
        float taper = pow(1.0 - frac, 1.75);
        vAlpha = life * taper * 0.92;
        vHead = i < 1.5 ? 1.0 : 0.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (i < 1.5 ? 15.0 : 5.2 * (1.0 - frac * 0.72)) * uSize;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vHead;
      void main() {
        vec2 p = 2.0 * gl_PointCoord - 1.0;
        float r2 = dot(p, p);
        float core = exp(-18.0 * r2);
        float glow = exp(-4.8 * r2) * 0.42;
        vec3 col = mix(vec3(0.78, 0.91, 1.0), vec3(1.0, 0.99, 0.95), clamp(core + vHead * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col, vAlpha * (core + glow));
      }`,
  });
  const streak = new THREE.Points(geometry, material);
  streak.frustumCulled = false;
  streak.visible = false;
  return streak;
}

function disposeLayer(layer: THREE.Object3D) {
  layer.traverse(object => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
}

const { clamp } = THREE.MathUtils;
const POLE = Math.PI / 2 - .0001;


export const StarfieldCanvas: React.FC<StarfieldCanvasProps> = ({
  stars, theme = 'aurora', companionAnimal = 'cat', focusConstellationId = null,
  highlightStarId = null, show3DConstellations = true, onSelectStar, compact = false,
  paused = false, lowPower = false, className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef(new Map<string, HTMLDivElement>());
  const [hoveredInfo, setHoveredInfo] = useState<HoveredStarInfo | null>(null);
  const [webglError, setWebglError] = useState(false);
  const props = { stars, theme, companionAnimal, focusConstellationId, highlightStarId, show3DConstellations, onSelectStar, compact, paused, lowPower };
  const live = useRef(props);
  useEffect(() => { live.current = props; });

  useEffect(() => {
    const container = containerRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: false, antialias: false });
    } catch {
      setWebglError(true);
      return;
    }
    const dom = renderer.domElement;
    Object.assign(dom.style, { display: 'block', width: '100%', height: '100%' });
    container.appendChild(dom);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const initial = live.current;
    const clock = {
      uTime: { value: 0 }, uSize: { value: 1 },
      uNight: { value: initial.theme === 'midnight' ? 1 : 0 },
    };
    const camera = new THREE.PerspectiveCamera(initial.compact ? 60 : 56, 1, .1, 250);
    const sky = new THREE.Scene();
    const emitters = new THREE.Scene();
    const exposureCamera = camera.clone();
    const exposure = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    const noise = noiseTile();
    const skyUniforms = {
      ...clock, uLights: { value: exposure.texture }, uNoise: { value: noise },
      uFrustum: { value: new THREE.Vector2() }, uPointer: { value: new THREE.Vector2() },
      uBasis: { value: new THREE.Matrix3() }, uProject: { value: new THREE.Matrix4() },
    };
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: skyVertex, fragmentShader: skyFragment, uniforms: skyUniforms,
      depthWrite: false, depthTest: false,
    }));
    screen.frustumCulled = false;
    sky.add(screen);

    let records = initial.stars;
    let layer = constellationLayer(records, clock);
    const meteor = birthArc(clock);
    const birth = meteor.material.uniforms;
    const ambientStreak = ambientShootingStar(clock);
    const ambientUniforms = ambientStreak.material.uniforms;
    let nextAmbientAt = 2.8;
    emitters.add(backgroundStars(clock), layer.group, meteor, ambientStreak);

    // Each species is built on first use. Independent fades also allow a
    // second switch in the middle of the first cross-fade.
    const shore = new THREE.Group();
    const shape = new THREE.PlaneGeometry(5.2, 6.2, 12, 14);
    const animals = new Map<CompanionAnimal, THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>();
    function addAnimal(species: CompanionAnimal) {
      const animal = new THREE.Mesh(shape, crystalMaterial(species, clock.uTime));
      animal.material.uniforms.uOpacity.value = animals.size ? 0 : 1;
      animals.set(species, animal);
      shore.add(animal);
    }
    addAnimal(initial.companionAnimal);
    const chaseTrail = companionChaseTrail(clock);
    emitters.add(shore, chaseTrail.points);

    let width = 1, height = 1, dpr = 1;
    let staticFrame: typeof initial | undefined;
    const resize = () => {
      staticFrame = undefined;
      width = Math.max(container.clientWidth, 1);
      height = Math.max(container.clientHeight, 1);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = exposureCamera.aspect = width / height;
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      exposure.setSize(dom.width, dom.height);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener('resize', resize);

    let yaw = 0, pitch = showcasePitch(camera.fov), targetFov = camera.fov;
    let yawVelocity = 0, pitchVelocity = 0;
    let target: { yaw: number; pitch: number } | null = null;
    let focus: string | null | undefined;
    let roam = initial.show3DConstellations;
    let lastAward: string | null = null;
    let companionAz = 0;
    let companionInitialized = false;
    let companionChasing = false;
    let companionRun = 0;
    let companionVel = 0;
    let companionFacing = 1;
    let stridePhase = 0;
    let trailEmitCooldown = 0;
    const pointer = new THREE.Vector2();
    const projected = new THREE.Vector3();
    const active = new Map<number, THREE.Vector2>();
    let dragged = 0, lastMove = 0;
    const resetMotion = () => {
      yawVelocity = pitchVelocity = 0;
      target = null;
    };
    const aim = (p: THREE.Vector3) => {
      resetMotion();
      target = directionToAngles(p.x, p.y, p.z);
    };

    const clearHover = () => {
      if (layer.hover.value !== -1) {
        staticFrame = undefined;
        setHoveredInfo(null);
      }
      layer.hover.value = -1;
      dom.style.cursor = 'grab';
    };
    function pickStar(e: PointerEvent) {
      if (!live.current.show3DConstellations || records !== live.current.stars) return -1;
      const rect = dom.getBoundingClientRect();
      let best = e.pointerType === 'touch' ? 21 : 13, index = -1;
      for (let i = 0; i < layer.positions.length; i++) {
        projected.copy(layer.positions[i]).project(camera);
        if (projected.z < -1 || projected.z > 1) continue;
        const x = (projected.x + 1) * .5 * rect.width;
        const y = (1 - projected.y) * .5 * rect.height;
        const distance = Math.hypot(e.clientX - rect.left - x, e.clientY - rect.top - y);
        if (distance < best) { best = distance; index = i; }
      }
      return index;
    }
    function onDown(e: PointerEvent) {
      if (e.button !== 0) return;
      clearHover();
      dom.setPointerCapture(e.pointerId);
      active.set(e.pointerId, new THREE.Vector2(e.clientX, e.clientY));
      resetMotion();
      lastMove = e.timeStamp;
      dragged = active.size > 1 ? Infinity : 0;
      dom.style.cursor = 'grabbing';
    }
    function onMove(e: PointerEvent) {
      const rect = dom.getBoundingClientRect();
      pointer.set(2 * (e.clientX - rect.left) / rect.width - 1, 1 - 2 * (e.clientY - rect.top) / rect.height);
      const prev = active.get(e.pointerId);
      if (!prev) {
        if (active.size || e.pointerType === 'touch') return;
        const i = pickStar(e);
        if (i < 0) clearHover();
        else if (layer.hover.value !== i) {
          staticFrame = undefined;
          layer.hover.value = i;
          dom.style.cursor = 'pointer';
          setHoveredInfo({ star: records[i], screenX: e.clientX - rect.left, screenY: e.clientY - rect.top });
        }
        return;
      }
      staticFrame = undefined;
      if (active.size > 1) {
        const other = Array.from(active.values()).find(p => p !== prev)!;
        const before = prev.distanceTo(other);
        prev.set(e.clientX, e.clientY);
        targetFov = clamp(targetFov * before / Math.max(1, prev.distanceTo(other)), 28, 86);
        return;
      }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      prev.set(e.clientX, e.clientY);
      dragged += Math.hypot(dx, dy);
      const dt = Math.max((e.timeStamp - lastMove) / 1000, .001);
      lastMove = e.timeStamp;
      const radiansPerPixel = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / height;
      const dyaw = -dx * radiansPerPixel;
      const dpitch = live.current.show3DConstellations ? dy * radiansPerPixel : 0;
      yaw += dyaw;
      pitch = clamp(pitch + dpitch, -POLE, POLE);
      const alpha = 1 - Math.exp(-dt * 22);
      yawVelocity += (clamp(dyaw / dt, -4, 4) - yawVelocity) * alpha;
      pitchVelocity += (clamp(dpitch / dt, -4, 4) - pitchVelocity) * alpha;
    }
    function onUp(e: PointerEvent) {
      if (!active.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && dragged < 6) {
        const i = pickStar(e);
        if (i >= 0) live.current.onSelectStar?.(records[i]);
      }
      if (e.type !== 'pointerup' || e.timeStamp - lastMove > 85 || dragged < 6) resetMotion();
      if (!active.size) dom.style.cursor = 'grab';
    }
    const onLeave = () => {
      pointer.set(0, 0);
      if (!active.size) clearHover();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      staticFrame = undefined;
      clearHover();
      targetFov = clamp(targetFov + e.deltaY * (e.deltaMode === 1 ? .7 : .036), 28, 86);
    };
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onDown);
    dom.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('lostpointercapture', onUp);
    dom.addEventListener('pointerleave', onLeave);
    dom.addEventListener('wheel', wheel, { passive: false });


    function syncScene(current: typeof initial) {
      if (records !== current.stars) {
        clearHover();
        emitters.remove(layer.group);
        disposeLayer(layer.group);
        records = current.stars;
        layer = constellationLayer(records, clock);
        emitters.add(layer.group);
      }
      if (!animals.has(current.companionAnimal)) addAnimal(current.companionAnimal);
      if (focus !== current.focusConstellationId || roam !== current.show3DConstellations) {
        clearHover();
        resetMotion();
        focus = current.focusConstellationId;
        roam = current.show3DConstellations;
        const center = CONSTELLATION_SKY_CENTER_MAP.get(focus ?? '');
        if (center) aim(center);
      }
      layer.group.visible = roam;
      if (!current.highlightStarId) lastAward = null;
      if (current.highlightStarId && current.highlightStarId !== lastAward) {
        const index = records.findIndex(s => s.id === current.highlightStarId);
        if (index < 0) return; // The award and the refreshed records may arrive separately.
        lastAward = current.highlightStarId;
        const end = layer.positions[index];
        aim(end);
        if (motion.matches) return;
        // A high free-field star can sit above the frame after a zoom. Leave
        // room for its arrival without moving the showcase horizon.
        if (!roam) {
          const elevation = Math.atan2(end.y, Math.hypot(end.x, end.z));
          const minimumFov = THREE.MathUtils.radToDeg((elevation + .075) / .72);
          targetFov = clamp(targetFov, Math.min(minimumFov, 86), 86);
        }
        const az = Math.atan2(end.x, -end.z);
        birth.uStart.value = clock.uTime.value + .23 * Math.abs(shortestAngleDelta(yaw, az));
        birth.uEnd.value.copy(end);
        birth.uRight.value.set(Math.cos(az), 0, Math.sin(az));
        birth.uColor.value.set(records[index].colorHex).convertLinearToSRGB();
        meteor.visible = true;
      }
    }

    let frame = 0;
    let previousTime = 0;
    let lastDrawMs = 0;
    let contextLost = false;
    function animate(now: number) {
      if (document.hidden || contextLost) {
        frame = 0;
        return;
      }
      frame = requestAnimationFrame(animate);
      const current = live.current;
      if (current.paused) {
        previousTime = now;
        return;
      }
      if (current.lowPower && lastDrawMs && now - lastDrawMs < 66) {
        return;
      }
      lastDrawMs = now;
      const first = !previousTime;
      const dt = first ? 0 : Math.min(.1, Math.max(0, (now - previousTime) / 1000));
      previousTime = now;
      if (motion.matches && staticFrame === current) return;
      staticFrame = motion.matches ? current : undefined;
      const instant = motion.matches || first;
      const follow = (rate: number) => instant ? 1 : 1 - Math.exp(-rate * dt);
      if (!motion.matches) clock.uTime.value += dt;
      syncScene(current);
      if (motion.matches || clock.uTime.value - birth.uStart.value > 1.83) meteor.visible = false;
      // Trigger gentle natural ambient shooting stars every 5.5–11.5 seconds across the visible upper sky
      if (motion.matches) {
        ambientStreak.visible = false;
      } else {
        const elapsedAmbient = clock.uTime.value - ambientUniforms.uStart.value;
        if (elapsedAmbient > ambientUniforms.uDuration.value + 0.35) {
          ambientStreak.visible = false;
        }
        if (clock.uTime.value >= nextAmbientAt && !meteor.visible) {
          const azOff = (Math.random() - 0.5) * 1.15;
          const baseAz = yaw + azOff;
          const dist = 76 + Math.random() * 18;
          const startEl = 0.36 + Math.random() * 0.34;
          const dirSign = Math.random() > 0.5 ? 1 : -1;
          const ox = Math.sin(baseAz) * Math.cos(startEl) * dist;
          const oy = Math.sin(startEl) * dist;
          const oz = -Math.cos(baseAz) * Math.cos(startEl) * dist;
          const rightX = Math.cos(baseAz);
          const rightZ = Math.sin(baseAz);
          const span = 22 + Math.random() * 14;
          const drop = 11 + Math.random() * 9;
          ambientUniforms.uOrigin.value.set(ox, oy, oz);
          ambientUniforms.uDelta.value.set(rightX * span * dirSign, -drop, rightZ * span * dirSign);
          ambientUniforms.uDuration.value = 0.82 + Math.random() * 0.42;
          ambientUniforms.uStart.value = clock.uTime.value;
          ambientStreak.visible = true;
          nextAmbientAt = clock.uTime.value + 5.5 + Math.random() * 6.0;
        }
      }
      clock.uNight.value += ((current.theme === 'midnight' ? 1 : 0) - clock.uNight.value) * follow(4.8);
      if (motion.matches) skyUniforms.uPointer.value.set(0, 0);
      else skyUniforms.uPointer.value.lerp(pointer, follow(3));

      if (target) {
        const dyaw = shortestAngleDelta(yaw, target.yaw);
        yaw += dyaw * follow(5.3);
        if (roam) pitch += (target.pitch - pitch) * follow(5.3);
        if (instant || (Math.abs(dyaw) < .0001 && (!roam || Math.abs(target.pitch - pitch) < .0001))) target = null;
      } else if (!active.size && !motion.matches) {
        // Exact integral of an exponentially decaying angular velocity (rad/s).
        const decay = Math.exp(-4.2 * dt);
        const seconds = (1 - decay) / 4.2;
        yaw += yawVelocity * seconds;
        pitch = clamp(pitch + pitchVelocity * seconds, -POLE, POLE);
        yawVelocity *= decay;
        pitchVelocity *= decay;
      }
      camera.fov += (targetFov - camera.fov) * follow(9);
      if (!roam) {
        pitch = showcasePitch(camera.fov);
        pitchVelocity = 0;
      }
      camera.rotation.set(pitch, -yaw, 0, 'YXZ');
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const tanHalf = Math.tan(camera.fov * Math.PI / 360);
      skyUniforms.uBasis.value.setFromMatrix4(camera.matrixWorld);
      skyUniforms.uFrustum.value.set(tanHalf * camera.aspect, tanHalf);

      // The upper hemisphere seen directly and in the mirror fits in a single
      // exposure if its camera looks up by abs(pitch). Overscan for wave tilt.
      exposureCamera.rotation.set(Math.abs(pitch), -yaw, 0, 'YXZ');
      exposureCamera.fov = 360 / Math.PI * Math.atan(tanHalf * 1.065);
      exposureCamera.updateProjectionMatrix();
      exposureCamera.updateMatrixWorld();
      skyUniforms.uProject.value.multiplyMatrices(exposureCamera.projectionMatrix, exposureCamera.matrixWorldInverse);
      clock.uSize.value = dpr * clamp(Math.sqrt(height / 800) * (56 / camera.fov) ** .35, .83, 1.5);

      // Companion constant-speed silky chase animation:
      // Moves at a calm, fixed cruising trot speed (0.88 rad/s) with smooth ease-in/ease-out braking
      // regardless of how fast you spin the sky, so the motion always feels natural.
      const seatAz = yaw + Math.atan(.4 * tanHalf * camera.aspect);
      let hopY = 0;
      if (instant || !companionInitialized) {
        companionAz = seatAz;
        companionInitialized = true;
        companionChasing = false;
        companionRun = 0;
        companionVel = 0;
        companionFacing = 1;
        stridePhase = 0;
        chaseTrail.points.visible = false;
      } else {
        let gap = shortestAngleDelta(companionAz, seatAz);
        const halfViewSpan = Math.atan(tanHalf * camera.aspect) + 0.18;
        if (Math.abs(gap) > halfViewSpan * 1.42) {
          companionAz = seatAz - Math.sign(gap) * (halfViewSpan * 1.15);
          gap = shortestAngleDelta(companionAz, seatAz);
        }

        const absGap = Math.abs(gap);
        if (companionChasing) {
          if (absGap < 0.008) companionChasing = false;
        } else if (absGap > 0.075) {
          companionChasing = true;
        }

        const CRUISE_SPEED = 0.88;
        const BRAKE_RADIUS = 0.22;
        let desiredVel = 0;
        let facingTarget = 1;
        if (companionChasing) {
          const brakeFactor = clamp(absGap / BRAKE_RADIUS, 0.22, 1.0);
          desiredVel = Math.sign(gap) * CRUISE_SPEED * brakeFactor;
          facingTarget = gap > 0.006 ? -1 : 1;
        } else {
          companionAz += gap * follow(10);
          desiredVel = 0;
          facingTarget = 1;
        }

        companionVel += (desiredVel - companionVel) * follow(companionChasing ? 7.5 : 10);
        if (companionChasing) {
          const step = companionVel * dt;
          if (Math.sign(step) === Math.sign(gap) && Math.abs(step) >= absGap) {
            companionAz = seatAz;
            companionChasing = false;
          } else {
            companionAz += step;
          }
        }

        const speedNorm = clamp(Math.abs(companionVel) / CRUISE_SPEED, 0, 1);
        companionRun += (speedNorm - companionRun) * follow(9);
        companionFacing += (facingTarget - companionFacing) * follow(11);

        if (companionRun > 0.025) {
          stridePhase += 9.2 * dt * (0.35 + 0.65 * companionRun);
        } else {
          const restPhase = Math.round(stridePhase / Math.PI) * Math.PI;
          stridePhase += (restPhase - stridePhase) * follow(11);
        }

        const sp = current.companionAnimal;
        if (sp === 'rabbit') {
          hopY = Math.pow(Math.abs(Math.sin(stridePhase)), 1.25) * 0.88 * companionRun;
        } else if (sp === 'owl') {
          hopY = (0.40 + 0.30 * Math.sin(stridePhase)) * companionRun;
        } else {
          hopY = Math.pow(Math.abs(Math.sin(stridePhase)), 1.35) * 0.56 * companionRun;
        }

        trailEmitCooldown -= dt;
        if (companionRun > 0.25 && trailEmitCooldown <= 0) {
          trailEmitCooldown = 0.062;
          const trailDir = companionFacing >= 0 ? 1 : -1;
          const sparkAz = companionAz + trailDir * (0.016 + Math.random() * 0.018);
          const sparkR = 54 + (Math.random() - 0.5) * 0.8;
          chaseTrail.spawn(
            sparkR * Math.sin(sparkAz),
            0.08 + Math.random() * 0.26 + hopY * 0.22,
            -sparkR * Math.cos(sparkAz),
            companions[sp].tint
          );
        }
        chaseTrail.update(dt);
      }

      shore.position.set(54 * Math.sin(companionAz), 2.82 + hopY, -54 * Math.cos(companionAz));
      shore.rotation.y = -companionAz;
      for (const [species, mesh] of animals) {
        const u = mesh.material.uniforms;
        u.uOpacity.value += ((species === current.companionAnimal ? 1 : 0) - u.uOpacity.value) * follow(8);
        u.uRun.value = companionRun;
        u.uPhase.value = stridePhase;
        u.uFacing.value = companionFacing;
        mesh.visible = u.uOpacity.value > .002;
      }

      for (const [id, el] of labelElsRef.current) {
        const center = CONSTELLATION_SKY_CENTER_MAP.get(id)!;
        projected.set(center.x, center.y - 3, center.z).project(camera);
        const { x, y, z } = projected;
        if (!roam || z < -1 || z > 1 || Math.abs(x) > .94 || Math.abs(y) > .9) {
          el.style.opacity = '0';
          continue;
        }
        const sx = (x + 1) * width / 2, sy = (1 - y) * height / 2;
        const fade = clamp((1 - Math.hypot(x, y)) * 3, 0, 1);
        const alpha = focus === id ? .9 : layer.lit.has(id) ? .65 : current.compact ? .28 : .4;
        el.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0) translate(-50%,-50%)`;
        el.style.opacity = (alpha * fade).toFixed(3);
      }
      renderer.setRenderTarget(exposure);
      renderer.render(emitters, exposureCamera);
      renderer.setRenderTarget(null);
      renderer.render(sky, camera);
    }
    const resumeLoop = () => {
      if (!document.hidden && !contextLost && frame === 0) {
        previousTime = 0;
        frame = requestAnimationFrame(animate);
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else {
        resumeLoop();
      }
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const onContextRestored = () => {
      contextLost = false;
      resumeLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    dom.addEventListener('webglcontextlost', onContextLost);
    dom.addEventListener('webglcontextrestored', onContextRestored);

    if (!document.hidden) {
      frame = requestAnimationFrame(animate);
    }

    return () => {
      if (frame) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointercancel', onUp);
      dom.removeEventListener('lostpointercapture', onUp);
      dom.removeEventListener('pointerleave', onLeave);
      dom.removeEventListener('wheel', wheel);
      for (const animal of animals.values()) animal.material.uniforms.uPlate.value.dispose();
      disposeLayer(emitters);
      disposeLayer(sky);
      noise.dispose();
      exposure.dispose();
      renderer.dispose();
      dom.remove();
    };
  }, []);

  // Clamp tooltip inside container bounds
  const containerWidth = containerRef.current?.clientWidth ?? 800;
  const containerHeight = containerRef.current?.clientHeight ?? 600;
  const tooltipLeft = hoveredInfo
    ? Math.max(150, Math.min(containerWidth - 150, hoveredInfo.screenX))
    : 0;
  const tooltipPlaceBelow = hoveredInfo ? hoveredInfo.screenY < 138 : false;
  const tooltipTop = hoveredInfo
    ? Math.max(
        16,
        Math.min(containerHeight - 16, hoveredInfo.screenY + (tooltipPlaceBelow ? 24 : -24))
      )
    : 0;

  return (
    <div
      ref={containerRef}
      className={`starfield-canvas relative w-full h-full overflow-hidden select-none ${
        theme === 'midnight' ? 'bg-[#030612]' : 'aurora-backdrop'
      } ${className}`}
      style={{ touchAction: 'none' }}
    >
      {webglError && (
        <div
          className={`absolute inset-0 flex items-center justify-center text-white/85 text-sm ${
            theme === 'midnight'
              ? 'bg-gradient-to-b from-[#040712] via-[#091029] to-[#040712]'
              : 'aurora-backdrop'
          }`}
        >
          当前环境暂不支持 WebGL 3D 星空渲染
        </div>
      )}

      {/* Subtle Floating Constellation Badges (updated directly via DOM refs at 60fps) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {show3DConstellations && CONSTELLATIONS.map((c) => {
          const litCount = stars.filter(
            (s) => s.constellationId === c.id && s.constellationNodeIndex >= 0
          ).length;
          const isFocused = focusConstellationId === c.id;
          return (
            <div
              key={c.id}
              ref={(el) => {
                if (el) {
                  labelElsRef.current.set(c.id, el);
                } else {
                  labelElsRef.current.delete(c.id);
                }
              }}
              className="absolute top-0 left-0 will-change-transform transition-colors duration-300"
              style={{ opacity: 0 }}
            >
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: litCount > 0 || isFocused ? '#ffffff' : c.accentColor,
                    boxShadow:
                      litCount > 0 || isFocused ? `0 0 10px ${c.accentColor}` : 'none',
                  }}
                />
                <span
                  className={`tracking-[0.16em] font-light ${
                    compact ? 'text-[10px]' : 'text-[11px]'
                  } ${isFocused ? 'text-white' : 'text-white/82'}`}
                  style={{
                    textShadow:
                      theme === 'midnight'
                        ? '0 1px 10px rgba(3, 6, 16, 0.92)'
                        : '0 1px 12px rgba(22, 46, 120, 0.78)',
                  }}
                >
                  {c.name}
                </span>
                {!compact && litCount > 0 && (
                  <span className="text-[10px] font-mono text-white/75">
                    {litCount}/{c.nodes.length}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Sleek Floating Liquid-Glass Star Tooltip */}
      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 transition-opacity duration-150"
          style={{
            left: `${tooltipLeft}px`,
            top: `${tooltipTop}px`,
            transform: tooltipPlaceBelow ? 'translate(-50%, 0%)' : 'translate(-50%, -100%)',
          }}
        >
          <div className="liquid-glass rounded-2xl px-3.5 py-2.5 min-w-[212px] max-w-[286px] text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: hoveredInfo.star.colorHex,
                    boxShadow: `0 0 10px ${hoveredInfo.star.colorHex}`,
                  }}
                />
                <span className="text-xs font-semibold text-white truncate drop-shadow-sm">
                  {hoveredInfo.star.label}
                </span>
              </div>
              {hoveredInfo.star.durationMinutes ? (
                <span className="text-[10px] font-mono text-cyan-100 shrink-0">
                  {hoveredInfo.star.durationMinutes}m
                </span>
              ) : null}
            </div>

            <div className="mt-1 text-[11px] text-white/85">
              {getStarAstroLabel(hoveredInfo.star)}
            </div>

            <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-white/65 font-mono">
              <span>{formatStarTime(hoveredInfo.star.createdAt)}</span>
              <span>{hoveredInfo.star.device === 'mobile' ? 'Mobile' : 'Desktop'}</span>
            </div>

            {hoveredInfo.star.isGem && (
              <div
                className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-medium border"
                style={{
                  color: '#ffffff',
                  borderColor: `${getGemVariantDef(hoveredInfo.star.gemVariant).facetColor}88`,
                  backgroundColor: `${getGemVariantDef(hoveredInfo.star.gemVariant).glowColor}44`,
                }}
              >
                <span>✦</span>
                <span>宝石星 · 点击全屏赏析</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default StarfieldCanvas;
