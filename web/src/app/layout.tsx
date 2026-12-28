import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Playmaker — Bayport Breakers Ticket Sales",
  description:
    "Prioritized per-game ticket sales call lists, transparent fan scoring, and outreach intelligence for the Bayport Breakers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className="min-h-screen bg-[#f8fafc] text-slate-900 antialiased selection:bg-sky-100 selection:text-slate-900"
        style={{
          fontFamily:
            'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        }}
      >
        {children}
      </body>
    </html>
  );
}
