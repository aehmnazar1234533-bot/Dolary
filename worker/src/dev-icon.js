const MAX_GENERATED_BASE64 = 2_000_000;
const MAX_RAW_BASE64 = 16_000_000;
const B64 = /^[A-Za-z0-9+/=]+$/;
const MIME = new Set(["image/png","image/jpeg","image/webp"]);
const EXT = {"image/png":"png","image/jpeg":"jpg","image/webp":"webp"};

export function normalizeDevIcon(input = {}) {
  const a = String(input.icon180Base64 || "").replace(/^data:image\/png;base64,/, "");
  const b = String(input.icon512Base64 || "").replace(/^data:image\/png;base64,/, "");
  if (a && b && a.length <= MAX_GENERATED_BASE64 && b.length <= MAX_GENERATED_BASE64 && B64.test(a) && B64.test(b)) {
    return { kind: "generated", icon180Base64: a, icon512Base64: b };
  }
  const raw = String(input.rawBase64 || "").replace(/^data:image\/(png|jpeg|webp);base64,/i, "");
  const mime = String(input.rawMime || "").toLowerCase();
  if (!raw || raw.length > MAX_RAW_BASE64 || !B64.test(raw) || !MIME.has(mime)) throw new Error("invalid_icon");
  return { kind: "raw", rawBase64: raw, mime, path: "docs/dolary/pwa-icon-uploaded." + EXT[mime] };
}

export function iconChanges(icon) {
  if (icon?.kind === "raw") {
    const master = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="دولاري">' +
      '<image href="data:' + icon.mime + ';base64,' + icon.rawBase64 + '" x="0" y="0" width="512" height="512" preserveAspectRatio="xMidYMid meet"/>' +
      '</svg>\n';
    return [
      { path: "docs/dolary/branding/dolary-master.svg", content: master, encoding: "utf-8" },
      { path: icon.path, content: icon.rawBase64, encoding: "base64" }
    ];
  }
  const master = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="دولاري">' +
    '<image href="data:image/png;base64,' + icon.icon512Base64 + '" x="0" y="0" width="512" height="512" preserveAspectRatio="none"/>' +
    '</svg>\n';
  return [
    { path: "docs/dolary/branding/dolary-master.svg", content: master, encoding: "utf-8" },
    { path: "docs/dolary/dolary-card-logo-180.png", content: icon.icon180Base64, encoding: "base64" },
    { path: "docs/dolary/apple-touch-icon.png", content: icon.icon180Base64, encoding: "base64" },
    { path: "docs/dolary/pwa-icon-192.png", content: icon.icon180Base64, encoding: "base64" },
    { path: "docs/dolary/pwa-icon-512.png", content: icon.icon512Base64, encoding: "base64" }
  ];
}

export function iconManifest(activeIcon = {}) {
  const fresh = !!activeIcon?.icon512Base64 || activeIcon?.path512 === "docs/dolary/pwa-icon-512.png";
  return fresh ? [
    { src: "./pwa-icon-192.png?v=brand", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "./pwa-icon-512.png?v=brand", sizes: "512x512", type: "image/png", purpose: "any maskable" }
  ] : [
    { src: "./dolary-192.webp?v=brand", sizes: "192x192", type: "image/webp", purpose: "any" },
    { src: "./dolary-512.webp?v=brand", sizes: "512x512", type: "image/webp", purpose: "any maskable" }
  ];
}

export function iconDescriptor(icon) {
  return { kind: "generated", path180: "docs/dolary/dolary-card-logo-180.png", path192: "docs/dolary/pwa-icon-192.png", path512: "docs/dolary/pwa-icon-512.png" };
}

export function iconPreviewAsset(icon) {
  const base64 = icon?.kind === "raw" ? icon.rawBase64 : icon?.icon512Base64;
  const mime = icon?.kind === "raw" ? icon.mime : "image/png";
  if (!base64 || !MIME.has(mime) || base64.length > MAX_RAW_BASE64 || !B64.test(base64)) {
    throw new Error("invalid_icon");
  }
  let binary;
  try { binary = atob(base64); } catch (_) { throw new Error("invalid_icon"); }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { bytes, mime };
}

const MAX_VISUAL_BASE64 = 8_000_000;
export function normalizeDevVisual(input = {}) {
  const raw = String(input.visualBase64 || "").replace(/^data:image\/png;base64,/i, "");
  if (!raw || raw.length > MAX_VISUAL_BASE64 || !B64.test(raw)) throw new Error("invalid_visual");
  return { kind: "png", visualBase64: raw, mime: "image/png", path: "docs/dolary/branding/dolary-visual.png" };
}
export function visualChanges(visual) {
  if (!visual?.visualBase64) throw new Error("invalid_visual");
  return [
    { path: "docs/dolary/branding/dolary-visual.png", content: visual.visualBase64, encoding: "base64" },
    { path: "app/src/main/res/drawable-nodpi/dolary_visual.png", content: visual.visualBase64, encoding: "base64" }
  ];
}
export function visualPreviewAsset(visual) {
  const base64 = String(visual?.visualBase64 || "");
  if (!base64 || base64.length > MAX_VISUAL_BASE64 || !B64.test(base64)) throw new Error("invalid_visual");
  let binary;
  try { binary = atob(base64); } catch (_) { throw new Error("invalid_visual"); }
  const bytes = new Uint8Array(binary.length);
  for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  return { bytes, mime: "image/png" };
}
export function visualDescriptor() {
  return { kind: "png", path: "docs/dolary/branding/dolary-visual.png" };
}
