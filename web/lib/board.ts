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
    rank: number;
    total: number;
    minutes: number;
    cells: Record<
      string,
      { points: number; minutes: number | null; tries: number }
    >;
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
