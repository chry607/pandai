import "server-only";
import { problems } from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { DIFFICULTY, TOPICS } from "@/lib/syllabus";

const STATE = {
  open: null,
  contest: "in a contest",
  held: "not open yet",
};

/** Every published problem, with what helps to put it in the right place. */
export async function planChoices() {
  const all = await problems(await requireSetter());
  return all.map((p) => ({
    id: p.id,
    title: p.title,
    note:
      [
        p.difficulty && DIFFICULTY[p.difficulty],
        ...p.topics.map((t) => TOPICS.get(t)?.title),
        STATE[p.state],
      ]
        .filter(Boolean)
        .join(", ") || "No topics yet",
  }));
}
