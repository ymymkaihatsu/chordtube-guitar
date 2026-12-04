/*
 * コードフォーム表示 for ChordTube - 音源の移調（YouTube 埋め込みプレーヤーの中で動く）
 *
 * ChordTube のページから postMessage で { __ctPitch: 半音数 } を受け取り、
 * 動画の音を Web Audio のフェーズボコーダーでピッチだけ変える（テンポはそのまま）。
 * ChordTube に埋め込まれたプレーヤー以外では何もしない。
 */
(() => {
  'use strict';
  if (window.__ctPitchLoaded) return;
  window.__ctPitchLoaded = true;

  const ALLOWED_PARENTS = ['https://chordtube.net', 'https://www.chordtube.net', 'https://chord.tube', 'https://www.chord.tube'];
  const ancestors = (location.ancestorOrigins && [...location.ancestorOrigins]) || [];
  const parentOrigin = ancestors[0] || '';
  const isPitchShifterTest = typeof module !== 'undefined';
  if (!isPitchShifterTest && !ALLOWED_PARENTS.includes(parentOrigin)) return;

  // ---------------- FFT（基数2・インプレース） ----------------
  function makeFFT(n) {
    const levels = Math.log2(n) | 0;
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b);
      rev[i] = r;
    }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    // sign = -1: 順変換, +1: 逆変換（スケーリングなし）
    return function fft(re, im, sign) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const wr = cos[k], wi = sign * sin[k];
            const a = i + j, b = a + half;
            const tr = re[b] * wr - im[b] * wi;
            const ti = re[b] * wi + im[b] * wr;
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  // ---------------- フェーズボコーダー（1チャンネル分） ----------------
  function makeShifter(sampleRate, N = 4096, osamp = 4) {
    const half = N / 2, step = N / osamp, latency = N - step;
    const freqPerBin = sampleRate / N, expct = 2 * Math.PI * step / N;
    const fft = makeFFT(N);
    const win = new Float64Array(N);
    for (let k = 0; k < N; k++) win[k] = 0.5 - 0.5 * Math.cos(2 * Math.PI * k / N);
    const inFIFO = new Float64Array(N), outFIFO = new Float64Array(N), accum = new Float64Array(2 * N);
    const re = new Float64Array(N), im = new Float64Array(N);
    const lastPhase = new Float64Array(half + 1), sumPhase = new Float64Array(half + 1);
    const anaMag = new Float64Array(half + 1), anaFreq = new Float64Array(half + 1);
    const synMag = new Float64Array(half + 1), synFreq = new Float64Array(half + 1);
    let rover = latency;

    function frame(ratio) {
      for (let k = 0; k < N; k++) { re[k] = inFIFO[k] * win[k]; im[k] = 0; }
      fft(re, im, -1);
      for (let k = 0; k <= half; k++) {
        const mag = 2 * Math.hypot(re[k], im[k]);
        const phase = Math.atan2(im[k], re[k]);
        let d = phase - lastPhase[k];
        lastPhase[k] = phase;
        d -= k * expct;
        let qpd = Math.trunc(d / Math.PI);
        qpd += qpd >= 0 ? (qpd & 1) : -(Math.abs(qpd) & 1);
        d -= Math.PI * qpd;
        d = osamp * d / (2 * Math.PI);
        anaMag[k] = mag;
        anaFreq[k] = (k + d) * freqPerBin;
      }
      synMag.fill(0); synFreq.fill(0);
      for (let k = 0; k <= half; k++) {
        const idx = Math.floor(k * ratio);
        if (idx <= half) { synMag[idx] += anaMag[k]; synFreq[idx] = anaFreq[k] * ratio; }
      }
      for (let k = 0; k <= half; k++) {
        let d = synFreq[k] / freqPerBin - k;
        d = 2 * Math.PI * d / osamp + k * expct;
        sumPhase[k] += d;
        re[k] = synMag[k] * Math.cos(sumPhase[k]);
        im[k] = synMag[k] * Math.sin(sumPhase[k]);
      }
      for (let k = half + 1; k < N; k++) { re[k] = 0; im[k] = 0; }
      fft(re, im, 1);
      const scale = 0.72 * 2 / (half * osamp); // 0.72: 窓の重なりによる音量の増えを補正
      for (let k = 0; k < N; k++) accum[k] += scale * win[k] * re[k];
      for (let k = 0; k < step; k++) outFIFO[k] = accum[k];
      accum.copyWithin(0, step, 2 * N);
      accum.fill(0, 2 * N - step);
      inFIFO.copyWithin(0, step, N);
    }

    return {
      process(input, output, ratio) {
        for (let i = 0; i < input.length; i++) {
          inFIFO[rover] = input[i];
          output[i] = outFIFO[rover - latency];
          rover++;
          if (rover >= N) { rover = latency; frame(ratio); }
        }
      },
      reset() {
        inFIFO.fill(0); outFIFO.fill(0); accum.fill(0); lastPhase.fill(0); sumPhase.fill(0); rover = latency;
      },
    };
  }


  // ---------------- 位相ロック型ピッチシフト（Laroche & Dolson 方式） ----------------
  // スペクトルのピークごとに「その周りの帯域ごと」まとめて移動し、位相の関係を保つ。
  // 1本ずつのビンを動かす方式より、こもり・揺れ（フェイジネス）が少なく、音量も保たれる。
  function makeShifterLD(sampleRate, N = 4096, osamp = 4, opts = {}) {
    const useTransient = opts.transient !== false, fluxTh = opts.fluxTh || 0.35;
    const half = N / 2, step = N / osamp, latency = N - step;
    const fpb = sampleRate / N, expct = 2 * Math.PI * step / N, TWO_PI = 2 * Math.PI;
    const fft = makeFFT(N);
    const win = new Float64Array(N);
    for (let k = 0; k < N; k++) win[k] = 0.5 - 0.5 * Math.cos(2 * Math.PI * k / N);
    let wsum = 0;
    for (let n = 0; n < step; n++) { let s = 0; for (let o = 0; o < osamp; o++) s += win[n + o * step] ** 2; wsum += s; }
    wsum /= step; // 窓²の重なりの合計（Hann・4倍重なりで 1.5）
    const inFIFO = new Float64Array(N), outFIFO = new Float64Array(N), accum = new Float64Array(2 * N);
    const re = new Float64Array(N), im = new Float64Array(N), oRe = new Float64Array(N), oIm = new Float64Array(N);
    const mag = new Float64Array(half + 1), ph = new Float64Array(half + 1), lastPh = new Float64Array(half + 1), lastMag = new Float64Array(half + 1);
    let prevOut = new Float64Array(half + 1), prevHas = new Uint8Array(half + 1);
    let curOut = new Float64Array(half + 1), curHas = new Uint8Array(half + 1);
    const peaks = new Int32Array(half);
    let rover = latency;
    const wrap = (x) => x - TWO_PI * Math.round(x / TWO_PI);

    function frame(ratio) {
      for (let k = 0; k < N; k++) { re[k] = inFIFO[k] * win[k]; im[k] = 0; }
      fft(re, im, -1);
      let maxMag = 0;
      for (let k = 0; k <= half; k++) {
        mag[k] = Math.hypot(re[k], im[k]);
        ph[k] = Math.atan2(im[k], re[k]);
        if (mag[k] > maxMag) maxMag = mag[k];
      }
      // アタック（音の立ち上がり）の検出：スペクトルが急に増えたフレーム
      let up = 0, prevSum = 0;
      for (let k = 2; k <= half; k++) { const d = mag[k] - lastMag[k]; if (d > 0) up += d; prevSum += lastMag[k]; }
      const transient = useTransient && up > fluxTh * (prevSum + 1e-9);
      // ピーク検出
      let np = 0;
      const floor = maxMag * 1e-5;
      for (let k = 2; k < half - 1; k++) {
        const m = mag[k];
        if (m > floor && m > mag[k - 1] && m >= mag[k + 1] && m > mag[k - 2] && m >= mag[k + 2]) peaks[np++] = k;
      }
      oRe.fill(0); oIm.fill(0); curHas.fill(0);
      for (let i = 0; i < np; i++) {
        const k = peaks[i];
        // 帯域の境目 = 隣のピークとの間の谷
        let lo = 0, hi = half;
        if (i > 0) { const a = peaks[i - 1]; lo = a + 1; for (let j = a + 1; j < k; j++) if (mag[j] < mag[lo]) lo = j; }
        if (i < np - 1) { const b = peaks[i + 1]; hi = k; for (let j = k; j < b; j++) if (mag[j] <= mag[hi]) hi = j; hi -= 1; if (hi < k) hi = k; }
        // ピークの本当の周波数（前フレームとの位相差から）
        const dev = wrap(ph[k] - lastPh[k] - k * expct);
        const freqBins = k + dev * osamp / TWO_PI;
        const outBins = freqBins * ratio;
        const q = Math.round(outBins);
        if (q < 1 || q >= half) continue;
        const shift = q - k;
        // 出力側の位相を前フレームから途切れなく進める
        let theta;
        const src = prevHas[q] ? q : prevHas[q - 1] ? q - 1 : prevHas[q + 1] ? q + 1 : -1;
        if (src >= 0 && !transient) theta = prevOut[src] + TWO_PI * outBins * step / N;
        else theta = ph[k]; // 新しい音・アタックでは入力の位相に合わせ直す（立ち上がりをくっきり）
        theta = wrap(theta);
        curOut[q] = theta; curHas[q] = 1;
        const rot = theta - ph[k];
        const c = Math.cos(rot), s = Math.sin(rot);
        for (let j = lo; j <= hi; j++) {
          const t = j + shift;
          if (t < 0 || t > half) continue;
          oRe[t] += re[j] * c - im[j] * s;
          oIm[t] += re[j] * s + im[j] * c;
        }
      }
      for (let k = 0; k <= half; k++) { lastPh[k] = ph[k]; lastMag[k] = mag[k]; }
      let t1 = prevOut; prevOut = curOut; curOut = t1;
      let t2 = prevHas; prevHas = curHas; curHas = t2;
      // 実信号に戻す（負の周波数側は共役）
      oIm[0] = 0; oIm[half] = 0;
      for (let k = 1; k < half; k++) { oRe[N - k] = oRe[k]; oIm[N - k] = -oIm[k]; }
      fft(oRe, oIm, 1);
      const scale = 1 / (N * wsum);
      for (let k = 0; k < N; k++) accum[k] += scale * win[k] * oRe[k];
      for (let k = 0; k < step; k++) outFIFO[k] = accum[k];
      accum.copyWithin(0, step, 2 * N);
      accum.fill(0, 2 * N - step);
      inFIFO.copyWithin(0, step, N);
    }

    return {
      latency,
      process(input, output, ratio) {
        for (let i = 0; i < input.length; i++) {
          inFIFO[rover] = input[i];
          output[i] = outFIFO[rover - latency];
          rover++;
          if (rover >= N) { rover = latency; frame(ratio); }
        }
      },
      reset() {
        inFIFO.fill(0); outFIFO.fill(0); accum.fill(0); lastPh.fill(0); lastMag.fill(0); prevHas.fill(0); rover = latency;
      },
    };
  }

  if (isPitchShifterTest) { module.exports = { makeShifter, makeShifterLD }; return; }

  // ---------------- 動画の音をつなぐ ----------------
  // エンジン: Signalsmith Stretch（高音質・WASM）を優先。使えないときは上の位相ロック方式。
  const BUF = 2048;                 // ScriptProcessor のブロック長
  const SS_BLOCK_MS = 200, SS_INTERVAL_MS = 25; // 低音の音程精度が一番よかった設定（遅れ約0.2秒）
  let semitones = 0;
  let ctx = null, source = null, processor = null, limiter = null, wiredVideo = null;
  let engine = null;                // { name, delay, process(inL, inR, outL, outR, semis), reset() }
  let enginePromise = null;

  // 動画の音の遅れ（秒）。一度つないだら、移調 0 に戻しても音は Web Audio を通るので
  // 出力の遅れ（outputLatency）は残る。ScriptProcessor はブロック 2 つぶん遅れる（実測）
  const post = (status) => {
    let delay = 0;
    if (source && ctx && status === 'ok') {
      const out = ctx.outputLatency || ctx.baseLatency || 0;
      delay = out + (engine && semitones !== 0 ? engine.delay + BUF / ctx.sampleRate : 0);
    }
    try {
      window.parent.postMessage({ __ctPitchStatus: status, semitones, engine: engine ? engine.name : null, delay }, parentOrigin);
    } catch (e) { /* noop */ }
  };

  async function makeSignalsmith(sr) {
    if (typeof CTSignalsmithCore !== 'function') throw new Error('core missing');
    const m = await CTSignalsmithCore();
    m._main();
    m._configure(2, Math.round(SS_BLOCK_MS / 1000 * sr), Math.round(SS_INTERVAL_MS / 1000 * sr), false);
    m._reset();
    const len = m._inputLatency() + m._outputLatency();
    const ptr = m._setBuffers(2, len);
    const heap = () => (m.exports ? m.exports.memory.buffer : m.HEAP8.buffer);
    return {
      name: 'signalsmith',
      delay: len / sr + BUF / sr,
      process(inL, inR, outL, outR, semis) {
        m._setTransposeSemitones(semis, 8000 / sr);
        m._setFormantSemitones(0, false);
        m._setFormantBase(0);
        const n = inL.length;
        new Float32Array(heap(), ptr, n).set(inL);
        new Float32Array(heap(), ptr + len * 4, n).set(inR);
        m._process(n, n);
        outL.set(new Float32Array(heap(), ptr + len * 8, n));
        outR.set(new Float32Array(heap(), ptr + len * 12, n));
      },
      reset() { m._reset(); },
    };
  }

  function makeFallback(sr) {
    const sh = [makeShifterLD(sr, 2048, 8), makeShifterLD(sr, 2048, 8)];
    let inE = 0, outE = 0, gain = 1; // 音量を元の音にそろえる
    return {
      name: 'basic',
      delay: sh[0].latency / sr + BUF / sr,
      process(inL, inR, outL, outR, semis) {
        const ratio = Math.pow(2, semis / 12);
        sh[0].process(inL, outL, ratio);
        sh[1].process(inR, outR, ratio);
        let bi = 0, bo = 0;
        for (let i = 0; i < inL.length; i++) { bi += inL[i] * inL[i] + inR[i] * inR[i]; bo += outL[i] * outL[i] + outR[i] * outR[i]; }
        inE = 0.9 * inE + 0.1 * bi; outE = 0.9 * outE + 0.1 * bo;
        const target = outE > 1e-9 && inE > 1e-9 ? Math.min(1.8, Math.max(0.6, Math.sqrt(inE / outE))) : gain;
        const n = outL.length;
        for (let i = 0; i < n; i++) { const g = gain + (target - gain) * (i / n); outL[i] *= g; outR[i] *= g; }
        gain = target;
      },
      reset() { sh.forEach((x) => x.reset()); },
    };
  }

  function loadEngine(sr) {
    if (!enginePromise) {
      enginePromise = makeSignalsmith(sr).catch(() => makeFallback(sr)).then((e) => { engine = e; return e; });
    }
    return enginePromise;
  }

  async function ensureGraph() {
    const video = document.querySelector('video');
    if (!video) { post('novideo'); return false; }
    if (!ctx) ctx = new AudioContext();
    if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* noop */ } }
    if (ctx.state !== 'running') { post('blocked'); return false; } // まだ音を出せない → 元の音のまま
    await loadEngine(ctx.sampleRate);
    if (wiredVideo !== video) {
      source = ctx.createMediaElementSource(video);
      wiredVideo = video;
      processor = ctx.createScriptProcessor(BUF, 2, 2);
      processor.onaudioprocess = (ev) => {
        const inB = ev.inputBuffer, outB = ev.outputBuffer;
        const inL = inB.getChannelData(0), inR = inB.getChannelData(Math.min(1, inB.numberOfChannels - 1));
        const outL = outB.getChannelData(0), outR = outB.getChannelData(Math.min(1, outB.numberOfChannels - 1));
        engine.process(inL, inR, outL, outR, semitones);
      };
      // 音割れ防止のリミッター
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.15;
    }
    return true;
  }

  let routing = false;
  async function route() {
    if (routing) return;
    routing = true;
    try {
      if (!source) {
        if (semitones === 0) { post('ok'); return; } // 0 のときは何もつながず元の音
        if (!(await ensureGraph())) return;
      }
      source.disconnect();
      processor.disconnect();
      limiter.disconnect();
      if (semitones === 0) {
        source.connect(ctx.destination); // 素通し（遅れなし）
      } else {
        engine.reset();
        source.connect(processor);
        processor.connect(limiter);
        limiter.connect(ctx.destination);
      }
      post(ctx.state === 'running' ? 'ok' : 'blocked');
    } finally {
      routing = false;
    }
  }

  window.addEventListener('message', (e) => {
    if (e.origin !== parentOrigin || !e.data || typeof e.data.__ctPitch !== 'number') return;
    const n = Math.max(-12, Math.min(12, Math.round(e.data.__ctPitch)));
    if (n === semitones && (source || n === 0)) { post(ctx && ctx.state !== 'running' ? 'blocked' : 'ok'); return; }
    semitones = n;
    route();
  });

  // 再生ボタン等で音を出せる状態になったら、つなぎ直す
  setInterval(() => {
    if (semitones !== 0 && (!source || (ctx && ctx.state !== 'running'))) route();
  }, 1000);
})();
