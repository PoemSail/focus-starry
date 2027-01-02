import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Sparkles, X, Clock, Compass } from 'lucide-react';
import type { StarRecord } from '@shared/types';
import { CONSTELLATIONS, getGemVariantDef } from '@shared/astronomy';

export interface GemStarModalProps {
  star: StarRecord | null;
  onClose: () => void;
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

function deriveStarSerial(star: StarRecord): string {
  let h = 2166136261;
  for (let i = 0; i < star.id.length; i++) {
    h ^= star.id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const num = (Math.abs(h) % 9000) + 1000;
  return `NO.${num}`;
}

/**
 * Builds a watertight 48-facet double-terminated star crystal (non-indexed for razor-sharp flat facet normals).
 */
function createGemCrystalGeometry(scaleY = 1.32, radius = 0.96): THREE.BufferGeometry {
  const sides = 8;
  const topApex = new THREE.Vector3(0, scaleY, 0);
  const botApex = new THREE.Vector3(0, -scaleY, 0);

  const upperRing: THREE.Vector3[] = [];
  const girdleRing: THREE.Vector3[] = [];
  const lowerRing: THREE.Vector3[] = [];

  for (let i = 0; i < sides; i++) {
    const a1 = (i / sides) * Math.PI * 2;
    const a2 = ((i + 0.5) / sides) * Math.PI * 2;
    upperRing.push(
      new THREE.Vector3(Math.cos(a1) * radius * 0.68, scaleY * 0.48, Math.sin(a1) * radius * 0.68)
    );
    girdleRing.push(new THREE.Vector3(Math.cos(a2) * radius, 0, Math.sin(a2) * radius));
    lowerRing.push(
      new THREE.Vector3(Math.cos(a1) * radius * 0.68, -scaleY * 0.48, Math.sin(a1) * radius * 0.68)
    );
  }

  const positions: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const prev = (i - 1 + sides) % sides;

    // Upper crown facets
    pushTri(topApex, upperRing[next], upperRing[i]);
    // Upper-to-girdle bezel facets
    pushTri(upperRing[i], upperRing[next], girdleRing[i]);
    pushTri(upperRing[i], girdleRing[i], girdleRing[prev]);
    // Girdle-to-lower pavilion facets
    pushTri(lowerRing[next], lowerRing[i], girdleRing[i]);
    pushTri(girdleRing[i], lowerRing[i], girdleRing[prev]);
    // Lower pavilion apex facets
    pushTri(botApex, lowerRing[i], lowerRing[next]);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.computeVertexNormals();
  return geom;
}

function createGodRayTexture(coreHex: string, glowHex: string, facetHex: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    ctx.clearRect(0, 0, size, size);

    const radial = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.48);
    radial.addColorStop(0, `${facetHex}bb`);
    radial.addColorStop(0.2, `${coreHex}6e`);
    radial.addColorStop(0.48, `${glowHex}28`);
    radial.addColorStop(0.78, `${glowHex}09`);
    radial.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(cx, cy);
    const rayCount = 16;
    for (let i = 0; i < rayCount; i++) {
      const angle = (i / rayCount) * Math.PI * 2;
      const major = i % 4 === 0;
      const length = size * (major ? 0.49 : i % 2 === 0 ? 0.36 : 0.25);
      const width = major ? 15 : 8.5;

      ctx.save();
      ctx.rotate(angle);
      const g = ctx.createLinearGradient(0, 0, length, 0);
      g.addColorStop(0, major ? `${facetHex}70` : `${coreHex}3c`);
      g.addColorStop(0.36, `${coreHex}1e`);
      g.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -width * 0.24);
      ctx.lineTo(length, 0);
      ctx.lineTo(0, width * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function disposeSceneSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const item = obj as THREE.Mesh | THREE.Points | THREE.LineSegments | THREE.Sprite;
    if ('geometry' in item && item.geometry) {
      item.geometry.dispose();
    }
    if ('material' in item && item.material) {
      const mats = Array.isArray(item.material) ? item.material : [item.material];
      for (const mat of mats) {
        const record = mat as unknown as Record<string, unknown>;
        for (const k of ['map', 'alphaMap']) {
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

function formatBirthTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}年${pad(d.getMonth() + 1)}月${pad(d.getDate())}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const GemStarModal: React.FC<GemStarModalProps> = ({ star, onClose }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const variant = useMemo(() => (star ? getGemVariantDef(star.gemVariant) : null), [star]);
  const starSerial = useMemo(() => (star ? deriveStarSerial(star) : ''), [star]);

  const constellationMeta = useMemo(() => {
    if (!star) return null;
    const c = CONSTELLATIONS.find((item) => item.id === star.constellationId);
    if (c && star.constellationNodeIndex >= 0 && star.constellationNodeIndex < c.nodes.length) {
      const node = c.nodes[star.constellationNodeIndex];
      return {
        title: `${c.name} · ${node.name}`,
        bayer: node.bayer,
        season: c.season,
      };
    }
    return {
      title: '深空星域',
      bayer: `${star.spectralClass} 型恒星`,
      season: '无垠深空',
    };
  }, [star]);

  // Escape key closes modal
  useEffect(() => {
    if (!star) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [star, onClose]);

  // Build interactive 3D Optical Gem Crystal scene
  useEffect(() => {
    if (!star || !variant) return;
    const container = mountRef.current;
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

    // Carefully framed camera + lifted crystal vertical anchor (y = 0.36, camera y = -0.34)
    // guarantees generous clearance above the bottom HUD card AND below top chrome at all viewports!
    const CRYSTAL_BASE_Y = 0.36;
    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 120);
    camera.position.set(0, -0.34, 7.25);
    camera.lookAt(0, -0.34, 0);

    const coreColor = new THREE.Color(variant.coreColor);
    const glowColor = new THREE.Color(variant.glowColor);
    const facetColor = new THREE.Color(variant.facetColor);
    const isOpal = variant.id === 'opal';

    // 1. Optical Bokeh Stardust + Distant 4-Point Sparkle Field
    const rand = mulberry32(42091);
    const bgCount = 260;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    const bgPhase = new Float32Array(bgCount);
    const bgIsBokeh = new Float32Array(bgCount);

    const bokehPalette = [
      facetColor.clone().lerp(new THREE.Color('#ffffff'), 0.45),
      coreColor.clone(),
      new THREE.Color('#93c5fd'),
      new THREE.Color('#5eead4'),
      new THREE.Color('#fda4c4'),
    ];

    for (let i = 0; i < bgCount; i++) {
      const isBokeh = i < 46;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const r = isBokeh ? 14 + rand() * 14 : 22 + rand() * 28;
      bgPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      bgPos[i * 3 + 1] = r * Math.cos(phi);
      bgPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = bokehPalette[Math.floor(rand() * bokehPalette.length)];
      bgCol[i * 3] = c.r;
      bgCol[i * 3 + 1] = c.g;
      bgCol[i * 3 + 2] = c.b;

      bgIsBokeh[i] = isBokeh ? 1.0 : 0.0;
      bgSize[i] = isBokeh ? 16.0 + rand() * 24.0 : 2.2 + rand() * 4.4;
      bgPhase[i] = rand() * Math.PI * 2;
    }

    const bgGeom = new THREE.BufferGeometry();
    bgGeom.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
    bgGeom.setAttribute('aColor', new THREE.BufferAttribute(bgCol, 3));
    bgGeom.setAttribute('aSize', new THREE.BufferAttribute(bgSize, 1));
    bgGeom.setAttribute('aPhase', new THREE.BufferAttribute(bgPhase, 1));
    bgGeom.setAttribute('aIsBokeh', new THREE.BufferAttribute(bgIsBokeh, 1));

    const bgMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aIsBokeh;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vIsBokeh;
        void main() {
          vec3 pos = position;
          pos.y += sin(uTime * 0.45 + aPhase) * (aIsBokeh > 0.5 ? 0.42 : 0.08);
          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          vColor = aColor;
          vIsBokeh = aIsBokeh;
          float twinkle = 0.55 + 0.45 * sin(uTime * (aIsBokeh > 0.5 ? 0.9 : 1.7) + aPhase);
          vAlpha = (aIsBokeh > 0.5 ? 0.22 : 0.72) * twinkle;
          gl_PointSize = clamp(aSize * uPixelRatio * (26.0 / max(-mvPos.z, 6.0)), 2.0, 96.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vIsBokeh;
        void main() {
          vec2 p = gl_PointCoord - vec2(0.5);
          float d = length(p) * 2.0;
          if (d > 1.0) discard;

          if (vIsBokeh > 0.5) {
            // Soft optical lens bokeh circle with subtle luminous rim
            float disk = smoothstep(1.0, 0.74, d);
            float rim = exp(-pow((d - 0.80) * 9.0, 2.0)) * 0.45;
            float fill = (disk * 0.42 + rim) * vAlpha;
            gl_FragColor = vec4(mix(vColor, vec3(1.0), rim * 0.35), fill);
            return;
          }

          float core = exp(-d * d * 24.0);
          float crossStar = (exp(-abs(p.y) * (18.0 + 34.0 * abs(p.x))) * exp(-abs(p.x) * 4.5)
                           + exp(-abs(p.x) * (18.0 + 34.0 * abs(p.y))) * exp(-abs(p.y) * 4.5)) * 0.48;
          gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.65), (core + crossStar) * vAlpha);
        }
      `,
    });
    const bgStars = new THREE.Points(bgGeom, bgMat);
    scene.add(bgStars);

    // 2. Volumetric God-Ray Halo Sprite behind crystal
    const haloTex = createGodRayTexture(variant.coreColor, variant.glowColor, variant.facetColor);
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      transparent: true,
      opacity: 0.74,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.position.set(0, CRYSTAL_BASE_Y, -1.6);
    haloSprite.scale.set(5.4, 5.4, 1);
    scene.add(haloSprite);

    // 3. Multi-layered Interactive 48-Facet Optical Gem Crystal Group
    const gemPivot = new THREE.Group();
    gemPivot.position.set(0, CRYSTAL_BASE_Y, 0);
    scene.add(gemPivot);

    // 3a. Inner Radiant Plasma Core
    const innerGeom = new THREE.IcosahedronGeometry(0.47, 1);
    const innerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCoreColor: { value: coreColor },
        uGlowColor: { value: glowColor },
        uFacetColor: { value: facetColor },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCoreColor;
        uniform vec3 uGlowColor;
        uniform vec3 uFacetColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(vViewPos);
          float ndotv = max(dot(N, V), 0.0);
          float pulse = 0.88 + 0.12 * sin(uTime * 2.4);
          vec3 col = mix(uGlowColor, uCoreColor, pow(ndotv, 0.65));
          col = mix(col, mix(uFacetColor, vec3(1.0), 0.72), pow(ndotv, 2.2));
          gl_FragColor = vec4(col * 1.42 * pulse, 0.90);
        }
      `,
    });
    const innerCore = new THREE.Mesh(innerGeom, innerMat);
    innerCore.scale.set(0.84, 1.24, 0.84);
    gemPivot.add(innerCore);

    // 3b. Outer Sculpted 48-Facet Double-Terminated Crystal with Strong RGB Optical Dispersion
    const crystalGeom = createGemCrystalGeometry(1.32, 0.96);

    const backCrystalMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: {
        uTime: { value: 0 },
        uCoreColor: { value: coreColor },
        uGlowColor: { value: glowColor },
        uFacetColor: { value: facetColor },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCoreColor;
        uniform vec3 uGlowColor;
        uniform vec3 uFacetColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vLocalPos;

        vec3 spectrum(float t) {
          return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
        }

        void main() {
          vec3 N = normalize(-vNormal);
          vec3 V = normalize(vViewPos);
          vec3 L1 = normalize(vec3(-0.62, 0.72, 0.52));
          vec3 L2 = normalize(vec3(0.74, -0.42, 0.45));
          float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
          float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 30.0);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 1.7);

          // Internal chromatic caustic fire
          vec3 fire = spectrum(dot(N, V) * 1.4 + vLocalPos.y * 0.45 + uTime * 0.16);
          vec3 col = mix(uGlowColor * 0.68, uCoreColor, 0.5 + 0.5 * vLocalPos.y * 0.6);
          col = mix(col, fire, fresnel * 0.36);
          col += mix(uFacetColor, vec3(1.0), 0.55) * (spec1 * 1.05 + spec2 * 0.65);
          col += uCoreColor * fresnel * 0.48;
          gl_FragColor = vec4(col, 0.46);
        }
      `,
    });
    const backCrystal = new THREE.Mesh(crystalGeom, backCrystalMat);
    gemPivot.add(backCrystal);

    const frontCrystalMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uCoreColor: { value: coreColor },
        uGlowColor: { value: glowColor },
        uFacetColor: { value: facetColor },
        uDispersion: { value: isOpal ? 0.78 : 0.48 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCoreColor;
        uniform vec3 uGlowColor;
        uniform vec3 uFacetColor;
        uniform float uDispersion;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;

        vec3 spectralPrism(float t) {
          return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
        }

        // Virtual twilight-aurora + luxury studio environment lobe for chromatic refraction
        float sampleEnvLight(vec3 dir) {
          float keyA = pow(max(dot(dir, normalize(vec3(0.66, 0.82, 0.54))), 0.0), 18.0) * 1.45;
          float keyB = pow(max(dot(dir, normalize(vec3(-0.78, 0.34, 0.56))), 0.0), 14.0) * 1.15;
          float keyC = pow(max(dot(dir, normalize(vec3(0.18, -0.76, 0.62))), 0.0), 12.0) * 0.85;
          float skyBand = 0.25 + 0.35 * smoothstep(-0.3, 0.7, dir.y);
          return keyA + keyB + keyC + skyBand;
        }

        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(vViewPos);
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = pow(1.0 - ndotv, 2.2);

          // True Cauchy-style RGB chromatic optical dispersion across distinct IOR wavelengths
          vec3 refrR = refract(-V, N, 1.0 / 1.46);
          vec3 refrG = refract(-V, N, 1.0 / 1.56);
          vec3 refrB = refract(-V, N, 1.0 / 1.68);
          vec3 refl  = reflect(-V, N);

          vec3 dispersedEnv = vec3(
            sampleEnvLight(length(refrR) > 0.01 ? refrR : refl),
            sampleEnvLight(length(refrG) > 0.01 ? refrG : refl),
            sampleEnvLight(length(refrB) > 0.01 ? refrB : refl)
          );

          // 4-point luxury jewelry studio lights for razor-sharp facet sparkles
          vec3 L1 = normalize(vec3(0.72, 0.86, 0.64));
          vec3 L2 = normalize(vec3(-0.84, 0.22, 0.58));
          vec3 L3 = normalize(vec3(0.14, 0.96, -0.52));
          vec3 L4 = normalize(vec3(0.45, -0.68, 0.68));

          float diff1 = max(dot(N, L1), 0.0);
          float diff2 = max(dot(N, L2), 0.0);

          float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 130.0);
          float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 68.0);
          float spec3 = pow(max(dot(N, normalize(L3 + V)), 0.0), 86.0);
          float spec4 = pow(max(dot(N, normalize(L4 + V)), 0.0), 54.0);

          // Prismatic spectral fire dancing across flat facets as the crystal rotates
          float facetSig = dot(N, vec3(0.42, 0.71, 0.36)) + dot(refl, vec3(0.5, 0.2, 0.8)) * 0.45;
          vec3 rainbow = spectralPrism(fresnel * 1.55 + facetSig * 0.55 + uTime * 0.14);

          vec3 base = mix(uGlowColor * 0.68, uCoreColor, 0.42 + diff1 * 0.58);
          base += uCoreColor * diff2 * 0.26;
          base += dispersedEnv * mix(uCoreColor, vec3(1.0), 0.45) * 0.38;
          base = mix(base, rainbow * 1.15, fresnel * uDispersion);

          // Razor-sharp diamond facet glints + prismatic caustic flash
          float glintFlash = spec1 * 2.1 + spec3 * 1.05 + spec2 * 0.82 + spec4 * 0.55;
          vec3 highlights =
            mix(uFacetColor, vec3(1.0), 0.82) * glintFlash +
            rainbow * pow(max(dot(N, normalize(L1 + V)), 0.0), 36.0) * 0.65 * uDispersion +
            mix(uCoreColor, uFacetColor, 0.62) * fresnel * 1.18;

          vec3 finalCol = base * 0.80 + highlights;
          float alpha = clamp(0.30 + fresnel * 0.64 + glintFlash * 0.55, 0.28, 0.98);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });
    const frontCrystal = new THREE.Mesh(crystalGeom, frontCrystalMat);
    gemPivot.add(frontCrystal);

    // 3c. Crisp Hairline Glowing Facet Edges
    const edgesGeom = new THREE.EdgesGeometry(crystalGeom, 8);
    const edgesMat = new THREE.LineBasicMaterial({
      color: facetColor.clone().lerp(new THREE.Color('#ffffff'), 0.58),
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const facetLines = new THREE.LineSegments(edgesGeom, edgesMat);
    gemPivot.add(facetLines);

    // 3d. Luminous 4-Point Optical Diffraction Star Glint (✦) Orbiting the Crystal Apex
    const apexGlintGeom = new THREE.PlaneGeometry(1.45, 1.45);
    const apexGlintMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCoreColor: { value: coreColor },
        uFacetColor: { value: facetColor },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCoreColor;
        uniform vec3 uFacetColor;
        varying vec2 vUv;

        void main() {
          vec2 p = vUv - vec2(0.5);
          float d = length(p) * 2.0;
          if (d > 1.0) discard;

          float pulse = 0.72 + 0.28 * sin(uTime * 3.4);
          float a = uTime * 0.45;
          float c = cos(a);
          float s = sin(a);
          vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

          float core = exp(-d * d * 48.0);
          float astroid = pow(abs(rp.x) + 0.0001, 0.58) + pow(abs(rp.y) + 0.0001, 0.58);
          float diamond = exp(-pow(astroid, 2.3) * 16.0);

          // Chromatic RGB-shifted 4-point diffraction needles
          float rRay = exp(-abs(rp.y) * (15.0 + 48.0 * abs(rp.x))) * exp(-abs(rp.x - 0.025) * 3.2)
                     + exp(-abs(rp.x) * (15.0 + 48.0 * abs(rp.y))) * exp(-abs(rp.y - 0.025) * 3.2);
          float gRay = exp(-abs(rp.y) * (16.0 + 50.0 * abs(rp.x))) * exp(-abs(rp.x) * 3.2)
                     + exp(-abs(rp.x) * (16.0 + 50.0 * abs(rp.y))) * exp(-abs(rp.y) * 3.2);
          float bRay = exp(-abs(rp.y) * (15.0 + 48.0 * abs(rp.x))) * exp(-abs(rp.x + 0.025) * 3.2)
                     + exp(-abs(rp.x) * (15.0 + 48.0 * abs(rp.y))) * exp(-abs(rp.y + 0.025) * 3.2);
          vec3 rays = vec3(rRay, gRay, bRay) * 0.92;

          float halo = exp(-d * d * 6.5) * 0.34;
          vec3 col = uCoreColor * halo
                   + mix(uFacetColor, vec3(1.0), 0.55) * rays
                   + vec3(1.0) * (core * 1.4 + diamond * 0.95);
          float alpha = clamp((core + diamond + gRay * 0.85 + halo) * pulse, 0.0, 1.0);
          gl_FragColor = vec4(col * pulse, alpha);
        }
      `,
    });
    const apexGlintMesh = new THREE.Mesh(apexGlintGeom, apexGlintMat);
    scene.add(apexGlintMesh);

    // 4. Orbiting Golden & Crystalline Dust Ring (240 fine additive particles)
    const DUST_COUNT = 240;
    const dustRand = mulberry32(77319);
    const dustPos = new Float32Array(DUST_COUNT * 3);
    const dustCol = new Float32Array(DUST_COUNT * 3);
    const dustSize = new Float32Array(DUST_COUNT);
    const dustPhase = new Float32Array(DUST_COUNT);
    const dustOrbitAngle = new Float32Array(DUST_COUNT);
    const dustOrbitRadius = new Float32Array(DUST_COUNT);
    const dustOrbitSpeed = new Float32Array(DUST_COUNT);
    const dustOrbitY = new Float32Array(DUST_COUNT);

    const goldTone = new THREE.Color('#fde68a');
    for (let i = 0; i < DUST_COUNT; i++) {
      const angle = dustRand() * Math.PI * 2;
      const r = 1.42 + dustRand() * 0.98;
      const yOffset = (dustRand() - 0.5) * 0.4;
      dustOrbitAngle[i] = angle;
      dustOrbitRadius[i] = r;
      dustOrbitSpeed[i] = (0.14 + dustRand() * 0.24) * (i % 5 === 0 ? -0.6 : 1);
      dustOrbitY[i] = yOffset;

      dustPos[i * 3] = Math.cos(angle) * r;
      dustPos[i * 3 + 1] = yOffset;
      dustPos[i * 3 + 2] = Math.sin(angle) * r;

      const c = i % 3 === 0 ? goldTone : i % 3 === 1 ? facetColor : coreColor;
      dustCol[i * 3] = c.r;
      dustCol[i * 3 + 1] = c.g;
      dustCol[i * 3 + 2] = c.b;

      dustSize[i] = 2.2 + dustRand() * 4.8;
      dustPhase[i] = dustRand() * Math.PI * 2;
    }

    const dustGeom = new THREE.BufferGeometry();
    const dustPosAttr = new THREE.BufferAttribute(dustPos, 3);
    dustGeom.setAttribute('position', dustPosAttr);
    dustGeom.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));
    dustGeom.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
    dustGeom.setAttribute('aPhase', new THREE.BufferAttribute(dustPhase, 1));

    const dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vColor = aColor;
          vAlpha = 0.48 + 0.52 * (0.5 + 0.5 * sin(uTime * 2.8 + aPhase));
          gl_PointSize = aSize * uPixelRatio * (11.5 / max(-mvPos.z, 2.0));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 14.0);
          float halo = exp(-d * d * 3.8) * 0.45;
          gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.58), (core + halo) * vAlpha);
        }
      `,
    });

    const dustRingGroup = new THREE.Group();
    dustRingGroup.position.set(0, CRYSTAL_BASE_Y, 0);
    dustRingGroup.rotation.z = 0.34;
    dustRingGroup.rotation.x = 0.24;
    const dustPoints = new THREE.Points(dustGeom, dustMat);
    dustRingGroup.add(dustPoints);
    scene.add(dustRingGroup);

    // Interactive horizontal/vertical drag rotation with silky inertia
    const dom = renderer.domElement;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let rotY = 0.45;
    let rotX = 0.16;
    let velY = 0;
    let velX = 0;

    const onPointerDown = (e: PointerEvent) => {
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic pointer events
      }
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      velX = 0;
      velY = 0;
      dom.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      const dRotY = dx * 0.0085;
      const dRotX = dy * 0.0085;
      rotY += dRotY;
      rotX = Math.max(-1.2, Math.min(1.2, rotX + dRotX));
      velY = dRotY;
      velX = dRotX;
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
        camera.aspect = w / h;
        // Adapt camera distance smoothly on very compact viewports so bottom HUD never overlaps crystal
        camera.position.z = h < 680 ? 7.9 : 7.25;
        camera.updateProjectionMatrix();
        bgMat.uniforms.uPixelRatio.value = curDpr;
        dustMat.uniforms.uPixelRatio.value = curDpr;
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let prev = performance.now() * 0.001;
    let contextLost = false;
    const apexLocal = new THREE.Vector3();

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
      innerMat.uniforms.uTime.value = now;
      backCrystalMat.uniforms.uTime.value = now;
      frontCrystalMat.uniforms.uTime.value = now;
      apexGlintMat.uniforms.uTime.value = now;
      dustMat.uniforms.uTime.value = now;

      if (!isDragging) {
        rotY += velY + 0.32 * dt;
        rotX = Math.max(-1.2, Math.min(1.2, rotX + velX));
        const damp = Math.pow(0.08, dt);
        velY *= damp;
        velX *= damp;
      }

      const floatY = Math.sin(now * 1.45) * 0.065;
      gemPivot.position.y = CRYSTAL_BASE_Y + floatY;
      gemPivot.rotation.y = rotY;
      gemPivot.rotation.x = rotX;
      innerCore.rotation.y = -now * 0.45;
      innerCore.rotation.z = now * 0.22;

      // Orbit the luminous 4-point diffraction star glint around the crystal's upper crown apex
      const glintOrbit = now * 0.85;
      apexLocal.set(
        Math.cos(glintOrbit) * 0.36,
        1.22 + Math.sin(now * 1.7) * 0.08,
        Math.sin(glintOrbit) * 0.36 + 0.22
      );
      apexLocal.applyEuler(gemPivot.rotation).add(gemPivot.position);
      apexGlintMesh.position.copy(apexLocal);
      apexGlintMesh.quaternion.copy(camera.quaternion);
      const glintScale = 0.88 + 0.22 * Math.sin(now * 2.8);
      apexGlintMesh.scale.setScalar(glintScale);

      // Subtle halo breathing & rotation
      const haloScale = 5.3 + Math.sin(now * 1.6) * 0.34;
      haloSprite.position.y = CRYSTAL_BASE_Y + floatY;
      haloSprite.scale.set(haloScale, haloScale, 1);
      haloMat.rotation = now * 0.08;
      haloMat.opacity = 0.68 + 0.12 * Math.sin(now * 1.9);

      // Swirl orbiting crystalline dust ring
      dustRingGroup.position.y = CRYSTAL_BASE_Y + floatY * 0.65;
      dustRingGroup.rotation.y = rotY * 0.22;
      for (let i = 0; i < DUST_COUNT; i++) {
        const a = dustOrbitAngle[i] + now * dustOrbitSpeed[i];
        const r = dustOrbitRadius[i] + Math.sin(now * 1.1 + dustPhase[i]) * 0.05;
        dustPosAttr.setXYZ(
          i,
          Math.cos(a) * r,
          dustOrbitY[i] + Math.sin(a * 2.0 + now * 0.9) * 0.07,
          Math.sin(a) * r
        );
      }
      dustPosAttr.needsUpdate = true;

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
  }, [star, variant]);

  if (!star || !variant) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden select-none"
      style={{
        background: `
          radial-gradient(ellipse 64% 48% at 50% 34%, ${variant.glowColor}42 0%, transparent 64%),
          radial-gradient(ellipse 52% 40% at 24% 78%, rgba(94, 234, 212, 0.16) 0%, transparent 62%),
          radial-gradient(ellipse 50% 38% at 78% 72%, rgba(253, 164, 196, 0.18) 0%, transparent 64%),
          linear-gradient(180deg, rgba(16, 36, 98, 0.94) 0%, rgba(24, 48, 122, 0.92) 48%, rgba(12, 24, 68, 0.96) 100%)
        `,
        backdropFilter: 'blur(20px) saturate(150%)',
        WebkitBackdropFilter: 'blur(20px) saturate(150%)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`宝石星赏析 ${variant.name}`}
    >
      {/* Full-bleed 3D Gem Canvas */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full"
        style={{ touchAction: 'none' }}
      />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center text-white/80 text-sm">
          当前环境暂不支持 WebGL 3D 宝石星渲染
        </div>
      )}

      {/* Minimal Top Liquid-Glass HUD */}
      <div className="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-5 sm:pt-6 pointer-events-none">
        <div className="liquid-pill rounded-full px-3.5 py-1.5 inline-flex items-center gap-2 pointer-events-auto">
          <Sparkles className="w-3.5 h-3.5" style={{ color: variant.facetColor }} />
          <span className="text-[11px] tracking-[0.18em] uppercase text-white/95 font-medium">
            宝石星全屏赏析
          </span>
          <span className="w-px h-3 bg-white/25" />
          <span className="text-[10px] font-mono tracking-wider text-white/75">{starSerial}</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="liquid-pill pointer-events-auto group inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-white/90 hover:text-white hover:bg-white/20 transition-all cursor-pointer"
          aria-label="关闭宝石星赏析"
        >
          <span className="hidden sm:inline text-[10px] font-mono tracking-wider text-white/65 group-hover:text-white/90">
            ESC
          </span>
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Refined Compact Bottom Liquid-Glass Showcase Card (zero overlap with 3D crystal apex/tip) */}
      <div className="relative z-10 px-4 sm:px-8 pb-5 sm:pb-7 flex flex-col items-center pointer-events-none">
        <div className="mb-2 text-[11px] tracking-[0.18em] text-white/65">
          拖动屏幕 · 360° 旋转赏析星晶折射切面
        </div>

        <div className="liquid-glass pointer-events-auto w-full max-w-xl rounded-3xl px-5 sm:px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor: variant.coreColor,
                  boxShadow: `0 0 14px ${variant.coreColor}`,
                }}
              />
              <h2 className="font-editorial text-lg sm:text-xl font-semibold tracking-wide text-white drop-shadow-sm">
                {variant.name}
              </h2>
              <span className="text-[11px] tracking-[0.16em] uppercase text-white/65 font-light">
                {variant.enName}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="rounded-full px-2.5 py-0.5 text-[10px] font-mono tracking-wider text-white/90 bg-white/14 border border-white/28">
                ✦ {starSerial}
              </span>
              {star.durationMinutes ? (
                <span
                  className="rounded-full px-2.5 py-0.5 text-[10px] font-mono border"
                  style={{
                    color: '#ffffff',
                    borderColor: `${variant.facetColor}66`,
                    backgroundColor: `${variant.glowColor}3a`,
                  }}
                >
                  专注 {star.durationMinutes} 分钟
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-2 text-sm font-medium text-white/95">{star.label}</div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/75">
            {constellationMeta && (
              <span className="inline-flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-cyan-200/85" />
                <span>
                  {constellationMeta.title} ·{' '}
                  <span className="font-mono text-white/90">{constellationMeta.bayer}</span>
                </span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Clock className="w-3.5 h-3.5 text-cyan-200/85" />
              <span>{formatBirthTimestamp(star.createdAt)}</span>
            </span>
          </div>

          <div className="mt-3 pt-3 border-t border-white/18 space-y-1">
            <p className="font-editorial text-[13px] sm:text-sm leading-relaxed text-white/95">
              “{star.poeticNote}”
            </p>
            <p className="text-xs leading-relaxed text-white/70">{variant.caption}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GemStarModal;
