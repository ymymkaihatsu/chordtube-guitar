/*
 * コードフォーム表示 for ChordTube - 自動スクロール固定
 *
 * ChordTube は再生中にホイール・タッチ・矢印キー・スクロールバー操作があると
 * 自動スクロールを「一時停止」する（ボタンがオフ表示になる）。
 * この機能がオンのときは:
 *   - スクロール操作による一時停止を検知したら、すぐ自動スクロールを戻す
 *     （ChordTube 自身が今の小節へスクロールし直す）
 *   - 再生を始めた瞬間に、今の小節へスクロールする
 * 自動スクロールボタンを自分で押してオフにした場合は何もしない。
 * ずらした位置を保って追従する部分は follow-main.js（ページ側で動く）。
 */
(() => {
  'use strict';
  if (window.__ctScrollLockLoaded) return;
  window.__ctScrollLockLoaded = true;

  let lock = true;
  // ページ側スクリプト（follow-main.js）へオン/オフを知らせる
  const publish = () => { document.documentElement.dataset.ctScrollLock = lock ? '1' : '0'; };
  publish();
  try {
    chrome.storage.sync.get({ scrollLock: true }, (v) => { lock = v.scrollLock; publish(); });
    chrome.storage.onChanged.addListener((ch) => { if (ch.scrollLock) { lock = ch.scrollLock.newValue; publish(); } });
  } catch (e) { /* 保存できない環境ではオンのまま */ }

  // ---- スペースキーは再生/一時停止だけ。ページのスクロールやボタンの押下には使わない
  // 文字を入力する欄だけは邪魔しない（スライダーやプルダウンは対象外＝スペースで再生/一時停止）
  const TEXT_TYPES = ['text', 'search', 'email', 'url', 'tel', 'password', 'number'];
  const typing = (t) => {
    if (!t || !t.closest) return false;
    if (t.closest('textarea, [contenteditable=""], [contenteditable="true"]')) return true;
    const input = t.closest('input');
    return !!input && TEXT_TYPES.includes((input.type || 'text').toLowerCase());
  };
  // ChordTube 自身がスペースを処理しない場所（スライダー・プルダウン・パネルの中）
  const siteSkips = (t) => !!(t && t.closest && t.closest('input, select, [role=dialog]'));
  const playPauseButton = () =>
    [...document.querySelectorAll('[data-player-bar] button[aria-label="再生"], [data-player-bar] button[aria-label="一時停止"]')]
      .find((b) => b.getClientRects().length > 0) || null;
  const isSongPage = () => /\/videos\/[^/?#]+/.test(location.pathname);
  window.addEventListener('keydown', (e) => {
    if (!isSongPage()) return; // 曲のページ以外ではスペースキーに手を出さない
    if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    e.preventDefault(); // ページが下にスクロールするのを止める
    // ChordTube 自身が処理しない場所（再生位置バーなどのスライダー、速度のプルダウン、パネルの中）ではこちらで押す
    if (!e.repeat && siteSkips(e.target)) {
      const b = playPauseButton();
      if (b) b.click();
    }
  }, true);
  // フォーカス中のボタンがスペースで押されてしまうのも防ぐ
  window.addEventListener('keyup', (e) => {
    if (!isSongPage()) return;
    if (e.code !== 'Space' || typing(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('button, [role=button], a, select, input')) e.preventDefault();
  }, true);

  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const autoScrollButton = () =>
    [...document.querySelectorAll('button[aria-label="自動スクロール"]')].find(visible) || null;
  const isPlaying = () =>
    [...document.querySelectorAll('button[aria-label="一時停止"]')].some(visible);

  // 自分でボタンを押したかどうか（押した直後のオフは尊重する）
  let lastUserToggle = 0;
  let selfClick = false;
  document.addEventListener('click', (e) => {
    if (selfClick) return;
    if (e.target.closest && e.target.closest('button[aria-label="自動スクロール"]')) lastUserToggle = Date.now();
  }, true);

  // 今の小節を、上のバーと下の再生バーの間の中央に持ってくる
  function snapToCurrentBar() {
    const bar = document.querySelector('[data-bar].border-accent');
    if (!bar) return;
    const r = bar.getBoundingClientRect();
    let top = 0;
    const topBar = document.querySelector('[data-top-bar]');
    if (topBar && topBar.getAttribute('aria-hidden') !== 'true') top = Math.max(top, topBar.getBoundingClientRect().bottom);
    let bottom = innerHeight;
    const player = document.querySelector('[data-player-bar]');
    if (player) {
      const p = player.getBoundingClientRect();
      if (p.height > 0) bottom = Math.min(bottom, p.top);
    }
    const target = r.top + r.height / 2 - (top + bottom) / 2;
    if (Math.abs(target) > 4) window.scrollBy({ top: target, behavior: 'smooth' });
  }

  let prevPressed = null;
  let prevPlaying = false;
  function tick() {
    const btn = autoScrollButton();
    const pressed = btn ? btn.getAttribute('aria-pressed') === 'true' : null;
    const playing = isPlaying();

    if (lock && btn) {
      // 再生中に「オン → オフ」になり、自分でボタンを押していない → スクロール操作による一時停止
      if (playing && prevPressed === true && pressed === false && Date.now() - lastUserToggle > 800) {
        selfClick = true;
        btn.click(); // ChordTube の自動スクロールを戻す（今の小節へ自動で戻る）
        selfClick = false;
      }
      // 再生開始の瞬間に今の小節へ
      if (playing && !prevPlaying && pressed) setTimeout(snapToCurrentBar, 120);
    }
    prevPressed = btn ? btn.getAttribute('aria-pressed') === 'true' : null;
    prevPlaying = playing;
  }
  setInterval(tick, 150);
})();
