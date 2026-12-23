import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser, type User } from "@/lib/user";

/**
 * The signed-in problem setter (or admin), or a redirect (signed out) / 404 (anyone else).
 * Every setter page and server action calls this itself.
 */
export const requireSetter = cache(async (): Promise<User> => {
  const me = await requireUser();
  if (!me.isSetter) notFound();
  return me;
});
