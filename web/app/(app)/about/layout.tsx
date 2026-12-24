import { Suspense } from "react";
import { ABOUT, contents, USING } from "@/lib/docs";
import { Contents } from "../syllabus/nav";

export default function AboutLayout({ children }: LayoutProps<"/about">) {
  return (
    <div className="docs">
      <nav className="docs-nav" aria-label="About PandAI">
        <Suspense>
          <Contents pages={contents([ABOUT, USING])} />
        </Suspense>
      </nav>
      {children}
    </div>
  );
}
