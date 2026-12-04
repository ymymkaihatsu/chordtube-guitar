/*
 * コードフォーム表示 for ChordTube - 範囲選択の帯に「コード進行をコピー」ボタンを足す（ページ側で動かす）
 *
 * ChordTube の「小節を選んで共有」の黒い帯（3〜6 小節 …）に、その範囲のコード進行を
 * 「コード進行で探す」に貼り付けられる形（度数。調号が同じ長調から数える）でコピーするボタンを置く。
 *   例: IVM7 V7 IIIm7 VIm
 * コード譜のデータ（コードと調）は、小節の React の props（chart）から読む。
 */
(() => {
  'use strict';
  if (window.__ctRangeCopyLoaded) return;
  window.__ctRangeCopyLoaded = true;

  const MAX = 8; // 「コード進行で探す」は 8 コードまで
  const DEG = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  // 調号が同じ長調の主音へのずれ（ChordTube と同じ）
  const MODE_OFF = { major: 0, dorian: 2, phrygian: 4, lydian: 5, mixolydian: 7, minor: 9, locrian: 11, harmonic_minor: 9, phrygian_dominant: 4 };
  // 検索で読めるコードの種類へ（ChordTube の「シンプル表記」と同じ置き換え。テンションのかっこは外す）
  const SIMPLE = { '-5': '', '7-5': '7', aug7: 'aug', augM7: 'aug', add9: '', madd9: 'm', 69: '6', m69: 'm6' };
  const pc = (n) => ((n % 12) + 12) % 12;

  function sitePanel() {
    for (const b of document.querySelectorAll('button[aria-label="閉じる"]')) {
      const p = b.closest('.z-20');
      if (p && /\d+\s*〜\s*\d+\s*小節/.test(p.textContent)) return p;
    }
    return null;
  }
  function chartOf(el) {
    const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber'));
    let f = k && el[k];
    for (let i = 0; f && i < 60; i++, f = f.return) {
      const c = f.memoizedProps && f.memoizedProps.chart;
      if (c && Array.isArray(c.chords) && Array.isArray(c.keys)) return c;
    }
    return null;
  }
  const barOf = (n) => { const c = document.querySelector(`[data-bar] .beat-cell[aria-label="${n}.1"]`); return c && c.closest('[data-bar]'); };

  // チャートの chords / keys は [beat, offset, root, quality, bass] / [beat, tonic, mode] の配列（形が変わっても読めるように両方見る）
  const chordRow = (c) => (Array.isArray(c) ? { beat: c[0] + (c[1] || 0), root: c[2], quality: c[3], bass: c[4] } : { beat: c.beat + (c.offset || 0), root: c.root, quality: c.quality, bass: c.bass });
  const keyRow = (k) => (Array.isArray(k) ? { beat: k[0], tonic: k[1], mode: k[2] } : k);

  function progression(a, b) {
    const ba = barOf(a), bb = barOf(b);
    const chart = chartOf(ba);
    if (!ba || !bb || !chart) return null;
    const start = Number(ba.dataset.bar);
    const end = Number(bb.dataset.bar) + (Number(bb.dataset.beats) || 4);
    const chords = chart.chords.map(chordRow).sort((x, y) => x.beat - y.beat);
    const keys = chart.keys.map(keyRow).sort((x, y) => x.beat - y.beat);
    const keyAt = (beat) => { let k = keys[0]; for (const x of keys) { if (x.beat <= beat + 1e-6) k = x; else break; } return k; };
    // 範囲の頭で鳴っているコード（前から続いているもの）も含める
    let first = -1;
    chords.forEach((c, i) => { if (c.beat <= start + 1e-6) first = i; });
    const picked = chords.filter((c, i) => (i === first || (c.beat > start + 1e-6)) && c.beat < end - 1e-6);
    const out = [];
    for (const c of picked) {
      if (c.root === null || c.root === undefined) continue; // N.C. は飛ばす
      const k = keyAt(Math.max(c.beat, start));
      if (!k || k.tonic === null || k.tonic === undefined) continue;
      const tonic = pc(k.tonic - (MODE_OFF[k.mode] ?? 0));
      let q = String(c.quality ?? '').split('(')[0];
      q = SIMPLE[q] ?? q;
      const bass = c.bass === null || c.bass === undefined || c.bass === c.root ? '' : `/${DEG[pc(c.bass - tonic)]}`;
      const tok = `${DEG[pc(c.root - tonic)]}${q}${bass}`;
      if (out[out.length - 1] !== tok) out.push(tok); // 同じコードが続くときは 1 つに
    }
    return out;
  }

  // クリップボードへ（使えないときは昔ながらの方法で）
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 下へ */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  // ---- ボタン
  const BTN_CLASS = 'flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium whitespace-nowrap hover:bg-white/10';
  const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="8.5" height="9" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.5 10.5h-.3A1.2 1.2 0 0 1 2 9.3V3.2C2 2.5 2.5 2 3.2 2h5.6c.7 0 1.2.5 1.2 1.2v.3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
  function label(btn, text) {
    btn.innerHTML = `${ICON}<span>${text}</span>`;
  }
  function mount() {
    const p = sitePanel();
    if (!p || p.querySelector('[data-ct-copyprog]')) return;
    const head = p.querySelector('.font-chord');
    const host = head && head.parentElement; // 「3〜6 小節  4 小節」の入れ物
    if (!host || !host.parentElement) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = BTN_CLASS;
    btn.setAttribute('data-ct-copyprog', '');
    btn.title = 'この範囲のコード進行を、「コード進行で探す」に貼り付けられる形（度数）でコピーします（検索は 8 コードまで）';
    label(btn, 'コード進行をコピー');
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const m = (sitePanel() || p).textContent.match(/(\d+)\s*〜\s*(\d+)\s*小節/);
      const prog = m ? progression(Number(m[1]), Number(m[2])) : null;
      if (!prog || !prog.length) { label(btn, 'コードがありません'); setTimeout(() => btn.isConnected && label(btn, 'コード進行をコピー'), 1600); return; }
      const text = prog.slice(0, MAX).join(' ');
      if (await copyText(text)) {
        label(btn, prog.length > MAX ? `最初の ${MAX} コードをコピーしました` : 'コピーしました');
        btn.title = `コピーした内容: ${text}`;
      } else {
        label(btn, 'コピーできませんでした');
      }
      setTimeout(() => { if (btn.isConnected) label(btn, 'コード進行をコピー'); }, 2200);
    });
    host.insertAdjacentElement('afterend', btn);
  }

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; mount(); });
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  mount();
})();
