"use client";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition } from "react";
import { ActionButton } from "@/components/action-button";
import { Label } from "@/components/motion";
import { useForm } from "@/components/use-form";
import {
  createThread,
  deletePost,
  editPost,
  reply,
  setLike,
  setThread,
} from "./actions";

type Option = { id: string; title: string };

function Body({
  id,
  label,
  value,
  rows,
}: {
  id: string;
  label: string;
  value?: string;
  rows: number;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        name="body"
        className="input"
        rows={rows}
        maxLength={20_000}
        defaultValue={value}
        aria-describedby={`${id}-note`}
        required
      />
      <p id={`${id}-note`} className="field-note">
        Markdown works, with ```python for code and $…$ for maths. @name tells
        that person.
      </p>
    </div>
  );
}

export type ThreadValues = {
  id?: string;
  title: string;
  body: string;
  kind: string;
  task: string;
  contest: string;
};

export function ThreadForm({
  values,
  kinds,
  problems,
  contests,
}: {
  values: ThreadValues;
  kinds: Option[];
  problems: Option[];
  contests: Option[];
}) {
  const id = useId();
  const router = useRouter();
  const { result, pending, onSubmit } = useForm(
    values.id ? editPost.bind(null, values.id) : createThread,
  );
  const idle = values.id ? "Save" : "Post";
  const about = [
    ["task", "Problem", problems, values.task],
    ["contest", "Contest", contests, values.contest],
  ] as const;
  return (
    <form onSubmit={onSubmit} className="form">
      <div className="field">
        <label htmlFor={`${id}-title`}>Title</label>
        <input
          id={`${id}-title`}
          name="title"
          className="input"
          defaultValue={values.title}
          minLength={3}
          maxLength={150}
          required
        />
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor={`${id}-kind`}>Kind</label>
          <select
            id={`${id}-kind`}
            name="kind"
            className="input"
            defaultValue={values.kind}
          >
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.title}
              </option>
            ))}
          </select>
        </div>
        {about.map(([name, label, options, value]) => (
          <div key={name} className="field">
            <label htmlFor={`${id}-${name}`}>{label}</label>
            <select
              id={`${id}-${name}`}
              name={name}
              className="input"
              defaultValue={value}
            >
              <option value="">None</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <Body id={`${id}-body`} label="Text" value={values.body} rows={12} />
      <div className="row">
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Saving…" : idle}
            options={["Saving…", idle]}
          />
        </button>
        <button
          type="button"
          className="button plain"
          onClick={() => router.back()}
        >
          Cancel
        </button>
        {result?.ok === false && (
          <span role="alert" className="error-text">
            {result.error}
          </span>
        )}
      </div>
    </form>
  );
}

const REPLY = "reply-body";

export function ReplyForm({ thread }: { thread: string }) {
  const { result, pending, onSubmit } = useForm(reply.bind(null, thread), {
    clear: true,
  });
  return (
    <form onSubmit={onSubmit} className="form" style={{ gap: 14 }}>
      <Body id={REPLY} label="Your reply" rows={5} />
      <div className="row">
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Sending…" : "Reply"}
            options={["Sending…", "Reply"]}
          />
        </button>
        {result?.ok === false && (
          <span role="alert" className="error-text">
            {result.error}
          </span>
        )}
      </div>
    </form>
  );
}

/** What can be done with a post. `children` is its text, which an edit replaces in place. */
export function PostFrame({
  id,
  body,
  thread,
  likes,
  liked,
  mine,
  may,
  open,
  answerTo,
  children,
}: {
  id: string;
  body: string;
  /** The first post of a thread is edited on its own page. */
  thread: boolean;
  likes: number;
  liked: boolean;
  mine: boolean;
  /** I may change and delete it. */
  may: boolean;
  /** Replies are possible now. */
  open: boolean;
  /** Its author's handle. */
  answerTo: string | null;
  children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const field = useId();
  const router = useRouter();
  const { result, pending, onSubmit } = useForm(async (form) => {
    const r = await editPost(id, form);
    if (r.ok) setEditing(false);
    return r;
  });
  if (editing)
    return (
      <form onSubmit={onSubmit} className="form" style={{ gap: 14 }}>
        <Body id={field} label="Your post" value={body} rows={6} />
        <div className="row">
          <button
            type="submit"
            className="button primary small"
            disabled={pending}
          >
            {pending ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className="button plain small"
            onClick={() => setEditing(false)}
          >
            Cancel
          </button>
          {result?.ok === false && (
            <span role="alert" className="error-text">
              {result.error}
            </span>
          )}
        </div>
      </form>
    );
  return (
    <>
      {children}
      <div className="post-actions">
        <Like id={id} likes={likes} liked={liked} mine={mine} />
        {open && !mine && (
          <button
            type="button"
            className="button plain small"
            onClick={() => {
              const box = document.getElementById(REPLY);
              if (!(box instanceof HTMLTextAreaElement)) return;
              if (answerTo && !box.value.includes(`@${answerTo}`))
                box.value = `${box.value}@${answerTo} `;
              box.focus();
            }}
          >
            Reply
          </button>
        )}
        {may && (
          <>
            <button
              type="button"
              className="button plain small"
              onClick={() =>
                thread ? router.push(`/forum/new?edit=${id}`) : setEditing(true)
              }
            >
              Edit
            </button>
            <ActionButton
              action={deletePost.bind(null, id)}
              label="Delete"
              busy="Deleting…"
              className="button plain small"
              confirm={
                thread
                  ? "Delete this thread with all its replies?"
                  : "Delete this reply?"
              }
            />
          </>
        )}
      </div>
    </>
  );
}

function Like({
  id,
  likes,
  liked,
  mine,
}: {
  id: string;
  likes: number;
  liked: boolean;
  mine: boolean;
}) {
  const [on, setOn] = useOptimistic(liked);
  const [, start] = useTransition();
  const n = likes + Number(on) - Number(liked);
  return (
    <button
      type="button"
      className="button plain small like num"
      aria-pressed={on}
      aria-label={`Helpful, ${n} so far`}
      title={mine ? "Your own post" : "Helpful"}
      disabled={mine}
      onClick={() =>
        start(async () => {
          setOn(!on);
          await setLike(id, !on);
        })
      }
    >
      <Heart aria-hidden />
      {n}
    </button>
  );
}

export function ThreadSwitches({
  id,
  pinned,
  locked,
}: {
  id: string;
  pinned: boolean;
  locked: boolean;
}) {
  return (
    <>
      <ActionButton
        action={setThread.bind(null, id, "pinned", !pinned)}
        label={pinned ? "Unpin" : "Pin to the top"}
        busy="Saving…"
        className="button plain"
      />
      <ActionButton
        action={setThread.bind(null, id, "locked", !locked)}
        label={locked ? "Allow replies" : "Close to replies"}
        busy="Saving…"
        className="button plain"
      />
    </>
  );
}
