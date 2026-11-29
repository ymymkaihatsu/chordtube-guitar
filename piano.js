/*
 * コードフォーム表示 for ChordTube - ピアノの押さえ方
 * 一般的な「左手でベース（ルート）、右手で和音」の形を作る。
 *  - 三和音・四和音: 右手は密集配置（基本形・第1〜第3転回形）
 *  - テンション入り: 5度を省き、右手を「R・3・7・テンション」か、ルートを省いた「3・7・テンション（＋5度）」（ルートレス）に
 *  - 分数コード: 左手は分母（ベース音）、右手は分子のコード
 * 右手は真ん中のドのあたり（一番下の音が G3〜F#4）、左手は F2〜E3 あたりに置く。
 * MIDI ノート番号: 60 = 真ん中のド（C4）
 */
(function (global) {
  'use strict';
  const G = global.CTGuitar;
  if (!G) return;

  const RH_LOW = 55, RH_HIGH = 66;   // 右手の一番下の音の範囲（G3〜F#4）
  const LH_LOW = 41, LH_HIGH = 52;   // 左手の範囲（F2〜E3）
  const cache = new Map();

  const isTension = (t) => /9|11|13/.test(t.label);
  const isSeventh = (t) => /7/.test(t.label) || t.label === '6';

  // 右手に入れる音の組み合わせ（ピッチクラスの配列）を作る
  function rightHandSets(chord) {
    const tones = chord.tones;
    const sets = [];
    const pcsOf = (list) => list.map((t) => t.pc);
    const tens = tones.filter(isTension);
    if (!tens.length) {
      sets.push({ pcs: pcsOf(tones), rootless: false });
    } else {
      // R・3・7・テンション（5度を省く）
      let a = tones.filter((t) => t.label !== '5' || t.essential);
      if (a.length > 4) a = a.filter((t) => t.essential || isTension(t));
      if (a.length <= 5) sets.push({ pcs: pcsOf(a), rootless: false });
      // ルートレス: 3・7・テンション（4音に足りなければ5度を足す）
      if (tones.some(isSeventh) || tens.length) {
        let b = tones.filter((t) => t.label !== 'R' && t.label !== '5');
        if (b.length < 4) { const f = tones.find((t) => t.label === '5'); if (f) b.push(f); }
        if (b.length >= 3 && b.length <= 5) sets.push({ pcs: pcsOf(b), rootless: true });
      }
    }
    return sets;
  }

  function placeLeft(pc, rhLow) {
    let n = LH_LOW + ((((pc - LH_LOW) % 12) + 12) % 12);
    while (n > rhLow - 3) n -= 12;   // 右手とくっつきすぎないように
    if (n < 31) n += 12;
    return n;
  }

  function invLabel(chord, bottomPc, rootless) {
    const t = chord.tones.find((x) => x.pc === bottomPc);
    const lab = t ? t.label : '';
    if (rootless) {
      if (/^(m?3|4)$/.test(lab)) return 'ルートレス A型（3度から）';
      if (/7|^6$/.test(lab)) return `ルートレス B型（${lab === '6' ? 6 : 7}度から）`;
      return `ルートレス（${lab}から）`;
    }
    if (chord.tones.some(isTension)) return lab === 'R' ? 'ルート入り' : `ルート入り（${lab}から）`;
    if (lab === 'R') return '基本形';
    if (/3|4|2/.test(lab) && !/1[13]/.test(lab)) return '第1転回形';
    if (/5/.test(lab)) return '第2転回形';
    if (/7|6/.test(lab)) return '第3転回形';
    return `${lab}から`;
  }

  function make(chord, lh, rh, label, score) {
    return { piano: true, lh, rh, label, score, key: `${lh}/${rh.join('.')}`, bassName: chord.names[chord.bass] };
  }

  /** ピアノの押さえ方を count 個返す: { chord, voicings: [{ lh, rh:[...], label, score, key }] } */
  function getVoicings(input, count = 4) {
    const chord = typeof input === 'string' ? G.parseChord(input) : input;
    if (!chord) return null;
    const ck = chord.name + '|' + count;
    if (cache.has(ck)) return cache.get(ck);
    const out = [];
    rightHandSets(chord).forEach((set) => {
      // 低い順に並べたピッチクラスを、一番下の音を変えながら密集配置にする
      const base = set.pcs.slice().sort((x, y) => ((x - chord.root + 12) % 12) - ((y - chord.root + 12) % 12));
      base.forEach((_, i) => {
        const order = base.slice(i).concat(base.slice(0, i));
        const rh = [];
        let n = RH_LOW + ((((order[0] - RH_LOW) % 12) + 12) % 12);
        rh.push(n);
        for (let k = 1; k < order.length; k++) {
          n += ((((order[k] - n) % 12) + 12) % 12) || 12;
          rh.push(n);
        }
        if (rh[0] > RH_HIGH || rh[rh.length - 1] > 81) return;
        const lh = placeLeft(chord.bass, rh[0]);
        const center = rh.reduce((s, x) => s + x, 0) / rh.length;
        let score = Math.abs(center - 65) * 0.12;
        const hasTension = chord.tones.some(isTension);
        if (hasTension) {
          // テンション入りは、ジャズピアノで定番のルートレス A型（3度から）・B型（7度から）を優先
          const bt = chord.tones.find((t) => t.pc === order[0]);
          const ab = bt && (/^(m?3|4)$/.test(bt.label) || isSeventh(bt));
          if (!set.rootless) score += 0.6;
          else if (!ab) score += 0.55;
        } else if (set.rootless) score += 0.6;
        if (rh[1] - rh[0] <= 2) score += 0.1; // いちばん下が2度でぶつかる形は少し後ろに
        // 分数コードで、右手のいちばん下がベースと同じ音だと響きが重い
        if (chord.slash && rh[0] % 12 === chord.bass) score += 0.3;
        out.push(make(chord, lh, rh, invLabel(chord, order[0], set.rootless), score));
      });
    });
    out.sort((a, b) => a.score - b.score);
    const seen = new Set();
    const picked = out.filter((v) => (seen.has(v.key) ? false : (seen.add(v.key), true))).slice(0, count);
    const res = { chord, voicings: picked };
    cache.set(ck, res);
    return res;
  }

  const keyOf = (v) => v.key;

  /** 保存した形（"43/55.59.62"）を復元。構成音に合わなければ null */
  function fromKey(input, key) {
    const chord = typeof input === 'string' ? G.parseChord(input) : input;
    const m = String(key || '').match(/^(\d+)\/([\d.]+)$/);
    if (!chord || !m) return null;
    const lh = Number(m[1]);
    const rh = m[2].split('.').map(Number);
    const allowed = new Set(chord.tones.map((t) => t.pc));
    allowed.add(chord.bass);
    if (lh % 12 !== chord.bass || rh.some((x) => !allowed.has(x % 12))) return null;
    const same = (getVoicings(chord, 10) || { voicings: [] }).voicings.find((v) => v.key === key);
    if (same) return same;
    return make(chord, lh, rh, '選んだ形', 0);
  }

  /** つなぎ用: 右手の各音がどれだけ動くか（近い音同士を対応させた移動量） */
  function moveCost(a, b) {
    if (a.key === b.key) return 0;
    const near = (x, list) => Math.min(...list.map((y) => Math.abs(x - y)));
    let d = 0;
    b.rh.forEach((x) => { d += near(x, a.rh); });
    a.rh.forEach((x) => { d += near(x, b.rh); });
    d /= 2;
    const ca = a.rh.reduce((s, x) => s + x, 0) / a.rh.length;
    const cb = b.rh.reduce((s, x) => s + x, 0) / b.rh.length;
    return 0.05 + 0.1 * d + 0.04 * Math.abs(ca - cb) + 0.01 * Math.abs(a.lh - b.lh);
  }

  global.CTPiano = { getVoicings, fromKey, keyOf, moveCost };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.CTPiano;
})(typeof globalThis !== 'undefined' ? globalThis : this);
