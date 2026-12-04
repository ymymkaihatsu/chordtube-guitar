const $ = (id) => document.getElementById(id);
const toggles = ['enabled', 'inbar', 'smooth', 'scrollLock'];
chrome.storage.sync.get(null, (v) => {
  toggles.forEach((k) => { $(k).checked = v[k] ?? (k !== 'barre'); });
  $('mode').value = v.mode || (v.barre ? 'barre' : 'open');
  $('panelPos').value = v.panelPos || 'top';
  $('instrument').value = v.instrument || 'guitar';
  $('gtrOrient').value = ['h', 'hr'].includes(v.gtrOrient) ? v.gtrOrient : 'v';
  $('pnoOrient').value = ['v', 'vr'].includes(v.pnoOrient) ? v.pnoOrient : 'h';
  $('lefty').checked = !!v.lefty;
  $('count').value = String(v.count ?? 4);
});
toggles.forEach((k) => $(k).addEventListener('change', () => chrome.storage.sync.set({ [k]: $(k).checked })));
$('instrument').addEventListener('change', () => chrome.storage.sync.set({ instrument: $('instrument').value }));
// 図の向き（ギター・ピアノそれぞれで覚える）
$('gtrOrient').addEventListener('change', () => chrome.storage.sync.set({ gtrOrient: $('gtrOrient').value }));
$('pnoOrient').addEventListener('change', () => chrome.storage.sync.set({ pnoOrient: $('pnoOrient').value }));
$('lefty').addEventListener('change', () => chrome.storage.sync.set({ lefty: $('lefty').checked }));
// 右上／右下を選び直したら、ドラッグで動かした位置は解除する
$('panelPos').addEventListener('change', () => { chrome.storage.sync.set({ panelPos: $('panelPos').value }); chrome.storage.sync.remove('panelXY'); });
$('mode').addEventListener('change', () => chrome.storage.sync.set({ mode: $('mode').value }));
$('count').addEventListener('change', () => chrome.storage.sync.set({ count: Number($('count').value) }));

// 表示の調整（スライダー）
const ranges = {
  layWidth: { def: 0, fmt: (v) => (v === 0 ? '標準' : v === 100 ? '画面いっぱい' : `${v}%`) },
  rowH: { def: 92, fmt: (v) => `${v}px` },
  nameScale: { def: 100, fmt: (v) => `${v}%` },
  miniScale: { def: 100, fmt: (v) => `${v}%` },
  dotTint: { def: 45, fmt: (v) => `${v}%` },
  ghostA: { def: 17, fmt: (v) => `${v}%` },
  chordLag: { def: 0, fmt: (v) => (v === 0 ? 'なし' : `${v}ms 遅らせる`) },
};
const showRange = (k) => { $(k + 'V').textContent = ranges[k].fmt(Number($(k).value)); if (k === 'dotTint' || k === 'ghostA') drawPreview(); };

// ---------- 度数の色分けのプレビュー（ページの一覧の図と同じ描き方） ----------
const G = window.CTGuitar;
const DEG_COL = { R: '#d23b24', 3: '#e0a000', 5: '#2f7de1', 7: '#13a074', 6: '#8b5cf6', 9: '#d6409f', 11: '#0aa3c2', 13: '#b7791f' };
function degOf(label) {
  if (label === 'R') return 'R';
  const n = label.replace(/[♭#mM]/g, '');
  return n === '4' ? '11' : n === '2' ? '9' : (DEG_COL[n] ? n : null);
}
function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
function previewSVG(name, frets, tint, ghost) {
  const chord = G.parseChord(name);
  const v = G.voicingFromFrets(chord, frets);
  if (!v) return '';
  const dm = {};
  chord.tones.forEach((t) => { const d = degOf(t.label); if (d) dm[t.pc] = d; });
  const W = 92, H = 132, left = 22, sp = 12.4, top = 26, rowH = 18, rows = 5;
  const fretted = v.frets.filter((f) => f > 0);
  const maxF = Math.max(0, ...fretted), minF = fretted.length ? Math.min(...fretted) : 0;
  const start = maxF <= rows ? 1 : minF;
  const ink = '#1b1d22', line = '#9aa0ab', rootCol = DEG_COL.R;
  const sx = (s) => left + s * sp, fy = (f) => top + (f - start + 0.5) * rowH;
  const col = (pc) => (pc === chord.root ? rootCol : dm[pc] ? mixHex(ink, DEG_COL[dm[pc]], tint) : ink);
  let o = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  for (let r = 0; r <= rows; r++) {
    const y = top + r * rowH, nut = r === 0 && start === 1;
    o += `<line x1="${sx(0)}" y1="${y}" x2="${sx(5)}" y2="${y}" stroke="${nut ? ink : line}" stroke-width="${nut ? 3.2 : 1}"/>`;
  }
  for (let s = 0; s < 6; s++) o += `<line x1="${sx(s)}" y1="${top}" x2="${sx(s)}" y2="${top + rows * rowH}" stroke="${line}" stroke-width="${1 + (5 - s) * 0.12}"/>`;
  if (minF > 0) o += `<text x="${left - 9}" y="${fy(minF) + 3.5}" font-size="10" text-anchor="end" fill="${ink}" font-weight="600">${minF}</text>`;
  for (let s = 0; s < 6; s++) for (let f = start; f < start + rows; f++) {
    if (v.frets[s] === f) continue;
    const pc = (G.TUNING[s] + f) % 12;
    const d = pc === chord.root ? 'R' : dm[pc];
    if (d) o += `<circle cx="${sx(s)}" cy="${fy(f)}" r="4.3" fill="${DEG_COL[d]}" fill-opacity="${ghost}"/>`;
  }
  if (v.barre && v.barre.to > v.barre.from) {
    o += `<rect x="${sx(v.barre.from) - 5}" y="${fy(v.barre.fret) - 5}" width="${sx(v.barre.to) - sx(v.barre.from) + 10}" height="10" rx="5" fill="${ink}"/>`;
  }
  v.frets.forEach((f, s) => {
    const x = sx(s), pc = f >= 0 ? (G.TUNING[s] + f) % 12 : -1;
    if (f < 0) o += `<path d="M${x - 3.5} ${top - 13.5} l7 7 M${x + 3.5} ${top - 13.5} l-7 7" stroke="${line}" stroke-width="1.5" stroke-linecap="round"/>`;
    else if (f === 0) o += `<circle cx="${x}" cy="${top - 10}" r="3.6" fill="none" stroke="${col(pc)}" stroke-width="1.4"/>`;
    else {
      const inBarre = v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to;
      if (!inBarre || pc === chord.root) o += `<circle cx="${x}" cy="${fy(f)}" r="5.4" fill="${col(pc)}"/>`;
      else if (col(pc) !== ink) o += `<circle cx="${x}" cy="${fy(f)}" r="3.4" fill="${col(pc)}"/>`;
    }
  });
  return o + '</svg>';
}
function drawPreview() {
  const el = $('preview');
  if (!el || !G || !$('dotTint').value) return;
  const tint = Number($('dotTint').value) / 100, ghost = Number($('ghostA').value) / 100;
  el.innerHTML = [['CM7(9)', 'x,3,2,4,3,x'], ['Bm7', 'x,2,4,2,3,2']]
    .map(([n, f]) => `<figure><figcaption>${n}</figcaption>${previewSVG(n, f, tint, ghost)}</figure>`).join('');
}
chrome.storage.sync.get(Object.keys(ranges), (v) => {
  Object.keys(ranges).forEach((k) => { $(k).value = String(v[k] ?? ranges[k].def); showRange(k); });
  drawPreview();
});
const timers = {};
Object.keys(ranges).forEach((k) => $(k).addEventListener('input', () => {
  showRange(k);
  clearTimeout(timers[k]);
  timers[k] = setTimeout(() => chrome.storage.sync.set({ [k]: Number($(k).value) }), 250); // 動かしている間も反映（書き込みは間引く）
}));
$('resetView').addEventListener('click', () => {
  const o = {};
  Object.keys(ranges).filter((k) => k !== 'chordLag').forEach((k) => { o[k] = ranges[k].def; $(k).value = String(o[k]); showRange(k); });
  chrome.storage.sync.set(o);
});

// バックアップの画面（別のタブで開く）
$('backup').addEventListener('click', () => chrome.runtime.openOptionsPage());
