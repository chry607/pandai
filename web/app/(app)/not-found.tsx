import Link from "next/link";
import { Head, Page } from "@/components/page";

/** Problems set for a contest that hasn't ended, contests that don't exist, other people's submissions. */
export default function NotOpen() {
  return (
    <Page>
      <Head title="Not open to you">
        This page doesn’t exist, or it isn’t open to you yet. A problem set for
        a contest opens for practice once that contest ends.
      </Head>
      <div className="row">
        <Link href="/problems" className="button">
          Problems
        </Link>
        <Link href="/contests" className="button">
          Contests
        </Link>
      </div>
    </Page>
  );
}
