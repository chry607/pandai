import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-button";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { due, Progress } from "@/components/plans";
import { PracticeTable } from "@/components/practice-table";
import { Prose } from "@/components/prose";
import { Who } from "@/components/who";
import { plural } from "@/lib/format";
import { pace, type Plan, plans } from "@/lib/plans";
import { requireUser, type User } from "@/lib/user";
import { deletePlan } from "../actions";

type Props = PageProps<"/plans/[id]">;

const find = async (params: Props["params"]) => {
  const { id } = await params;
  return (await plans(await requireUser())).find((p) => p.id === id);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.title ?? "Study plan" };
}

export default function PlanPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <PlanView {...props} />
      </Waiting>
    </Page>
  );
}

async function PlanView({ params }: Props) {
  const me = await requireUser();
  const p = await find(params);
  if (!p) notFound();
  return (
    <>
      <Head
        title={p.title}
        back={{ href: "/plans", label: "Study plans" }}
        actions={
          me.isSetter && (
            <>
              <Link
                href={`/plans/${p.id}/edit`}
                className="button"
                transitionTypes={["forward"]}
              >
                Change it
              </Link>
              <ActionButton
                action={deletePlan.bind(null, p.id)}
                label="Delete it"
                busy="Deleting…"
                className="button plain danger"
                confirm={`Delete “${p.title}” for everybody? The problems and everyone’s results stay.`}
              />
            </>
          )
        }
      >
        {due(p)}
      </Head>
      {p.description && <Prose text={p.description} people />}
      <Section
        title="Problems"
        meta={
          <span className="num">
            {p.done} of {p.problems.length} done
          </span>
        }
      >
        <div className="stack" style={{ gap: 24 }}>
          <Progress p={p} />
          {p.problems.length > 0 && (
            <PracticeTable rows={p.problems} setter={me.isSetter} />
          )}
          {p.closed > 0 && !me.isSetter && (
            <p className="muted">
              {plural(p.closed, "more problem")} will join when{" "}
              {p.closed === 1 ? "it opens" : "they open"} for practice.
            </p>
          )}
        </div>
      </Section>
      {me.isSetter && (
        <Section title="Who is how far" meta="Only problem setters see this">
          <Suspense fallback={<Bones />}>
            <Pace me={me} p={p} />
          </Suspense>
        </Section>
      )}
    </>
  );
}

async function Pace({ me, p }: { me: User; p: Plan }) {
  const rows = await pace(me, p.id);
  return (
    <ul className="names num">
      {rows.map((x) => (
        <li key={x.id}>
          <Who p={x} />{" "}
          <span className="muted">
            {x.done} of {p.problems.length}
          </span>
        </li>
      ))}
    </ul>
  );
}
