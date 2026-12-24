import type { Metadata } from "next";
import { Head, Page, Waiting } from "@/components/page";
import { planChoices } from "../data";
import { PlanForm } from "../form";

export const metadata: Metadata = { title: "New study plan" };

export default function NewPlanPage() {
  return (
    <Page>
      <Head
        title="New study plan"
        back={{ href: "/plans", label: "Study plans" }}
      />
      <Waiting>
        <NewPlan />
      </Waiting>
    </Page>
  );
}

const NewPlan = async () => (
  <PlanForm
    values={{ title: "", description: "", due: "", problems: [] }}
    choices={await planChoices()}
  />
);
