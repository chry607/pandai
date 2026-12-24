"use client";
import { usePathname } from "next/navigation";
import { Folding } from "@/components/folding";
import { RefSearch } from "@/components/ref-search";
import { type SetRow, Tree } from "./tree";

export function PackagesNav({ sets }: { sets: SetRow[] }) {
  return (
    <nav className="docs-nav" aria-label="Package docs">
      <RefSearch sets={sets} within={usePathname().split("/")[2]}>
        <Folding>{(close) => <Tree sets={sets} onOpen={close} />}</Folding>
      </RefSearch>
    </nav>
  );
}
