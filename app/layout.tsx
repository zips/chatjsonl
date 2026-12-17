import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "chatjsonl: check chat datasets in your browser",
  description:
    "View and validate chat JSONL datasets for fine-tuning and evals. OpenAI and Anthropic formats. Nothing leaves your machine.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
