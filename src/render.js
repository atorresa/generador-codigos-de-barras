// Motor de renderizado: genera un SVG completo (código + texto + marco + logo)
// a partir de una configuración, y lo rasteriza a PNG/JPEG/WebP cuando hace falta.
import bwipjs from 'bwip-js';

const BAR_SENTINEL = '010203'; // color temporal para poder sustituirlo por degradados

const TWO_D = /qr|matrix|pdf417|aztec|maxicode|dotcode|hanxin|codeone|ultracode|mailmark|jabcode|codablock|code16k|code49|channelcode|rune/i;

export function is2D(bcid) {
  return TWO_D.test(bcid);
}

export function isQR(bcid) {
  return /qrcode/i.test(bcid);
}

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const hex = (c) => String(c || '#000000').replace('#', '');

/** Convierte "eclevel=H version=5 parse" en { eclevel:'H', version:'5', parse:true } */
export function parseExtraOptions(str) {
  const out = {};
  if (!str) return out;
  for (const tok of str.trim().split(/\s+/)) {
    if (!tok) continue;
    const i = tok.indexOf('=');
    if (i === -1) out[tok] = true;
    else out[tok.slice(0, i)] = tok.slice(i + 1);
  }
  return out;
}

let measureCtx;
function measureText(text, font, letterSpacing) {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = font;
  const lines = String(text).split('\n');
  let max = 0;
  for (const l of lines) {
    const w = measureCtx.measureText(l).width + Math.max(0, l.length - 1) * letterSpacing;
    if (w > max) max = w;
  }
  return max;
}

function fontCss(f) {
  return `${f.italic ? 'italic ' : ''}${f.weight} ${f.size}px ${f.family}`;
}

/** Bloque de texto multilínea en SVG. */
function textBlock(text, f, x, y, anchor) {
  const lines = String(text).split('\n');
  const lh = f.size * 1.2;
  const tspans = lines
    .map((l, i) => `<tspan x="${x}" y="${y + f.size * 0.82 + i * lh}">${esc(l) || ' '}</tspan>`)
    .join('');
  return `<text font-family="${esc(f.family)}" font-size="${f.size}" font-weight="${f.weight}"${
    f.italic ? ' font-style="italic"' : ''
  } fill="${f.color}" letter-spacing="${f.spacing}" text-anchor="${anchor}">${tspans}</text>`;
}

function blockHeight(text, f) {
  return String(text).split('\n').length * f.size * 1.2;
}

function anchorFor(align) {
  return align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
}

function xFor(align, x0, width) {
  return align === 'left' ? x0 : align === 'right' ? x0 + width : x0 + width / 2;
}

/**
 * Genera el SVG final.
 * @param {object} cfg  configuración completa de estilo
 * @param {string} data contenido a codificar
 * @param {object} assets { logo: dataURL | null }
 * @returns {{ svg: string, width: number, height: number }}
 */
export function buildSVG(cfg, data, assets = {}) {
  const bcid = cfg.bcid;
  const twoD = is2D(bcid);

  // ---------- 1. Código de barras base (bwip-js) ----------
  const opts = {
    bcid,
    text: data,
    scaleX: +cfg.scaleX || 2,
    scaleY: +cfg.scaleY || +cfg.scaleX || 2,
    barcolor: cfg.barMode === 'gradient' ? BAR_SENTINEL : hex(cfg.barColor),
  };
  if (!twoD && +cfg.height > 0) opts.height = +cfg.height;
  if (cfg.includecheck) opts.includecheck = true;
  if (cfg.includecheckintext) opts.includecheckintext = true;
  if (cfg.dotty && twoD) opts.dotty = true;
  if (+cfg.inkspread) opts.inkspread = +cfg.inkspread;
  if (isQR(bcid) && cfg.eclevel) opts.eclevel = cfg.eclevel;
  if (cfg.parsefnc) opts.parsefnc = true;
  if (cfg.textMode === 'native') {
    opts.includetext = true;
    opts.textsize = +cfg.nativeTextSize || 10;
    opts.textxalign = cfg.nativeTextX || 'center';
    opts.textyalign = cfg.nativeTextY || 'below';
    opts.textyoffset = +cfg.nativeTextGap || 0;
    opts.textcolor = hex(cfg.textColor);
    if (cfg.textContent && cfg.textContent.trim()) opts.alttext = cfg.textContent;
  }
  Object.assign(opts, parseExtraOptions(cfg.extraOptions));

  const raw = bwipjs.toSVG(opts);
  const vb = raw.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const bw = +vb[1];
  const bh = +vb[2];
  let inner = raw.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

  let defs = '';
  if (cfg.barMode === 'gradient') {
    const a = ((+cfg.gradAngle || 0) * Math.PI) / 180;
    const cx = bw / 2, cy = bh / 2;
    const r = (Math.abs(Math.cos(a)) * bw + Math.abs(Math.sin(a)) * bh) / 2;
    const x1 = cx - Math.cos(a) * r, y1 = cy - Math.sin(a) * r;
    const x2 = cx + Math.cos(a) * r, y2 = cy + Math.sin(a) * r;
    defs += `<linearGradient id="bcgrad" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
<stop offset="0" stop-color="${cfg.barColor}"/><stop offset="1" stop-color="${cfg.barColor2}"/></linearGradient>`;
    inner = inner.split('#' + BAR_SENTINEL).join('url(#bcgrad)');
  }

  // ---------- 2. Textos personalizados ----------
  const textFont = {
    family: cfg.fontFamily,
    size: +cfg.fontSize || 16,
    weight: cfg.fontWeight || 400,
    italic: !!cfg.fontItalic,
    color: cfg.textColor,
    spacing: +cfg.letterSpacing || 0,
  };
  const titleFont = {
    ...textFont,
    size: +cfg.titleSize || 18,
    weight: cfg.titleWeight || 700,
    color: cfg.titleColor,
    italic: false,
  };

  const customText =
    cfg.textMode === 'custom' ? (cfg.textContent && cfg.textContent.length ? cfg.textContent : data) : '';
  const title = cfg.titleText || '';
  const gap = +cfg.textGap || 0;

  const textW = customText ? measureText(customText, fontCss(textFont), textFont.spacing) : 0;
  const titleW = title ? measureText(title, fontCss(titleFont), titleFont.spacing) : 0;
  const contentW = Math.max(bw, textW, titleW);

  const pad = +cfg.padding || 0;
  const border = +cfg.borderWidth || 0;
  const inset = pad + border;

  let y = inset;
  const parts = [];

  if (title) {
    parts.push(textBlock(title, titleFont, xFor(cfg.titleAlign, inset, contentW), y, anchorFor(cfg.titleAlign)));
    y += blockHeight(title, titleFont) + (+cfg.titleGap || 0);
  }
  if (customText && cfg.textPosition === 'above') {
    parts.push(textBlock(customText, textFont, xFor(cfg.textAlign, inset, contentW), y, anchorFor(cfg.textAlign)));
    y += blockHeight(customText, textFont) + gap;
  }

  // posición horizontal del código dentro del contenido
  const bx =
    cfg.barcodeAlign === 'left' ? inset : cfg.barcodeAlign === 'right' ? inset + contentW - bw : inset + (contentW - bw) / 2;
  const by = y;
  parts.push(`<g transform="translate(${bx} ${by})">${inner}</g>`);
  y += bh;

  // logo centrado (útil sobre todo en QR con corrección H)
  if (assets.logo && cfg.logoEnabled) {
    const side = (Math.min(bw, bh) * (+cfg.logoSize || 20)) / 100;
    const lx = bx + (bw - side) / 2;
    const ly = by + (bh - side) / 2;
    if (cfg.logoBg) {
      const lp = +cfg.logoPadding || 0;
      parts.push(
        `<rect x="${lx - lp}" y="${ly - lp}" width="${side + 2 * lp}" height="${side + 2 * lp}" rx="${
          +cfg.logoRadius || 0
        }" fill="${cfg.logoBgColor}"/>`
      );
    }
    parts.push(
      `<image href="${assets.logo}" x="${lx}" y="${ly}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet"/>`
    );
  }

  if (customText && cfg.textPosition !== 'above') {
    y += gap;
    parts.push(textBlock(customText, textFont, xFor(cfg.textAlign, inset, contentW), y, anchorFor(cfg.textAlign)));
    y += blockHeight(customText, textFont);
  }

  const W = Math.ceil(contentW + inset * 2);
  const H = Math.ceil(y + inset);
  const radius = +cfg.radius || 0;

  let bg = '';
  if (!cfg.transparent) {
    bg = `<rect x="0" y="0" width="${W}" height="${H}" rx="${radius}" fill="${cfg.bgColor}"/>`;
  }
  let frame = '';
  if (border > 0) {
    frame = `<rect x="${border / 2}" y="${border / 2}" width="${W - border}" height="${H - border}" rx="${Math.max(
      0,
      radius - border / 2
    )}" fill="none" stroke="${cfg.borderColor}" stroke-width="${border}"/>`;
  }

  let body = `${bg}${parts.join('')}${frame}`;

  // ---------- 3. Rotación global ----------
  const rot = ((+cfg.rotation || 0) % 360 + 360) % 360;
  let OW = W, OH = H;
  if (rot === 90) { body = `<g transform="translate(${H} 0) rotate(90)">${body}</g>`; OW = H; OH = W; }
  else if (rot === 180) { body = `<g transform="translate(${W} ${H}) rotate(180)">${body}</g>`; }
  else if (rot === 270) { body = `<g transform="translate(0 ${W}) rotate(270)">${body}</g>`; OW = H; OH = W; }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${OW}" height="${OH}" viewBox="0 0 ${OW} ${OH}">${
    defs ? `<defs>${defs}</defs>` : ''
  }${body}</svg>`;

  return { svg, width: OW, height: OH };
}

/** Rasteriza un SVG a canvas con multiplicador de resolución. */
export async function svgToCanvas(svg, width, height, mult = 1, fillBg = null) {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.round(width * mult);
  c.height = Math.round(height * mult);
  const ctx = c.getContext('2d');
  if (fillBg) {
    ctx.fillStyle = fillBg;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
  return new Promise((res) => canvas.toBlob(res, type, quality));
}

/** Traduce los errores de BWIPP a algo legible. */
export function friendlyError(err) {
  const msg = String(err && err.message ? err.message : err);
  const m = msg.match(/^bwipp\.(\w+)#\d+:\s*(.*)$/);
  return m ? `${m[2]} (${m[1]})` : msg;
}
