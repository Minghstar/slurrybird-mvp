import Head from "next/head";
import Link from "next/link";

export default function LandingPage() {
  return (
    <>
      <Head>
        <title>SlurryBird.ai — AI pavement inspection</title>
        <meta name="description" content="AI-powered pavement inspection reports in minutes." />
      </Head>
      <div className="grid gap-10 md:grid-cols-[1.1fr_0.9fr] md:gap-14">
        <section className="space-y-6">
          <p className="sb-chip w-fit border-field/60 text-field">
            Powered by computer vision (YOLO-ready architecture)
          </p>
          <h1 className="text-balance text-4xl font-bold leading-tight text-cream md:text-5xl">
            SlurryBird.ai
          </h1>
          <p className="text-xl text-field">AI-powered pavement inspection reports in minutes.</p>
          <p className="max-w-xl text-lg text-cream-muted">
            Upload photos from the field lane, capture AI-assisted pavement defect cues, inspect annotated results,
            and export inspection-ready summaries. Built for QA pilots—engineered for future surveying-grade integrations.
          </p>
          <div className="flex flex-wrap gap-3 pt-4">
            <Link href="/upload" className="sb-btn-accent px-7 py-3 text-base">
              Start Inspection
            </Link>
            <Link
              href="/upload"
              className="sb-btn border border-cream/20 bg-transparent text-cream hover:border-safety hover:text-safety"
            >
              Jump to uploads →
            </Link>
          </div>
        </section>

        <section className="sb-panel grid gap-4 border-field/40 bg-charcoal-soft/80">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs uppercase tracking-wide text-cream-muted">MVP cockpit</p>
              <p className="mt-2 text-lg font-semibold text-cream">Field-to-report in one flow</p>
            </div>
            <span className="rounded-full bg-field/20 px-3 py-1 text-xs font-semibold text-field">Live demo</span>
          </div>
          <ul className="space-y-3 text-sm text-cream-muted">
            <li className="flex gap-2">
              <span className="text-safety">◆</span>
              Upload highway or parking-lot captures with drag-and-drop convenience.
            </li>
            <li className="flex gap-2">
              <span className="text-safety">◆</span>
              OpenCV heuristics surface cracks, wear, faded markings, and other cues with bounding boxes.
            </li>
            <li className="flex gap-2">
              <span className="text-safety">◆</span>
              Export PDF + CSV deliverables for maintenance planning.
            </li>
          </ul>
          <div className="rounded-lg border border-cream/10 bg-gradient-to-br from-charcoal-soft to-charcoal-deep p-4">
            <p className="text-xs uppercase tracking-wide text-cream-muted">What&apos;s intentionally out of scope?</p>
            <p className="mt-2 text-sm text-cream">
              GIS, CAD, drone ops, billing, lidar ingestion—ship them later behind the same DetectionProvider abstraction.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
