/** A contest's leaderboard, as GET /contests/{id}/leaderboard returns it (api/contests.py). */
export type Board = {
  mode: "live" | "frozen" | "final";
  split: "validation" | "test";
  kind: "individual" | "team";
  tasks: { task_id: string; title: string; version: string }[];
  rows: {
    id: number;
    name: string | null;
    members: string[] | null;
    me: boolean;
    /** False: out of competition. Shown where they would stand, without taking anybody's place. */
    official: boolean;
    /** By problem. `rank` is null when nothing they sent was scored; `raw` too, and also to
     *  students when the problem never shows its test scores. */
    cells: Record<string, { raw: number | null; rank: number | null }>;
  }[];
  disqualified: {
    id: number;
    name: string | null;
    members: string[] | null;
    me: boolean;
    reason?: string;
  }[];
};

/** The id of the row of my own replay, which nobody else sees. */
export const REPLAY = 0;

/** Who has a score on this problem, best first. Out of competition, one stands above whoever holds that rank. */
export const scored = (board: Board, task: string) =>
  board.rows
    .flatMap((r) => {
      const cell = r.cells[task];
      return cell?.rank ? [{ ...r, raw: cell.raw, rank: cell.rank }] : [];
    })
    .sort((a, b) => a.rank - b.rank || Number(a.official) - Number(b.official));
