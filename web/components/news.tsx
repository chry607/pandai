"use client";
import { Bell as BellIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { markRead } from "@/app/(app)/notifications/actions";
import type { Ending, Unread } from "@/lib/notifications";

const NOTHING: Unread = { count: 0, bulletins: [], endings: [] };
const Context = createContext(NOTHING);
const READ = "pandai:read";
/** This browser has shown that this contest is over. */
const shown = (id: string) => `pandai:ended:${id}`;

/** What is new. With a path: once what that page shows counts as read. */
async function ask(path?: string): Promise<Unread | null> {
  const res = await fetch("/notifications/unread", {
    ...(path !== undefined && {
      method: "POST",
      body: JSON.stringify({ path }),
    }),
  }).catch(() => null);
  // Signed out meanwhile: the answer is the welcome page.
  return res?.ok && res.headers.get("content-type")?.includes("json")
    ? res.json()
    : null;
}

/**
 * Keeps the bell's number, shows announcements, and says when a contest I am in has ended. The frame around the pages is not rendered again
 * when the page changes, so it asks by itself: on every new page, when somebody comes back to the
 * tab, and twice a minute while a contest runs. Opening a page reads the notifications that lead to it.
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
  const [over, setOver] = useState<Ending>();
  const path = usePathname();
  const latest = useRef(0);
  const update = async (path?: string) => {
    const turn = ++latest.current;
    const now = await ask(path);
    if (!now || turn !== latest.current) return; // an older answer may come later
    setNews(now);
    setOver(
      now.endings.find(
        (c) => c.left <= 0 && !localStorage.getItem(shown(c.id)),
      ),
    );
  };
  const opened = useEffectEvent((path: string) => {
    // The list marks its own once it shows them, so that what is new still stands out there.
    update(path === "/notifications" ? undefined : path);
  });
  useEffect(() => opened(path), [path]);
  const look = useEffectEvent(() => {
    if (document.visibilityState === "visible") update();
  });
  useEffect(() => {
    const again = () => look();
    const timer = live ? setInterval(again, 30_000) : undefined;
    document.addEventListener("visibilitychange", again);
    window.addEventListener(READ, again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener(READ, again);
    };
  }, [live]);
  // Asked again at the very end, also in a tab in the background. The server's word counts: a
  // contest can have been made longer meanwhile.
  const ended = useEffectEvent(() => update());
  useEffect(() => {
    const left = news.endings.map((c) => c.left).filter((ms) => ms > 0);
    if (left.length === 0) return;
    const timer = setTimeout(() => ended(), Math.min(...left) + 500);
    return () => clearTimeout(timer);
  }, [news]);
  return (
    <Context value={news}>
      {children}
      {news.bulletins.length > 0 && (
        <Announcement
          key={news.bulletins.map((b) => b.id).join()}
          news={news}
          onRead={() =>
            setNews({
              ...news,
              count: news.count - news.bulletins.length,
              bulletins: [],
            })
          }
        />
      )}
      {over && news.bulletins.length === 0 && (
        <Ended
          key={over.id}
          c={over}
          onRead={() => {
            localStorage.setItem(shown(over.id), "1");
            setOver(undefined);
          }}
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

function Ended({ c, onRead }: { c: Ending; onRead: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    box.current?.showModal();
    done.current?.focus();
  }, []);
  return (
    <dialog
      ref={box}
      className="bulletin"
      aria-labelledby="ended-title"
      onClose={onRead}
    >
      <h2 id="ended-title" className="title">
        The contest has ended
      </h2>
      <p>
        {c.title} is over.{" "}
        {c.final
          ? "The final scores are on the leaderboards."
          : "What was sent in time is still graded. After that, the leaderboards show the final scores."}
      </p>
      <div className="row between">
        <Link
          href={`/contests/${c.id}/leaderboard`}
          className="link small"
          onClick={() => box.current?.close()}
        >
          See the leaderboards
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
  const n = useContext(Context).count;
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

/**
 * On the page that lists them: seeing them is reading them. The button also takes their marks away.
 * Pages are not inside <News>, which is the bar's, so it hears of this by an event.
 */
export function ReadAll({ fresh }: { fresh: boolean }) {
  const router = useRouter();
  const read = async () => {
    await ask("/notifications");
    window.dispatchEvent(new Event(READ));
  };
  const seen = useEffectEvent(read);
  useEffect(() => {
    seen();
  }, []);
  if (!fresh) return null;
  return (
    <button
      type="button"
      className="button small"
      style={{ justifySelf: "start", alignSelf: "start" }}
      onClick={async () => {
        await read();
        router.refresh();
      }}
    >
      Mark all as read
    </button>
  );
}
