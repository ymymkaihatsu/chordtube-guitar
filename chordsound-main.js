/*
 * コードフォーム表示 for ChordTube - ChordTube の「コードを鳴らす」と合わせる部分（ページ側で動かす）
 *
 * 1) 動画の音を移調しているあいだ（音が少し遅れる）:
 *    ChordTube が YouTube から受け取る再生時刻の知らせ（infoDelivery）も遅れぶん戻す。
 *    （follow-main.js の getCurrentTime の補正と合わせて、コード表示・コードの音・メトロノームを遅れた音にそろえる）
 * 2) 同じく、再生中に鳴らすコードの音を、移調したぶん高く／低くする
 *    （ChordTube は再生中のコードの音を元の高さで鳴らすので、移調した動画の音と合わなくなる）
 * 3) 「コードを鳴らす」がオンで止まっているとき、小節をクリックしても音が鳴るだけで
 *    再生位置が動かないので、その拍へ再生位置を移す（再生は始めない）
 *
 * 拡張側からは <html data-ct-audio-delay="秒" data-ct-audio-shift="半音"> で知らせる。
 * document_start で読み込む（ChordTube が message の受け取りを登録する前に差し込むため）。
 */
(() => {
  'use strict';
  if (window.__ctChordSoundLoaded) return;
  window.__ctChordSoundLoaded = true;

  const html = document.documentElement;
  const audioDelay = () => Number(html.dataset.ctAudioDelay || 0) || 0;
  const audioShift = () => Number(html.dataset.ctAudioShift || 0) || 0;
  // 移調中、コードの音をさらに遅らせる量（ミリ秒。拡張の設定「コードの音の遅らせ」）
  const chordLag = () => { const v = Number(html.dataset.ctChordLag); return Number.isFinite(v) ? v : 0; };
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const isPlaying = () => [...document.querySelectorAll('button[aria-label="一時停止"]')].some(visible);

  // ---- 1) 再生時刻の知らせを遅れぶん戻す（ChordTube の受け取り口だけ。YouTube 自身の受け取りはそのまま）
  function shiftedData(data, d) {
    let obj = data;
    const isStr = typeof data === 'string';
    if (isStr) {
      if (data.indexOf('infoDelivery') < 0) return null;
      try { obj = JSON.parse(data); } catch (e) { return null; }
    }
    if (!obj || typeof obj !== 'object' || obj.event !== 'infoDelivery' || !obj.info || typeof obj.info.currentTime !== 'number') return null;
    const copy = { ...obj, info: { ...obj.info, currentTime: Math.max(0, obj.info.currentTime - d) } };
    return isStr ? JSON.stringify(copy) : copy;
  }
  const wrapped = new WeakMap();
  const origAdd = window.addEventListener;
  const origRemove = window.removeEventListener;
  window.addEventListener = function (type, fn, opts) {
    if (type === 'message' && typeof fn === 'function' && !wrapped.has(fn)) {
      let src = '';
      try { src = Function.prototype.toString.call(fn); } catch (e) { /* noop */ }
      if (src.indexOf('infoDelivery') >= 0) {
        const w = function (e) {
          const d = audioDelay();
          if (d > 0) {
            const data = shiftedData(e.data, d);
            if (data !== null) {
              let ev = null;
              try { ev = new MessageEvent('message', { data, origin: e.origin, source: e.source, lastEventId: e.lastEventId, ports: [...(e.ports || [])] }); } catch (err) { ev = null; }
              if (ev) return fn.call(this, ev);
            }
          }
          return fn.call(this, e);
        };
        wrapped.set(fn, w);
      }
    }
    return origAdd.call(this, type, (type === 'message' && wrapped.get(fn)) || fn, opts);
  };
  window.removeEventListener = function (type, fn, opts) {
    return origRemove.call(this, type, (type === 'message' && wrapped.get(fn)) || fn, opts);
  };

  // ---- 2) 再生中のコードの音を移調ぶんずらす
  //         ChordTube のコードの音は 32kHz・6秒（192000 サンプル）の音を AudioBufferSource で鳴らしている
  const isChordBuffer = (b) => !!b && b.sampleRate === 32000 && b.length === 192000;
  // コードの音の出口（コンプレッサー → スピーカー）の間に遅らせる段を挟む。
  // ChordTube のコードの音だけがコンプレッサーを通る（メトロノームは直接つながる）
  const lagNodes = new WeakMap();
  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest) {
    try {
      if (this instanceof DynamicsCompressorNode && dest && dest === this.context.destination) {
        let d = lagNodes.get(this.context);
        if (!d) {
          d = this.context.createDelay(1);
          d.delayTime.value = 0;
          origConnect.call(d, this.context.destination);
          lagNodes.set(this.context, d);
        }
        origConnect.call(this, d);
        return dest;
      }
    } catch (e) { /* noop */ }
    return origConnect.apply(this, arguments);
  };
  const origStart = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function () {
    try {
      if (isChordBuffer(this.buffer)) {
        const s = audioShift();
        const on = s !== 0 && audioDelay() > 0 && isPlaying();
        // 止まっているときのクリックの試し鳴らしは、ChordTube がもう移調後の高さで鳴らしている
        if (s && on) this.detune.value = s * 100;
        const d = lagNodes.get(this.context);
        if (d) {
          const want = on ? Math.max(0, Math.min(1000, chordLag())) / 1000 : 0;
          if (Math.abs(d.delayTime.value - want) > 0.0005) d.delayTime.value = want;
        }
      }
    } catch (e) { /* noop */ }
    return origStart.apply(this, arguments);
  };

  // ---- 3) 止まっているとき、小節をクリックしたら音だけでなく再生位置も移す
  function playerObj() {
    if (!window.YT || typeof window.YT.get !== 'function') return null;
    for (const f of document.querySelectorAll('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]')) {
      const p = f.id && window.YT.get(f.id);
      if (p && typeof p.seekTo === 'function') return p;
    }
    return null;
  }
  // コード譜のデータ（拍の時刻）を、小節の React の props から読む
  function chartOf(el) {
    const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
    let f = k && el[k];
    for (let i = 0; f && i < 60; i++, f = f.return) {
      const c = f.memoizedProps && f.memoizedProps.chart;
      if (c && Array.isArray(c.beats)) return c;
    }
    return null;
  }
  const timesCache = new WeakMap();
  function beatTimes(chart) {
    let t = timesCache.get(chart);
    if (t) return t;
    if (chart.beatScale) { let s = 0; t = chart.beats.map((n) => (s += n) / chart.beatScale); }
    else t = chart.beats.slice();
    timesCache.set(chart, t);
    return t;
  }
  function beatTimeOf(cell) {
    const bar = cell.closest('[data-bar]');
    const m = /^\d+\.(\d+)$/.exec(cell.getAttribute('aria-label') || '');
    if (!bar || !m) return null;
    const idx = Number(bar.dataset.bar) + Number(m[1]) - 1;
    const chart = chartOf(cell);
    if (!chart) return null;
    const times = beatTimes(chart);
    if (!(idx >= 0 && idx < times.length)) return null;
    return Math.max(times[idx] - (chart.syncOffset || 0), 0);
  }
  // ChordTube の「小節を選んで共有」の途中（クリックは範囲を選ぶのに使う）
  const picking = () => [...document.querySelectorAll('button[aria-label="閉じる"]')].some((b) => { const z = b.closest('.z-20'); return !!z && z.textContent.includes('小節'); });
  let pending = null;
  // 拡張の範囲選択（rangesel.js）が押し直すクリックも対象にするので、isTrusted は見ない
  window.addEventListener('click', (e) => {
    if (e.button !== 0) return;
    const cell = e.target && e.target.closest && e.target.closest('[data-bar] .beat-cell');
    if (!cell || isPlaying() || picking()) return;
    const p = playerObj();
    if (!p || typeof p.getCurrentTime !== 'function') return;
    pending = { cell, before: p.getCurrentTime() };
    const mine = pending;
    setTimeout(() => {
      if (pending !== mine) return;
      pending = null;
      // ChordTube が自分で動かした（コードを鳴らすがオフ・範囲を選ぶ途中など）ときは何もしない
      if (isPlaying() || picking() || Math.abs(p.getCurrentTime() - mine.before) > 0.05) return;
      const t = beatTimeOf(cell);
      if (t === null || Math.abs(t - mine.before) < 0.02) return;
      p.seekTo(t, true);
    }, 120);
  }, true);
})();
