"use client";
import { useEffect } from "react";

/** Goes to the part the address names. The browser looks for it before a streamed page has it. */
export function ToHash() {
  useEffect(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return null;
}
