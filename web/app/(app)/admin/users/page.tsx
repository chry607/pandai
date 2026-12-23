import type { Metadata } from "next";
import { Head, Page, Section, Waiting } from "@/components/page";
import { Status } from "@/components/status";
import { Tabs } from "@/components/tabs";
import { requireAdmin, ROLE_LABEL } from "@/lib/admin";
import { fmtAgo, fmtShortDate } from "@/lib/format";
import { type Account, accounts } from "../data";
import { AddPerson, RowActions } from "./forms";

export const metadata: Metadata = { title: "People" };

const isDisabled = (p: Account) => !p.allowlisted || !!p.banned;
const TABS: { key: string; label: string; has: (p: Account) => boolean }[] = [
  { key: "", label: "Everyone", has: () => true },
  { key: "student", label: "Students", has: (p) => p.role === "student" },
  { key: "coach", label: "Problem setters", has: (p) => p.role === "coach" },
  { key: "admin", label: "Admins", has: (p) => p.role === "admin" },
  { key: "disabled", label: "Disabled", has: isDisabled },
];

export default function PeoplePage(props: PageProps<"/admin/users">) {
  return (
    <Page>
      <Head title="People">
        Everyone signs in with their student number and a password you give
        them, and chooses their own the first time.
      </Head>
      <Waiting>
        <People {...props} />
      </Waiting>
    </Page>
  );
}

async function People({ searchParams }: PageProps<"/admin/users">) {
  const admin = await requireAdmin();
  const { role } = await searchParams;
  const tab = TABS.find((t) => t.key === role) ?? TABS[0];
  const people = await accounts();
  const shown = people.filter(tab.has);
  const href = (key: string) =>
    key ? `/admin/users?role=${key}` : "/admin/users";
  return (
    <>
      {admin.authRole !== "admin" && (
        <p className="note" data-tone="bad">
          Your account lacks Neon Auth’s admin role, so adding people and
          resetting passwords will be refused. Run{" "}
          <code>
            neon neon-auth user set-role &lt;your auth user id&gt; --roles admin
            --branch &lt;branch&gt;
          </code>
          , then sign out and in again.
        </p>
      )}
      <Section title="Add a person" id="add" panel>
        <AddPerson />
      </Section>
      <div className="stack" style={{ gap: 18 }}>
        <Tabs
          label="Which accounts"
          current={href(tab.key)}
          items={TABS.map((t) => ({
            href: href(t.key),
            label: t.label,
            count: people.filter(t.has).length,
          }))}
        />
        {shown.length === 0 ? (
          <p className="empty">No account here.</p>
        ) : (
          <table className="table fold num">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col" className="wide-only">
                  Role
                </th>
                <th scope="col">State</th>
                <th scope="col" className="num">
                  Last sign-in
                </th>
                <th scope="col" className="num wide-only">
                  Added
                </th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td data-m="main">
                    {p.name ?? <span className="dash">No name</span>}
                    <span className="sub">{p.student_number ?? p.email}</span>
                  </td>
                  <td className="wide-only">{ROLE_LABEL[p.role] ?? p.role}</td>
                  <td data-m="value">
                    <State p={p} />
                  </td>
                  <td className="num">
                    {fmtAgo(p.last_sign_in) ?? (
                      <span className="dash">Never</span>
                    )}
                  </td>
                  <td className="num wide-only">
                    {fmtShortDate(p.created_at)}
                  </td>
                  <td className="num" data-m="wide">
                    {p.auth_id && (
                      <RowActions
                        userId={p.id}
                        disabled={isDisabled(p)}
                        self={p.id === admin.id}
                        name={p.name ?? p.student_number ?? p.email}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function State({ p }: { p: Account }) {
  if (isDisabled(p)) return <Status tone="bad">Disabled</Status>;
  if (!p.auth_id) return <Status tone="warn">Can’t sign in</Status>;
  // One slip is normal; from the third on, somebody may be locked out.
  if (p.failed_7d >= 3)
    return <Status tone="warn">{p.failed_7d} failed this week</Status>;
  if (p.must_set_password) return <Status>Has your password</Status>;
  return <Status tone="ok">Active</Status>;
}
