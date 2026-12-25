import { NextResponse } from "next/server";
import { callApi, downloadFailed } from "@/lib/api";
import { requireUser } from "@/lib/user";

/** The problem's kit. Asking the API first makes the kit public when its problem has just opened. */
export async function GET(
  request: Request,
  ctx: RouteContext<"/problems/[id]/kit">,
) {
  await requireUser();
  const { id } = await ctx.params;
  const contest = new URL(request.url).searchParams.get("contest");
  const r = await callApi<{
    kit_zip: string | null;
    hf_repo: string;
    hf_revision: string;
  }>(
    `/tasks/${encodeURIComponent(id)}${contest && /^\d+$/.test(contest) ? `?contest=${contest}` : ""}`,
  );
  if (!r.ok) return downloadFailed("The kit", r);
  // Versions published before kits were zipped: their folder on Hugging Face.
  return NextResponse.redirect(
    r.data.kit_zip ??
      `https://huggingface.co/datasets/${r.data.hf_repo}/tree/${r.data.hf_revision}`,
  );
}
