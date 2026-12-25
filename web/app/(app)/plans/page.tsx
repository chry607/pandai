import type { Metadata } from "next";
import Link from "next/link";
import { Bones, Head, Page, Waiting } from "@/components/page";
import { PlanTable } from "@/components/plans";
import { plans } from "@/lib/plans";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Study plans" };

export default function PlansPage() {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Plans />
      </Waiting>
    </Page>
  );
}

async function Plans() {
  const me = await requireUser();
  const rows = await plans(me);
  return (
    <>
      <Head
        title="Study plans"
        actions={
          me.isSetter && (
            <Link
              href="/plans/new"
              className="button primary"
              transitionTypes={["forward"]}
            >
              New plan
            </Link>
          )
        }
      >
        Problems in a good order, one topic at a time.
      </Head>
      {rows.length === 0 ? (
        <p className="empty">
          <strong>No plan yet.</strong>
          {me.isSetter ? (
            "Make one from the problems that are open for practice."
          ) : (
            <>
              Your coaches can make one. Until then, take any{" "}
              <Link href="/problems" className="link">
                problem
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <PlanTable rows={rows} />
      )}
    </>
  );
}
