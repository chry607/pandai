import { auth } from "@/lib/auth/server";

const handlers = auth.handler();

export const { GET, PUT, PATCH, DELETE } = handlers;

// Accounts are created by the admin in the database, never from the browser.
// The branch's "Disable Sign Up" setting is the real lock; this keeps the app's own proxy closed too.
export async function POST(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (path[0] === "sign-up") {
    return Response.json({ message: "Sign-up is disabled." }, { status: 403 });
  }
  return handlers.POST(request, context);
}
