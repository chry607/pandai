import { fileFromApi } from "@/lib/api";
import { requireSetter } from "@/lib/setter";

/** A published version's package zip. It holds the hidden data, so only problem setters get it. */
export async function GET(
  request: Request,
  ctx: RouteContext<"/setter/problems/[id]/package">,
) {
  await requireSetter();
  const { id } = await ctx.params;
  const version = new URL(request.url).searchParams.get("version");
  const q =
    version && /^[0-9a-f]{16}$/.test(version) ? `?version=${version}` : "";
  return fileFromApi(
    `/admin/tasks/${encodeURIComponent(id)}/package${q}`,
    "The package",
  );
}
