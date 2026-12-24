import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Suspense, ViewTransition } from "react";
import { Sky, TimeLeft } from "@/components/clock";
import { Look } from "@/components/look";
import { Bell, News } from "@/components/news";
import {
  BarNav,
  Flyout,
  MenuSheet,
  Nav,
  type NavGroup,
  SearchBox,
  SignOut,
  Sun,
} from "@/components/shell";
import { Avatar } from "@/components/who";
import { currentBranch, ROLE_LABEL } from "@/lib/admin";
import { wakeApi } from "@/lib/api";
import { HOME } from "@/lib/home";
import { unread } from "@/lib/notifications";
import { liveContest, phase } from "@/lib/play";
import { requireUser, type User } from "@/lib/user";

export const metadata: Metadata = {
  title: { template: "%s · PandAI", default: "PandAI" },
  robots: { index: false },
};

/** One frame for everyone who is signed in; the menu grows with the role. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    // Plays on signing in and out only: React moves the outermost part that comes or goes.
    <ViewTransition enter="swap" exit="swap" default="none">
      <div className="app">
        <Suspense fallback={<Frame />}>
          <Shell />
        </Suspense>
        <main className="main">{children}</main>
      </div>
    </ViewTransition>
  );
}

/** The bar on top. On small screens the pages are in a sheet instead. */
function Frame({
  home = "/",
  children,
}: {
  home?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="top">
      <Link href={home} className="wordmark" aria-label="PandAI, home">
        Pand<i>AI</i>
        {home === "/home" && <Sun at={["/home"]} />}
      </Link>
      {children}
    </header>
  );
}

/** What the bar shows. A group with a short name is a menu in it. */
async function menu(me: User): Promise<NavGroup[]> {
  const groups: NavGroup[] = [
    {
      title: "Practise",
      items: [
        { href: "/problems", label: "Problems" },
        { href: "/plans", label: "Study plans" },
        { href: "/syllabus", label: "Syllabus" },
      ],
    },
    {
      title: "Compete",
      items: [
        { href: "/contests", label: "Contests" },
        { href: "/ranking", label: "Ranking" },
      ],
    },
    { title: "Talk", items: [{ href: "/forum", label: "Forum" }] },
  ];
  if (me.isSetter)
    groups.push({
      title: "Problem setting",
      short: "Setter",
      items: [
        { href: "/setter", label: "Problem bank" },
        { href: "/setter/contests", label: "Set contests" },
        { href: "/setter/upload", label: "Publish" },
        { href: "/setter/deleted", label: "Deleted problems" },
      ],
    });
  if (me.isAdmin)
    groups.push({
      // Which database this site writes to: worth a glance before changing anything.
      title: `Admin, ${(await currentBranch()).name} database`,
      short: "Admin",
      items: [
        { href: "/admin", label: "Overview" },
        { href: "/admin/users", label: "People" },
        { href: "/admin/modal", label: "Judge" },
        { href: "/admin/traffic", label: "Traffic" },
        { href: "/admin/storage", label: "Storage" },
        { href: "/admin/database", label: "Database" },
      ],
    });
  groups.push({
    title: "PandAI",
    items: [{ href: "/about", label: "About" }],
  });
  return groups;
}

async function Shell() {
  const me = await requireUser();
  after(wakeApi);
  const [groups, c, news] = await Promise.all([
    menu(me),
    liveContest(),
    unread(me),
  ]);
  const now = new Date();
  const running = c !== undefined && phase(c, now) === "running";
  const left = c && (
    <TimeLeft
      to={(running ? c.end_at : c.start_at).toISOString()}
      now={now.toISOString()}
    />
  );
  const home = HOME[me.role] ?? "/home";
  // Behind one's picture: what is one's own. The wordmark leads a student to /home already.
  const mine = [
    ...(home === "/home" ? [] : [{ href: "/home", label: "Home" }]),
    { href: "/submissions", label: "Submissions" },
    { href: "/tokens", label: "Command line" },
    { href: "/account", label: "Your account" },
  ];
  const who = (
    <>
      <Avatar p={me} size={34} />
      <span>
        <span>{me.name}</span>
        <span>{ROLE_LABEL[me.role]}</span>
      </span>
    </>
  );
  const frame = (
    <Frame home={home}>
      <BarNav groups={groups} />
      <SearchBox />
      {c && (
        <Link
          href={`/contests/${c.id}`}
          className="top-live"
          title={c.title}
          data-later={!running || undefined}
          transitionTypes={["forward"]}
        >
          {running ? <>{left} left</> : <>Contest in {left}</>}
        </Link>
      )}
      <Bell />
      <Flyout
        className="top-me"
        name={`Your account, ${me.name}`}
        label={
          <>
            <Avatar p={me} size={30} />
            <Sun at={mine.map((i) => i.href)} />
          </>
        }
      >
        <p className="side-me">{who}</p>
        {mine.map((i) => (
          <Link key={i.href} href={i.href}>
            {i.label}
          </Link>
        ))}
        <SignOut>Sign out</SignOut>
      </Flyout>
      <MenuSheet>
        <div className="side">
          <SearchBox />
          <Nav groups={[...groups, { title: "You", items: mine }]} />
          <div className="side-foot">
            {c && (
              <Link
                href={`/contests/${c.id}`}
                className="live"
                transitionTypes={["forward"]}
              >
                <strong>{c.title}</strong>
                {running && (
                  <Sky
                    mini
                    start={c.start_at.toISOString()}
                    end={c.end_at.toISOString()}
                    now={now.toISOString()}
                  />
                )}
                <span className="live-line">
                  {running ? "Running" : "Starts in"}
                  <span>
                    {left}
                    {running && " left"}
                  </span>
                </span>
              </Link>
            )}
            <div className="side-user">
              <Link href="/account" className="side-me" title="Your account">
                {who}
              </Link>
              <SignOut className="button plain icon" />
            </div>
          </div>
        </div>
      </MenuSheet>
    </Frame>
  );
  return (
    <News initial={news} live={running}>
      {frame}
      <Look
        theme={me.prefs.theme}
        accent={me.prefs.accent}
        motion={me.prefs.motion}
      />
    </News>
  );
}
