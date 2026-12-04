/*
 * ウクレレ（High-G: G4 C4 E4 A4）の押さえ方を作る。
 * コード名の読み取りは chords.js（window.CTGuitar）のものを使う。
 * 返す形はギターと同じ { frets, minFret, maxFret, barre, fingers, bassString, score, standard, omitted, outside }。
 * frets は 4弦（G）→ 1弦（A）の順（図では左から右）。
 */
(function (global) {
  'use strict';
  const G = global.CTGuitar;
  if (!G) return;

  // 4弦 → 1弦（G4 C4 E4 A4）。4弦の G が高い「High-G」
  const TUNING = [67, 60, 64, 69];
  const N = TUNING.length;
  const MAX_FRET = 12;
  const cache = new Map();

  // ---------- 定番の押さえ方（ローポジション） ----------
  // ルートの音名ごと。種類は '' / m / 7 / M7 / m7 / 6 / sus4 / add9 / dim / aug
  const STD_TABLE = {
    '': { C: '0,0,0,3', 'C#': '1,1,1,4', Db: '1,1,1,4', D: '2,2,2,0', 'D#': '0,3,3,1', Eb: '0,3,3,1', E: '4,4,4,2', F: '2,0,1,0', 'F#': '3,1,2,1', Gb: '3,1,2,1', G: '0,2,3,2', 'G#': '5,3,4,3', Ab: '5,3,4,3', A: '2,1,0,0', 'A#': '3,2,1,1', Bb: '3,2,1,1', B: '4,3,2,2' },
    m: { C: '0,3,3,3', 'C#': '1,1,0,4', Db: '1,1,0,4', D: '2,2,1,0', 'D#': '3,3,2,1', Eb: '3,3,2,1', E: '0,4,3,2', F: '1,0,1,3', 'F#': '2,1,2,0', Gb: '2,1,2,0', G: '0,2,3,1', 'G#': '1,3,4,2', Ab: '1,3,4,2', A: '2,0,0,0', 'A#': '3,1,1,1', Bb: '3,1,1,1', B: '4,2,2,2' },
    7: { C: '0,0,0,1', 'C#': '1,1,1,2', Db: '1,1,1,2', D: '2,2,2,3', 'D#': '3,3,3,4', Eb: '3,3,3,4', E: '1,2,0,2', F: '2,3,1,3', 'F#': '3,4,2,4', Gb: '3,4,2,4', G: '0,2,1,2', 'G#': '1,3,2,3', Ab: '1,3,2,3', A: '0,1,0,0', 'A#': '1,2,1,1', Bb: '1,2,1,1', B: '2,3,2,2' },
    M7: { C: '0,0,0,2', 'C#': '1,1,1,3', Db: '1,1,1,3', D: '2,2,2,4', E: '1,3,0,2', F: '2,4,1,3', G: '0,2,2,2', A: '1,1,0,0', 'A#': '3,2,1,0', Bb: '3,2,1,0', B: '3,3,2,2' },
    m7: { C: '3,3,3,3', 'C#': '1,1,0,2', Db: '1,1,0,2', D: '2,2,1,3', E: '0,2,0,2', F: '1,3,1,3', 'F#': '2,4,2,4', Gb: '2,4,2,4', G: '0,2,1,1', A: '0,0,0,0', 'A#': '1,1,1,1', Bb: '1,1,1,1', B: '2,2,2,2' },
    6: { C: '0,0,0,0', D: '2,2,2,2', F: '2,2,1,3', G: '0,2,0,2', A: '2,1,2,0' },
    sus4: { C: '0,0,1,3', D: '0,2,3,0', E: '4,4,5,2', F: '3,0,1,1', G: '0,2,3,3', A: '2,2,0,0' },
    add9: { C: '0,2,0,3', F: '0,0,1,0' },
    dim: { C: '2,3,2,3', D: '1,2,1,2', E: '0,1,0,1', G: '0,1,0,1', A: '2,3,2,3' },
    aug: { C: '1,0,0,3', D: '3,2,2,1', E: '1,0,0,3', F: '2,1,1,0', G: '0,3,3,2', A: '2,1,1,0' },
  };

  const fretsKey = (v) => v.frets.map((f) => (f < 0 ? 'x' : f)).join(',');
  const parseFrets = (k) => String(k).split(',').map((x) => (x === 'x' ? -1 : parseInt(x, 10)));
  const pcOf = (s, f) => (TUNING[s] + f) % 12;

  // セーハ: 4本とも押さえていて、一番低いフレットに2本以上並ぶとき（Bb=3211、Bm7=2222 など）
  function fingerInfo(fr) {
    const fretted = [];
    fr.forEach((f, s) => { if (f > 0) fretted.push([s, f]); });
    if (!fretted.length) return { fingers: 0, barre: null };
    const min = Math.min(...fretted.map((x) => x[1]));
    const atMin = fretted.filter((x) => x[1] === min).map((x) => x[0]);
    let barre = null;
    if (fretted.length === N && atMin.length >= 2) {
      const s0 = atMin[0], s1 = atMin[atMin.length - 1];
      let ok = true;
      for (let s = s0; s <= s1; s++) if (fr[s] < min) ok = false;
      if (ok) barre = { fret: min, from: s0, to: s1 };
    }
    const fingers = barre ? 1 + fretted.filter((x) => x[1] !== min).length : fretted.length;
    return { fingers, barre };
  }

  function makeVoicing(fr, chord, score, extra) {
    const fretted = fr.filter((f) => f > 0);
    const fi = fingerInfo(fr);
    let low = -1, lowMidi = 999;
    fr.forEach((f, s) => { if (f >= 0 && TUNING[s] + f < lowMidi) { lowMidi = TUNING[s] + f; low = s; } });
    const allowed = new Set(chord.tones.map((t) => t.pc).concat([chord.bass]));
    const pcs = new Set(fr.map((f, s) => (f >= 0 ? pcOf(s, f) : -1)).filter((p) => p >= 0));
    return Object.assign({
      uke: true,
      frets: fr.slice(),
      minFret: fretted.length ? Math.min(...fretted) : 0,
      maxFret: fretted.length ? Math.max(...fretted) : 0,
      barre: fi.barre,
      fingers: fi.fingers,
      bassString: low,
      played: fr.filter((f) => f >= 0).length,
      score,
      omitted: chord.tones.filter((t) => t.essential && !pcs.has(t.pc)).map((t) => t.label),
      outside: [...pcs].filter((p) => !allowed.has(p)),
    }, extra || {});
  }

  // 定番表の形（このコードに合うものだけ）
  function standardKey(chord) {
    if (chord.slash) return null;
    const q = chord.name.slice(chord.rootName.length);
    const t = STD_TABLE[q];
    return t ? t[chord.rootName] || null : null;
  }

  // 形の弾きにくさ（小さいほど弾きやすい）
  function scoreOf(fr, chord, pcs) {
    const fretted = fr.filter((f) => f > 0);
    const minF = fretted.length ? Math.min(...fretted) : 0;
    const maxF = fretted.length ? Math.max(...fretted) : 0;
    const span = fretted.length ? maxF - minF : 0;
    const fi = fingerInfo(fr);
    const opens = fr.filter((f) => f === 0).length;
    let sc = 0.3 * span + 0.35 * fi.fingers + (minF > 0 ? 0.1 * (minF - 1) : 0);
    if (opens && maxF <= 4) sc -= 0.25 * opens;        // ローポジションの開放弦は楽
    if (opens && minF >= 5) sc += 0.8 * opens;         // ハイポジションの開放弦は混ぜにくい
    if (span >= 4) sc += 0.6;
    if (fi.barre) sc += 0.2;
    // 5度（省略してよい音）も入っていれば少し良い（三和音をしっかり鳴らす）
    chord.tones.forEach((t) => { if (!t.essential && pcs.has(t.pc)) sc -= 0.15; });
    // 分数コード: 一番低い音がベースだと良い（ウクレレでは難しいことが多いので、ほどほどに）
    if (chord.slash) {
      let lowMidi = 999, lowPc = -1;
      fr.forEach((f, s) => { if (f >= 0 && TUNING[s] + f < lowMidi) { lowMidi = TUNING[s] + f; lowPc = pcOf(s, f); } });
      if (lowPc === chord.bass) sc -= 0.4;
      else if (!pcs.has(chord.bass)) sc += 0.6;
    }
    return sc;
  }

  // 4本とも鳴らす形を全部試して、構成音が合うものを採点する
  function search(chord, required, allowed) {
    const out = [];
    const fr = [0, 0, 0, 0];
    const rec = (s) => {
      if (s === N) {
        const fretted = fr.filter((f) => f > 0);
        if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > 4) return;
        const pcs = new Set(fr.map((f, i) => pcOf(i, f)));
        for (const p of required) if (!pcs.has(p)) return;
        if (fingerInfo(fr).fingers > 4) return;
        out.push({ fr: fr.slice(), pcs });
        return;
      }
      for (let f = 0; f <= MAX_FRET; f++) {
        if (!allowed.has(pcOf(s, f))) continue;
        fr[s] = f;
        rec(s + 1);
      }
    };
    rec(0);
    return out;
  }

  // 似た形（同じあたりで1本だけ違う）は1つにまとめる
  function isSimilar(a, b) {
    if (Math.abs(a.minFret - b.minFret) > 2) return false;
    let diff = 0;
    for (let s = 0; s < N; s++) if (a.frets[s] !== b.frets[s]) diff++;
    return diff <= 1;
  }

  function getVoicings(input, count = 4) {
    const chord = typeof input === 'string' ? G.parseChord(input) : input;
    if (!chord) return null;
    const key = chord.name + '|' + count;
    if (cache.has(key)) return cache.get(key);
    const allowed = new Set(chord.tones.map((t) => t.pc));
    allowed.add(chord.bass);
    const essentials = chord.tones.filter((t) => t.essential && !(chord.slash && t.pc === chord.bass && t.label !== 'R'));
    const std = standardKey(chord);

    const pool = [];
    const seen = new Set();
    // 音が多すぎるコードは、優先度の低い音から省く（ルートは省かない）
    const dropOrder = essentials.filter((t) => t.label !== 'R').sort((a, b) => a.prio - b.prio);
    for (let level = 0; level <= Math.min(2, dropOrder.length); level++) {
      const dropped = dropOrder.slice(0, level);
      const required = new Set(essentials.filter((t) => !dropped.includes(t)).map((t) => t.pc));
      if (required.size > N) continue;
      search(chord, required, allowed).forEach(({ fr, pcs }) => {
        const k = fr.join(',');
        if (seen.has(k)) return;
        seen.add(k);
        let sc = scoreOf(fr, chord, pcs) + level * 1.5;
        const isStd = std === k;
        if (isStd) sc -= 2;
        pool.push(makeVoicing(fr, chord, sc, { standard: isStd }));
      });
      if (pool.length >= count * 3) break;
    }
    pool.sort((a, b) => a.score - b.score);
    const picked = [];
    for (const v of pool) {
      if (picked.length >= count) break;
      if (picked.some((p) => isSimilar(p, v))) continue;
      picked.push(v);
    }
    const out = { chord, voicings: picked };
    cache.set(key, out);
    return out;
  }

  // 保存した形（"0,0,0,3" など）を復元する。free: 構成音のチェックをしない（自分で選んだ・作った形）
  function voicingFromFrets(input, frets, opts = {}) {
    const chord = typeof input === 'string' ? G.parseChord(input) : input;
    if (!chord || !frets) return null;
    const fr = parseFrets(frets);
    if (fr.length !== N || fr.some((f) => !Number.isFinite(f) || f < -1 || f > 24)) return null;
    if (!fr.some((f) => f >= 0)) return null;
    if (!opts.free) {
      const allowed = new Set(chord.tones.map((t) => t.pc).concat([chord.bass]));
      if (fr.some((f, s) => f >= 0 && !allowed.has(pcOf(s, f)))) return null;
    }
    const v = makeVoicing(fr, chord, 0, { standard: standardKey(chord) === fr.join(',') });
    return v;
  }

  function noteNamesOf(voicing, chord) {
    return voicing.frets.map((f, s) => (f >= 0 ? chord.names[pcOf(s, f)] : null));
  }

  // ---------- おすすめのカポ（ウクレレ版） ----------
  const openCostCache = new Map();
  function openCost(name) {
    if (openCostCache.has(name)) return openCostCache.get(name);
    const r = getVoicings(name, 1);
    const v = r && r.voicings[0];
    let c = 8;
    if (v) {
      c = Math.min(v.score, 6);
      if (v.barre) c += v.barre.to - v.barre.from >= 3 ? 1.2 : 0.5;
      if (!v.frets.some((f) => f === 0)) c += 0.4;
      if (v.maxFret > 5) c += 0.4 + 0.15 * (v.maxFret - 5);
    }
    openCostCache.set(name, c);
    return c;
  }
  function capoRanking(names, tune = 0, maxCapo = 7) {
    const total = names.reduce((a, x) => a + x.n, 0);
    if (!total) return [];
    const out = [];
    for (let capo = 0; capo <= maxCapo; capo++) {
      const d = G.shapeShift(capo, tune);
      let sum = 0;
      names.forEach((x) => { sum += openCost(G.transposeName(x.name, d)) * x.n; });
      out.push({ capo, cost: sum / total + 0.06 * capo });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  global.CTUke = { TUNING, getVoicings, voicingFromFrets, noteNamesOf, fretsKey, capoRanking };
})(typeof window !== 'undefined' ? window : globalThis);
