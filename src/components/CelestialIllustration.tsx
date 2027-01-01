import { useId, useState } from 'react';
import { SPECTRAL_COLORS, type ConstellationDef } from '@shared/astronomy';
import { CONSTELLATION_ART } from '@shared/constellationArt';

export interface CelestialIllustrationProps {
  constellation: ConstellationDef;
  litNodeIndices: number[];
  showArt?: boolean;
  interactive?: boolean;
  hoveredNodeIdx?: number | null;
  onHoverNode?: (idx: number | null) => void;
  onSelectNode?: (idx: number) => void;
  sizeClassName?: string;
  compact?: boolean;
}

type Point = [number, number];

// Caption centres in the negative space of each engraving, in catalogue order.
// Each position reserves two lines so the Bayer code never displaces a neighbour.
const captions: Record<string, Point[]> = {
  orion:       [[27,45], [166,23], [15,113], [115,143], [225,74], [22,145], [204,141]],
  ursa_major:  [[173,24], [223,106], [111,155], [119,17], [69,26], [22,39], [3,98]],
  cassiopeia:  [[18,62], [29,132], [78,14], [204,143], [222,70]],
  cygnus:      [[155,16], [150,117], [78,162], [12,98], [224,84], [204,122]],
  lyra:        [[81,13], [157,14], [20,73], [45,148], [196,151], [218,85]],
  scorpius:    [[182,17], [229,91], [165,137], [137,166], [87,174], [36,166], [4,99]],
  leo:         [[4,81], [96,12], [28,14], [8,113], [149,28], [144,164], [222,126]],
  pegasus:     [[81,161], [104,12], [174,167], [219,58], [0,114], [24,30]],
  gemini:      [[46,16], [191,17], [7,92], [231,106], [27,150], [186,166]],
  aquila:      [[165,14], [78,14], [211,113], [22,105], [54,135], [45,165]],
  sagittarius: [[23,161], [224,93], [63,21], [101,73], [218,143], [34,70]],
  auriga:      [[44,14], [189,43], [222,122], [143,164], [9,96]],
};

const DIAMOND = 'M0 -1 Q.11 -.13 .84 0 Q.11 .13 0 1 Q-.11 .13 -.84 0 Q-.11 -.13 0 -1Z';

export function CelestialIllustration({
  constellation, litNodeIndices, showArt = true, interactive = false,
  hoveredNodeIdx, onHoverNode, onSelectNode, sizeClassName = 'w-full h-auto', compact = false,
}: CelestialIllustrationProps) {
  const id = useId();
  const [localHover, setLocalHover] = useState<number | null>(null);
  const hovered = interactive ? (hoveredNodeIdx === undefined ? localHover : hoveredNodeIdx) : null;
  const art = CONSTELLATION_ART[constellation.id];
  const labels = interactive ? captions[constellation.id] : undefined;
  if (!art) return null;
  const lit = new Set(litNodeIndices);
  const hover = (idx: number | null) => {
    setLocalHover(idx);
    onHoverNode?.(idx);
  };
  const { starPoints } = art;
  const ink = showArt && (
    <g id={`${id}-plate`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={art.silhouettePaths.join(' ')} strokeWidth={1.35} />
      <path d={art.anatomyPaths.join(' ')} strokeWidth={0.85} opacity={0.88} />
      {!compact && <path d={art.engravingPaths.join(' ')} strokeWidth={0.55} opacity={0.72} />}
      <path d={art.accentPaths.join(' ')} strokeWidth={1.05} />
    </g>
  );

  return (
    <svg viewBox={interactive ? '-24 -12 288 204' : art.viewBox}
      className={`block select-none ${sizeClassName}`} role={interactive ? 'group' : 'img'}
      aria-label={`${constellation.name} · 已点亮 ${starPoints.filter((_, i) => lit.has(i)).length}/${starPoints.length}`}>
      <defs>
        {ink}
        {showArt && (
          <>
            <linearGradient id={`${id}-silver`} x2="0.28" y2="1">
              <stop stopColor="#fff5dd" />
              <stop offset="0.46" stopColor="#d4e7ff" />
              <stop offset="1" stopColor="#9ec3f1" />
            </linearGradient>
            <radialGradient id={`${id}-light`}>
              <stop stopColor="white" />
              <stop offset=".36" stopColor="white" stopOpacity=".8" />
              <stop offset="1" stopColor="white" stopOpacity="0" />
            </radialGradient>
            <mask id={`${id}-exposure`} maskUnits="userSpaceOnUse" x="0" y="0" width="240" height="180">
              {starPoints.map(([x, y], i) => lit.has(i) &&
                <circle key={i} cx={x} cy={y} r="44" fill={`url(#${id}-light)`} />)}
            </mask>
          </>
        )}
        {constellation.nodes.map((node, i) => (
          <radialGradient key={i} id={`${id}-aura-${i}`}>
            <stop stopColor="#fff" stopOpacity=".94" />
            <stop offset=".14" stopColor={SPECTRAL_COLORS[node.spectral]} stopOpacity=".76" />
            <stop offset=".42" stopColor={constellation.accentColor} stopOpacity=".28" />
            <stop offset="1" stopColor={constellation.accentColor} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>

      {/* Soft light falls on the paper. The two ink impressions stay perfectly sharp. */}
      {showArt && (
        <g pointerEvents="none">
          {starPoints.map(([x, y], i) => lit.has(i) &&
            <circle key={i} cx={x} cy={y} r={35} fill={`url(#${id}-aura-${i})`} opacity=".42" />)}
          <use href={`#${id}-plate`} stroke={`url(#${id}-silver)`} opacity={compact ? 0.8 : 0.68} />
          {lit.size > 0 && <use href={`#${id}-plate`} stroke="#fff8e5" mask={`url(#${id}-exposure)`} />}
        </g>
      )}

      <g pointerEvents="none">
        {constellation.edges.map(([a, b]) => {
          const [x1, y1] = starPoints[a], [x2, y2] = starPoints[b];
          const complete = lit.has(a) && lit.has(b);
          const active = a === hovered || b === hovered;
          return <line key={`${a}-${b}`} x1={x1} y1={y1} x2={x2} y2={y2}
            stroke={complete || active ? '#fffbe5' : '#c9deff'} strokeWidth={showArt ? 0.82 : 1.12}
            strokeDasharray={complete ? undefined : '2 3'}
            opacity={active ? 1 : complete ? 0.74 : showArt ? 0.28 : 0.55} />;
        })}
      </g>

      {labels && (
        <g pointerEvents="none" strokeWidth=".64">
          {labels.map(([cx, cy], i) => {
            const [x, y] = starPoints[i];
            const dx = x - cx, dy = y - cy;
            const len = Math.hypot(dx, dy);
            const inset = Math.min(.76, 19 / Math.abs(dx), 12 / Math.abs(dy));
            return <line key={i} x1={x - 7 * dx / len} y1={y - 7 * dy / len}
              x2={cx + dx * inset} y2={cy + dy * inset}
              stroke={hovered === i ? '#fff0c8' : '#c7ddff'} opacity={hovered === i ? .95 : .45} />;
          })}
        </g>
      )}

      {starPoints.map(([x, y], i) => {
        const node = constellation.nodes[i];
        const tint = SPECTRAL_COLORS[node.spectral];
        const earned = lit.has(i), hot = hovered === i;
        const radius = hot ? 7.7 : earned ? (compact ? 6 : 5.45) : (showArt ? 2.85 : 3.8);
        const label = labels?.[i];
        return (
          <g key={i} className={interactive ? 'cursor-pointer' : undefined}
            role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? `${node.name} ${node.bayer} · ${earned ? '已点亮' : '未点亮'}` : undefined}
            onPointerEnter={interactive ? () => hover(i) : undefined}
            onPointerLeave={interactive ? () => hover(null) : undefined}
            onFocus={interactive ? () => hover(i) : undefined}
            onBlur={interactive ? () => hover(null) : undefined}
            onClick={interactive ? () => onSelectNode?.(i) : undefined}
            onKeyDown={interactive ? e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!e.repeat) onSelectNode?.(i);
              }
            } : undefined}>
            <g transform={`translate(${x} ${y})`}>
              {interactive && <circle r="7.5" fill="transparent" />}
              {(earned || hot) && <circle r={hot ? 17 : 12} fill={`url(#${id}-aura-${i})`} pointerEvents="none" />}
              {hot && <circle r="8.6" fill="none" stroke={tint} strokeWidth=".55" />}
              <path d={DIAMOND} transform={`scale(${radius})`} fill={earned || hot ? '#fff' : tint}
                stroke={earned || hot ? tint : '#173059'} strokeWidth={0.65 / radius} opacity={earned || hot ? 1 : 0.84} />
            </g>
            {label && (
              <g textAnchor="middle" fontWeight={hot || earned ? 600 : 400} paintOrder="stroke"
                stroke="#0a1a3e" strokeOpacity=".84" strokeWidth="2.2" strokeLinejoin="round">
                <rect x={label[0] - 21} y={label[1] - 11} width="42" height="22" fill="transparent" stroke="none" />
                <text x={label[0]} y={label[1] + (hot ? -1 : 3.4)} fontSize="10.6"
                  fill={hot || earned ? 'white' : '#d6e6ff'}>{node.name}</text>
                {hot && <text x={label[0]} y={label[1] + 9.3} fontSize="9.1" fill={tint}>{node.bayer}</text>}
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default CelestialIllustration;
