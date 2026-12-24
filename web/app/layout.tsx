import type { Metadata, Viewport } from "next";
import { Newsreader, Public_Sans } from "next/font/google";
import { Suspense } from "react";
import { applyLook } from "@/lib/prefs";
import { isProduction } from "@/lib/site";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // What somebody chose on the account page comes before the first paint, from the script below.
      data-theme="dusk"
      data-accent="sunset"
      data-motion="full"
      suppressHydrationWarning
      className={`${publicSans.variable} ${newsreader.variable}`}
      style={
        isProduction ? undefined : ({ "--bar": "24px" } as React.CSSProperties)
      }
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{(${applyLook.toString()})()}catch{}`,
          }}
        />
      </head>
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
