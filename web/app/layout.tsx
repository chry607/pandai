import type { Metadata } from "next";
import { Geist_Mono, Public_Sans } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { TrackViews } from "./track-views";

// The text face for app screens (the welcome page sets its own Newsreader).
const publicSans = Public_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PandAI · ICAIC mock contests",
  description: "PandAI, the ICAIC mock contest platform.",
};

// Vercel sets VERCEL_ENV to "production" only for the production deployment;
// the dev branch's preview deployments and local `next dev` get the banner.
const isProduction = process.env.VERCEL_ENV === "production";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`dark ${publicSans.variable} ${geistMono.variable} h-full antialiased`}
      style={{ colorScheme: "dark" }}
    >
      <body
        className={`min-h-full flex flex-col ${isProduction ? "" : "pb-8"}`}
      >
        {children}
        <Suspense fallback={null}>
          <TrackViews />
        </Suspense>
        {!isProduction && (
          <footer className="fixed inset-x-0 bottom-0 z-50 flex h-8 items-center justify-center bg-amber-400 text-sm font-medium text-black">
            Development page
          </footer>
        )}
      </body>
    </html>
  );
}
