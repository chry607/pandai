import type { Metadata } from "next";
import Link from "next/link";
import { Facts, Head, Page, Section, Waiting } from "@/components/page";
import { Avatar, personHref } from "@/components/who";
import { ROLE_LABEL } from "@/lib/admin";
import { profile } from "@/lib/people";
import { requireUser } from "@/lib/user";
import {
  LookForm,
  NewsForm,
  PasswordForm,
  PictureForm,
  ProfileForm,
} from "./forms";

export const metadata: Metadata = { title: "Your account" };

export default function AccountPage() {
  return (
    <Page>
      <Head title="Your account">
        How others see you, how PandAI looks to you, and what it tells you.
      </Head>
      <Waiting>
        <Account />
      </Waiting>
    </Page>
  );
}

async function Account() {
  const me = await requireUser();
  const p = await profile(me, String(me.id));
  if (!p) return null;
  return (
    <div className="split">
      <div className="stack" style={{ gap: 48 }}>
        <Section
          title="Profile"
          meta={
            <Link
              href={personHref(me)}
              className="link"
              transitionTypes={["forward"]}
            >
              See it as others do
            </Link>
          }
        >
          <div className="stack" style={{ gap: 26 }}>
            <PictureForm has={me.picture !== null}>
              <Avatar p={me} size={96} />
            </PictureForm>
            <ProfileForm
              handle={me.handle}
              realName={me.realName}
              bio={p.bio}
              link={p.link}
              showReal={me.prefs.real_name}
            />
          </div>
        </Section>
        <Section title="Look">
          <LookForm initial={me.prefs} />
        </Section>
        <Section title="Notifications" id="notifications">
          <NewsForm mute={me.prefs.mute} />
        </Section>
      </div>
      <aside className="stack">
        <Section title="Sign-in" panel>
          <div className="stack" style={{ gap: 22 }}>
            <Facts
              items={[
                ["Student number", me.studentNumber],
                ["Role", ROLE_LABEL[me.role]],
              ]}
            />
            <PasswordForm username={me.studentNumber ?? me.name} />
          </div>
        </Section>
        <Section title="Command line">
          <p className="muted small">
            The pandai program on your computer signs in with a token.{" "}
            <Link href="/tokens" className="link">
              Make or revoke one
            </Link>
          </p>
        </Section>
      </aside>
    </div>
  );
}
