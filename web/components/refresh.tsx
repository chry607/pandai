"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markWatched } from "./motion";

/** Reloads the page's data now and then, while somebody is looking at it. */
export function Refresh({ every = 30_000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(refresh, every);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [every, router]);
  return null;
}

/** Asks about something the judge is working on until its state changes, then shows the new one. */
export function WaitFor({
  id,
  status,
  ask,
}: {
  id: string;
  status: string;
  /** Answers the current state; null when it could not be asked. */
  ask: (id: string) => Promise<string | null>;
}) {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      const now = await ask(id).catch(() => null);
      if (stopped) return;
      if (now !== null && now !== status) {
        markWatched(id);
        router.refresh();
      }
      timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, status, ask, router]);
  return null;
}
