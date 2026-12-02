import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Seat Pilot",
  description: "A simple, fair seat hold demo",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
