"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Records each page the visitor opens, for the admin's Traffic screen. */
export function TrackViews() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    // The referrer only means something on the first page of a visit.
    const referrer = first.current ? document.referrer : "";
    first.current = false;
    const body = JSON.stringify({ path: pathname, referrer });
    navigator.sendBeacon(
      "/api/track",
      new Blob([body], { type: "application/json" }),
    );
  }, [pathname]);
  return null;
}
