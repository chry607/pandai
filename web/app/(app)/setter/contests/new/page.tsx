import type { Metadata } from "next";
import { Head, Page, Waiting } from "@/components/page";
import { requireSetter } from "@/lib/setter";
import { choices, contestValues, people } from "../data";
import { ContestForm } from "../form";

export const metadata: Metadata = { title: "New contest" };

type Props = PageProps<"/setter/contests/new">;

export default function NewContestPage(props: Props) {
  return (
    <Page>
      <Head
        title="New contest"
        back={{ href: "/setter/contests", label: "Set contests" }}
      >
        You can change everything until it starts.
      </Head>
      <Waiting>
        <NewContest {...props} />
      </Waiting>
    </Page>
  );
}

/** With ?problems=<id>,<id>, those are ticked already: the bank's "Make a contest". */
async function NewContest({ searchParams }: Props) {
  await requireSetter();
  const { problems } = await searchParams;
  const [{ list, left }, everyone] = await Promise.all([
    choices(null),
    people(),
  ]);
  const wanted = typeof problems === "string" ? problems.split(",") : [];
  const values = await contestValues(
    undefined,
    [...new Set(wanted)].filter((id) => list.some((c) => c.id === id)),
  );
  return (
    <ContestForm
      key={values.problems.join()}
      stage="new"
      values={values}
      choices={list}
      left={left}
      people={everyone}
    />
  );
}
