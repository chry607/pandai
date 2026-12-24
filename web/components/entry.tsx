import { register, withdraw } from "@/app/(app)/contests/actions";
import type { Contest, Entry } from "@/lib/play";
import type { User } from "@/lib/user";
import { ActionButton } from "./action-button";

/** How I take part in an individual contest. Mine to change until I submit. */
export function EntryNote({
  me,
  c,
  who,
}: {
  me: User;
  c: Contest;
  who: Entry;
}) {
  const button = (
    label: string,
    action: Parameters<typeof ActionButton>[0]["action"],
    className?: string,
  ) => (
    <ActionButton
      key={label}
      action={action}
      label={label}
      busy="Saving…"
      className={className}
    />
  );
  const [text, ...buttons] =
    who.official === null
      ? me.isSetter
        ? [
            "You can take part out of competition: everybody sees how you would place, and it changes nothing for them.",
            button(
              "Take part out of competition",
              register.bind(null, c.id, false),
            ),
          ]
        : [
            `Register, and the others see that you are in.${c.rated ? " The result counts for your rating." : ""} Your first submission registers you too.`,
            button(
              "Out of competition",
              register.bind(null, c.id, false),
              "button plain",
            ),
            button("Register", register.bind(null, c.id, true)),
          ]
      : [
          who.official
            ? "You are registered."
            : "You take part out of competition: a * on the leaderboard, no place and no rating.",
          button("Withdraw", withdraw.bind(null, c.id), "button plain"),
          !me.isSetter &&
            (who.official
              ? button(
                  "Go out of competition",
                  register.bind(null, c.id, false),
                )
              : button(
                  "Take part officially",
                  register.bind(null, c.id, true),
                )),
        ];
  return (
    <div className="note note-action">
      <p>{text}</p>
      <span className="row">{buttons}</span>
    </div>
  );
}
