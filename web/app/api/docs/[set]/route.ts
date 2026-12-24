import { packages, tree } from "@/lib/reference";

/** Everything in one package, for the tree beside its pages. proxy.ts lets only signed-in people here. */
export async function GET(
  _: Request,
  { params }: RouteContext<"/api/docs/[set]">,
) {
  const { set } = await params;
  if (!packages().some((s) => s.id === set))
    return new Response(null, { status: 404 });
  return Response.json(tree(set), {
    headers: { "Cache-Control": "private, max-age=3600" },
  });
}
