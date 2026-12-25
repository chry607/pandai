"use client";
import { waapi } from "animejs";
import { useLayoutEffect, useRef, useState } from "react";
import { type Board, REPLAY } from "@/lib/board";
import { fmtMinutes } from "@/lib/format";
import type { BoardPeople } from "@/lib/people";
import { fmtMove } from "@/lib/rating";
import { Digits, reducedMotion } from "./motion";
import { Track } from "./track";
import { Who } from "./who";

const letter = (i: number) => String.fromCharCode(65 + i);

const Move = ({ by }: { by: number }) => (
  <span className={by > 0 ? "up" : by < 0 ? "down" : "muted"}>
    {fmtMove(by)}
  </span>
);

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

export function BoardTable({
  board,
  extra: { people, friends, moves },
}: {
  board: Board;
  extra: BoardPeople;
}) {
  const [show, setShow] = useState<keyof typeof SHOW>("all");
  const { tasks } = board;
  const mixed = board.rows.some((r) => !r.official);
  const offers = (Object.keys(SHOW) as (keyof typeof SHOW)[]).filter((s) =>
    s === "official" ? mixed : s === "friends" ? friends.length > 0 : true,
  );
  const rows = board.rows.filter(
    (r) =>
      show === "all" ||
      (show === "official" ? r.official : r.me || friends.includes(r.id)),
  );
  const rated = Object.keys(moves).length > 0;
  const body = useRankMoves(rows.map((r) => r.id).join());
  return (
    <div className="table-box">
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
      <table className="table fold board num">
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">{board.kind === "team" ? "Team" : "Who"}</th>
            <th scope="col" className="board-track">
              0 to {tasks.length * 100}
            </th>
            {tasks.map((t, i) => (
              <th
                key={t.task_id}
                scope="col"
                className="num"
                title={t.title}
                aria-label={`${letter(i)}, ${t.title}`}
              >
                {letter(i)}
              </th>
            ))}
            <th scope="col" className="num">
              Total
            </th>
            <th scope="col" className="num">
              Time
            </th>
            {rated && (
              <th scope="col" className="num">
                Rating
              </th>
            )}
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((r) => (
            <tr key={r.id} data-id={r.id} data-me={r.me || undefined}>
              <td className="num board-rank" data-m="main">
                {r.official ? r.rank : `(${r.rank})`}
              </td>
              <td className="board-who" data-m="main">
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
              <td className="board-track">
                <Track points={r.total / tasks.length} quiet={!r.me} />
              </td>
              {tasks.map((t, i) => {
                const cell = r.cells[t.task_id];
                return (
                  <td
                    key={t.task_id}
                    className="num board-cell"
                    data-m="main"
                    data-label={letter(i)}
                  >
                    {cell ? (
                      cell.points.toFixed(4)
                    ) : (
                      <span className="dash">–</span>
                    )}
                    {cell && (
                      <span className="sub">
                        {cell.minutes !== null && fmtMinutes(cell.minutes)}
                        {cell.tries > 1 && ` (${cell.tries})`}
                      </span>
                    )}
                  </td>
                );
              })}
              <td className="num board-total" data-m="value">
                <Digits value={r.total.toFixed(4)} />
              </td>
              <td className="num">{fmtMinutes(r.minutes)}</td>
              {rated && (
                <td className="num">
                  {moves[r.id] ? (
                    <>
                      <Move by={moves[r.id].after - moves[r.id].before} />
                      <span className="sub">{moves[r.id].after}</span>
                    </>
                  ) : (
                    <span className="dash">–</span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
