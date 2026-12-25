import { callApi } from "@/lib/api";
import { requireUser } from "@/lib/user";

/** A submission's state; asking makes the API record the result once the judge is done. */
export async function GET(
  _: Request,
  { params }: RouteContext<"/submissions/[id]/status">,
) {
  await requireUser();
  const { id } = await params;
  const r = await callApi<{ status: string }>(
    `/submissions/${encodeURIComponent(id)}`,
  );
  return Response.json(r.ok ? r.data.status : null, {
    headers: { "Cache-Control": "no-store" },
  });
}
