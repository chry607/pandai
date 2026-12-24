import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { Command } from "@/components/motion";
import { Head, Page, Section, Waiting } from "@/components/page";
import { Status } from "@/components/status";
import { pool } from "@/lib/db";
import { fmtAgo, fmtStamp } from "@/lib/format";
import { INSTALL, LOGIN } from "@/lib/site";
import { requireUser } from "@/lib/user";
import { revokeToken } from "./actions";
import { NewTokenForm } from "./form";

export const metadata: Metadata = { title: "Command line" };

export default function TokensPage() {
  return (
    <Page>
      <Head title="Command line">
        The pandai command gets problems, runs your solution on your computer
        and sends the results here. Every command and verdict is explained in{" "}
        <Link href="/syllabus/students" className="link">
          Using PandAI
        </Link>
        .
      </Head>
      <Section title="Set up a computer" panel>
        <ol className="stack steps" style={{ gap: 20 }}>
          <li>
            <p>
              Install it with Python 3.13, in the environment you train models
              in. The contest&apos;s packages come with it, and a solution can
              use no others. For an environment made with uv, type uv pip
              instead of pip.
            </p>
            <Command>{INSTALL}</Command>
          </li>
          <li>
            <p>Make a token for the computer.</p>
            <NewTokenForm />
          </li>
          <li>
            <p>Sign in, and paste the token when it asks.</p>
            <Command>{LOGIN}</Command>
          </li>
        </ol>
        <p style={{ margin: "26px 0 8px" }}>
          Installed already? This brings it up to date.
        </p>
        <Command>pandai --update</Command>
      </Section>
      <Waiting>
        <Tokens />
      </Waiting>
    </Page>
  );
}

async function Tokens() {
  const me = await requireUser();
  const { rows } = await pool.query<{
    id: string;
    name: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    `select id::text, name, created_at, last_used_at, revoked_at from api_tokens
      where user_id = $1 order by revoked_at is not null, created_at desc`,
    [me.id],
  );
  return (
    <Section title="Your computers">
      {rows.length === 0 ? (
        <p className="empty">
          <strong>No tokens yet.</strong>
          Make one for each computer you use.
        </p>
      ) : (
        <table className="table fold num">
          <thead>
            <tr>
              <th scope="col">Computer</th>
              <th scope="col">Token</th>
              <th scope="col" className="num">
                Last used
              </th>
              <th scope="col" className="num">
                Made
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td className="main-cell" data-m="main">
                  {t.name}
                </td>
                <td data-m="value">
                  {t.revoked_at ? (
                    <Status>Revoked {fmtStamp(t.revoked_at)}</Status>
                  ) : (
                    <Status tone="ok">Active</Status>
                  )}
                </td>
                <td className="num" data-m="main">
                  {t.last_used_at ? (
                    <>
                      <span className="fold-only">Used </span>
                      {fmtAgo(t.last_used_at)}
                    </>
                  ) : (
                    <span className="dash">
                      Never<span className="fold-only"> used</span>
                    </span>
                  )}
                </td>
                <td className="num">{fmtStamp(t.created_at)}</td>
                <td className="num" data-m={t.revoked_at ? undefined : "end"}>
                  {!t.revoked_at && (
                    <ActionButton
                      action={revokeToken.bind(null, t.id)}
                      label="Revoke"
                      busy="Revoking…"
                      className="button plain small"
                      confirm={`Revoke the token “${t.name}”? The pandai command on that computer stops working.`}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
