import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { PlanetDef } from '@shared/astronomy';

export interface Planet3DCanvasProps {
  planet: PlanetDef;
  locked?: boolean;
  className?: string;
}

// Fast deterministic 3D value noise for seamless 1024x512 equirectangular sphere textures (zero seam, zero pole pinch)
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(iz, 2147483647) +
    Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3D(x: number, y: number, z: number, octaves: number, seed: number): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return value / norm;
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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

type RGB = [number, number, number];

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

interface PlanetTextureBundle {
  albedo: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  roughness: HTMLCanvasElement | null;
}

// High-detail 1024x512 procedural offscreen caches per planet so tab switching is instant
const TEX_WIDTH = 1024;
const TEX_HEIGHT = 512;

const surfaceBundleCache = new Map<string, PlanetTextureBundle>();
const earthCloudCanvasCache = { canvas: null as HTMLCanvasElement | null };
const ringCanvasCache = new Map<string, HTMLCanvasElement>();

// Precomputed trigonometric lookup tables for fast 1024x512 spherical projection
let cachedSinPhi: Float32Array | null = null;
let cachedCosPhi: Float32Array | null = null;
let cachedCosTheta: Float32Array | null = null;
let cachedSinTheta: Float32Array | null = null;
let cachedTheta: Float32Array | null = null;

function ensureTrigLUT(): {
  sinPhi: Float32Array;
  cosPhi: Float32Array;
  cosTheta: Float32Array;
  sinTheta: Float32Array;
  theta: Float32Array;
} {
  if (!cachedSinPhi || !cachedCosPhi || !cachedCosTheta || !cachedSinTheta || !cachedTheta) {
    cachedSinPhi = new Float32Array(TEX_HEIGHT);
    cachedCosPhi = new Float32Array(TEX_HEIGHT);
    for (let py = 0; py < TEX_HEIGHT; py++) {
      const phi = ((py + 0.5) / TEX_HEIGHT) * Math.PI;
      cachedSinPhi[py] = Math.sin(phi);
      cachedCosPhi[py] = Math.cos(phi);
    }
    cachedCosTheta = new Float32Array(TEX_WIDTH);
    cachedSinTheta = new Float32Array(TEX_WIDTH);
    cachedTheta = new Float32Array(TEX_WIDTH);
    for (let px = 0; px < TEX_WIDTH; px++) {
      const th = ((px + 0.5) / TEX_WIDTH) * Math.PI * 2;
      cachedTheta[px] = th;
      cachedCosTheta[px] = Math.cos(th);
      cachedSinTheta[px] = Math.sin(th);
    }
  }
  return {
    sinPhi: cachedSinPhi,
    cosPhi: cachedCosPhi,
    cosTheta: cachedCosTheta,
    sinTheta: cachedSinTheta,
    theta: cachedTheta,
  };
}

function getPlanetTextureBundle(planet: PlanetDef): PlanetTextureBundle {
  const cacheKey = `${planet.id}_${planet.surfaceStyle}_1024`;
  const cached = surfaceBundleCache.get(cacheKey);
  if (cached) return cached;

  const width = TEX_WIDTH;
  const height = TEX_HEIGHT;
  const isEarth = planet.surfaceStyle === 'earth';

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const albedoCtx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d');

  const roughCanvas = isEarth ? document.createElement('canvas') : null;
  if (roughCanvas) {
    roughCanvas.width = width;
    roughCanvas.height = height;
  }
  const roughCtx = roughCanvas ? roughCanvas.getContext('2d') : null;

  if (!albedoCtx || !bumpCtx) {
    const fallback: PlanetTextureBundle = {
      albedo: albedoCanvas,
      bump: bumpCanvas,
      roughness: roughCanvas,
    };
    surfaceBundleCache.set(cacheKey, fallback);
    return fallback;
  }

  const albedoImg = albedoCtx.createImageData(width, height);
  const bumpImg = bumpCtx.createImageData(width, height);
  const roughImg = roughCtx ? roughCtx.createImageData(width, height) : null;

  const aData = albedoImg.data;
  const bData = bumpImg.data;
  const rData = roughImg ? roughImg.data : null;

  // Precompute 3D crater centers for rocky worlds (with bounding-y fast rejection)
  const craters: Array<{ x: number; y: number; z: number; r: number; rMax: number; depth: number }> = [];
  if (planet.surfaceStyle === 'cratered' || planet.surfaceStyle === 'mars') {
    const craterCount = planet.surfaceStyle === 'cratered' ? 68 : 30;
    const rand = mulberry32(planet.surfaceStyle === 'cratered' ? 3011 : 4099);
    for (let i = 0; i < craterCount; i++) {
      const th = rand() * Math.PI * 2;
      const ph = Math.acos(2 * rand() - 1);
      const r =
        planet.surfaceStyle === 'cratered' ? 0.04 + rand() * 0.19 : 0.045 + rand() * 0.13;
      craters.push({
        x: Math.sin(ph) * Math.cos(th),
        y: Math.cos(ph),
        z: Math.sin(ph) * Math.sin(th),
        r,
        rMax: r * 1.48,
        depth: 0.45 + rand() * 0.55,
      });
    }
  }

  const { sinPhi, cosPhi, cosTheta, sinTheta, theta: thetaLUT } = ensureTrigLUT();

  for (let py = 0; py < height; py++) {
    const sp = sinPhi[py];
    const sy = cosPhi[py];
    const absLat = Math.abs(sy);

    // Filter craters that can intersect this latitude row
    const activeCraters =
      craters.length > 0 ? craters.filter((c) => Math.abs(sy - c.y) <= c.rMax) : null;

    for (let px = 0; px < width; px++) {
      const theta = thetaLUT[px];
      const sx = sp * cosTheta[px];
      const sz = sp * sinTheta[px];

      let col: RGB = [150, 150, 150];
      let bumpVal = 0.5;
      let roughVal = 0.8;

      switch (planet.surfaceStyle) {
        case 'cratered': {
          // Mercury: silver-ash regolith + high-frequency micro-relief + crisp impact craters with rays
          const base = fbm3D(sx * 3.5, sy * 3.5, sz * 3.5, 4, 11);
          const fine = fbm3D(sx * 11.5, sy * 11.5, sz * 11.5, 3, 29);
          const micro = noise3D(sx * 28.0, sy * 28.0, sz * 28.0, 53);
          let h = base * 0.66 + fine * 0.24 + micro * 0.10;

          if (activeCraters) {
            for (let i = 0; i < activeCraters.length; i++) {
              const c = activeCraters[i];
              const dx = sx - c.x;
              const dy = sy - c.y;
              const dz = sz - c.z;
              const distSq = dx * dx + dy * dy + dz * dz;
              if (distSq < c.rMax * c.rMax) {
                const dist = Math.sqrt(distSq);
                const rn = dist / c.r;
                if (rn < 0.82) {
                  const bowl = (1 - (rn / 0.82) * (rn / 0.82)) * 0.34 * c.depth;
                  h -= bowl;
                  // Subtle central rebound peak on large craters
                  if (c.r > 0.13 && rn < 0.22) {
                    h += (1 - rn / 0.22) * 0.09 * c.depth;
                  }
                } else {
                  const rim = Math.exp(-Math.pow((rn - 0.98) * 5.6, 2)) * 0.24 * c.depth;
                  h += rim;
                }
              }
            }
          }

          bumpVal = clamp01(h);
          const darkBasalt: RGB = [82, 78, 76];
          const midRegolith: RGB = [152, 146, 140];
          const brightRim: RGB = [214, 208, 200];
          col =
            h < 0.52
              ? mixRgb(darkBasalt, midRegolith, h / 0.52)
              : mixRgb(midRegolith, brightRim, (h - 0.52) / 0.48);
          break;
        }

        case 'cloudy': {
          // Venus: silky golden-amber sulfuric super-rotating V-chevron cloud bands
          const warp = fbm3D(sx * 2.7, sy * 2.7, sz * 2.7, 4, 73) * 0.58;
          const swirl = fbm3D(sx * 5.4 + warp, sy * 9.2 + warp * 0.65, sz * 5.4 - warp, 4, 89);
          const fineWisp = noise3D(sx * 16.0 + warp * 2.0, sy * 22.0, sz * 16.0, 107);
          const chevron = Math.sin((sy * 6.8 + warp * 2.4 + Math.cos(theta) * absLat * 0.4) * Math.PI);
          const t = clamp01((0.5 + 0.5 * chevron) * 0.36 + swirl * 0.52 + fineWisp * 0.12);

          bumpVal = clamp01(0.4 + t * 0.24);
          const deepAmber: RGB = [164, 96, 38];
          const warmGold: RGB = [234, 186, 114];
          const creamHaze: RGB = [253, 236, 192];
          col =
            t < 0.5
              ? mixRgb(deepAmber, warmGold, t * 2)
              : mixRgb(warmGold, creamHaze, (t - 0.5) * 2);
          col = mixRgb(col, [250, 228, 182], smoothstep(0.72, 0.98, absLat) * 0.38);
          break;
        }

        case 'earth': {
          // Earth: crisp high-detail oceans (glossy specular!), turquoise shelves, mountain micro-relief & polar ice
          const cont = fbm3D(sx * 2.35 + 1.2, sy * 2.35 - 0.4, sz * 2.35 + 0.7, 5, 211);
          const detail = fbm3D(sx * 8.2, sy * 8.2, sz * 8.2, 4, 307);
          const ridge = 1.0 - Math.abs(noise3D(sx * 18.0, sy * 18.0, sz * 18.0, 353) * 2.0 - 1.0);
          const elev = cont * 0.76 + detail * 0.20 + ridge * 0.04;
          const seaLevel = 0.515;

          const deepOcean: RGB = [11, 38, 106];
          const midOcean: RGB = [22, 82, 178];
          const shallowSea: RGB = [38, 156, 206];
          const forest: RGB = [30, 126, 74];
          const savanna: RGB = [128, 150, 72];
          const desert: RGB = [200, 170, 116];
          const mountain: RGB = [132, 126, 118];
          const snowIce: RGB = [242, 248, 255];

          if (elev < seaLevel) {
            const depth = clamp01(elev / seaLevel);
            col =
              depth < 0.84
                ? mixRgb(deepOcean, midOcean, depth / 0.84)
                : mixRgb(midOcean, shallowSea, (depth - 0.84) / 0.16);
            // Smooth ocean with very subtle wave micro-texture & glossy specular glint
            bumpVal = 0.46 + noise3D(sx * 32.0, sy * 32.0, sz * 32.0, 389) * 0.025;
            roughVal = 0.16; // gleaming sunlit ocean specular reflection!
          } else {
            const landH = clamp01((elev - seaLevel) / (1 - seaLevel));
            const aridity = fbm3D(sx * 3.4 - 2.0, sy * 3.4, sz * 3.4 + 2.0, 3, 419);
            const subTropic = Math.exp(-Math.pow((absLat - 0.34) * 4.5, 2));
            const dryFactor = clamp01(aridity * 0.65 + subTropic * 0.55);

            const biome =
              dryFactor < 0.52
                ? mixRgb(forest, savanna, dryFactor / 0.52)
                : mixRgb(savanna, desert, (dryFactor - 0.52) / 0.48);

            col = landH < 0.55 ? biome : mixRgb(biome, mountain, (landH - 0.55) / 0.45);
            if (landH > 0.76) {
              col = mixRgb(col, snowIce, (landH - 0.76) / 0.24);
            }
            // Mountain ridge relief on continents
            bumpVal = clamp01(0.52 + landH * 0.38 + ridge * 0.10);
            roughVal = 0.86; // matte natural landmass
          }

          // Polar ice caps
          const polarEdge = 0.82 + (detail - 0.5) * 0.08;
          if (absLat > polarEdge) {
            const iceBlend = smoothstep(polarEdge, polarEdge + 0.065, absLat);
            col = mixRgb(col, snowIce, iceBlend);
            bumpVal = lerp(bumpVal, 0.60, iceBlend);
            roughVal = lerp(roughVal, 0.58, iceBlend);
          }
          break;
        }

        case 'mars': {
          // Mars: iron-oxide rust canyons, volcanic basalt maria, crisp craters, equatorial Valles rift & polar ice
          const macro = fbm3D(sx * 2.6, sy * 2.6, sz * 2.6, 4, 503);
          const dust = fbm3D(sx * 9.5, sy * 9.5, sz * 9.5, 4, 601);
          const canyon = Math.abs(noise3D(sx * 16.0, sy * 16.0, sz * 16.0, 641) * 2.0 - 1.0);
          let h = macro * 0.66 + dust * 0.26 + canyon * 0.08;

          // Subtle equatorial rift valley scar
          const rift =
            Math.exp(-Math.pow((sy + 0.12) * 18.0, 2)) *
            Math.exp(-Math.pow(Math.atan2(Math.sin(theta - 1.2), Math.cos(theta - 1.2)) * 2.2, 2));
          h -= rift * 0.24;

          if (activeCraters) {
            for (let i = 0; i < activeCraters.length; i++) {
              const c = activeCraters[i];
              const dx = sx - c.x;
              const dy = sy - c.y;
              const dz = sz - c.z;
              const distSq = dx * dx + dy * dy + dz * dz;
              if (distSq < c.rMax * c.rMax) {
                const dist = Math.sqrt(distSq);
                const rn = dist / c.r;
                if (rn < 0.8) h -= (1 - rn / 0.8) * 0.22 * c.depth;
                else h += Math.exp(-Math.pow((rn - 0.96) * 5.8, 2)) * 0.15 * c.depth;
              }
            }
          }

          bumpVal = clamp01(h);
          const darkMaria: RGB = [98, 42, 26];
          const rustMid: RGB = [196, 86, 44];
          const brightOchre: RGB = [238, 152, 96];
          col =
            h < 0.48
              ? mixRgb(darkMaria, rustMid, h / 0.48)
              : mixRgb(rustMid, brightOchre, (h - 0.48) / 0.52);

          const capEdge = 0.89 + (dust - 0.5) * 0.05;
          if (absLat > capEdge) {
            col = mixRgb(col, [244, 238, 234], smoothstep(capEdge, capEdge + 0.04, absLat));
          }
          break;
        }

        case 'banded': {
          // Jupiter: high-detail swirling jet-stream storm bands, Kelvin-Helmholtz festoons, Great Red Spot & white ovals
          const warp1 = fbm3D(sx * 3.6, sy * 10.5, sz * 3.6, 4, 709) - 0.5;
          const warp2 = fbm3D(sx * 11.5 + warp1 * 2.2, sy * 20.0, sz * 11.5 - warp1 * 2.2, 3, 773) - 0.5;
          const festoon = Math.sin(theta * 14.0 + warp1 * 9.0) * Math.exp(-Math.pow((sy - 0.14) * 14.0, 2)) * 0.045;
          const warpedLat = sy + warp1 * 0.125 + warp2 * 0.042 + festoon;

          const b1 = Math.sin(warpedLat * 19.0);
          const b2 = Math.cos(warpedLat * 10.0 + 0.7);
          const b3 = Math.sin(warpedLat * 34.0 - 0.4);
          const b4 = Math.cos(warpedLat * 54.0 + warp2 * 5.0);
          const bandMix = clamp01(0.5 + b1 * 0.26 + b2 * 0.17 + b3 * 0.09 + b4 * 0.04);

          const beltDeep: RGB = [132, 68, 42];
          const beltOchre: RGB = [206, 142, 88];
          const zoneCream: RGB = [246, 228, 198];
          const slateBand: RGB = [154, 144, 138];

          col =
            bandMix < 0.44
              ? mixRgb(beltDeep, beltOchre, bandMix / 0.44)
              : mixRgb(beltOchre, zoneCream, (bandMix - 0.44) / 0.56);

          // Subtle cool blue-grey equatorial festoon plumes
          if (Math.abs(sy - 0.12) < 0.14 && warp2 > 0.12) {
            col = mixRgb(col, slateBand, smoothstep(0.12, 0.34, warp2) * 0.45);
          }

          // Iconic swirling Great Red Spot (~22°S)
          const dTheta = Math.atan2(Math.sin(theta - 1.95), Math.cos(theta - 1.95));
          const dLat = sy - -0.34;
          const spotDist = Math.hypot(dTheta / 0.34, dLat / 0.145);
          if (spotDist < 1.45) {
            const swirlAngle = Math.atan2(dLat / 0.145, dTheta / 0.34) + (1.2 - spotDist) * 4.4;
            const spiral = 0.5 + 0.5 * Math.sin(spotDist * 13.0 + swirlAngle * 2.0);
            const spotCore: RGB = [178, 54, 30];
            const spotFlame: RGB = [234, 114, 64];
            const spotCollar: RGB = [246, 224, 196];
            let spotCol = mixRgb(spotCore, spotFlame, spiral * 0.72);
            if (spotDist > 0.92) {
              spotCol = mixRgb(spotCol, spotCollar, smoothstep(0.92, 1.25, spotDist) * 0.55);
            }
            const spotMask = 1 - smoothstep(0.72, 1.22, spotDist);
            col = mixRgb(col, spotCol, spotMask * 0.94);
          }

          // Secondary white storm oval (~35°S)
          const dTh2 = Math.atan2(Math.sin(theta - 3.65), Math.cos(theta - 3.65));
          const ovalDist = Math.hypot(dTh2 / 0.14, (sy + 0.52) / 0.068);
          if (ovalDist < 1.2) {
            col = mixRgb(col, [248, 240, 226], (1 - smoothstep(0.45, 1.15, ovalDist)) * 0.82);
          }

          bumpVal = clamp01(0.45 + bandMix * 0.18 + Math.abs(warp2) * 0.15);
          col = mixRgb(col, [122, 112, 108], smoothstep(0.75, 0.98, absLat) * 0.52);
          break;
        }

        case 'saturn': {
          // Saturn: silky champagne-gold & warm ivory laminar cloud bands with delicate eddies
          const subtle = fbm3D(sx * 3.8, sy * 12.5, sz * 3.8, 3, 821) - 0.5;
          const microBand = noise3D(sx * 12.0, sy * 28.0, sz * 12.0, 863) - 0.5;
          const lat = sy + subtle * 0.048 + microBand * 0.012;
          const bands =
            0.5 +
            0.22 * Math.sin(lat * 17.5) +
            0.15 * Math.cos(lat * 8.2) +
            0.09 * Math.sin(lat * 31.0) +
            0.05 * Math.cos(lat * 52.0);
          const t = clamp01(bands);

          bumpVal = clamp01(0.46 + t * 0.12);
          const warmTan: RGB = [172, 144, 96];
          const silkGold: RGB = [230, 206, 154];
          const ivoryMist: RGB = [250, 239, 204];
          col =
            t < 0.5
              ? mixRgb(warmTan, silkGold, t * 2)
              : mixRgb(silkGold, ivoryMist, (t - 0.5) * 2);
          col = mixRgb(col, [132, 142, 138], smoothstep(0.79, 0.99, absLat) * 0.48);
          break;
        }

        case 'ice': {
          // Uranus: serene icy cyan-turquoise methane haze with fine banded sheen
          const haze = fbm3D(sx * 3.4, sy * 8.5, sz * 3.4, 3, 911);
          const band = 0.5 + 0.5 * Math.sin(sy * 13.0 + haze * 0.85);
          const t = clamp01(band * 0.34 + haze * 0.46 + absLat * 0.2);

          bumpVal = clamp01(0.48 + t * 0.08);
          const deepAqua: RGB = [62, 174, 204];
          const paleCyan: RGB = [148, 234, 246];
          const mistWhite: RGB = [208, 248, 254];
          col =
            t < 0.55
              ? mixRgb(deepAqua, paleCyan, t / 0.55)
              : mixRgb(paleCyan, mistWhite, (t - 0.55) / 0.45);
          break;
        }

        case 'neptune': {
          // Neptune: vivid deep cobalt-azure jet storm bands, bright white methane cirrus & Great Dark Spot
          const turb = fbm3D(sx * 4.5, sy * 11.5, sz * 4.5, 4, 1019) - 0.5;
          const fineShear = fbm3D(sx * 11.0 + turb * 2.0, sy * 22.0, sz * 11.0, 3, 1061) - 0.5;
          const lat = sy + turb * 0.095 + fineShear * 0.025;
          const band = clamp01(
            0.5 +
              0.27 * Math.sin(lat * 15.0) +
              0.18 * Math.cos(lat * 26.0 + 0.6) +
              0.08 * Math.sin(lat * 44.0)
          );

          const deepCobalt: RGB = [19, 52, 158];
          const vividAzure: RGB = [50, 114, 244];
          const brightCerulean: RGB = [108, 178, 254];
          col =
            band < 0.54
              ? mixRgb(deepCobalt, vividAzure, band / 0.54)
              : mixRgb(vividAzure, brightCerulean, (band - 0.54) / 0.46);

          // Great Dark Spot vortex (~20°S) + bright icy companion scooter cloud
          const dTh = Math.atan2(Math.sin(theta - 2.4), Math.cos(theta - 2.4));
          const dLa = sy - -0.30;
          const vortexD = Math.hypot(dTh / 0.28, dLa / 0.12);
          if (vortexD < 1.32) {
            const mask = 1 - smoothstep(0.42, 1.12, vortexD);
            col = mixRgb(col, [11, 28, 98], mask * 0.84);
          }
          const compD = Math.hypot((dTh - 0.18) / 0.16, (dLa + 0.085) / 0.042);
          if (compD < 1.1) {
            col = mixRgb(col, [224, 244, 255], (1 - smoothstep(0.3, 1.05, compD)) * 0.78);
          }

          // Streaking high-altitude white methane cirrus clouds
          const cirrus = fbm3D(sx * 9.5 + turb * 3.0, sy * 28.0, sz * 9.5, 3, 1091);
          if (cirrus > 0.65) {
            col = mixRgb(col, [228, 245, 255], smoothstep(0.65, 0.81, cirrus) * 0.78);
          }

          bumpVal = clamp01(0.44 + band * 0.16 + (cirrus > 0.65 ? 0.15 : 0));
          break;
        }
      }

      const idx = (py * width + px) * 4;
      aData[idx] = Math.round(col[0]);
      aData[idx + 1] = Math.round(col[1]);
      aData[idx + 2] = Math.round(col[2]);
      aData[idx + 3] = 255;

      const bv = Math.round(bumpVal * 255);
      bData[idx] = bv;
      bData[idx + 1] = bv;
      bData[idx + 2] = bv;
      bData[idx + 3] = 255;

      if (rData) {
        const rv = Math.round(roughVal * 255);
        rData[idx] = rv;
        rData[idx + 1] = rv;
        rData[idx + 2] = rv;
        rData[idx + 3] = 255;
      }
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  if (roughCtx && roughImg) {
    roughCtx.putImageData(roughImg, 0, 0);
  }

  const bundle: PlanetTextureBundle = {
    albedo: albedoCanvas,
    bump: bumpCanvas,
    roughness: roughCanvas,
  };
  surfaceBundleCache.set(cacheKey, bundle);
  return bundle;
}

function getEarthCloudCanvas(): HTMLCanvasElement {
  if (earthCloudCanvasCache.canvas) return earthCloudCanvasCache.canvas;

  const width = TEX_WIDTH;
  const height = TEX_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;
  const { sinPhi, cosPhi, cosTheta, sinTheta } = ensureTrigLUT();

  for (let py = 0; py < height; py++) {
    const sp = sinPhi[py];
    const sy = cosPhi[py];
    for (let px = 0; px < width; px++) {
      const sx = sp * cosTheta[px];
      const sz = sp * sinTheta[px];

      const warp = fbm3D(sx * 2.5, sy * 2.5, sz * 2.5, 3, 1423) * 0.68;
      const clouds = fbm3D(sx * 4.8 + warp, sy * 5.8, sz * 4.8 - warp, 4, 1511);
      const wisps = noise3D(sx * 14.0 + warp * 2.0, sy * 14.0, sz * 14.0, 1597);
      const alpha = smoothstep(0.51, 0.77, clouds * 0.85 + wisps * 0.15) * 0.82;

      const idx = (py * width + px) * 4;
      data[idx] = 248;
      data[idx + 1] = 252;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  earthCloudCanvasCache.canvas = canvas;
  return canvas;
}

function getRingCanvas(planet: PlanetDef): HTMLCanvasElement {
  const key = `${planet.id}_ring_1024`;
  const cached = ringCanvasCache.get(key);
  if (cached) return cached;

  const width = 1024;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;
  const isUranus = planet.surfaceStyle === 'ice';

  for (let x = 0; x < width; x++) {
    const u = x / (width - 1); // 0 = inner edge, 1 = outer edge
    let r = 236;
    let g = 218;
    let b = 180;
    let a = 0;

    if (isUranus) {
      // Delicate icy cyan narrow concentric rings (6, 5, 4, alpha, beta, eta, gamma, delta, epsilon)
      const fine = 0.5 + 0.5 * Math.sin(u * 210.0);
      const band1 = Math.exp(-Math.pow((u - 0.24) * 24, 2)) * 0.30;
      const band2 = Math.exp(-Math.pow((u - 0.46) * 28, 2)) * 0.38;
      const band3 = Math.exp(-Math.pow((u - 0.64) * 32, 2)) * 0.34;
      const epsilon = Math.exp(-Math.pow((u - 0.85) * 28, 2)) * 0.72;
      const dust = smoothstep(0.05, 0.20, u) * smoothstep(0.98, 0.82, u) * 0.14 * fine;
      a = clamp01(band1 + band2 + band3 + epsilon + dust);
      r = lerp(112, 206, u);
      g = lerp(228, 250, u);
      b = 254;
    } else {
      // Saturn: translucent silky C-ring, dense multi-ringlet champagne B-ring,
      // crisp dark Cassini Division, luminous A-ring with Encke gap & whisper-thin F-ring!
      const ringlets =
        0.5 +
        0.21 * Math.sin(u * 260.0) +
        0.15 * Math.cos(u * 118.0) +
        0.09 * Math.sin(u * 520.0) +
        0.05 * Math.cos(u * 810.0);

      if (u < 0.175) {
        // Silky translucent C-ring (crepe ring)
        a = smoothstep(0.02, 0.12, u) * (0.20 + 0.14 * ringlets);
        r = 168;
        g = 154;
        b = 136;
      } else if (u < 0.605) {
        // Bright dense icy B-ring with silky radial brightness profile
        const bWave = 0.76 + 0.22 * ringlets + 0.08 * Math.sin((u - 0.175) * 14.0);
        a = clamp01(bWave * smoothstep(0.168, 0.215, u));
        r = lerp(222, 252, ringlets);
        g = lerp(200, 236, ringlets);
        b = lerp(156, 200, ringlets);
      } else if (u < 0.688) {
        // Crisp iconic Cassini Division (sharp dark gap with ultra-faint inner ringlets)
        const gapEdge =
          smoothstep(0.605, 0.618, u) * (1 - smoothstep(0.675, 0.688, u));
        const huygensTrace = Math.exp(-Math.pow((u - 0.622) * 140, 2)) * 0.18;
        a = clamp01(lerp(0.64, 0.025, gapEdge) + huygensTrace);
        r = 148;
        g = 138;
        b = 122;
      } else if (u < 0.945) {
        // Luminous silky A-ring with razor-crisp Encke Gap around u = 0.865
        const encke = Math.exp(-Math.pow((u - 0.865) * 95, 2));
        const keeler = Math.exp(-Math.pow((u - 0.932) * 180, 2));
        const outerFade = 1 - smoothstep(0.928, 0.945, u);
        a = clamp01((0.56 + 0.22 * ringlets) * outerFade * (1 - encke * 0.86) * (1 - keeler * 0.7));
        r = lerp(210, 238, ringlets);
        g = lerp(192, 220, ringlets);
        b = lerp(160, 190, ringlets);
      } else {
        // Delicate detached F-ring strand
        const fRing = Math.exp(-Math.pow((u - 0.976) * 110, 2)) * 0.36;
        a = fRing;
        r = 236;
        g = 224;
        b = 200;
      }
    }

    for (let y = 0; y < height; y++) {
      const idx = (y * width + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = Math.round(a * 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  ringCanvasCache.set(key, canvas);
  return canvas;
}

/**
 * Remaps RingGeometry UVs to pure radial coordinates (u = 0 at innerR, u = 1 at outerR).
 */
function createRadialRingGeometry(
  innerR: number,
  outerR: number,
  segments = 160
): THREE.RingGeometry {
  const geom = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = clamp01((r - innerR) / (outerR - innerR));
    uv.setXY(i, u, 0.5);
  }
  uv.needsUpdate = true;
  return geom;
}

function disposeSceneSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const item = obj as THREE.Mesh | THREE.Points | THREE.LineSegments;
    if ('geometry' in item && item.geometry) {
      item.geometry.dispose();
    }
    if ('material' in item && item.material) {
      const mats = Array.isArray(item.material) ? item.material : [item.material];
      for (const mat of mats) {
        const record = mat as unknown as Record<string, unknown>;
        for (const k of ['map', 'alphaMap', 'bumpMap', 'roughnessMap', 'emissiveMap']) {
          const tex = record[k];
          if (tex instanceof THREE.Texture) tex.dispose();
        }
        if (mat instanceof THREE.ShaderMaterial) {
          for (const uniform of Object.values(mat.uniforms)) {
            if (uniform && uniform.value instanceof THREE.Texture) {
              uniform.value.dispose();
            }
          }
        }
        mat.dispose();
      }
    }
  });
}

/**
 * Computes aspect-aware camera distance so the entire planet + atmosphere + ring system
 * (including Saturn's wide rings & Uranus's 98-deg vertical rings) always sits with generous
 * breathing margin inside the canvas and NEVER overlaps corner badges.
 */
function computeSafeCameraDistance(
  planet: PlanetDef,
  radius: number,
  fovDeg: number,
  aspect: number
): number {
  const halfTan = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const safeAspect = Math.max(0.65, aspect);

  if (!planet.hasRings) {
    // Keep sphere + atmosphere halo comfortably within ~66% of height & width
    const bound = radius * 1.18;
    const distV = bound / (0.64 * halfTan);
    const distH = bound / (0.68 * halfTan * safeAspect);
    return Math.max(distV, distH);
  }

  const isUranus = planet.surfaceStyle === 'ice';
  const outerR = radius * (isUranus ? 1.98 : 2.38);

  if (isUranus) {
    // Uranus tilts 97.8 deg -> rings span almost vertically! Ensure full vertical + horizontal clearance.
    const distV = outerR / (0.66 * halfTan);
    const distH = outerR / (0.72 * halfTan * safeAspect);
    return Math.max(distV, distH);
  }

  // Saturn: wide 2.38R rings tilted 26.7 deg -> keep wide ring tips well inside horizontal & vertical badges
  const verticalExtent = Math.max(radius * 1.24, outerR * 0.58);
  const distV = verticalExtent / (0.62 * halfTan);
  const distH = outerR / (0.74 * halfTan * safeAspect);
  return Math.max(distV, distH);
}

export const Planet3DCanvas: React.FC<Planet3DCanvasProps> = ({
  planet,
  locked = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const applyLockedVisualRef = useRef<((isLocked: boolean) => void) | null>(null);

  useEffect(() => {
    applyLockedVisualRef.current?.(locked);
  }, [locked]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const initW = Math.max(container.clientWidth, 1);
    const initH = Math.max(container.clientHeight, 1);
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const radius = 1.12 * Math.max(0.76, Math.min(1.18, planet.radiusScale));
    const fov = 36;
    const initAspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(fov, initAspect, 0.1, 120);
    camera.position.set(0, 0, computeSafeCameraDistance(planet, radius, fov, initAspect));
    camera.lookAt(0, 0, 0);

    const initLocked = lockedRef.current;
    // Lighting: single warm solar key + soft hemisphere fill + gentle grazing rim (no opposing dark crease)
    const sunDir = new THREE.Vector3(5.2, 2.5, 4.6).normalize();
    const sunLight = new THREE.DirectionalLight(
      initLocked ? 0x64748b : 0xfff9f0,
      initLocked ? 0.92 : 2.55
    );
    sunLight.position.copy(sunDir).multiplyScalar(14);
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(
      initLocked ? 0x334155 : 0x6076a8,
      initLocked ? 0x0f172a : 0x162244,
      initLocked ? 0.46 : 0.62
    );
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(
      initLocked ? 0x475569 : new THREE.Color(planet.atmosphereColor).getHex(),
      initLocked ? 0.14 : 0.16
    );
    rimLight.position.set(-4.2, 2.8, -5.0);
    scene.add(rimLight);

    // Subtle deep-space background stars
    const starRand = mulberry32(planet.order * 9137 + 17);
    const bgStarCount = 160;
    const bgPositions = new Float32Array(bgStarCount * 3);
    const bgSizes = new Float32Array(bgStarCount);
    const bgPhases = new Float32Array(bgStarCount);
    for (let i = 0; i < bgStarCount; i++) {
      const th = starRand() * Math.PI * 2;
      const ph = Math.acos(2 * starRand() - 1);
      const r = 22 + starRand() * 28;
      bgPositions[i * 3] = r * Math.sin(ph) * Math.cos(th);
      bgPositions[i * 3 + 1] = r * Math.cos(ph);
      bgPositions[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      bgSizes[i] = 1.4 + starRand() * 2.6;
      bgPhases[i] = starRand() * Math.PI * 2;
    }
    const bgGeom = new THREE.BufferGeometry();
    bgGeom.setAttribute('position', new THREE.BufferAttribute(bgPositions, 3));
    bgGeom.setAttribute('aSize', new THREE.BufferAttribute(bgSizes, 1));
    bgGeom.setAttribute('aPhase', new THREE.BufferAttribute(bgPhases, 1));
    const bgMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vAlpha = 0.24 + 0.48 * (0.5 + 0.5 * sin(uTime * 1.3 + aPhase));
          gl_PointSize = aSize * uPixelRatio * (24.0 / max(-mvPos.z, 8.0));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float g = exp(-d * d * 14.0);
          gl_FragColor = vec4(vec3(0.86, 0.93, 1.0), g * vAlpha);
        }
      `,
    });
    const bgStars = new THREE.Points(bgGeom, bgMat);
    scene.add(bgStars);

    // Interactive orbit pivot -> axial tilt group -> spin group
    const orbitGroup = new THREE.Group();
    if (planet.hasRings && planet.surfaceStyle !== 'ice') {
      orbitGroup.rotation.x = 0.28;
    } else {
      orbitGroup.rotation.x = 0.10;
    }
    scene.add(orbitGroup);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = THREE.MathUtils.degToRad(planet.axialTiltDeg);
    orbitGroup.add(tiltGroup);

    const spinGroup = new THREE.Group();
    tiltGroup.add(spinGroup);

    // 1. High-Detail 1024x512 Planet Sphere with micro-relief bumpMap & Earth ocean specular roughnessMap
    const texBundle = getPlanetTextureBundle(planet);
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const surfaceTex = new THREE.CanvasTexture(texBundle.albedo);
    surfaceTex.colorSpace = THREE.SRGBColorSpace;
    surfaceTex.wrapS = THREE.RepeatWrapping;
    surfaceTex.wrapT = THREE.ClampToEdgeWrapping;
    surfaceTex.anisotropy = maxAniso;
    surfaceTex.needsUpdate = true;

    const bumpTex = new THREE.CanvasTexture(texBundle.bump);
    bumpTex.colorSpace = THREE.NoColorSpace;
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.ClampToEdgeWrapping;
    bumpTex.anisotropy = maxAniso;
    bumpTex.needsUpdate = true;

    let roughTex: THREE.CanvasTexture | null = null;
    if (texBundle.roughness) {
      roughTex = new THREE.CanvasTexture(texBundle.roughness);
      roughTex.colorSpace = THREE.NoColorSpace;
      roughTex.wrapS = THREE.RepeatWrapping;
      roughTex.wrapT = THREE.ClampToEdgeWrapping;
      roughTex.anisotropy = maxAniso;
      roughTex.needsUpdate = true;
    }

    const bumpScale =
      planet.surfaceStyle === 'cratered'
        ? 0.042
        : planet.surfaceStyle === 'mars'
          ? 0.036
          : planet.surfaceStyle === 'earth'
            ? 0.024
            : 0.008;

    const planetGeom = new THREE.SphereGeometry(radius, 72, 54);
    const planetMat = new THREE.MeshStandardMaterial({
      map: surfaceTex,
      bumpMap: bumpTex,
      bumpScale: initLocked ? bumpScale * 0.65 : bumpScale,
      roughnessMap: roughTex ?? undefined,
      color: initLocked ? new THREE.Color('#2d374c') : new THREE.Color('#ffffff'),
      roughness: roughTex
        ? 1.0
        : planet.surfaceStyle === 'cratered'
          ? 0.90
          : planet.surfaceStyle === 'mars'
            ? 0.86
            : 0.78,
      metalness: planet.surfaceStyle === 'earth' && !initLocked ? 0.07 : 0.04,
    });
    const planetMesh = new THREE.Mesh(planetGeom, planetMat);
    spinGroup.add(planetMesh);

    // 1b. Earth swirling translucent 1024x512 cloud layer
    let cloudMesh: THREE.Mesh | null = null;
    let cloudMat: THREE.MeshStandardMaterial | null = null;
    if (planet.surfaceStyle === 'earth') {
      const cloudCanvas = getEarthCloudCanvas();
      const cloudTex = new THREE.CanvasTexture(cloudCanvas);
      cloudTex.colorSpace = THREE.SRGBColorSpace;
      cloudTex.wrapS = THREE.RepeatWrapping;
      cloudTex.anisotropy = maxAniso;
      cloudTex.needsUpdate = true;

      const cloudGeom = new THREE.SphereGeometry(radius * 1.016, 64, 48);
      cloudMat = new THREE.MeshStandardMaterial({
        map: cloudTex,
        transparent: true,
        opacity: initLocked ? 0.20 : 0.84,
        depthWrite: false,
        roughness: 0.94,
        color: initLocked ? new THREE.Color('#475569') : new THREE.Color('#ffffff'),
      });
      cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
      tiltGroup.add(cloudMesh);
    }

    // 2. Custom Fresnel Atmospheric Rim Glow Shell (BackSide outer halo + FrontSide scattering)
    const atmoColor = initLocked
      ? new THREE.Color('#64748b')
      : new THREE.Color(planet.atmosphereColor);

    const outerAtmoGeom = new THREE.SphereGeometry(radius * 1.18, 56, 42);
    const outerAtmoMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: atmoColor.clone() },
        uSunDir: { value: sunDir.clone() },
        uIntensity: { value: initLocked ? 0.42 : 0.95 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uSunDir;
        uniform float uIntensity;
        varying vec3 vNormalView;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          float rim = clamp(-dot(normalize(vNormalView), normalize(vViewDir)) * 1.68, 0.0, 1.0);
          float halo = pow(rim, 3.35);
          float daySide = 0.42 + 0.58 * smoothstep(-0.45, 0.65, dot(normalize(vNormalWorld), normalize(uSunDir)));
          gl_FragColor = vec4(uColor, halo * daySide * uIntensity);
        }
      `,
    });
    const outerAtmoMesh = new THREE.Mesh(outerAtmoGeom, outerAtmoMat);
    orbitGroup.add(outerAtmoMesh);

    const innerAtmoGeom = new THREE.SphereGeometry(radius * 1.013, 56, 42);
    const innerAtmoMat = new THREE.ShaderMaterial({
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: atmoColor.clone() },
        uSunDir: { value: sunDir.clone() },
        uIntensity: { value: initLocked ? 0.36 : 0.56 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uSunDir;
        uniform float uIntensity;
        varying vec3 vNormalView;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(dot(normalize(vNormalView), normalize(vViewDir)), 0.0), 3.3);
          float daySide = 0.32 + 0.68 * smoothstep(-0.3, 0.6, dot(normalize(vNormalWorld), normalize(uSunDir)));
          gl_FragColor = vec4(uColor, fresnel * daySide * uIntensity);
        }
      `,
    });
    const innerAtmoMesh = new THREE.Mesh(innerAtmoGeom, innerAtmoMat);
    orbitGroup.add(innerAtmoMesh);

    // 3. Silky Planetary Rings (Saturn & Uranus) with 1024px crisp Cassini division, ice phase sheen & planet shadow
    let ringMat: THREE.ShaderMaterial | null = null;
    if (planet.hasRings) {
      const innerR = radius * (planet.surfaceStyle === 'ice' ? 1.42 : 1.30);
      const outerR = radius * (planet.surfaceStyle === 'ice' ? 1.98 : 2.38);
      const ringGeom = createRadialRingGeometry(innerR, outerR, 160);
      const ringTex = new THREE.CanvasTexture(getRingCanvas(planet));
      ringTex.colorSpace = THREE.SRGBColorSpace;
      ringTex.anisotropy = maxAniso;
      ringTex.needsUpdate = true;

      ringMat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uMap: { value: ringTex },
          uSunDir: { value: sunDir.clone() },
          uPlanetRadius: { value: radius },
          uTint: { value: initLocked ? new THREE.Color('#475569') : new THREE.Color('#ffffff') },
          uOpacity: { value: initLocked ? 0.38 : 0.94 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPos.xyz;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform vec3 uSunDir;
          uniform float uPlanetRadius;
          uniform vec3 uTint;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vWorldPos;
          varying vec3 vViewDir;

          void main() {
            vec4 tex = texture2D(uMap, vUv);
            if (tex.a < 0.01) discard;

            // Cylindrical planet shadow cast onto rings behind sun direction
            vec3 sun = normalize(uSunDir);
            float proj = dot(vWorldPos, sun);
            float shadow = 1.0;
            if (proj < 0.0) {
              vec3 perp = vWorldPos - sun * proj;
              float distToAxis = length(perp);
              shadow = smoothstep(uPlanetRadius * 0.92, uPlanetRadius * 1.05, distToAxis);
              shadow = mix(0.20, 1.0, shadow);
            }

            // Silky ice-crystal back/forward light scattering shimmer across the ring plane
            float sunAngle = 0.5 + 0.5 * dot(normalize(vWorldPos), sun);
            float silkSheen = 0.88 + 0.22 * sunAngle;

            gl_FragColor = vec4(tex.rgb * uTint * shadow * silkSheen, tex.a * uOpacity);
          }
        `,
      });
      const ringMesh = new THREE.Mesh(ringGeom, ringMat);
      ringMesh.rotation.x = Math.PI / 2;
      tiltGroup.add(ringMesh);
    }

    // Pointer Drag Spin & Tilt (works in both unlocked & locked modes)
    const dom = renderer.domElement;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let dragVelY = 0;
    let dragVelX = 0;

    const onPointerDown = (e: PointerEvent) => {
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic pointer events
      }
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dragVelX = 0;
      dragVelY = 0;
      dom.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      const dY = dx * 0.009;
      const dX = dy * 0.007;
      orbitGroup.rotation.y += dY;
      orbitGroup.rotation.x = Math.max(-1.05, Math.min(1.05, orbitGroup.rotation.x + dX));
      dragVelY = dY;
      dragVelX = dX;
    };

    const onPointerUp = () => {
      isDragging = false;
      dom.style.cursor = 'grab';
    };

    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w <= 0 || h <= 0) continue;
        const curDpr = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(curDpr);
        renderer.setSize(w, h, false);
        const aspect = w / h;
        camera.aspect = aspect;
        camera.position.z = computeSafeCameraDistance(planet, radius, fov, aspect);
        camera.updateProjectionMatrix();
        bgMat.uniforms.uPixelRatio.value = curDpr;
      }
    });
    resizeObserver.observe(container);

    applyLockedVisualRef.current = (isLocked: boolean) => {
      sunLight.color.setHex(isLocked ? 0x64748b : 0xfff9f0);
      sunLight.intensity = isLocked ? 0.92 : 2.55;
      hemiLight.color.setHex(isLocked ? 0x334155 : 0x6076a8);
      hemiLight.groundColor.setHex(isLocked ? 0x0f172a : 0x162244);
      hemiLight.intensity = isLocked ? 0.46 : 0.62;
      rimLight.color.setHex(isLocked ? 0x475569 : new THREE.Color(planet.atmosphereColor).getHex());
      rimLight.intensity = isLocked ? 0.14 : 0.16;

      planetMat.bumpScale = isLocked ? bumpScale * 0.65 : bumpScale;
      planetMat.color.set(isLocked ? '#2d374c' : '#ffffff');
      planetMat.metalness = planet.surfaceStyle === 'earth' && !isLocked ? 0.07 : 0.04;
      planetMat.needsUpdate = true;

      if (cloudMat) {
        cloudMat.opacity = isLocked ? 0.20 : 0.84;
        cloudMat.color.set(isLocked ? '#475569' : '#ffffff');
      }
      const nextAtmo = isLocked ? new THREE.Color('#64748b') : new THREE.Color(planet.atmosphereColor);
      outerAtmoMat.uniforms.uColor.value.copy(nextAtmo);
      outerAtmoMat.uniforms.uIntensity.value = isLocked ? 0.42 : 0.95;
      innerAtmoMat.uniforms.uColor.value.copy(nextAtmo);
      innerAtmoMat.uniforms.uIntensity.value = isLocked ? 0.36 : 0.56;
      if (ringMat) {
        ringMat.uniforms.uTint.value.set(isLocked ? '#475569' : '#ffffff');
        ringMat.uniforms.uOpacity.value = isLocked ? 0.38 : 0.94;
      }
    };

    let rafId = 0;
    let prev = performance.now() * 0.001;
    let contextLost = false;

    const animate = () => {
      if (document.hidden || contextLost) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);
      const now = performance.now() * 0.001;
      const dt = Math.min(0.05, Math.max(0.001, now - prev));
      prev = now;

      bgMat.uniforms.uTime.value = now;

      // Continuous planetary axial rotation
      const spinRate = planet.rotationSpeed * (lockedRef.current ? 0.55 : 1.0);
      spinGroup.rotation.y += spinRate * dt;
      if (cloudMesh) {
        cloudMesh.rotation.y += spinRate * 1.24 * dt;
      }

      if (!isDragging) {
        orbitGroup.rotation.y += dragVelY;
        orbitGroup.rotation.x = Math.max(-1.05, Math.min(1.05, orbitGroup.rotation.x + dragVelX));
        const damp = Math.pow(0.07, dt);
        dragVelY *= damp;
        dragVelX *= damp;
      }

      bgStars.rotation.y = now * 0.012;
      renderer.render(scene, camera);
    };

    const resumeLoop = () => {
      if (!document.hidden && !contextLost && rafId === 0) {
        prev = performance.now() * 0.001;
        rafId = requestAnimationFrame(animate);
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        resumeLoop();
      }
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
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
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      applyLockedVisualRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);

      disposeSceneSubtree(scene);
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [planet]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none ${className}`}
      style={{ touchAction: 'none' }}
    >
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-xs">
          WebGL 暂不可用
        </div>
      )}

      {/* Subtle mysterious lock twilight haze overlay when locked */}
      {locked && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, rgba(15, 23, 42, 0.08) 28%, rgba(4, 7, 18, 0.48) 100%)',
          }}
        />
      )}
    </div>
  );
};

export default Planet3DCanvas;
