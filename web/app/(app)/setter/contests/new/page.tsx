import type { Metadata } from "next";
import { Head, Page, Waiting } from "@/components/page";
import { requireSetter } from "@/lib/setter";
import { choices, contestValues, people } from "../data";
import { ContestForm } from "../form";

export const metadata: Metadata = { title: "New contest" };

export default function NewContestPage() {
  return (
    <Page>
      <Head
        title="New contest"
        back={{ href: "/setter/contests", label: "Set contests" }}
      >
        You can change everything until it starts.
      </Head>
      <Waiting>
        <NewContest />
      </Waiting>
    </Page>
  );
}

async function NewContest() {
  await requireSetter();
  const [values, { list, left }, everyone] = await Promise.all([
    contestValues(),
    choices(null),
    people(),
  ]);
  return (
    <ContestForm
      stage="new"
      values={values}
      choices={list}
      left={left}
      people={everyone}
    />
  );
}
