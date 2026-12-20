import type { Metadata } from "next";
import { Newsreader } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { currentBranch, requireAdmin } from "@/lib/admin";
import { SignOutButton } from "../sign-out-button";
import { AdminNav } from "./nav";
import "./admin.css";

// The welcome page's face, used here for the wordmark and page titles; text is Public Sans.
const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-newsreader",
});

export const metadata: Metadata = {
  title: "Admin · PandAI",
  robots: { index: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className={`admin ${newsreader.variable}`}>
      <header className="admin-bar">
        <div className="admin-bar-inner">
          <Link href="/admin" className="admin-brand">
            PandAI <span>admin</span>
          </Link>
          <AdminNav />
          <Suspense fallback={<span className="admin-who" />}>
            <Who />
          </Suspense>
        </div>
      </header>
      <main className="admin-main">{children}</main>
    </div>
  );
}

async function Who() {
  const admin = await requireAdmin();
  const branch = await currentBranch();
  return (
    <span className="admin-who">
      {/* Which database this site writes to: worth a glance before adding anyone. */}
      <span
        className="admin-branch"
        title="The Neon database branch this site is connected to"
      >
        {branch.name} database
      </span>
      <span>{admin.name ?? admin.studentNumber}</span>
      <SignOutButton className="link-button" />
    </span>
  );
}
