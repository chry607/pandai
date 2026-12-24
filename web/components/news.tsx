"use client";
import { Bell as BellIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { markRead } from "@/app/(app)/notifications/actions";
import type { Unread } from "@/lib/notifications";

const NOTHING: Unread = { count: 0, bulletins: [] };
const Context = createContext({ news: NOTHING, clear: () => {} });

/**
 * Keeps the bell's number and shows announcements. The frame around the pages is not rendered again
 * when the page changes, so it asks by itself: on every new page, when somebody comes back to the
 * tab, and twice a minute while a contest runs.
 */
export function News({
  initial,
  live,
  children,
}: {
  initial: Unread;
  live: boolean;
  children: React.ReactNode;
}) {
  const [news, setNews] = useState(initial);
  const path = usePathname();
  const asked = useRef(path);
  const ask = useEffectEvent(async () => {
    if (document.visibilityState !== "visible") return;
    const res = await fetch("/notifications/unread").catch(() => null);
    // Signed out meanwhile: the answer is the welcome page.
    if (res?.ok && res.headers.get("content-type")?.includes("json"))
      setNews(await res.json());
  });
  useEffect(() => {
    if (asked.current !== path) ask();
    asked.current = path;
  }, [path]);
  useEffect(() => {
    const again = () => ask();
    const timer = live ? setInterval(again, 30_000) : undefined;
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [live]);
  return (
    <Context value={{ news, clear: () => setNews(NOTHING) }}>
      {children}
      {news.bulletins.length > 0 && (
        <Announcement
          key={news.bulletins.map((b) => b.id).join()}
          news={news}
          onRead={() =>
            setNews({
              count: news.count - news.bulletins.length,
              bulletins: [],
            })
          }
        />
      )}
    </Context>
  );
}

/** An announcement during a contest is worth an interruption: it can change what people are doing. */
function Announcement({ news, onRead }: { news: Unread; onRead: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    box.current?.showModal(); // which would put the focus on the link
    done.current?.focus();
  }, []);
  const list = news.bulletins;
  return (
    <dialog
      ref={box}
      className="bulletin"
      aria-labelledby="bulletin-title"
      onClose={() => {
        markRead(list.map((b) => b.id));
        onRead();
      }}
    >
      <h2 id="bulletin-title" className="title">
        {list.length === 1 ? "Announcement" : `${list.length} announcements`}
      </h2>
      <ul className="thread">
        {list.map((b) => (
          <li key={b.id}>
            <p>{b.text}</p>
          </li>
        ))}
      </ul>
      <div className="row between">
        <Link
          href={list[list.length - 1].href}
          className="link small"
          onClick={() => box.current?.close()}
        >
          All announcements
        </Link>
        <button
          ref={done}
          type="button"
          className="button primary"
          onClick={() => box.current?.close()}
        >
          Got it
        </button>
      </div>
    </dialog>
  );
}

export function Bell() {
  const n = useContext(Context).news.count;
  return (
    <Link
      href="/notifications"
      className="button plain icon bell"
      aria-label={n > 0 ? `Notifications, ${n} new` : "Notifications"}
      title="Notifications"
    >
      <BellIcon aria-hidden />
      {n > 0 && <b className="num">{n > 99 ? "99" : n}</b>}
    </Link>
  );
}

/** On the page that lists them: seeing them is reading them. */
export function ReadAll() {
  const { news, clear } = useContext(Context);
  const seen = useEffectEvent(() => {
    if (news.count > 0) markRead().then(clear);
  });
  useEffect(() => seen(), []);
  return null;
}
