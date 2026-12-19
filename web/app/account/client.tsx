"use client";
import { createRealtimeClient, type SealedLiveQuery } from "@neon/realtime/client";
import { RealtimeProvider, useLiveQuery } from "@neon/realtime-react";
import { useCallback, useState } from "react";
import { authClient } from "@/lib/auth/client";
import type { Profile } from "@/lib/realtime";

export function SignInForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(form: FormData, mode: "in" | "up") {
    setPending(true);
    setError(null);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    const { error } =
      mode === "up"
        ? await authClient.signUp.email({ email, password, name: email.split("@")[0] })
        : await authClient.signIn.email({ email, password });
    setPending(false);
    if (error) setError(error.message ?? "Sign-in failed");
    else window.location.reload(); // full load so the server renders the signed-in view
  }

  return (
    <form className="flex flex-col gap-3" action={(f) => submit(f, "in")}>
      <input name="email" type="email" required placeholder="Email" className="rounded border p-2" />
      <input name="password" type="password" required minLength={8} placeholder="Password" className="rounded border p-2" />
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className="rounded bg-black px-4 py-2 text-white">Sign in</button>
        <button disabled={pending} formAction={(f) => submit(f, "up")} className="rounded border px-4 py-2">Sign up</button>
      </div>
    </form>
  );
}

export function LiveProfile(props: { userId: string; sealedQuery: SealedLiveQuery<Profile> }) {
  // One client per page load, created in the browser; the server-render copy never connects.
  const [client] = useState(() => createRealtimeClient({ url: process.env.NEXT_PUBLIC_NEON_REALTIME_URL! }));
  return (
    <RealtimeProvider client={client}>
      <Profile {...props} />
    </RealtimeProvider>
  );
}

function Profile({ userId, sealedQuery }: { userId: string; sealedQuery: SealedLiveQuery<Profile> }) {
  const [query] = useState(sealedQuery);
  const refreshQuery = useCallback(async () => {
    const res = await fetch("/api/live/profile", { method: "POST", body: JSON.stringify({ userId }) });
    if (!res.ok) throw new Error(`Renewal failed: ${res.status}`);
    return (await res.json()) as SealedLiveQuery<Profile>;
  }, [userId]);
  const { data, status, error } = useLiveQuery(query, { refreshQuery });

  if (status === "error") return <p role="alert">Live updates stopped: {error.message}</p>;
  if (data === undefined) return <p>Loading profile…</p>;
  const me = data[0];
  return (
    <div className="flex flex-col gap-3">
      <p>
        Signed in as <strong data-testid="live-name">{me?.name}</strong> ({me?.email})
      </p>
      <form
        className="flex gap-2"
        action={async (f) => {
          await authClient.updateUser({ name: String(f.get("name")) }); // the live query shows the new name
        }}
      >
        <input name="name" required placeholder="New display name" className="rounded border p-2" />
        <button className="rounded border px-4 py-2">Rename</button>
      </form>
      <button
        className="self-start rounded border px-4 py-2"
        onClick={async () => {
          await authClient.signOut();
          window.location.reload();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
