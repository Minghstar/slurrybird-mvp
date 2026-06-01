export type Wgs84Bounds = {
  west: number;
  south: number;
  east: number;
  north: number;
  crs?: string;
};

export type MosaicContentCrop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Prefer tight imagery footprint (no black padding) for map overlay. */
export function getOrthomosaicMapBounds(ortho: {
  bounds_json?: Wgs84Bounds | null;
  content_bounds_json?: Wgs84Bounds | null;
}): Wgs84Bounds | null {
  const tight = ortho.content_bounds_json;
  if (tight && isWgs84Bounds(tight)) {
    return tight;
  }
  const full = ortho.bounds_json;
  if (full && isWgs84Bounds(full)) {
    return full;
  }
  return null;
}

export function getOrthomosaicContentCrop(ortho: {
  content_crop_json?: MosaicContentCrop | null;
  mosaic_width?: number | null;
  mosaic_height?: number | null;
}): MosaicContentCrop | null {
  const c = ortho.content_crop_json;
  if (
    c &&
    Number.isFinite(c.x) &&
    Number.isFinite(c.y) &&
    Number.isFinite(c.width) &&
    Number.isFinite(c.height) &&
    c.width > 0 &&
    c.height > 0
  ) {
    return c;
  }
  const mw = ortho.mosaic_width;
  const mh = ortho.mosaic_height;
  if (mw && mh && mw > 0 && mh > 0) {
    return { x: 0, y: 0, width: mw, height: mh };
  }
  return null;
}

export function isWgs84Bounds(b: Wgs84Bounds): boolean {
  return (
    Number.isFinite(b.west) &&
    Number.isFinite(b.east) &&
    Number.isFinite(b.south) &&
    Number.isFinite(b.north) &&
    Math.abs(b.west) <= 180 &&
    Math.abs(b.east) <= 180 &&
    Math.abs(b.south) <= 90 &&
    Math.abs(b.north) <= 90 &&
    b.west < b.east &&
    b.south < b.north
  );
}

/** Map mosaic pixel bbox centroid to WGS84 (y-down image space). */
export function mosaicBboxToLatLng(
  mapBounds: Wgs84Bounds,
  mosaicWidth: number,
  mosaicHeight: number,
  bboxX: number,
  bboxY: number,
  bboxWidth: number,
  bboxHeight: number,
  contentCrop?: MosaicContentCrop | null,
): { lat: number; lng: number } | null {
  if (!isWgs84Bounds(mapBounds) || mosaicWidth < 1 || mosaicHeight < 1) {
    return null;
  }
  const crop = contentCrop ?? { x: 0, y: 0, width: mosaicWidth, height: mosaicHeight };
  const cx = bboxX + bboxWidth / 2;
  const cy = bboxY + bboxHeight / 2;
  const xNorm = (cx - crop.x) / crop.width;
  const yNorm = (cy - crop.y) / crop.height;
  if (xNorm < 0 || xNorm > 1 || yNorm < 0 || yNorm > 1) {
    return null;
  }
  const lng = mapBounds.west + xNorm * (mapBounds.east - mapBounds.west);
  const lat = mapBounds.north - yNorm * (mapBounds.north - mapBounds.south);
  return { lat, lng };
}
