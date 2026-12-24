"use server";
import { createHash, randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { pool } from "@/lib/db";
import { requireUser } from "@/lib/user";
import type { Done } from "../actions";

export type TokenResult =
  { ok: true; token: string; name: string } | { ok: false; error: string };

/** A personal token for `pandai login`, as api/auth.py makes them: shown once, stored as sha256. */
export async function createToken(form: FormData): Promise<TokenResult> {
  const me = await requireUser();
  const name = String(form.get("name") ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!name || name.length > 60)
    return {
      ok: false,
      error: "Name the computer (up to 60 characters), e.g. “laptop”.",
    };
  const token = "icaic_" + randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  await pool.query(
    "insert into api_tokens (user_id, token_hash, name) values ($1, $2, $3)",
    [me.id, hash, name],
  );
  refresh();
  return { ok: true, token, name };
}

export async function revokeToken(id: string): Promise<Done> {
  const me = await requireUser();
  if (!/^\d{1,15}$/.test(id)) return { ok: false, error: "No such token." };
  await pool.query(
    "update api_tokens set revoked_at = now() where id = $1 and user_id = $2 and revoked_at is null",
    [id, me.id],
  );
  refresh();
  return { ok: true };
}
