import { NextResponse } from "next/server";
import { callApi, downloadFailed } from "@/lib/api";
import { requireUser } from "@/lib/user";

/** The submitted file, through a short-lived storage link (its author and problem setters). */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/submissions/[id]/file">,
) {
  await requireUser();
  const { id } = await ctx.params;
  const r = await callApi<{ url: string }>(
    `/submissions/${encodeURIComponent(id)}/file`,
  );
  if (!r.ok) return downloadFailed("The file", r);
  return NextResponse.redirect(r.data.url);
}
