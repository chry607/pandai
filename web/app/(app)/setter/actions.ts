"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { callApi } from "@/lib/api";
import { requireSetter } from "@/lib/setter";
import type { Done } from "../actions";

const MAX_ZIP = 5 * 2 ** 30; // api/publish.py MAX_ZIP: R2's limit for one PUT

export type Upload =
  | { ok: true; jobId: string; url: string; headers: Record<string, string> }
  | { ok: false; error: string };

/** Step 1: a publish job and a presigned URL the browser PUTs the zip to (private R2). */
export async function createUpload(sizeBytes: number): Promise<Upload> {
  await requireSetter();
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_ZIP)
    return { ok: false, error: "The zip must be between 1 byte and 5 GB." };
  const r = await callApi<{
    job_id: string;
    upload_url: string;
    headers: Record<string, string>;
  }>("/admin/tasks/uploads", {
    method: "POST",
    body: { size_bytes: sizeBytes },
  });
  if (!r.ok) return r;
  return {
    ok: true,
    jobId: r.data.job_id,
    url: r.data.upload_url,
    headers: r.data.headers,
  };
}

export type Started = Done | { ok: false; error: string; ask: true };

/**
 * Step 2, once the upload finished: publish on Modal. `update`: the problem it must be a new version
 * of. `ask`: it would replace a problem or looks like another one, so it waits for `confirmed`.
 */
export async function startPublish(
  jobId: string,
  update: string | null,
  confirmed: boolean,
): Promise<Started> {
  await requireSetter();
  const query = new URLSearchParams();
  if (update) query.set("update", update);
  if (confirmed) query.set("confirm", "true");
  const r = await callApi(
    `/admin/tasks/publish/${encodeURIComponent(jobId)}?${query}`,
    { method: "POST" },
  );
  if (r.ok) return { ok: true };
  return r.status === 428
    ? { ok: false, error: r.error, ask: true }
    : { ok: false, error: r.error };
}

/** Asks the API for a running job's state; the API records the result once Modal is done. */
export async function checkJob(jobId: string): Promise<string | null> {
  await requireSetter();
  const r = await callApi<{ status: string }>(
    `/admin/tasks/publish/${encodeURIComponent(jobId)}`,
  );
  return r.ok ? r.data.status : null;
}

/** Nobody can use it any more; its results stay (api/publish.py delete_task). */
export async function deleteProblem(taskId: string): Promise<Done> {
  await requireSetter();
  const r = await callApi(`/admin/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
  });
  if (!r.ok) return r;
  redirect("/setter");
}

export async function restoreProblem(taskId: string): Promise<Done> {
  await requireSetter();
  const r = await callApi(
    `/admin/tasks/${encodeURIComponent(taskId)}/restore`,
    { method: "POST" },
  );
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** Some of the bank's ticked problems at a time (pick.tsx): how many it worked for, and why not for the others. */
export async function changeSeveral(ids: string[], change: "open" | "delete") {
  await requireSetter();
  if (!Array.isArray(ids) || ids.length > 10)
    throw new Error("Change up to 10 problems at a time.");
  const answers = await Promise.all(
    ids.map((id) =>
      change === "delete"
        ? callApi(`/admin/tasks/${encodeURIComponent(String(id))}`, {
            method: "DELETE",
          })
        : callApi(`/admin/tasks/${encodeURIComponent(String(id))}/open`, {
            method: "POST",
          }),
    ),
  );
  refresh();
  return {
    done: answers.filter((r) => r.ok).length,
    wrong: answers.flatMap((r, i) =>
      r.ok ? [] : [{ id: ids[i], why: r.error }],
    ),
  };
}

/** Shows a problem to students. There is no way back: they can download its hidden inputs. */
export async function openForPractice(taskId: string): Promise<Done> {
  await requireSetter();
  const r = await callApi(`/admin/tasks/${encodeURIComponent(taskId)}/open`, {
    method: "POST",
  });
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}
