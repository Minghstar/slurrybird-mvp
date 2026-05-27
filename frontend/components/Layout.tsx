import Head from "next/head";
import Link from "next/link";
import type { ReactNode } from "react";

type LayoutProps = {
  children: ReactNode;
};

export function Layout({ children }: LayoutProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#1b1f24" />
      </Head>
      <div className="flex min-h-screen flex-col bg-gradient-to-b from-charcoal-deep via-charcoal to-charcoal-soft/80">
        <header className="border-b border-cream/10 bg-charcoal/80 backdrop-blur">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold text-cream">
              <span className="rounded-md bg-black/40 px-2 py-1 text-safety shadow-inner ring-1 ring-safety/30">
                SB
              </span>
              <span>SlurryBird.ai</span>
            </Link>
            <nav className="flex items-center gap-3 text-sm text-cream-muted">
              <Link className="hover:text-cream" href="/upload">
                New inspection
              </Link>
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-14 pt-8">{children}</main>

        <footer className="border-t border-cream/10 bg-charcoal-deep/80 py-6 text-xs text-cream-muted">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 md:flex-row md:items-center md:justify-between">
            <span>Demo MVP • OpenCV placeholders • Upgrade to YOLOv8 / Roboflow for calibrated detections.</span>
            <span className="text-field">Infrastructure-first inspection workflow</span>
          </div>
        </footer>
      </div>
    </>
  );
}
