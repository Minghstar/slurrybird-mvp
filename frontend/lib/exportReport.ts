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

/** Encode as JPEG for compact, reliable embedding with jsPDF. */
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
  if (!project.original_image_url || !project.annotated_image_url) {
    throw new Error("Images are missing; cannot export PDF yet.");
  }

  const [origImg, annoImg] = await Promise.all([
    loadImage(project.original_image_url),
    loadImage(project.annotated_image_url),
  ]);

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = margin;

  doc.setFillColor(27, 31, 36);
  doc.rect(0, 0, pageW, 70, "F");
  doc.setTextColor(244, 241, 234);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("SlurryBird.ai — Pavement Inspection", margin, 44);

  doc.setTextColor(27, 31, 36);
  y = 90;
  doc.setFontSize(13);
  doc.text(`Project: ${project.name}`, margin, y);
  y += 18;
  doc.setFontSize(11);
  doc.setFont("helvetica", "normal");
  doc.text(`Inspection date: ${new Date(project.created_at).toLocaleString()}`, margin, y);
  y += 16;
  doc.text(`Severity: ${project.severity ?? "Unknown"}`, margin, y);
  y += 24;

  const counts = countByType(detections);
  doc.setFont("helvetica", "bold");
  doc.text("Issue counts", margin, y);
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
  doc.text("AI-assisted summary", margin, y);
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

  const drawSized = (
    caption: string,
    img: HTMLImageElement,
    startY: number,
  ): number => {
    let cursor = startY;
    doc.setFont("helvetica", "bold");
    doc.text(caption, margin, cursor);
    cursor += captionH;
    const ratio = img.height / img.width;
    const drawW = maxImgW;
    const drawH = drawW * ratio;
    if (cursor + drawH > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      cursor = margin;
      doc.text(caption, margin, cursor);
      cursor += captionH;
    }
    const dataUrl = jpegDataUrlFromImage(img);
    doc.addImage(dataUrl, "JPEG", margin, cursor, drawW, drawH);
    return cursor + drawH + 20;
  };

  y = drawSized("Original capture", origImg, y);
  drawSized("Annotated analysis", annoImg, y);

  doc.save(`${project.name.replace(/\s+/g, "-")}-inspection.pdf`);
}

export function downloadDetectionsCsv(project: ProjectRow, detections: DetectionRow[]) {
  const header = ["defect_type", "confidence", "bbox_x", "bbox_y", "bbox_width", "bbox_height"];
  const rows = detections.map((d) =>
    [d.type, d.confidence, d.bbox_x, d.bbox_y, d.bbox_width, d.bbox_height].join(","),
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
