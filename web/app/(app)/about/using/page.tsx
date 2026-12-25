import type { Metadata } from "next";
import { DocView } from "@/components/doc";
import { USING } from "@/lib/docs";

export const metadata: Metadata = { title: USING.title };

export default function UsingPage() {
  return (
    <DocView
      d={USING}
      next={{ href: "/problems", title: "pick your first problem" }}
    />
  );
}
