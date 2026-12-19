import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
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
  return (
    <LiveProfile
      userId={session.user.id}
      sealedQuery={await realtime.seal({ query: profileQuery(session.user.id) })}
    />
  );
}
