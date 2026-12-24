"use client";
import { useEffect } from "react";
import { applyLook, lookCookie, type Prefs } from "@/lib/prefs";

const SYSTEM = [
  "(prefers-color-scheme: light)",
  "(prefers-reduced-motion: reduce)",
];

/**
 * Brings the look somebody chose to this device: into the cookie that the script in the page's head
 * reads, and onto the page. Follows the device while it is set to do so.
 */
export function Look({
  theme,
  accent,
  motion,
}: Pick<Prefs, "theme" | "accent" | "motion">) {
  useEffect(() => {
    document.cookie = lookCookie({ theme, accent, motion });
    const apply = () => {
      applyLook();
      // The browser's own bar on phones.
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", getComputedStyle(document.body).background);
    };
    apply();
    const queries = SYSTEM.map((q) => matchMedia(q));
    for (const q of queries) q.addEventListener("change", apply);
    return () => {
      for (const q of queries) q.removeEventListener("change", apply);
    };
  }, [theme, accent, motion]);
  return null;
}
