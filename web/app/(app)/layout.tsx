import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Suspense, ViewTransition } from "react";
import { Sky, TimeLeft } from "@/components/clock";
import { MenuSheet, Nav, type NavGroup, SignOut } from "@/components/shell";
import { currentBranch, ROLE_LABEL } from "@/lib/admin";
import { wakeApi } from "@/lib/api";
import { HOME } from "@/lib/home";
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
        <Suspense fallback={<Frame>{null}</Frame>}>
          <Shell />
        </Suspense>
        <main className="main">{children}</main>
      </div>
    </ViewTransition>
  );
}

function Frame({
  home = "/",
  top,
  children,
}: {
  home?: string;
  top?: React.ReactNode;
  children: React.ReactNode;
}) {
  const wordmark = (
    <Link href={home} className="wordmark" aria-label="PandAI, home">
      Pand<i>AI</i>
    </Link>
  );
  return (
    <>
      <header className="top" style={{ viewTransitionName: "top" }}>
        {wordmark}
        {top}
        <MenuSheet>
          <div className="side">
            {wordmark}
            {children}
          </div>
        </MenuSheet>
      </header>
      <aside className="side" style={{ viewTransitionName: "side" }}>
        {wordmark}
        {children}
      </aside>
    </>
  );
}

async function menu(me: User): Promise<NavGroup[]> {
  const groups: NavGroup[] = [
    {
      title: "Arena",
      items: [
        { href: "/home", label: "Home" },
        { href: "/problems", label: "Problems" },
        { href: "/contests", label: "Contests" },
        { href: "/submissions", label: "Submissions" },
        { href: "/tokens", label: "Command line" },
      ],
    },
  ];
  if (me.isSetter)
    groups.push({
      title: "Problem setting",
      items: [
        { href: "/setter", label: "Problem bank" },
        { href: "/setter/contests", label: "Set contests" },
        { href: "/setter/upload", label: "Publish" },
      ],
    });
  if (me.isAdmin)
    groups.push({
      // Which database this site writes to: worth a glance before changing anything.
      title: `Admin, ${(await currentBranch()).name} database`,
      items: [
        { href: "/admin", label: "Overview" },
        { href: "/admin/users", label: "People" },
        { href: "/admin/modal", label: "Judge" },
        { href: "/admin/traffic", label: "Traffic" },
        { href: "/admin/storage", label: "Storage" },
        { href: "/admin/database", label: "Database" },
      ],
    });
  return groups;
}

async function Shell() {
  const me = await requireUser();
  after(wakeApi);
  const [groups, c] = await Promise.all([menu(me), liveContest()]);
  const now = new Date();
  const running = c && phase(c, now) === "running";
  const left = c && (
    <TimeLeft
      to={(running ? c.end_at : c.start_at).toISOString()}
      now={now.toISOString()}
    />
  );
  return (
    <Frame
      home={HOME[me.role] ?? "/home"}
      top={
        running && (
          <Link href={`/contests/${c.id}`} className="top-live">
            {left} left
          </Link>
        )
      }
    >
      <Nav groups={groups} />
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
          <span>{me.name ?? me.studentNumber}</span>
          <span>{ROLE_LABEL[me.role]}</span>
          <SignOut className="button plain icon" />
        </div>
      </div>
    </Frame>
  );
}
