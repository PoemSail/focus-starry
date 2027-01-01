import { useLayoutEffect, useRef, useState } from 'react';

export interface StarTrailsCanvasProps {
  running: boolean;
  paused: boolean;
  progress: number;
  phase?: 'focus' | 'snooze' | 'break';
  theme?: 'aurora' | 'midnight';
  className?: string;
}

const TAU = Math.PI * 2;
const spectra = {
  focus: ['#90bcff', '#c0daff', '#e2f2ff', '#f8fbff', '#ffe0ad'],
  break: ['#59e5bc', '#82f8dc', '#b7f8ff', '#dbfff8', '#8ae4f3'],
  snooze: ['#ffa76b', '#ffc078', '#ffdda5', '#fff0cb', '#ffbf98'],
};

// Stratify the radii, with independent magnitudes and azimuths. Resize and
// phase changes must never move a star to a different orbit.
function makeStars() {
  let seed = 0x91a2bd53;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 260 }, (_, i) => {
    const t = (i + random()) / 260;
    return {
      orbit: t * (1.35 - 0.35 * t),
      angle: TAU * random(),
      magnitude: random() ** 2,
      exposure: 0.65 + 0.35 * random(),
      tint: Math.floor(random() * 5),
    };
  });
}

const stars = makeStars();

function centerCanvas(canvas: HTMLCanvasElement, diameter: number, dpr: number) {
  // Cap the diagonal texture at 64 MiB even on a high-DPI external display.
  const pixels = Math.min(4096, Math.ceil(diameter * dpr));
  if (canvas.width !== pixels || canvas.height !== pixels) {
    canvas.width = canvas.height = pixels;
  }
  canvas.style.width = canvas.style.height = `${diameter}px`;
  canvas.style.marginLeft = canvas.style.marginTop = `${-diameter / 2}px`;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const scale = pixels / diameter;
    ctx.setTransform(scale, 0, 0, scale, pixels / 2, pixels / 2);
    ctx.clearRect(-diameter / 2, -diameter / 2, diameter, diameter);
    ctx.globalCompositeOperation = 'lighter';
  }
  return ctx;
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, tint: string) {
  const bloom = ctx.createRadialGradient(x, y, 0, x, y, r);
  bloom.addColorStop(0, tint);
  bloom.addColorStop(0.18, tint + '72');
  bloom.addColorStop(0.44, tint + '20');
  bloom.addColorStop(1, tint + '00');
  ctx.fillStyle = bloom;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function drawTrails(
  ctx: CanvasRenderingContext2D, radius: number, scale: number, progress: number, colors: string[],
) {
  const elapsed = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  const sweep = 0.009 + elapsed * 2.72;
  const inner = Math.min(24 * scale, radius * 0.1);
  for (const { orbit, magnitude, exposure, angle, tint } of stars) {
    const r = inner + (radius - inner) * orbit;
    const start = angle - sweep * exposure;
    const color = colors[tint];
    const alpha = 0.28 + 0.56 * magnitude;
    const width = (0.63 + magnitude * 0.9) * scale;
    // Angular falloff tracks the circle exactly, even across the 0° seam.
    const fade = ctx.createConicGradient(start - 0.1, 0, 0);
    const stop = (t: number) => (0.1 + (angle - start) * t) / TAU;
    fade.addColorStop(stop(0), color + '00');
    fade.addColorStop(stop(0.28), color + '54');
    fade.addColorStop(stop(0.85), color + 'bc');
    fade.addColorStop(stop(1), color);
    ctx.strokeStyle = fade;
    ctx.beginPath();
    ctx.arc(0, 0, r, start, angle);
    if (magnitude > 0.5) {
      ctx.globalAlpha = alpha * 0.11;
      ctx.lineWidth = width * 3.4;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.stroke();

    const x = r * Math.cos(angle);
    const y = r * Math.sin(angle);
    glow(ctx, x, y, width * 5, color);
    ctx.globalAlpha = 0.68 + 0.32 * magnitude;
    ctx.fillStyle = '#f9fcff';
    ctx.beginPath();
    ctx.arc(x, y, width * 0.92, 0, TAU);
    ctx.fill();
  }
}

function drawPolaris(ctx: CanvasRenderingContext2D, scale: number, tint: string) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.globalAlpha = 0.48;
  glow(ctx, 0, 0, 60, tint);
  ctx.globalAlpha = 0.9;
  glow(ctx, 0, 0, 15, tint);
  ctx.fillStyle = '#fffdf6';
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.quadraticCurveTo(0.8, -0.8, 12, 0);
  ctx.quadraticCurveTo(0.8, 0.8, 0, 15);
  ctx.quadraticCurveTo(-0.8, 0.8, -12, 0);
  ctx.quadraticCurveTo(-0.8, -0.8, 0, -15);
  ctx.fill();
  ctx.restore();
}

export function StarTrailsCanvas({
  running, paused, progress, phase = 'focus', theme = 'aurora', className = '',
}: StarTrailsCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLCanvasElement>(null);
  const pole = useRef<HTMLCanvasElement>(null);
  const animations = useRef<Animation[]>([]);
  const [size, setSize] = useState({ diameter: 0, scale: 1, dpr: 1 });

  useLayoutEffect(() => {
    const root = host.current!;
    function measure() {
      const { clientWidth: w, clientHeight: h } = root;
      if (!w || !h) return;
      const diameter = Math.ceil(Math.hypot(w, h));
      const scale = Math.max(0.75, Math.min(1.45, Math.sqrt(Math.min(w, h) / 800)));
      const dpr = window.devicePixelRatio || 1;
      setSize(s => s.diameter === diameter && s.scale === scale && s.dpr === dpr
        ? s : { diameter, scale, dpr });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useLayoutEffect(() => {
    if (!size.diameter) return;
    const ctx = centerCanvas(field.current!, size.diameter, size.dpr);
    if (ctx) drawTrails(ctx, size.diameter / 2, size.scale, progress, spectra[phase]);
  }, [size, phase, progress]);

  useLayoutEffect(() => {
    if (!size.diameter) return;
    const ctx = centerCanvas(pole.current!, 120 * size.scale, size.dpr);
    if (ctx) drawPolaris(ctx, size.scale, spectra[phase][1]);
  }, [size, phase]);

  // Cache the exposure in a diagonal-sized plate. The compositor rotates it
  // without repainting 260 gradients every frame or skipping corners.
  useLayoutEffect(() => {
    const spin = field.current!.animate(
      [{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }],
      { duration: 540_000, iterations: Infinity },
    );
    const pulse = pole.current!.animate(
      [{ transform: 'scale(.94)', opacity: 0.81 }, { transform: 'scale(1.06)', opacity: 1 }],
      { duration: 3200, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' },
    );
    animations.current = [spin, pulse];
    return () => {
      spin.cancel();
      pulse.cancel();
    };
  }, []);

  useLayoutEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    function sync() {
      for (const animation of animations.current) {
        if (running && !paused && !reduced.matches && !document.hidden) animation.play();
        else animation.pause();
      }
    }
    sync();
    reduced.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      reduced.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [running, paused]);

  const tint = spectra[phase][0];
  const midnight = theme === 'midnight';
  return (
    <div
      ref={host}
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}
      style={{
        background: `radial-gradient(ellipse at 50% 50%, transparent 38%, #01041677 100%),
          radial-gradient(ellipse at 26% 84%, ${tint}${midnight ? '15' : '29'}, transparent 61%),
          radial-gradient(ellipse at 76% 16%, ${midnight ? '#30458138' : '#5753ae50'}, transparent 57%),
          ${midnight ? '#040816' : '#091534'}`,
      }}
    >
      <canvas ref={field} className="absolute left-1/2 top-1/2 max-w-none" />
      <canvas ref={pole} className="absolute left-1/2 top-1/2 max-w-none" />
    </div>
  );
}

export default StarTrailsCanvas;
