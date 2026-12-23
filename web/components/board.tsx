"use client";
import { waapi } from "animejs";
import { useLayoutEffect, useRef } from "react";
import type { Board } from "@/lib/board";
import { fmtMinutes } from "@/lib/format";
import { Digits, reducedMotion } from "./motion";
import { Track } from "./track";

const letter = (i: number) => String.fromCharCode(65 + i);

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

export function BoardTable({ board }: { board: Board }) {
  const { tasks, rows } = board;
  const body = useRankMoves(rows.map((r) => r.id).join());
  return (
    <div className="table-box">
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
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((r) => (
            <tr key={r.id} data-id={r.id} data-me={r.me || undefined}>
              <td className="num board-rank" data-m="main">
                {r.rank}
              </td>
              <td className="board-who" data-m="main">
                <strong>{r.name}</strong>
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
