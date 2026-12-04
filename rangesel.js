// 小節の範囲選択（ドラッグで選ぶ → くり返し再生 → 共有ボタンでその範囲を共有）
// くり返し再生と共有リンクは ChordTube 自身の「小節を選んで共有」の仕組みを使う。
// この拡張は、ドラッグでの選び方・見た目（枠線と旗）・共有ボタンの中身の差し替えだけを受け持つ。
(() => {
  'use strict';
  if (window.__ctRangeSel) return;
  window.__ctRangeSel = true;

  const html = document.documentElement;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, timeout = 2000) {
    const t0 = performance.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (performance.now() - t0 > timeout) return null;
      await sleep(30);
    }
  }
  const isSongPage = () => /^\/videos\/[^/]+/.test(location.pathname);

  // ---------- 見た目 ----------
  const ACC = 'var(--color-accent, #c2410c)';
  const style = document.createElement('style');
  style.textContent = `
    [data-bar].bg-accent-soft, [data-bar][data-ct-rprev] {
      background-color: var(--color-surface, #fff) !important;
      border-color: ${ACC} !important;
      box-shadow: inset 0 0 0 1px ${ACC} !important;
    }
    html[data-ct-rsel-drag] [data-bar].bg-accent-soft:not([data-ct-rprev]) {
      border-color: var(--color-line, #e3e6eb) !important;
      box-shadow: none !important;
    }
    html[data-ct-rsel-drag], html[data-ct-rsel-drag] * { user-select: none !important; -webkit-user-select: none !important; }
    html[data-ct-rsel-drag] [data-bar], html[data-ct-rsel-drag] [data-bar] * { cursor: col-resize !important; }
    html[data-ct-rsel-busy] body > div:has(> div > [role="dialog"]) { opacity: 0 !important; pointer-events: none !important; }
    .ct-rflag {
      position: fixed; z-index: 15; height: 18px; box-sizing: border-box; padding: 0 6px;
      border-radius: 9px; background: ${ACC}; color: #fff;
      font: 600 11px/18px system-ui, -apple-system, "Segoe UI", sans-serif;
      display: flex; align-items: center; gap: 3px; white-space: nowrap;
      cursor: grab; user-select: none; -webkit-user-select: none;
      box-shadow: 0 1px 2px rgba(0,0,0,.25);
    }
    .ct-rflag[hidden] { display: none; }
    .ct-rflag.b { transform: translateX(-100%); }
    .ct-rflag svg { width: 10px; height: 10px; flex: none; }
    html[data-ct-rsel-drag] .ct-rflag { pointer-events: none; cursor: col-resize; }
  `;
  const FLAG = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 9.5V1M1.5 1.2h6.3L6.4 3.4l1.4 2.2H1.5" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  function mkFlag(cls, title) {
    const f = document.createElement('div');
    f.className = 'ct-rflag ' + cls;
    f.hidden = true;
    f.title = title;
    f.setAttribute('data-ct-rflag', cls);
    return f;
  }
  const flagA = mkFlag('a', 'ドラッグで始まりを動かす');
  const flagB = mkFlag('b', 'ドラッグで終わりを動かす');
  function mount() {
    if (!style.isConnected) (document.head || html).appendChild(style);
    if (!flagA.isConnected && document.body) document.body.append(flagA, flagB);
  }

  // ---------- 小節 ----------
  function barNum(bar) {
    const c = bar && bar.querySelector('.beat-cell[aria-label]');
    const n = c ? parseInt(c.getAttribute('aria-label'), 10) : NaN;
    return Number.isFinite(n) ? n : null;
  }
  const cellOf = (n) => document.querySelector(`[data-bar] .beat-cell[aria-label="${n}.1"]`);
  const barOf = (n) => { const c = cellOf(n); return c && c.closest('[data-bar]'); };
  function barAt(x, y) {
    const el = document.elementFromPoint(x, y);
    return el && el.closest && el.closest('[data-bar]');
  }

  // ---------- ChordTube の「小節を選んで共有」 ----------
  function sitePanel() {
    for (const b of document.querySelectorAll('button[aria-label="閉じる"]')) {
      const p = b.closest('.z-20');
      if (p && p.textContent.includes('小節')) return p;
    }
    return null;
  }
  function siteRange() {
    const p = sitePanel();
    if (!p) return null;
    const m = p.textContent.match(/(\d+)\s*〜\s*(\d+)\s*小節/);
    return m ? { a: +m[1], b: +m[2] } : null;
  }
  function siteShareUrl(p) {
    const a = p && p.querySelector('a[href*="intent"]');
    if (a) { try { const u = new URL(a.href).searchParams.get('url'); if (u) return u; } catch (e) { /* */ } }
    return null;
  }
  function closeSitePanel() {
    const p = sitePanel();
    const b = p && p.querySelector('button[aria-label="閉じる"]');
    if (b) b.click();
    return until(() => !sitePanel(), 1500);
  }
  function shareButton() {
    const all = [...document.querySelectorAll('button[aria-label="共有"]')];
    // 上に固定されたバーの中のものを優先（押してもページがスクロールしない）
    return all.find((b) => b.closest('.fixed')) || all[0] || null;
  }

  let busy = false;
  let pending = null;   // 反映中の範囲
  let ownRange = null;  // この拡張が作った範囲（クリックの扱いを変える）

  async function applyRange(a, b) {
    if (busy) return;
    busy = true;
    pending = { a, b };
    html.setAttribute('data-ct-rsel-busy', '');
    const y0 = scrollY;
    try {
      if (sitePanel()) await closeSitePanel();
      const sb = shareButton();
      if (!sb) throw new Error('共有ボタンが見つからない');
      sb.click();
      const pick = await until(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.includes('小節を選んで')));
      if (!pick) throw new Error('「小節を選んで共有」が見つからない');
      pick.click();
      const ready = await until(() => { const p = sitePanel(); return p && p.textContent.includes('押してください') && p; });
      if (!ready) throw new Error('小節を選ぶ画面にならない');
      if (Math.abs(scrollY - y0) > 2) scrollTo(scrollX, y0);
      const cb = cellOf(b), ca = cellOf(a);
      if (!ca || !cb) throw new Error('小節が見つからない');
      ca.click();          // 始まり → 終わり の順に押す（1回目に押した小節へ再生位置が移る）
      await sleep(40);
      cb.click();
      const ok = await until(() => { const r = siteRange(); return r && r.a === a && r.b === b; }, 1500);
      if (!ok) throw new Error('範囲が反映されない');
      ownRange = { a, b };
    } catch (e) {
      console.warn('[コードフォーム表示] 範囲選択:', e.message);
      ownRange = null;
    } finally {
      busy = false;
      pending = null;
      html.removeAttribute('data-ct-rsel-busy');
      clearPreview();
      kick();
    }
  }

  // ---------- 表示（プレビュー・旗） ----------
  let previewKey = '';
  function setPreview(lo, hi) {
    const key = lo + '-' + hi;
    if (key === previewKey) return;
    previewKey = key;
    document.querySelectorAll('[data-bar]').forEach((bar) => {
      const n = barNum(bar);
      const on = n != null && n >= lo && n <= hi;
      if (on !== bar.hasAttribute('data-ct-rprev')) bar.toggleAttribute('data-ct-rprev', on);
    });
  }
  function clearPreview() {
    previewKey = '';
    document.querySelectorAll('[data-ct-rprev]').forEach((b) => b.removeAttribute('data-ct-rprev'));
  }

  function shownRange() {
    if (drag) return { a: Math.min(drag.from, drag.cur), b: Math.max(drag.from, drag.cur) };
    if (pending) return pending;
    return siteRange();
  }
  function placeFlag(f, bar, n, end) {
    const r = bar && bar.getBoundingClientRect();
    if (!r || !r.width || r.bottom < 0 || r.top > innerHeight) { f.hidden = true; return; }
    f.hidden = false;
    const label = end ? `${n}${FLAG}` : `${FLAG}${n}`;
    if (f.dataset.k !== label) { f.innerHTML = label; f.dataset.k = label; }
    f.style.top = Math.round(r.top - 9) + 'px';
    f.style.left = Math.round(end ? r.right + 5 : r.left - 5) + 'px';
  }
  let cur = null;
  function frame() {
    raf = 0;
    if (!isSongPage()) { flagA.hidden = flagB.hidden = true; return; }
    mount();
    if (drag) edgeScroll();
    const r = shownRange();
    cur = r;
    if (ownRange && !busy) {
      const s = siteRange();
      if (!s || s.a !== ownRange.a || s.b !== ownRange.b) ownRange = null;
    }
    if (!r) { flagA.hidden = flagB.hidden = true; return; }
    placeFlag(flagA, barOf(r.a), r.a, false);
    placeFlag(flagB, barOf(r.b), r.b, true);
    raf = requestAnimationFrame(frame);
  }
  let raf = 0;
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  // 範囲が出たり消えたりするのに気づくため（ChordTube 側での操作や /bars/ のリンクも含む）
  setInterval(() => { if (!raf && isSongPage() && sitePanel()) kick(); }, 400);

  // ---------- ドラッグ ----------
  let drag = null;          // { from, cur, moved, flag, x, y, orig }
  let swallowClickUntil = 0;

  function edgeScroll() {
    const y = drag.y;
    let d = 0;
    if (y < 80) d = -Math.ceil((80 - y) / 6);
    else if (y > innerHeight - 100) d = Math.ceil((y - (innerHeight - 100)) / 6);
    if (d) {
      scrollBy(0, d);
      track(drag.x, drag.y);
    }
  }
  function track(x, y) {
    const bar = barAt(x, y);
    const n = barNum(bar);
    if (n == null) return;
    if (n !== drag.from) drag.moved = true;
    if (!drag.moved) return;
    drag.cur = n;
    if (!html.hasAttribute('data-ct-rsel-drag')) {
      html.setAttribute('data-ct-rsel-drag', '');
      const s = getSelection(); if (s) s.removeAllRanges();
    }
    setPreview(Math.min(drag.from, drag.cur), Math.max(drag.from, drag.cur));
  }

  addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch' || busy || !isSongPage()) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const t = e.target;
    const flag = t.closest && t.closest('[data-ct-rflag]');
    if (flag && cur) {
      // 旗をつかんだ：反対側を固定して、こちら側を動かす
      const isA = flag === flagA;
      drag = { from: isA ? cur.b : cur.a, cur: isA ? cur.a : cur.b, moved: true, flag: true, x: e.clientX, y: e.clientY, orig: { ...cur } };
      html.setAttribute('data-ct-rsel-drag', '');
      setPreview(cur.a, cur.b);
      e.preventDefault();
      kick();
      return;
    }
    if (!t.closest || t.closest('a, input, select, textarea, [contenteditable], [data-ct-guitar], [data-ct-guitar-switch]')) return;
    const bar = t.closest('[data-bar]');
    const n = barNum(bar);
    if (n == null) return;
    drag = { from: n, cur: n, moved: false, flag: false, x: e.clientX, y: e.clientY };
    kick();
  }, true);

  addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!(e.buttons & 1)) { endDrag(false); return; }
    drag.x = e.clientX; drag.y = e.clientY;
    track(e.clientX, e.clientY);
    if (drag.moved) kick();
  }, true);

  function endDrag(apply) {
    const d = drag;
    drag = null;
    html.removeAttribute('data-ct-rsel-drag');
    if (!d) return;
    if (d.moved) swallowClickUntil = performance.now() + 400;
    const lo = Math.min(d.from, d.cur), hi = Math.max(d.from, d.cur);
    if (apply && d.moved && !(d.orig && d.orig.a === lo && d.orig.b === hi)) {
      setPreview(lo, hi);
      applyRange(lo, hi);
    } else {
      clearPreview();
    }
    kick();
  }
  addEventListener('pointerup', (e) => { if (drag && e.button === 0) endDrag(true); }, true);
  addEventListener('pointercancel', () => endDrag(false), true);
  addEventListener('blur', () => endDrag(false));

  // ドラッグの後のクリックは無視（小節の移動が起きないように）
  // 自分で作った範囲があるときに小節をクリックしたら、範囲を外してそこへ移動する
  addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    if (performance.now() < swallowClickUntil) {
      swallowClickUntil = 0;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      return;
    }
    const cell = e.target.closest && e.target.closest('[data-bar] .beat-cell');
    if (cell && ownRange && !busy) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      ownRange = null;
      const lab = cell.getAttribute('aria-label');
      // 帯を閉じると小節が作り直されるので、閉じた後に探し直して押す
      closeSitePanel().then(() => {
        const c = document.querySelector(`[data-bar] .beat-cell[aria-label="${lab}"]`);
        if (c) c.click();
      });
      return;
    }
    const sb = e.target.closest && e.target.closest('button[aria-label="共有"]');
    if (sb && !busy && siteRange()) rangeShareDialog();
  }, true);

  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (drag) { const o = drag.orig; endDrag(false); if (o) kick(); e.preventDefault(); return; }
    if (busy || document.querySelector('[role="dialog"]')) return;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    if (a && a.closest && a.closest('[data-ct-guitar], [data-ct-guitar-switch]')) return;
    if (sitePanel()) { ownRange = null; closeSitePanel(); }
  });

  // ---------- 共有ボタン：範囲があるときは、その範囲のリンクにする ----------
  async function rangeShareDialog() {
    const dlg = await until(() => document.querySelector('[role="dialog"][aria-label="共有"]'), 1500);
    if (!dlg) return;
    const fix = () => {
      const p = sitePanel();
      const r = siteRange();
      const url = siteShareUrl(p);
      if (!r || !url) return;
      const h = dlg.querySelector('h2');
      const title = `共有（${r.a}〜${r.b} 小節）`;
      if (h && h.textContent !== title) h.textContent = title;
      const u = dlg.querySelector('.truncate');
      if (u && u.textContent !== url) u.textContent = url;
      const post = dlg.querySelector('a[href*="intent"]');
      const pp = p.querySelector('a[href*="intent"]');
      if (post && pp && post.href !== pp.href) post.href = pp.href;
      const pickSec = [...dlg.querySelectorAll('button')].find((x) => x.textContent.includes('小節を選んで'));
      const sec = pickSec && pickSec.parentElement;
      if (sec && !sec.hidden) sec.hidden = true;
      if (!dlg.querySelector('.ct-rnote')) {
        const note = document.createElement('p');
        note.className = 'ct-rnote text-xs text-muted';
        note.textContent = '選んでいる小節をくり返し再生するリンクです。';
        (sec ? sec.parentElement.insertBefore(note, sec) : dlg.appendChild(note));
      }
      const copy = [...dlg.querySelectorAll('button')].find((x) => /リンクをコピー|コピーしました/.test(x.textContent));
      if (copy && !copy.__ctRange) {
        copy.__ctRange = true;
        copy.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
          const live = siteShareUrl(sitePanel()) || url;
          const done = () => { copy.textContent = 'コピーしました'; setTimeout(() => { if (copy.isConnected) copy.textContent = 'リンクをコピー'; }, 1600); };
          (navigator.clipboard ? navigator.clipboard.writeText(live) : Promise.reject())
            .then(done)
            .catch(() => {
              // 書き込めないときは、ChordTube の帯の「リンクをコピー」に任せる
              const pb = [...(sitePanel() || document).querySelectorAll('button')].find((x) => x.textContent.includes('リンクをコピー'));
              if (pb) { pb.click(); done(); }
            });
        }, true);
      }
    };
    fix();
    const mo = new MutationObserver(fix);
    mo.observe(dlg, { childList: true, subtree: true, characterData: true });
    await until(() => !dlg.isConnected, 10 * 60 * 1000);
    mo.disconnect();
  }

  mount();
  kick();
})();
