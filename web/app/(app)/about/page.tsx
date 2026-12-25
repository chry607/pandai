import type { Metadata } from "next";
import { DocView } from "@/components/doc";
import { ABOUT, USING } from "@/lib/docs";

export const metadata: Metadata = { title: ABOUT.title };

export default function AboutPage() {
  return <DocView d={ABOUT} next={USING} />;
}
