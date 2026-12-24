"use client";
import { Star } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { setFriend } from "@/app/(app)/people/actions";

/** A star to fill: this person is on my list of friends. */
export function FriendStar({
  id,
  name,
  friend,
  label = false,
}: {
  id: number;
  name: string;
  friend: boolean;
  /** With words, for the profile. */
  label?: boolean;
}) {
  const [on, setOn] = useOptimistic(friend);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className={label ? "button star" : "button plain icon star"}
      aria-pressed={on}
      aria-label={label ? undefined : `${name} is a friend`}
      title={on ? "Remove from friends" : "Add to friends"}
      onClick={() =>
        start(async () => {
          setOn(!on);
          await setFriend(id, !on);
        })
      }
    >
      <Star aria-hidden />
      {label && (on ? "Friend" : "Add friend")}
    </button>
  );
}
