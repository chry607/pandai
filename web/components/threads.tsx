import { Pin } from "lucide-react";
import Link from "next/link";
import { fmtAgo } from "@/lib/format";
import { KINDS, type Thread } from "@/lib/forum";
import { Who } from "./who";

/** Threads of the forum. `about` leaves out the problem where the page is about it. */
export function ThreadList({
  rows,
  about = true,
}: {
  rows: Thread[];
  about?: boolean;
}) {
  return (
    <table className="table fold num">
      <thead>
        <tr>
          <th scope="col">Thread</th>
          <th scope="col">By</th>
          <th scope="col" className="num">
            Replies
          </th>
          <th scope="col" className="num">
            Latest
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id}>
            <td className="main-cell" data-m="main">
              <Link
                href={`/forum/${t.id}`}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {t.pinned && <Pin className="pin" aria-label="Pinned" />}
                {t.title}
              </Link>
              <small>
                {[
                  KINDS[t.kind],
                  about && t.task_title,
                  about && t.contest_title,
                  !t.open && "hidden until the problem is",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </small>
            </td>
            <td>
              <span className="above">
                <Who p={t.author} />
              </span>
            </td>
            <td className="num">
              {t.replies}
              <span className="fold-only">
                {t.replies === 1 ? " reply" : " replies"}
              </span>
            </td>
            <td className="num" data-m="value">
              {fmtAgo(t.last_at)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
