/* Ratings are worked out by the API (api/ratings.py) after each rated contest; these are the words
   for them. The sun climbs with the number. Colours: --rank-1 to --rank-5 in styles/themes.css. */

/** What everybody starts at. */
export const START = 1500;

export const TITLES = [
  { from: 0, name: "Dawn" },
  { from: 1300, name: "Sunrise" },
  { from: 1450, name: "Morning" },
  { from: 1600, name: "Noon" },
  { from: 1800, name: "Zenith" },
] as const;

/** 1 to 5: which title a rating has. */
export const rankOf = (rating: number) =>
  TITLES.findLastIndex((t) => rating >= t.from) + 1 || 1;
export const titleOf = (rating: number) => TITLES[rankOf(rating) - 1].name;

/** "+45", "−12", "±0" */
export const fmtMove = (n: number) =>
  n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0";
