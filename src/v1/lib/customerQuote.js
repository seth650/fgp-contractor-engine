/**
 * Customer-facing estimate export (PDF + JPG). Shows scope, days, price, and brand — never cost, overhead,
 * or margin. One canvas renderer feeds both formats so they always match.
 *
 * HANDOFF: the PDF embeds the rendered page as an image. Move to server-side rendering (e.g. headless
 * Chromium) if FGP wants selectable text or e-signature.
 */
import { jsPDF } from "jspdf";

const W = 816; // US Letter @ 96 dpi
const H = 1056;
const SCALE = 2;
const NAVY = "#131d37";
const BLUE = "#25396e";
const RED = "#e13232";
const MUTED = "#6b7280";
const LINE = "#e6e1da";

const usd = (n) => (Number(n) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrap(ctx, text, maxWidth) {
  const out = [];
  String(text || "")
    .split(/\n/)
    .forEach((para) => {
      let line = "";
      para.split(/\s+/).forEach((word) => {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          out.push(line);
          line = word;
        } else line = test;
      });
      out.push(line);
    });
  return out;
}

function fitImage(ctx, img, x, y, maxW, maxH) {
  if (!img) return 0;
  const r = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * r;
  const h = img.height * r;
  ctx.drawImage(img, x, y + (maxH - h) / 2, w, h);
  return w;
}

/** data: { company, customer, number, date, validDays, title, systemLabel, sf, days, scope, lines[{description,qty,unit,amount}], subtotal, discount, tax, total, certified } */
export async function renderQuoteCanvas(data) {
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  ctx.scale(SCALE, SCALE);
  const font = (w, s) => `${w} ${s}px Geist, "Segoe UI", system-ui, sans-serif`;

  const [logo, badge, ecos, fgp] = await Promise.all([
    loadImage(data.company.logo),
    loadImage(data.certified ? "/brand/fgp-certified-badge.png" : null),
    loadImage("/brand/ecos/ecos-wordmark-light.svg"),
    loadImage("/brand/fgp-logo-red.png"),
  ]);

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);

  // Header band
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W, 112);
  ctx.fillStyle = RED;
  ctx.fillRect(0, 112, W, 4);
  if (logo) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(40, 24, 150, 64, 8);
    ctx.fill();
    fitImage(ctx, logo, 50, 30, 130, 52);
  } else {
    ctx.fillStyle = "#fff";
    ctx.font = font(800, 24);
    ctx.fillText(data.company.name, 40, 64);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#fff";
  ctx.font = font(800, 22);
  ctx.fillText("ESTIMATE", W - 40, 52);
  ctx.font = font(400, 12);
  ctx.globalAlpha = 0.8;
  ctx.fillText(`${data.number} · ${data.date}`, W - 40, 72);
  ctx.fillText(`Valid ${data.validDays || 30} days`, W - 40, 88);
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";

  // Parties
  let y = 150;
  ctx.fillStyle = MUTED;
  ctx.font = font(700, 10);
  ctx.fillText("PREPARED FOR", 40, y);
  ctx.fillText("FROM", W / 2 + 20, y);
  ctx.fillStyle = NAVY;
  ctx.font = font(700, 15);
  ctx.fillText(data.customer.name || "Customer", 40, y + 22);
  ctx.fillText(data.company.name, W / 2 + 20, y + 22);
  ctx.font = font(400, 12);
  ctx.fillStyle = "#3b4252";
  [data.customer.address, data.customer.phone, data.customer.email].filter(Boolean).forEach((t, i) => ctx.fillText(t, 40, y + 42 + i * 17));
  [data.company.phone, data.company.email].filter(Boolean).forEach((t, i) => ctx.fillText(t, W / 2 + 20, y + 42 + i * 17));

  // Project summary tiles
  y = 262;
  const tiles = [
    ["SYSTEM", data.systemLabel || "Custom scope"],
    ["AREA", data.sf ? `${Number(data.sf).toLocaleString()} ft²` : "—"],
    ["SCHEDULED", data.days ? `${data.days} work day${data.days === 1 ? "" : "s"}` : "—"],
  ];
  const tw = (W - 80 - 24) / 3;
  tiles.forEach(([k, v], i) => {
    const x = 40 + i * (tw + 12);
    ctx.fillStyle = "#f5f3f0";
    ctx.beginPath();
    ctx.roundRect(x, y, tw, 58, 8);
    ctx.fill();
    ctx.fillStyle = MUTED;
    ctx.font = font(700, 9);
    ctx.fillText(k, x + 14, y + 20);
    ctx.fillStyle = NAVY;
    ctx.font = font(700, 14);
    ctx.fillText(wrap(ctx, v, tw - 28)[0], x + 14, y + 42);
  });

  // Scope
  y = 350;
  if (data.title || data.scope) {
    ctx.fillStyle = NAVY;
    ctx.font = font(800, 15);
    ctx.fillText(data.title || "Scope of work", 40, y);
    ctx.font = font(400, 12);
    ctx.fillStyle = "#3b4252";
    const lines = wrap(ctx, data.scope || "", W - 80).slice(0, 6);
    lines.forEach((l, i) => ctx.fillText(l, 40, y + 22 + i * 17));
    y += 30 + lines.length * 17;
  }

  // Line items
  y += 10;
  ctx.fillStyle = BLUE;
  ctx.fillRect(40, y, W - 80, 28);
  ctx.fillStyle = "#fff";
  ctx.font = font(700, 10);
  ctx.fillText("DESCRIPTION", 54, y + 18);
  ctx.textAlign = "right";
  ctx.fillText("QTY", W - 190, y + 18);
  ctx.fillText("AMOUNT", W - 54, y + 18);
  ctx.textAlign = "left";
  y += 28;
  const maxRows = 14;
  data.lines.slice(0, maxRows).forEach((l, i) => {
    if (i % 2 === 1) {
      ctx.fillStyle = "#faf8f5";
      ctx.fillRect(40, y, W - 80, 30);
    }
    ctx.fillStyle = NAVY;
    ctx.font = font(500, 12);
    ctx.fillText(wrap(ctx, l.description, W - 320)[0], 54, y + 19);
    ctx.textAlign = "right";
    ctx.fillStyle = "#3b4252";
    ctx.fillText(`${Number(l.qty).toLocaleString()} ${l.unit || ""}`.trim(), W - 190, y + 19);
    ctx.fillStyle = NAVY;
    ctx.fillText(usd(l.amount), W - 54, y + 19);
    ctx.textAlign = "left";
    y += 30;
  });
  if (data.lines.length > maxRows) {
    ctx.fillStyle = MUTED;
    ctx.font = font(400, 11);
    ctx.fillText(`+ ${data.lines.length - maxRows} more items`, 54, y + 16);
    y += 24;
  }
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(40, y + 6);
  ctx.lineTo(W - 40, y + 6);
  ctx.stroke();

  // Totals
  y += 30;
  const rows = [["Subtotal", data.subtotal]];
  if (data.discount > 0) rows.push(["Discount", -data.discount]);
  if (data.tax > 0) rows.push(["Tax", data.tax]);
  ctx.font = font(500, 12);
  rows.forEach(([k, v]) => {
    ctx.fillStyle = "#3b4252";
    ctx.fillText(k, W - 300, y);
    ctx.textAlign = "right";
    ctx.fillText(usd(v), W - 54, y);
    ctx.textAlign = "left";
    y += 20;
  });
  ctx.fillStyle = NAVY;
  ctx.beginPath();
  ctx.roundRect(W - 314, y - 6, 274, 46, 8);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = font(700, 12);
  ctx.fillText("TOTAL", W - 298, y + 22);
  ctx.textAlign = "right";
  ctx.font = font(800, 20);
  ctx.fillText(usd(data.total), W - 54, y + 24);
  ctx.textAlign = "left";

  // Accept block
  const ay = H - 230;
  ctx.strokeStyle = LINE;
  ctx.strokeRect(40, ay, 400, 90);
  ctx.fillStyle = MUTED;
  ctx.font = font(700, 9);
  ctx.fillText("ACCEPTED BY", 54, ay + 20);
  ctx.beginPath();
  ctx.moveTo(54, ay + 64);
  ctx.lineTo(300, ay + 64);
  ctx.moveTo(320, ay + 64);
  ctx.lineTo(426, ay + 64);
  ctx.stroke();
  ctx.font = font(400, 9);
  ctx.fillText("Signature", 54, ay + 78);
  ctx.fillText("Date", 320, ay + 78);
  if (badge) fitImage(ctx, badge, W - 150, ay - 6, 104, 104);

  // Footer: Floorguard + Powered by ECOS (owner mark on exported quotes)
  ctx.fillStyle = "#f5f3f0";
  ctx.fillRect(0, H - 64, W, 64);
  if (fgp) fitImage(ctx, fgp, 40, H - 50, 120, 36);
  ctx.fillStyle = MUTED;
  ctx.font = font(400, 10);
  ctx.textAlign = "center";
  ctx.fillText(data.certified ? "Floorguard Certified Installer" : "Floorguard materials", W / 2, H - 28);
  ctx.textAlign = "right";
  ctx.font = font(600, 9);
  const ecosW = ecos ? 64 : 0;
  ctx.fillText("POWERED BY", W - 48 - ecosW, H - 28);
  ctx.textAlign = "left";
  if (ecos) fitImage(ctx, ecos, W - 40 - ecosW, H - 42, ecosW, 22);

  return canvas;
}

export async function downloadQuoteJpg(data) {
  const canvas = await renderQuoteCanvas(data);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/jpeg", 0.92);
  a.download = `${data.number}.jpg`;
  a.click();
}

export async function quotePdfUrl(data) {
  const canvas = await renderQuoteCanvas(data);
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  doc.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 612, 792);
  return URL.createObjectURL(doc.output("blob"));
}

export async function downloadQuotePdf(data) {
  const url = await quotePdfUrl(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${data.number}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
