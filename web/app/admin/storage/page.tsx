import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BarList, Plan } from "../charts";
import {
  fmtAgo,
  fmtBytes,
  fmtInt,
  fmtStamp,
  HF_ORG,
  hfRepos,
  plural,
  R2_FREE,
  r2Requests,
  storageAreas,
  taskVersions,
} from "../data";
import { Figures, Loading, Section, Status, TitleRow } from "../ui";

const INPUTS = "icaic-task-inputs";
const LABELS = "icaic-task-labels";

export default function StoragePage() {
  return (
    <Suspense fallback={<Loading title="Storage" />}>
      <Storage />
    </Suspense>
  );
}

type Row = {
  task: string;
  version: string;
  publishedAt: Date | null;
  hfRevision: string | null;
};

async function Storage() {
  await requireAdmin();
  const [areas, requests, versions, repos] = await Promise.all([
    storageAreas(),
    r2Requests(),
    taskVersions(),
    hfRepos(),
  ]);

  const r2 = areas.filter((a) => a.source === "r2");
  const vols = areas.filter((a) => a.source === "volume");
  const size = (list: typeof areas) => list.reduce((n, a) => n + a.bytes, 0);
  const lastSync = (list: typeof areas) =>
    list.reduce<Date | null>(
      (t, a) => (!t || a.synced_at > t ? a.synced_at : t),
      null,
    );
  const r2Synced = lastSync(r2);
  const volSynced = lastSync(vols);
  const area = new Map(areas.map((a) => [`${a.source}:${a.area}`, a]));
  const repoById = new Map((repos ?? []).map((r) => [r.id, r]));

  // Every version this database published, plus any the Volumes hold that it does not know:
  // the Volumes are shared by the dev and production sites, the database is not.
  const rows: Row[] = versions.map((v) => ({
    task: v.task_id,
    version: v.version,
    publishedAt: v.published_at,
    hfRevision: v.hf_revision,
  }));
  const known = new Set(rows.map((r) => `${r.task}/${r.version}`));
  for (const a of vols) {
    const [, task, version] = a.area.split("/");
    if (task && version && !known.has(`${task}/${version}`)) {
      known.add(`${task}/${version}`);
      rows.push({ task, version, publishedAt: null, hfRevision: null });
    }
  }

  const onVolume = (r: Row, vol: string) =>
    area.get(`volume:${vol}/${r.task}/${r.version}`);
  const inR2 = (r: Row, prefix: string) =>
    area.get(`r2:${prefix}/${r.task}/${r.version}`);
  const missingHidden = versions.filter((v) => {
    const r = { task: v.task_id, version: v.version } as Row;
    return !onVolume(r, INPUTS) || !onVolume(r, LABELS);
  }).length;
  const missingBackup = r2Synced
    ? versions.filter((v) => {
        const r = { task: v.task_id, version: v.version } as Row;
        return !inR2(r, "inputs") || !inR2(r, "labels");
      }).length
    : 0;

  const r2Prefixes = new Map<string, { bytes: number; objects: number }>();
  for (const a of r2) {
    const p = r2Prefixes.get(a.area.split("/")[0]) ?? { bytes: 0, objects: 0 };
    p.bytes += a.bytes;
    p.objects += a.objects;
    r2Prefixes.set(a.area.split("/")[0], p);
  }
  const hfSize = (repos ?? []).reduce((n, r) => n + (r.mainSize ?? 0), 0);
  const hfDownloads = (repos ?? []).reduce(
    (n, r) => n + (r.downloadsAllTime ?? 0),
    0,
  );

  const finding = !volSynced
    ? "Nothing synced yet. The API copies storage sizes every hour; run python admin.py sync-usage to copy them now."
    : versions.length === 0
      ? `No task is published in this database yet. The Volumes hold ${plural(rows.length, "task version")}, ${fmtBytes(size(vols))} in all.`
      : missingHidden > 0
        ? `${plural(missingHidden, "published version")} ${missingHidden === 1 ? "is" : "are"} missing hidden data on the Volumes.`
        : `Every published version has its hidden inputs and labels on the Volumes${
            r2Synced
              ? missingBackup
                ? `; ${fmtInt(missingBackup)} without an R2 backup`
                : " and in R2"
              : ""
          }.`;
  const synced = volSynced ? `Synced ${fmtAgo(volSynced)}` : null;

  return (
    <>
      <TitleRow title="Storage" line={finding}>
        {synced && <span className="meta">{synced}</span>}
      </TitleRow>
      <div className="grid">
        <Figures
          items={[
            // R2 leads once it is synced; until then the R2 section says what it needs.
            ...(r2Synced
              ? [
                  {
                    label: "Cloudflare R2",
                    value: fmtBytes(size(r2)),
                    sub: `of ${fmtBytes(R2_FREE.bytes)} free, ${plural(
                      r2.reduce((n, a) => n + a.objects, 0),
                      "file",
                    )}`,
                    lead: true,
                  },
                ]
              : []),
            {
              label: "Modal Volumes",
              lead: !r2Synced,
              value: fmtBytes(size(vols)),
              sub: `hidden data, ${plural(rows.length, "task version")}`,
            },
            ...(repos
              ? [
                  {
                    label: "Hugging Face",
                    value: fmtBytes(hfSize),
                    sub: `${plural(repos.length, "public repo")} in ${HF_ORG}`,
                  },
                  {
                    label: "Kit downloads",
                    value: fmtInt(hfDownloads),
                    sub: "all time, all repos",
                  },
                ]
              : []),
          ]}
        />

        <Section
          title="Task data"
          meta="The Volumes are shared by both sites; the database is per site"
          className="span-12"
        >
          {rows.length === 0 ? (
            <p className="empty">
              No task data on the Volumes or in this database yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Task</TableHead>
                  <TableHead>Published here</TableHead>
                  <TableHead className="num">Hidden inputs</TableHead>
                  <TableHead className="num">Labels</TableHead>
                  {r2Synced && <TableHead>R2 backup</TableHead>}
                  <TableHead>Hugging Face</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const inputs = onVolume(r, INPUTS);
                  const labels = onVolume(r, LABELS);
                  const backup = [inR2(r, "inputs"), inR2(r, "labels")];
                  const repo = repoById.get(`${HF_ORG}/icaic-${r.task}`);
                  return (
                    <TableRow key={`${r.task}/${r.version}`}>
                      <TableCell>
                        {r.task}
                        <span className="sub">version {r.version}</span>
                      </TableCell>
                      <TableCell>
                        {r.publishedAt ? (
                          fmtStamp(r.publishedAt)
                        ) : (
                          <span className="dash">Not in this database</span>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {inputs ? (
                          fmtBytes(inputs.bytes)
                        ) : (
                          <Status tone="bad">Missing</Status>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {labels ? (
                          fmtBytes(labels.bytes)
                        ) : (
                          <Status tone="bad">Missing</Status>
                        )}
                      </TableCell>
                      {r2Synced && (
                        <TableCell>
                          {backup[0] && backup[1] ? (
                            <Status tone="ok">
                              {fmtBytes(backup[0].bytes + backup[1].bytes)}
                            </Status>
                          ) : (
                            <Status tone="warn">
                              {backup[0] || backup[1] ? "Partial" : "Missing"}
                            </Status>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        {!repos ? (
                          <span className="dash">No answer</span>
                        ) : !repo ? (
                          <Status tone="bad">No repo</Status>
                        ) : (
                          <>
                            <a
                              href={`https://huggingface.co/datasets/${repo.id}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {repo.id.split("/")[1]}
                            </a>
                            <span className="sub">
                              {fmtBytes(repo.mainSize)} ·{" "}
                              {r.hfRevision === null
                                ? `updated ${fmtAgo(new Date(repo.lastModified))}`
                                : repo.sha === r.hfRevision
                                  ? "matches this version"
                                  : "changed since this version"}
                            </span>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Section>

        <Section
          title="R2 bucket"
          meta="Free tier, per month"
          className="span-6"
        >
          {!r2Synced ? (
            <p className="empty">
              Not synced yet. The API lists the bucket every hour once it has{" "}
              <code>R2_ACCOUNT_ID</code>, <code>R2_ACCESS_KEY_ID</code>,{" "}
              <code>R2_SECRET_ACCESS_KEY</code> and <code>R2_BUCKET</code>.
            </p>
          ) : (
            <>
              <Plan
                used={size(r2)}
                limit={R2_FREE.bytes}
                format={fmtBytes}
                label="R2 storage of the free tier"
              />
              <h3 className="subhead">By folder</h3>
              <BarList
                rows={[...r2Prefixes].map(([prefix, p]) => ({
                  label: prefix,
                  value: p.bytes,
                  display: fmtBytes(p.bytes),
                  sub: plural(p.objects, "file"),
                }))}
                empty="The bucket is empty."
              />
            </>
          )}
          <h3 className="subhead">Requests this month</h3>
          {requests ? (
            <div className="kv-pair">
              <div>
                <p className="meta">
                  Writes and lists (class A): {fmtInt(requests.classA)}
                </p>
                <Plan
                  used={requests.classA}
                  limit={R2_FREE.classA}
                  format={(v) => fmtInt(v)}
                  label="R2 class A requests"
                />
              </div>
              <div>
                <p className="meta">
                  Reads (class B): {fmtInt(requests.classB)}
                </p>
                <Plan
                  used={requests.classB}
                  limit={R2_FREE.classB}
                  format={(v) => fmtInt(v)}
                  label="R2 class B requests"
                />
              </div>
            </div>
          ) : (
            <p className="empty">
              Shown once the API has a <code>CLOUDFLARE_API_TOKEN</code> with
              read access to Account Analytics.
            </p>
          )}
        </Section>

        <Section
          title="Hugging Face"
          meta={`Public repos in ${HF_ORG}`}
          className="span-6"
        >
          {!repos ? (
            <p className="empty">
              Hugging Face did not answer. The list is fetched again within the
              hour.
            </p>
          ) : (
            <BarList
              rows={[...repos]
                .sort((a, b) => b.mainSize - a.mainSize)
                .map((r) => ({
                  label: r.id.split("/")[1],
                  value: r.mainSize,
                  display: fmtBytes(r.mainSize),
                  sub: `${plural(r.downloadsAllTime, "download")}${r.private ? ", private" : ""}`,
                }))}
              empty={`No dataset repos in ${HF_ORG} yet.`}
            />
          )}
        </Section>
      </div>
    </>
  );
}
