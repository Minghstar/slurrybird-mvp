import type { NextApiRequest, NextApiResponse } from "next";
import { explainAnalyzerUnreachable, getBackendAnalyzerUrl } from "../../lib/backendConnection";

type HealthResponse = {
  ok: boolean;
  backendUrl: string;
  rasterio?: boolean;
  message?: string;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse<HealthResponse>) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, backendUrl: getBackendAnalyzerUrl(), message: "Method not allowed" });
  }

  const backendUrl = getBackendAnalyzerUrl();
  const healthUrl = `${backendUrl}/health`;

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const r = await fetch(healthUrl, { signal: controller.signal });
    clearTimeout(t);
    if (!r.ok) {
      return res.status(200).json({
        ok: false,
        backendUrl,
        message: `Analyzer responded with HTTP ${r.status} at ${healthUrl}`,
      });
    }
    const body = (await r.json()) as { rasterio?: boolean };
    return res.status(200).json({
      ok: true,
      backendUrl,
      rasterio: Boolean(body.rasterio),
    });
  } catch (e) {
    return res.status(200).json({
      ok: false,
      backendUrl,
      message: explainAnalyzerUnreachable(backendUrl, e),
    });
  }
}
