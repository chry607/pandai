import type { NextRequest } from "next/server";
import { findNames, findText } from "@/lib/reference";

/** What the field in the docs asks while somebody types. proxy.ts lets only signed-in people here. */
export function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  // The package somebody is reading about comes first.
  const here = request.nextUrl.searchParams.get("in") ?? "";
  // "only" keeps to it.
  const only = request.nextUrl.searchParams.has("only") ? here : "";
  const hits = [
    ...(here ? findNames(q, here, only ? 24 : 10) : []),
    ...(only ? [] : findNames(q)),
  ];
  if (hits.length < 8) hits.push(...findText(q, only, 12));
  return Response.json(
    [...new Map(hits.map((h) => [h.href, h])).values()].slice(0, 24),
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
