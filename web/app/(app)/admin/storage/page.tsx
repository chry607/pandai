import type { Metadata } from "next";
import { BarList, Meter } from "@/components/charts";
import { Figures, Head, Page, Section, Waiting } from "@/components/page";
import { Status } from "@/components/status";
import { requireAdmin } from "@/lib/admin";
import { fmtAgo, fmtBytes, fmtInt, fmtStamp, plural } from "@/lib/format";
import {
  HF_ORG,
  hfRepos,
  R2_FREE,
  r2Requests,
  storageAreas,
  taskVersions,
} from "../data";

export const metadata: Metadata = { title: "Storage" };

const INPUTS = "icaic-task-inputs";
const LABELS = "icaic-task-labels";

export default function StoragePage() {
  return (
    <Page>
      <Head title="Storage">
        Hidden data stays on the judge’s volumes. R2 holds submissions, practice
        outputs and the hidden inputs that practice downloads, never labels.
        Hugging Face holds the kits.
      </Head>
      <Waiting>
        <Storage />
      </Waiting>
    </Page>
  );
}

type Row = {
  task: string;
  version: string;
  /** Null: another site's database published it. The volumes are shared, the database is not. */
  here: { at: Date; revision: string; kitPublic: boolean } | null;
};

const size = (list: { bytes: number }[]) =>
  list.reduce((n, a) => n + a.bytes, 0);

async function Storage() {
  await requireAdmin();
  const [areas, requests, versions, repos] = await Promise.all([
    storageAreas(),
    r2Requests(),
    taskVersions(),
    hfRepos(),
  ]);
  const r2 = areas.filter((a) => a.source === "r2");
  const volumes = areas.filter((a) => a.source === "volume");
  const area = new Map(areas.map((a) => [`${a.source}:${a.area}`, a]));
  const synced = areas.length
    ? new Date(Math.max(...areas.map((a) => a.synced_at.getTime())))
    : null;

  const rows: Row[] = versions.map((v) => ({
    task: v.task_id,
    version: v.version,
    here: {
      at: v.published_at,
      revision: v.hf_revision,
      kitPublic: v.kit_public,
    },
  }));
  const known = new Set(rows.map((r) => `${r.task}/${r.version}`));
  for (const a of volumes) {
    const [, task, version] = a.area.split("/");
    if (task && version && !known.has(`${task}/${version}`)) {
      known.add(`${task}/${version}`);
      rows.push({ task, version, here: null });
    }
  }
  const at = (where: string, r: Row) =>
    area.get(`${where}/${r.task}/${r.version}`);
  const missing = rows.filter(
    (r) => r.here && !(at(`volume:${INPUTS}`, r) && at(`volume:${LABELS}`, r)),
  ).length;

  const folders = new Map<string, { bytes: number; objects: number }>();
  for (const a of r2) {
    const name = a.area.split("/")[0];
    const f = folders.get(name) ?? { bytes: 0, objects: 0 };
    folders.set(name, {
      bytes: f.bytes + a.bytes,
      objects: f.objects + a.objects,
    });
  }
  return (
    <>
      <Figures
        items={[
          {
            label: "Judge volumes",
            value: fmtBytes(size(volumes)),
            sub: plural(rows.length, "problem version"),
            lead: true,
          },
          {
            label: "R2",
            value: fmtBytes(size(r2)),
            sub: plural(
              r2.reduce((n, a) => n + a.objects, 0),
              "file",
            ),
          },
          ...(repos
            ? [
                {
                  label: "Hugging Face",
                  value: fmtBytes(
                    repos.reduce((n, r) => n + (r.mainSize ?? 0), 0),
                  ),
                  sub: `${plural(repos.length, "public repo")}, ${plural(
                    repos.reduce((n, r) => n + (r.downloadsAllTime ?? 0), 0),
                    "download",
                  )}`,
                },
              ]
            : []),
        ]}
      />
      {!synced && (
        <p className="note">
          Nothing has been measured yet. The API does it every hour; to do it
          now, run <code>python admin.py sync-usage</code> in <code>api/</code>.
        </p>
      )}
      {synced && missing > 0 && (
        <p className="note" data-tone="bad">
          {plural(missing, "published version has", "published versions have")}{" "}
          no hidden data on the judge’s volumes, so it can’t be graded. Publish
          the problem again.
        </p>
      )}
      <Section
        title="Problems"
        meta={
          synced
            ? `Measured ${fmtAgo(synced)}`
            : "Production and Dev share them"
        }
      >
        {rows.length === 0 ? (
          <p className="empty">Nothing is published yet.</p>
        ) : (
          <div className="table-box">
            <table className="table fold num">
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Published</th>
                  <th scope="col" className="num">
                    Hidden inputs
                  </th>
                  <th scope="col" className="num">
                    Labels
                  </th>
                  <th scope="col" className="num">
                    For practice, in R2
                  </th>
                  <th scope="col">Kit</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.task}/${r.version}`}>
                    <td data-m="main">
                      {r.task}
                      <span className="sub">{r.version}</span>
                    </td>
                    <td className="nowrap" data-m="value">
                      {r.here ? (
                        fmtStamp(r.here.at)
                      ) : (
                        <span className="dash">By the other site</span>
                      )}
                    </td>
                    {[INPUTS, LABELS].map((v) => (
                      <td key={v} className="num">
                        <Size bytes={at(`volume:${v}`, r)?.bytes} />
                      </td>
                    ))}
                    <td className="num">
                      {at("r2:inputs", r) ? (
                        fmtBytes(at("r2:inputs", r)?.bytes ?? 0)
                      ) : (
                        <span className="dash">–</span>
                      )}
                    </td>
                    <td data-m="wide">
                      <Kit r={r} repos={repos} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <div className="split even">
        <Section title="R2" meta="Cloudflare’s free amounts, per month">
          <div className="stack" style={{ gap: 22 }}>
            <Meter
              label="Stored"
              used={size(r2)}
              limit={R2_FREE.bytes}
              format={fmtBytes}
            />
            {requests ? (
              <>
                <Meter
                  label="Writes and lists"
                  used={requests.classA}
                  limit={R2_FREE.classA}
                  format={fmtInt}
                />
                <Meter
                  label="Reads"
                  used={requests.classB}
                  limit={R2_FREE.classB}
                  format={fmtInt}
                />
              </>
            ) : (
              <p className="muted small">
                Requests show here once the API has a{" "}
                <code>CLOUDFLARE_API_TOKEN</code> that can read Account
                Analytics.
              </p>
            )}
          </div>
        </Section>
        <Section title="R2 by folder">
          <BarList
            rows={[...folders].map(([name, f]) => ({
              label: name,
              value: f.bytes,
              display: fmtBytes(f.bytes),
              sub: plural(f.objects, "file"),
            }))}
            empty="The bucket is empty, or the API has no R2 keys."
          />
        </Section>
      </div>
    </>
  );
}

function Size({ bytes }: { bytes: number | undefined }) {
  return bytes === undefined ? (
    <Status tone="bad">Missing</Status>
  ) : (
    fmtBytes(bytes)
  );
}

function Kit({
  r,
  repos,
}: {
  r: Row;
  repos: Awaited<ReturnType<typeof hfRepos>>;
}) {
  const repo = repos?.find((x) => x.id === `${HF_ORG}/icaic-${r.task}`);
  if (!repos) return <span className="dash">Hugging Face did not answer</span>;
  if (!repo)
    return r.here?.kitPublic ? (
      <Status tone="bad">No repo</Status>
    ) : (
      <Status>Private until it opens</Status>
    );
  return (
    <>
      <a
        href={`https://huggingface.co/datasets/${repo.id}`}
        target="_blank"
        rel="noreferrer"
        className="link"
      >
        {repo.id.split("/")[1]}
      </a>
      <span className="sub">
        {fmtBytes(repo.mainSize)},{" "}
        {!r.here
          ? `updated ${fmtAgo(new Date(repo.lastModified))}`
          : repo.sha === r.here.revision
            ? "this version"
            : "changed since this version"}
      </span>
    </>
  );
}
