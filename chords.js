/*
 * コードフォーム表示 for ChordTube - chord parser & voicing generator
 * コード名を解析して、ギターの押さえ方を探索・採点して返す。
 */
(function (global) {
  'use strict';

  const NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  // 調弦ごとに押さえ方の作り手を作る（TUNING: 6弦 → 1弦 の音の高さ）
  //   レギュラー: E2 A2 D3 G3 B3 E4 / ドロップ: 6弦だけ全音下げ（D2）
  function build(TUNING) {

  function notePc(s) {
    let pc = NOTE_PC[s[0]];
    for (const ch of s.slice(1)) {
      if (ch === '#') pc++;
      else if (ch === 'b') pc--;
    }
    return ((pc % 12) + 12) % 12;
  }

  function normalize(name) {
    return String(name)
      .trim()
      .replace(/[♯＃]/g, '#')
      .replace(/♭/g, 'b')
      .replace(/[（]/g, '(')
      .replace(/[）]/g, ')')
      .replace(/[，、]/g, ',')
      .replace(/[−–—]/g, '-')
      .replace(/[△Δ∆]/g, 'M')
      .replace(/maj/gi, 'M')
      .replace(/min/g, 'm')
      .replace(/°/g, 'dim')
      .replace(/ø/g, 'm7b5')
      .replace(/\s+/g, '');
  }

  const TENSION = { 'b9': 1, '9': 2, '#9': 3, '11': 5, '#11': 6, 'b13': 8, '13': 9 };
  const TENSION_LABEL = { 1: '♭9', 2: '9', 3: '#9', 5: '11', 6: '#11', 8: '♭13', 9: '13' };

  /**
   * コード名を解析。解析できなければ null。
   */
  function parseChord(input) {
    if (!input) return null;
    const name = normalize(input);
    if (name.length > 24) return null;
    const rm = name.match(/^([A-G])([#b]?)/);
    if (!rm) return null;
    const rootName = rm[1] + rm[2];
    let q = name.slice(rootName.length);

    let bassName = null;
    const sm = q.match(/\/([A-G][#b]?)$/);
    if (sm) {
      bassName = sm[1];
      q = q.slice(0, q.length - sm[0].length);
    }

    const c = {
      third: 4, fifth: 7, fifthAltered: false, seventh: null, sixth: false,
      tensions: [], impliedNine: false, sus: null, power: false, omit3: false, omit5: false,
    };
    let i = 0;
    const eat = (re) => {
      const m = q.slice(i).match(re);
      if (m) { i += m[0].length; return m; }
      return null;
    };
    const addT = (t, implied) => {
      const iv = TENSION[t];
      if (iv === undefined) return;
      if (!c.tensions.some((x) => x.iv === iv)) c.tensions.push({ iv, implied: !!implied });
    };

    // --- 基本の質 ---
    if (eat(/^dim7/)) { c.third = 3; c.fifth = 6; c.fifthAltered = true; c.seventh = 9; }
    else if (eat(/^dim/)) { c.third = 3; c.fifth = 6; c.fifthAltered = true; c.seventh = 9; } // 日本ではdim=dim7が一般的
    else if (eat(/^(aug|\+(?![0-9#b]))/)) { c.fifth = 8; c.fifthAltered = true; }
    else if (eat(/^m(?!M?aj)/)) { c.third = 3; }

    // --- 数字 ---
    let m;
    if ((m = eat(/^M(13|11|9|7)/))) {
      c.seventh = 11;
      if (m[1] === '9') addT('9');
      if (m[1] === '11') { addT('9', true); addT('11'); }
      if (m[1] === '13') { addT('9', true); addT('13'); }
    } else if ((m = eat(/^(13|11|9|7|6|5|2|4)/))) {
      const n = m[1];
      if (n === '7') c.seventh = c.seventh ?? 10;
      if (n === '9') { c.seventh = 10; addT('9'); }
      if (n === '11') { c.seventh = 10; addT('9', true); addT('11'); }
      if (n === '13') { c.seventh = 10; addT('9', true); addT('13'); }
      if (n === '6') { c.sixth = true; if (eat(/^\/?9/)) addT('9'); }
      if (n === '5') { c.power = true; }
      if (n === '2') { addT('9'); c.addOnly = true; }
      if (n === '4') { c.sus = 5; }
    }
    if (eat(/^aug/)) { c.fifth = 8; c.fifthAltered = true; }

    // --- 付加要素（括弧・カンマ区切り） ---
    let guard = 0;
    while (i < q.length && guard++ < 20) {
      if (eat(/^[(),]/)) continue;
      if (eat(/^sus4/) || (eat(/^sus(?!2)/))) { c.sus = 5; continue; }
      if (eat(/^sus2/)) { c.sus = 2; continue; }
      if ((m = eat(/^add(b9|#9|9|2|#11|11|4|b13|13|6)/))) {
        const v = m[1];
        if (v === '2') addT('9');
        else if (v === '4') addT('11');
        else if (v === '6') c.sixth = true;
        else addT(v);
        continue;
      }
      if ((m = eat(/^(omit|no)(3|5)/))) { if (m[2] === '3') c.omit3 = true; else c.omit5 = true; continue; }
      if (eat(/^(-|b)5/)) { c.fifth = 6; c.fifthAltered = true; continue; }
      if (eat(/^(\+|#)5/)) { c.fifth = 8; c.fifthAltered = true; continue; }
      if (eat(/^aug/)) { c.fifth = 8; c.fifthAltered = true; continue; }
      if ((m = eat(/^(-|b)(9|13)/))) { addT('b' + m[2]); continue; }
      if ((m = eat(/^(\+|#)(9|11)/))) { addT('#' + m[2]); continue; }
      if ((m = eat(/^(13|11|9)/))) {
        // 「(9)」など明示されたテンションは必須扱いに
        const iv = TENSION[m[1]];
        const ex = c.tensions.find((x) => x.iv === iv);
        if (ex) ex.implied = false; else addT(m[1]);
        continue;
      }
      if (eat(/^M7/)) { c.seventh = 11; continue; }
      if (eat(/^7/)) { if (c.seventh === null) c.seventh = 10; continue; }
      if (eat(/^6/)) { c.sixth = true; continue; }
      return null; // 未知の記号
    }

    if (c.sus !== null) c.third = null;
    if (c.power) { c.third = null; }

    const root = notePc(rootName);
    const bass = bassName ? notePc(bassName) : root;
    const useFlat = /b/.test(rootName) || rootName === 'F' || (bassName && /b/.test(bassName));
    const names = useFlat ? FLAT : SHARP;

    // 構成音リスト（priority が低いものから省略候補）
    const tones = [];
    const push = (iv, label, essential, prio) => {
      const pc = (root + iv) % 12;
      if (tones.some((t) => t.pc === pc)) return;
      tones.push({ pc, iv, label, essential, prio, name: names[pc] });
    };
    push(0, 'R', true, bassName ? 70 : 100);
    if (c.third !== null && !c.omit3) push(c.third, c.third === 3 ? 'm3' : '3', true, 90);
    if (c.sus !== null) push(c.sus, c.sus === 5 ? '4' : '2', true, 90);
    if (c.seventh !== null) push(c.seventh, c.seventh === 11 ? 'M7' : c.seventh === 10 ? '♭7' : '♭♭7', true, 85);
    if (c.sixth) push(9, '6', true, 85);
    if (!c.omit5) {
      const lbl = c.fifth === 6 ? '♭5' : c.fifth === 8 ? '#5' : '5';
      push(c.fifth, lbl, c.fifthAltered || c.power, c.fifthAltered ? 80 : 10);
    }
    c.tensions.forEach((t) => {
      const altered = [1, 3, 6, 8].includes(t.iv);
      const prio = t.implied ? 5 : altered ? 70 : t.iv === 9 ? 66 : t.iv === 5 ? 64 : 60;
      push(t.iv, TENSION_LABEL[t.iv], !t.implied, prio);
    });

    return {
      input: String(input).trim(),
      name,
      root,
      bass,
      rootName,
      bassName,
      slash: !!bassName,
      power: c.power,
      parts: c,
      tones,
      names,
    };
  }

  // ---------- 押さえ方探索 ----------

  function fingerInfo(fr) {
    const fretted = [];
    fr.forEach((f, s) => { if (f > 0) fretted.push([s, f]); });
    if (!fretted.length) return { fingers: 0, barre: null };
    const min = Math.min(...fretted.map((x) => x[1]));
    const atMin = fretted.filter((x) => x[1] === min).map((x) => x[0]);
    let barre = null;
    let used = fretted.slice();
    if (atMin.length >= 2) {
      const s0 = atMin[0], s1 = atMin[atMin.length - 1];
      let ok = true;
      for (let s = s0; s <= s1; s++) if (fr[s] < min) ok = false;
      if (ok) {
        barre = { fret: min, from: s0, to: s1 };
        used = fretted.filter((x) => x[1] !== min);
      }
    }
    // 隣り合う弦で同じフレット → 1本の指で押さえられる（部分セーハ）
    let fingers = barre ? 1 : 0;
    let partial = 0;
    for (let k = 0; k < used.length; k++) {
      const [s, f] = used[k];
      const prev = used[k - 1];
      if (prev && prev[0] === s - 1 && prev[1] === f) { partial++; continue; }
      fingers++;
    }
    // 押さえる音が4つ以下なら、指1本ずつで押さえる（D=xx0232 などにセーハは描かない）
    if (barre && fretted.length <= 4) return { fingers: fretted.length, barre: null, partial: 0 };
    return { fingers, barre, partial };
  }

  function evaluate(fr, chord, required, allowed) {
    const played = [];
    fr.forEach((f, s) => { if (f >= 0) played.push(s); });
    const minStrings = chord.power ? 2 : 4;
    if (played.length < minStrings) return null;

    const first = played[0], last = played[played.length - 1];
    let interiorMutes = 0;
    for (let s = first; s <= last; s++) if (fr[s] < 0) interiorMutes++;
    if (interiorMutes > 1) return null;

    // 最低音 = ベース音
    let lowMidi = Infinity, lowString = -1;
    played.forEach((s) => {
      const midi = TUNING[s] + fr[s];
      if (midi < lowMidi) { lowMidi = midi; lowString = s; }
    });
    if (lowMidi % 12 !== chord.bass) return null;
    if (lowString !== first) return null; // 最低弦が最低音になる形のみ

    const pcs = new Set(played.map((s) => (TUNING[s] + fr[s]) % 12));
    for (const r of required) if (!pcs.has(r)) return null;
    for (const p of pcs) if (!allowed.has(p)) return null;

    const frettedFrets = played.map((s) => fr[s]).filter((f) => f > 0);
    const minF = frettedFrets.length ? Math.min(...frettedFrets) : 0;
    const maxF = frettedFrets.length ? Math.max(...frettedFrets) : 0;
    const span = maxF - minF;
    if (span > 3) return null;
    const openCount = played.filter((s) => fr[s] === 0).length;

    const fi = fingerInfo(fr);
    if (fi.fingers > 4) return null;

    // セーハより下のフレットに開放弦以外の音がない、などはfingerInfoで処理済み
    // 採点（小さいほど良い）
    let score = 0;
    score += minF * 0.3;
    score += fi.fingers * 0.55;
    score += span * 0.45;
    score += interiorMutes * 2.2;
    score += (6 - played.length) * 0.45;
    score += first * 0.5; // 低音弦がベースの方が一般的
    if (first >= 3) score += 2;
    if (openCount && minF >= 5) score += 1.6 * openCount;
    else if (openCount && minF >= 3) score += 0.8 * openCount;
    if (openCount && maxF <= 4) score -= 0.4 * Math.min(openCount, 2);
    if (openCount && maxF <= 3) score -= 0.8;
    if (fi.barre) score += 0.5;
    if (fi.partial) score += 0.3 * fi.partial;
    // 1弦だけミュートでなく、上の方で抜けているのは少し弾きにくい
    if (last < 5) score += (5 - last) * 0.35;
    // 構成音の重複が多すぎる（同じ音名3つ以上）
    const counts = {};
    played.forEach((s) => { const p = (TUNING[s] + fr[s]) % 12; counts[p] = (counts[p] || 0) + 1; });
    Object.values(counts).forEach((n) => { if (n >= 3) score += 0.15 * (n - 2); });
    // 省略可能な5度が無い場合わずかに減点
    chord.tones.forEach((t) => { if (!t.essential && t.label === '5' && !pcs.has(t.pc)) score += 0.25; });

    return {
      frets: fr.slice(),
      minFret: minF,
      maxFret: maxF,
      span,
      barre: fi.barre,
      fingers: fi.fingers,
      bassString: first,
      played: played.length,
      score,
    };
  }

  function search(chord, required, allowed, maxFret) {
    const results = new Map();
    for (let lo = 1; lo <= maxFret - 3; lo++) {
      const hi = lo + 3;
      const opts = TUNING.map((open) => {
        const o = [-1];
        if (allowed.has(open % 12)) o.push(0);
        for (let f = lo; f <= hi; f++) if (allowed.has((open + f) % 12)) o.push(f);
        return o;
      });
      const fr = new Array(6);
      const dfs = (s) => {
        if (s === 6) {
          const key = fr.join(',');
          if (results.has(key)) return;
          const v = evaluate(fr, chord, required, allowed);
          if (v) results.set(key, v);
          return;
        }
        for (const f of opts[s]) { fr[s] = f; dfs(s + 1); }
      };
      dfs(0);
    }
    return [...results.values()];
  }

  // ほぼ同じ形か（開放弦⇔押弦、ミュート⇔発音 の違いは別の形として扱う）
  function isSimilar(a, b) {
    let diff = 0, structural = false;
    for (let s = 0; s < 6; s++) {
      const x = a.frets[s], y = b.frets[s];
      if (x === y) continue;
      diff++;
      if (x <= 0 || y <= 0) structural = true;
    }
    if (diff <= 1) return true;
    if (diff === 2 && !structural) return true;
    // 一方が他方の一部の弦だけを弾く形（部分集合）
    const sub = (p, q) => p.frets.every((f, s) => f < 0 || f === q.frets[s]);
    if (sub(a, b) || sub(b, a)) return true;
    return diff <= 3 && !structural && a.bassString === b.bassString && Math.abs(a.minFret - b.minFret) <= 1;
  }

  // ---------- 教則本の定番フォーム ----------
  // rs: ルート弦(0=6弦,1=5弦,2=4弦)  offs: ルートのフレット r からの相対位置(6弦..1弦, X=ミュート)
  // w: 定番度（小さいほど優先）  open: 開放弦を含む形のときだけ有効（ローコード専用の形）
  const X = null;
  const F = (rs, offs, w, open = false, maxR = 7) => ({
    rs, offs, w, open, maxR,
    // E形・A形の系統（6弦/5弦ルートで、そのまま横にずらせる形）
    ea: rs <= 1 && !open && offs.every((o) => o === null || o >= -1),
  });
  const FORMS = [
    // メジャー
    F(1, [X, 0, -1, -3, -2, -3], -1, true),  // C
    F(0, [0, -1, -3, -3, -3, 0], -1, true),  // G
    F(0, [0, -1, -3, -3, 0, 0], -0.4, true), // G (320033)
    F(0, [0, 2, 2, 1, 0, 0], 0),             // E/F型
    F(1, [X, 0, 2, 2, 2, 0], 0),             // A/B♭型
    F(2, [X, X, 0, 2, 3, 2], 0.5),           // D型
    // マイナー
    F(0, [0, 2, 2, 0, 0, 0], 0),             // Em/Fm型
    F(1, [X, 0, 2, 2, 1, 0], 0),             // Am/Bm型
    F(2, [X, X, 0, 2, 3, 1], 0.5),           // Dm型
    // 7
    F(1, [X, 0, -1, 0, -2, -3], -1, true),   // C7
    F(1, [X, 0, -1, 0, -2, 0], -1, true),    // B7
    F(0, [0, -1, -3, -3, -3, -2], -1, true), // G7
    F(0, [0, 2, 0, 1, 0, 0], 0),             // E7/F7型
    F(1, [X, 0, 2, 0, 2, 0], 0),             // A7型
    F(0, [0, 2, 0, 1, 3, 0], 0.6),
    F(2, [X, X, 0, 2, 1, 2], 0.5),           // D7型
    // m7
    F(0, [0, 2, 0, 0, 0, 0], 0),             // Em7/Fm7型
    F(0, [0, 2, 2, 0, 3, 0], 0.2, true),     // Em7 (022030)
    F(1, [X, 0, 2, 0, 1, 0], 0),             // Am7/Bm7型
    F(2, [X, X, 0, 2, 1, 1], 0.5),           // Dm7型
    // M7
    F(1, [X, 0, -1, -3, -3, -3], -1, true),  // CM7
    F(2, [X, X, 0, -1, -2, -3], -0.8, true), // FM7 (xx3210)
    F(0, [0, -1, -3, -3, -3, -1], -0.6, true), // GM7
    F(1, [X, 0, 2, 1, 2, 0], 0),             // AM7/B♭M7型
    F(0, [0, X, 1, 1, 0, X], 0.3),           // 6弦ルート M7
    F(0, [0, 2, 1, 1, 0, 0], 0.1),           // EM7/FM7型
    F(2, [X, X, 0, 2, 2, 2], 0.5, false, 10), // DM7型（薬指1本で押さえられるので高めでも使う）
    // mM7
    F(1, [X, 0, 2, 1, 1, 0], 0),
    F(0, [0, 2, 1, 0, 0, 0], 0),
    F(2, [X, X, 0, 2, 2, 1], 0.5),
    // m7-5
    F(1, [X, 0, 1, 0, 1, X], 0),             // Bm7-5型 x2323x
    F(0, [0, X, 0, 0, -1, X], 0.1),          // F#m7-5型 2x221x
    F(2, [X, X, 0, 1, 1, 1], 0.5),           // Dm7-5型
    // dim(7)
    F(1, [X, 0, 1, -1, 1, X], 0),            // Cdim型 x3424x
    F(0, [0, X, -1, 0, -1, X], 0.1),         // F#dim型 2x121x
    F(2, [X, X, 0, 1, 0, 1], 0.4),           // Ddim型 xx0101
    // aug
    F(1, [X, 0, -1, -2, -2, X], 0),          // Caug型 x3211x
    F(0, [0, 3, 2, 1, 1, 0], 0.2),           // Eaug型
    F(2, [X, X, 0, 3, 3, 2], 0.4),           // Daug型
    // sus4
    F(1, [X, 0, 0, -3, -2, -2], -0.5, true), // Csus4 x33011
    F(0, [0, 2, 2, 2, 0, 0], 0),
    F(1, [X, 0, 2, 2, 3, 0], 0),
    F(2, [X, X, 0, 2, 3, 3], 0.5),
    // 7sus4
    F(0, [0, 2, 0, 2, 0, 0], 0),
    F(1, [X, 0, 2, 0, 3, 0], 0),
    F(2, [X, X, 0, 2, 1, 3], 0.5),
    // sus2
    F(1, [X, 0, 2, 2, 0, 0], 0.2),
    F(2, [X, X, 0, 2, 3, 0], 0.4),
    // 6
    F(1, [X, 0, -1, -1, -2, -3], -0.5, true), // C6 x32210
    F(0, [0, -1, -3, -3, -3, -3], -0.5, true), // G6 320000
    F(1, [X, 0, 2, 2, 2, 2], 0),
    F(0, [0, 2, 2, 1, 2, 0], 0.3),
    F(0, [0, X, -1, 1, 0, X], 0.4),
    F(2, [X, X, 0, 2, 0, 2], 0.5),
    // m6
    F(1, [X, 0, 2, 2, 1, 2], 0),
    F(0, [0, 2, 2, 0, 2, 0], 0.3),
    F(0, [0, X, -1, 0, 0, X], 0.4),
    F(2, [X, X, 0, 2, 0, 1], 0.5),
    // add9 / madd9
    F(1, [X, 0, -1, -3, 0, -3], -1, true),   // Cadd9 x32030
    F(0, [0, -1, -3, -1, -3, 0], -0.5, true), // Gadd9 320203
    F(1, [X, 0, 2, 4, 2, 0], -0.3, true),    // Aadd9 x02420
    F(0, [0, 2, 4, 1, 0, 0], -0.3, true),    // Eadd9 024100
    F(1, [X, 0, -1, -3, 0, X], 0.5),         // 5弦ルート add9 (x3203x)
    F(1, [X, 0, 2, 4, 1, 0], -0.3, true),    // Amadd9 x02410
    F(0, [0, 2, 4, 0, 0, 0], -0.3, true),    // Emadd9 024000
    // 9 / M9 / m9
    F(1, [X, 0, -1, 0, 0, 0], 0),            // C9型 x32333
    F(0, [0, 2, 0, 1, 0, 2], 0.3),           // E9型
    F(1, [X, 0, -1, 1, 0, X], 0),            // CM9型 x3243x
    F(0, [0, X, 1, 1, 0, 2], 0.3),           // GM9型 3x4435
    F(1, [X, 0, -2, 0, 0, 0], 0),            // Cm9型 x31333
    F(0, [0, X, 0, 0, 0, 2], 0.3),           // Gm9型 3x3335
    // 7-5, 7-9, 7+5, 7#9, 7(13)
    F(1, [X, 0, 1, 0, 2, X], 0),             // C7-5型 x3435x
    F(0, [0, X, 0, 1, -1, X], 0.2),          // G7-5型 3x342x
    F(1, [X, 0, -1, 0, -1, X], 0),           // C7-9型 x3232x
    F(0, [0, X, 0, 1, 0, 1], 0.2),           // G7-9型 3x3434
    F(0, [0, X, 0, 1, 1, X], 0),             // G7+5型 3x344x
    F(1, [X, 0, X, 0, 2, 1], 0.3),           // C7+5型 x3x354
    F(1, [X, 0, -1, 0, 1, X], 0),            // C7#9型 x3234x
    F(0, [0, X, 0, 1, 2, X], 0),             // G7(13)型 3x345x
    F(0, [0, X, 0, 1, 2, 2], 0.2),           // G13型 3x3455
    F(1, [X, 0, X, 0, 2, 2], 0.2),           // C7(13)型 x3x355
    // パワーコード
    F(0, [0, 2, 2, X, X, X], 0),
    F(1, [X, 0, 2, 2, X, X], 0),
  ];

  function makeVoicing(fr, score, extra) {
    const fretted = fr.filter((f) => f > 0);
    const played = fr.map((f, s) => (f >= 0 ? s : -1)).filter((s) => s >= 0);
    const fi = fingerInfo(fr);
    return Object.assign({
      frets: fr.slice(),
      minFret: fretted.length ? Math.min(...fretted) : 0,
      maxFret: fretted.length ? Math.max(...fretted) : 0,
      barre: fi.barre,
      fingers: fi.fingers,
      bassString: played[0],
      played: played.length,
      score,
      omitted: [],
    }, extra || {});
  }

  // 構成音が合っているか（余計な音なし・必須音あり・最低音がベース）
  function tonesOk(fr, chord, required, allowed) {
    let low = Infinity;
    const pcs = new Set();
    let n = 0;
    fr.forEach((f, s) => {
      if (f < 0) return;
      n++;
      const midi = TUNING[s] + f;
      if (midi < low) low = midi;
      pcs.add(midi % 12);
    });
    if (n < (chord.power ? 2 : 3)) return false;
    if (low % 12 !== chord.bass) return false;
    for (const p of pcs) if (!allowed.has(p)) return false;
    for (const r of required) if (!pcs.has(r)) return false;
    return true;
  }

  function formCandidates(chord, rootPc, required, allowed, maxFret, opts = {}) {
    const out = [];
    FORMS.forEach((form) => {
      for (let r = 0; r <= maxFret; r++) {
        if ((TUNING[form.rs] + r) % 12 !== rootPc) continue;
        if (form.offs.some((o) => o !== null && (r + o < 0 || r + o > maxFret))) continue;
        const fr = form.offs.map((o) => (o === null ? -1 : r + o));
        if (form.open && !fr.includes(0)) continue;
        if (form.rs === 2 && r > form.maxR) continue; // 4弦ルートの形はハイポジションではあまり使わない
        if (!tonesOk(fr, chord, required, allowed)) continue;
        const fretted = fr.filter((f) => f > 0);
        const minF = fretted.length ? Math.min(...fretted) : 0;
        const maxF = fretted.length ? Math.max(...fretted) : 0;
        const openBonus = fr.includes(0) && maxF <= 4 ? 0.6 : 0; // ローコードを優先
        let score = form.w + minF * 0.08 + (r > 10 ? 0.4 : 0) - openBonus;
        if (opts.barre) score += form.ea ? -1.5 : 1.0; // セーハ優先: E形・A形を先に
        out.push(makeVoicing(fr, score, { standard: true }));
      }
    });
    return out;
  }

  // 分数コード: 元のコードの定番フォームに、低音弦でベース音を足す（D/F#=2x0232, G/B=x20003 など）
  function slashCandidates(chord, required, allowed, maxFret, opts = {}) {
    if (!chord.slash) return [];
    const base = parseChord(chord.name.replace(/\/[A-G][#b]?$/, ''));
    if (!base) return [];
    const bReq = new Set(base.tones.filter((t) => t.essential && t.pc !== base.root).map((t) => t.pc));
    const bAllowed = new Set(base.tones.map((t) => t.pc));
    const bases = formCandidates(base, base.root, bReq, bAllowed, maxFret, opts);
    const out = [];
    bases.forEach((bv) => {
      for (let bs = 0; bs <= 2; bs++) {
        for (let f = 0; f <= maxFret; f++) {
          if ((TUNING[bs] + f) % 12 !== chord.bass) continue;
          const fr = bv.frets.map((x, s) => (s < bs ? -1 : s === bs ? f : x));
          const fretted = fr.filter((x) => x > 0);
          if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > 3) continue;
          let interior = 0;
          const pl = fr.map((x, s) => (x >= 0 ? s : -1)).filter((s) => s >= 0);
          for (let s = pl[0]; s <= pl[pl.length - 1]; s++) if (fr[s] < 0) interior++;
          if (interior > 1) continue;
          if (fingerInfo(fr).fingers > 4) continue;
          if (!tonesOk(fr, chord, required, allowed)) continue;
          // 元の形から外した弦が多いほど減点
          const removed = bv.frets.filter((x, s) => s < bs && x >= 0).length;
          // セーハの外側にベースを伸ばす形（例: 10,10,9,9,8,8）は押さえにくい
          const stretched = bv.frets[bs] >= 0 && bv.frets[bs] !== f && f > bv.minFret ? 1.0 : 0;
          const openPen = opts.barre && fr.includes(0) ? 1.5 : 0; // セーハ優先では開放弦を使う形を後ろへ
          out.push(makeVoicing(fr, bv.score + 0.3 + removed * 0.2 + bs * 0.3 + stretched + openPen, { standard: true }));
        }
      }
    });
    return out;
  }

  // ハイポジションでも押さえやすい分数コードの形
  // bs: ベース弦(0=6弦,1=5弦)  offs: ベース音のフレット n からの相対位置
  const SLASH_FORMS = [
    { bs: 1, offs: [X, 0, -2, -2, -2, X], w: 0 },     // 3度ベース  C/E=x7555x, D/F#=x9777x
    { bs: 2, offs: [X, X, 0, -2, -1, -2], w: 0.05 }, // 3度ベース(4弦) C/E=xx2010の形 F#/A#=xx8676, G/B=xx9787
    { bs: 1, offs: [X, 0, 0, 0, 0, X], w: 0 },        // 1音上のベース C/D=x5555x, F/G=x10-10-10-10x
    { bs: 1, offs: [X, 0, 0, 0, 0, 0], w: 0.2 },      // Am7/D=x55555
    { bs: 0, offs: [0, 0, 2, 2, 2, 0], w: 0.1 },      // 5度ベース C/G=335553
    { bs: 0, offs: [0, 0, 2, 2, 1, 0], w: 0.1 },      // 5度ベース(マイナー) Am/E=577555
    { bs: 0, offs: [0, X, 2, 0, 1, X], w: 0.3 },      // 3度ベース(6弦) D/F#=2x423x
    { bs: 1, offs: [X, 0, -1, -1, -2, X], w: 0.3 },   // マイナーの3度ベース Am/C=x3221x
    { bs: 0, offs: [0, X, -1, -1, -2, X], w: 1.3 },   // 7度ベース Am/G=3x221x（指がばらけて難しいので低め）
    { bs: 2, offs: [X, X, 0, 0, 0, 0], w: 0.2 },      // 4弦ベースで1本セーハ Am/G=xx5555
    { bs: 1, offs: [X, 0, 0, -1, 0, X], w: 0.3 },     // Am/G=x10-10-9-10x
    { bs: 0, offs: [0, X, -1, -1, -1, X], w: 0.3 },   // C/B♭=6x555x
    { bs: 0, offs: [0, X, -2, -2, -2, X], w: 0.3 },   // C/B=7x555x
  ];

  function slashFormCandidates(chord, required, allowed, maxFret, opts = {}) {
    const out = [];
    SLASH_FORMS.forEach((form) => {
      for (let n = 0; n <= 12; n++) {
        if ((TUNING[form.bs] + n) % 12 !== chord.bass) continue;
        if (form.offs.some((o) => o !== null && (n + o < 0 || n + o > maxFret))) continue;
        const fr = form.offs.map((o) => (o === null ? -1 : n + o));
        const fretted = fr.filter((f) => f > 0);
        const minF = fretted.length ? Math.min(...fretted) : 0;
        if (fr.includes(0) && minF >= 5) continue;
        if (fr.filter((f) => f >= 0).length < 4) continue;
        if (fingerInfo(fr).fingers > 4) continue;
        if (!tonesOk(fr, chord, required, allowed)) continue;
        let score = form.w + minF * 0.08 + 0.6;
        if (opts.barre) score += fr.includes(0) ? -0.8 : -1.8; // セーハ優先のときは開放弦なしの形を先頭に
        out.push(makeVoicing(fr, score, { standard: true }));
      }
    });
    return out;
  }

  const cache = new Map();

  /**
   * 押さえ方を count 個返す。
   * 教則本の定番フォームを優先し、足りない分は指板の全探索で補う。
   * 各要素: { frets:[6弦..1弦] (-1=ミュート,0=開放), barre, minFret, standard, omitted:[label] }
   */
  function getVoicings(input, count = 4, opts = {}) {
    const maxFret = 13;
    const chord = typeof input === 'string' ? parseChord(input) : input;
    if (!chord) return null;
    const key = chord.name + '|' + count + '|' + (opts.few ? 'F' : opts.barre ? 'B' : '');
    if (cache.has(key)) return cache.get(key);
    if (opts.few) {
      const outF = { chord, voicings: fewVoicings(chord, count) };
      cache.set(key, outF);
      return outF;
    }

    const allowed = new Set(chord.tones.map((t) => t.pc));
    allowed.add(chord.bass);
    const essentials = chord.tones.filter((t) => t.essential && t.pc !== chord.bass);
    const required0 = new Set(essentials.map((t) => t.pc));

    const picked = [];
    const take = (list) => {
      list.sort((a, b) => a.score - b.score);
      for (const v of list) {
        if (picked.length >= count) break;
        if (picked.some((p) => isSimilar(p, v))) continue;
        picked.push(v);
      }
    };

    // 1) 定番フォーム
    let slashMap = null;
    if (chord.slash) {
      // 分数コードは「元コードの定番形＋ベース」を探索結果と一緒に採点する
      // 強い定番形（ローコードや主要セーハ）から作ったものは優先表示
      slashMap = new Map();
      const cands = slashCandidates(chord, required0, allowed, maxFret, opts) // ローコード由来の定番形
        .concat(slashFormCandidates(chord, required0, allowed, maxFret, opts)); // ハイポジションの押さえやすい形
      take(cands.filter((v) => v.score < 1.35));
      cands.forEach((v) => {
        const k = v.frets.join(',');
        if (picked.some((p) => p.frets.join(',') === k)) return;
        if (!slashMap.has(k) || slashMap.get(k).score > v.score) slashMap.set(k, v);
      });
    } else {
      take(formCandidates(chord, chord.root, required0, allowed, maxFret, opts));
    }

    // 2) 足りない分は探索（必要なら音を省略）
    if (picked.length < count) {
      const dropOrder = essentials.slice().sort((a, b) => a.prio - b.prio);
      const pool = [];
      const seen = new Set();
      for (let level = 0; level <= Math.min(2, dropOrder.length); level++) {
        const dropped = dropOrder.slice(0, level);
        // R・3度・7度は省略しない（スラッシュコードのルートは省略可）
        if (dropped.some((t) => t.prio >= 85 || (t.label === 'R' && !chord.slash))) break;
        const required = new Set(essentials.filter((t) => !dropped.includes(t)).map((t) => t.pc));
        search(chord, required, allowed, maxFret).forEach((v) => {
          const k = v.frets.join(',');
          if (seen.has(k)) return;
          seen.add(k);
          const pcs = new Set(v.frets.map((f, s) => (f >= 0 ? (TUNING[s] + f) % 12 : -1)));
          v.omitted = chord.tones.filter((t) => t.essential && !pcs.has(t.pc)).map((t) => t.label);
          v.score += level * 2.5;
          if (slashMap && slashMap.has(k)) { const sv = slashMap.get(k); v.score += 10 - Math.max(0, 2.5 - sv.score); v.standard = sv.score < 1.8; slashMap.delete(k); }
          else v.score += 10; // 定番フォームより常に後ろ
          pool.push(v);
        });
        if (pool.filter((v) => v.score < 19).length >= count * 2) break;
      }
      if (slashMap) slashMap.forEach((v) => pool.push(Object.assign(v, { score: v.score + 13 })));
      take(pool);
    }

    const out = { chord, voicings: picked };
    cache.set(key, out);
    return out;
  }


  // ---------------- 「少ない音」（歪み向け）の押さえ方 ----------------
  // 歪ませると 3度やテンションが濁るので、完全5度・オクターブ中心の2〜3音の形を出す。
  //  root5   : ルートのパワーコード（分数コードでは分子のコード）
  //  upper5  : コードの中にある別の完全5度（Bm7-5 の D5、CM7 の E5 など）
  //  bassOct : 分数コードのベース音をオクターブで
  //  bassRoot: 分数コードのベース音＋分子のルート
  //  tritone : 完全5度がないコード（m7-5・dim など）の R＋♭5
  //  aug     : aug の R＋#5
  function fewVoicings(chord, count, maxFret = 12) {
    const allowed = new Set(chord.tones.map((t) => t.pc));
    allowed.add(chord.bass);
    const tone = (pc) => chord.tones.find((t) => t.pc === pc);
    const lab = (pc) => { const t = tone(pc); return t ? t.label : 'ベース'; };
    const nm = (pc) => chord.names[pc];
    const isTension = (pc) => { const t = tone(pc); return !!t && /9|11|13/.test(t.label); };
    const pcFret = (s, pc) => (((pc - TUNING[s]) % 12) + 12) % 12;
    const cands = [];

    function add(fr, kind, label, base) {
      if (fr.some((f) => f > maxFret)) return;
      const notes = [];
      fr.forEach((f, s) => { if (f >= 0) notes.push(TUNING[s] + f); });
      if (notes.length < 2 || notes.some((m) => !allowed.has(m % 12))) return;
      const low = Math.min(...notes) % 12;
      const fretted = fr.filter((f) => f > 0);
      const minF = fretted.length ? Math.min(...fretted) : 0;
      let score = base + minF * 0.04;
      if (fr.includes(0) && minF > 4) score += 1;
      const pcs = new Set(notes.map((m) => m % 12));
      const v = makeVoicing(fr.slice(), score, { kind, label });
      v.lowPc = low;
      v.bassName = low !== chord.bass ? nm(low) : null;
      v.omitted = chord.tones.filter((t) => t.essential && !pcs.has(t.pc)).map((t) => t.label);
      v.standard = false;
      cands.push(v);
    }
    // 1つの音（pc）を根音にした形を、6弦・5弦・4弦ルートで並べる
    function eachRoot(pc, offsets) {
      for (let rs = 0; rs <= 2; rs++) {
        for (const n of [pcFret(rs, pc), pcFret(rs, pc) + 12]) {
          const offs = offsets(rs);
          if (!offs) continue;
          const fr = [-1, -1, -1, -1, -1, -1];
          offs.forEach((o, i) => { if (o !== null) fr[rs + i] = n + o; });
          if (fr.some((f) => f < -1)) continue;
          yield_(fr, rs);
        }
      }
    }
    let yield_ = null;
    // 根音からの音程（半音）を、となりの弦ごとのフレットのずれに直す（調弦に合わせて計算。ドロップでも正しくなる）
    const ivOffs = (ivs) => (rs) => ivs.map((iv, i) => iv - (TUNING[rs + i] - TUNING[rs]));
    // パワーコード（ルート・5度・オクターブ）。レギュラーなら 6・5弦ルートは [0,2,2]、4弦ルートは [0,2,3]、ドロップの6弦は [0,0,0]
    const power = ivOffs([0, 7, 12]);

    const root = chord.root;
    const hasRoot5 = allowed.has((root + 7) % 12);

    if (hasRoot5) {
      yield_ = (fr, rs) => add(fr, 'root5', `${nm(root)}5${chord.slash ? '（分子）' : ''}`, rs === 2 ? 0.35 : 0);
      eachRoot(root, power);
    }
    // コードの中の別の完全5度
    allowed.forEach((a) => {
      if (a === root || !allowed.has((a + 7) % 12)) return;
      let base = hasRoot5 ? 1.4 : 0.25;
      if (chord.slash && a === chord.bass) base = 0.75;
      if (isTension(a) || isTension((a + 7) % 12)) base += 0.4;
      const label = `${nm(a)}5（${lab(a)}＋${lab((a + 7) % 12)}）`;
      yield_ = (fr, rs) => add(fr, 'upper5', label, base + (rs === 2 ? 0.35 : 0));
      eachRoot(a, power);
    });
    // 完全5度がないコードの特徴的な2音
    if (!hasRoot5 && allowed.has((root + 6) % 12)) {
      yield_ = (fr) => add(fr, 'tritone', 'R＋♭5', 0.8);
      eachRoot(root, ivOffs([0, 6]));
    }
    if (!hasRoot5 && allowed.has((root + 8) % 12)) {
      yield_ = (fr) => add(fr, 'aug', 'R＋#5', 0.3);
      eachRoot(root, ivOffs([0, 8]));
    }
    // 分数コード: ベース音＋その♭5（G7/B の B＋F など、パッシングディミニッシュ的な響き）
    if (chord.slash && allowed.has((chord.bass + 6) % 12)) {
      const label = `${nm(chord.bass)}＋${nm((chord.bass + 6) % 12)}（${lab(chord.bass)}＋${lab((chord.bass + 6) % 12)}）`;
      yield_ = (fr, rs) => add(fr, 'tritone', label, 0.45 + (rs === 2 ? 0.35 : 0));
      eachRoot(chord.bass, ivOffs([0, 6, 12]));
    }
    // 分数コード: ベース音のオクターブ / ベース音＋分子のルート
    if (chord.slash) {
      for (const bs of [0, 1]) {
        for (const n of [pcFret(bs, chord.bass), pcFret(bs, chord.bass) + 12]) {
          const fr = [-1, -1, -1, -1, -1, -1];
          fr[bs] = n; fr[bs + 2] = n + 12 - (TUNING[bs + 2] - TUNING[bs]);
          add(fr, 'bassOct', `${nm(chord.bass)}のオクターブ`, 0.5);
          for (let s2 = bs + 1; s2 <= bs + 2; s2++) {
            for (let f = Math.max(0, n - 1); f <= n + 3; f++) {
              if ((TUNING[s2] + f) % 12 !== root) continue;
              const fr2 = [-1, -1, -1, -1, -1, -1];
              fr2[bs] = n; fr2[s2] = f;
              add(fr2, 'bassRoot', `${nm(chord.bass)}＋${nm(root)}`, 0.9);
            }
          }
        }
      }
    }

    // 並べ替え: まず種類・根音・弦ごとに一番良いもの、残りを点数順で
    cands.sort((a, b) => a.score - b.score);
    const seen = new Set(), groups = new Set(), picked = [];
    for (const v of cands) {
      const k = v.frets.join(','), g = `${v.kind}|${v.lowPc}|${v.bassString}`;
      if (seen.has(k) || groups.has(g)) continue;
      seen.add(k); groups.add(g); picked.push(v);
      if (picked.length >= count) break;
    }
    for (const v of cands) {
      if (picked.length >= count) break;
      const k = v.frets.join(',');
      if (!seen.has(k)) { seen.add(k); picked.push(v); }
    }
    picked.sort((a, b) => a.score - b.score);
    return picked;
  }

  /** 弦ごとの音名 */
  function noteNamesOf(voicing, chord) {
    return voicing.frets.map((f, s) => (f >= 0 ? chord.names[(TUNING[s] + f) % 12] : null));
  }

  /**
   * 保存しておいた押さえ方（"x,2,4,2,3,2" など）を、このコードの押さえ方として復元する。
   * 構成音に合わない（余計な音がある・最低音がベースでない）ときは null。
   */
  function voicingFromFrets(input, frets, opts = {}) {
    const chord = typeof input === 'string' ? parseChord(input) : input;
    if (!chord || !frets) return null;
    const fr = String(frets).split(',').map((x) => (x === 'x' ? -1 : parseInt(x, 10)));
    if (fr.length !== 6 || fr.some((f) => !Number.isFinite(f) || f < -1 || f > 24)) return null;
    const allowed = new Set(chord.tones.map((t) => t.pc));
    allowed.add(chord.bass);
    if (opts.free) {
      // 自分で作った・選んだ形: 構成音のチェックはしない（1音以上鳴らすことだけ）
      if (!fr.some((f) => f >= 0)) return null;
    } else if (opts.anyBass) {
      // 少ない音モード: 一番低い音がベースでなくてもよい（ベースはベーシストに任せる形）。構成音以外が無いことだけ確認
      const notes = fr.map((f, s) => (f >= 0 ? (TUNING[s] + f) % 12 : -1)).filter((p) => p >= 0);
      if (notes.length < 2 || notes.some((p) => !allowed.has(p))) return null;
    } else if (!tonesOk(fr, chord, new Set(), allowed)) return null;
    const pcs = new Set(fr.map((f, s) => (f >= 0 ? (TUNING[s] + f) % 12 : -1)));
    const v = makeVoicing(fr, 0, {});
    v.omitted = chord.tones.filter((t) => t.essential && !pcs.has(t.pc)).map((t) => t.label);
    // 構成音にない音（自分で作った形で、わざと足した音など）
    v.outside = [...pcs].filter((p) => p >= 0 && !allowed.has(p));
    return v;
  }
  const fretsKey = (v) => v.frets.map((f) => (f < 0 ? 'x' : f)).join(',');

  // ---------------- カポタスト・チューニング ----------------
  // コード名を半音 d 個ずらす（ルートと分数コードのベースだけ。種類の部分はそのまま）。
  // 表記は元の名前に合わせる: # を使っていれば #、♭/b なら同じ記号の ♭/b、幹音だけならギターでよく使う表記。
  const SPELL_NAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SPELL_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const SPELL_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  // 幹音のマイナー系は C#m・G#m（Dbm・Abm より一般的）
  const SPELL_NAT_MINOR = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  function shiftNote(letter, acc, d, natTable = SPELL_NAT) {
    const pc = notePc(letter + (acc === '♯' || acc === '＃' ? '#' : acc === '♭' ? 'b' : acc));
    const n = (((pc + d) % 12) + 12) % 12;
    const table = acc === '#' || acc === '♯' || acc === '＃' ? SPELL_SHARP : acc ? SPELL_FLAT : natTable;
    let s = table[n];
    if (acc === '♯') s = s.replace('#', '♯');
    if (acc === '♭') s = s.replace('b', '♭');
    return { name: s, pc: n };
  }
  // 戻り値: { root, rootPc, quality, bass, bassPc, text } または null（コード名として読めない）
  function transposeParts(name, d) {
    const m = String(name).trim().match(/^([A-G])([#b♯♭＃]?)(.*?)(?:\/([A-G])([#b♯♭＃]?))?$/);
    if (!m || !parseChord(name)) return null;
    const minor = /^m(?!aj|M)/.test(m[3]);
    const r = shiftNote(m[1], m[2], d, minor ? SPELL_NAT_MINOR : SPELL_NAT);
    // ベースの表記はルートに合わせる（ルートが ♭ 系なら ♭、# 系なら #）
    const bTable = /[b♭]/.test(r.name) ? SPELL_FLAT : /[#♯]/.test(r.name) ? SPELL_SHARP : SPELL_NAT;
    const b = m[4] ? shiftNote(m[4], m[5], d, bTable) : null;
    return { root: r.name, rootPc: r.pc, quality: m[3], bass: b ? b.name : null, bassPc: b ? b.pc : null, text: r.name + m[3] + (b ? '/' + b.name : '') };
  }
  function transposeName(name, d) {
    if (!d) return name;
    const p = transposeParts(name, d);
    return p ? p.text : name;
  }

  // テンション（9・11・13、♭9 など、add9）を外して 7th までのコード名にする（ギター・ウクレレ向けの表示用）
  // 例: CM9 → CM7、Am11 → Am7、G13 → G7、C7(b9,#11) → C7、Fadd9 → F、C6/9 → C6、Dm7(9)/G → Dm7/G
  // 外すものがないとき・作り直せないときは、もとの名前のまま返す
  function simplifyName(input) {
    const ch = parseChord(input);
    if (!ch || ch.power) return input;
    const c = ch.parts;
    if (!c.tensions.length) return input;
    const t3 = c.third, f = c.fifth, s7 = c.seventh;
    let core;
    if (c.sus !== null) core = (s7 === 11 ? 'M7' : s7 === 10 ? '7' : '') + (c.sus === 5 ? 'sus4' : 'sus2');
    else if (t3 === 3 && f === 6 && s7 === 9) core = 'dim7';
    else if (t3 === 3 && f === 6 && s7 === 10) core = 'm7(b5)';
    else if (t3 === 3 && f === 6) core = 'dim';
    else if (t3 === 4 && f === 8) core = s7 === 10 ? 'aug7' : s7 === 11 ? 'M7(#5)' : 'aug';
    else {
      core = (t3 === 3 ? 'm' : '') + (s7 === 11 ? 'M7' : s7 === 10 ? '7' : c.sixth ? '6' : '');
      if (f === 6) core += '(b5)';
    }
    const out = ch.rootName + core + (ch.bassName ? '/' + ch.bassName : '');
    return parseChord(out) ? out : input;
  }

  // 押さえる形の名前へのずらし量。実音 = 形 + カポ + チューニング（半音下げ = -1）
  const shapeShift = (capo, tune) => -((capo || 0) + (tune || 0));

  // ローコードで弾いたときの弾きにくさ（1コード分）。開放弦を使う定番形がいちばん楽
  const openCostCache = new Map();
  function openCost(name) {
    if (openCostCache.has(name)) return openCostCache.get(name);
    const r = getVoicings(name, 1, {});
    const v = r && r.voicings[0];
    let c = 8; // 押さえ方が見つからない
    if (v) {
      c = Math.min(v.score, 6);
      const opens = v.frets.some((f) => f === 0);
      const fullBarre = v.barre && v.barre.to - v.barre.from >= 3;
      if (fullBarre) c += 1.6;            // 人差し指で全部の弦を押さえるセーハ
      else if (v.barre) c += 0.6;         // 一部の弦のセーハ
      if (!opens) c += 0.5;               // 開放弦を使わない形
      if (v.maxFret > 5) c += 0.4 + 0.15 * (v.maxFret - 5);
    }
    openCostCache.set(name, c);
    return c;
  }
  // 曲のコード（同じコードが何回出てくるか）から、カポの位置ごとの弾きやすさを出す。小さいほど弾きやすい
  //   names: [{ name, n: 回数 }]、tune: チューニング（0 / -1 / -2 / -3）
  function capoRanking(names, tune = 0, maxCapo = 7) {
    const total = names.reduce((a, x) => a + x.n, 0);
    if (!total) return [];
    const out = [];
    for (let capo = 0; capo <= maxCapo; capo++) {
      const d = shapeShift(capo, tune);
      let sum = 0;
      names.forEach((x) => { sum += openCost(transposeName(x.name, d)) * x.n; });
      // カポは低いほうが音域・弾き心地の点で無難なので、わずかに優先
      out.push({ capo, cost: sum / total + 0.06 * capo });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  return { parseChord, getVoicings, noteNamesOf, voicingFromFrets, fretsKey, TUNING, transposeName, transposeParts, shapeShift, capoRanking, simplifyName };
  }

  const api = build([40, 45, 50, 55, 59, 64]);
  // ドロップチューニング（6弦を全音下げ）。Drop C# / C / B は、これをさらに半音ずつ下げたもの（カポ・調弦と同じ考え方でずらす）
  api.drop = build([38, 45, 50, 55, 59, 64]);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CTGuitar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
