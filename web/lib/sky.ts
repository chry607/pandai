/* The evening sky of the welcome page's photo, sampled from the top of the frame to the horizon.
   A contest's timeline runs through it, so it warms as the time runs out. */
const SKY = [
  "#6c6285",
  "#7a6c8c",
  "#92758f",
  "#b78695",
  "#de969b",
  "#fea19f",
  "#fcb9ab",
];
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The sky's colour at t, from 0 (violet) to 1 (the glow). */
export function skyColor(t: number) {
  const x = Math.min(1, Math.max(0, t)) * (SKY.length - 1);
  const i = Math.min(SKY.length - 2, Math.floor(x));
  const [a, b] = [rgb(SKY[i]), rgb(SKY[i + 1])];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * (x - i))).join(" ")})`;
}

const STEPS = [5, 10, 15, 30, 60, 120, 240, 480, 1440]; // minutes in a slab
/** How many slabs a contest is drawn with: five minutes each, or more in a long one. */
export function slabs(ms: number, most = 72) {
  const min = ms / 60_000;
  const step = STEPS.find((s) => min / s <= most) ?? STEPS[STEPS.length - 1];
  return Math.max(2, Math.round(min / step));
}
