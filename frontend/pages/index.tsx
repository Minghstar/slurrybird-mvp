import Head from "next/head";
import Link from "next/link";

export default function LandingPage() {
  return (
    <>
      <Head>
        <title>SlurryBird.ai — Corridor pavement inspection</title>
        <meta
          name="description"
          content="Georeferenced orthomosaic upload, AI-assisted distress map, engineer-reviewable exports."
        />
      </Head>
      <div className="grid gap-10 md:grid-cols-[1.1fr_0.9fr] md:gap-14">
        <section className="space-y-6">
          <p className="sb-chip w-fit border-field/60 text-field">Segment inspection MVP</p>
          <h1 className="text-balance text-4xl font-bold leading-tight text-cream md:text-5xl">SlurryBird.ai</h1>
          <p className="text-xl text-field">Georeferenced corridor intelligence for repaving design prep.</p>
          <p className="max-w-xl text-lg text-cream-muted">
            Upload a drone or survey orthomosaic, review AI-assisted pavement distress on a map, and export PDF, CSV,
            and GeoJSON for engineer verification — the first step toward faster CAD and report workflows.
          </p>
          <div className="flex flex-wrap gap-3 pt-4">
            <Link href="/upload" className="sb-btn-accent px-7 py-3 text-base">
              New segment inspection
            </Link>
          </div>
        </section>

        <section className="sb-panel grid gap-4 border-field/40 bg-charcoal-soft/80">
          <div>
            <p className="text-xs uppercase tracking-wide text-cream-muted">MVP flow</p>
            <p className="mt-2 text-lg font-semibold text-cream">One upload → map → export</p>
          </div>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-cream-muted">
            <li>Georeferenced GeoTIFF (Pix4D, ODM, or clipped NAIP for demos)</li>
            <li>Tiled AI distress cues on an interactive map</li>
            <li>PDF, CSV, and GeoJSON for review</li>
          </ol>
          <p className="text-xs text-cream-muted">
            Licensed engineers review and approve all deliverables. See{" "}
            <code className="rounded bg-black/30 px-1">docs/PRODUCT.md</code> for scope.
          </p>
        </section>
      </div>
    </>
  );
}
