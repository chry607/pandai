"use client";
import {
  createRealtimeClient,
  type SealedLiveQuery,
} from "@neon/realtime/client";
import { RealtimeProvider, useLiveQuery } from "@neon/realtime-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { authClient } from "@/lib/auth/client";
import type { Profile } from "@/lib/realtime";

export function LiveProfile(props: {
  userId: string;
  initial: Profile;
  sealedQuery: SealedLiveQuery<Profile>;
}) {
  // One client per page load, created in the browser; the server-render copy never connects.
  const [client] = useState(() =>
    createRealtimeClient({ url: process.env.NEXT_PUBLIC_NEON_REALTIME_URL! }),
  );
  return (
    <RealtimeProvider client={client}>
      <Profile {...props} />
    </RealtimeProvider>
  );
}

function Profile({
  userId,
  initial,
  sealedQuery,
}: {
  userId: string;
  initial: Profile;
  sealedQuery: SealedLiveQuery<Profile>;
}) {
  const router = useRouter();
  const [query] = useState(sealedQuery);
  const refreshQuery = useCallback(async () => {
    const res = await fetch("/api/live/profile", {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) throw new Error(`Renewal failed: ${res.status}`);
    return (await res.json()) as SealedLiveQuery<Profile>;
  }, [userId]);
  // The server already knows the profile: show it at once, and let the live query only bring
  // changes. A browser that cannot reach Realtime still sees the page instead of "Loading…".
  const [initialData] = useState(() => [initial]);
  const { data, status, error } = useLiveQuery(query, {
    refreshQuery,
    initialData,
  });

  if (status === "error")
    return <p role="alert">Live updates stopped: {error.message}</p>;
  if (data === undefined) return <p>Loading profile…</p>;
  const me = data[0];
  return (
    <div className="flex flex-col gap-3">
      <p>
        Signed in as <strong data-testid="live-name">{me?.name}</strong> (
        {me?.email})
      </p>
      <form
        className="flex gap-2"
        action={async (f) => {
          await authClient.updateUser({ name: String(f.get("name")) }); // the live query shows the new name
        }}
      >
        <input
          name="name"
          required
          placeholder="New display name"
          className="rounded border p-2"
        />
        <button className="rounded border px-4 py-2">Rename</button>
      </form>
      <button
        className="self-start rounded border px-4 py-2"
        onClick={async () => {
          await authClient.signOut();
          router.replace("/");
          router.refresh();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
