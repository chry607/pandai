import type { Metadata, Viewport } from "next";
import { Newsreader, Public_Sans } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { TrackViews } from "./track-views";

/** Everything people read and work in. */
const publicSans = Public_Sans({ variable: "--font-text", subsets: ["latin"] });
/** Titles, the wordmark, the clock and the big scores. */
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "PandAI",
  description: "Practice and mock contests for UP Diliman’s ICAIC team.",
};
export const viewport: Viewport = { themeColor: "#100b0e" };

// Vercel sets VERCEL_ENV to "production" only for the production deployment;
// the dev branch's preview deployments and local `next dev` get the bar.
const isProduction = process.env.VERCEL_ENV === "production";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${publicSans.variable} ${newsreader.variable}`}
      style={
        isProduction ? undefined : ({ "--bar": "24px" } as React.CSSProperties)
      }
    >
      <body>
        {!isProduction && <div className="dev-bar">Development page</div>}
        {children}
        <Suspense fallback={null}>
          <TrackViews />
        </Suspense>
      </body>
    </html>
  );
}
