/*
 * コードフォーム表示 for ChordTube - 自動スクロールの「ずらし追従」（ページ側で動かす部分）
 *
 * スクロール固定がオン・再生中・自動スクロールがオンのとき:
 *   1) ホイールなどで ChordTube の自動スクロールが一時停止されないようにする
 *   2) ChordTube が今の小節へスクロールするとき、真ん中に戻さず、
 *      ユーザーがずらした位置関係を保ったまま追従させる
 * オン/オフは拡張側が <html data-ct-scroll-lock="1"> で知らせる。
 */
(() => {
  'use strict';
  if (window.__ctFollowLoaded) return;
  window.__ctFollowLoaded = true;

  const lockOn = () => document.documentElement.dataset.ctScrollLock === '1';
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const isPlaying = () => [...document.querySelectorAll('button[aria-label="一時停止"]')].some(visible);
  const autoScrollOn = () => {
    const b = [...document.querySelectorAll('button[aria-label="自動スクロール"]')].find(visible);
    return !!b && b.getAttribute('aria-pressed') === 'true';
  };
  const following = () => lockOn() && isPlaying() && autoScrollOn();

  // ---- 1) 一時停止のきっかけ（ホイール・タッチ・矢印キー・スクロールバー）を ChordTube に渡さない
  //         ※ ページ自体のスクロールは普通に動く
  const NAV_KEYS = ['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
  const guard = (e) => {
    if (!following()) return;
    if (e.target && e.target.closest && e.target.closest('[data-player-bar]')) return;
    if (e.target && e.target.closest && e.target.closest('[data-ct-guitar]')) return; // 拡張の一覧・エディタの上（ホイールでポジション移動）
    e.stopImmediatePropagation();
  };
  window.addEventListener('wheel', guard, { capture: true, passive: true });
  window.addEventListener('touchmove', guard, { capture: true, passive: true });
  window.addEventListener('keydown', (e) => {
    if (!following() || !NAV_KEYS.includes(e.key)) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('mousedown', (e) => {
    if (following() && e.clientX >= document.documentElement.clientWidth) e.stopImmediatePropagation();
  }, true);

  // ---- 2) ずらした位置を保ったまま追従
  let lastActive = null;
  let prevCenter = null;   // 直前の小節が画面上のどこにあったか
  let prevBar = null;
  let pendingFollow = 0;

  const activeBar = () => document.querySelector('[data-bar].border-accent');
  new MutationObserver(() => {
    const cur = activeBar();
    if (cur === lastActive) return;
    if (lastActive && lastActive.isConnected) {
      const r = lastActive.getBoundingClientRect();
      prevCenter = r.top + r.height / 2;
      prevBar = lastActive;
    } else {
      prevCenter = null;
      prevBar = null;
    }
    lastActive = cur;
    pendingFollow = performance.now();
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'] });

  function viewCenter() {
    let top = 0;
    const topBar = document.querySelector('[data-top-bar]');
    if (topBar && topBar.getAttribute('aria-hidden') !== 'true') top = Math.max(0, topBar.getBoundingClientRect().bottom);
    let bottom = innerHeight;
    const player = document.querySelector('[data-player-bar]');
    if (player) {
      const p = player.getBoundingClientRect();
      if (p.height > 0) bottom = Math.min(bottom, p.top);
    }
    return (top + bottom) / 2;
  }

  // 次の小節に「そのまま進んだ」か（シークやセクション移動は真ん中に戻す）
  function isNextBar(prev, cur) {
    if (!prev || !cur) return false;
    const pb = Number(prev.dataset.bar), pn = Number(prev.dataset.beats), cb = Number(cur.dataset.bar);
    return Number.isFinite(pb) && Number.isFinite(pn) && Number.isFinite(cb) && cb > pb && cb <= pb + pn + 1;
  }

  const origScrollBy = window.scrollBy.bind(window);
  const origScrollIntoView = Element.prototype.scrollIntoView;

  function followTo(bar) {
    const r = bar.getBoundingClientRect();
    const c = r.top + r.height / 2;
    const want = prevCenter !== null && isNextBar(prevBar, bar) ? prevCenter : viewCenter();
    const delta = c - want;
    if (Math.abs(delta) > 1) origScrollBy({ top: delta, behavior: 'smooth' });
  }

  Element.prototype.scrollIntoView = function (arg) {
    if (lockOn() && arg && typeof arg === 'object' && arg.block === 'center' && this.matches && this.matches('[data-bar]')) {
      followTo(this);
      return;
    }
    return origScrollIntoView.apply(this, arguments);
  };

  window.scrollBy = function (a) {
    if (lockOn() && a && typeof a === 'object' && a.behavior === 'smooth' && performance.now() - pendingFollow < 400) {
      const bar = activeBar();
      if (bar) {
        pendingFollow = 0;
        followTo(bar);
        return;
      }
    }
    return origScrollBy.apply(window, arguments);
  };

  // ---- 3) 音を移調しているあいだは、ChordTube が読む再生時刻を音の遅れぶん戻す
  //         （ピッチ処理で音が約0.2秒遅れるので、コード表示・メトロノームをそれに合わせる）
  setInterval(() => {
    if (!window.YT || typeof window.YT.get !== 'function') return;
    document.querySelectorAll('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]').forEach((f) => {
      const p = f.id && window.YT.get(f.id);
      if (!p || p.__ctTimePatched || typeof p.getCurrentTime !== 'function') return;
      const orig = p.getCurrentTime;
      p.getCurrentTime = function () {
        const t = orig.apply(this, arguments);
        const d = Number(document.documentElement.dataset.ctAudioDelay || 0);
        return typeof t === 'number' && d > 0 ? Math.max(0, t - d) : t;
      };
      p.__ctTimePatched = true;
    });
  }, 1000);
})();
