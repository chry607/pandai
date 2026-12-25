"use client";
import { waapi } from "animejs";
import { useLayoutEffect, useRef, useState } from "react";
import { type Board, REPLAY, scored } from "@/lib/board";
import { fmtScore } from "@/lib/format";
import type { BoardPeople } from "@/lib/people";
import { reducedMotion } from "./motion";
import { Who } from "./who";

/** Rows glide to their new rank when fresh results change the order. */
function useRankMoves(order: string) {
  const body = useRef<HTMLTableSectionElement>(null);
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const rows = [...(body.current?.rows ?? [])];
    const next = new Map(rows.map((r) => [r.dataset.id!, r.offsetTop]));
    if (!reducedMotion())
      for (const row of rows) {
        const before = tops.current.get(row.dataset.id!);
        const moved = before === undefined ? 0 : before - row.offsetTop;
        if (moved)
          waapi.animate(row, {
            transform: [`translateY(${moved}px)`, "translateY(0px)"],
            duration: 520,
            ease: "cubicBezier(0.77, 0, 0.175, 1)",
          });
      }
    tops.current = next;
  }, [order]);
  return body;
}

const SHOW = { all: "Everyone", official: "Official", friends: "Friends" };

/** One problem's ranking: the best raw score first. Who has no score on it yet is not listed. */
export function BoardTable({
  board,
  task,
  extra: { people, friends },
}: {
  board: Board;
  task: string;
  extra: BoardPeople;
}) {
  const [show, setShow] = useState<keyof typeof SHOW>("all");
  const ranked = scored(board, task);
  const mixed = ranked.some((r) => !r.official);
  const offers = (Object.keys(SHOW) as (keyof typeof SHOW)[]).filter((s) =>
    s === "official" ? mixed : s === "friends" ? friends.length > 0 : true,
  );
  const rows = ranked.filter(
    (r) =>
      show === "all" ||
      (show === "official" ? r.official : r.me || friends.includes(r.id)),
  );
  const body = useRankMoves(rows.map((r) => r.id).join());
  return (
    <div className="table-box board-box">
      {offers.length > 1 && (
        <div className="choose" role="group" aria-label="Who is shown">
          {offers.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === show}
              onClick={() => setShow(s)}
            >
              {SHOW[s]}
            </button>
          ))}
        </div>
      )}
      <table className="table board num">
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">{board.kind === "team" ? "Team" : "Who"}</th>
            <th scope="col" className="num">
              Score
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((r) => (
            <tr key={r.id} data-id={r.id} data-me={r.me || undefined}>
              <td className="num board-rank">
                {r.official ? r.rank : `(${r.rank})`}
              </td>
              <td className="board-who">
                {!r.official && (
                  <abbr
                    title={
                      r.id === REPLAY
                        ? "Your virtual mock, which only you see"
                        : "Out of competition"
                    }
                  >
                    {r.id === REPLAY ? "#" : "*"}
                  </abbr>
                )}
                {people[r.id] ? (
                  <Who p={people[r.id]} />
                ) : (
                  <strong>{r.name}</strong>
                )}
                {r.members && (
                  <span className="sub">{r.members.join(", ")}</span>
                )}
              </td>
              <td className="num board-score">
                {r.raw === null ? "hidden" : fmtScore(r.raw)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
