"use client";
import { useId, useRef, useState, useTransition } from "react";
import { Label, Tick } from "@/components/motion";
import { useForm } from "@/components/use-form";
import {
  ACCENTS,
  NEWS,
  type News,
  type Prefs,
  THEMES,
  wearLook,
} from "@/lib/prefs";
import type { Done } from "../actions";
import {
  changePassword,
  saveLook,
  saveNews,
  savePicture,
  saveProfile,
} from "./actions";

function Save({
  pending,
  result,
  idle = "Save",
}: {
  pending: boolean;
  result: Done | null;
  idle?: string;
}) {
  return (
    <div className="row">
      <button type="submit" className="button primary" disabled={pending}>
        <Label text={pending ? "Saving…" : idle} options={["Saving…", idle]} />
      </button>
      <Result result={result} />
    </div>
  );
}

const Result = ({ result }: { result: Done | null }) => (
  <span aria-live="polite">
    {result?.ok && (
      <span className="ok-text arrive">
        <Tick />
        Saved
      </span>
    )}
    {result?.ok === false && <span className="error-text">{result.error}</span>}
  </span>
);

export function ProfileForm({
  handle,
  realName,
  bio,
  link,
  showReal,
}: {
  handle: string | null;
  realName: string | null;
  bio: string | null;
  link: string | null;
  showReal: boolean;
}) {
  const id = useId();
  const { result, pending, onSubmit } = useForm(saveProfile);
  return (
    <form onSubmit={onSubmit} className="form">
      <div className="field">
        <label htmlFor={`${id}-handle`}>Name everybody sees</label>
        <input
          id={`${id}-handle`}
          name="handle"
          className="input"
          defaultValue={handle ?? ""}
          placeholder={realName ?? undefined}
          maxLength={20}
          autoComplete="nickname"
          spellCheck={false}
          aria-describedby={`${id}-handle-note`}
        />
        <p id={`${id}-handle-note`} className="field-note">
          On leaderboards, in the forum and in your profile’s address. 3 to 20
          letters, digits, dots, dashes or underscores.{" "}
          {realName ? `Empty: ${realName}.` : ""}
        </p>
      </div>
      {realName && (
        <label className="check">
          <input type="checkbox" name="real_name" defaultChecked={showReal} />
          <span>
            Show my real name on my profile
            <span className="sub">
              Problem setters always see {realName} there.
            </span>
          </span>
        </label>
      )}
      <div className="field">
        <label htmlFor={`${id}-bio`}>About you</label>
        <textarea
          id={`${id}-bio`}
          name="bio"
          className="input"
          rows={3}
          maxLength={500}
          defaultValue={bio ?? ""}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-link`}>Link</label>
        <input
          id={`${id}-link`}
          name="link"
          type="url"
          className="input"
          maxLength={200}
          defaultValue={link ?? ""}
          placeholder="https://"
        />
      </div>
      <Save pending={pending} result={result} />
    </form>
  );
}

/** Pictures are kept this large: twice what the profile shows, for sharp screens. */
const SIDE = 256;

/** The middle of a picture, as a small JPEG without anything the camera wrote into the file. */
async function small(file: File) {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no canvas");
  g.fillStyle = "#ffffff"; // JPEG has no transparency
  g.fillRect(0, 0, SIDE, SIDE);
  g.imageSmoothingQuality = "high";
  const [x, y] = [(image.width - side) / 2, (image.height - side) / 2];
  g.drawImage(image, x, y, side, side, 0, 0, SIDE, SIDE);
  return new Promise<Blob>((done, fail) =>
    canvas.toBlob((b) => (b ? done(b) : fail()), "image/jpeg", 0.88),
  );
}

export function PictureForm({
  has,
  children,
}: {
  has: boolean;
  /** The picture as it is. */
  children: React.ReactNode;
}) {
  const [result, setResult] = useState<Done | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const send = (file?: File) => {
    setResult(null);
    start(async () => {
      const form = new FormData();
      try {
        if (file) form.set("picture", await small(file));
      } catch {
        setResult({
          ok: false,
          error: "Your browser can’t read that picture. Try a JPEG or PNG.",
        });
        return;
      }
      setResult(await savePicture(form));
    });
  };
  return (
    <div className="picture-form">
      {children}
      <div className="stack" style={{ gap: 10 }}>
        <div className="row">
          <button
            type="button"
            className="button"
            disabled={pending}
            onClick={() => input.current?.click()}
          >
            <Label
              text={pending ? "Saving…" : "Choose a picture"}
              options={["Saving…", "Choose a picture"]}
            />
          </button>
          {has && (
            <button
              type="button"
              className="button plain"
              disabled={pending}
              onClick={() => send()}
            >
              Remove it
            </button>
          )}
          <Result result={result} />
        </div>
        <p className="field-note">
          The middle of it is kept, as a square. Everyone on PandAI sees it.
        </p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Picture"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) send(file);
        }}
      />
    </div>
  );
}

type LookValue = Pick<Prefs, "theme" | "accent" | "motion">;

/** Every choice shows on the whole page at once, and is saved by itself. */
export function LookForm({ initial }: { initial: LookValue }) {
  const [look, setLook] = useState(initial);
  const [result, setResult] = useState<Done | null>(null);
  const [, start] = useTransition();
  const choose = (some: Partial<LookValue>) => {
    const next = { ...look, ...some };
    setLook(next);
    setResult(null);
    wearLook(next);
    start(async () => setResult(await saveLook(next)));
  };
  return (
    <div className="form">
      <fieldset className="form" style={{ gap: 12 }}>
        <legend className="label">Theme</legend>
        <div className="swatches">
          {(Object.keys(THEMES) as Prefs["theme"][]).map((t) => (
            <label key={t} className="swatch">
              <input
                type="radio"
                name="theme"
                checked={look.theme === t}
                onChange={() => choose({ theme: t })}
              />
              <span className="swatch-page">
                {(t === "system" ? (["dusk", "day"] as const) : [t]).map(
                  (x) => (
                    <span key={x} data-theme={x} data-accent={look.accent}>
                      <i />
                      <b />
                      <b />
                    </span>
                  ),
                )}
              </span>
              {THEMES[t]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="form" style={{ gap: 12 }}>
        <legend className="label">Colour of the sun</legend>
        <div className="swatches">
          {(Object.keys(ACCENTS) as Prefs["accent"][]).map((a) => (
            <label key={a} className="swatch">
              <input
                type="radio"
                name="accent"
                checked={look.accent === a}
                onChange={() => choose({ accent: a })}
              />
              <Suns accent={a} />
              {ACCENTS[a]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="check">
        <input
          type="checkbox"
          checked={look.motion === "less"}
          onChange={(e) =>
            choose({ motion: e.target.checked ? "less" : "full" })
          }
        />
        <span>
          Less motion
          <span className="sub">
            Pages fade instead of sliding. Always on when your device asks for
            it.
          </span>
        </span>
      </label>
      <Result result={result} />
    </div>
  );
}

/** An accent in both themes; the stylesheet shows the one that is on. */
const Suns = ({ accent }: { accent: Prefs["accent"] }) => (
  <span className="swatch-sun">
    <i data-theme="dusk" data-accent={accent} />
    <i data-theme="day" data-accent={accent} />
  </span>
);

export function NewsForm({ mute }: { mute: News[] }) {
  const { result, pending, onSubmit } = useForm(saveNews);
  return (
    <form onSubmit={onSubmit} className="form" style={{ gap: 14 }}>
      {(Object.keys(NEWS) as News[]).map((k) => (
        <label key={k} className="check">
          <input type="checkbox" name={k} defaultChecked={!mute.includes(k)} />
          {NEWS[k]}
        </label>
      ))}
      <p className="field-note">
        Announcements during a contest always reach you.
      </p>
      <Save pending={pending} result={result} />
    </form>
  );
}

export function PasswordForm({ username }: { username: string }) {
  const id = useId();
  const { result, pending, onSubmit } = useForm(changePassword, {
    clear: true,
  });
  return (
    <form onSubmit={onSubmit} className="form">
      {/* Lets password managers save the new password under the right account. */}
      <input
        type="text"
        name="username"
        value={username}
        autoComplete="username"
        readOnly
        hidden
      />
      {(
        [
          ["current", "Current password", "current-password"],
          ["password", "New password", "new-password"],
          ["again", "New password again", "new-password"],
        ] as const
      ).map(([name, label, complete]) => (
        <div key={name} className="field">
          <label htmlFor={`${id}-${name}`}>{label}</label>
          <input
            id={`${id}-${name}`}
            name={name}
            type="password"
            className="input"
            autoComplete={complete}
            minLength={name === "current" ? undefined : 8}
            aria-describedby={`${id}-note`}
            required
          />
        </div>
      ))}
      <p id={`${id}-note`} className="field-note">
        At least 8 characters. Every other device is signed out.
      </p>
      <Save pending={pending} result={result} idle="Change password" />
    </form>
  );
}
