// BREAKWATER — every tuning number, colour and size in one place.
// The playfield is a fixed 1280x720 logical harbour. The renderer scales it to
// fit the window, so no rule below depends on the screen size. One metre is
// 24 pixels: a 21.5 m crate apex is 516 px of climb, which fits the frame.

export const FIELD = {
  width: 1280,
  height: 720,
  groundY: 600,
  waterY: 640,
  pxPerMetre: 24,
};

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display rate. */
export const STEP = 1 / 60;

/** Matter.js gravity (down, in the engine's own units). */
export const GRAVITY_Y = 1;

/** How long, in sim seconds, each staged scene runs before it freezes for its photo. */
export const SHOT_FREEZE = {
  kiln: 0.22,
  fling: 2.35,
  pontoon: 7.4,
  cove: 1.15,
};

/** The four contracts plus the free-play cove, in toolbar order. */
export const CONTRACTS = ['kiln', 'fling', 'pontoon', 'vault', 'cove'];

export const CONTRACT_META = {
  kiln: {
    name: 'KILN',
    title: 'Kiln Demolition',
    blurb: 'Blast the brick kiln tower from inside. Topple bricks, cross the line.',
    target: 2268,
  },
  fling: {
    name: 'FLING',
    title: 'Crate Fling',
    blurb: 'Launch the crate over the harbour to the waiting barge.',
    target: 2728,
  },
  pontoon: {
    name: 'PONTOON',
    title: 'Pontoon Bridge',
    blurb: 'Drive the cart across the floating bridge without losing the deck.',
    target: 2663,
  },
  vault: {
    name: 'VAULT',
    title: 'Quarry Vault',
    blurb: 'Jump the gap from the ramp and land on the mining depot.',
    target: 2443,
  },
  cove: {
    name: 'COVE',
    title: 'Open Cove',
    blurb: 'Free build. Swing the 2.5 t wrecking ball at your own fort.',
    target: 0,
  },
};

/** Golden-hour harbour palette. */
export const PALETTE = {
  skyTop: '#1E3246',
  skyMid: '#4A6572',
  skyLow: '#E89B54',
  sun: '#FFD27D',
  sunCore: '#FFF3C4',
  seaDeep: '#0B2833',
  seaMid: '#123F4D',
  seaTop: '#1C5D6E',
  foam: '#F0F7F4',
  silhouette: '#1A2A38',
  silhouetteFar: '#24394B',
  wood: '#C87D3B',
  woodDark: '#9A5C28',
  woodLight: '#E0A35C',
  steel: '#4D5B6B',
  steelDark: '#33404E',
  steelLight: '#7A8CA0',
  ballast: '#2E3742',
  brass: '#D4A346',
  brassDark: '#9C7A2E',
  brick: '#A8542F',
  brickDark: '#7E3E22',
  brickLight: '#C97A4A',
  stressWarm: '#F59E0B',
  stressHot: '#FF3B1F',
  dock: '#151E28',
  dockEdge: '#C99A49',
  dockPanel: '#1D2836',
  ink: '#0E141B',
  paper: '#F4EFE6',
  muted: '#93A3B0',
  trailGold: '#FFC94D',
  rope: '#8A6D3B',
};

/** The single UI font stack: system fonts only, nothing fetched. */
export const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
export const FONT_MONO = '"SF Mono", "Cascadia Mono", Consolas, monospace';

/** Where the best contract scores are kept between visits (this browser only). */
export const BEST_KEY = 'breakwater.best.v1';

/** HUD: one top bar, one bottom toolbar. Heights in CSS pixels. */
export const HUD = { topBar: 44, toolbar: 66 };
