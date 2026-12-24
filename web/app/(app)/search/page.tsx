import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Head, Page, Section, Waiting } from "@/components/page";
import { PracticeTable } from "@/components/practice-table";
import { ThreadList } from "@/components/threads";
import { Avatar, personHref, Who } from "@/components/who";
import { pool } from "@/lib/db";
import { searchDocs } from "@/lib/docs";
import { fmtShortDate } from "@/lib/format";
import { threads } from "@/lib/forum";
import { PEOPLE, PERSON, type Person } from "@/lib/people";
import { problems } from "@/lib/play";
import { TOPICS } from "@/lib/syllabus";
import { findNames, findText } from "@/lib/reference";
import { requireUser, type User } from "@/lib/user";

export const metadata: Metadata = { title: "Search" };

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <Page>
      <Waiting>
        <Results {...props} />
      </Waiting>
    </Page>
  );
}

const LIMIT = 8;
type Found = Person & { real_name: string | null };

/** By the name they show, their handle, and the real name where I may see it. */
async function findPeople(me: User, like: string) {
  const { rows } = await pool.query<Found>(
    `select * from (
       select ${PERSON},
              case when u.handle is not null and ($3 or u.prefs->>'real_name' = 'true') then u.name end as real_name
         from ${PEOPLE} where u.allowlisted
     ) q where name ilike $2 or handle ilike $2 or real_name ilike $2 order by name limit $4`,
    [me.id, like, me.isSetter, LIMIT],
  );
  return rows;
}

async function findContests(like: string) {
  const { rows } = await pool.query<{
    id: string;
    title: string;
    start_at: Date;
  }>(
    "select id::text, title, start_at from contests where title ilike $1 order by start_at desc limit $2",
    [like, LIMIT],
  );
  return rows;
}

async function Results({ searchParams }: PageProps<"/search">) {
  const me = await requireUser();
  const { q } = await searchParams;
  const query = (typeof q === "string" ? q : "").trim().slice(0, 100);
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const [tasks, people, contests, posts] = query
    ? await Promise.all([
        problems(me).then((all) =>
          all
            .filter((p) =>
              [p.id, p.title, ...p.topics.map((t) => TOPICS.get(t)?.title)]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .slice(0, LIMIT),
        ),
        findPeople(me, like),
        findContests(like),
        threads(me, { query: like }, LIMIT),
      ])
    : [[], [], [], []];
  const docs = searchDocs(query);
  const names = findNames(query, "", LIMIT);
  const reference = [
    ...new Map(
      [...names, ...findText(query, "", LIMIT)].map((h) => [h.href, h]),
    ).values(),
  ];
  const none = ![tasks, people, contests, posts, docs, reference].some(
    (x) => x.length,
  );
  return (
    <>
      <Head title="Search" />
      <Form action="/search" className="inline-form" key={query}>
        <div className="field">
          <label htmlFor="q">
            Problems, people, contests, docs and the forum
          </label>
          <input
            id="q"
            name="q"
            type="search"
            className="input"
            defaultValue={query}
            autoComplete="off"
            maxLength={100}
            required
          />
        </div>
        <button type="submit" className="button">
          Search
        </button>
      </Form>
      {query && none && (
        <p className="empty">
          <strong>Nothing has “{query}” in it.</strong>
          Try one word of it, or a shorter piece.
        </p>
      )}
      {tasks.length > 0 && (
        <Section title="Problems">
          <PracticeTable rows={tasks} />
        </Section>
      )}
      {docs.length > 0 && (
        <Section title="Syllabus and guides">
          <ul className="thread">
            {docs.map((d) => (
              <li key={d.href} style={{ gap: 2 }}>
                <p>
                  <Link href={d.href} className="link">
                    {d.title}
                  </Link>{" "}
                  <span className="muted small">{d.page}</span>
                </p>
                <p className="muted small">{d.line}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {reference.length > 0 && (
        <Section title="Package docs">
          <ul className="thread">
            {reference.map((d) => (
              <li key={d.href} style={{ gap: 2 }}>
                <p>
                  <Link href={d.href} className="link" prefetch={false}>
                    {d.title}
                  </Link>{" "}
                  <span className="muted small">{d.set}</span>
                </p>
                <p className="muted small">{d.line}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {people.length > 0 && (
        <Section title="People">
          <ul className="names">
            {people.map((p) => (
              <li key={p.id} className="person">
                <Link href={personHref(p)} tabIndex={-1} aria-hidden>
                  <Avatar p={p} size={28} />
                </Link>
                <span>
                  <Who p={p} />
                  {p.real_name && <span className="sub">{p.real_name}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {contests.length > 0 && (
        <Section title="Contests">
          <ul className="thread">
            {contests.map((c) => (
              <li key={c.id} style={{ gap: 2 }}>
                <p>
                  <Link href={`/contests/${c.id}`} className="link">
                    {c.title}
                  </Link>{" "}
                  <span className="muted small">
                    {fmtShortDate(c.start_at)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {posts.length > 0 && (
        <Section title="Forum">
          <ThreadList rows={posts} />
        </Section>
      )}
    </>
  );
}
