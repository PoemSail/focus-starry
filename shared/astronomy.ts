import type { GemVariant, SpectralClass, StarRecord, StarSource, Vec3, DevicePlatform } from './types';

export interface ConstellationNodeDef {
  name: string;
  bayer: string;
  offset: [number, number, number]; // local coords relative to constellation center
  spectral: SpectralClass;
  magnitude: number;
}

export interface ConstellationDef {
  id: string;
  name: string;
  enName: string;
  season: string;
  lore: string;
  astronomyNote: string;
  center: [number, number, number]; // sky dome center (radius ~42)
  accentColor: string;
  nodes: ConstellationNodeDef[];
  edges: [number, number][];
}

export interface PlanetDef {
  id: string;
  name: string;
  enName: string;
  order: number;
  tagline: string;
  description: string;
  diameterKm: string;
  distanceAU: string;
  orbitalPeriod: string;
  surfaceTemp: string;
  moons: number;
  unlockStars: number;
  unlockFocusMinutes: number;
  radiusScale: number;
  primaryColor: string;
  secondaryColor: string;
  atmosphereColor: string;
  hasRings?: boolean;
  ringColor?: string;
  axialTiltDeg: number;
  rotationSpeed: number;
  surfaceStyle: 'cratered' | 'cloudy' | 'earth' | 'mars' | 'banded' | 'saturn' | 'ice' | 'neptune';
}

export interface GemVariantDef {
  id: GemVariant;
  name: string;
  enName: string;
  coreColor: string;
  glowColor: string;
  facetColor: string;
  caption: string;
}

export const SPECTRAL_COLORS: Record<SpectralClass, string> = {
  O: '#9bb8ff',
  B: '#b8d0ff',
  A: '#eef4ff',
  F: '#fff9eb',
  G: '#ffe8b6',
  K: '#ffc98b',
  M: '#ff9f7f',
};

export const GEM_VARIANTS: GemVariantDef[] = [
  {
    id: 'sapphire',
    name: '蓝海星晶',
    enName: 'Celestial Sapphire',
    coreColor: '#60a5fa',
    glowColor: '#2563eb',
    facetColor: '#dbeafe',
    caption: '如深海般澄澈的克制，在喧嚣信息流中守住一块静谧蓝域。',
  },
  {
    id: 'amethyst',
    name: '紫罗星晶',
    enName: 'Nebula Amethyst',
    coreColor: '#c084fc',
    glowColor: '#7c3aed',
    facetColor: '#f3e8ff',
    caption: '将散落的注意力折叠进暮色星云，折射出沉静的思考光芒。',
  },
  {
    id: 'emerald',
    name: '翠微星晶',
    enName: 'Aurora Emerald',
    coreColor: '#34d399',
    glowColor: '#059669',
    facetColor: '#d1fae5',
    caption: '像高纬度的极光，短暂、克制，却足以照亮一整夜的前行。',
  },
  {
    id: 'rose_quartz',
    name: '绯霞星晶',
    enName: 'Rose Nebula Quartz',
    coreColor: '#fb7185',
    glowColor: '#e11d48',
    facetColor: '#ffe4e6',
    caption: '温柔地对惯性说不，把时间留给真正珍视的人与事。',
  },
  {
    id: 'citrine',
    name: '琥珀星晶',
    enName: 'Solar Citrine',
    coreColor: '#fbbf24',
    glowColor: '#d97706',
    facetColor: '#fef3c7',
    caption: '把一整段心流凝固成金色琥珀，这是时间赠予自律者的勋章。',
  },
  {
    id: 'opal',
    name: '虹霓星晶',
    enName: 'Prismatic Opal',
    coreColor: '#67e8f9',
    glowColor: '#818cf8',
    facetColor: '#f8fafc',
    caption: '极罕见的星际折射体，映出你无数次主动放下后的自由底色。',
  },
];

export const POETIC_NOTES = [
  '你从信息流中抽身的那一秒，宇宙多了一处微光。',
  '克制不是失去，而是把时间重新握回自己手里。',
  '安静下来的时刻，星星才开始清晰可见。',
  '每一次温柔的停顿，都在重塑注意力的引力场。',
  '世界很吵，但你为自己留出了这一束光。',
  '那些没有滑向无底洞的几分钟，汇聚成了今夜的星河。',
  '真正重要的事，往往藏在放下屏幕之后。',
  '时间从不偏袒谁，但它会记住每一次清醒的选择。',
];

export const CONSTELLATIONS: ConstellationDef[] = [
  {
    id: 'orion',
    name: '猎户座',
    enName: 'Orion',
    season: '冬季星空',
    lore: '夜空中最易辨认的守护者。三颗等距排开的腰带星，像三次清醒的深呼吸，帮你稳住节奏。',
    astronomyNote: '包含红超巨星参宿四（Betelgeuse）与蓝超巨星参宿七（Rigel），以及著名的猎户座大星云 M42。',
    center: [0, 6, -38],
    accentColor: '#7dd3fc',
    nodes: [
      { name: '参宿四', bayer: 'α Ori', offset: [-5.4, 7.2, 0.8], spectral: 'M', magnitude: 1.55 },
      { name: '参宿五', bayer: 'γ Ori', offset: [4.8, 6.4, -0.5], spectral: 'B', magnitude: 1.35 },
      { name: '参宿一', bayer: 'ζ Ori', offset: [-2.1, 0.3, 0.4], spectral: 'O', magnitude: 1.3 },
      { name: '参宿二', bayer: 'ε Ori', offset: [0.0, 0.7, 0.0], spectral: 'B', magnitude: 1.35 },
      { name: '参宿三', bayer: 'δ Ori', offset: [2.1, 1.1, -0.3], spectral: 'O', magnitude: 1.25 },
      { name: '参宿六', bayer: 'κ Ori', offset: [-4.5, -6.8, 0.6], spectral: 'B', magnitude: 1.25 },
      { name: '参宿七', bayer: 'β Ori', offset: [5.3, -7.2, -0.7], spectral: 'B', magnitude: 1.65 },
    ],
    edges: [[0, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [5, 6]],
  },
  {
    id: 'ursa_major',
    name: '大熊座 · 北斗',
    enName: 'Ursa Major',
    season: '春季星空',
    lore: '北斗七星是漫漫长夜里永不迷航的坐标。当你感到注意力飘散时，它始终指向北极星的方向。',
    astronomyNote: '天枢、天璇、天玑、天权组成斗魁，玉衡、开阳、摇光组成斗柄，连接天璇与天枢五倍延伸即指向北极星。',
    center: [-26, 16, -24],
    accentColor: '#93c5fd',
    nodes: [
      { name: '天枢', bayer: 'α UMa', offset: [6.2, 3.8, 0.4], spectral: 'K', magnitude: 1.45 },
      { name: '天璇', bayer: 'β UMa', offset: [5.8, -0.4, 0.7], spectral: 'A', magnitude: 1.3 },
      { name: '天玑', bayer: 'γ UMa', offset: [1.3, -1.2, 0.2], spectral: 'A', magnitude: 1.25 },
      { name: '天权', bayer: 'δ UMa', offset: [0.4, 2.3, -0.2], spectral: 'A', magnitude: 1.15 },
      { name: '玉衡', bayer: 'ε UMa', offset: [-3.4, 3.2, -0.6], spectral: 'A', magnitude: 1.5 },
      { name: '开阳', bayer: 'ζ UMa', offset: [-6.4, 4.4, -0.8], spectral: 'A', magnitude: 1.35 },
      { name: '摇光', bayer: 'η UMa', offset: [-9.8, 2.5, -1.1], spectral: 'B', magnitude: 1.45 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]],
  },
  {
    id: 'cassiopeia',
    name: '仙后座',
    enName: 'Cassiopeia',
    season: '秋季星空',
    lore: '宛如夜空中的璀璨 W 冠冕。每一次选择离开无意义的滑动，都在为自己的王冠镶嵌一颗宝石。',
    astronomyNote: '位于银河主干道上的拱极星座，北半球高纬度地区终年可见，与北斗七星遥隔北极星相望。',
    center: [26, 17, -23],
    accentColor: '#c4b5fd',
    nodes: [
      { name: '王良一', bayer: 'β Cas', offset: [-7.2, 2.8, 0.5], spectral: 'F', magnitude: 1.35 },
      { name: '王良四', bayer: 'α Cas', offset: [-3.4, -2.4, 0.2], spectral: 'K', magnitude: 1.45 },
      { name: '策星', bayer: 'γ Cas', offset: [0.2, 1.5, -0.3], spectral: 'B', magnitude: 1.5 },
      { name: '阁道三', bayer: 'δ Cas', offset: [3.9, -2.8, -0.4], spectral: 'A', magnitude: 1.3 },
      { name: '阁道二', bayer: 'ε Cas', offset: [7.5, 2.2, -0.8], spectral: 'B', magnitude: 1.2 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4]],
  },
  {
    id: 'cygnus',
    name: '天鹅座',
    enName: 'Cygnus',
    season: '夏季星空',
    lore: '沿着银河振翅高飞的“北十字”。专注的心流像展开双翼的长途滑翔，安静、舒展而辽阔。',
    astronomyNote: '主星天津四（Deneb）是夏季大三角之一，也是夜空中最遥远的一等星之一（距地球约 2600 光年）。',
    center: [31, 4, 14],
    accentColor: '#67e8f9',
    nodes: [
      { name: '天津四', bayer: 'α Cyg', offset: [0.0, 7.6, 0.0], spectral: 'A', magnitude: 1.6 },
      { name: '天津一', bayer: 'γ Cyg', offset: [0.0, 1.4, 0.5], spectral: 'F', magnitude: 1.4 },
      { name: '辇道增七', bayer: 'β Cyg', offset: [0.2, -7.2, 0.8], spectral: 'K', magnitude: 1.35 },
      { name: '天津二', bayer: 'δ Cyg', offset: [-6.6, 1.8, -0.4], spectral: 'B', magnitude: 1.25 },
      { name: '天津九', bayer: 'ε Cyg', offset: [6.4, 0.6, -0.5], spectral: 'K', magnitude: 1.3 },
      { name: '天津五', bayer: 'ζ Cyg', offset: [9.8, -2.4, -0.9], spectral: 'G', magnitude: 1.15 },
    ],
    edges: [[0, 1], [1, 2], [3, 1], [1, 4], [4, 5]],
  },
  {
    id: 'lyra',
    name: '天琴座',
    enName: 'Lyra',
    season: '夏季星空',
    lore: '织女星如蓝白色琴音划过夜幕。极小的星座却有最耀眼的主星——专注贵精不贵杂。',
    astronomyNote: '主星织女星（Vega）距地球仅约 25 光年，是天文学界定义零等星标尺的基准星之一。',
    center: [12, 24, 18],
    accentColor: '#a5f3fc',
    nodes: [
      { name: '织女一', bayer: 'α Lyr', offset: [-2.8, 5.2, 0.3], spectral: 'A', magnitude: 1.75 },
      { name: '织女二', bayer: 'ε Lyr', offset: [1.2, 4.4, -0.2], spectral: 'A', magnitude: 1.15 },
      { name: '织女三', bayer: 'ζ Lyr', offset: [-0.2, 1.6, 0.2], spectral: 'A', magnitude: 1.2 },
      { name: '渐台二', bayer: 'β Lyr', offset: [-2.6, -3.4, 0.5], spectral: 'B', magnitude: 1.3 },
      { name: '渐台三', bayer: 'γ Lyr', offset: [2.4, -4.1, -0.3], spectral: 'B', magnitude: 1.3 },
      { name: '渐台一', bayer: 'δ Lyr', offset: [3.2, 0.4, -0.4], spectral: 'M', magnitude: 1.15 },
    ],
    edges: [[0, 1], [0, 2], [1, 2], [2, 3], [3, 4], [4, 5], [5, 2]],
  },
  {
    id: 'scorpius',
    name: '天蝎座',
    enName: 'Scorpius',
    season: '夏季星空',
    lore: '火红的心宿二如暗夜炭火，勾勒出蜿蜒凌厉的弧线。自律有时需要一点坚决果断的锋芒。',
    astronomyNote: '心宿二（Antares）是一颗直径约太阳 700 倍的红超巨星，也是古代中国“七月流火”所指的“大火”。',
    center: [-30, -8, 16],
    accentColor: '#fda4af',
    nodes: [
      { name: '房宿四', bayer: 'β Sco', offset: [5.4, 6.2, -0.4], spectral: 'B', magnitude: 1.3 },
      { name: '房宿三', bayer: 'δ Sco', offset: [4.2, 3.0, 0.2], spectral: 'B', magnitude: 1.35 },
      { name: '心宿二', bayer: 'α Sco', offset: [1.4, 1.6, 0.7], spectral: 'M', magnitude: 1.65 },
      { name: '尾宿二', bayer: 'ε Sco', offset: [-1.4, -2.5, 0.4], spectral: 'K', magnitude: 1.3 },
      { name: '尾宿五', bayer: 'θ Sco', offset: [-3.8, -6.4, -0.2], spectral: 'F', magnitude: 1.4 },
      { name: '尾宿七', bayer: 'κ Sco', offset: [-6.6, -5.8, -0.5], spectral: 'B', magnitude: 1.25 },
      { name: '尾宿八', bayer: 'λ Sco', offset: [-7.4, -2.8, -0.7], spectral: 'B', magnitude: 1.45 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]],
  },
  {
    id: 'leo',
    name: '狮子座',
    enName: 'Leo',
    season: '春季星空',
    lore: '镰刀般的狮首昂向天穹，轩辕十四沉稳耀眼。真正的掌控感，来自主动选择何时开启、何时停下。',
    astronomyNote: '主星轩辕十四（Regulus）位于黄道正上方，自转极快，呈明显的扁椭球形。',
    center: [-29, 7, -10],
    accentColor: '#fcd34d',
    nodes: [
      { name: '轩辕十二', bayer: 'γ Leo', offset: [-3.2, 4.6, 0.3], spectral: 'K', magnitude: 1.4 },
      { name: '轩辕十一', bayer: 'ζ Leo', offset: [-4.6, 6.8, -0.2], spectral: 'F', magnitude: 1.2 },
      { name: '轩辕十', bayer: 'μ Leo', offset: [-6.8, 7.6, -0.5], spectral: 'K', magnitude: 1.15 },
      { name: '轩辕十四', bayer: 'α Leo', offset: [-1.8, -0.8, 0.6], spectral: 'B', magnitude: 1.6 },
      { name: '西上相', bayer: 'δ Leo', offset: [4.2, 2.8, 0.1], spectral: 'A', magnitude: 1.3 },
      { name: '西次相', bayer: 'θ Leo', offset: [3.6, -1.2, 0.3], spectral: 'A', magnitude: 1.2 },
      { name: '五帝座一', bayer: 'β Leo', offset: [8.4, -0.4, -0.5], spectral: 'A', magnitude: 1.45 },
    ],
    edges: [[2, 1], [1, 0], [0, 3], [0, 4], [3, 5], [4, 5], [4, 6], [5, 6]],
  },
  {
    id: 'pegasus',
    name: '飞马座',
    enName: 'Pegasus',
    season: '秋季星空',
    lore: '秋季四边形划出一方澄明画框。把冗杂的窗口收拢成一个清澈的任务，思绪才能策马奔腾。',
    astronomyNote: '秋季四边形由室宿一、室宿二、壁宿一与仙女座的壁宿二构成，内部星点稀少，是极佳的视力测试区。',
    center: [16, -6, 33],
    accentColor: '#a5b4fc',
    nodes: [
      { name: '室宿一', bayer: 'α Peg', offset: [-4.4, -4.0, 0.4], spectral: 'B', magnitude: 1.35 },
      { name: '室宿二', bayer: 'β Peg', offset: [-4.6, 4.4, 0.1], spectral: 'M', magnitude: 1.4 },
      { name: '壁宿一', bayer: 'γ Peg', offset: [4.4, -3.6, -0.3], spectral: 'B', magnitude: 1.3 },
      { name: '壁宿二', bayer: 'α And', offset: [4.6, 4.8, -0.5], spectral: 'B', magnitude: 1.45 },
      { name: '危宿三', bayer: 'ε Peg', offset: [-10.2, -1.2, 0.8], spectral: 'K', magnitude: 1.4 },
      { name: '离宫四', bayer: 'η Peg', offset: [-7.8, 7.6, -0.2], spectral: 'G', magnitude: 1.2 },
    ],
    edges: [[0, 1], [1, 3], [3, 2], [2, 0], [0, 4], [1, 5]],
  },
  {
    id: 'gemini',
    name: '双子座',
    enName: 'Gemini',
    season: '冬季星空',
    lore: '北河二与北河三并肩闪烁——理性与直觉不必对抗，温柔的提醒让它们重新站到同一边。',
    astronomyNote: '北河二（Castor）实际上是由六颗恒星组成的壮观聚星系统，而北河三（Pollux）已确认拥有系外行星。',
    center: [18, 12, -31],
    accentColor: '#fde68a',
    nodes: [
      { name: '北河二', bayer: 'α Gem', offset: [-2.8, 7.0, 0.2], spectral: 'A', magnitude: 1.5 },
      { name: '北河三', bayer: 'β Gem', offset: [2.6, 6.2, -0.2], spectral: 'K', magnitude: 1.6 },
      { name: '井宿五', bayer: 'ε Gem', offset: [-4.6, 1.2, 0.5], spectral: 'G', magnitude: 1.25 },
      { name: '井宿七', bayer: 'ζ Gem', offset: [1.6, 0.2, 0.2], spectral: 'F', magnitude: 1.2 },
      { name: '井宿一', bayer: 'μ Gem', offset: [-5.4, -5.6, 0.7], spectral: 'M', magnitude: 1.3 },
      { name: '井宿三', bayer: 'γ Gem', offset: [0.6, -6.2, 0.4], spectral: 'A', magnitude: 1.45 },
    ],
    edges: [[0, 1], [0, 2], [2, 4], [1, 3], [3, 5], [4, 5]],
  },
  {
    id: 'aquila',
    name: '天鹰座',
    enName: 'Aquila',
    season: '夏季星空',
    lore: '河鼓二（牛郎星）在银河彼岸与织女星遥遥相望。跨越浮躁的距离，需要一次次耐心的积累。',
    astronomyNote: '主星牛郎星（Altair）距地球约 16.7 光年，与织女星、天津四组成著名的“夏季大三角”。',
    center: [-2, 6, 39],
    accentColor: '#bae6fd',
    nodes: [
      { name: '河鼓二', bayer: 'α Aql', offset: [0.0, 2.2, 0.4], spectral: 'A', magnitude: 1.65 },
      { name: '河鼓三', bayer: 'γ Aql', offset: [-2.2, 4.4, 0.2], spectral: 'K', magnitude: 1.3 },
      { name: '河鼓一', bayer: 'β Aql', offset: [2.0, -0.4, 0.5], spectral: 'G', magnitude: 1.2 },
      { name: '天市左垣六', bayer: 'ζ Aql', offset: [-6.4, 3.2, -0.3], spectral: 'A', magnitude: 1.25 },
      { name: '右旗三', bayer: 'δ Aql', offset: [-1.4, -3.6, 0.1], spectral: 'F', magnitude: 1.2 },
      { name: '天弁七', bayer: 'λ Aql', offset: [-4.6, -7.8, -0.4], spectral: 'B', magnitude: 1.25 },
    ],
    edges: [[1, 0], [0, 2], [3, 0], [0, 4], [4, 5]],
  },
  {
    id: 'sagittarius',
    name: '人马座 · 南斗',
    enName: 'Sagittarius',
    season: '夏季星空',
    lore: '银河系中心所在的璀璨星域。当你把注意力投向长远目标，便能看见最厚重的星云光带。',
    astronomyNote: '银河系中心超大质量黑洞 Sgr A* 就在人马座方向，这里的星团与发射星云密度全天最高。',
    center: [-18, -14, 32],
    accentColor: '#fbcfe8',
    nodes: [
      { name: '箕宿三', bayer: 'ε Sgr', offset: [-4.8, -4.6, 0.4], spectral: 'B', magnitude: 1.45 },
      { name: '斗宿四', bayer: 'σ Sgr', offset: [3.2, 1.4, -0.2], spectral: 'B', magnitude: 1.4 },
      { name: '斗宿二', bayer: 'λ Sgr', offset: [-1.2, 4.8, 0.1], spectral: 'K', magnitude: 1.3 },
      { name: '斗宿三', bayer: 'φ Sgr', offset: [0.4, 0.6, 0.3], spectral: 'B', magnitude: 1.25 },
      { name: '斗宿六', bayer: 'ζ Sgr', offset: [4.6, -3.4, -0.4], spectral: 'A', magnitude: 1.3 },
      { name: '箕宿二', bayer: 'δ Sgr', offset: [-4.4, 0.2, 0.5], spectral: 'K', magnitude: 1.3 },
    ],
    edges: [[2, 5], [5, 0], [0, 4], [4, 1], [1, 3], [3, 2], [3, 5]],
  },
  {
    id: 'auriga',
    name: '御夫座',
    enName: 'Auriga',
    season: '冬季星空',
    lore: '如一枚沉稳的五边形怀表，高悬冬夜天顶。五车二的暖金色光辉，象征掌控时间的从容。',
    astronomyNote: '主星五车二（Capella）是全天第六亮星，实际上是一对紧密环绕的 G 型黄巨星双星系统。',
    center: [-12, 26, -24],
    accentColor: '#fed7aa',
    nodes: [
      { name: '五车二', bayer: 'α Aur', offset: [-3.4, 5.6, 0.3], spectral: 'G', magnitude: 1.7 },
      { name: '五车三', bayer: 'β Aur', offset: [3.8, 4.4, -0.2], spectral: 'A', magnitude: 1.45 },
      { name: '五车四', bayer: 'θ Aur', offset: [4.8, -1.8, -0.4], spectral: 'A', magnitude: 1.3 },
      { name: '五车五', bayer: 'β Tau', offset: [-0.2, -6.4, 0.1], spectral: 'B', magnitude: 1.45 },
      { name: '五车一', bayer: 'ι Aur', offset: [-5.4, -1.4, 0.5], spectral: 'K', magnitude: 1.3 },
    ],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]],
  },
];

export const PLANETS: PlanetDef[] = [
  {
    id: 'mercury',
    name: '水星',
    enName: 'Mercury',
    order: 1,
    tagline: '最靠近太阳的敏捷信使',
    description: '水星没有浓厚大气保护，公转只需 88 个地球日。就像戒除手机惯性的最初几天——起步极快，也是最需要守住第一道防线的时刻。',
    diameterKm: '4,879 km',
    distanceAU: '0.39 AU',
    orbitalPeriod: '88 地球日',
    surfaceTemp: '-180°C ~ 430°C',
    moons: 0,
    unlockStars: 1,
    unlockFocusMinutes: 0,
    radiusScale: 0.72,
    primaryColor: '#a8a29e',
    secondaryColor: '#57534e',
    atmosphereColor: '#d6d3d1',
    axialTiltDeg: 0.03,
    rotationSpeed: 0.25,
    surfaceStyle: 'cratered',
  },
  {
    id: 'venus',
    name: '金星',
    enName: 'Venus',
    order: 2,
    tagline: '黎明与黄昏最亮的启明星',
    description: '浓密的反光云层使金星成为夜空中仅次于月亮的自然天体。它在群星隐去前依然清晰，恰如你在琐碎日常里守住的清醒微光。',
    diameterKm: '12,104 km',
    distanceAU: '0.72 AU',
    orbitalPeriod: '225 地球日',
    surfaceTemp: '约 465°C',
    moons: 0,
    unlockStars: 5,
    unlockFocusMinutes: 30,
    radiusScale: 0.94,
    primaryColor: '#f5d08a',
    secondaryColor: '#b45309',
    atmosphereColor: '#fde68a',
    axialTiltDeg: 177.4,
    rotationSpeed: -0.14,
    surfaceStyle: 'cloudy',
  },
  {
    id: 'earth',
    name: '地球',
    enName: 'Earth',
    order: 3,
    tagline: '淡蓝圆点，真实生活发生的地方',
    description: '卡尔·萨根称它为“暗淡蓝点”。屏幕里有无尽虚构的热闹，但你每一次放下手机、抬头呼吸，都是回到这颗蔚蓝星球上的真实此刻。',
    diameterKm: '12,742 km',
    distanceAU: '1.00 AU',
    orbitalPeriod: '365.25 天',
    surfaceTemp: '均温 15°C',
    moons: 1,
    unlockStars: 10,
    unlockFocusMinutes: 90,
    radiusScale: 1.0,
    primaryColor: '#2563eb',
    secondaryColor: '#22c55e',
    atmosphereColor: '#60a5fa',
    axialTiltDeg: 23.4,
    rotationSpeed: 0.35,
    surfaceStyle: 'earth',
  },
  {
    id: 'mars',
    name: '火星',
    enName: 'Mars',
    order: 4,
    tagline: '赤铁峡谷间的探索边界',
    description: '氧化铁沙尘赋予火星独特的绯红光泽，这里矗立着太阳系最高的奥林帕斯山。稳定的深度专注，能带你抵达原本以为遥不可及的高地。',
    diameterKm: '6,779 km',
    distanceAU: '1.52 AU',
    orbitalPeriod: '687 地球日',
    surfaceTemp: '均温 -63°C',
    moons: 2,
    unlockStars: 18,
    unlockFocusMinutes: 180,
    radiusScale: 0.82,
    primaryColor: '#ea580c',
    secondaryColor: '#7c2d12',
    atmosphereColor: '#fdba74',
    axialTiltDeg: 25.2,
    rotationSpeed: 0.33,
    surfaceStyle: 'mars',
  },
  {
    id: 'jupiter',
    name: '木星',
    enName: 'Jupiter',
    order: 5,
    tagline: '太阳系最大的引力守护者',
    description: '木星庞大的引力场替内太阳系清扫了无数游荡陨石。当你的专注习惯积累成足够厚重的引力，外界的干扰与推送便再难偏折你的航线。',
    diameterKm: '139,820 km',
    distanceAU: '5.20 AU',
    orbitalPeriod: '11.86 地球年',
    surfaceTemp: '云顶 -110°C',
    moons: 95,
    unlockStars: 30,
    unlockFocusMinutes: 360,
    radiusScale: 1.24,
    primaryColor: '#d9a066',
    secondaryColor: '#9a5833',
    atmosphereColor: '#fed7aa',
    axialTiltDeg: 3.1,
    rotationSpeed: 0.52,
    surfaceStyle: 'banded',
  },
  {
    id: 'saturn',
    name: '土星',
    enName: 'Saturn',
    order: 6,
    tagline: '亿万冰晶编织的秩序光环',
    description: '土星环由无数微小的水冰颗粒精密排布而成。单个 25 分钟看似不起眼，但连成日复一日的轨道，就会折射出最动人的时间几何之美。',
    diameterKm: '116,460 km',
    distanceAU: '9.58 AU',
    orbitalPeriod: '29.45 地球年',
    surfaceTemp: '云顶 -140°C',
    moons: 146,
    unlockStars: 45,
    unlockFocusMinutes: 600,
    radiusScale: 1.12,
    primaryColor: '#e5c98b',
    secondaryColor: '#a68952',
    atmosphereColor: '#fef08a',
    hasRings: true,
    ringColor: '#e7d5ad',
    axialTiltDeg: 26.7,
    rotationSpeed: 0.48,
    surfaceStyle: 'saturn',
  },
  {
    id: 'uranus',
    name: '天王星',
    enName: 'Uranus',
    order: 7,
    tagline: '以 98° 倾角独行的青蓝冰巨星',
    description: '天王星几乎躺平在黄道面上公转，拥有全太阳系独树一帜的节奏。拒绝被算法推着走，意味着你敢于用自己的倾角和节拍生活。',
    diameterKm: '50,724 km',
    distanceAU: '19.2 AU',
    orbitalPeriod: '84 地球年',
    surfaceTemp: '云顶 -195°C',
    moons: 28,
    unlockStars: 65,
    unlockFocusMinutes: 960,
    radiusScale: 1.02,
    primaryColor: '#67e8f9',
    secondaryColor: '#0e7490',
    atmosphereColor: '#a5f3fc',
    hasRings: true,
    ringColor: '#67e8f9',
    axialTiltDeg: 97.8,
    rotationSpeed: -0.38,
    surfaceStyle: 'ice',
  },
  {
    id: 'neptune',
    name: '海王星',
    enName: 'Neptune',
    order: 8,
    tagline: '太阳系最远处的深海蓝宝石',
    description: '第一颗通过数学轨道预测而非直接目视发现的行星。唯有长期、安静的深度思考，才能跨越 30 个天文单位的迷雾，触及未知疆域。',
    diameterKm: '49,244 km',
    distanceAU: '30.05 AU',
    orbitalPeriod: '164.8 地球年',
    surfaceTemp: '云顶 -200°C',
    moons: 16,
    unlockStars: 90,
    unlockFocusMinutes: 1500,
    radiusScale: 1.02,
    primaryColor: '#3b82f6',
    secondaryColor: '#1d4ed8',
    atmosphereColor: '#93c5fd',
    axialTiltDeg: 28.3,
    rotationSpeed: 0.42,
    surfaceStyle: 'neptune',
  },
];

export function getConstellationNodeWorldPos(constellation: ConstellationDef, nodeIndex: number): Vec3 {
  const node = constellation.nodes[nodeIndex];
  const [cx, cy, cz] = constellation.center;
  const [ox, oy, oz] = node.offset;
  return {
    x: Number((cx + ox).toFixed(2)),
    y: Number((cy + oy).toFixed(2)),
    z: Number((cz + oz).toFixed(2)),
  };
}

export function getGemVariantDef(variant?: GemVariant): GemVariantDef {
  return GEM_VARIANTS.find((g) => g.id === variant) ?? GEM_VARIANTS[0];
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function findNextConstellationSlot(existingStars: StarRecord[]): {
  constellation: ConstellationDef;
  nodeIndex: number;
} | null {
  const litByConstellation = new Map<string, Set<number>>();
  for (const s of existingStars) {
    if (s.constellationNodeIndex >= 0) {
      let set = litByConstellation.get(s.constellationId);
      if (!set) {
        set = new Set<number>();
        litByConstellation.set(s.constellationId, set);
      }
      set.add(s.constellationNodeIndex);
    }
  }

  for (const c of CONSTELLATIONS) {
    const lit = litByConstellation.get(c.id) ?? new Set<number>();
    for (let i = 0; i < c.nodes.length; i++) {
      if (!lit.has(i)) {
        return { constellation: c, nodeIndex: i };
      }
    }
  }
  return null;
}

export function createStarForReward(
  existingStars: StarRecord[],
  params: {
    id: string;
    createdAt?: number;
    source: StarSource;
    device: DevicePlatform;
    label: string;
    appName?: string;
    focusTagId?: string;
    durationMinutes?: number;
    forceGem?: boolean;
  }
): StarRecord {
  const createdAt = params.createdAt ?? Date.now();
  const seed = hashSeed(params.id + String(createdAt));
  const nextSlot = findNextConstellationSlot(existingStars);

  // Every 5th star OR focus >= 45 min OR explicitly forced becomes a rare Gem Star!
  const nextCount = existingStars.length + 1;
  const isGem =
    Boolean(params.forceGem) ||
    (params.durationMinutes !== undefined && params.durationMinutes >= 45) ||
    nextCount % 5 === 0;

  const gemVariant: GemVariant | undefined = isGem
    ? GEM_VARIANTS[seed % GEM_VARIANTS.length].id
    : undefined;

  const poeticNote = POETIC_NOTES[seed % POETIC_NOTES.length];

  if (nextSlot) {
    const node = nextSlot.constellation.nodes[nextSlot.nodeIndex];
    const pos = getConstellationNodeWorldPos(nextSlot.constellation, nextSlot.nodeIndex);
    return {
      id: params.id,
      createdAt,
      source: params.source,
      device: params.device,
      label: params.label,
      appName: params.appName,
      focusTagId: params.focusTagId,
      durationMinutes: params.durationMinutes,
      spectralClass: node.spectral,
      colorHex: isGem ? getGemVariantDef(gemVariant).coreColor : SPECTRAL_COLORS[node.spectral],
      isGem,
      gemVariant,
      constellationId: nextSlot.constellation.id,
      constellationNodeIndex: nextSlot.nodeIndex,
      position: pos,
      magnitude: isGem ? Math.max(1.65, node.magnitude) : node.magnitude,
      poeticNote,
    };
  }

  // Beyond all 12 constellations: place gracefully on the deep sky sphere (radius 36..52)
  const theta = ((seed % 3600) / 3600) * Math.PI * 2;
  const phi = Math.acos(2 * (((seed >> 8) % 1000) / 1000) - 1);
  const radius = 36 + ((seed >> 16) % 16);
  const spectralOrder: SpectralClass[] = ['O', 'B', 'A', 'F', 'G', 'K', 'M'];
  const spectralClass = spectralOrder[seed % spectralOrder.length];

  return {
    id: params.id,
    createdAt,
    source: params.source,
    device: params.device,
    label: params.label,
    appName: params.appName,
    focusTagId: params.focusTagId,
    durationMinutes: params.durationMinutes,
    spectralClass,
    colorHex: isGem ? getGemVariantDef(gemVariant).coreColor : SPECTRAL_COLORS[spectralClass],
    isGem,
    gemVariant,
    constellationId: 'deep_space',
    constellationNodeIndex: -1,
    position: {
      x: Number((radius * Math.sin(phi) * Math.cos(theta)).toFixed(2)),
      y: Number((radius * Math.cos(phi)).toFixed(2)),
      z: Number((radius * Math.sin(phi) * Math.sin(theta)).toFixed(2)),
    },
    magnitude: isGem ? 1.7 : 1.05 + ((seed % 50) / 100),
    poeticNote,
  };
}
