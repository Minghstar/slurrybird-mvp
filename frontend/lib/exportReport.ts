import { jsPDF } from "jspdf";
import type { DetectionRow, ProjectRow } from "./types";
import { defectLabels } from "./types";

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image for export"));
    img.src = url;
  });
}

function jpegDataUrlFromImage(img: HTMLImageElement, quality = 0.92): string {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("PDF export unsupported in this browser.");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return canvas.toDataURL("image/jpeg", quality);
}

function countByType(detections: DetectionRow[]) {
  return detections.reduce<Record<string, number>>((acc, d) => {
    acc[d.type] = (acc[d.type] || 0) + 1;
    return acc;
  }, {});
}

export async function downloadInspectionPdf(project: ProjectRow, detections: DetectionRow[]) {
  if (!project.annotated_image_url) {
    throw new Error("Annotated orthomosaic preview is missing; cannot export PDF yet.");
  }

  const imagesToEmbed: { caption: string; url: string }[] = [];
  if (project.original_image_url) {
    imagesToEmbed.push({ caption: "Reference capture", url: project.original_image_url });
  }
  imagesToEmbed.push({ caption: "Annotated orthomosaic (preview)", url: project.annotated_image_url });

  const loaded = await Promise.all(
    imagesToEmbed.map(async (item) => ({
      caption: item.caption,
      img: await loadImage(item.url),
    })),
  );

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = margin;

  doc.setFillColor(27, 31, 36);
  doc.rect(0, 0, pageW, 70, "F");
  doc.setTextColor(244, 241, 234);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("SlurryBird.ai — Segment inspection", margin, 44);

  doc.setTextColor(27, 31, 36);
  y = 90;
  doc.setFontSize(13);
  doc.text(`Segment: ${project.name}`, margin, y);
  y += 18;
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  if (project.location) {
    doc.text(`Location: ${project.location}`, margin, y);
    y += 16;
  }
  doc.text(`Inspection date: ${new Date(project.created_at).toLocaleString()}`, margin, y);
  y += 16;
  doc.text(`Severity: ${project.severity ?? "Unknown"}`, margin, y);
  y += 22;

  const counts = countByType(detections);
  doc.setFont("helvetica", "bold");
  doc.text("Flagged cues (verify in field)", margin, y);
  y += 14;
  doc.setFont("helvetica", "normal");
  for (const [type, qty] of Object.entries(counts)) {
    doc.text(`${defectLabels[type] ?? type}: ${qty}`, margin + 12, y);
    y += 13;
    if (y > 740) {
      doc.addPage();
      y = margin;
    }
  }
  y += 10;

  doc.setFont("helvetica", "bold");
  doc.text("Summary", margin, y);
  y += 14;
  doc.setFont("helvetica", "normal");
  const summary = project.summary || "No summary available.";
  const lines = doc.splitTextToSize(summary, pageW - margin * 2);
  lines.forEach((line: string) => {
    if (y > 760) {
      doc.addPage();
      y = margin;
    }
    doc.text(line, margin, y);
    y += 13;
  });
  y += 12;

  const maxImgW = pageW - margin * 2;
  const captionH = 16;

  for (const { caption, img } of loaded) {
    doc.setFont("helvetica", "bold");
    doc.text(caption, margin, y);
    y += captionH;
    const ratio = img.height / img.width;
    const drawW = maxImgW;
    const drawH = drawW * ratio;
    if (y + drawH > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = margin;
      doc.text(caption, margin, y);
      y += captionH;
    }
    doc.addImage(jpegDataUrlFromImage(img), "JPEG", margin, y, drawW, drawH);
    y += drawH + 20;
  }

  doc.setFontSize(9);
  doc.setTextColor(100, 100, 100);
  doc.text("AI-assisted output — licensed engineer review required.", margin, doc.internal.pageSize.getHeight() - 24);

  doc.save(`${project.name.replace(/\s+/g, "-")}-segment-inspection.pdf`);
}

export function downloadDetectionsCsv(project: ProjectRow, detections: DetectionRow[]) {
  const header = [
    "defect_type",
    "confidence",
    "lat",
    "lng",
    "mosaic_bbox_x",
    "mosaic_bbox_y",
    "mosaic_bbox_width",
    "mosaic_bbox_height",
  ];
  const rows = detections.map((d) =>
    [
      d.type,
      d.confidence,
      d.lat ?? "",
      d.lng ?? "",
      d.mosaic_bbox_x ?? "",
      d.mosaic_bbox_y ?? "",
      d.mosaic_bbox_width ?? "",
      d.mosaic_bbox_height ?? "",
    ].join(","),
  );
  const csv = [header.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.name.replace(/\s+/g, "-")}-detections.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadDetectionsGeoJson(project: ProjectRow, detections: DetectionRow[]) {
  const features = detections
    .filter((d) => d.lat != null && d.lng != null)
    .map((d) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [d.lng!, d.lat!],
      },
      properties: {
        type: d.type,
        confidence: d.confidence,
        label: defectLabels[d.type] ?? d.type,
        project: project.name,
      },
    }));

  const geojson = {
    type: "FeatureCollection" as const,
    features,
  };

  const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: "application/geo+json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.name.replace(/\s+/g, "-")}-detections.geojson`;
  a.click();
  URL.revokeObjectURL(url);
}
