"use client";
import type { RealtimeClient, SealedLiveQuery } from "@neon/realtime/client";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { markWatched } from "./motion";

/** One row of the live query (app/(app)/live/route.ts). */
export type Graded = { id: string; status: string };

const POLL_MS = 5000;
const POLL_LIVE_MS = 30_000; // Neon announces results; asking also keeps the API awake to record them

/** Signed out, the answer is the welcome page instead of JSON. */
async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok || !res.headers.get("content-type")?.includes("json"))
    throw new Error(`no answer from ${path}`);
  return res.json();
}

const watchTab = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};

/**
 * While something is being graded, or `always`, Neon Realtime tells when a submission changes and
 * the page's data is loaded again. Without Realtime (the local demo), or when it fails, it asks
 * every few seconds. A tab nobody looks at does neither, and catches up when somebody returns.
 */
export function LiveClient({
  url,
  waiting,
  always,
}: {
  url?: string;
  waiting: Graded[];
  always: boolean;
}) {
  const router = useRouter();
  const seen = useSyncExternalStore(
    watchTab,
    () => document.visibilityState === "visible",
    () => true,
  );
  const known = useRef(new Map<string, string>());
  const listed = useRef(false); // the live query has answered once
  const live = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const on = seen && (always || waiting.length > 0);

  /** `whole`: these are all rows of the live query, so one that is not known yet is new. */
  const compare = useEffectEvent((rows: Graded[], whole: boolean) => {
    const before = new Map(waiting.map((w) => [w.id, w.status]));
    for (const [id, status] of known.current) before.set(id, status);
    let changed = false;
    for (const { id, status } of rows) {
      const was = before.get(id);
      if (was === undefined ? whole && listed.current : was !== status) {
        changed = true;
        if (status === "done") markWatched(id);
      }
      known.current.set(id, status);
    }
    if (whole) listed.current = true;
    if (changed) router.refresh();
  });

  const catchUp = useEffectEvent(() => router.refresh());
  const hidden = useRef(false);
  useEffect(() => {
    if (seen && hidden.current) catchUp();
    hidden.current = !seen;
    // Leaving the page hides it too: Next.js keeps it, and shows it again as it was.
    return () => {
      hidden.current = true;
    };
  }, [seen]);

  useEffect(() => {
    if (!on || !url) return;
    let client: RealtimeClient | undefined;
    let again: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const stop = () => {
      stopped = true;
      live.current = false;
      clearTimeout(again);
      client?.close();
    };
    const retry = () => {
      stop();
      again = setTimeout(() => setAttempt((n) => n + 1), 30_000);
    };
    import("@neon/realtime/client")
      .then(({ createRealtimeClient }) => {
        if (stopped) return;
        client = createRealtimeClient({ url });
        const results = client.subscribe<Graded>({
          sealer: {
            seal: () =>
              json<SealedLiveQuery<Graded>>("/live", { method: "POST" }),
          },
        });
        results.onChange(({ status, data }) => {
          if (stopped) return;
          live.current = status === "live";
          if (status === "error") retry();
          else if (status === "live" && data) compare([...data], true);
        });
        results.autoRenew();
      })
      .catch(retry);
    return stop;
  }, [on, url, attempt]);

  const ask = useEffectEvent(async () => {
    const rows = await Promise.all(
      waiting.slice(0, 3).map(async ({ id }) => ({
        id,
        status: await json<string | null>(`/submissions/${id}/status`).catch(
          () => null,
        ),
      })),
    );
    compare(
      rows.filter((r): r is Graded => r.status !== null),
      false,
    );
  });
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let last = Date.now();
    const poll = async () => {
      if (!live.current || Date.now() - last >= POLL_LIVE_MS) {
        await ask();
        last = Date.now();
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [on]);
  return null;
}
