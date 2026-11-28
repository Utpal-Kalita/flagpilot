import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FlagPilot",
  description:
    "FlagPilot watches feature rollouts on Flagsmith, opens an incident when a metric crosses its threshold, and prepares a rollback that only runs after a human approves it.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
