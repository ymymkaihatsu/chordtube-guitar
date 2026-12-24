/*
 * コードフォーム表示 for ChordTube - content script
 * コード名にマウスを乗せると、ギターの押さえ方を表示する。
 * 小節の中にも押さえ方の図を出し、ツールチップから自分で選んだ形を保存できる。
 */
(() => {
  'use strict';
  const G = window.CTGuitar;
  const P = window.CTPiano;
  const U = window.CTUke;
  if (!G || window.__ctGuitarLoaded) return;
  window.__ctGuitarLoaded = true;

  let enabled = true;
  let count = 4;
  let inbar = true;             // 小節の中に図を出す
  let pickScope = 'always';     // 選んだ形を使う範囲: 'spot'（この箇所だけ）/ 'song'（この曲）/ 'always'（いつも）
  let degColor = false;         // 度数の色分け（試験中）
  let simpleT = false;          // テンションを省略して表示（ギター・ウクレレ）
  let instrument = 'guitar';    // 'guitar' / 'ukulele'（High-G）/ 'piano'（ピアノの鍵盤で表示）
  let gtrOrient = 'v';          // ギターの図の向き: 'v' 縦（ヘッドが上）/ 'h' 横（左回転: ヘッドが左・1弦が上）/ 'hr' 横（右回転: ヘッドが右・6弦が上）
  let pnoOrient = 'h';          // ピアノの鍵盤の向き: 'h' 横（低い音が左）/ 'v' 縦（左回転: 低い音が下）/ 'vr' 縦（右回転: 低い音が上）
  let lefty = false;            // 左利き: 弦楽器の図を左右反転
  // 表示の調整（拡張機能のパネルのスライダー）
  let ghostA = 17;              // 薄い点の濃さ（%）
  let dotTint = 45;             // 押さえる点の色の強さ（%）
  let layWidth = 0;             // ページの横幅（0 = ChordTube 標準 1360px、100 = 画面いっぱい）
  let rowH = 92;                // 小節の高さ（px）
  let nameScale = 100;          // コード名の大きさ（%）
  let miniScale = 100;          // 小節の中の図の大きさ（%）
  let smooth = true;            // つなぎ: 自動の形を、前後のコードとのつながり（手の移動・ベースの流れ）で選ぶ

  // 押さえ方のモード: 'open'（ローコード優先）/ 'barre'（セーハ優先）/ 'few'（少ない音・歪み向け）
  // 曲ごとに覚える（mode:曲ID）。覚えていない曲は初期設定（globalMode）。
  let globalMode = 'open';
  let barre = false, few = false;

  // 保存した形。キーの「f」は「少ない音」モード用（通常モードとは別に覚える）
  //   同期ストレージ:   vp:コード名 / vpf:コード名                 … いつも（全曲）
  //   ローカル:         song:曲ID / songf:曲ID = {コード名: 形}     … この曲
  //                     pin:曲ID  / pinf:曲ID  = {"小節/番号": {n, f}} … この箇所だけ
  let prefs = {};               // { 'vp:Bm7': 'x,2,4,2,3,2', ... }
  let local = {};               // この曲のローカル保存一式
  let pinsVideo = null;

  const videoId = () => { const m = location.pathname.match(/\/videos\/([^/?#]+)/); return m ? m[1] : null; };
  // 曲のコード譜ページ（/videos/〇〇）だけで動かす。メロディ検索・コード進行検索などのページでは何もしない
  const isSongPage = () => !!videoId();
  const normName = (name) => { const c = G.parseChord(name); return c ? c.name : null; };
  const isPiano = () => instrument === 'piano' && !!P;
  const isUke = () => instrument === 'ukulele' && !!U;
  // 弦楽器の押さえ方の作り手（ギター 6弦 / ウクレレ 4弦）
  // ドロップチューニング（ギターだけ。6弦を全音下げ。曲ごとに覚える: drop:曲ID）
  const dropKey = () => `drop:${pinsVideo}`;
  const dropNow = () => !isUke() && !isPiano() && !!(pinsVideo && local[dropKey()]);
  const GX = () => (dropNow() ? G.drop : G);
  const FX = () => (isUke() ? U : GX());
  const NS = () => FX().TUNING.length;
  // 保存キーの印: p = ピアノ、u = ウクレレ、f = ギターの「少ない音」モード
  //   d = ドロップチューニング（f と組み合わせて fd）
  const sfx = () => (isPiano() ? 'p' : isUke() ? 'u' : (few ? 'f' : '') + (dropNow() ? 'd' : ''));
  // ドロップの作り手から来た形には印を付ける（図を描くときの調弦がわかるように）
  const markDrop = (v) => { if (v && dropNow()) v.drop = true; return v; };
  // 楽器ごとの押さえ方（ギター / ウクレレ / ピアノ）。ウクレレにモード（ロー・セーハ・パワー）はない
  const vGet = (input, n) => {
    if (isPiano()) return P.getVoicings(input, n);
    if (isUke()) return U.getVoicings(input, n);
    const r = GX().getVoicings(input, n, { barre, few });
    if (r) r.voicings.forEach(markDrop);
    return r;
  };
  // 自分で選んだ・作った形は、構成音のチェックをしない（free）
  const vFrom = (chord, key) => (isPiano() ? P.fromKey(chord, key) : isUke() ? U.voicingFromFrets(chord, key, { free: true }) : markDrop(GX().voicingFromFrets(chord, key, { anyBass: few, free: true })));
  const vKey = (v) => (v.piano ? P.keyOf(v) : G.fretsKey(v));
  const prefKey = (n) => `vp${sfx()}:${n}`;
  const songKey = () => `song${sfx()}:${pinsVideo}`;
  const pinKey = () => `pin${sfx()}:${pinsVideo}`;
  const modeKey = () => `mode:${pinsVideo}`;
  // カポタストとチューニング（曲ごとに覚える）。ギターのときだけ、押さえる形の名前にずらして表示する
  const capoKey = () => `capo:${pinsVideo}`;
  const tuneKey = () => `tune:${pinsVideo}`;
  const CAPO_MAX = 9, TUNE_MIN = -3;
  const capoNow = () => (pinsVideo && Number(local[capoKey()])) || 0;
  const tuneNow = () => (pinsVideo && Number(local[tuneKey()])) || 0;
  // ピアノ（キーボード）のトランスポーズ（曲ごとに覚える）。+2 なら、2半音下の形を押さえると元の音が鳴る
  const ktrKey = () => `ktr:${pinsVideo}`;
  const KTR_MIN = -6, KTR_MAX = 6;
  const ktrNow = () => (pinsVideo && Number(local[ktrKey()])) || 0;
  const fmtKtr = (t) => (t > 0 ? `+${t}` : String(t));
  const shiftNow = () => (!isSongPage() ? 0 : isPiano() ? -ktrNow() : G.shapeShift(capoNow(), tuneNow()));
  // テンション省略が効いているか（ピアノはテンションもそのまま押さえられるので対象外）
  const simpOn = () => simpleT && !isPiano();
  // ページのコード名（実音）→ 押さえる形のコード名（ずらす・テンションを外す）
  const shapeOf = (name, d) => { const n = G.transposeName(name, d); return simpOn() ? G.simplifyName(n) : n; };
  const toShape = (name) => shapeOf(name, shiftNow());
  // 自分の形（★）: コード名ごとに、作った押さえ方を覚える（どの曲でも候補の先頭に出す。ギターだけ）
  let myForms = {};
  const myKey = (n) => `my${isUke() ? 'u' : dropNow() ? 'd' : ''}:${n}`;
  const myList = (n) => (Array.isArray(myForms[myKey(n)]) ? myForms[myKey(n)] : []);
  function saveMy(n, list) {
    const k = myKey(n);
    if (list.length) { myForms[k] = list; putGlobal(k, list); }
    else { delete myForms[k]; delGlobal(k); }
  }
  // 「いつもの形」「自分の形」の保存: ふだんは同期（sync）へ。容量の上限などで失敗したら、
  // この PC の中（local）に控えて、一度だけ知らせる。成功したら控えは消す
  let spillWarned = false;
  function putGlobal(k, v) {
    try {
      chrome.storage.sync.set({ [k]: v }, () => {
        if (chrome.runtime.lastError) {
          chrome.storage.local.set({ [k]: v });
          if (!spillWarned) { spillWarned = true; toast('同期の保存容量がいっぱいのため、この PC の中だけに保存しました。設定の「バックアップ」で書き出しておくと安心です。'); }
        } else {
          chrome.storage.local.remove(k);
        }
      });
    } catch (e) { /* noop */ }
  }
  function delGlobal(k) {
    try { chrome.storage.sync.remove(k); chrome.storage.local.remove(k); } catch (e) { /* noop */ }
  }
  const pinsNow = () => local[pinKey()] || {};
  const songNow = () => local[songKey()] || {};
  function currentMode() { return (pinsVideo && local[modeKey()]) || globalMode; }
  function applyMode() { const m = currentMode(); barre = m === 'barre'; few = m === 'few'; return m; }

  try {
    chrome.storage.sync.get(null, (all) => {
      enabled = all.enabled ?? true;
      count = all.count ?? 4;
      globalMode = all.mode || (all.barre ? 'barre' : 'open');
      inbar = all.inbar ?? true;
      pickScope = all.pickScope ?? 'always';
      smooth = all.smooth ?? true;
      degColor = all.degColor ?? false;
      simpleT = !!all.simpleT;
      document.documentElement.dataset.ctChordLag = String(all.chordLag ?? 0);
      instrument = all.instrument || 'guitar';
      gtrOrient = ['h', 'hr'].includes(all.gtrOrient) ? all.gtrOrient : 'v';
      pnoOrient = ['v', 'vr'].includes(all.pnoOrient) ? all.pnoOrient : 'h';
      lefty = !!all.lefty;
      ghostA = all.ghostA ?? 17; dotTint = all.dotTint ?? 45;
      layWidth = all.layWidth ?? 0; rowH = all.rowH ?? 92; nameScale = all.nameScale ?? 100; miniScale = all.miniScale ?? 100;
      prefs = {};
      Object.keys(all).forEach((k) => { if (/^vp[a-z]{0,2}:/.test(k)) prefs[k] = all[k]; if (/^my[a-z]?:/.test(k)) myForms[k] = all[k]; });
      applyMode();
      refreshAll();
      // 同期に入りきらず、この PC の中に控えた分も読む
      chrome.storage.local.get(null, (lv) => {
        let any = false;
        Object.keys(lv || {}).forEach((k) => {
          if (/^vp[a-z]{0,2}:/.test(k)) { prefs[k] = lv[k]; any = true; }
          if (/^my[a-z]?:/.test(k)) { myForms[k] = lv[k]; any = true; }
        });
        if (any) refreshAll();
      });
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (ch.enabled) enabled = ch.enabled.newValue;
      if (ch.count) count = ch.count.newValue;
      if (ch.mode) globalMode = ch.mode.newValue || 'open';
      if (ch.inbar) inbar = ch.inbar.newValue;
      if (ch.pickScope) pickScope = ch.pickScope.newValue;
      if (ch.smooth) smooth = ch.smooth.newValue ?? true;
      if (ch.degColor) degColor = !!ch.degColor.newValue;
      if (ch.simpleT) simpleT = !!ch.simpleT.newValue;
      if (ch.chordLag) document.documentElement.dataset.ctChordLag = String(ch.chordLag.newValue ?? 0);
      if (ch.instrument) instrument = ch.instrument.newValue || 'guitar';
      if (ch.gtrOrient) gtrOrient = ['h', 'hr'].includes(ch.gtrOrient.newValue) ? ch.gtrOrient.newValue : 'v';
      if (ch.pnoOrient) pnoOrient = ['v', 'vr'].includes(ch.pnoOrient.newValue) ? ch.pnoOrient.newValue : 'h';
      if (ch.lefty) lefty = !!ch.lefty.newValue;
      ['ghostA', 'dotTint', 'layWidth', 'rowH', 'nameScale', 'miniScale'].forEach((k) => {
        if (ch[k] && area === 'sync') {
          const v = Number(ch[k].newValue);
          if (k === 'ghostA') ghostA = v; else if (k === 'dotTint') dotTint = v;
          else if (k === 'layWidth') layWidth = v; else if (k === 'rowH') rowH = v;
          else if (k === 'miniScale') miniScale = v; else nameScale = v;
        }
      });
      Object.keys(ch).forEach((k) => {
        if (area === 'sync' && /^vp[a-z]{0,2}:/.test(k)) { if (ch[k].newValue) prefs[k] = ch[k].newValue; else delete prefs[k]; }
        if (area === 'sync' && /^my[a-z]?:/.test(k)) { if (ch[k].newValue) myForms[k] = ch[k].newValue; else delete myForms[k]; }
        // この PC の中に控えた分（同期の容量を超えたとき）。消えたときは同期のほうに移った・消したとき
        if (area === 'local' && /^(vp[a-z]{0,2}|my[a-z]?):/.test(k) && ch[k].newValue !== undefined) {
          if (k.startsWith('my')) myForms[k] = ch[k].newValue; else prefs[k] = ch[k].newValue;
        }
        if (area === 'local' && pinsVideo && k.endsWith(':' + pinsVideo)) {
          if (ch[k].newValue === undefined) delete local[k]; else local[k] = ch[k].newValue;
        }
      });
      applyMode();
      if (!enabled) hide();
      refreshAll();
    });
  } catch (e) { /* storage が使えない環境ではデフォルトで動作 */ }

  function loadPins() {
    const vid = videoId();
    if (vid === pinsVideo) return;
    pinsVideo = vid;
    local = {};
    applyMode();
    if (!vid) return;
    const keys = [`pin:${vid}`, `pinf:${vid}`, `pinp:${vid}`, `pinu:${vid}`, `pind:${vid}`, `pinfd:${vid}`, `song:${vid}`, `songf:${vid}`, `songp:${vid}`, `songu:${vid}`, `songd:${vid}`, `songfd:${vid}`, `mode:${vid}`, `capo:${vid}`, `tune:${vid}`, `drop:${vid}`, `ktr:${vid}`];
    try {
      chrome.storage.local.get(keys, (v) => {
        if (pinsVideo !== vid) return;
        local = Object.assign({}, v);
        applyMode();
        refreshAll();
      });
    } catch (e) { /* noop */ }
  }

  // 押さえ方のモードを変える（曲のページでは「この曲」のモードとして覚える）
  function setMode(m) {
    try {
      if (pinsVideo) {
        local[modeKey()] = m;
        chrome.storage.local.set({ [modeKey()]: m });
      } else {
        globalMode = m;
        chrome.storage.sync.set({ mode: m });
      }
    } catch (e) { /* noop */ }
    applyMode();
    refreshAll();
  }

  // カポ・チューニングを変える（曲のページだけ。0 は保存を消す）
  function setLocalNum(key, v) {
    if (!pinsVideo) return;
    try {
      if (v) { local[key] = v; chrome.storage.local.set({ [key]: v }); }
      else { delete local[key]; chrome.storage.local.remove(key); }
    } catch (e) { /* noop */ }
    refreshAll();
  }
  const setCapo = (v) => setLocalNum(capoKey(), Math.max(0, Math.min(CAPO_MAX, v)));
  const setTune = (v) => setLocalNum(tuneKey(), Math.max(TUNE_MIN, Math.min(0, v)));
  const setKtr = (v) => setLocalNum(ktrKey(), Math.max(KTR_MIN, Math.min(KTR_MAX, v)));
  // 調弦の一覧から選んだとき: 'd0'〜'd-3' はドロップ（Drop D / C# / C / B）、数字はふつうの下げ
  function setTuning(val) {
    const drop = /^d/.test(String(val));
    const t = Number(String(val).replace(/^d/, '')) || 0;
    if (pinsVideo) {
      try {
        if (drop) { local[dropKey()] = true; chrome.storage.local.set({ [dropKey()]: true }); }
        else { delete local[dropKey()]; chrome.storage.local.remove(dropKey()); }
      } catch (e) { /* noop */ }
    }
    setTune(t); // ここで描き直す
  }

  // ---------- どの押さえ方を表示するか ----------
  // 優先順位: この箇所で選んだ形 → この曲の形 → いつもの形 → 自動（一番上の候補）
  function resolve(name, occ) {
    const r = resolveFixed(name, occ);
    if (!r || r.source !== 'auto' || !smooth || !occ) return r;
    const p = plan.get(occ);
    if (!p || p.n !== r.chord.name || p.k === vKey(r.chosen)) return r;
    const pool = vGet(r.chord, PLAN_POOL);
    const v = pool && pool.voicings.find((x) => vKey(x) === p.k);
    return v ? Object.assign({}, r, { chosen: v, source: 'smooth' }) : r;
  }

  // 自分で選んだ形（この箇所・この曲・いつも）があればそれ、無ければ一番上の候補
  function resolveFixed(name, occ) {
    const res = vGet(name, count);
    if (!res) return null;
    const n = res.chord.name;
    let chosen = null, source = 'auto';
    const pin = occ && pinsNow()[occ];
    if (pin && pin.n === n) {
      const v = vFrom(res.chord, pin.f);
      if (v) { chosen = v; source = 'spot'; }
    }
    const sp = songNow()[n];
    if (!chosen && sp) {
      const v = vFrom(res.chord, sp);
      if (v) { chosen = v; source = 'song'; }
    }
    if (!chosen && prefs[prefKey(n)]) {
      const v = vFrom(res.chord, prefs[prefKey(n)]);
      if (v) { chosen = v; source = 'always'; }
    }
    if (chosen) {
      // 候補一覧にある同じ形の情報（種類のラベルなど）を引き継ぐ
      const same = res.voicings.find((v) => vKey(v) === vKey(chosen));
      if (same) chosen = same;
    }
    if (!chosen) chosen = res.voicings[0] || null;
    return { chord: res.chord, voicings: res.voicings, chosen, source };
  }

  // ---------- つなぎ: 曲全体で、自動の形を前後のつながりで選ぶ ----------
  // 自分で選んだ形は固定したまま、残りの「自動」の箇所を、
  //   形そのものの押さえやすさ ＋ 手の移動（フレット・ルートの弦） ＋ ベース音の流れ
  // の合計がいちばん小さくなる組み合わせで選ぶ（ビタビ法）。
  const PLAN_POOL = 10;
  let plan = new Map();   // occ → { n: コード名, k: 形 }
  let planSig = '';
  const lowNote = (v) => {
    const T = v.uke ? U.TUNING : v.drop ? G.drop.TUNING : G.TUNING;
    let low = 999;
    v.frets.forEach((f, s) => { if (f >= 0 && T[s] + f < low) low = T[s] + f; });
    return low === 999 ? 0 : low;
  };
  function handPos(v) {
    const fr = v.frets.filter((f) => f > 0);
    if (!fr.length) return 0;
    return v.frets.includes(0) && Math.max(...fr) <= 4 ? 1 : Math.min(...fr); // ローコードは 1フレット付近とみなす
  }
  function moveCost(a, b, ca, cb) {
    if (a.piano || b.piano) return a.piano && b.piano ? P.moveCost(a, b) : 1;
    if (G.fretsKey(a) === G.fretsKey(b)) return 0;
    const d = Math.abs(handPos(a) - handPos(b));
    let c = 0.05 + 0.3 * d + (d > 4 ? 0.15 * (d - 4) : 0) + (a.bassString !== b.bassString ? 0.25 : 0);
    // ベースの流れ: コード譜のベースの動き（Ab→Bb→B→C など）と、実際の一番低い音の動きのずれ
    let ideal = (((cb.bass - ca.bass) % 12) + 12) % 12;
    if (ideal > 6) ideal -= 12;
    const act = lowNote(b) - lowNote(a);
    let m = (((act - ideal) % 12) + 12) % 12;
    m = Math.min(m, 12 - m);
    c += 0.12 * m;
    if (Math.abs(act) > 7) c += 0.05 * (Math.abs(act) - 7);
    return c;
  }
  function buildPlan(items) {
    // items: [{ occ, name }] 曲の中の順番
    const nodes = items.map((it) => {
      const r = resolveFixed(it.name, it.occ);
      if (!r || !r.chosen) return null;
      if (r.source !== 'auto') return { it, ch: r.chord, ns: [{ v: r.chosen, c: 0 }] };
      const pool = vGet(r.chord, PLAN_POOL);
      const vs = (pool && pool.voicings.length ? pool.voicings : [r.chosen]);
      const best = vs[0].score;
      return { it, ch: r.chord, ns: vs.filter((v) => v.score <= best + 4).map((v) => ({ v, c: v.score - best })) };
    });
    const sig = [smooth, count, currentMode(), instrument, dropNow()].concat(nodes.map((nd) => (nd ? nd.it.occ + '=' + nd.ch.name + (nd.ns.length === 1 ? ':' + vKey(nd.ns[0].v) : '') : '-'))).join('|');
    if (sig === planSig) return false;
    planSig = sig;
    const next = new Map();
    if (smooth) {
      const back = [];
      let prev = null, pch = null;
      nodes.forEach((nd) => {
        if (!nd) { back.push(null); prev = null; return; } // 読めないコードでつながりを切る
        const cur = nd.ns.map((n) => {
          if (!prev) return { t: n.c, p: -1, v: n.v };
          let bt = Infinity, bp = -1;
          prev.forEach((q, j) => { const t = q.t + moveCost(q.v, n.v, pch, nd.ch); if (t < bt) { bt = t; bp = j; } });
          return { t: bt + n.c, p: bp, v: n.v };
        });
        back.push(cur);
        prev = cur; pch = nd.ch;
      });
      let k = -1;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const cur = back[i];
        if (!cur) { k = -1; continue; }
        if (k < 0) { let bt = Infinity; cur.forEach((c, j) => { if (c.t < bt) { bt = c.t; k = j; } }); }
        next.set(nodes[i].it.occ, { n: nodes[i].ch.name, k: vKey(cur[k].v) });
        k = cur[k].p;
      }
    }
    plan = next;
    return true;
  }

  function savePick(name, occ, fretsStr, scope) {
    const n = normName(name);
    if (!n) return;
    try {
      if (scope === 'spot' && occ && pinsVideo) {
        const pins = Object.assign({}, pinsNow(), { [occ]: { n, f: fretsStr } });
        local[pinKey()] = pins;
        chrome.storage.local.set({ [pinKey()]: pins });
      } else if (scope === 'song' && pinsVideo) {
        // この曲の同じコードを全部そろえる（この曲で「この箇所だけ」にしていた分も解除）
        const song = Object.assign({}, songNow(), { [n]: fretsStr });
        const pins = {};
        const cur = pinsNow();
        Object.keys(cur).forEach((k) => { if (cur[k].n !== n) pins[k] = cur[k]; });
        local[songKey()] = song;
        local[pinKey()] = pins;
        chrome.storage.local.set({ [songKey()]: song, [pinKey()]: pins });
      } else {
        prefs[prefKey(n)] = fretsStr;
        putGlobal(prefKey(n), fretsStr);
      }
    } catch (e) { /* noop */ }
    refreshAll();
  }

  function clearPick(name, occ, source) {
    const n = normName(name);
    try {
      if (source === 'spot' && occ && pinsNow()[occ]) {
        const pins = Object.assign({}, pinsNow());
        delete pins[occ];
        local[pinKey()] = pins;
        chrome.storage.local.set({ [pinKey()]: pins });
      } else if (source === 'song' && n && songNow()[n]) {
        const song = Object.assign({}, songNow());
        delete song[n];
        local[songKey()] = song;
        chrome.storage.local.set({ [songKey()]: song });
      } else if (n && prefs[prefKey(n)]) {
        delete prefs[prefKey(n)];
        delGlobal(prefKey(n));
      }
    } catch (e) { /* noop */ }
    refreshAll();
  }

  // ---------- ツールチップ（Shadow DOMでサイトのCSSから隔離） ----------
  const CSS = `
    :host { all: initial; }
    .tip {
      position: fixed; left: 0; top: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif;
      background: #ffffff; color: #1b1d22;
      border: 1px solid #e3e5ea; border-radius: 12px;
      box-shadow: 0 10px 30px rgba(15, 18, 25, .18), 0 2px 6px rgba(15, 18, 25, .08);
      padding: 10px 12px 8px; pointer-events: auto;
      opacity: 0; transform: translateY(4px);
      transition: opacity .12s ease, transform .12s ease;
      max-width: calc(100vw - 16px);
    }
    .tip.show { opacity: 1; transform: translateY(0); }
    .tip[hidden] { display: none; }
    .head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
    .name { font-size: 18px; font-weight: 700; letter-spacing: .01em; }
    .real { font-size: 11px; color: #6a707c; white-space: nowrap; }
    .tones { display: flex; gap: 4px; flex-wrap: wrap; }
    .tone { font-size: 11px; line-height: 1; padding: 3px 5px; border-radius: 5px; background: #f1f2f5; color: #4a4f5a; white-space: nowrap; }
    .tone b { font-weight: 700; color: #1b1d22; }
    .tone.root { background: #fde7e4; color: #b4321f; }
    .tone.root b { color: #b4321f; }
    .tone.opt { opacity: .6; }
    .tone.deg { background: color-mix(in srgb, var(--dc) 15%, #fff); color: color-mix(in srgb, var(--dc) 75%, #000); }
    .tone.deg b { color: color-mix(in srgb, var(--dc) 80%, #000); }
    .bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 2px 0 6px; font-size: 11.5px; color: #6a707c; }
    .seg { display: flex; background: #f1f2f5; border-radius: 999px; padding: 2px; }
    .seg button { all: unset; cursor: pointer; padding: 3px 9px; border-radius: 999px; color: #4a4f5a; font-size: 11.5px; }
    .seg button.on { background: #d23b24; color: #fff; }
    .seg button:disabled { opacity: .4; cursor: default; }
    .src { margin-left: auto; white-space: nowrap; }
    .reset { all: unset; cursor: pointer; color: #d23b24; text-decoration: underline; font-size: 11.5px; }
    .grid { display: flex; gap: 4px; }
    .card { all: unset; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; padding: 3px 3px 2px; border: 1.5px solid transparent; border-radius: 9px; cursor: pointer; position: relative; }
    .card:hover { background: #f6f7f9; border-color: #e3e5ea; }
    .card.sel { border-color: #d23b24; background: #fff6f4; }
    .card.sel::after { content: "表示中"; position: absolute; top: 2px; right: 3px; font-size: 9.5px; font-weight: 700; color: #fff; background: #d23b24; border-radius: 4px; padding: 1px 4px; }
    .card:focus-visible { outline: 2px solid #d23b24; outline-offset: 1px; }
    .card svg { display: block; }
    .cap { font-size: 10.5px; color: #6a707c; margin-top: 1px; white-space: nowrap; text-align: center; }
    .cap .std { color: #b4321f; font-weight: 700; }
    .cap .omit { display: block; color: #9aa0ab; font-size: 9.5px; }
    .hint { font-size: 10.5px; color: #9aa0ab; margin-top: 4px; }
    .toast { position: fixed; left: 50%; bottom: 84px; transform: translateX(-50%); max-width: min(520px, calc(100vw - 32px)); box-sizing: border-box; padding: 10px 14px; border-radius: 10px; background: #1b1d22; color: #fff; font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.25); pointer-events: auto; cursor: pointer; }
    .toast[hidden] { display: none; }
    /* 自分の形（★）・エディタ */
    .card .star { position: absolute; top: 3px; left: 5px; color: #d23b24; font-size: 12px; line-height: 1; transition: opacity .1s; }
    .card .tools { position: absolute; top: 2px; left: 2px; display: flex; gap: 2px; opacity: 0; transition: opacity .1s; }
    .card:hover .tools, .card:focus-visible .tools { opacity: 1; }
    .card:hover .star { opacity: 0; }
    .tools span { width: 20px; height: 20px; border-radius: 6px; display: flex; align-items: center; justify-content: center; background: #fff; border: 1px solid #e3e5ea; color: #4a4f5a; }
    .tools span:hover { color: #d23b24; border-color: #d23b24; }
    .card.add { justify-content: center; min-width: 64px; border: 1.5px dashed #cfd3da; color: #a3a8b2; }
    .card.add:hover { color: #d23b24; border-color: #d23b24; background: #fff6f4; }
    .ed { display: flex; flex-direction: column; gap: 6px; }
    .edrow { display: flex; align-items: center; gap: 6px; }
    .edpos { display: flex; flex-direction: column; gap: 4px; }
    .board { display: block; touch-action: none; cursor: pointer; user-select: none; -webkit-user-select: none; }
    .edfoot { display: flex; align-items: center; gap: 6px; }
    .edfoot .tones { flex: 1; }
    .ib { all: unset; box-sizing: border-box; width: 28px; height: 28px; border-radius: 8px; border: 1px solid #e3e5ea; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: #4a4f5a; flex: none; }
    .ib:hover { background: #f1f2f5; }
    .ib.ok { background: #d23b24; border-color: #d23b24; color: #fff; }
    .ib.ok:hover { background: #b4321f; }
    .ib.shake { animation: ctshake .3s; }
    @keyframes ctshake { 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
    .tone.miss { background: #fff4d6; color: #8a5a00; }
    .tone.miss b { color: #8a5a00; }
    .tone.out { background: transparent; box-shadow: inset 0 0 0 1px #e0a000; color: #8a5a00; }
    .tone.out b { color: #8a5a00; }
    .none { font-size: 12px; color: #6a707c; padding: 6px 0; }
    @media (prefers-color-scheme: dark) {
      .tip { background: #1f2229; color: #e9ebef; border-color: #343844; box-shadow: 0 10px 30px rgba(0,0,0,.5); }
      .tone, .seg { background: #2c3039; color: #b9bec8; }
      .tone b { color: #fff; }
      .tone.root { background: #4a2420; color: #ff9d8c; }
      .tone.root b { color: #ff9d8c; }
      .tone.deg { background: color-mix(in srgb, var(--dc) 22%, #1f2229); color: color-mix(in srgb, var(--dc) 70%, #fff); }
      .tone.deg b { color: color-mix(in srgb, var(--dc) 75%, #fff); }
      .seg button { color: #b9bec8; }
      .card:hover { background: #2a2e36; border-color: #343844; }
      .card.sel { background: #3a2422; }
      .cap, .bar { color: #9aa0ab; }
      .cap .std, .reset { color: #ff9d8c; }
      .tools span, .ib { background: #2c3039; border-color: #343844; color: #b9bec8; }
      .ib:hover { background: #343844; }
      .ib.ok { background: #d23b24; border-color: #d23b24; color: #fff; }
      .card.add { border-color: #454a56; color: #6b7180; }
      .card.add:hover { background: #3a2422; }
      .tone.miss { background: #3d3216; color: #f2c75c; }
      .tone.miss b, .tone.out b { color: #f2c75c; }
      .tone.out { color: #f2c75c; }
    }
  `;

  const host = document.createElement('div');
  host.setAttribute('data-ct-guitar', '');
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${CSS}</style><div class="tip" hidden></div><div class="toast" role="status" hidden></div>`;
  const tip = shadow.querySelector('.tip');
  const toastEl = shadow.querySelector('.toast');
  let toastTimer = 0;
  function toast(text) {
    ensureHost();
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 8000);
  }
  toastEl.addEventListener('click', () => { toastEl.hidden = true; });

  function ensureHost() {
    if (!host.isConnected) (document.body || document.documentElement).appendChild(host);
  }

  // ---------- コードダイアグラム(SVG) ----------
  const DARK = matchMedia('(prefers-color-scheme: dark)').matches;
  // ---------- 度数の色分け（試験中） ----------
  // R は今までの赤。押さえている点は黒に少しだけその度数の色を混ぜ、薄い点で「ほかの場所の構成音」を出す
  const DEG_COL = { R: DARK ? '#ff7a63' : '#d23b24', 3: '#e0a000', 5: '#2f7de1', 7: '#13a074', 6: '#8b5cf6', 9: '#d6409f', 11: '#0aa3c2', 13: '#b7791f' };
  function degOf(label) {
    if (label === 'R') return 'R';
    const n = label.replace(/[♭#mM]/g, '');
    return n === '4' ? '11' : n === '2' ? '9' : (DEG_COL[n] ? n : null);
  }
  function pcDegMap(chord) {
    const m = {};
    chord.tones.forEach((t) => { const d = degOf(t.label); if (d) m[t.pc] = d; });
    return m;
  }
  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  // 押さえている点の色（R は赤、ほかは黒っぽい色を度数の色に少し寄せる）
  function dotColor(pc, chord, ink, rootCol, dm) {
    if (pc === chord.root) return rootCol;
    if (!degColor || !dm[pc]) return ink;
    return mixHex(ink, DEG_COL[dm[pc]], Math.min(1, dotTint / 100 + (DARK ? 0.1 : 0)));
  }

  // ---------- 図の向き ----------
  // 図はいつも「縦」（ギター: ヘッドが上・6弦が左／ピアノ: 低い音が左の横長）で描き、
  // 左利きなら左右反転、向きに合わせて -90°（左回転）か 90°（右回転）回す。
  // 文字は回さず、回したあとの位置に置き直す（O.text）。
  const ORI = {
    gtr: () => ({ rot: gtrOrient === 'h' ? -90 : gtrOrient === 'hr' ? 90 : 0, mirror: lefty }),
    pno: () => ({ rot: pnoOrient === 'v' ? -90 : pnoOrient === 'vr' ? 90 : 0, mirror: false }),
  };
  const r1 = (n) => Math.round(n * 10) / 10;
  // W, H: 縦で描いたときの大きさ。rw, rh: 回したときの画面の大きさ（省略時は H × W）
  function orient(o, W, H, rw, rh) {
    const RW = rw || H, RH = rh || W;
    const pt = (x, y) => {
      const m = o.mirror ? W - x : x;
      return o.rot === -90 ? [y, W - m] : o.rot === 90 ? [RW - y, m] : [m, y];
    };
    const dir = (dx, dy) => {
      if (o.mirror) dx = -dx;
      return o.rot === -90 ? [dy, -dx] : o.rot === 90 ? [-dy, dx] : [dx, dy];
    };
    // (x, y) の点から (dx, dy) の向き（外側）へ文字を置く。dx = dy = 0 は点の真ん中
    const text = (x, y, dx, dy, fs, attrs, content) => {
      const [X, Y] = pt(x, y);
      const [ux, uy] = dir(dx, dy);
      const anchor = ux < -0.5 ? 'end' : ux > 0.5 ? 'start' : 'middle';
      const by = uy > 0.5 ? Y + fs * 0.85 : uy < -0.5 ? Y : Y + fs * 0.36;
      return `<text x="${r1(X)}" y="${r1(by)}" font-size="${fs}" text-anchor="${anchor}" ${attrs}>${content}</text>`;
    };
    const wrap = (shapes, texts, attrs = '') => {
      let g = shapes;
      if (o.mirror) g = `<g transform="translate(${W} 0) scale(-1 1)">${g}</g>`;
      if (o.rot === -90) g = `<g transform="translate(0 ${W}) rotate(-90)">${g}</g>`;
      else if (o.rot === 90) g = `<g transform="translate(${RW} 0) rotate(90)">${g}</g>`;
      const [w, h] = o.rot ? [RW, RH] : [W, H];
      return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"${attrs}>${g}${texts}</svg>`;
    };
    return { pt, text, wrap, rot: o.rot, mirror: o.mirror };
  }

  function diagramSVG(v, chord) {
    if (v.piano) return pianoSVG(v, chord, false);
    const W = 92, H = 132;
    // 弦の数（ギター 6 / ウクレレ 4）。図の真ん中にそろえる
    const T = v.uke ? U.TUNING : v.drop ? G.drop.TUNING : G.TUNING, N = T.length;
    const sp = N === 6 ? 12.4 : 15, left = 22 + (5 * 12.4 - (N - 1) * sp) / 2, top = 26, rowH = 18, rows = 5;
    const fretted = v.frets.filter((f) => f > 0);
    const maxF = fretted.length ? Math.max(...fretted) : 0;
    const minF = fretted.length ? Math.min(...fretted) : 0;
    const start = maxF <= rows ? 1 : minF;
    const ink = DARK ? '#e9ebef' : '#1b1d22';
    const line = DARK ? '#6b7180' : '#9aa0ab';
    const rootCol = DARK ? '#ff7a63' : '#d23b24';
    const sx = (s) => left + s * sp;
    const fy = (f) => top + (f - start + 0.5) * rowH;
    const names = (v.uke ? U : v.drop ? G.drop : G).noteNamesOf(v, chord);
    const dm = pcDegMap(chord);
    let o = '', t = '';
    for (let r = 0; r <= rows; r++) {
      const y = top + r * rowH;
      const w = r === 0 && start === 1 ? 3.2 : 1;
      o += `<line x1="${sx(0)}" y1="${y}" x2="${sx(N - 1)}" y2="${y}" stroke="${r === 0 && start === 1 ? ink : line}" stroke-width="${w}" stroke-linecap="round"/>`;
    }
    for (let s = 0; s < N; s++) {
      o += `<line x1="${sx(s)}" y1="${top}" x2="${sx(s)}" y2="${top + rows * rowH}" stroke="${line}" stroke-width="${1 + (N - 1 - s) * 0.12}"/>`;
    }
    // 一番低いフレットで押さえている段に、そのフレット番号（ローポジションでも出す）
    const O = orient(ORI.gtr(), W, H);
    if (minF > 0) t += O.text(left - 9, fy(minF), -1, 0, 10, `fill="${ink}" font-weight="600"`, minF);
    // 薄い点: この図の範囲で、押さえていないところにある構成音（度数の色）
    if (degColor) {
      for (let s = 0; s < N; s++) {
        for (let f = start; f < start + rows; f++) {
          if (v.frets[s] === f) continue;
          if (v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to && v.frets[s] === f) continue;
          const pc = (T[s] + f) % 12;
          const d = pc === chord.root ? 'R' : dm[pc];
          if (!d) continue;
          o += `<circle cx="${sx(s)}" cy="${fy(f)}" r="4.3" fill="${DEG_COL[d]}" fill-opacity="${Math.min(1, ghostA / 100 + (DARK ? 0.05 : 0))}"/>`;
        }
      }
    }
    if (v.barre && v.barre.to > v.barre.from) {
      const y = fy(v.barre.fret);
      o += `<rect x="${sx(v.barre.from) - 5}" y="${y - 5}" width="${sx(v.barre.to) - sx(v.barre.from) + 10}" height="10" rx="5" fill="${ink}"/>`;
    }
    v.frets.forEach((f, s) => {
      const x = sx(s);
      const pc = f >= 0 ? (T[s] + f) % 12 : -1;
      const isRoot = pc === chord.root;
      const col = f >= 0 ? dotColor(pc, chord, ink, rootCol, dm) : ink;
      if (f < 0) {
        o += `<path d="M${x - 3.5} ${top - 13.5} l7 7 M${x + 3.5} ${top - 13.5} l-7 7" stroke="${line}" stroke-width="1.5" stroke-linecap="round"/>`;
      } else if (f === 0) {
        o += `<circle cx="${x}" cy="${top - 10}" r="3.6" fill="none" stroke="${col}" stroke-width="1.4"/>`;
      } else {
        const inBarre = v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to;
        if (!inBarre || isRoot) o += `<circle cx="${x}" cy="${fy(f)}" r="5.4" fill="${col}"/>`;
        else if (degColor && col !== ink) o += `<circle cx="${x}" cy="${fy(f)}" r="3.4" fill="${col}"/>`; // セーハの上でも度数がわかるように
      }
      if (names[s]) {
        const tc = isRoot ? rootCol : degColor && dm[pc] ? mixHex(line, DEG_COL[dm[pc]], 0.6) : line;
        t += O.text(x, top + rows * rowH + 3.5, 0, 1, 7.6, `fill="${tc}" font-weight="${isRoot ? 700 : 500}"`, names[s]);
      }
    });
    return O.wrap(o, t);
  }

  // 小節の中に出す小さい図（文字は開始フレットだけ）
  function miniSVG(v, chord) {
    if (v.piano) return pianoSVG(v, chord, true);
    const W = 52, H = 58;
    const T = v.uke ? U.TUNING : v.drop ? G.drop.TUNING : G.TUNING, N = T.length;
    const sp = N === 6 ? 6.8 : 8.5, left = 15 + (5 * 6.8 - (N - 1) * sp) / 2, top = 9, rowH = 9.4, rows = 5;
    const fretted = v.frets.filter((f) => f > 0);
    const maxF = fretted.length ? Math.max(...fretted) : 0;
    const minF = fretted.length ? Math.min(...fretted) : 0;
    const start = maxF <= rows ? 1 : minF;
    const ink = DARK ? '#e9ebef' : '#1b1d22';
    const line = DARK ? '#6b7180' : '#a3a8b2';
    const rootCol = DARK ? '#ff7a63' : '#d23b24';
    const sx = (s) => left + s * sp;
    const fy = (f) => top + (f - start + 0.5) * rowH;
    let o = '', t = '';
    for (let r = 0; r <= rows; r++) {
      const y = top + r * rowH;
      const nut = r === 0 && start === 1;
      o += `<line x1="${sx(0)}" y1="${y}" x2="${sx(N - 1)}" y2="${y}" stroke="${nut ? ink : line}" stroke-width="${nut ? 2 : 0.7}"/>`;
    }
    for (let s = 0; s < N; s++) o += `<line x1="${sx(s)}" y1="${top}" x2="${sx(s)}" y2="${top + rows * rowH}" stroke="${line}" stroke-width="0.7"/>`;
    const O = orient(ORI.gtr(), W, H);
    if (minF > 0) t += O.text(left - 5, fy(minF), -1, 0, 7.5, `fill="${ink}" font-weight="700" font-family="sans-serif"`, minF); // 一番低い押さえ位置のフレット番号
    if (v.barre && v.barre.to > v.barre.from) {
      const y = fy(v.barre.fret);
      o += `<rect x="${sx(v.barre.from) - 3}" y="${y - 3}" width="${sx(v.barre.to) - sx(v.barre.from) + 6}" height="6" rx="3" fill="${ink}"/>`;
    }
    const dm = pcDegMap(chord);
    v.frets.forEach((f, s) => {
      const x = sx(s);
      const pc = f >= 0 ? (T[s] + f) % 12 : -1;
      const isRoot = pc === chord.root;
      const col = f >= 0 ? dotColor(pc, chord, ink, rootCol, dm) : ink;
      if (f < 0) o += `<path d="M${x - 2} ${top - 7} l4 4 M${x + 2} ${top - 7} l-4 4" stroke="${line}" stroke-width="1" stroke-linecap="round"/>`;
      else if (f === 0) o += `<circle cx="${x}" cy="${top - 5}" r="2.1" fill="none" stroke="${col}" stroke-width="0.9"/>`;
      else {
        const inBarre = v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to;
        if (!inBarre || isRoot) o += `<circle cx="${x}" cy="${fy(f)}" r="3.1" fill="${col}"/>`;
        else if (degColor && col !== ink) o += `<circle cx="${x}" cy="${fy(f)}" r="2" fill="${col}"/>`;
      }
    });
    return O.wrap(o, t, ' aria-hidden="true"');
  }

  // ---------- ピアノの鍵盤の図 ----------
  // 一覧（mini=false）: 左手（輪の印）と右手を1本の鍵盤に。音名を下に。
  // 小節の中（mini=true）: 右手の和音だけを鍵盤に出し、左手（ベース）は下に音名で。
  const BLACK = new Set([1, 3, 6, 8, 10]);
  function pianoSVG(v, chord, mini) {
    const dm = pcDegMap(chord);
    const ink = DARK ? '#e9ebef' : '#1b1d22';
    const line = DARK ? '#6b7180' : '#9aa0ab';
    const rootCol = DARK ? '#ff7a63' : '#d23b24';
    const whiteFill = DARK ? '#d7dae0' : '#ffffff';
    const blackFill = DARK ? '#15171c' : '#2a2d34';
    const notes = mini ? v.rh.slice() : [v.lh].concat(v.rh);
    let lo = Math.min(...notes), hi = Math.max(...notes);
    while (BLACK.has(lo % 12) || (lo % 12 !== 0 && lo % 12 !== 5)) lo--;
    while (BLACK.has(hi % 12) || (hi % 12 !== 4 && hi % 12 !== 11)) hi++;
    const whites = [];
    for (let n = lo; n <= hi; n++) if (!BLACK.has(n % 12)) whites.push(n);
    // 小節の中は、どのコードも同じ幅（白鍵10本）の鍵盤にそろえる（右手の和音が真ん中に来るように左右に広げる）
    let addHi = true;
    while (mini && whites.length < 10) {
      if (addHi) { do { hi++; } while (BLACK.has(hi % 12)); whites.push(hi); }
      else { do { lo--; } while (BLACK.has(lo % 12)); whites.unshift(lo); }
      addHi = !addHi;
    }
    const ww = mini ? 5.2 : whites.length > 20 ? 7 : 8;
    const wh = mini ? 30 : 50;
    const bw = ww * 0.62, bh = wh * 0.62;
    const pad = 1, top = mini ? 1 : 6;
    const W = whites.length * ww + pad * 2;
    const H = top + wh + (mini ? 11 : 23);
    const xOf = (n) => {
      if (!BLACK.has(n % 12)) return pad + whites.indexOf(n) * ww + ww / 2;
      return pad + (whites.indexOf(n - 1) + 1) * ww;
    };
    // 押さえる鍵の色: ルートは赤、ほかは度数の色（色分けオフのときは青みのグレー）
    const pressed = new Map();
    v.rh.forEach((n) => pressed.set(n, 'R'));
    if (!mini) pressed.set(v.lh, 'L');
    const keyCol = (n) => {
      const pc = n % 12;
      if (pc === chord.root) return rootCol;
      if (degColor && dm[pc]) return mixHex(DEG_COL[dm[pc]], DARK ? '#ffffff' : '#000000', Math.max(0, 0.25 - dotTint / 400));
      return DARK ? '#6aa3f0' : '#3f7fd6'; // 色分けオフ: 黒鍵と見分けやすい青
    };
    let o = '', t = '';
    whites.forEach((n, i) => {
      const fill = pressed.has(n) ? keyCol(n) : whiteFill;
      o += `<rect x="${pad + i * ww}" y="${top}" width="${ww}" height="${wh}" rx="${mini ? 1 : 1.5}" fill="${fill}" stroke="${line}" stroke-width="${mini ? 0.6 : 0.8}"/>`;
    });
    for (let n = lo; n <= hi; n++) {
      if (!BLACK.has(n % 12)) continue;
      const on = pressed.has(n);
      o += `<rect x="${xOf(n) - bw / 2}" y="${top}" width="${bw}" height="${bh}" rx="1" fill="${on ? keyCol(n) : blackFill}"${on ? ` stroke="${blackFill}" stroke-width="0.8"` : ''}/>`;
    }
    // 真ん中のド（C4）の目印
    if (!mini && whites.includes(60) && !pressed.has(60)) o += `<circle cx="${xOf(60)}" cy="${top + wh - 3.5}" r="1.1" fill="${line}"/>`;
    // 左手の鍵には「左」の字
    const PO = ORI.pno();
    // 縦向き: 一覧は鍵盤の横に音名（2列ぶん）、小節の中は鍵盤の下に左手の音名
    const O = orient(PO, W, H, mini ? top + wh + 1 : top + wh + 32, mini ? W + 12 : W);
    const rot = PO.rot;
    if (!mini) {
      const black = BLACK.has(v.lh % 12);
      const fs = black ? 5.5 : 6.5;
      t += O.text(xOf(v.lh), black ? top + bh - 2 : top + wh - 2.5, 0, -1, fs, 'fill="#ffffff" font-weight="700"', '左');
    }
    const nameCol = (pc) => (pc === chord.root ? rootCol : degColor && dm[pc] ? mixHex(line, DEG_COL[dm[pc]], 0.6) : line);
    if (mini) {
      // 左手のベース音
      const pc = v.lh % 12;
      const lbl = `左 <tspan fill="${pc === chord.root ? rootCol : ink}" font-weight="700">${esc(chord.names[pc])}</tspan>`;
      t += rot
        ? `<text x="1" y="${W + 9}" font-size="8" font-family="sans-serif" fill="${line}">${lbl}</text>`
        : `<text x="${pad}" y="${top + wh + 9}" font-size="8" font-family="sans-serif" fill="${line}">${lbl}</text>`; // 縦向きでは鍵盤の下
    } else {
      let lastX = -99, row = 0;
      notes.forEach((n, i) => {
        const pc = n % 12;
        const x = xOf(n);
        row = x - lastX < 10 ? 1 - row : 0; // となり合う音は上下にずらして重ならないように
        lastX = x;
        const fw = pc === chord.root || i === 0 ? 700 : 500;
        t += O.text(x, top + wh + 3.5 + row * (rot ? 14 : 8), 0, 1, 7.4, `fill="${nameCol(pc)}" font-weight="${fw}"`, esc(chord.names[pc]));
      });
    }
    return O.wrap(o, t, mini ? ' aria-hidden="true"' : '');
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function caption(v) {
    if (v.piano) return `<span class="std">${esc(v.label)}</span><span class="omit">左手 ${esc(v.bassName)}</span>`;
    let pos;
    const opens = v.frets.some((f) => f === 0);
    if (v.maxFret <= 4 && opens) pos = 'ローコード';
    else if (v.barre && v.barre.to - v.barre.from >= 3) pos = `${v.barre.fret}フレット セーハ`;
    else pos = `${v.minFret}フレット〜`;
    if (v.kind) {
      // 少ない音モード: 種類と、一番低い音がベースと違うときはその音
      let t = `<span class="std">${esc(v.label)}</span>`;
      const sub = [];
      if (v.bassName) sub.push(`低音 ${esc(v.bassName)}`);
      if (v.omitted && v.omitted.length) sub.push(`${v.omitted.join('・')} 省略`);
      return t + (sub.length ? `<span class="omit">${sub.join(' · ')}</span>` : `<span class="omit">${pos}</span>`);
    }
    let s = (v.mine ? '<span class="std">自分の形</span> ' : v.standard ? '<span class="std">定番</span> ' : '') + pos;
    const sub = [];
    if (v.omitted && v.omitted.length) sub.push(`${v.omitted.join('・')} 省略`);
    if (v.outside && v.outside.length) sub.push(`${v.outside.map((p) => NOTE_NAMES[p]).join('・')} 追加`);
    if (sub.length) s += `<span class="omit">${sub.join(' · ')}</span>`;
    return s;
  }

  const SOURCE_LABEL = { spot: 'この箇所で選んだ形', song: 'この曲で選んだ形', always: 'いつもの形', auto: '自動で選んだ形', smooth: '前後のつながりで選んだ形' };

  let current = null; // いまツールチップに出しているもの { name, occ, el }

  function render() {
    const r = resolve(current.name, current.occ);
    if (!r) return false;
    const { chord, chosen, source } = r;
    let list = r.voicings.slice();
    // 自分の形（★）を先頭に
    const mineKeys = isPiano() ? [] : myList(chord.name);
    if (mineKeys.length) {
      const mine = mineKeys.map((k) => { const v = vFrom(chord, k); if (v) v.mine = true; return v; }).filter(Boolean);
      const mk = new Set(mine.map(vKey));
      list = mine.concat(list.filter((v) => !mk.has(vKey(v))));
    }
    const chosenKey = chosen ? vKey(chosen) : null;
    if (chosen && !list.some((v) => vKey(v) === chosenKey)) list = [chosen].concat(list); // 候補外の形を選んでいたら先頭に
    const tones = chord.tones
      .map((t) => {
        const d = degColor && t.label !== 'R' ? degOf(t.label) : null;
        const st = d ? ` style="--dc:${DEG_COL[d]}"` : '';
        return `<span class="tone${t.label === 'R' ? ' root' : ''}${d ? ' deg' : ''}${t.essential ? '' : ' opt'}"${st}><b>${t.name}</b> ${t.label}</span>`;
      })
      .join('');
    const bass = chord.slash ? `<span class="tone">ベース <b>${chord.names[chord.bass]}</b></span>` : '';
    const spotOk = !!current.occ;
    const songOk = !!pinsVideo;
    let scope = pickScope;
    if (scope === 'spot' && !spotOk) scope = songOk ? 'song' : 'always';
    if (scope === 'song' && !songOk) scope = 'always';
    current.scope = scope;
    const bar = `<div class="bar"><span>変更</span>
      <div class="seg" role="group" aria-label="選んだ形を使う範囲">
        <button type="button" data-scope="spot" class="${scope === 'spot' ? 'on' : ''}" ${spotOk ? '' : 'disabled title="小節の中のコードで選べます"'}>ここだけ</button>
        <button type="button" data-scope="song" class="${scope === 'song' ? 'on' : ''}" ${songOk ? '' : 'disabled title="曲のページで選べます"'}>この曲全体</button>
        <button type="button" data-scope="always" class="${scope === 'always' ? 'on' : ''}">いつも（全曲）</button>
      </div>
      <span class="src">${SOURCE_LABEL[source]}${source !== 'auto' && source !== 'smooth' ? ' · <button type="button" class="reset">自動に戻す</button>' : ''}</span></div>`;
    let body;
    const canEdit = !isPiano();
    const mineSet = new Set(mineKeys);
    if (current.edit) {
      body = editorHTML(chord);
    } else if (list.length || canEdit) {
      body = '<div class="grid">' + list.map((v) => {
        const k = vKey(v);
        const my = mineSet.has(k);
        const tools = canEdit
          ? `<span class="tools"><span data-edit="${k}" role="button" aria-label="この形をもとに作る" title="この形をもとに作る">${ICON.pen}</span>${my ? `<span data-del="${k}" role="button" aria-label="自分の形から外す" title="自分の形から外す">${ICON.trash}</span>` : ''}</span>`
          : '';
        return `<button type="button" class="card${k === chosenKey ? ' sel' : ''}" data-frets="${k}" title="クリックでこの形を表示">${my ? '<span class="star" aria-label="自分の形">★</span>' : ''}${tools}${diagramSVG(v, chord)}<div class="cap">${caption(v)}</div></button>`;
      }).join('') + (canEdit ? `<button type="button" class="card add" data-new="1" aria-label="押さえ方を作る" title="押さえ方を作る">${ICON.plus}</button>` : '') + '</div>';
    } else {
      body = '<div class="none">押さえ方が見つかりませんでした</div>';
    }
    const why = [shiftNow() ? capoLabel() : '', simpOn() && G.simplifyName(G.transposeName(current.real || '', shiftNow())) !== G.transposeName(current.real || '', shiftNow()) ? 'テンション省略' : ''].filter(Boolean).join('・');
    const real = current.real && why && normName(current.real) !== chord.name
      ? `<span class="real">${shiftNow() ? '実音' : '元'} ${esc(current.real)} · ${esc(why)}</span>` : '';
    tip.innerHTML = `<div class="head"><span class="name">${esc(chord.input)}</span>${real}<span class="tones">${tones}${bass}</span></div>${bar}${body}`;
    return true;
  }

  tip.addEventListener('click', (e) => {
    if (!current) return;
    if (current.edit) {
      const b = e.target.closest('[data-ed], [data-pos]');
      if (!b) { const sc = e.target.closest('[data-scope]'); if (!sc) return; }
      else {
        if (b.dataset.pos) { shiftBase(Number(b.dataset.pos)); return; }
        if (b.dataset.ed === 'cancel') { endEdit(); return; }
        if (b.dataset.ed === 'ok') { saveEdit(b); return; }
        return;
      }
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) { startEdit(ed.dataset.edit); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const r = resolve(current.name, current.occ);
      if (r) saveMy(r.chord.name, myList(r.chord.name).filter((k) => k !== del.dataset.del));
      render();
      return;
    }
    if (e.target.closest('[data-new]')) { startEdit(null); return; }
    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn && !scopeBtn.disabled) {
      pickScope = scopeBtn.dataset.scope;
      try { chrome.storage.sync.set({ pickScope }); } catch (err) { /* noop */ }
      render();
      return;
    }
    if (e.target.closest('.reset')) {
      const r = resolve(current.name, current.occ);
      if (r) clearPick(current.name, current.occ, r.source);
      render();
      return;
    }
    const card = e.target.closest('.card');
    if (card && !current.edit) {
      savePick(current.name, current.occ, card.dataset.frets, current.scope || 'always');
      render();
    }
  });

  // ---------- 押さえ方エディタ ----------
  // 指板のマス: 点を置く・動かす／置いた点をもう一度: 外す／上の ○×: 開放 ⇄ 弾かない
  // ▲▼・ホイール: ポジション移動／同じフレットを横になぞる: セーハ
  const ICON = {
    pen: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M10.6 2.6l2.8 2.8L6 12.8 2.6 13.4l.6-3.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    trash: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 16 16" width="22" height="22" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    up: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    left: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 4l-4 4 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    right: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    ok: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.2 8.4l3 3 6.6-6.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const ED_ROWS = 5, ED_MAXBASE = 15;
  const editing = () => !!(current && current.edit);
  const fitBase = (fr) => {
    const p = fr.filter((f) => f > 0);
    if (!p.length) return 1;
    return Math.max(...p) <= ED_ROWS ? 1 : Math.min(Math.min(...p), ED_MAXBASE);
  };
  const keyOfFrets = (fr) => fr.map((f) => (f < 0 ? 'x' : f)).join(',');

  function startEdit(fromKey) {
    const r = resolve(current.name, current.occ);
    if (!r) return;
    const fr = fromKey ? fromKey.split(',').map((x) => (x === 'x' ? -1 : parseInt(x, 10))) : new Array(NS()).fill(-1);
    current.edit = { frets: fr, base: fitBase(fr), from: fromKey, wasMine: !!fromKey && myList(r.chord.name).includes(fromKey) };
    cancelHide(); cancelSwitch();
    render();
    keepTipOnScreen();
  }
  function endEdit() {
    if (!current) return;
    current.edit = null;
    render();
    keepTipOnScreen();
  }
  function saveEdit(btn) {
    const ed = current.edit;
    if (!ed.frets.some((f) => f >= 0)) { btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake'); return; }
    const r = resolve(current.name, current.occ);
    if (!r) return;
    const n = r.chord.name;
    const key = keyOfFrets(ed.frets);
    // 自動の候補にない形なら「自分の形」に足す（★）。★を直したときは元の★と入れ替える
    const pool = vGet(r.chord, PLAN_POOL);
    const generated = new Set(pool ? pool.voicings.map(vKey) : []);
    let mine = myList(n).slice();
    if (ed.wasMine && ed.from !== key) mine = mine.filter((k) => k !== ed.from);
    if (!generated.has(key) && !mine.includes(key)) mine.unshift(key);
    saveMy(n, mine);
    current.edit = null;
    savePick(current.name, current.occ, key, current.scope || 'always'); // ここで一覧も描き直す
    render();
    keepTipOnScreen();
  }
  function shiftBase(d) {
    const ed = current.edit;
    const b = Math.max(1, Math.min(ED_MAXBASE, ed.base + d));
    if (b === ed.base) return;
    ed.base = b;
    paintEditor();
  }
  function keepTipOnScreen() {
    if (tip.hidden) return;
    const r = tip.getBoundingClientRect(), m = 8;
    const x = Math.max(m, Math.min(r.left, innerWidth - m - r.width));
    const y = Math.max(m, Math.min(r.top, innerHeight - m - r.height));
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
  }

  function editorTones(chord) {
    const fr = current.edit.frets;
    const pcs = new Set(fr.map((f, s) => (f >= 0 ? (FX().TUNING[s] + f) % 12 : -1)).filter((p) => p >= 0));
    const allowed = new Set(chord.tones.map((t) => t.pc).concat([chord.bass]));
    const warn = '<svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true" style="vertical-align:-1px"><path d="M8 2.5l6 11H2z M8 6.5v3.5 M8 11.8v.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg> ';
    let h = chord.tones.map((t) => {
      const has = pcs.has(t.pc);
      const miss = !has && t.essential;
      return `<span class="tone${t.label === 'R' ? ' root' : ''}${miss ? ' miss' : ''}${!has && !miss ? ' opt' : ''}">${miss ? warn : ''}<b>${chord.names[t.pc]}</b> ${t.label}</span>`;
    }).join('');
    [...pcs].filter((p) => !allowed.has(p)).forEach((p) => { h += `<span class="tone out">${warn}<b>${NOTE_NAMES[p]}</b></span>`; });
    return h;
  }

  function editBoardSVG(chord) {
    const { frets, base } = current.edit;
    const N = NS();
    const W = 190, H = 224, sp = N === 6 ? 26 : 32, left = 38 + (5 * 26 - (N - 1) * sp) / 2, top = 46, rowH = 34, rows = ED_ROWS;
    const ink = DARK ? '#e9ebef' : '#1b1d22';
    const line = DARK ? '#6b7180' : '#9aa0ab';
    const faint = DARK ? '#4a4f5a' : '#c9cdd5';
    const warnCol = DARK ? '#f2c75c' : '#d08b00';
    const rootCol = DARK ? '#ff7a63' : '#d23b24';
    const paper = DARK ? '#1f2229' : '#ffffff';
    const sx = (s) => left + s * sp;
    const fy = (f) => top + (f - base + 0.5) * rowH;
    const dm = pcDegMap(chord);
    const allowed = new Set(chord.tones.map((t) => t.pc).concat([chord.bass]));
    const ghostOp = Math.max(0.22, Math.min(1, ghostA / 100 + 0.08 + (DARK ? 0.05 : 0)));
    const nameOfPc = (pc) => (allowed.has(pc) && chord.names[pc]) || NOTE_NAMES[pc];
    const v = FX().voicingFromFrets(chord, keyOfFrets(frets), { free: true });
    const O = orient(ORI.gtr(), W, H);
    let o = '', t = '';
    // 点の中の音名
    const dotText = (x, f, fs, attrs, txt) => O.text(x, fy(f), 0, 0, fs, attrs, txt);
    // フレット番号（今いる位置は濃く）
    for (let r = 0; r < rows; r++) {
      t += O.text(left - 16, top + (r + 0.5) * rowH, -1, 0, r === 0 ? 12 : 10, `fill="${r === 0 ? ink : line}" font-weight="${r === 0 ? 700 : 400}"`, base + r);
    }
    for (let r = 0; r <= rows; r++) {
      const nut = r === 0 && base === 1;
      o += `<line x1="${sx(0)}" y1="${top + r * rowH}" x2="${sx(N - 1)}" y2="${top + r * rowH}" stroke="${nut ? ink : line}" stroke-width="${nut ? 4 : 1}" stroke-linecap="round"/>`;
    }
    for (let s = 0; s < N; s++) o += `<line x1="${sx(s)}" y1="${top}" x2="${sx(s)}" y2="${top + rows * rowH}" stroke="${line}" stroke-width="${1 + (N - 1 - s) * 0.15}"/>`;
    // 薄い丸: 押さえていない場所にある構成音（度数の色）
    for (let s = 0; s < N; s++) {
      for (let f = base; f < base + rows; f++) {
        if (frets[s] === f) continue;
        const pc = (FX().TUNING[s] + f) % 12;
        const d = pc === chord.root ? 'R' : dm[pc];
        if (d) o += `<circle cx="${sx(s)}" cy="${fy(f)}" r="8" fill="${DEG_COL[d]}" fill-opacity="${ghostOp}"/>`;
      }
      // 開放弦が構成音なら、上にも薄い丸
      if (frets[s] !== 0) {
        const pc = FX().TUNING[s] % 12;
        const d = pc === chord.root ? 'R' : dm[pc];
        if (d) o += `<circle cx="${sx(s)}" cy="${top - 18}" r="7" fill="none" stroke="${DEG_COL[d]}" stroke-opacity="${Math.min(1, ghostOp + 0.25)}" stroke-width="1.6"/>`;
      }
    }
    // セーハ
    if (v && v.barre && v.barre.to > v.barre.from && v.barre.fret >= base && v.barre.fret < base + rows) {
      const y = fy(v.barre.fret);
      o += `<rect x="${sx(v.barre.from) - 9}" y="${y - 9}" width="${sx(v.barre.to) - sx(v.barre.from) + 18}" height="18" rx="9" fill="${ink}" fill-opacity="0.85"/>`;
    }
    frets.forEach((f, s) => {
      const x = sx(s);
      const pc = f >= 0 ? (FX().TUNING[s] + f) % 12 : -1;
      const ok = pc >= 0 && allowed.has(pc);
      const isRoot = pc === chord.root;
      const col = ok ? dotColor(pc, chord, ink, rootCol, dm) : warnCol;
      if (f < 0) {
        if (!(FX().TUNING[s] % 12 === chord.root || dm[FX().TUNING[s] % 12])) o += `<path d="M${x - 5} ${top - 23} l10 10 M${x + 5} ${top - 23} l-10 10" stroke="${line}" stroke-width="1.8" stroke-linecap="round"/>`;
        else o += `<path d="M${x - 4} ${top - 22} l8 8 M${x + 4} ${top - 22} l-8 8" stroke="${line}" stroke-width="1.6" stroke-linecap="round"/>`;
      } else if (f === 0) {
        o += `<circle cx="${x}" cy="${top - 18}" r="7" fill="none" stroke="${col}" stroke-width="2.2"${ok ? '' : ' stroke-dasharray="3 2"'}/>`;
      } else if (f < base || f >= base + rows) {
        // 見えている範囲の外に点がある（▲▼で動かすと見える）
        const up = f < base;
        const y = up ? top + 7 : top + rows * rowH - 7;
        o += `<path d="M${x - 5} ${y + (up ? 3 : -3)} l5 ${up ? -6 : 6} l5 ${up ? 6 : -6}z" fill="${col}"/>`;
      } else {
        const inBarre = v && v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to;
        if (ok) {
          if (!inBarre || isRoot || (degColor && col !== ink)) o += `<circle cx="${x}" cy="${fy(f)}" r="${inBarre && !isRoot ? 7.5 : 10.5}" fill="${col}"/>`;
          t += dotText(x, f, 10.5, `fill="${inBarre && !isRoot && !(degColor && col !== ink) ? paper : '#ffffff'}" font-weight="700" pointer-events="none"`, esc(nameOfPc(pc)));
        } else {
          o += `<circle cx="${x}" cy="${fy(f)}" r="10" fill="${paper}" stroke="${warnCol}" stroke-width="2.2" stroke-dasharray="3.5 2.2"/>`;
          t += dotText(x, f, 10, `fill="${warnCol}" font-weight="700" pointer-events="none"`, esc(nameOfPc(pc)));
        }
      }
    });
    // 押せる場所（透明）
    for (let s = 0; s < N; s++) {
      o += `<rect data-top="${s}" x="${sx(s) - sp / 2}" y="${top - 34}" width="${sp}" height="32" fill="transparent"/>`;
      for (let r = 0; r < rows; r++) o += `<rect data-s="${s}" data-f="${base + r}" x="${sx(s) - sp / 2}" y="${top + r * rowH}" width="${sp}" height="${rowH}" fill="transparent"/>`;
    }
    return O.wrap(o, t, ' class="board"');
  }

  // ポジション移動のボタンの矢印（ヘッド側 / ボディ側が画面のどちらか）
  function posIcon(d) {
    const r = ORI.gtr().rot;
    if (r === -90) return d < 0 ? ICON.left : ICON.right;
    if (r === 90) return d < 0 ? ICON.right : ICON.left;
    return d < 0 ? ICON.up : ICON.down;
  }
  function editorHTML(chord) {
    return `<div class="ed">
      <div class="edrow">
        <div class="edpos">
          <button type="button" class="ib" data-pos="-1" aria-label="ポジションを下げる（ヘッド側へ）" title="ヘッド側へ（ホイールでも動きます）">${posIcon(-1)}</button>
          <button type="button" class="ib" data-pos="1" aria-label="ポジションを上げる（ボディ側へ）" title="ボディ側へ（ホイールでも動きます）">${posIcon(1)}</button>
        </div>
        ${editBoardSVG(chord)}
      </div>
      <div class="edfoot">
        <span class="tones">${editorTones(chord)}</span>
        <button type="button" class="ib" data-ed="cancel" aria-label="やめる" title="やめる（Esc）">${ICON.x}</button>
        <button type="button" class="ib ok" data-ed="ok" aria-label="この形を保存" title="この形を保存">${ICON.ok}</button>
      </div>
    </div>`;
  }
  function paintEditor() {
    const r = resolve(current.name, current.occ);
    if (!r) return;
    const b = tip.querySelector('.board');
    if (b) b.outerHTML = editBoardSVG(r.chord);
    const t = tip.querySelector('.edfoot .tones');
    if (t) t.innerHTML = editorTones(r.chord);
  }

  // 指板の操作
  let edDrag = null; // 横になぞってセーハにするときのフレット
  const cellAt = (el) => {
    if (!el || !el.getAttribute) return null;
    if (el.getAttribute('data-top') !== null) return { s: Number(el.getAttribute('data-top')), top: true };
    if (el.getAttribute('data-s') !== null) return { s: Number(el.getAttribute('data-s')), f: Number(el.getAttribute('data-f')) };
    return null;
  };
  tip.addEventListener('pointerdown', (e) => {
    if (!editing() || e.button !== 0) return;
    const c = cellAt(e.target);
    if (!c) return;
    e.preventDefault();
    const fr = current.edit.frets;
    if (c.top) fr[c.s] = fr[c.s] === 0 ? -1 : 0;
    else if (fr[c.s] === c.f) { fr[c.s] = -1; edDrag = null; }
    else { fr[c.s] = c.f; edDrag = c.f; }
    paintEditor();
  });
  tip.addEventListener('pointermove', (e) => {
    if (edDrag === null || !editing() || !(e.buttons & 1)) return;
    const c = cellAt(shadow.elementFromPoint(e.clientX, e.clientY));
    if (!c || c.top || c.f !== edDrag || current.edit.frets[c.s] === edDrag) return;
    current.edit.frets[c.s] = edDrag;
    paintEditor();
  });
  addEventListener('pointerup', () => { edDrag = null; }, true);
  tip.addEventListener('wheel', (e) => {
    if (!editing() || !e.target.closest('.board, .edpos')) return;
    e.preventDefault();
    e.stopPropagation(); // ChordTube に渡さない（自動スクロールが止まらないように）
    if (Math.abs(e.deltaY) < 1) return;
    shiftBase(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (editing() && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); }
  }, true);

  // ---------- 表示制御 ----------
  let shownKey = null;

  // 一覧はコードの「下」に出す（マウスを下へ動かせば届くように）。
  // 下に場所が足りないときは、コード名のすぐ下まで重ねて持ち上げる（小節の図の上に重なる）。
  // コード名自体が画面のかなり下にあるときだけ、横 → 上 の順に逃がす。
  let anchorRect = null; // 一覧を出した元（コード名＋図）の範囲
  function place(el, nameRect) {
    const rect = el.matches && el.matches('[data-bar] .font-chord') ? contentRect(el) : el.getBoundingClientRect();
    anchorRect = rect;
    const w = tip.offsetWidth, h = tip.offsetHeight, gap = 6, margin = 8;
    const nameBottom = nameRect ? nameRect.bottom : rect.top;
    let x = rect.left + rect.width / 2 - w / 2;
    x = Math.max(margin, Math.min(x, innerWidth - w - margin));
    let y = rect.bottom + gap;
    if (y + h > innerHeight - margin) y = innerHeight - margin - h;     // 下が足りなければ持ち上げる
    if (y < nameBottom + 2) {
      // コード名に重なってしまう → 横に出せるなら横、無理なら上
      const right = rect.right + gap, leftX = rect.left - gap - w;
      const sideY = Math.max(margin, Math.min(rect.top, innerHeight - margin - h));
      if (right + w <= innerWidth - margin) { x = right; y = sideY; }
      else if (leftX >= margin) { x = leftX; y = sideY; }
      else y = Math.max(margin, rect.top - gap - h);
    }
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
  }

  function show(hit) {
    ensureHost();
    cancelHide();
    const key = [hit.name, hit.occ, count, currentMode(), pickScope, instrument, shiftNow(), dropNow(), simpOn()].join('|');
    if (key !== shownKey || !current || current.el !== hit.el) {
      current = hit;
      if (!render()) { hide(); return; }
      shownKey = key;
      tip.hidden = false;
      const nameEl = nameElOf(hit.el);
      place(hit.el, nameEl ? nameEl.getBoundingClientRect() : null);
      requestAnimationFrame(() => tip.classList.add('show'));
    }
  }

  function hide() {
    cancelHide();
    cancelSwitch();
    if (tip.hidden) return;
    tip.classList.remove('show');
    tip.hidden = true;
    current = null;
    shownKey = null;
  }
  let hideTimer = 0;
  function scheduleHide(x, y) {
    if (tip.hidden || editing()) return; // 作っている間は消さない（✓ か ✕ で閉じる）
    let wait = 90;
    if (anchorRect && typeof x === 'number') {
      // コードと一覧の「すき間」（＝一覧へ移動中）にいるときだけ少し待つ
      const t = tip.getBoundingClientRect(), a = anchorRect, m = 6;
      let band = null;
      if (t.top >= a.bottom - m) band = { L: t.left, R: t.right, T: a.bottom - m, B: t.top + m };        // 一覧が下
      else if (t.left >= a.right - m) band = { L: a.right - m, R: t.left + m, T: t.top, B: t.bottom };   // 一覧が右
      else if (t.right <= a.left + m) band = { L: t.right - m, R: a.left + m, T: t.top, B: t.bottom };   // 一覧が左
      else if (t.bottom <= a.top + m) band = { L: t.left, R: t.right, T: t.bottom - m, B: a.top + m };   // 一覧が上
      if (band && x >= band.L && x <= band.R && y >= band.T && y <= band.B) wait = 300;
    }
    if (hideTimer) { if (wait >= 300) return; clearTimeout(hideTimer); }
    hideTimer = setTimeout(() => { hideTimer = 0; if (!tip.matches(':hover')) hide(); }, wait);
  }
  function cancelHide() { if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; } }

  const MAX_LEN = 22;
  const isChordText = (t) => t && t.length <= MAX_LEN && !!G.parseChord(t);
  // 小節の中のコード名（自分で足した図の数字は除く）
  const nameOf = (sp) => [...sp.childNodes]
    .filter((n) => !(n.nodeType === 1 && (n.classList.contains('ct-mini') || n.classList.contains('ct-shape'))))
    .map((n) => n.textContent).join('').trim();
  // 画面に出ているコード名の要素（カポなどで置き換えているときは、置き換えた名前）
  const nameElOf = (sp) => {
    const shaped = sp.querySelector(':scope > .ct-shape');
    if (shaped) return shaped;
    const f = sp.firstElementChild;
    return f && !f.classList.contains('ct-mini') ? f : null;
  };
  const chordSpans = (bar) => [...bar.querySelectorAll('.font-chord')].filter((sp) => isChordText(nameOf(sp)));
  // コード名と小節内の図が実際に描かれている範囲（マスの空いている所は含めない）
  function contentRect(sp) {
    const parts = [];
    const nameEl = nameElOf(sp);
    if (nameEl) parts.push(nameEl.getBoundingClientRect());
    const mini = sp.querySelector(':scope > .ct-mini');
    if (mini && document.documentElement.dataset.ctInbar === '1') parts.push(mini.getBoundingClientRect());
    const rs = parts.filter((r) => r.width > 0 && r.height > 0);
    if (!rs.length) return sp.getBoundingClientRect();
    const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
    const right = Math.max(...rs.map((r) => r.right)), bottom = Math.max(...rs.map((r) => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function chordAt(x, y, target) {
    if (!target || target.nodeType !== 1) return null;
    if (host.contains(target)) return null;

    // ChordTube の小節: コード名は pointer-events:none なので座標で判定
    const bar = target.closest('[data-bar]');
    if (bar) {
      const spans = chordSpans(bar);
      for (let i = 0; i < spans.length; i++) {
        const r = contentRect(spans[i]);
        const pad = 3;
        if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) {
          const real = nameOf(spans[i]);
          return { el: spans[i], name: toShape(real), real, occ: `${bar.dataset.bar}/${i}` };
        }
      }
      return null; // 小節の中ではコード名・図の上だけが対象（空いている所や小節の文字は見ない）
    }

    // それ以外（現在のコード表示、次のコード表示 など）は要素のテキストで判定
    let el = target;
    for (let k = 0; k < 4 && el && el !== document.body; k++, el = el.parentElement) {
      if (el.children.length > 4) break;
      const t = el.textContent.trim();
      if (t.length > MAX_LEN) break;
      if (isChordText(t)) return { el, name: toShape(t), real: t, occ: null };
    }
    return null;
  }

  let switchTimer = 0, switchEl = null;
  function queueSwitch(hit) {
    cancelHide();
    if (switchEl === hit.el) return;
    cancelSwitch();
    switchEl = hit.el;
    switchTimer = setTimeout(() => { switchTimer = 0; switchEl = null; show(hit); }, 180);
  }
  function cancelSwitch() { if (switchTimer) { clearTimeout(switchTimer); switchTimer = 0; } switchEl = null; }

  let lastEvt = null;
  let ticking = false;
  function onMove(e) {
    lastEvt = e;
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (!enabled || !lastEvt) return;
      if (!isSongPage()) { hide(); return; }
      // 小節をドラッグして範囲を選んでいる間は出さない（rangesel.js）
      if (document.documentElement.hasAttribute('data-ct-rsel-drag')) { if (!editing()) hide(); return; }
      if (editing()) return; // 作っている間は、ほかのコードに切り替えない
      // ツールチップの上にいる間は出したまま（クリックで選べるように）
      if (!tip.hidden && lastEvt.composedPath && lastEvt.composedPath().includes(tip)) { cancelHide(); cancelSwitch(); return; }
      const hit = chordAt(lastEvt.clientX, lastEvt.clientY, lastEvt.target);
      if (!hit) { cancelSwitch(); scheduleHide(lastEvt.clientX, lastEvt.clientY); return; }
      // ツールチップを出している間は、別のコードの上で少し止まったときだけ切り替える
      // （ツールチップへマウスを動かす途中で、通りがかったコードに切り替わらないように）
      if (!tip.hidden && current && (current.el !== hit.el)) { queueSwitch(hit); return; }
      cancelSwitch();
      show(hit);
    });
  }

  document.addEventListener('mousemove', onMove, { passive: true, capture: true });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) scheduleHide(); }, true);
  // ページがスクロールしても（再生中の自動スクロールなど）、一覧の上にマウスがあれば消さない
  addEventListener('scroll', () => {
    if (tip.hidden || tip.matches(':hover') || editing()) return;
    hide();
  }, { passive: true, capture: true });
  addEventListener('blur', () => { if (!editing()) hide(); });

  // ---------- 小節の中の押さえ方の図 ----------
  const pageStyle = document.createElement('style');
  const layoutStyle = document.createElement('style');
  let layoutCss = '';
  // ページの横幅・小節の高さ・コード名の大きさ（曲のページだけ）
  function updateLayoutStyle() {
    const t = Math.max(0, Math.min(100, layWidth)) / 100;
    const ms = miniScale / 100;
    // 図を大きくしたときは、図が収まる高さを確保する（小節の高さの設定より低くはしない）
    const row = Math.max(rowH, Math.round(32 + 58 * ms + (nameScale - 100) * 0.2));
    const css = `
    html[data-ct-song="1"] main, html[data-ct-song="1"] header > div {
      max-width: max(1360px, calc(1360px + (100vw - 1360px - 24px) * ${t})) !important;
    }
    html[data-ct-inbar="1"] [data-bar] { --chord-row: ${row}px !important; }
    html[data-ct-inbar="1"] .ct-mini svg { width: ${Math.round(52 * ms)}px !important; }
    html[data-ct-inbar="1"] .ct-mini.piano svg { width: ${Math.round(66 * ms)}px !important; }
    html[data-ct-inbar="1"] .ct-mini.rot svg { width: ${Math.round(58 * ms)}px !important; }
    html[data-ct-inbar="1"] .ct-mini.piano.rot svg { width: auto !important; height: ${Math.round(52 * ms)}px !important; } /* 縦の鍵盤は高さで合わせる（小節からはみ出さないように） */
    /* 2段になる小節（コードが重なる速い進行）は、1段ずつ図が入るように高さを2倍に */
    html[data-ct-inbar="1"] [data-bar]:has(.font-chord.h-1\\/2) { --chord-row: ${row * 2 - 6}px !important; }
    /* コード名の大きさをそろえる（ChordTube は1小節に何個もあると小さくする） */
    html[data-ct-song="1"] [data-bar] .font-chord { font-size: var(--chord-size) !important; overflow: visible !important; }
    html[data-ct-song="1"] [data-bar] .font-chord > span:first-child,
    html[data-ct-song="1"] [data-bar] .font-chord > .ct-shape { font-size: ${nameScale / 100}em; overflow: visible !important; }`;
    if (css !== layoutCss) { layoutCss = css; layoutStyle.textContent = css; }
    document.documentElement.dataset.ctSong = enabled && isSongPage() ? '1' : '0';
    if (!layoutStyle.isConnected) (document.head || document.documentElement).appendChild(layoutStyle);
  }
  pageStyle.textContent = `
    html[data-ct-inbar="1"] [data-bar] .font-chord.ct-has-mini {
      flex-direction: column !important; align-items: flex-start !important; justify-content: flex-start !important;
      padding-top: 6px !important; gap: 3px; overflow: visible !important;
    }
    .ct-mini { display: block; pointer-events: none; line-height: 0; max-width: 100%; }
    .ct-mini svg { display: block; width: 52px; max-width: 100%; height: auto; }
    html:not([data-ct-inbar="1"]) .ct-mini { display: none; }
    /* カポ・チューニング: ChordTube のコード名は隠して、押さえる形の名前を出す（実音は小さく） */
    [data-bar] .font-chord.ct-shaped > span:first-child:not(.ct-shape):not(.ct-mini) { display: none !important; }
    .ct-shape { display: inline-flex; align-items: baseline; gap: .3em; white-space: nowrap; min-width: 0; }
    .ct-shape .ct-real { font-size: .5em; font-weight: 500; opacity: .6; letter-spacing: 0; }
  `;

  let syncQueued = false, lastSync = 0;
  function scheduleSync() {
    if (syncQueued) return;
    syncQueued = true;
    const wait = Math.max(0, 250 - (performance.now() - lastSync));
    setTimeout(() => { syncQueued = false; lastSync = performance.now(); syncBars(); }, wait);
  }

  function syncBars() {
    if (!pageStyle.isConnected) (document.head || document.documentElement).appendChild(pageStyle);
    loadPins();
    updateLayoutStyle();
    const on = enabled && inbar && isSongPage();
    try { updateSwitchVisibility(); } catch (e) { /* 起動直後はまだ無い */ }
    document.documentElement.dataset.ctInbar = on ? '1' : '0';
    const d = enabled ? shiftNow() : 0;
    const items = [];
    if (isSongPage()) {
      document.querySelectorAll('[data-bar]').forEach((bar) => {
        chordSpans(bar).forEach((sp, i) => { const real = nameOf(sp); items.push({ sp, real, name: shapeOf(real, d), occ: `${bar.dataset.bar}/${i}` }); });
      });
    }
    // 小節のコード名を、押さえる形の名前に置き換える（ずらさないときは元に戻す）
    items.forEach(({ sp, real, name }) => paintShape(sp, real, d, name));
    document.querySelectorAll('.ct-shape').forEach((el) => {
      const sp = el.parentElement;
      if (!sp || !items.some((it) => it.sp === sp)) { el.remove(); if (sp) sp.classList.remove('ct-shaped'); }
    });
    scheduleCapoRec(items);
    if (!on) return;
    const changed = buildPlan(items);
    if (changed && current && !tip.hidden) { shownKey = null; render(); }
    items.forEach(({ sp, name, occ }) => {
      {
        const r = resolve(name, occ);
        const v = r && r.chosen;
        const k = v ? `${r.chord.name}|${vKey(v)}|${DARK}|${degColor}|${dotTint}|${gtrOrient}|${pnoOrient}|${lefty}|${v.drop ? 'd' : ''}` : '';
        let mini = sp.querySelector(':scope > .ct-mini');
        if (!v) { if (mini) mini.remove(); sp.classList.remove('ct-has-mini'); return; }
        if (mini && mini.dataset.k === k) return;
        if (!mini) { mini = document.createElement('span'); mini.className = 'ct-mini'; sp.appendChild(mini); }
        mini.dataset.k = k;
        mini.innerHTML = miniSVG(v, r.chord);
        mini.classList.toggle('piano', !!v.piano);
        mini.classList.toggle('rot', !!(v.piano ? ORI.pno() : ORI.gtr()).rot); // 横向きのギター／縦向きのピアノ
        sp.classList.add('ct-has-mini');
      }
    });
  }

  function paintShape(sp, real, d, name) {
    let el = sp.querySelector(':scope > .ct-shape');
    let p = d ? G.transposeParts(real, d) : null;
    // テンションを外したときは、ずらした名前の質（m7 など）とベースだけ差し替える
    if (name && name !== (p ? p.text : real)) {
      const m = name.match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
      const c = m && G.parseChord(name);
      p = c ? { root: m[1], rootPc: c.root, quality: m[2], bass: m[3] || null, bassPc: m[3] ? c.bass : null } : p;
    }
    if (!p) { if (el) el.remove(); sp.classList.remove('ct-shaped'); return; }
    const k = `${real}|${d}|${name}`;
    if (!el) {
      el = document.createElement('span');
      el.className = 'ct-shape';
      sp.insertBefore(el, sp.firstElementChild ? sp.firstElementChild.nextSibling : null);
    }
    if (el.dataset.k !== k) {
      el.dataset.k = k;
      // ChordTube と同じく、ルートとベースは音ごとの色（--pc-0〜11）
      el.innerHTML = `<span><span style="color: var(--pc-${p.rootPc});">${esc(p.root)}</span>${esc(p.quality)}`
        + (p.bass ? `<span style="color: var(--pc-${p.bassPc});">/${esc(p.bass)}</span>` : '')
        + `</span><span class="ct-real">${esc(real)}</span>`;
    }
    sp.classList.add('ct-shaped');
  }

  // ---------- おすすめのカポ（ローコードで弾きやすい位置） ----------
  let capoRec = null;       // [{ capo, cost }] 弾きやすい順
  let capoRecSig = '';
  let capoRecTimer = 0;
  // ピアノのおすすめ: 押さえる形の黒鍵がいちばん少なくなるトランスポーズ（同じなら 0 に近い方）
  function ktrRanking(names) {
    const out = [];
    for (let t = KTR_MIN; t <= KTR_MAX; t++) {
      let cost = 0, total = 0;
      names.forEach(({ name, n }) => {
        const r = P.getVoicings(G.transposeName(name, -t), 1);
        const v = r && r.voicings[0];
        if (!v) return;
        const pcs = new Set([v.lh, ...v.rh].map((x) => ((x % 12) + 12) % 12));
        let b = 0;
        pcs.forEach((pc) => { if (BLACK.has(pc)) b++; });
        cost += b * n; total += n;
      });
      if (total) out.push({ capo: t, cost: cost / total + Math.abs(t) * 0.001 });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }
  function scheduleCapoRec(items) {
    const sig = [tuneNow(), dropNow(), pinsVideo, instrument, simpOn()].concat(items.map((it) => it.real)).join('|');
    if (sig === capoRecSig) return;
    capoRecSig = sig;
    clearTimeout(capoRecTimer);
    capoRecTimer = setTimeout(() => {
      const m = new Map();
      items.forEach((it) => m.set(it.real, (m.get(it.real) || 0) + 1));
      const names = [...m].map(([name, n]) => ({ name: simpOn() ? G.simplifyName(name) : name, n }));
      capoRec = !names.length ? null : isPiano() ? ktrRanking(names) : FX().capoRanking(names, tuneNow());
      try { paintSwitch(); } catch (e) { /* 起動直後はまだ無い */ }
    }, 300);
  }
  const TUNE_LABEL = { 0: '0', '-1': '半音↓', '-2': '全音↓', '-3': '1音半↓', d0: 'Drop D', 'd-1': 'Drop C#', 'd-2': 'Drop C', 'd-3': 'Drop B' };
  const TUNE_NAME = { 0: 'レギュラー', '-1': '半音下げ', '-2': '全音下げ', '-3': '1音半下げ', d0: 'Drop D', 'd-1': 'Drop C#', 'd-2': 'Drop C', 'd-3': 'Drop B' };
  // 今の調弦の値（ドロップは 'd' を付ける）
  const tuneVal = () => (dropNow() ? `d${tuneNow()}` : String(tuneNow()));
  function capoLabel() {
    if (isPiano()) return ktrNow() ? `トランスポーズ ${fmtKtr(ktrNow())}` : '';
    const parts = [];
    if (capoNow()) parts.push(`カポ${capoNow()}`);
    if (tuneNow() || dropNow()) parts.push(TUNE_NAME[tuneVal()]);
    return parts.join('・');
  }

  function refreshAll() {
    shownKey = null;
    try { paintSwitch(); } catch (e) { /* 起動直後はまだ無い */ }
    if (current && !tip.hidden) render();
    scheduleSync();
  }

  new MutationObserver(scheduleSync).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  scheduleSync();

  // ---------- ページ内の切り替えボタン（ローコード優先 / セーハ優先） ----------
  const sw = document.createElement('div');
  sw.setAttribute('data-ct-guitar-switch', '');
  sw.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483646;width:max-content;'; // 画面の端に寄せても、置き場所の幅で折り返さない
  const swRoot = sw.attachShadow({ mode: 'open' });
  swRoot.innerHTML = `
    <style>
      /* 寸法はここだけで決める: ボタンの高さ 28px・角は丸く・枠線 1px・部品の間 6px */
      :host { all: initial; --h: 28px; --gap: 6px; --line: #e3e5ea; --ink: #1b1d22; --sub: #4a4f5a; --mute: #6a707c; --hover: #f1f2f5; --accent: #d23b24; --accent-bg: #fff3f1; --bg: #ffffff; }
      .wrap {
        position: relative; display: flex; align-items: center; gap: var(--gap); flex-wrap: wrap; row-gap: var(--gap);
        max-width: calc(100vw - 32px); box-sizing: border-box; padding: 6px;
        font-family: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif;
        font-size: 12px; line-height: 1; color: var(--ink); background: var(--bg);
        border: 1px solid var(--line); border-radius: 999px; box-shadow: 0 4px 14px rgba(15,18,25,.12); user-select: none;
      }
      .label { color: var(--mute); white-space: nowrap; }
      /* ---- ボタンの共通の形 ---- */
      button {
        all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        height: var(--h); padding: 0 10px; border-radius: 999px; cursor: pointer; white-space: nowrap;
        font-size: 12px; color: var(--sub); transition: background .12s, color .12s, border-color .12s;
      }
      button:hover { color: var(--ink); background: var(--hover); }
      button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
      button svg { display: block; flex: none; }
      /* 枠のある単独のボタン（アイコン・楽器・調弦・固定） */
      button.icon, button.link, button.deg, button.audio, button.dd.inst, button.dd.tune, button.lock { border: 1px solid var(--line); }
      button.icon, button.link, button.deg, button.audio { width: 36px; padding: 0; } /* アイコンだけのボタンは少し横長に */
      button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
      button.on:hover { background: var(--accent); color: #fff; }
      button.deg svg { opacity: .45; filter: grayscale(.7); transition: opacity .12s, filter .12s; }
      button.deg.on { background: var(--accent-bg); border-color: var(--accent); }
      button.deg.on svg { opacity: 1; filter: none; }
      button.audio { position: relative; }
      button.audio.warn::after { content: ""; position: absolute; top: 1px; right: 1px; width: 7px; height: 7px; border-radius: 50%; background: #f0a500; box-shadow: 0 0 0 1.5px var(--bg); }
      /* ---- つまみ・区切り ---- */
      .grip { display: flex; align-items: center; justify-content: center; width: 16px; height: var(--h); margin: 0 -2px 0 0; cursor: grab; touch-action: none; border-radius: 6px; color: #a3a8b2; }
      .grip svg { display: block; }
      .grip:hover { color: var(--mute); background: var(--hover); }
      .grip.dragging { cursor: grabbing; }
      .sep { width: 1px; height: 18px; background: var(--line); margin: 0 2px; }
      /* ---- ロー／セーハ／パワー ---- */
      .seg { display: flex; align-items: center; height: var(--h); box-sizing: border-box; padding: 2px; gap: 2px; background: var(--hover); border-radius: 999px; }
      .seg button { height: calc(var(--h) - 4px); padding: 0 10px; }
      .seg button:hover { background: transparent; }
      .seg button.on:hover { background: var(--accent); }
      .wrap.disabled .seg { opacity: .55; }
      /* ---- − 数字 ＋（移調・カポ） ---- */
      .tp { display: flex; align-items: center; height: var(--h); box-sizing: border-box; padding: 0 1px; border: 1px solid var(--line); border-radius: 999px; }
      .tp button.tpb { width: calc(var(--h) - 4px); height: calc(var(--h) - 4px); padding: 0; font-size: 14px; }
      .tpv { min-width: 22px; text-align: center; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
      .tpv.moved { color: var(--accent); }
      .tp button.dd { height: calc(var(--h) - 4px); padding: 0 4px 0 9px; color: var(--mute); }
      /* ---- プルダウンのボタン ---- */
      button.dd .chev { opacity: .7; transition: transform .12s; }
      button.dd[aria-expanded="true"] .chev { transform: rotate(180deg); }
      button.dd.inst { padding: 0 8px 0 9px; color: var(--ink); }      /* 楽器はアイコンと ▾ だけ */
      button.dd.inst .ii { display: inline-flex; }
      button.dd.tune { width: 104px; padding: 0 10px; color: var(--mute); } /* 幅は固定、中身は真ん中に */
      button.dd.tune .tv { color: var(--accent); font-weight: 700; }
      button.dd.tune .tv:empty { display: none; }
      button.lock { padding: 0 12px; }
      button.lock.on, button.link.on { border-color: var(--accent); }
      /* ---- 一覧（メニュー） ---- */
      .menu { position: absolute; z-index: 1; width: 196px; box-sizing: border-box; max-height: 70vh; overflow-y: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 10px 28px rgba(15,18,25,.16); padding: 4px; }
      .menu[hidden] { display: none; }
      .menu .mi { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border-radius: 8px; cursor: pointer; font-size: 12.5px; color: var(--ink); white-space: nowrap; }
      .menu .mi:hover, .menu .mi:focus-visible { background: var(--hover); }
      .menu .mi .ck { width: 12px; color: var(--accent); font-weight: 700; }
      .menu .mi .ii { display: inline-flex; width: 16px; }
      .menu .mi.on { font-weight: 700; }
      .menu .mi .badge { margin-left: auto; font-size: 10.5px; font-weight: 700; color: var(--accent); background: #fde7e4; border-radius: 999px; padding: 2px 7px; }
      .menu .note { font-size: 10.5px; color: #9aa0ab; padding: 4px 10px; white-space: normal; line-height: 1.4; }
      .menu .sepl { height: 1px; background: var(--line); margin: 4px 6px; }
      /* 楽器を変えてもパネルの幅が変わらないように、使わない部品は場所を残したまま隠す */
      .wrap.piano .gtr { visibility: hidden; }
      /* カポ・調弦の場所に、ピアノのときだけトランスポーズを重ねる（幅は変えない） */
      .gslot { position: relative; display: flex; align-items: center; gap: var(--gap); }
      .tp.pno { position: absolute; left: 0; top: 50%; transform: translateY(-50%); visibility: hidden; }
      .wrap.piano .tp.pno { visibility: visible; }
      .wrap.piano .seg, .wrap.uke .seg { visibility: hidden; }
      .wrap.piano button.simp { visibility: hidden; } /* ピアノはテンションもそのまま */ /* ウクレレ・ピアノにロー／セーハ／パワーはない */
      @media (prefers-color-scheme: dark) {
        :host { --line: #343844; --ink: #e9ebef; --sub: #b9bec8; --mute: #9aa0ab; --hover: #2c3039; --accent-bg: #3a2422; --bg: #1f2229; }
        .wrap { box-shadow: 0 4px 14px rgba(0,0,0,.4); }
        .grip { color: #6b7180; }
        .grip:hover { color: #b9bec8; }
        button.dd.tune .tv, .menu .mi .ck, .menu .mi .badge { color: #ff9d8c; }
        .menu { box-shadow: 0 10px 28px rgba(0,0,0,.5); }
        .menu .mi .badge { background: #4a2420; }
      }
    </style>
    <div class="wrap">
      <div class="grip" title="ドラッグでパネルを好きな位置へ動かせます&#10;ダブルクリックで元の位置に戻します" aria-hidden="true"><svg viewBox="0 0 8 14" width="8" height="14"><circle cx="1.5" cy="2" r="1.5" fill="currentColor"/><circle cx="6.5" cy="2" r="1.5" fill="currentColor"/><circle cx="1.5" cy="7" r="1.5" fill="currentColor"/><circle cx="6.5" cy="7" r="1.5" fill="currentColor"/><circle cx="1.5" cy="12" r="1.5" fill="currentColor"/><circle cx="6.5" cy="12" r="1.5" fill="currentColor"/></svg></div>
      <div class="seg" role="group" aria-label="押さえ方">
        <button type="button" data-v="open" title="ローコード（開放弦を使う形）を優先して表示します">ロー</button>
        <button type="button" data-v="barre" title="セーハ（6弦・5弦ルートのE形・A形）を優先して表示します">セーハ</button>
        <button type="button" data-v="few" title="パワーコードなど音を絞った形を優先して表示します">パワー</button>
      </div>
      <button type="button" class="link" aria-label="つなぎ"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 12.5 6.5 9l3 1.5 4-6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="2.5" cy="12.5" r="1.6" fill="currentColor"/><circle cx="6.5" cy="9" r="1.6" fill="currentColor"/><circle cx="9.5" cy="10.5" r="1.6" fill="currentColor"/><circle cx="13.5" cy="4.5" r="1.6" fill="currentColor"/></svg></button>
      <button type="button" class="dd inst" aria-haspopup="listbox" aria-expanded="false" aria-label="楽器"><span class="ii"></span><svg class="chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M2 3.6 5 6.6 8 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <button type="button" class="deg icon" aria-label="度数の色分け"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="5" cy="5" r="2.6" fill="#d23b24"/><circle cx="11" cy="5" r="2.6" fill="#e0a000"/><circle cx="5" cy="11" r="2.6" fill="#2f7de1"/><circle cx="11" cy="11" r="2.6" fill="#13a074"/></svg></button>
      <button type="button" class="simp icon" aria-label="テンション省略"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><text x="8" y="12.2" text-anchor="middle" font-size="11.5" font-weight="700" font-family="-apple-system, 'Segoe UI', sans-serif" fill="currentColor">9</text><path d="M3 13.5 13 2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
      <span class="sep"></span>
      <div class="tp" title="移調">
        <button type="button" class="tpb" data-d="-1" aria-label="移調 -1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <span class="tpv" aria-live="polite">0</span>
        <button type="button" class="tpb" data-d="1" aria-label="移調 +1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7M6 2.5v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
      </div>
      <button type="button" class="audio icon" aria-label="動画の音も移調"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 12.2V3.4l7-1.6v8.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><ellipse cx="4.2" cy="12.4" rx="2.2" ry="1.7" fill="currentColor"/><ellipse cx="11.2" cy="10.6" rx="2.2" ry="1.7" fill="currentColor"/></svg></button>
      <span class="sep"></span>
      <div class="gslot">
      <div class="tp pno ktr" title="トランスポーズ（キーボードの移調機能）：キーボードで設定した値に合わせて、押さえる鍵盤のコード名と押さえ方で表示します">
        <button type="button" class="dd ktr" aria-haspopup="listbox" aria-expanded="false">トランスポーズ<svg class="chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M2 3.6 5 6.6 8 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button type="button" class="tpb" data-ktr="-1" aria-label="トランスポーズ -1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <span class="tpv" aria-live="polite">0</span>
        <button type="button" class="tpb" data-ktr="1" aria-label="トランスポーズ +1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7M6 2.5v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
      </div>
      <div class="tp gtr capo" title="カポタスト：つけたフレットに合わせて、押さえる形のコード名と押さえ方で表示します">
        <button type="button" class="dd capo" aria-haspopup="listbox" aria-expanded="false">カポ<svg class="chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M2 3.6 5 6.6 8 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button type="button" class="tpb" data-capo="-1" aria-label="カポ -1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <span class="tpv" aria-live="polite">0</span>
        <button type="button" class="tpb" data-capo="1" aria-label="カポ +1"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6h7M6 2.5v7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
      </div>
      <button type="button" class="dd tune gtr" aria-haspopup="listbox" aria-expanded="false" title="チューニング：半音下げ・全音下げ・1音半下げにしたとき、押さえる形のコード名と押さえ方で表示します">調弦<span class="tv"></span><svg class="chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M2 3.6 5 6.6 8 3.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <span class="sep"></span>
      <button type="button" class="lock" aria-label="自動スクロールを固定" title="自動スクロールを固定：再生中にスクロールしても外れず、再生開始時に今の小節へ移動します"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.5v13M4.5 5 8 1.5 11.5 5M4.5 11 8 14.5 11.5 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>固定</button>
      <div class="menu" role="listbox" hidden></div>
    </div>`;
  const swWrap = swRoot.querySelector('.wrap');
  const swButtons = [...swRoot.querySelectorAll('.seg button')];
  const swLock = swRoot.querySelector('button.lock');
  const swLink = swRoot.querySelector('button.link');
  const swDeg = swRoot.querySelector('button.deg');
  const swSimp = swRoot.querySelector('button.simp');
  swSimp.addEventListener('click', () => {
    simpleT = !simpleT;
    try { chrome.storage.sync.set({ simpleT }); } catch (e) { /* noop */ }
    refreshAll();
  });
  const swInst = swRoot.querySelector('button.dd.inst');
  const swCapoV = swRoot.querySelector('.tp.capo .tpv');
  const swCapoDd = swRoot.querySelector('button.dd.capo');
  const swTuneDd = swRoot.querySelector('button.dd.tune');
  const swTuneV = swTuneDd.querySelector('.tv');
  const swMenu = swRoot.querySelector('.menu');
  swRoot.querySelectorAll('[data-capo]').forEach((b) => b.addEventListener('click', () => setCapo(capoNow() + Number(b.dataset.capo))));
  const swKtrV = swRoot.querySelector('.tp.ktr .tpv');
  const swKtrDd = swRoot.querySelector('button.dd.ktr');
  swRoot.querySelectorAll('[data-ktr]').forEach((b) => b.addEventListener('click', () => setKtr(ktrNow() + Number(b.dataset.ktr))));

  // ---- カポ・調弦のプルダウン ----
  let menuFor = null; // 開いているボタン
  function closeMenu() {
    if (!menuFor) return;
    menuFor.setAttribute('aria-expanded', 'false');
    menuFor = null;
    swMenu.hidden = true;
  }
  function menuItems(btn) {
    const ck = (on) => `<span class="ck">${on ? '✓' : ''}</span>`;
    if (btn === swCapoDd) {
      const best = capoRec && capoRec.length ? capoRec[0].capo : null;
      let h = '';
      for (let c = 0; c <= CAPO_MAX; c++) {
        const on = c === capoNow();
        h += `<button type="button" class="mi${on ? ' on' : ''}" role="option" aria-selected="${on}" data-v="${c}">${ck(on)}${c === 0 ? 'なし' : `${c}フレット`}${c === best ? '<span class="badge">おすすめ</span>' : ''}</button>`;
      }
      if (best !== null) h += `<div class="note">おすすめ = この曲をローコードで弾きやすい位置（${esc(TUNE_NAME[tuneVal()])}のとき）</div>`;
      return h;
    }
    if (btn === swKtrDd) {
      const best = capoRec && capoRec.length ? capoRec[0].capo : null;
      let h = '';
      for (let t = KTR_MAX; t >= KTR_MIN; t--) {
        const on = t === ktrNow();
        h += `<button type="button" class="mi${on ? ' on' : ''}" role="option" aria-selected="${on}" data-v="${t}">${ck(on)}${t === 0 ? '0（なし）' : fmtKtr(t)}${t === best ? '<span class="badge">おすすめ</span>' : ''}</button>`;
      }
      if (best !== null) h += '<div class="note">おすすめ = 押さえる形に黒鍵がいちばん少ない設定</div>';
      return h;
    }
    if (btn === swInst) {
      return INST_ORDER.map((k) => {
        const on = k === instNow();
        return `<button type="button" class="mi${on ? ' on' : ''}" role="option" aria-selected="${on}" data-v="${k}">${ck(on)}<span class="ii">${INST_ICON[k]}</span>${INST_LABEL[k]}</button>`;
      }).join('');
    }
    // 調弦: ふつうの下げ（全部の弦）＋ ギターだけドロップ（6弦をさらに全音下げ）
    const item = (val) => {
      const on = val === tuneVal();
      return `<button type="button" class="mi${on ? ' on' : ''}" role="option" aria-selected="${on}" data-v="${val}">${ck(on)}${TUNE_NAME[val]}</button>`;
    };
    let h = ['0', '-1', '-2', '-3'].map(item).join('');
    if (!isUke()) h += '<div class="sepl"></div>' + ['d0', 'd-1', 'd-2', 'd-3'].map(item).join('');
    return h;
  }
  function openMenu(btn) {
    if (menuFor === btn) { closeMenu(); return; }
    closeMenu();
    menuFor = btn;
    btn.setAttribute('aria-expanded', 'true');
    swMenu.innerHTML = menuItems(btn);
    swMenu.hidden = false;
    // ボタンの下に出す（はみ出すときは上・左右に寄せる）
    const w = swWrap.getBoundingClientRect(), b = btn.getBoundingClientRect(), m = swMenu.getBoundingClientRect();
    let x = b.left - w.left;
    x = Math.min(x, innerWidth - 8 - m.width - w.left);
    x = Math.max(x, 8 - w.left);
    let y = b.bottom - w.top + 4;
    if (b.bottom + 4 + m.height > innerHeight - 8 && b.top - 4 - m.height >= 8) y = b.top - w.top - 4 - m.height;
    swMenu.style.left = `${Math.round(x)}px`;
    swMenu.style.top = `${Math.round(y)}px`;
    const cur = swMenu.querySelector('.mi.on');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  swCapoDd.addEventListener('click', () => openMenu(swCapoDd));
  swKtrDd.addEventListener('click', () => openMenu(swKtrDd));
  swTuneDd.addEventListener('click', () => openMenu(swTuneDd));
  swMenu.addEventListener('click', (e) => {
    const it = e.target.closest('.mi');
    if (!it || !menuFor) return;
    const v = it.dataset.v;
    const forBtn = menuFor;
    closeMenu();
    if (forBtn === swCapoDd) setCapo(Number(v));
    else if (forBtn === swKtrDd) setKtr(Number(v));
    else if (forBtn === swInst) setInstrument(v);
    else setTuning(v);
  });
  document.addEventListener('pointerdown', (e) => {
    if (menuFor && !e.composedPath().some((n) => n === swMenu || n === menuFor)) closeMenu();
  }, true);
  document.addEventListener('keydown', (e) => { if (menuFor && e.key === 'Escape') closeMenu(); }, true);
  const ICON_GUITAR = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10.2 5.8 14 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8.6 4.6c-1.2-.5-2.4.3-2.6 1.4-.9-.2-2.3.2-3.1 1.3-1.2 1.6-.6 4 1 5.3 1.6 1.4 4 1.6 5.4.4 1-1 1.2-2.3.9-3.1 1.1-.3 1.8-1.4 1.3-2.6z" fill="currentColor"/><circle cx="7" cy="9" r="1.2" fill="#fff"/></svg>';
  const ICON_UKE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M9.6 6.4 13.6 2.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12.6 1.6l1.8 1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M8.4 5.6c-.9-.4-1.9.2-2.1 1-.8-.1-1.8.2-2.4.9-1 1.2-.6 3 .7 4 1.2 1.1 3 1.2 4 .2.8-.7.9-1.7.7-2.4.8-.2 1.4-1.1 1-2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6.6" cy="9.4" r="1" fill="currentColor"/></svg>';
  const ICON_PIANO = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.5" y="3" width="13" height="10" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.75 3v10M8 3v10M11.25 3v10" stroke="currentColor" stroke-width="1"/><rect x="3.7" y="3" width="2.1" height="5.6" fill="currentColor"/><rect x="6.95" y="3" width="2.1" height="5.6" fill="currentColor"/><rect x="10.2" y="3" width="2.1" height="5.6" fill="currentColor"/></svg>';
  // 楽器の切り替え（プルダウン）: ギター / ピアノ / ウクレレ
  const INST_ORDER = ['guitar', 'piano', 'ukulele'];
  const INST_LABEL = { guitar: 'ギター', piano: 'ピアノ', ukulele: 'ウクレレ' };
  const INST_ICON = { guitar: ICON_GUITAR, piano: ICON_PIANO, ukulele: ICON_UKE };
  const instNow = () => (isPiano() ? 'piano' : isUke() ? 'ukulele' : 'guitar');
  function setInstrument(k) {
    if (!INST_ORDER.includes(k) || k === instNow()) return;
    instrument = k;
    try { chrome.storage.sync.set({ instrument }); } catch (e) { /* noop */ }
    refreshAll();
  }
  swInst.addEventListener('click', () => openMenu(swInst));
  swDeg.addEventListener('click', () => {
    degColor = !degColor;
    try { chrome.storage.sync.set({ degColor }); } catch (e) { /* noop */ }
    refreshAll();
  });
  swLink.addEventListener('click', () => {
    smooth = !smooth;
    try { chrome.storage.sync.set({ smooth }); } catch (e) { /* noop */ }
    refreshAll();
  });
  let scrollLock = true;
  const swTpv = swRoot.querySelector('.tpv');
  const swAudio = swRoot.querySelector('button.audio');
  let transpose = 0;       // ChordTube の移調（半音）
  let pitchAudio = true;   // 音も移調するか
  let pitchStatus = 'ok';
  let pitchEngine = null;
  let lastPath = location.pathname;

  function paintSwitch() {
    swButtons.forEach((b) => {
      const on = b.dataset.v === currentMode();
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    swWrap.classList.toggle('disabled', !enabled);
    swLink.classList.toggle('on', !!smooth);
    swLink.setAttribute('aria-pressed', String(!!smooth));
    swLink.title = `つなぎ：${smooth ? 'オン' : 'オフ'}\n前後のコードへ手が移りやすい形・ベースがなめらかに動く形を自動で選びます（自分で選んだ形はそのまま）`;
    swInst.querySelector('.ii').innerHTML = INST_ICON[instNow()];
    swInst.title = `楽器：${INST_LABEL[instNow()]}（押すと選べます）`;
    swInst.setAttribute('aria-label', `楽器：${INST_LABEL[instNow()]}`);
    swWrap.classList.toggle('piano', isPiano());
    swWrap.classList.toggle('uke', isUke());
    swSimp.classList.toggle('on', !!simpleT);
    swSimp.setAttribute('aria-pressed', String(!!simpleT));
    swSimp.title = `テンション省略：${simpleT ? 'オン' : 'オフ'}\n9th・11th・13th・add9 などを外し、7th までのコードとして押さえ方を表示します（例: CM9 → CM7、Am11 → Am7、Fadd9 → F）\nもとのコード名は横に小さく表示します。ギター・ウクレレのとき`;
    swDeg.classList.toggle('on', !!degColor);
    swDeg.setAttribute('aria-pressed', String(!!degColor));
    swDeg.title = `度数の色分け（試験中）：${degColor ? 'オン' : 'オフ'}\n3度・5度・7度・6度・9度・11度・13度を色で表示し、一覧の図ではほかの場所の構成音もうっすら表示します`;
    swLock.classList.toggle('on', !!scrollLock);
    swLock.setAttribute('aria-pressed', String(!!scrollLock));
    swCapoV.textContent = String(capoNow());
    swCapoV.classList.toggle('moved', capoNow() !== 0);
    swTuneV.textContent = tuneNow() || dropNow() ? TUNE_LABEL[tuneVal()] : ''; // レギュラーのときは「調弦」だけ
    const best = capoRec && capoRec.length ? capoRec[0].capo : null;
    swCapoDd.title = 'カポの位置を一覧から選びます' + (best !== null ? `\nおすすめ（ローコードで弾きやすい位置）: ${best === 0 ? 'なし' : best}` : '');
    swKtrV.textContent = fmtKtr(ktrNow());
    swKtrV.classList.toggle('moved', ktrNow() !== 0);
    swKtrDd.title = 'トランスポーズの値を一覧から選びます' + (isPiano() && best !== null ? `\nおすすめ（黒鍵が少ない形になる設定）: ${fmtKtr(best)}` : '');
    if (menuFor) { const h = menuItems(menuFor); if (h !== swMenu.innerHTML) swMenu.innerHTML = h; } // 開いている間に変わったら一覧も合わせる
    swTpv.textContent = transpose > 0 ? `+${transpose}` : String(transpose);
    swTpv.classList.toggle('moved', transpose !== 0);
    swAudio.classList.toggle('on', !!pitchAudio);
    swAudio.setAttribute('aria-pressed', String(!!pitchAudio));
    const warn = pitchAudio && transpose !== 0 && pitchStatus === 'blocked';
    swAudio.classList.toggle('warn', warn);
    const engineName = pitchEngine === 'signalsmith' ? '高音質エンジン（Signalsmith Stretch）' : pitchEngine === 'basic' ? '標準エンジン' : '';
    swAudio.title = warn
      ? '動画の音の移調を始めるには、動画の画面を一度クリックしてください（ブラウザの制限）'
      : `動画も移調する：${pitchAudio ? 'オン' : 'オフ'}` + (engineName ? `\n使用中: ${engineName}` : '');
  }

  // ---------- 移調（ChordTube の設定パネルの −/＋ を見えないところで押す） ----------
  // 2026年12月の ChordTube の更新で、ボタンの名前が「表示設定」→「移調・表記と音の設定」、
  // 移調の −/＋ が「-1/+1」→「半音下げる/半音上げる」、値の表示が「±0」→「移調」（0 のとき）・「+2 ↺」に変わった。
  // 古い形にも新しい形にも合うように探す。
  const visibleEl = (el) => !!el && el.getClientRects().length > 0;
  const settingsButton = () =>
    [...document.querySelectorAll('button[data-guide="settings"], button[aria-label="移調・表記と音の設定"], button[aria-label="表示設定"]')].find(visibleEl) || null;
  const tpGroup = () => document.querySelector('[role=dialog] [role=group][aria-label="移調"]');
  const panelStep = (d) => {
    const g = tpGroup();
    if (g) return g.querySelector(`button[aria-label="${d > 0 ? '半音上げる' : '半音下げる'}"]`);
    return document.querySelector(`[role=dialog] button[aria-label="${d > 0 ? '+1' : '-1'}"]`);
  };
  const readPanelValue = () => {
    const g = tpGroup();
    if (g) {
      // 真ん中のボタン：aria-label「移調 2、移調を解除して…」／文字「+2 ↺」。0 のときは「移調」だけ
      const mid = g.querySelector('button[aria-label^="移調"]') || g.querySelector('button:nth-child(2)');
      if (!mid) return null;
      const m = ((mid.getAttribute('aria-label') || '') + ' ' + mid.textContent).replace(/[−－]/g, '-').match(/[+-]?\d+/);
      return m ? parseInt(m[0], 10) : 0;
    }
    const plus = panelStep(1);
    const v = plus && plus.previousElementSibling ? parseInt(plus.previousElementSibling.textContent.replace('±', ''), 10) : NaN;
    return Number.isFinite(v) ? v : null;
  };
  // 設定パネルがほかのタブ（ジャンル・関連曲）を開いているときは「表記と音」に切り替える
  const showNotationTab = () => {
    const d = document.querySelector('[role=dialog]');
    const tab = d && [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === '表記と音');
    if (tab) tab.click();
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let busy = false;
  async function stepTranspose(d) {
    if (busy || (d !== 1 && d !== -1)) return;
    busy = true;
    let hideStyle = null;
    let opened = false;
    try {
      if (!panelStep(d)) {
        const sb = settingsButton();
        if (!sb) return;
        hideStyle = document.createElement('style');
        hideStyle.textContent = '[role=dialog]{visibility:hidden !important;}';
        document.head.appendChild(hideStyle);
        sb.click();
        opened = true;
        for (let i = 0; i < 20 && !panelStep(d); i++) {
          if (i === 6) showNotationTab();
          await sleep(25);
        }
      }
      const b = panelStep(d);
      if (!b || b.disabled) return;
      b.click();
      await sleep(30);
      const v = readPanelValue();
      if (v !== null) transpose = v;
      if (opened) {
        const close = document.querySelector('[role=dialog] button[aria-label="閉じる"]');
        (close || settingsButton())?.click();
        await sleep(60);
      }
    } finally {
      if (hideStyle) hideStyle.remove();
      busy = false;
      paintSwitch();
      sendPitch();
    }
  }
  // 移調のボタンだけ（カポ・調弦の −／＋ は表示だけを変えるので、ChordTube の移調や動画の音には触れない）
  swRoot.querySelectorAll('button.tpb[data-d]').forEach((b) =>
    b.addEventListener('click', () => stepTranspose(Number(b.dataset.d))));

  swAudio.addEventListener('click', () => {
    pitchAudio = !pitchAudio;
    paintSwitch();
    sendPitch();
    try { chrome.storage.sync.set({ pitchAudio }); } catch (e) { /* noop */ }
  });

  // ---------- 動画の音へ移調を伝える（YouTube 埋め込みの中の ytpitch.js が受け取る） ----------
  function sendPitch() {
    if (!isSongPage()) return;
    const n = pitchAudio ? transpose : 0;
    if (n === 0) document.documentElement.dataset.ctAudioShift = '0';
    document.querySelectorAll('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]').forEach((f) => {
      try { f.contentWindow.postMessage({ __ctPitch: n }, new URL(f.src).origin); } catch (e) { /* noop */ }
    });
  }
  window.addEventListener('message', (e) => {
    if (!/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(e.origin)) return;
    if (!e.data || typeof e.data.__ctPitchStatus !== 'string') return;
    // 音の遅れぶん、コード表示の時刻をずらす（follow-main.js が読む）
    // （一度移調すると、0 に戻しても動画の音は拡張の通り道を通るので、その遅れも合わせる）
    const delay = typeof e.data.delay === 'number' ? e.data.delay : 0;
    document.documentElement.dataset.ctAudioDelay = String(delay);
    // 実際に動画の音をずらしている半音数（chordsound-main.js がコードの音を合わせる）
    document.documentElement.dataset.ctAudioShift = String(delay > 0 && typeof e.data.semitones === 'number' ? e.data.semitones : 0);
    if (pitchStatus !== e.data.__ctPitchStatus || pitchEngine !== e.data.engine) {
      pitchStatus = e.data.__ctPitchStatus;
      pitchEngine = e.data.engine;
      paintSwitch();
    }
  });

  // パネルで直接移調したときも表示を合わせる／曲が変わったら 0 に戻す
  function syncTranspose() {
    if (location.pathname !== lastPath) { lastPath = location.pathname; transpose = 0; paintSwitch(); }
    if (busy) return;
    const v = readPanelValue();
    if (v !== null && v !== transpose) { transpose = v; paintSwitch(); sendPitch(); }
  }
  new MutationObserver(syncTranspose).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(() => { syncTranspose(); sendPitch(); }, 2000);

  swLock.addEventListener('click', () => {
    scrollLock = !scrollLock;
    paintSwitch();
    try { chrome.storage.sync.set({ scrollLock }); } catch (e) { /* noop */ }
  });

  swButtons.forEach((b) => b.addEventListener('click', () => {
    setMode(b.dataset.v);   // この曲のモードとして覚える
    shownKey = null;
    paintSwitch();
  }));

  // 画面下の固定バー（再生コントロールなど）に重ならない位置へ
  let panelPos = 'top'; // 'top'（右上・上のメニューの下）/ 'bottom'（右下・再生バーの上）
  try {
    chrome.storage.sync.get({ panelPos: 'top' }, (v) => { panelPos = v.panelPos; placeSwitch(); });
    chrome.storage.onChanged.addListener((ch) => { if (ch.panelPos) { panelPos = ch.panelPos.newValue || 'top'; placeSwitch(); } });
  } catch (e) { /* noop */ }

  // つまみでドラッグして動かした位置（画面の右端からの距離と上端からの距離）。null なら右上／右下の決まった位置
  let panelXY = null;
  try {
    chrome.storage.sync.get({ panelXY: null }, (v) => { panelXY = v.panelXY; placeSwitch(); });
    chrome.storage.onChanged.addListener((ch, area) => { if (area === 'sync' && ch.panelXY) { panelXY = ch.panelXY.newValue || null; placeSwitch(); } });
  } catch (e) { /* noop */ }
  // 画面からはみ出さないように収める
  function clampXY(xy) {
    const r = sw.getBoundingClientRect();
    const w = r.width || 300, h = r.height || 40;
    return {
      right: Math.max(0, Math.floor(Math.min(innerWidth - w, xy.right))),
      top: Math.max(0, Math.floor(Math.min(innerHeight - h, xy.top))),
    };
  }
  const grip = swRoot.querySelector('.grip');
  let drag = null;
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = sw.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, x0: e.clientX, y0: e.clientY, moved: false };
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('dragging');
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 3) return; // クリックだけでは動かさない
    drag.moved = true;
    panelXY = clampXY({ right: innerWidth - (e.clientX - drag.dx) - drag.w, top: e.clientY - drag.dy });
    placeSwitch();
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    grip.classList.remove('dragging');
    if (moved) { try { chrome.storage.sync.set({ panelXY }); } catch (err) { /* noop */ } }
  };
  grip.addEventListener('pointerup', endDrag);
  grip.addEventListener('pointercancel', endDrag);
  grip.addEventListener('dblclick', () => {
    panelXY = null;
    try { chrome.storage.sync.remove('panelXY'); } catch (err) { /* noop */ }
    placeSwitch();
  });

  function placeSwitch() {
    if (panelXY) {
      const xy = clampXY(panelXY);
      sw.style.bottom = 'auto';
      sw.style.right = `${xy.right}px`;
      sw.style.top = `${xy.top}px`;
      return;
    }
    sw.style.right = '16px';
    if (panelPos === 'top') {
      // ページ上部のヘッダー／スクロールで出てくるメニューバーの、すぐ下に置く
      let top = 0;
      const header = document.querySelector('header');
      if (header) top = Math.max(top, header.getBoundingClientRect().bottom);
      const topBar = document.querySelector('[data-top-bar]');
      if (topBar) top = Math.max(top, topBar.getBoundingClientRect().bottom);
      sw.style.bottom = 'auto';
      sw.style.top = `${Math.round(Math.max(0, top) + 10)}px`;
      return;
    }
    sw.style.top = 'auto';
    let bottom = 0;
    for (const el of document.querySelectorAll('body > *, body > * > *')) {
      if (el === sw || el === host) continue;
      const st = getComputedStyle(el);
      if (st.position !== 'fixed' || st.display === 'none' || st.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.width > innerWidth * 0.5 && r.bottom >= innerHeight - 2 && r.top > innerHeight / 2) {
        bottom = Math.max(bottom, innerHeight - r.top);
      }
    }
    sw.style.bottom = `${Math.round(bottom + 12)}px`;
  }

  function updateSwitchVisibility() {
    const show = isSongPage();
    sw.style.display = show ? '' : 'none';
    if (!show) hide();
  }
  function mountSwitch() {
    if (!sw.isConnected) (document.body || document.documentElement).appendChild(sw);
    updateSwitchVisibility();
    scheduleSync(); // ページ遷移（再読み込みなし）でも小節の図の表示/非表示を合わせる
    paintSwitch();
    placeSwitch();
  }
  mountSwitch();
  setInterval(mountSwitch, 1500); // SPAのページ遷移や下部バーの出入りに追従
  addEventListener('resize', placeSwitch);
  // メニューバーが出入りする動きに合わせて、毎フレーム位置を合わせる（右上のとき）
  (function follow() {
    if (!panelXY && panelPos === 'top' && sw.isConnected && sw.style.display !== 'none') placeSwitch();
    requestAnimationFrame(follow);
  })();
  try {
    chrome.storage.onChanged.addListener((ch) => {
      if (ch.scrollLock) scrollLock = ch.scrollLock.newValue;
      if (ch.pitchAudio) { pitchAudio = ch.pitchAudio.newValue; sendPitch(); }
      setTimeout(paintSwitch, 0);
    });
    chrome.storage.sync.get({ enabled: true, scrollLock: true, pitchAudio: true }, (v) => {
      enabled = v.enabled; scrollLock = v.scrollLock; pitchAudio = v.pitchAudio; paintSwitch();
    });
  } catch (e) { /* noop */ }
})();
