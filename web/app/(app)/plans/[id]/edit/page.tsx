import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bones, Head, Page, Waiting } from "@/components/page";
import { TZ } from "@/lib/format";
import { plans } from "@/lib/plans";
import { requireSetter } from "@/lib/setter";
import { planChoices } from "../../data";
import { PlanForm } from "../../form";

export const metadata: Metadata = { title: "Change a study plan" };

type Props = PageProps<"/plans/[id]/edit">;

export default function EditPlanPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <EditPlan {...props} />
      </Waiting>
    </Page>
  );
}

async function EditPlan({ params }: Props) {
  const me = await requireSetter();
  const { id } = await params;
  const [p, choices] = await Promise.all([
    plans(me).then((all) => all.find((x) => x.id === id)),
    planChoices(),
  ]);
  if (!p) notFound();
  return (
    <>
      <Head
        title={`Change ${p.title}`}
        back={{ href: `/plans/${p.id}`, label: p.title }}
      />
      <PlanForm
        values={{
          id: p.id,
          title: p.title,
          description: p.description ?? "",
          due: p.due_at?.toLocaleDateString("sv-SE", { timeZone: TZ }) ?? "",
          problems: p.problems.map((x) => x.id),
        }}
        choices={choices}
      />
    </>
  );
}
