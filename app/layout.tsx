import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";
import { MockStoreProvider } from "@/lib/mock-store";
import { ThemeProvider } from "@/lib/theme";
import { SpeedInsights } from "@vercel/speed-insights/next";

export const metadata: Metadata = {
  title: "Rivant Exchange",
  description: "Rivant: управляемый обмен USDT на RUB с защищенной сделкой",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body>
        <ThemeProvider>
          <MockStoreProvider>
            <AppShell>{children}</AppShell>
          </MockStoreProvider>
        </ThemeProvider>
        <SpeedInsights />
      </body>
    </html>
  );
}
