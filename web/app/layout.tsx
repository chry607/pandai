import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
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
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      style={{ colorScheme: "dark" }}
    >
      <body className={`min-h-full flex flex-col ${isProduction ? "" : "pb-8"}`}>
        {children}
        {!isProduction && (
          <footer className="fixed inset-x-0 bottom-0 z-50 flex h-8 items-center justify-center bg-amber-400 text-sm font-medium text-black">
            Development page
          </footer>
        )}
      </body>
    </html>
  );
}
