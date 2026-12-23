"use server";
import { refresh } from "next/cache";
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

/** Step 2, once the upload finished: publish on Modal. */
export async function startPublish(jobId: string): Promise<Done> {
  await requireSetter();
  const r = await callApi(`/admin/tasks/publish/${encodeURIComponent(jobId)}`, {
    method: "POST",
  });
  return r.ok ? { ok: true } : r;
}

/** Asks the API for a running job's state; the API records the result once Modal is done. */
export async function checkJob(jobId: string): Promise<string | null> {
  await requireSetter();
  const r = await callApi<{ status: string }>(
    `/admin/tasks/publish/${encodeURIComponent(jobId)}`,
  );
  return r.ok ? r.data.status : null;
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
