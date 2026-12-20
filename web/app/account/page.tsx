import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { profileQuery, realtime } from "@/lib/realtime";
import { LiveProfile } from "./client";

export default function AccountPage() {
  return (
    <main className="mx-auto max-w-md p-8 font-sans">
      <h1 className="mb-6 text-2xl font-semibold">Account</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

// auth.getSession() reads cookies, so this part renders per request.
async function Account() {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/");
  const { rows } = await pool.query<{ must_set_password: boolean }>(
    "select must_set_password from users where email = lower($1)",
    [session.user.email],
  );
  if (rows[0]?.must_set_password) redirect("/set-password");
  return (
    <LiveProfile
      userId={session.user.id}
      initial={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
      }}
      sealedQuery={await realtime.seal({
        query: profileQuery(session.user.id),
      })}
    />
  );
}
