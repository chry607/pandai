import "server-only";
import { auth } from "@/lib/auth/server";

/** `status`: the API's own, when it answered with a refusal. */
type Failed = { ok: false; error: string; status?: number };
export type ApiResult<T> = { ok: true; data: T } | Failed;
type Init = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown };

/** The API writes its refusals for people ("the contest is over"): shown as sentences. */
const sentence = (s: string) =>
  s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".");

async function send(path: string, init: Init): Promise<ApiResult<Response>> {
  const base = process.env.API_URL;
  if (!base) return { ok: false, error: "This site has no API_URL set." };
  const { data, error } = await auth.token();
  if (error || !data?.token)
    return { ok: false, error: "Your sign-in has expired. Sign in again." };
  // Render's free plan sleeps; the first request can take most of a minute. The limit is on the
  // answer starting, not on how long a file takes to download.
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), 90_000);
  let res: Response;
  try {
    res = await fetch(base.replace(/\/$/, "") + path, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${data.token}`,
        ...(init.body !== undefined && { "Content-Type": "application/json" }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: wait.signal,
    });
  } catch (e) {
    console.error("API unreachable", path, e);
    return {
      ok: false,
      error: "The platform API did not answer. Try again in a minute.",
    };
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return { ok: true, data: res };
  const body = await res.json().catch(() => null);
  const detail =
    typeof body?.detail === "string" ? body.detail : res.statusText;
  console.warn("API refused", path, res.status, detail);
  return { ok: false, error: sentence(detail), status: res.status };
}

/**
 * Calls the platform API (Render) as the signed-in user, with their Neon Auth JWT. Whatever needs
 * the R2 keys or the Modal token lives there.
 */
export async function callApi<T>(
  path: string,
  init: Init = {},
): Promise<ApiResult<T>> {
  const r = await send(path, init);
  return r.ok ? { ok: true, data: (await r.data.json()) as T } : r;
}

/**
 * Render's free plan puts the API to sleep after 15 minutes without a request, and waking takes
 * about a minute. Opening the site starts that minute early. It also gets a contest that ended
 * meanwhile scored: the API does that when it wakes.
 */
export async function wakeApi() {
  if (!process.env.API_URL) return;
  // The request has to arrive; nobody waits for the answer.
  await fetch(process.env.API_URL, {
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {});
}

/** A plain page for a download that did not work. */
export const downloadFailed = (what: string, { error, status }: Failed) =>
  new Response(`${what} could not be downloaded. ${error}`, {
    status: status ?? 502,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

/** A file from the API, passed on to the browser as it arrives. */
export async function fileFromApi(path: string, what: string) {
  const r = await send(path, {});
  if (!r.ok) return downloadFailed(what, r);
  const headers = new Headers();
  for (const name of [
    "content-type",
    "content-disposition",
    "content-length",
  ]) {
    const value = r.data.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(r.data.body, { headers });
}
