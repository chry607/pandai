import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Suspense } from "react";
import { requireAdmin, ROLE_LABEL } from "@/lib/admin";
import { accounts, fmtAgo, fmtStamp, plural } from "../data";
import { Loading, Section, Status, TitleRow } from "../ui";
import { AddUserForm, RowActions } from "./forms";

const TABS = [
  { key: "all", label: "All" },
  { key: "student", label: "Students" },
  { key: "coach", label: "Problem setters" },
  { key: "admin", label: "Admins" },
  { key: "disabled", label: "Disabled" },
] as const;

export default function UsersPage(props: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<Loading title="Users" />}>
      <Users searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Users({
  searchParams,
}: {
  searchParams: PageProps<"/admin/users">["searchParams"];
}) {
  const admin = await requireAdmin();
  const { role: raw } = await searchParams;
  const tab = TABS.find((t) => t.key === raw)?.key ?? "all";
  const people = await accounts();
  const isDisabled = (p: (typeof people)[number]) =>
    !p.allowlisted || !!p.banned;
  const inTab = (key: string) =>
    people.filter((p) =>
      key === "all"
        ? true
        : key === "disabled"
          ? isDisabled(p)
          : p.role === key,
    );
  const shown = inTab(tab);
  const missingAuthRole = admin.authRole !== "admin";

  return (
    <>
      <TitleRow
        title="Users"
        line={`${plural(people.length, "account")}. Everyone signs in with their student number and a password you give them.`}
      />
      {missingAuthRole && (
        <p className="notice">
          Your account lacks Neon Auth&rsquo;s admin role, so adding users and
          resetting passwords will be refused. Run{" "}
          <code>
            neon neon-auth user set-role &lt;your auth user id&gt; --roles admin
            --branch &lt;branch&gt;
          </code>
          , then sign out and back in.
        </p>
      )}
      <div className="grid">
        <section
          className="section panel span-12"
          id="add"
          aria-labelledby="add-title"
        >
          <div className="section-head">
            <h2 id="add-title">Add user</h2>
            <span className="meta">
              Students submit solutions; problem setters also publish tasks.
            </span>
          </div>
          <AddUserForm />
        </section>

        <Section title="Accounts" className="span-12">
          <nav className="switch" aria-label="Filter accounts">
            {TABS.map((t) => (
              <a
                key={t.key}
                href={
                  t.key === "all"
                    ? "/admin/users"
                    : `/admin/users?role=${t.key}`
                }
                aria-current={t.key === tab ? "true" : undefined}
              >
                {t.label}
                <span className="count num">{inTab(t.key).length}</span>
              </a>
            ))}
          </nav>
          {shown.length === 0 ? (
            <p className="empty" style={{ marginTop: 20 }}>
              No {TABS.find((t) => t.key === tab)!.label.toLowerCase()}{" "}
              accounts.
            </p>
          ) : (
            <div style={{ marginTop: 12 }}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="num">Last sign-in</TableHead>
                    <TableHead className="num">Added</TableHead>
                    <TableHead className="num">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        {p.name ?? <span className="dash">No name</span>}
                        <span className="sub num">
                          {p.student_number ?? p.email}
                        </span>
                      </TableCell>
                      <TableCell>{ROLE_LABEL[p.role] ?? p.role}</TableCell>
                      <TableCell>
                        {isDisabled(p) ? (
                          <Status tone="bad">Disabled</Status>
                        ) : !p.auth_id ? (
                          <Status tone="warn">No sign-in account</Status>
                        ) : p.must_set_password ? (
                          <Status>Has not set own password</Status>
                        ) : p.failed_7d > 0 ? (
                          <Status tone="warn">
                            {p.failed_7d} failed this week
                          </Status>
                        ) : (
                          <Status>Active</Status>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {fmtAgo(p.last_sign_in) ?? (
                          <span className="dash">Never</span>
                        )}
                      </TableCell>
                      <TableCell className="num">
                        {fmtStamp(p.created_at)}
                      </TableCell>
                      <TableCell>
                        {p.auth_id && (
                          <RowActions
                            userId={p.id}
                            disabled={isDisabled(p)}
                            self={p.id === admin.id}
                            name={p.name ?? p.student_number ?? p.email}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
