import bwipjs from 'bwip-js';
import JSZip from 'jszip';
import { buildSVG, svgToCanvas, canvasToBlob, friendlyError, is2D, isQR } from './render.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const form = $('#cfg');
const dataEl = $('#data');
const bcidEl = $('#bcid');
const LS_LAST = 'bcgen:last';
const LS_PRESETS = 'bcgen:presets';
const LS_THEME = 'bcgen:theme';

const state = {
  logo: null,
  zoom: 1,
  lastSample: '',
  lastSVG: null,
};

// ---------------------------------------------------------------- Simbologías
const SYMBOLS = [...bwipjs.symbolList].sort((a, b) => a.desc.localeCompare(b.desc));
const BY_ID = Object.fromEntries(SYMBOLS.map((s) => [s.bcid, s]));
const FAVORITES = [
  'code128', 'ean13', 'ean8', 'upca', 'upce', 'code39', 'code93', 'interleaved2of5', 'itf14',
  'gs1-128', 'codabar', 'qrcode', 'datamatrix', 'pdf417', 'azteccode', 'gs1datamatrix', 'maxicode',
].filter((id) => BY_ID[id]);

function fillSymbolSelect(filter = '') {
  const f = filter.trim().toLowerCase();
  const current = bcidEl.value;
  const match = (s) => !f || s.desc.toLowerCase().includes(f) || s.bcid.toLowerCase().includes(f);
  const opt = (s) => `<option value="${s.bcid}">${s.desc}</option>`;
  const favs = FAVORITES.map((id) => BY_ID[id]).filter(match);
  const all = SYMBOLS.filter(match);
  bcidEl.innerHTML =
    (favs.length ? `<optgroup label="Más usados">${favs.map(opt).join('')}</optgroup>` : '') +
    (all.length ? `<optgroup label="Todos (${all.length})">${all.map(opt).join('')}</optgroup>` : '');
  if (current && [...bcidEl.options].some((o) => o.value === current)) bcidEl.value = current;
}

function sampleOptions(bcid) {
  const s = BY_ID[bcid];
  if (!s) return '';
  return s.opts
    .split(/\s+/)
    .filter((t) => t && t !== 'includetext')
    .join(' ');
}

// ---------------------------------------------------------------- Config <-> formulario
function readCfg() {
  const cfg = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    cfg[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  return cfg;
}

function writeCfg(cfg) {
  for (const el of form.elements) {
    if (!el.name || !(el.name in cfg)) continue;
    if (el.type === 'checkbox') el.checked = !!cfg[el.name];
    else el.value = cfg[el.name];
  }
  if (cfg.bcid && bcidEl.value !== cfg.bcid) {
    $('#symbolSearch').value = '';
    fillSymbolSelect();
    bcidEl.value = cfg.bcid;
  }
  syncUI();
}

const DEFAULTS = (() => {
  fillSymbolSelect();
  bcidEl.value = 'code128';
  const textMode = form.elements.textMode;
  textMode.value = 'native';
  return readCfg();
})();

// ---------------------------------------------------------------- Estilos predefinidos
const BUILTIN = {
  'Clásico': {},
  'Etiqueta de producto': {
    textMode: 'custom', fontFamily: "Consolas, 'Lucida Console', monospace", fontSize: 18, letterSpacing: 3,
    titleText: 'Nombre del producto', titleSize: 22, borderWidth: 2, radius: 12, padding: 24,
  },
  'Degradado moderno': {
    barMode: 'gradient', barColor: '#7048e8', barColor2: '#1098ad', gradAngle: 0, textMode: 'custom',
    fontFamily: "'Segoe UI', Roboto, sans-serif", fontWeight: 600, textColor: '#5f3dc4', radius: 18, padding: 28,
  },
  'Modo oscuro': {
    barColor: '#ffffff', bgColor: '#111827', textColor: '#ffffff', titleColor: '#ffffff', textMode: 'custom',
    fontFamily: "'Segoe UI', Roboto, sans-serif", radius: 16, padding: 28,
  },
  'Puntos (2D)': {
    dotty: true, barColor: '#0b7285', borderWidth: 4, borderColor: '#0b7285', radius: 24, padding: 28,
    textMode: 'custom', textColor: '#0b7285', fontWeight: 700,
  },
};
const STYLE_ONLY_EXCLUDE = ['bcid', 'extraOptions', 'eclevel', 'includecheck', 'includecheckintext', 'parsefnc'];

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(LS_PRESETS)) || {}; } catch { return {}; }
}
function savePresets(p) {
  localStorage.setItem(LS_PRESETS, JSON.stringify(p));
}
function fillPresetSelect(selected = '') {
  const user = loadPresets();
  const sel = $('#presetSelect');
  sel.innerHTML =
    `<option value="">— Estilos —</option>` +
    `<optgroup label="Predefinidos">${Object.keys(BUILTIN).map((n) => `<option value="b:${n}">${n}</option>`).join('')}</optgroup>` +
    (Object.keys(user).length
      ? `<optgroup label="Mis estilos">${Object.keys(user).map((n) => `<option value="u:${n}">${n}</option>`).join('')}</optgroup>`
      : '');
  sel.value = selected;
}

$('#presetSelect').addEventListener('change', (e) => {
  const v = e.target.value;
  if (!v) return;
  const current = readCfg();
  if (v.startsWith('b:')) {
    const style = { ...DEFAULTS, ...BUILTIN[v.slice(2)] };
    for (const k of STYLE_ONLY_EXCLUDE) style[k] = current[k];
    writeCfg(style);
  } else {
    const p = loadPresets()[v.slice(2)];
    if (p) {
      writeCfg({ ...DEFAULTS, ...p.cfg });
      if (p.logo !== undefined) setLogo(p.logo);
    }
  }
  render();
});

$('#savePreset').addEventListener('click', () => {
  const name = prompt('Nombre del estilo:');
  if (!name) return;
  const p = loadPresets();
  p[name] = { cfg: readCfg(), logo: state.logo };
  try {
    savePresets(p);
  } catch {
    delete p[name].logo;
    savePresets(p);
    toast('Guardado sin logo (demasiado grande para el almacenamiento local)');
  }
  fillPresetSelect('u:' + name);
  toast(`Estilo «${name}» guardado`);
});

$('#deletePreset').addEventListener('click', () => {
  const v = $('#presetSelect').value;
  if (!v.startsWith('u:')) return toast('Selecciona uno de tus estilos para eliminarlo');
  const name = v.slice(2);
  if (!confirm(`¿Eliminar el estilo «${name}»?`)) return;
  const p = loadPresets();
  delete p[name];
  savePresets(p);
  fillPresetSelect();
});

$('#exportConfig').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ cfg: readCfg(), data: dataEl.value, logo: state.logo }, null, 2)], {
    type: 'application/json',
  });
  downloadBlob(blob, 'configuracion-codigo.json');
});

$('#importConfig').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    writeCfg({ ...DEFAULTS, ...(obj.cfg || obj) });
    if (typeof obj.data === 'string') dataEl.value = obj.data;
    setLogo(obj.logo || null);
    render();
    toast('Configuración importada');
  } catch {
    toast('El archivo no es una configuración válida');
  }
  e.target.value = '';
});

// ---------------------------------------------------------------- Visibilidad dinámica
function syncUI() {
  const cfg = readCfg();
  const show = (sel, on) => $$(sel, form).forEach((el) => (el.hidden = !on));
  show('.qr-only', isQR(cfg.bcid));
  show('.linear-only', !is2D(cfg.bcid));
  show('.twod-only', is2D(cfg.bcid));
  show('.grad-only', cfg.barMode === 'gradient');
  show('.text-on', cfg.textMode !== 'none');
  show('.native-only', cfg.textMode === 'native');
  show('.custom-only', cfg.textMode === 'custom');
  show('.title-on', !!cfg.titleText.trim());
  $$('.field.range', form).forEach((lab) => {
    const input = $('input', lab);
    const out = $('output', lab);
    if (out) out.textContent = input.value;
  });
}

// ---------------------------------------------------------------- Logo
function setLogo(dataUrl) {
  state.logo = dataUrl;
  const t = $('#logoThumb');
  t.src = dataUrl || '';
  t.hidden = !dataUrl;
}
$('#logoFile').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    setLogo(r.result);
    form.elements.logoEnabled.checked = true;
    if (isQR(bcidEl.value)) form.elements.eclevel.value = 'H';
    render();
  };
  r.readAsDataURL(f);
  e.target.value = '';
});
$('#logoClear').addEventListener('click', () => {
  setLogo(null);
  render();
});

// ---------------------------------------------------------------- Render individual
let renderTimer;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 120);
}

function render() {
  syncUI();
  const cfg = readCfg();
  const errEl = $('#error');
  try {
    const out = buildSVG(cfg, dataEl.value, { logo: state.logo });
    state.lastSVG = out;
    $('#previewInner').innerHTML = out.svg;
    applyZoom();
    $('#dims').textContent = `${out.width} × ${out.height} px (1×)`;
    errEl.hidden = true;
    $('#preview').classList.remove('stale');
  } catch (err) {
    state.lastSVG = null;
    errEl.textContent = '⚠ ' + friendlyError(err);
    errEl.hidden = false;
    $('#preview').classList.add('stale');
  }
  localStorage.setItem(LS_LAST, JSON.stringify({ cfg, data: dataEl.value, logo: state.logo }));
}

function applyZoom() {
  const svg = $('#previewInner svg');
  if (!svg || !state.lastSVG) return;
  svg.style.width = state.lastSVG.width * state.zoom + 'px';
  svg.style.height = state.lastSVG.height * state.zoom + 'px';
  $('#zoomLabel').textContent = Math.round(state.zoom * 100) + '%';
}
function zoomFit() {
  if (!state.lastSVG) return;
  const box = $('#preview').getBoundingClientRect();
  const z = Math.min((box.width - 48) / state.lastSVG.width, (box.height - 48) / state.lastSVG.height);
  state.zoom = Math.max(0.1, Math.min(z, 8));
  applyZoom();
}
$('#zoomIn').addEventListener('click', () => { state.zoom = Math.min(8, state.zoom * 1.25); applyZoom(); });
$('#zoomOut').addEventListener('click', () => { state.zoom = Math.max(0.1, state.zoom / 1.25); applyZoom(); });
$('#zoomFit').addEventListener('click', zoomFit);
$('#previewBg').addEventListener('change', (e) => {
  $('#preview').className = 'preview ' + e.target.value;
});

form.addEventListener('input', (e) => {
  if (e.target.id === 'symbolSearch') return;
  scheduleRender();
});
form.addEventListener('change', (e) => {
  if (e.target.id === 'symbolSearch') return;
  scheduleRender();
});
dataEl.addEventListener('input', scheduleRender);

$('#symbolSearch').addEventListener('input', (e) => {
  fillSymbolSelect(e.target.value);
  if (bcidEl.value) onSymbolChange();
});
bcidEl.addEventListener('change', onSymbolChange);

function onSymbolChange() {
  const s = BY_ID[bcidEl.value];
  if (!s) return;
  // si el contenido actual era el ejemplo anterior (o está vacío), lo cambiamos por el nuevo ejemplo
  if (!dataEl.value.trim() || dataEl.value === state.lastSample) {
    dataEl.value = s.text;
  }
  state.lastSample = s.text;
  form.elements.extraOptions.value = sampleOptions(s.bcid);
  scheduleRender();
}

$('#sampleBtn').addEventListener('click', () => {
  const s = BY_ID[bcidEl.value];
  if (!s) return;
  dataEl.value = s.text;
  state.lastSample = s.text;
  form.elements.extraOptions.value = sampleOptions(s.bcid);
  render();
});

// Combinaciones rápidas de color
const SWATCHES = [
  ['#000000', '#ffffff'], ['#1e3a8a', '#ffffff'], ['#ffffff', '#000000'], ['#0f5132', '#f0fdf4'],
  ['#7c2d12', '#fff7ed'], ['#5f3dc4', '#f3f0ff'], ['#c92a2a', '#ffffff'], ['#22d3ee', '#0f172a'],
];
$('#swatches').innerHTML = SWATCHES.map(
  ([b, g]) => `<button type="button" class="swatch" data-b="${b}" data-g="${g}" style="--b:${b};--g:${g}" title="${b} / ${g}"></button>`
).join('');
$('#swatches').addEventListener('click', (e) => {
  const sw = e.target.closest('.swatch');
  if (!sw) return;
  form.elements.barMode.value = 'solid';
  form.elements.barColor.value = sw.dataset.b;
  form.elements.bgColor.value = sw.dataset.g;
  form.elements.textColor.value = sw.dataset.b;
  form.elements.titleColor.value = sw.dataset.b;
  form.elements.transparent.checked = false;
  render();
});

// ---------------------------------------------------------------- Exportación
function fileNameFor(cfg, data, ext) {
  const base = (cfg.fileName || 'codigo').replace(/\{data\}/g, data);
  const safe = base.replace(/[\\/:*?"<>|\n\r\t]+/g, '_').slice(0, 120) || 'codigo';
  return `${safe}.${ext}`;
}

async function exportBlob(out, cfg) {
  const fmt = cfg.exportFormat;
  if (fmt === 'svg') return new Blob([out.svg], { type: 'image/svg+xml' });
  const needsBg = fmt === 'jpeg' && cfg.transparent ? '#ffffff' : null;
  const canvas = await svgToCanvas(out.svg, out.width, out.height, +cfg.exportScale || 1, needsBg);
  return canvasToBlob(canvas, 'image/' + fmt);
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

$('#download').addEventListener('click', async () => {
  if (!state.lastSVG) return toast('Corrige el error antes de descargar');
  const cfg = readCfg();
  const blob = await exportBlob(state.lastSVG, cfg);
  downloadBlob(blob, fileNameFor(cfg, dataEl.value, cfg.exportFormat === 'jpeg' ? 'jpg' : cfg.exportFormat));
});

$('#copyImg').addEventListener('click', async () => {
  if (!state.lastSVG) return;
  try {
    const cfg = readCfg();
    const c = await svgToCanvas(state.lastSVG.svg, state.lastSVG.width, state.lastSVG.height, +cfg.exportScale || 1);
    const blob = await canvasToBlob(c);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Imagen copiada al portapapeles');
  } catch {
    toast('Tu navegador no permite copiar imágenes');
  }
});

$('#copySvg').addEventListener('click', async () => {
  if (!state.lastSVG) return;
  await navigator.clipboard.writeText(state.lastSVG.svg);
  toast('SVG copiado al portapapeles');
});

function printHTML(bodyHTML, extraCSS = '') {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  doc.open();
  doc.write(`<!DOCTYPE html><html><head><title>Imprimir</title><style>
    @page { margin: 10mm; } body { margin: 0; } svg { max-width: 100%; height: auto; }
    ${extraCSS}</style></head><body>${bodyHTML}</body></html>`);
  doc.close();
  iframe.contentWindow.onafterprint = () => iframe.remove();
  setTimeout(() => {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(() => iframe.remove(), 60000);
  }, 250);
}

$('#print').addEventListener('click', () => {
  if (!state.lastSVG) return;
  printHTML(`<div style="display:flex;justify-content:center">${state.lastSVG.svg}</div>`);
});

// ---------------------------------------------------------------- Lote
function batchItems() {
  const useTitle = $('#batchTitleFromData').checked;
  return $('#batchList')
    .value.split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      if (useTitle && line.includes('|')) {
        const i = line.indexOf('|');
        return { data: line.slice(0, i).trim(), title: line.slice(i + 1).trim() };
      }
      return { data: line, title: null };
    });
}

function buildBatch(items) {
  const cfg = readCfg();
  return items.map((it) => {
    const c = it.title != null ? { ...cfg, titleText: it.title } : cfg;
    try {
      return { ...it, out: buildSVG(c, it.data, { logo: state.logo }) };
    } catch (err) {
      return { ...it, error: friendlyError(err) };
    }
  });
}

$('#seqGen').addEventListener('click', () => {
  const pre = $('#seqPrefix').value;
  const suf = $('#seqSuffix').value;
  const start = +$('#seqStart').value || 0;
  const count = Math.min(5000, Math.max(1, +$('#seqCount').value || 1));
  const step = +$('#seqStep').value || 1;
  const pad = +$('#seqPad').value || 0;
  const lines = [];
  for (let i = 0; i < count; i++) lines.push(pre + String(start + i * step).padStart(pad, '0') + suf);
  $('#batchList').value = lines.join('\n');
});

$('#batchRender').addEventListener('click', () => {
  const items = batchItems();
  if (!items.length) return toast('Añade al menos un valor');
  const res = buildBatch(items.slice(0, 300));
  const errors = res.filter((r) => r.error).length;
  $('#batchPreview').innerHTML = res
    .map((r) =>
      r.error
        ? `<figure class="bitem err"><div>⚠ ${escapeHTML(r.error)}</div><figcaption>${escapeHTML(r.data)}</figcaption></figure>`
        : `<figure class="bitem">${r.out.svg}<figcaption>${escapeHTML(r.data)}</figcaption></figure>`
    )
    .join('');
  $('#batchStatus').textContent =
    `${items.length} valores` + (items.length > 300 ? ' (vista previa de los primeros 300)' : '') + (errors ? ` · ${errors} con error` : '');
});

$('#batchZip').addEventListener('click', async () => {
  const items = batchItems();
  if (!items.length) return toast('Añade al menos un valor');
  const cfg = readCfg();
  const ext = cfg.exportFormat === 'jpeg' ? 'jpg' : cfg.exportFormat;
  const zip = new JSZip();
  const used = new Set();
  const status = $('#batchStatus');
  let ok = 0;
  const failed = [];
  const res = buildBatch(items);
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    status.textContent = `Generando ${i + 1} / ${res.length}…`;
    if (r.error) { failed.push(`${r.data}\t${r.error}`); continue; }
    let name = fileNameFor(cfg, r.data, ext);
    if (used.has(name)) name = name.replace(/(\.\w+)$/, `-${i + 1}$1`);
    used.add(name);
    zip.file(name, await exportBlob(r.out, cfg));
    ok++;
    if (i % 25 === 0) await new Promise((r) => setTimeout(r));
  }
  if (failed.length) zip.file('errores.txt', failed.join('\n'));
  status.textContent = 'Comprimiendo…';
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, 'codigos-de-barras.zip');
  status.textContent = `ZIP listo: ${ok} códigos` + (failed.length ? `, ${failed.length} con error (ver errores.txt)` : '');
});

$('#batchPrint').addEventListener('click', () => {
  const items = batchItems();
  if (!items.length) return toast('Añade al menos un valor');
  const res = buildBatch(items).filter((r) => !r.error);
  const cols = Math.max(1, +$('#batchCols').value || 3);
  const gap = Math.max(0, +$('#batchGap').value || 0);
  printHTML(
    `<div class="sheet">${res.map((r) => `<div class="cell">${r.out.svg}</div>`).join('')}</div>`,
    `.sheet{display:grid;grid-template-columns:repeat(${cols},1fr);gap:${gap}mm}
     .cell{display:flex;align-items:center;justify-content:center;break-inside:avoid}`
  );
});

// ---------------------------------------------------------------- Pestañas, tema, utilidades
$$('.tab').forEach((t) =>
  t.addEventListener('click', () => {
    $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $$('.panel').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
  })
);

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem(LS_THEME, t);
}
$('#themeToggle').addEventListener('click', () =>
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

function escapeHTML(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

// ---------------------------------------------------------------- Arranque
setTheme(localStorage.getItem(LS_THEME) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
fillPresetSelect();
try {
  const last = JSON.parse(localStorage.getItem(LS_LAST));
  if (last && last.cfg) {
    writeCfg({ ...DEFAULTS, ...last.cfg });
    dataEl.value = last.data ?? '';
    setLogo(last.logo || null);
    state.lastSample = BY_ID[bcidEl.value]?.text || '';
  } else throw 0;
} catch {
  writeCfg(DEFAULTS);
  dataEl.value = 'HOLA-2026';
  state.lastSample = 'HOLA-2026';
  setLogo(null);
}
render();
requestAnimationFrame(zoomFit);
