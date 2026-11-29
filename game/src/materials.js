// BREAKWATER — the build catalogue: the nine things the toolbar offers
// (keys 1-9) and what each one is made of in the simulation. Every part is a
// plain rectangle, circle or wheel the player drops on the harbour; the
// physics module turns a catalogue entry into Matter bodies.

import { PALETTE } from './config.js';

/**
 * One catalogue entry. `shape` is 'beam' | 'block' | 'ball' | 'wheel' |
 * 'crate' | 'charge'. `w`/`h` are pixels. `density` is Matter density,
 * `friction`/`restitution` the surface feel. `kind` groups parts for the
 * renderer (wood, steel, brick, ballast, brass, charge) and for scoring.
 */
export const MATERIALS = [
  {
    key: '1', id: 'wood-beam', label: 'Wood Beam', shape: 'beam', w: 120, h: 16,
    density: 0.0012, friction: 0.7, restitution: 0.05, kind: 'wood',
    hint: 'Light cedar span — bends before it breaks',
  },
  {
    key: '2', id: 'steel-beam', label: 'Steel Beam', shape: 'beam', w: 120, h: 12,
    density: 0.0042, friction: 0.45, restitution: 0.08, kind: 'steel',
    hint: 'Heavy riveted iron — stiff, sinks fast',
  },
  {
    key: '3', id: 'brick', label: 'Brick', shape: 'block', w: 44, h: 22,
    density: 0.0028, friction: 0.85, restitution: 0.02, kind: 'brick',
    hint: 'Kiln brick — stacks, topples, shatters',
  },
  {
    key: '4', id: 'pontoon', label: 'Pontoon', shape: 'block', w: 110, h: 34,
    density: 0.0004, friction: 0.5, restitution: 0.1, kind: 'pontoon',
    hint: 'Sealed float — rides the swell, lifts the deck',
  },
  {
    key: '5', id: 'cable', label: 'Cable', shape: 'beam', w: 90, h: 6,
    density: 0.0006, friction: 0.3, restitution: 0.0, kind: 'rope',
    hint: 'Hemp cable — ties parts together, pulls only',
  },
  {
    key: '6', id: 'wheel', label: 'Wheel', shape: 'wheel', w: 34, h: 34,
    density: 0.0018, friction: 0.9, restitution: 0.15, kind: 'wheel',
    hint: 'Iron-rimmed wheel — rolls, drives, bounces',
  },
  {
    key: '7', id: 'crate', label: 'Crate', shape: 'crate', w: 46, h: 46,
    density: 0.0011, friction: 0.6, restitution: 0.1, kind: 'crate',
    hint: 'Cargo crate — the thing you fling and stack',
  },
  {
    key: '8', id: 'ballast', label: 'Ballast', shape: 'ball', w: 52, h: 52,
    density: 0.006, friction: 0.55, restitution: 0.05, kind: 'ballast',
    hint: '2.5 t wrecking ball — swings, smashes, sinks',
  },
  {
    key: '9', id: 'charge', label: 'Blast Charge', shape: 'charge', w: 30, h: 30,
    density: 0.001, friction: 0.5, restitution: 0.0, kind: 'charge',
    hint: 'Powder keg — press X to detonate',
  },
];

/** Look a catalogue entry up by its toolbar key ('1'..'9'). */
export function materialForKey(key) {
  for (const entry of MATERIALS) if (entry.key === key) return entry;
  return MATERIALS[0];
}

/** Look a catalogue entry up by its id. */
export function materialById(id) {
  for (const entry of MATERIALS) if (entry.id === id) return entry;
  return MATERIALS[0];
}

/** The fill / edge / detail colours the renderer uses for one material kind. */
export const KIND_PAINT = {
  wood: { fill: PALETTE.wood, dark: PALETTE.woodDark, light: PALETTE.woodLight, edge: '#5E3A17' },
  steel: { fill: PALETTE.steel, dark: PALETTE.steelDark, light: PALETTE.steelLight, edge: '#1E2833' },
  brick: { fill: PALETTE.brick, dark: PALETTE.brickDark, light: PALETTE.brickLight, edge: '#4A2412' },
  pontoon: { fill: '#3E6E5C', dark: '#2A4F42', light: '#6FA98F', edge: '#16302A' },
  rope: { fill: PALETTE.rope, dark: '#6B5326', light: '#B08D4E', edge: '#3D2F14' },
  wheel: { fill: PALETTE.ballast, dark: '#1D242E', light: PALETTE.steelLight, edge: '#10161D' },
  crate: { fill: '#B98A3E', dark: '#8A6527', light: '#D9B268', edge: '#5E4415' },
  ballast: { fill: PALETTE.ballast, dark: '#1B222B', light: '#5B6B7D', edge: '#0C1116' },
  charge: { fill: '#7A2E1D', dark: '#54200F', light: '#B0522F', edge: '#2E1008' },
  brass: { fill: PALETTE.brass, dark: PALETTE.brassDark, light: '#E8C878', edge: '#5E4A17' },
  // Quay stone and the ground slabs: dark slate, not timber.
  solid: { fill: '#232E3A', dark: '#161E28', light: '#3A4A5C', edge: '#0E141B' },
};

/** Which kinds float, sink, or sit neutral in the harbour water. */
export const KIND_FLOAT = {
  wood: 0.62,
  steel: 0.0,
  brick: 0.0,
  pontoon: 4.0,
  rope: 0.4,
  wheel: 0.0,
  crate: 0.55,
  ballast: 0.0,
  charge: 0.2,
  brass: 0.0,
};
