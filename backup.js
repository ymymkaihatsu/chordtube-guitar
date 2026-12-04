// バックアップ（書き出し・読み込み）
// chrome.storage.sync（設定・いつもの形・自分の形）と chrome.storage.local（曲ごとのデータ）を、まとめて1つの JSON にする。
const $ = (id) => document.getElementById(id);
const APP = 'chordform-for-chordtube';
const FORMAT = 1;

const get = (area) => new Promise((res) => chrome.storage[area].get(null, (v) => res(v || {})));
const set = (area, obj) => new Promise((res) => chrome.storage[area].set(obj, () => res(chrome.runtime.lastError ? chrome.runtime.lastError.message : null)));

function summarize(sync, local) {
  const all = Object.assign({}, sync, local);
  let mine = 0, always = 0;
  const songs = new Set();
  Object.keys(all).forEach((k) => {
    if (/^my[a-z]?:/.test(k) && Array.isArray(all[k])) mine += all[k].length;
    else if (/^vp[a-z]{0,2}:/.test(k)) always++;
    const m = k.match(/^(?:pin|song|mode|capo|tune|drop|ktr)[a-z]{0,2}:(.+)$/);
    if (m) songs.add(m[1]);
  });
  return { mine, always, songs: songs.size };
}
function statsHTML(s) {
  return `<span class="stat"><b>${s.mine}</b>自分の形</span><span class="stat"><b>${s.always}</b>いつもの形</span><span class="stat"><b>${s.songs}</b>曲ぶんの設定</span>`;
}
function showMsg(el, text, ok) {
  el.textContent = text;
  el.className = `msg ${ok ? 'ok' : 'err'}`;
}

async function refreshStats() {
  const [sync, local] = await Promise.all([get('sync'), get('local')]);
  $('stats').innerHTML = statsHTML(summarize(sync, local));
}

// ---- 書き出す ----
$('export').addEventListener('click', async () => {
  const [sync, local] = await Promise.all([get('sync'), get('local')]);
  const data = { app: APP, format: FORMAT, version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), sync, local };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chordform-backup-${ymd}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  showMsg($('exportMsg'), `${a.download} を保存しました（ダウンロードフォルダ）。`, true);
});

// ---- 読み込む ----
let pending = null;
$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  const f = $('file').files[0];
  $('file').value = '';
  pending = null;
  $('import').hidden = true;
  $('fileStats').hidden = true;
  $('importMsg').textContent = '';
  if (!f) return;
  let data;
  try { data = JSON.parse(await f.text()); } catch (e) { data = null; }
  if (!data || data.app !== APP || typeof data.sync !== 'object' || typeof data.local !== 'object') {
    showMsg($('importMsg'), 'このファイルは、この拡張機能のバックアップではないようです。', false);
    return;
  }
  if (data.format > FORMAT) {
    showMsg($('importMsg'), 'このファイルは新しい版で書き出されています。拡張機能を最新にしてから読み込んでください。', false);
    return;
  }
  pending = data;
  $('fileStats').innerHTML = statsHTML(summarize(data.sync, data.local)) + `<span class="stat">${data.version ? `版 ${data.version} · ` : ''}${data.exportedAt ? new Date(data.exportedAt).toLocaleString('ja-JP') : ''}</span>`;
  $('fileStats').hidden = false;
  $('import').hidden = false;
});

$('import').addEventListener('click', async () => {
  if (!pending) return;
  const data = pending;
  // 同期の保存場所に入れる。容量を超えたら、入らない分は端末内（local）に入れる
  let spilled = 0;
  const err = await set('sync', data.sync);
  if (err) {
    for (const [k, v] of Object.entries(data.sync)) {
      if (await set('sync', { [k]: v })) { await set('local', { [k]: v }); spilled++; }
    }
  }
  const lerr = await set('local', data.local);
  pending = null;
  $('import').hidden = true;
  if (lerr) { showMsg($('importMsg'), `一部を読み込めませんでした（${lerr}）。`, false); return; }
  showMsg($('importMsg'), `読み込みました。開いている ChordTube のページは再読み込みしてください。${spilled ? `（同期の容量を超えた ${spilled} 件は、この PC の中だけに保存しました）` : ''}`, true);
  refreshStats();
});

refreshStats();
