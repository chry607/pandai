import type { CSSProperties } from "react";

const at = (points: number) =>
  ({
    "--v": Math.min(1, Math.max(0, points / 100)).toFixed(4),
    "--at": `${Math.min(100, Math.max(0, points)).toFixed(2)}%`,
  }) as CSSProperties;

/**
 * Points as a place between the baseline (0) and the reference mark or the best run (100). The sun
 * is me; `quiet` is somebody else.
 */
export function Track({
  points,
  quiet = false,
  big = false,
}: {
  points: number | null;
  quiet?: boolean;
  big?: boolean;
}) {
  return (
    <div
      className={`track${quiet ? " quiet" : ""}${big ? " big" : ""}`}
      role="img"
      aria-label={
        points === null ? "No score yet" : `${points.toFixed(1)} of 100 points`
      }
    >
      <span className="track-line" />
      {points !== null && (
        <>
          <span className="track-fill" style={at(points)} />
          <span className="run" style={at(points)}>
            <span className="sun" />
          </span>
        </>
      )}
    </div>
  );
}
