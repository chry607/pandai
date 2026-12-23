"use client";
import {
  type FormEvent,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useTransition,
} from "react";

/**
 * Next keeps the last pages you left in memory, hidden. This runs just before a page is hidden, so
 * that a token shown once, or an old "Saved", is not in it any more.
 */
export function useOnLeave(run: () => void) {
  const leave = useEffectEvent(run);
  useLayoutEffect(() => () => leave(), []);
}

/**
 * Sends a form to a server action. Unlike a form's own `action`, which empties the fields whatever
 * the answer, what was typed stays when the answer is an error. `clear` empties it after success.
 */
export function useForm<R extends { ok: boolean }>(
  action: (form: FormData) => Promise<R>,
  { clear = false } = {},
) {
  const [result, setResult] = useState<R | null>(null);
  const [pending, start] = useTransition();
  useOnLeave(() => setResult(null));
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setResult(null);
    start(async () => {
      const r = await action(data);
      setResult(r);
      if (clear && r?.ok) form.reset();
    });
  };
  return { result, pending, onSubmit };
}
