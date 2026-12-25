/* =====================================================================
 * 画面。通信(api) → データ(DB) → 各画面(V.xxx) の順に並んでいます。
 * ===================================================================== */
(function () {
'use strict';
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => Number(n || 0).toLocaleString('ja-JP');
const pct = x => x == null ? '－' : (Math.floor(x * 1000 + 1e-9) / 10).toFixed(1) + '%';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const TODAY = (() => { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10); })();
const jd = d => `${+d.slice(5, 7)}/${+d.slice(8)}（${L.wday(d)}）`;
const era = d => `令和${+d.slice(0, 4) - 2018}年${+d.slice(5, 7)}月${+d.slice(8, 10)}日`;
const hmin = m => { const s = m < 0 ? '−' : ''; m = Math.abs(Math.round(m)); return `${s}${Math.floor(m / 60)}時間${m % 60 ? (m % 60) + '分' : ''}`; };
const API = (window.APP_CONFIG || {}).apiUrl || '', DEMO = !API;
let KEY = '', ME = null, DB = {}, IX = null, dirty = false;
const S = { view: 'home', date: TODAY, ym: TODAY.slice(0, 7), course: '', tab: 'day', table: 'コース', open: '' };

/* ---------- 通信 ---------- */
async function rpc(method, args) {
  if (DEMO) return demoServer(method, args || {});
  for (let i = 0; i < 2; i++) {
    const n = uid();
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 45000);
    let j;
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ method, args: args || {}, auth: KEY, n }), signal: ctl.signal });
      j = await res.json();
    } catch (e) { throw new Error('サーバーにつながりません。通信を確認して、もう一度お試しください'); } finally { clearTimeout(tm); }
    if (j.n !== n) { if (method === 'bootstrap' || method === 'users') continue; throw new Error('保存の結果を確認できませんでした。読み込み直して確かめてください'); }
    if (!j.ok) throw new Error(j.error);
    return j.result;
  }
  throw new Error('サーバーの応答を確認できませんでした');
}
function demoServer(m, a) {
  const D = window.DEMO, now = 'いま';
  const wr = (t, rows) => rows.map(r => { const l = D[t] = D[t] || [], i = l.findIndex(x => x.ID === r.ID), o = Object.assign({}, i >= 0 ? l[i] : {}, r, { '版番号': String(L.num((i >= 0 ? l[i] : {})['版番号']) + 1), '更新日時': now }); i >= 0 ? l[i] = o : l.push(o); return Object.assign({}, o); });
  if (m === 'bootstrap') return { user: { id: 'u1', name: '見本 管理者', role: S.demoRole || 'admin', courses: ['jimu2', 'pc'] }, tables: JSON.parse(JSON.stringify(D)) };
  if (m === 'save') return { rows: wr(a.table, a.rows) };
  if (m === 'users') return D['利用者'];
  if (m === 'saveUser') { wr('利用者', [a.row]); return D['利用者']; }
  if (m === 'issueKey') return { key: '見本なので発行されません' };
}
const TBL = ['コース', '訓練生', '科目', '日程', '出欠', '届出計画', '届出日程', '講師', '手当追加', '貸館', '委託実績', '日報', '月次繰越', '設定', '科目マスター', '単価マスター', '手当データ', '待機者', '募集', '採算', '教材', '修了者'];
async function load() { const r = await rpc('bootstrap'); ME = r.user; DB = r.tables; TBL.forEach(t => DB[t] = DB[t] || []); IX = L.index(DB); dirty = false; }
/* 1回の送信は60KBまで（Apps Scriptに大きい本文を送ると消えることがあるため） */
async function save(table, rows) {
  const enc = new TextEncoder(), packs = [[]]; let size = 0;
  rows.forEach(r => { const n = enc.encode(JSON.stringify(r)).length; if (size + n > 55000 || packs[packs.length - 1].length >= 200) { packs.push([]); size = 0; } packs[packs.length - 1].push(r); size += n; });
  for (const p of packs) if (p.length) {
    const res = await rpc('save', { table, rows: p });
    res.rows.forEach(o => { const i = DB[table].findIndex(x => x.ID === o.ID); i >= 0 ? DB[table][i] = o : DB[table].push(o); });
  }
  IX = L.index(DB);
}
let tt; function toast(m, ng) { const t = $('#toast'); t.textContent = m; t.className = 'on' + (ng ? ' ng' : ''); clearTimeout(tt); tt = setTimeout(() => t.className = '', ng ? 7000 : 2600); }
const clean = e => String(e && e.message || e).replace(/^\[[A-Z]+\]\s*/, '');
async function act(btn, fn, done) {
  if (btn) btn.disabled = true;
  try { await fn(); dirty = false; if (done) toast(done); render(); }
  catch (e) { toast(clean(e), true); if (btn) btn.disabled = false; }
}
const setting = id => ((DB['設定'] || []).find(r => r.ID === id) || {})['値'] || '';
const courses = (f) => L.live(DB['コース']).filter(f || (() => true)).sort((a, b) => L.num(a['表示順']) - L.num(b['表示順']));
const cname = id => (IX.course[id] || {})['名称'] || id;
const opt = (list, v, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + (v && !list.some(x => (x[0] || x) === v) ? `<option selected>${esc(v)}</option>` : '') + list.map(x => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`; }).join('');
const ROOMS = L.TRAIN_ROOMS.concat(L.KEN_ROOMS);
const teachers = () => L.live(DB['講師']).map(t => t['氏名']);

/* ---------- 入力ダイアログ ---------- */
function form(title, fields, row, onSave, extra) {
  const d = document.createElement('dialog');
  const F = f => { const v = row[f.k] == null ? (f.v || '') : row[f.k];
    const a = `name="${esc(f.k)}" id="f-${esc(f.k)}"${f.req ? ' required' : ''}`;
    if (f.t === 'sel') return `<select ${a}>${opt(f.o, v, f.blank)}</select>`;
    if (f.t === 'chk') return `<input type="checkbox" ${a} style="width:22px;min-height:22px"${L.on(v) ? ' checked' : ''}>`;
    if (f.t === 'area') return `<textarea ${a}>${esc(v)}</textarea>`;
    if (f.t === 'multi') return `<div class="bar" style="margin:0">${f.o.map(o => `<label style="display:inline-flex;gap:4px;align-items:center;margin:0"><input type="checkbox" data-m="${esc(f.k)}" value="${esc(o)}" style="width:18px;min-height:18px"${L.split(v).includes(o) ? ' checked' : ''}>${esc(o)}</label>`).join('')}</div>`;
    return `<input type="${f.t || 'text'}" ${a} value="${esc(v)}"${f.t === 'number' ? ' min="0" inputmode="numeric"' : ''}>`; };
  d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3><div id="dm"></div><div class="grid">${fields.map(f => `<div class="f${f.w ? ' w' : ''}"><label for="f-${esc(f.k)}">${esc(f.l || f.k)}</label>${F(f)}</div>`).join('')}</div>
   <div class="bar" style="margin:16px 0 0"><button class="btn p" value="ok">保存する</button><button class="btn" type="button" data-x>やめる</button><span class="sp"></span>${extra ? `<button class="btn d" type="button" data-del>${esc(extra.label)}</button>` : ''}</div></form>`;
  document.body.append(d); d.showModal();
  const close = () => { d.close(); d.remove(); };
  $('[data-x]', d).onclick = close; d.addEventListener('cancel', () => setTimeout(() => d.remove()));
  const values = () => { const o = Object.assign({}, row); fields.forEach(f => { if (f.t === 'multi') o[f.k] = $$('[data-m]', d).filter(x => x.dataset.m === f.k && x.checked).map(x => x.value).join('、'); else { const e = d.querySelector(`[name="${CSS.escape(f.k)}"]`); o[f.k] = f.t === 'chk' ? (e.checked ? '1' : '') : e.value.trim(); } }); return o; };
  if (onSave.watch) { const w = () => $('#dm', d).innerHTML = onSave.watch(values()) || ''; d.addEventListener('input', w); w(); }
  $('form', d).onsubmit = async e => { e.preventDefault(); const b = $('.btn.p', d); b.disabled = true; try { await (onSave.save || onSave)(values()); close(); toast('保存しました'); render(); } catch (x) { toast(clean(x), true); b.disabled = false; } };
  if (extra) $('[data-del]', d).onclick = async () => { if (!confirm(extra.confirm)) return; try { await extra.run(); close(); toast(extra.done || '削除しました'); render(); } catch (x) { toast(clean(x), true); } };
}
const del = (t, row) => ({ label: '削除', confirm: 'この行を削除します。よろしいですか？', run: () => save(t, [Object.assign({}, row, { '削除': '1' })]) });

/* ---------- 部品 ---------- */
const dateBar = extra => `<div class="bar noprint"><button class="btn" data-d="-1" aria-label="前の日">◀</button><input type="date" id="date" value="${S.date}" aria-label="日付"><button class="btn" data-d="1" aria-label="次の日">▶</button><button class="btn" data-d="0">今日</button><b>${jd(S.date)}</b><span class="sp"></span>${extra || ''}</div>`;
const monthBar = extra => `<div class="bar noprint"><button class="btn" data-m="-1" aria-label="前の月">◀</button><input type="month" id="ym" value="${S.ym}" aria-label="年月"><button class="btn" data-m="1" aria-label="次の月">▶</button><span class="sp"></span>${extra || ''}</div>`;
const leave = () => !dirty || confirm('保存していない入力があります。このまま移動しますか？');
function bindDate() {
  const go = d => { if (!d) return; if (!leave()) { $('#date').value = S.date; return; } dirty = false; S.date = d; S.ym = d.slice(0, 7); render(); };
  if ($('#date')) $('#date').onchange = e => go(e.target.value);
  $$('[data-d]').forEach(b => b.onclick = () => go(+b.dataset.d ? L.addDays(S.date, +b.dataset.d) : TODAY));
  const gm = m => { if (m) { S.ym = m; render(); } };
  if ($('#ym')) $('#ym').onchange = e => gm(e.target.value);
  $$('[data-m]:not(input)').forEach(b => b.onclick = () => { const [y, m] = S.ym.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + +b.dataset.m, 1)); gm(t.toISOString().slice(0, 7)); });
}
const sessionsOn = d => courses(c => c['区分'] !== '委託').map(c => ({ c, ss: (IX.sess[c.ID + '|' + d] || []).slice().sort((a, b) => L.BANDS.indexOf(a['帯']) - L.BANDS.indexOf(b['帯'])) })).filter(x => x.ss.length);
const go = (v, o) => { if (!leave()) return; dirty = false; Object.assign(S, { view: v }, o || {}); render(); scrollTo(0, 0); };

const V = {};
/* ---------- ホーム ---------- */
V.home = () => {
  const todo = [], start = setting('start');
  const miss = {};
  L.live(DB['訓練生']).filter(t => t['在籍'] !== '0' && IX.course[t['コースID']]).forEach(t => L.schoolRate(DB, t.ID, TODAY, IX).missing.forEach(d => { (miss[t['コースID']] = miss[t['コースID']] || new Set()).add(d); }));
  Object.keys(miss).forEach(c => { const a = [...miss[c]].sort(); todo.push(['出欠', `${cname(c)}：出欠の未入力が${a.length}日あります（最初は${jd(a[0])}）`, 'att', a[0]]); });
  const un = L.live(DB['日程']).filter(s => s['日付'] <= TODAY && s['講師'].includes('/') && L.active(s));
  un.forEach(s => todo.push(['講師', `${cname(s['コースID'])} ${jd(s['日付'])} ${s['帯']}：来た講師が決まっていません（${s['講師']}）`, 'att', s['日付']]));
  todo.unshift(...X.todo());
  const al = L.filingAlerts(DB, TODAY, IX), byC = {};
  al.forEach(a => (byC[a.course] = byC[a.course] || []).push(a));
  const day = sessionsOn(TODAY), ita = courses(c => c['区分'] === '委託' && c['状態'] !== '終了'), done = L.live(DB['委託実績']).filter(r => r['日付'] === TODAY).map(r => r['コースID']);
  const risk = L.live(DB['訓練生']).filter(t => t['在籍'] !== '0' && IX.course[t['コースID']]).map(t => ({ t, r: L.schoolRate(DB, t.ID, TODAY, IX) })).filter(x => x.r.total && x.r.left < 24 && x.r.absent > 0).sort((a, b) => a.r.left - b.r.left);
  return `<h2>${jd(TODAY)}</h2>
  <div class="card"><h3>やること</h3>${todo.length ? `<ul class="todo">${todo.slice(0, 12).map(t => `<li><span class="tag wa">${t[0]}</span><span class="x">${esc(t[1])}</span><button class="btn s" data-go="${t[2]}" data-date="${t[3]}" data-rid="${esc(t[4] || '')}" data-cid="${esc(t[5] || '')}">開く</button></li>`).join('')}</ul>${todo.length > 12 ? `<p class="sub">ほか${todo.length - 12}件</p>` : ''}` : '<p class="sub">未入力はありません。</p>'}</div>
  ${al.length ? `<div class="card"><h3>変更届の確認</h3><p class="sub">これからの日程が、助成金センターに届け出た計画と違います。期限までに変更届を出さない分は、助成の対象外になるおそれがあります。</p>${Object.keys(byC).map(c => { const a = byC[c], dt = a.filter(x => x.type === '日付').length; return `<details><summary>${esc(cname(c))}：日付の違い${dt}日・科目の違い${a.length - dt}日（最も早い期限 ${jd(a[0].due)}）</summary><table>${a.map(x => `<tr><td>${jd(x.date)}</td><td><span class="tag ${x.type === '日付' ? 'ng' : 'wa'}">${x.type}</span> ${esc(x.text)}</td><td>期限 ${jd(x.due)}</td></tr>`).join('')}</table></details>`; }).join('')}</div>` : ''}
  <div class="card"><h3>今日の訓練</h3>${day.length ? `<div class="tw"><table><tr><th>コース</th><th>時間帯</th><th>科目</th><th>講師</th><th>教室</th></tr>${day.map(x => x.ss.map(s => `<tr><td>${esc(x.c['名称'])}</td><td>${s['帯']}</td><td>${esc(s['科目名'])}${L.active(s) ? '' : ' <span class="tag ng">中止</span>'}</td><td>${esc(s['講師'])}</td><td>${esc(s['教室'])}</td></tr>`).join('')).join('')}</table></div>` : '<p class="sub">長期・短期の訓練はありません。</p>'}
  ${ita.length ? `<p class="sub" style="margin:10px 0 0">委託訓練の人数：${ita.map(c => `${esc(c['名称'])} ${done.includes(c.ID) ? '<span class="tag ok">入力済み</span>' : '<span class="tag">未入力</span>'}`).join('　')}</p>` : ''}</div>
  ${risk.length ? `<div class="card"><h3>出席率に注意</h3><div class="tw"><table><tr><th>氏名</th><th>コース</th><th class="n">欠席率</th><th>あと休める時限</th></tr>${risk.map(x => `<tr><td>${esc(x.t['氏名'])}</td><td>${esc(cname(x.t['コースID']))}</td><td class="n">${(x.r.absentRate * 100).toFixed(2)}%</td><td><span class="tag ${x.r.left < 0 ? 'ng' : 'wa'}">${x.r.left < 0 ? '基準を超えています' : x.r.left + '時限'}</span></td></tr>`).join('')}</table></div></div>` : ''}`;
};

/* ---------- 出欠 ---------- */
const MK = { 0: '−', 1: '○', 2: '×', 3: '△' }, MN = { 0: '未入力', 1: '出席', 2: '欠席', 3: '遅刻・早退' };
let ATT = {};
V.att = () => {
  const list = sessionsOn(S.date); ATT = {};
  return `<h2>出欠</h2>${dateBar()}${list.length ? '' : '<div class="card"><p class="sub">この日の長期・短期の訓練はありません。</p></div>'}${list.map(({ c, ss }) => {
    const ps = L.periodsOf(ss), trs = (IX.trByCourse[c.ID] || []).filter(t => t['在籍'] !== '0');
    trs.forEach(t => { const a = IX.att[t.ID + '|' + S.date]; ATT[t.ID] = ((a && a['記号']) || '').padEnd(8, '0').split(''); });
    const sep = i => { const j = ps.findIndex(p => p.i === i); return j > 0 && ps[j].s !== ps[j - 1].s ? ' class="sep"' : ''; };
    return `<section class="card" data-c="${c.ID}"><h3>${esc(c['名称'])}</h3>
    ${ss.map(s => `<div class="sess" data-s="${esc(s.ID)}"><b>${s['帯']}</b><span class="t">${esc(s['科目名'])}（${s['時限']}時限）</span><select data-f="講師" aria-label="講師">${opt(teachers(), s['講師'], '講師なし')}</select><select data-f="教室" aria-label="教室">${opt(ROOMS, s['教室'], '校外など')}</select></div>`).join('')}
    <div class="bar"><button class="btn s" data-all="${c.ID}">未入力を全員出席にする</button><label><input type="checkbox" data-stop style="min-height:0"${ss.every(s => !L.active(s)) ? ' checked' : ''}> 訓練を中止した</label>
    <label><input type="checkbox" data-nopay style="min-height:0"${ss.every(s => s['手当'] === 'なし') ? ' checked' : ''}> 前日までに講師へ中止を連絡した（手当なし）</label></div>
    ${ps.length ? `<div class="tw"><table class="att"><tr><th>氏名</th>${ps.map(p => `<th${sep(p.i)}>${p.i + 1}限</th>`).join('')}</tr>${trs.map(t => `<tr data-t="${esc(t.ID)}"><td>${esc(t['氏名'])}</td>${ps.map(p => { const k = ATT[t.ID][p.i]; return `<td${sep(p.i)}><button class="pm k${k}" data-i="${p.i}" aria-label="${esc(t['氏名'])} ${p.i + 1}限 ${MN[k]}">${MK[k]}</button></td>`; }).join('')}</tr>`).join('')}</table></div><p class="sub">押すたびに ○出席 → ×欠席 → △遅刻・早退（出席扱い）→ −未入力 と変わります。</p>` : ''}
    <button class="btn p" data-save="${c.ID}">この科を保存する</button></section>`; }).join('')}`;
};
V.att.bind = () => {
  bindDate();
  const paint = b => { const t = b.closest('tr').dataset.t, k = ATT[t][+b.dataset.i]; b.className = 'pm k' + k; b.textContent = MK[k]; b.setAttribute('aria-label', b.getAttribute('aria-label').replace(/\S+$/, MN[k])); };
  $$('.pm').forEach(b => b.onclick = () => { const t = b.closest('tr').dataset.t, i = +b.dataset.i; ATT[t][i] = String((+ATT[t][i] + 1) % 4); dirty = true; paint(b); });
  $$('[data-all]').forEach(b => b.onclick = () => $$('.pm', b.closest('section')).forEach(p => { const t = p.closest('tr').dataset.t, i = +p.dataset.i; if (ATT[t][i] === '0') { ATT[t][i] = '1'; dirty = true; paint(p); } }));
  $$('.sess select,[data-stop],[data-nopay]').forEach(e => e.addEventListener('change', () => dirty = true));
  $$('[data-save]').forEach(b => b.onclick = () => act(b, async () => {
    const sec = b.closest('section'), cid = b.dataset.save, stop = $('[data-stop]', sec).checked, nopay = $('[data-nopay]', sec).checked;
    const ss = $$('.sess', sec).map(e => { const o = DB['日程'].find(x => x.ID === e.dataset.s), n = Object.assign({}, o); $$('select', e).forEach(q => n[q.dataset.f] = q.value); n['状態'] = stop ? '中止' : ''; n['手当'] = nopay ? 'なし' : stop ? '支給' : ''; return [o, n]; }).filter(([o, n]) => ['講師', '教室', '状態', '手当'].some(k => (o[k] || '') !== (n[k] || ''))).map(x => x[1]);
    const at = $$('tr[data-t]', sec).map(r => r.dataset.t).filter(t => { const a = IX.att[t + '|' + S.date], m = ATT[t].join(''); return m !== ((a && a['記号']) || '00000000').padEnd(8, '0'); })
      .map(t => Object.assign({ ID: `${t}-${S.date}`, 'コースID': cid, '訓練生ID': t, '日付': S.date, '備考': '' }, IX.att[t + '|' + S.date] || {}, { '記号': ATT[t].join('') }));
    if (ss.length) await save('日程', ss); if (at.length) await save('出欠', at);
  }, '保存しました'));
};

/* ---------- 日報 ---------- */
function nippoPaper(r) {
  const row = L.live(DB['日報']).find(x => x['日付'] === r.date) || {}, C = (a, b) => r.cells[a + '|' + b], cu = L.cumulative(DB, r.date, IX);
  const z = n => n ? yen(n) : '', all = f => L.BANDS.reduce((a, b) => a + f(b), 0);
  const catN = { '長期': '長期訓練', '短期': '短期訓練', '委託': '委託訓練', '研修講習': '研修・講習', '試験会場': '試験会場等', '会議': '会議等' };
  const roomRow = (rm, lab) => `<tr><th rowspan="2">${lab}</th>${L.BANDS.map(b => `<td>${esc((C(rm, b) || { names: [] }).names.join('・'))}</td>`).join('')}<td></td></tr><tr>${L.BANDS.map(b => `<td class="n">${z((C(rm, b) || {}).people)}</td>`).join('')}<td class="n">${z(all(b => (C(rm, b) || { people: 0 }).people))}</td></tr>`;
  const ken = rm => `<tr><th rowspan="5">${rm.replace('第', '第')}</th><th>利用者</th>${L.BANDS.map(b => `<td>${esc((C(rm, b) || { names: [] }).names.join('・'))}</td>`).join('')}<td></td></tr>
   <tr><th>利用時間</th>${L.BANDS.map(b => { const c = C(rm, b); return `<td>${c && c.from ? c.from + '-' + c.to : ''}</td>`; }).join('')}<td></td></tr>` + [['人数', 'people'], ['施設料', 'fee'], ['設備料', 'equip']].map(([l, k]) => `<tr><th>${l}</th>${L.BANDS.map(b => `<td class="n">${z((C(rm, b) || {})[k])}</td>`).join('')}<td class="n">${z(all(b => (C(rm, b) || { [k]: 0 })[k]))}</td></tr>`).join('');
  const s = r.sum;
  return `<div class="paper"><div class="np"><div class="hd"><div><b>教室利用状況（日報）</b><br>${era(r.date)}（${L.wday(r.date)}）　天候：${esc(row['天候'] || '')}</div><table class="stamp"><tr><th>事務局長</th><th colspan="2">担当</th></tr><tr><td></td><td></td><td></td></tr></table></div>
  <div class="cols"><div><h4>訓練棟</h4><table><tr><th style="width:21%">教室</th><th>午前</th><th>午後</th><th>夜間</th><th style="width:12%">合計</th></tr>${L.TRAIN_ROOMS.map(x => roomRow(x, x)).join('')}<tr><th>訓練棟 計</th>${L.BANDS.map(b => `<td class="n"><b>${s.train[b]}</b></td>`).join('')}<td class="n"><b>${all(b => s.train[b])}</b></td></tr><tr><th>訓練棟＋研修棟</th>${L.BANDS.map(b => `<td class="n"><b>${s.train[b] + s.ken[b]}</b></td>`).join('')}<td class="n"><b>${r.total}</b></td></tr></table></div>
  <div><h4>研修棟</h4><table><tr><th style="width:13%">教室</th><th style="width:14%"></th><th>午前</th><th>午後</th><th>夜間</th><th style="width:12%">合計</th></tr>${L.KEN_ROOMS.map(ken).join('')}
  <tr><th rowspan="2">情報コーナー</th><th>利用者</th>${L.BANDS.map(b => `<td>${r.infoWho[b].join('・')}</td>`).join('')}<td></td></tr><tr><th>人数</th>${L.BANDS.map(b => `<td class="n">${z(r.info[b])}</td>`).join('')}<td class="n">${z(all(b => r.info[b]))}</td></tr>
  ${[['研修棟 人数計', 'ken'], ['施設料合計', 'fee'], ['設備料合計', 'equip']].map(([l, k]) => `<tr><th colspan="2">${l}</th>${L.BANDS.map(b => `<td class="n"><b>${yen(s[k][b])}</b></td>`).join('')}<td class="n"><b>${yen(all(b => s[k][b]))}</b></td></tr>`).join('')}</table></div></div>
  <h4>利用内容別集計（人）</h4><table><tr><th></th>${L.CATS.map((c, i) => `<th>${catN[c]}</th>${i === 2 ? '<th>職業訓練 計</th>' : ''}`).join('')}<th>準則以外 計</th><th>合計</th></tr>${[['本日', r.catTotal], ['4月1日からの累計', cu.t]].map(([l, t]) => { const a = L.CATS.slice(0, 3).reduce((x, c) => x + t[c], 0), b = L.CATS.slice(3).reduce((x, c) => x + t[c], 0); return `<tr><th>${l}</th>${L.CATS.map((c, i) => `<td class="n">${yen(t[c])}</td>${i === 2 ? `<td class="n">${yen(a)}</td>` : ''}`).join('')}<td class="n">${yen(b)}</td><td class="n"><b>${yen(a + b)}</b></td></tr>`; }).join('')}</table>
  <h4>特記事項及び講習等</h4><div style="border:1px solid #333;padding:4px 6px;min-height:34px;white-space:pre-wrap">${esc(row['確定'] ? row['特記事項'] : L.autoNotes(DB, r.date))}</div></div></div>`;
}
V.nippo = () => {
  const tabs = `<div class="tabs noprint">${[['day', '1日分'], ['month', '1か月の集計']].map(([k, l]) => `<button data-tab="${k}" aria-pressed="${S.tab === k}">${l}</button>`).join('')}</div>`;
  if (S.tab === 'month') {
    const rs = L.monthReport(DB, S.ym, IX), t = (r, k) => L.BANDS.reduce((a, b) => a + r.sum[k][b], 0), bad = rs.filter(r => r.total !== r.catSum).length, tot = {};
    const cols = r => [...L.BANDS.map(b => r.sum.train[b]), t(r, 'train'), ...L.BANDS.map(b => r.sum.ken[b]), t(r, 'ken'), r.total, t(r, 'fee'), t(r, 'equip'), ...L.CATS.map(c => r.catTotal[c]), r.catSum];
    rs.forEach(r => cols(r).forEach((v, i) => tot[i] = (tot[i] || 0) + v));
    const w = rs.filter(r => r.date <= TODAY && r.warn.length);
    return `<h2 class="noprint">日報</h2>${tabs}${monthBar('<button class="btn p" data-xl>元の様式のExcelで保存</button><button class="btn" data-csv>CSVで保存</button><button class="btn" data-print>印刷する</button>')}
    ${S.ym < setting('start').slice(0, 7) ? '<div class="msg noprint">アプリで日報を作り始める前の月です。入っていないデータがあるため、報告済みの数字とは一致しません。</div>' : ''}
    ${bad ? `<div class="msg ng">教室別と種類別の合計が合わない日が${bad}日あります。</div>` : '<div class="msg in noprint">教室別と種類別の合計は、すべての日で一致しています。</div>'}
    ${w.length ? `<div class="msg noprint">確認が必要な日：${w.map(r => `<button class="btn s" data-go="nippo" data-date="${r.date}">${+r.date.slice(8)}日</button>`).join(' ')}</div>` : ''}
    <div class="paper"><div class="np"><div class="hd"><b>${S.ym.replace('-', '年')}月　利用人数・料金集計</b></div><table id="mt"><tr><th rowspan="2" style="width:58px">日</th><th colspan="4">訓練棟</th><th colspan="4">研修棟</th><th rowspan="2">合計</th><th rowspan="2" style="width:56px">施設料</th><th rowspan="2">設備料</th><th colspan="7">種類別</th></tr><tr>${['午前', '午後', '夜間', '計', '午前', '午後', '夜間', '計', '長期', '短期', '委託', '研修', '試験', '会議', '計'].map(x => `<th>${x}</th>`).join('')}</tr>${rs.map(r => `<tr><td>${+r.date.slice(8)}（${L.wday(r.date)}）</td>${cols(r).map(v => `<td class="n">${v ? yen(v) : ''}</td>`).join('')}</tr>`).join('')}<tr><th>合計</th>${Object.values(tot).map(v => `<td class="n"><b>${yen(v)}</b></td>`).join('')}</tr></table></div></div>`;
  }
  const r = L.dayReport(DB, S.date, IX), row = L.live(DB['日報']).find(x => x['日付'] === S.date) || {}, cu = L.cumulative(DB, S.date, IX);
  const w = r.warn.slice(); if (cu.lack.length) w.push(`累計に入っていない月があります：${cu.lack.join('、')}（設定の「月次繰越」に入力してください）`);
  const auto = L.autoNotes(DB, S.date);
  return `<h2 class="noprint">日報</h2>${tabs}${dateBar('<button class="btn" data-print>印刷する</button>')}
  ${w.length ? `<div class="msg noprint"><b>確認してください</b><ul>${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '<div class="msg in noprint">未入力や合計の不一致はありません。</div>'}
  <div class="card noprint"><div class="grid"><div class="f"><label for="we">天候</label><select id="we">${opt(['晴', '曇', '雨', '雪'], row['天候'], '選ぶ')}</select></div><div class="f w"><label for="no">特記事項（貸館の団体名と目的は自動で入ります）</label><textarea id="no">${esc(row['確定'] ? row['特記事項'] : auto)}</textarea></div></div><div class="bar" style="margin:10px 0 0"><button class="btn p" data-save>${row['確定'] ? '保存し直す' : '確認して保存する'}</button>${row['確定'] ? '<span class="tag ok">確認済み</span>' : ''}</div></div>${nippoPaper(r)}`;
};
V.nippo.bind = () => {
  bindDate(); $$('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); });
  const sv = $('[data-save]'); if (sv) sv.onclick = () => { const w = L.dayReport(DB, S.date, IX).warn.length; if (w && !confirm(`確認が必要な点が${w}件あります。このまま保存しますか？`)) return; act(sv, () => save('日報', [Object.assign({ ID: 'n-' + S.date, '日付': S.date }, DB['日報'].find(x => x.ID === 'n-' + S.date) || {}, { '天候': $('#we').value, '特記事項': $('#no').value, '確定': '1', '削除': '' })]), '保存しました'); };
  const xl = $('[data-xl]'); if (xl) xl.onclick = () => act(xl, () => EX.nippo(DB, S.ym), 'Excelを保存しました');
  const c = $('[data-csv]'); if (c) c.onclick = () => { const t = $$('#mt tr').slice(1).map(r => [...r.children].map(x => '"' + x.textContent.replace(/,/g, '') + '"').join(',')); t[0] = '"日",' + ['訓練棟午前', '訓練棟午後', '訓練棟夜間', '訓練棟計', '研修棟午前', '研修棟午後', '研修棟夜間', '研修棟計', '合計', '施設料', '設備料', '長期', '短期', '委託', '研修講習', '試験会場', '会議', '種類別計'].map(x => `"${x}"`).join(','); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t.join('\r\n')], { type: 'text/csv' })); a.download = `利用集計_${S.ym}.csv`; a.click(); };
};

/* ---------- 日程 ---------- */
V.plan = () => {
  const cs = courses(c => c['区分'] !== '委託'); if (!cs.some(c => c.ID === S.course)) S.course = (cs[0] || {}).ID;
  const days = Object.keys(IX.sess).filter(k => k.startsWith(S.course + '|')).map(k => k.split('|')[1]).sort(), ps = L.plansOf(DB, S.course), fd = {}; L.filedDays(DB, S.course).forEach(f => fd[f['日付']] = f);
  const last = ps[ps.length - 1], tot = days.reduce((a, d) => a + L.periodsOf(IX.sess[S.course + '|' + d]).length, 0);
  return `<h2>日程</h2><div class="bar"><select id="co" aria-label="コース">${cs.map(c => `<option value="${c.ID}"${c.ID === S.course ? ' selected' : ''}>${esc(c['名称'])}</option>`).join('')}</select><span class="sub">${days.length}日・${tot}時限</span><span class="sp"></span><button class="btn p" data-add>訓練日を追加</button></div>
  <div class="card"><h3>助成金センターへの届出計画</h3>${ps.length ? `<table><tr><th>版</th><th>提出日</th><th>支給申請に付ける版</th></tr>${ps.map(p => `<tr><td>${esc(p['版'])}</td><td>${era(p['提出日'])}</td><td>${p === last ? '<span class="tag ok">この版を付けます</span>' : ''}</td></tr>`).join('')}</table>` : '<p class="sub">届出はありません（助成金の計算をしないコース）。</p>'}
  <div class="bar" style="margin:10px 0 0"><button class="btn" data-file>${ps.length ? '変更届を出したので、今の日程を新しい版にする' : '今の日程を当初計画として登録する'}</button>${last ? '<button class="btn" data-pf>届出計画を印刷する</button>' : ''}</div></div>
  <div class="card tw"><table><tr><th>日付</th><th>午前</th><th>午後・夜間</th><th>講師</th><th>教室</th><th>届出との違い</th><th></th></tr>${days.map(d => { const ss = IX.sess[S.course + '|' + d].slice().sort((a, b) => L.BANDS.indexOf(a['帯']) - L.BANDS.indexOf(b['帯'])), am = ss.find(s => s['帯'] === '午前'), rest = ss.filter(s => s !== am), f = fd[d], act_ = ss.filter(L.active);
    let g = ''; if (ps.length) g = !f ? '<span class="tag ng">届出にない日</span>' : L.num(f['対象分']) === L.DAY_MIN && act_.length && !L.sameContent(f, act_) ? `<span class="tag wa">科目が違う</span><br><span class="sub">届出：${esc(f['午前'])}／${esc(f['午後'])}</span>` : '';
    return `<tr${d < TODAY ? ' style="color:#5b6b70"' : ''}><td style="white-space:nowrap">${jd(d)}${act_.length ? '' : '<br><span class="tag ng">中止</span>'}</td><td>${am ? esc(am['科目名']) : ''}</td><td>${rest.map(s => esc(s['科目名'])).join('<br>')}</td><td>${ss.map(s => esc(s['講師'])).filter((x, i, a) => x && a.indexOf(x) === i).join('<br>')}</td><td>${ss.map(s => esc(s['教室'])).filter((x, i, a) => x && a.indexOf(x) === i).join('<br>')}</td><td>${g}</td><td><button class="btn s" data-ed="${d}">変更</button></td></tr>`; }).join('')}${ps.length ? Object.keys(fd).filter(d => !days.includes(d)).map(d => `<tr><td>${jd(d)}</td><td colspan="4" class="sub">届出：${esc(fd[d]['午前'])}／${esc(fd[d]['午後'])}</td><td><span class="tag ng">訓練がない</span></td><td></td></tr>`).join('') : ''}</table></div>`;
};
V.plan.bind = () => {
  $('#co').onchange = e => { S.course = e.target.value; render(); };
  const cid = S.course, night = IX.course[cid]['時間帯'] === '夜', subs = L.live(DB['科目']).filter(s => s['コースID'] === cid), names = subs.map(s => s['科目名']), hasPlan = L.plansOf(DB, cid).length;
  const slots = night ? ['夜間'] : ['午前', '午後'];
  const edit = d0 => {
    const old = d0 ? IX.sess[cid + '|' + d0] : [], row = { '日付': d0 || '' }; let seq = {};
    slots.forEach(b => { const s = old.find(x => x['帯'] === b && !(seq[b])) || {}; seq[b] = s; row[b + '科目'] = s['科目名'] || ''; });
    const multi = old.length > slots.length;
    form(d0 ? `${jd(d0)} の変更` : '訓練日の追加', [{ k: '日付', t: 'date', req: 1 }].concat(multi ? [] : slots.map(b => ({ k: b + '科目', t: 'sel', o: names, blank: 'なし' }))), row, {
      watch: v => { let h = multi ? '<div class="msg in">この日は式などと重なっているため、日付だけ変更できます。</div>' : ''; if (!hasPlan || !v['日付']) return h; const dt = d0 && v['日付'] !== d0, sb = d0 && slots.some(b => (row[b + '科目'] || '') !== (v[b + '科目'] || '')); if (!dt && !sb && d0) return h; const due = L.changeDeadline(d0 || v['日付'], v['日付']); return h + `<div class="msg${due < TODAY ? ' ng' : ''}">助成金の変更届の期限は <b>${era(due)}（${L.wday(due)}）</b> です。${due < TODAY ? '期限を過ぎているため、この日は助成の対象外になるおそれがあります。' : ''}</div>`; },
      save: async v => {
        if (v['日付'] !== d0 && IX.sess[cid + '|' + v['日付']]) throw new Error('その日にはすでに訓練があります');
        const trs = (IX.trByCourse[cid] || []).filter(t => IX.att[t.ID + '|' + d0]); if (d0 && v['日付'] !== d0 && trs.length) throw new Error('出欠を入力済みの日は、日付を変えられません');
        const rows = [];
        if (multi) old.forEach(s => rows.push(Object.assign({}, s, { '日付': v['日付'] })));
        else slots.forEach(b => { const o = seq[b], n = v[b + '科目'], sb = subs.find(s => s['科目名'] === n) || {}; if (!n && !o.ID) return; if (!n) { rows.push(Object.assign({}, o, { '削除': '1' })); return; }
          rows.push(Object.assign({ ID: uid(), 'コースID': cid, '帯': b, '時限': night ? '3' : '4', '状態': '', '手当': '', '備考': '' }, o, { '日付': v['日付'], '科目名': n }, o['科目名'] === n ? {} : { '講師': sb['講師'] || '', '教室': sb['教室'] || IX.course[cid]['既定教室'] || '', '種別': sb['種別'] || '通常', '時限': sb['種別'] === '式' && night ? '1' : (night ? '3' : '4') })); });
        if (!rows.length) throw new Error('科目を選んでください'); await save('日程', rows);
      } }, d0 ? { label: 'この日を削除', confirm: `${jd(d0)} の訓練を日程から削除します。よろしいですか？`, run: () => { if ((IX.trByCourse[cid] || []).some(t => IX.att[t.ID + '|' + d0])) throw new Error('出欠を入力済みの日は削除できません。出欠の画面で「中止」にしてください'); return save('日程', old.map(s => Object.assign({}, s, { '削除': '1' }))); } } : null);
  };
  $('[data-add]').onclick = () => edit(''); $$('[data-ed]').forEach(b => b.onclick = () => edit(b.dataset.ed));
  $('[data-file]').onclick = () => form(hasPlan ? '変更届の登録' : '当初計画の登録', [{ k: '版', req: 1 }, { k: '提出日', t: 'date', req: 1 }], { '版': hasPlan ? '変更届 ' + (hasPlan) + '回目' : '当初計画', '提出日': TODAY }, { watch: () => '<div class="msg in">今の日程をそのまま控えとして保存します。提出日より後の訓練日から、この版で助成金の出席率を計算します。実際に提出した内容と同じか確かめてから登録してください。</div>', save: async v => {
    const pid = uid(), days = Object.keys(IX.sess).filter(k => k.startsWith(cid + '|')).map(k => k.split('|')[1]).sort();
    const rows = days.map(d => { const ss = IX.sess[cid + '|' + d].filter(L.active), g = b => (ss.find(s => s['帯'] === b) || {}), a = g('午前'), p = g('午後'), k = ss.map(s => s['種別']); if (!ss.length) return null; return { ID: pid + '-' + d, '計画ID': pid, '日付': d, '午前': a['科目名'] || (g('夜間')['科目名'] || ''), '午後': p['科目名'] || '', '対象分': String(k.includes('研修旅行') ? 0 : k.every(x => x === '式') ? 30 : L.DAY_MIN) }; }).filter(Boolean);
    await save('届出日程', rows); await save('届出計画', [{ ID: pid, 'コースID': cid, '版': v['版'], '提出日': v['提出日'], '備考': '' }]); } });
  const pf = $('[data-pf]'); if (pf) pf.onclick = () => { const p = L.plansOf(DB, cid).pop(), ds = L.live(DB['届出日程']).filter(r => r['計画ID'] === p.ID).sort((a, b) => a['日付'] < b['日付'] ? -1 : 1); show(`<div class="paper"><div class="np"><div class="hd"><b>${esc(cname(cid))}　訓練計画</b><span>${esc(p['版'])}（${era(p['提出日'])} 提出）</span></div><table><tr><th style="width:110px">訓練日</th><th>午前</th><th>午後</th><th style="width:110px">助成対象時間</th></tr>${ds.map(r => `<tr><td>${jd(r['日付'])}</td><td>${esc(r['午前'])}</td><td>${esc(r['午後'])}</td><td class="n">${L.num(r['対象分']) ? hmin(L.num(r['対象分'])) : '対象外'}</td></tr>`).join('')}<tr><th colspan="3">合計</th><td class="n"><b>${hmin(ds.reduce((a, r) => a + L.num(r['対象分']), 0))}</b></td></tr></table></div></div>`); };
};
function show(html, size) { pageSize(size); $('main').innerHTML = `<div class="bar noprint"><button class="btn" data-back>◀ 戻る</button><button class="btn p" data-print>印刷する</button></div>${html}`; common(); $('[data-back]').onclick = render; scrollTo(0, 0); }

/* 様式ごとに用紙の大きさを変える */
function pageSize(size) { let s = $('#ps'); if (!s) { s = document.createElement('style'); s.id = 'ps'; document.head.append(s); } s.textContent = size ? `@media print{@page{size:${size};margin:0}main{padding:0!important}}` : ''; document.body.classList.toggle('fullpage', !!size); }

/* ---------- 出席率 ---------- */
V.rate = () => {
  const cs = courses(c => c['区分'] !== '委託');
  return `<h2>出席率</h2><div class="bar"><label>事業主向け様式の月 <input type="month" id="ym" value="${S.ym}"></label><button class="btn" data-ownall>長期訓練の全員分を作る</button></div>
  ${cs.map(c => { const trs = (IX.trByCourse[c.ID] || []); if (!trs.length) return ''; const ps = L.plansOf(DB, c.ID).length, long = c['区分'] === '長期';
    return `<section class="card"><h3>${esc(c['名称'])}</h3><div class="tw"><table><tr><th>氏名</th><th>事業所</th><th class="n">欠席／全時限</th><th class="n">欠席率</th><th>修了要件</th>${ps ? '<th class="n">助成金の出席率</th><th>助成金の要件</th>' : ''}<th></th></tr>${trs.map(t => { const r = L.schoolRate(DB, t.ID, TODAY, IX), g = ps && L.on(t['助成金申請']) ? L.subsidyRate(DB, t.ID, TODAY, IX) : null;
      return `<tr><td>${esc(t['氏名'])}${t['在籍'] === '0' ? ' <span class="tag">退校</span>' : ''}${r.missing.length ? `<br><span class="tag wa">未入力${r.missing.length}日</span>` : ''}</td><td>${esc(t['事業所'])}</td><td class="n">${r.absent}／${r.total}</td><td class="n">${(r.absentRate * 100).toFixed(2)}%</td><td><span class="tag ${r.ok ? r.left < 16 ? 'wa' : 'ok' : 'ng'}">${r.ok ? `あと${r.left}時限休める` : '修了できない見込み'}</span></td>
      ${ps ? g ? `<td class="n">${pct(g.best)}</td><td><span class="tag ${g.ok ? g.left < 820 ? 'wa' : 'ok' : 'ng'}">${g.ok ? `あと${hmin(g.left)}` : '80%に届かない'}</span>${g.diff.length ? `<br><span class="sub">科目違い${g.diff.length}日を除くと ${pct(g.strict)}</span>` : ''}</td>` : '<td class="n">－</td><td class="sub">申請しない</td>' : ''}
      <td style="white-space:nowrap">${g ? `<button class="btn s" data-det="${esc(t.ID)}">内訳</button> ` : ''}${long ? `<button class="btn s" data-own="${esc(t.ID)}">様式</button> <button class="btn s" data-ox="${esc(t.ID)}">Excel</button>` : ''}</td></tr>`; }).join('')}</table></div></section>`; }).join('')}
  <details class="card"><summary>計算の考え方</summary><ul><li><b>修了要件</b>：欠席した時限 ÷ 年間の全時限。20%ちょうどまでは修了できます。短期は入校式・試験・修了式を除きます。</li><li><b>助成金</b>：届け出た計画の訓練時間（1日6時間50分、式は30分、研修旅行は0分）が分母です。1〜3時限の欠席は出席扱い、4〜7時限の欠席は半日欠席、変更届が間に合わなかった日は欠席扱いです。</li><li>どちらも「この先すべて出席した場合」の数字です。</li><li><b>科目違いを除いた率</b>：届出と科目が違う日も認められなかった場合の数字です。支給要領では、日ごとの科目の変更にも変更届が必要とされています。</li><li>支給要領には、認定職業訓練を修了した人は8割の要件を満たしたとみなす規定があります。適用できるかは助成金センターに確認してください。</li></ul></details>`;
};
function ownerPaper(tid, ym) {
  const t = IX.tr[tid], c = IX.course[t['コースID']], end = ym + '-31';
  const db = Object.assign({}, DB, { '出欠': DB['出欠'].filter(a => a['日付'] <= end) }), ix = L.index(db), r = L.schoolRate(db, tid, end, ix), g = L.on(t['助成金申請']) ? L.subsidyRate(db, tid, end, ix, end) : null;
  const days = Object.keys(ix.sess).filter(k => k.startsWith(c.ID + '|' + ym)).map(k => k.split('|')[1]).filter(d => ix.sess[c.ID + '|' + d].some(L.active)).sort();
  const m = +ym.slice(5), nx = L.addDays(ym + '-28', 5).slice(0, 7) + '-10', y = c['名称'].match(/(\d)年$/), span = m === 4 ? '4月' : `4〜${m}月`;
  const Z = s => String(s).replace(/\d/g, x => '０１２３４５６７８９'[x]);
  return `<div class="paper"><div class="own"><p class="r">${era(nx)}</p><p>事 業 主 各 位</p><p class="r">${esc(setting('schoolName'))}<br>校長　${esc(setting('principal'))}</p><h4>${Z(m)}月分出席状況</h4><p>１．科　　名　　${y ? Z(y[1]) + '年　' : ''}${esc(c['名称'].replace(/\d年$/, ''))}</p><p>２．訓練生名　　<span style="font-size:20px;border-bottom:1px solid #000;padding:0 18px">${esc(t['氏名'])}</span></p><p style="margin-bottom:0">３．訓 練 日</p>
  <table class="g"><tr><th></th>${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `<th>${Z(i)}限</th>`).join('')}</tr>${days.map(d => { const a = ix.att[tid + '|' + d], ps = L.periodsOf(ix.sess[c.ID + '|' + d]).map(p => p.i); return `<tr><td>${+d.slice(5, 7)}／${+d.slice(8)}</td>${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<td>${ps.includes(i) && a ? { 1: '○', 2: '×', 3: '△' }[a['記号'][i]] || '' : ''}</td>`).join('')}</tr>`; }).join('')}</table><p style="font-size:13px;margin-top:0">出席 ○　　欠席 ×　　遅刻、早退 △</p>
  <dl><dt>４．年間訓練時間数</dt><dd>${r.total}</dd><dd>時間</dd><dt>５．出席時数（${span}）</dt><dd>${r.present}</dd><dd>時間</dd><dt>６．欠席時数（${span}）</dt><dd>${r.absent}</dd><dd>時間</dd><dt>７．欠 席 率（${span}）</dt><dd>${(r.absentRate * 100).toFixed(2)}</dd><dd>％</dd></dl>
  <div class="box"><h5>進級・修了の要件</h5>年間欠席率が20％を超えると、進級および修了はできなくなります。<br><b>${r.ok ? `あと${r.left}時間まで休めます。` : '20％を超えています。'}</b></div>
  ${g ? `<div class="box"><h5>人材開発支援助成金の要件（目安）</h5>助成金は、学校の出席率とは別の計算で80％以上の受講が必要です。<br>対象となる訓練時間 ${hmin(g.total)}のうち、受講と認められない時間は ${hmin(g.lost)}です。<br>この先すべて出席した場合の出席率：<b>${pct(g.best)}</b>　${g.ok ? `（あと${hmin(g.left)}まで休めます）` : '（80％に届きません）'}<br><span style="font-size:12px">※研修旅行は対象外、入校式・修了式は各30分で計算しています。${g.diff.length ? '届け出た計画と科目が異なる日も、受講したものとして計算しています。' : ''}支給の可否は労働局が決定します。</span></div>` : ''}</div></div>`;
}
function ownerExtra(tid, ym) {
  const t = IX.tr[tid]; if (!L.on(t['助成金申請'])) return [];
  const end = ym + '-31', db = Object.assign({}, DB, { '出欠': DB['出欠'].filter(a => a['日付'] <= end) }), g = L.subsidyRate(db, tid, end, L.index(db), end); if (!g) return [];
  return ['【人材開発支援助成金の要件（目安）】学校の出席率とは別の計算で80％以上の受講が必要です。', `対象 ${hmin(g.total)}のうち、受講と認められない時間 ${hmin(g.lost)}`, `この先すべて出席した場合の出席率 ${pct(g.best)}　${g.ok ? `あと${hmin(g.left)}まで休めます` : '80％に届きません'}`, '※研修旅行は対象外、入校式・修了式は各30分。支給の可否は労働局が決定します。'];
}
V.rate.bind = () => {
  $$('[data-ox]').forEach(b => b.onclick = async () => { b.disabled = true; try { await EX.owner(DB, b.dataset.ox, ownerExtra, setting('principal')); toast('Excelを保存しました'); } catch (e) { toast(clean(e), true); } b.disabled = false; });
  $('#ym').onchange = e => { if (e.target.value) S.ym = e.target.value; };
  $$('[data-own]').forEach(b => b.onclick = () => show(ownerPaper(b.dataset.own, S.ym)));
  $('[data-ownall]').onclick = () => show(L.live(DB['訓練生']).filter(t => t['在籍'] !== '0' && (IX.course[t['コースID']] || {})['区分'] === '長期').map(t => ownerPaper(t.ID, S.ym)).join('') || '<p>対象の訓練生がいません。</p>');
  $$('[data-det]').forEach(b => b.onclick = () => { const t = IX.tr[b.dataset.det], g = L.subsidyRate(DB, t.ID, TODAY, IX); show(`<div class="card"><h3>${esc(t['氏名'])}　助成金の計算内訳</h3><p>対象 ${hmin(g.total)} − 認められない ${hmin(g.lost)} ＝ ${hmin(g.total - g.lost)}（${pct(g.best)}）</p>${g.notFiled.length ? `<div class="msg">届出にない日のため、受けても数えない日：${g.notFiled.map(jd).join('、')}</div>` : ''}<div class="tw"><table><tr><th>届出の訓練日</th><th>版</th><th class="n">対象</th><th class="n">受講</th><th>理由</th></tr>${g.rows.map(r => `<tr><td>${jd(r.d)}</td><td>${esc(r.plan)}</td><td class="n">${r.full ? hmin(r.full) : '0'}</td><td class="n">${r.d > TODAY ? '（予定）' : r.credit ? hmin(r.credit) : '0'}</td><td>${esc(r.why)}</td></tr>`).join('')}</table></div></div>`); });
};

/* ---------- 講師手当 ---------- */
const payDates = () => [...new Set(L.live(DB['手当データ']).map(r => r['支払日']))].sort().reverse();
function payBody() {
  const ds = payDates(); if (!ds.includes(S.payDate)) S.payDate = ds[0] || '';
  const r = L.payRecords(DB, S.payDate), t = k => r.reduce((a, x) => a + x[k], 0), miss = r.filter(x => !x.subject || x.teacher.startsWith('（講師CD') || !x.unit);
  return `<div class="bar"><label>支払日 <select id="pd">${opt(ds.map(d => [d, d.replace(/-/g, '/')]), S.payDate)}</select></label><span class="sp"></span><button class="btn p" data-mk>訓練の実績から作る</button><button class="btn" data-padd>1件追加</button></div>
  ${miss.length ? `<div class="msg ng">講師・科目・単価の番号が見つからないデータが${miss.length}件あります。</div>` : ''}
  <div class="card"><h3>様式を出す</h3><div class="bar" style="margin:0"><button class="btn" data-f="slips">講師手当明細表</button><button class="btn" data-f="labels">封筒用ラベル</button><button class="btn" data-f="ledger">科目別講師データ一覧</button><button class="btn" data-pf="coin">金種表（Excel）</button><button class="btn" data-pf="ask">伺い用紙（Word）</button><button class="btn" data-acc>データをCSVで保存（Accessと同じ列）</button></div></div>
  <div class="card tw">${r.length ? `<table><tr><th class="n">NO</th><th>月</th><th>科目</th><th>講師</th><th class="n">単価</th><th class="n">時間</th><th class="n">金額</th><th class="n">税調整額</th><th class="n">所得税</th><th class="n">交通費</th><th class="n">支給額</th><th></th></tr>${r.map(x => `<tr><td class="n">${esc(x.no)}</td><td>${x.month}</td><td>${esc(x.scd)} ${esc(x.subject)}</td><td>${esc(x.tcd)} ${esc(x.teacher)}</td><td class="n">${yen(x.unit)}</td><td class="n">${x.hours}</td><td class="n">${yen(x.amount)}</td><td class="n">${yen(x.adj)}</td><td class="n">${yen(x.tax)}</td><td class="n">${yen(x.fare)}</td><td class="n">${yen(x.net)}</td><td><button class="btn s" data-pe="${esc(x.row.ID)}">変更</button></td></tr>`).join('')}<tr><th colspan="6">合計（${r.length}件）</th>${['amount', 'adj', 'tax', 'fare', 'net'].map(k => `<td class="n"><b>${yen(t(k))}</b></td>`).join('')}<td></td></tr></table>` : '<p class="sub">支給データがありません。「訓練の実績から作る」を押してください。</p>'}</div>`;
}
function payBind() {
  const F = [{ k: '支払日', t: 'date', req: 1 }, { k: '月CD', l: '何月分', t: 'sel', o: [...Array(12)].map((_, i) => [String(i + 1).padStart(2, '0'), (i + 1) + '月分']) }, { k: '科目CD', l: '科目', t: 'sel', o: L.live(DB['科目マスター']).map(x => [x['科目CD'], x['科目CD'] + ' ' + x['科目名']]) }, { k: '講師CD', l: '講師', t: 'sel', o: L.live(DB['講師']).filter(x => x['講師CD']).sort((a, b) => a['講師CD'] < b['講師CD'] ? -1 : 1).map(x => [x['講師CD'], x['講師CD'] + ' ' + x['氏名']]) }, { k: '単価CD', l: '単価', t: 'sel', o: L.live(DB['単価マスター']).map(x => [x['単価CD'], yen(x['単価']) + '円']) }, { k: '時間', t: 'number', req: 1 }, { k: '交通費', t: 'number' }, { k: '税調整額', t: 'number' }];
  const nextNo = () => String(DB['手当データ'].reduce((m, r) => Math.max(m, L.num(r.NO)), 0) + 1);
  $('#pd').onchange = e => { S.payDate = e.target.value; render(); };
  $$('[data-pe]').forEach(b => b.onclick = () => { const r = DB['手当データ'].find(x => x.ID === b.dataset.pe); form(`NO ${r.NO} の変更`, F, r, v => save('手当データ', [v]), del('手当データ', r)); });
  $('[data-padd]').onclick = () => { const n = nextNo(), last = L.live(DB['手当データ']).find(r => r['支払日'] === S.payDate) || {}; form('支給データの追加', F, { ID: 'pay-' + n, NO: n, '支払日': S.payDate, '月CD': last['月CD'] || S.ym.slice(5), '単価CD': '1', '交通費': '0', '税調整額': '0' }, async v => { await save('手当データ', [v]); S.payDate = v['支払日']; }); };
  $('[data-mk]').onclick = () => { const [y, m] = S.ym.split('-').map(Number), pd = new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10);
    const same = v => L.live(DB['手当データ']).filter(r => r['支払日'].slice(0, 7) === v['支払日'].slice(0, 7) && r['月CD'] === v['年月'].slice(5));
    form('訓練の実績から支給データを作る', [{ k: '年月', l: '何月分', t: 'month', req: 1 }, { k: '支払日', t: 'date', req: 1 }], { '年月': S.ym, '支払日': pd }, {
      watch: v => { if (!v['年月'] || !v['支払日']) return ''; const d = L.payDraft(DB, v['年月'], v['支払日']), p = d.rows.reduce((a, r) => a + L.num(r['時間']), 0); return `<div class="msg in">${d.rows.length}件・${p}時限を作ります。</div>` + (d.bad.length || d.unresolved.length ? `<div class="msg ng"><ul>${d.bad.map(x => `<li>${esc(x)}</li>`).join('')}${d.unresolved.length ? `<li>来た講師が決まっていない授業が${d.unresolved.length}件あります</li>` : ''}</ul></div>` : '') + (same(v).length ? `<div class="msg ng">この月の支給データがすでに${same(v).length}件あります。作り直すときは、先に古いデータを削除してください。</div>` : ''); },
      save: async v => { const d = L.payDraft(DB, v['年月'], v['支払日']); if (same(v).length) throw new Error('この月の支給データはすでにあります'); if (d.bad.length || d.unresolved.length) throw new Error('赤い表示の内容を直してから作成してください'); if (!d.rows.length) throw new Error('この月の手当はありません'); await save('手当データ', d.rows); S.payDate = v['支払日']; } }); };
  $$('[data-f]').forEach(b => b.onclick = () => { const r = L.payRecords(DB, S.payDate); if (!r.length) return toast('支給データがありません', true); const k = b.dataset.f; if (k === 'slips') show(EX.slips(r, S.payDate), '182mm 257mm'); if (k === 'labels') show(EX.labels(r), 'A4 portrait'); if (k === 'ledger') { show(EX.ledger(r, S.payDate, TODAY), 'A4 landscape'); $$('.pg').forEach(x => x.classList.add('wide')); } });
  $$('[data-pf]').forEach(b => b.onclick = async () => { const r = L.payRecords(DB, S.payDate); if (!r.length) return toast('支給データがありません', true); if (new Set(r.map(x => x.month)).size > 1 && b.dataset.pf === 'ask') toast('複数の月分が混ざっています。伺いの月を確かめてください', true); b.disabled = true; try { await X.payForms(r, S.payDate)[b.dataset.pf](); } catch (e) { toast(clean(e), true); } b.disabled = false; });
  $('[data-acc]').onclick = () => { const H = ['NO', '支払日', '月CD', '講師CD', '科目CD', '単価CD', '時間', '交通費', '税調整額'], rows = L.payRecords(DB, S.payDate).map(x => x.row); EX.saveBlob(new Blob(['\ufeff' + [H.concat('フィールド1').join(',')].concat(rows.map(r => H.map(h => /CD$/.test(h) ? `"${r[h]}"` : h === '支払日' ? r[h].replace(/-/g, '/') : r[h]).concat('0').join(','))).join('\r\n')], { type: 'text/csv' }), `T講師手当データ_${S.payDate}.csv`); };
}
V.pay = () => {
  const ptab = `<h2 class="noprint">講師手当</h2><div class="tabs noprint">${[['calc', '月ごとの計算'], ['data', '支給データと様式']].map(([k, l]) => `<button data-pt="${k}" aria-pressed="${(S.ptab || 'calc') === k}">${l}</button>`).join('')}</div>`;
  if (S.ptab === 'data') return ptab + payBody();
  const p = L.teacherPay(DB, S.ym, IX), by = {}; p.list.forEach(r => (by[r.course] = by[r.course] || []).push(r));
  const ex = L.live(DB['手当追加']).filter(x => x['日付'].slice(0, 7) === S.ym);
  const T = (rs, f) => rs.reduce((a, r) => a + r[f], 0);
  return `${ptab}${monthBar('<button class="btn p" data-add>打合せ会・委託などを追加</button><button class="btn" data-xl>元の様式のExcelで保存</button><button class="btn" data-print>印刷する</button>')}
  ${S.ym >= TODAY.slice(0, 7) ? '<div class="msg in noprint">これからの日は、予定どおり行うものとして計算しています。</div>' : ''}${p.unresolved.length ? `<div class="msg noprint">来た講師が決まっていない授業が${p.unresolved.length}件あり、金額に入っていません：${p.unresolved.map(s => `<button class="btn s" data-go="att" data-date="${s['日付']}">${jd(s['日付'])} ${s['帯']}</button>`).join(' ')}</div>` : ''}
  <div class="paper"><div class="np"><div class="hd"><b>${era(S.ym + '-01').replace(/1日$/, '')}分　講師手当</b><span>支給 <b>${yen(p.pay)}円</b>　所得税 ${yen(p.tax)}円　差引 <b>${yen(p.pay - p.tax)}円</b></span></div>${Object.keys(by).map(c => { const ds = [...new Set(by[c].flatMap(r => Object.keys(r.days)))].sort(); return `<h4>${esc(cname(c))}</h4><table><tr><th style="width:96px">講師名</th>${ds.map(d => `<th>${+d.slice(8)}</th>`).join('')}<th style="width:40px">合計</th><th style="width:34px">日数</th><th style="width:46px">単価</th><th style="width:62px">支給額</th><th style="width:54px">所得税</th><th style="width:62px">差引</th></tr>${by[c].map(r => `<tr><td>${esc(r.teacher)}</td>${ds.map(d => `<td class="n">${r.days[d] || ''}</td>`).join('')}<td class="n">${r.periods}</td><td class="n">${Object.keys(r.days).length}</td><td class="n">${yen(r.unit)}</td><td class="n">${yen(r.pay)}</td><td class="n">${yen(r.taxYen)}</td><td class="n">${yen(r.net)}</td></tr>`).join('')}<tr><th>小計</th>${ds.map(() => '<td></td>').join('')}<td class="n"><b>${T(by[c], 'periods')}</b></td><td></td><td></td><td class="n"><b>${yen(T(by[c], 'pay'))}</b></td><td class="n"><b>${yen(T(by[c], 'taxYen'))}</b></td><td class="n"><b>${yen(T(by[c], 'net'))}</b></td></tr></table>`; }).join('') || '<p>この月の手当はありません。</p>'}</div></div>
  ${ex.length ? `<div class="card noprint"><h3>追加分（打合せ会・計画外の訓練など）</h3><div class="tw"><table><tr><th>日付</th><th>講師</th><th>コース</th><th class="n">時限</th><th>内容</th><th></th></tr>${ex.map(x => `<tr><td>${jd(x['日付'])}</td><td>${esc(x['講師'])}</td><td>${esc(cname(x['コースID']))}</td><td class="n">${esc(x['時限'])}</td><td>${esc(x['区分'])}</td><td><button class="btn s" data-ex="${esc(x.ID)}">変更</button></td></tr>`).join('')}</table></div></div>` : ''}
  <p class="sub noprint">1時限2,200円（講師ごとの単価は設定で変更）、所得税は10.21%で円未満切り捨て。木造と塑性の合同授業は1回だけ数えます。委託訓練は「追加」から講師ごとの時限を入れてください。</p>`;
};
V.pay.bind = () => { bindDate(); $$('[data-pt]').forEach(b => b.onclick = () => { S.ptab = b.dataset.pt; render(); }); if (S.ptab === 'data') return payBind(); const xl = $('[data-xl]'); xl.onclick = () => act(xl, () => EX.payBook(DB, S.ym), 'Excelを保存しました'); const F = [{ k: '日付', t: 'date', req: 1 }, { k: 'コースID', l: 'コース', t: 'sel', o: courses().map(c => [c.ID, c['名称']]) }, { k: '講師', t: 'sel', o: teachers() }, { k: '時限', t: 'number', req: 1 }, { k: '区分', l: '内容', t: 'sel', o: ['委託訓練', '講師打合せ会', '入校式出席', '計画外の訓練', 'その他'] }, { k: '備考', w: 1 }];
  $('[data-add]').onclick = () => form('手当の追加', F, { ID: uid(), '日付': S.ym + '-01', '時限': '2' }, v => save('手当追加', [v])); $$('[data-ex]').forEach(b => b.onclick = () => { const r = DB['手当追加'].find(x => x.ID === b.dataset.ex); form('追加分の変更', F, r, v => save('手当追加', [v]), del('手当追加', r)); }); };

/* ---------- 貸館 ---------- */
V.rent = () => {
  const rs = L.live(DB['貸館']).filter(r => r['日付'].slice(0, 7) === S.ym).sort((a, b) => (a['日付'] + a['開始'] < b['日付'] + b['開始'] ? -1 : 1)); let a = 0, b = 0;
  const h = rs.map(r => { const f = L.rentalFee(r); a += f.room; b += f.equip; return `<tr${L.on(r['キャンセル']) ? ' style="color:#5b6b70;text-decoration:line-through"' : ''}><td style="white-space:nowrap">${jd(r['日付'])}</td><td style="white-space:nowrap">${esc(r['開始'])}〜${esc(r['終了'])}</td><td>${esc(r['団体'])}<br><span class="sub">${esc(r['目的'])}</span></td><td>${esc(r['施設'])}</td><td class="n">${esc(r['人員'])}</td><td class="n">${yen(f.room)}</td><td class="n">${yen(f.equip)}</td><td><button class="btn s" data-ed="${esc(r.ID)}">変更</button></td></tr>`; }).join('');
  return `<h2>貸館</h2>${monthBar('<button class="btn p" data-add>予約を追加</button>')}<p class="sub">${rs.filter(r => !L.on(r['キャンセル'])).length}件　研修棟の施設料 ${yen(a)}円　設備料 ${yen(b)}円（訓練棟の施設料は含みません）</p><div class="card tw">${rs.length ? `<table><tr><th>日付</th><th>時間</th><th>団体・目的</th><th>施設</th><th class="n">人員</th><th class="n">施設料</th><th class="n">設備料</th><th></th></tr>${h}</table>` : '<p class="sub">この月の予約はありません。</p>'}</div>`;
};
V.rent.bind = () => { bindDate(); const F = [{ k: 'No' , l: '受付No.' }, { k: '日付', t: 'date', req: 1 }, { k: '開始', t: 'time', req: 1 }, { k: '終了', t: 'time', req: 1 }, { k: '団体', req: 1, w: 1 }, { k: '目的', w: 1 }, { k: '種類', l: '種類（日報の集計用）', t: 'sel', o: ['研修・講習', '試験会場等', '会議等'] }, { k: '人員', t: 'number', req: 1 }, { k: '副室人数', l: '2つ目以降の教室の人数', t: 'number' }, { k: '施設', l: '施設（人員は最初の教室に入ります）', t: 'multi', o: ['視聴覚室', '第1教室', '第2教室', '第3教室', '第4教室', '実習室', '講師控室'].concat(L.TRAIN_ROOMS), w: 1 }, { k: '設備', t: 'multi', o: Object.keys(L.EQUIP), w: 1 }, { k: '市外', l: '市外（2倍）', t: 'chk' }, { k: '営利', l: '営利目的（2倍）', t: 'chk' }, { k: 'キャンセル', t: 'chk' }];
  const W = { watch: v => { if (!v['開始'] || !v['終了']) return ''; if (v['終了'] <= v['開始']) return '<div class="msg ng">終了は開始より後にしてください。</div>'; const f = L.rentalFee(v), rm = L.split(v['施設']), clash = L.live(DB['貸館']).filter(r => r.ID !== v.ID && r['日付'] === v['日付'] && !L.on(r['キャンセル']) && r['開始'] < v['終了'] && v['開始'] < r['終了'] && L.split(r['施設']).some(x => rm.includes(x) && ROOMS.includes(x))), tr = L.live(DB['日程']).filter(s => s['日付'] === v['日付'] && L.active(s) && rm.includes(s['教室'])); return `<div class="msg in">研修棟の施設料 ${yen(f.room)}円・設備料 ${yen(f.equip)}円</div>` + (clash.length ? `<div class="msg ng">教室が重なっています：${clash.map(r => esc(r['団体'])).join('、')}</div>` : '') + (tr.length ? `<div class="msg">この日の訓練でも使う教室です：${tr.map(s => esc(`${cname(s['コースID'])} ${s['帯']} ${s['教室']}`)).join('、')}</div>` : ''); }, save: v => { if (v['終了'] <= v['開始']) throw new Error('終了は開始より後にしてください'); if (!v['施設']) throw new Error('施設を選んでください'); return save('貸館', [v]); } };
  $('[data-add]').onclick = () => form('貸館の追加', F, { ID: uid(), '日付': S.ym === TODAY.slice(0, 7) ? TODAY : S.ym + '-01', '副室人数': '5' }, W);
  $$('[data-ed]').forEach(b => b.onclick = () => { const r = DB['貸館'].find(x => x.ID === b.dataset.ed); form('貸館の変更', F, r, W, del('貸館', r)); }); };

/* ---------- 設定 ---------- */
const DEF = () => { const C = courses().map(c => [c.ID, c['名称']]); return {
  'コース': [{ k: '名称', req: 1 }, { k: '区分', t: 'sel', o: ['長期', '短期', '委託'] }, { k: '時間帯', t: 'sel', o: ['昼', '夜'] }, { k: '年度' }, { k: '既定教室', t: 'sel', o: ROOMS, blank: 'なし' }, { k: '科目CD', l: '手当の科目', t: 'sel', o: L.live(DB['科目マスター']).map(x => [x['科目CD'], x['科目CD'] + ' ' + x['科目名']]), blank: 'なし' }, { k: '表示順', t: 'number' }, { k: '状態', t: 'sel', o: ['終了'], blank: '進行中' }],
  '訓練生': [{ k: 'コースID', l: 'コース', t: 'sel', o: C }, { k: '番号', t: 'number' }, { k: '氏名', req: 1 }, { k: '事業所' }, { k: '助成金申請', t: 'chk' }, { k: '在籍', t: 'sel', o: [['1', '在籍'], ['0', '退校']] }],
  '科目': [{ k: 'コースID', l: 'コース', t: 'sel', o: C }, { k: '番号', t: 'number' }, { k: '科目名', req: 1 }, { k: '講師' }, { k: '教室', t: 'sel', o: ROOMS, blank: '校外など' }, { k: '種別', t: 'sel', o: ['通常', '式', '試験', '研修旅行'] }, { k: '予定時限', t: 'number' }],
  '講師': [{ k: '講師CD', l: '講師CD（4桁）' }, { k: '氏名', req: 1 }, { k: '単価', t: 'number' }, { k: '源泉', l: '所得税を引く', t: 'chk' }],
  '科目マスター': [{ k: '科目CD', l: '科目CD（4桁）', req: 1 }, { k: '科目名', req: 1 }],
  '採算': [{ k: 'コース名', req: 1, w: 1 }, { k: '補助単価', l: '補助金（1人あたり）', t: 'number' }, { k: '受講料対象', l: '受講料（対象）', t: 'number' }, { k: '受講料対象外', l: '受講料（対象外）', t: 'number' }, { k: '時間', l: '1日の時限', t: 'number' }, { k: '日数', l: '訓練日数', t: 'number' }, { k: '月数', l: '訓練月数', t: 'number' }, { k: 'その他固定', l: 'その他の固定費', t: 'number' }, { k: '先生加算', l: '先生用教材を買うときに足す金額', t: 'number' }, { k: '教材', l: '教材（｜で区切る。教材の名前と同じ文字で）', t: 'area', w: 1 }, { k: '教材別途', l: '教材費は受講料と別に集める', t: 'chk' }, { k: '備考', w: 1 }],
  '教材': [{ k: '教材名', req: 1, w: 1 }, { k: '出版社', l: '注文先' }, { k: '単価', l: '単価（税込）', t: 'number' }],
  '月次繰越': [{ k: '年月', t: 'month', req: 1 }, { k: '長期', t: 'number' }, { k: '短期', t: 'number' }, { k: '委託', t: 'number' }, { k: '研修講習', t: 'number' }, { k: '試験会場', t: 'number' }, { k: '会議', t: 'number' }],
  '設定': [{ k: '値', w: 1 }] }; };
const ROLE = { admin: '管理者', staff: '事務員', itaku: '委託担当者' }; let USERS = null;
V.conf = () => {
  const D = DEF(), tabs = Object.keys(D).concat(ME.role === 'admin' ? ['利用者'] : []); if (!tabs.includes(S.table)) S.table = 'コース';
  const head = `<h2>設定</h2><div class="tabs">${tabs.map(t => `<button data-t="${t}" aria-pressed="${t === S.table}">${t}</button>`).join('')}</div>`;
  if (S.table === '利用者') return head + (USERS ? `<div class="bar"><span class="sp"></span><button class="btn p" data-uadd>利用者を追加</button></div><div class="card tw"><table><tr><th>氏名</th><th>役割</th><th>担当コース</th><th>状態</th><th></th></tr>${USERS.map(u => `<tr><td>${esc(u['氏名'])}</td><td>${ROLE[u['役割']] || ''}</td><td>${L.split(u['担当コース']).map(x => esc(cname(x))).join('<br>')}</td><td>${u['有効'] !== '1' ? '<span class="tag ng">停止</span>' : u['キー発行済み'] ? '<span class="tag ok">利用中</span>' : '<span class="tag">キー未発行</span>'}</td><td style="white-space:nowrap"><button class="btn s" data-u="${esc(u.ID)}">変更</button> <button class="btn s" data-k="${esc(u.ID)}">キー発行</button></td></tr>`).join('')}</table></div><p class="sub">委託担当者には、担当コースの人数入力の画面だけが出ます。氏名などの個人情報は送られません。</p>` : '<p>読み込んでいます…</p>');
  const F = D[S.table], rs = L.live(DB[S.table]), show_ = (f, r) => f.k === 'コースID' ? cname(r[f.k]) : f.t === 'chk' ? (L.on(r[f.k]) ? '○' : '') : f.k === '在籍' ? (r[f.k] === '0' ? '退校' : '在籍') : r[f.k];
  return head + `<div class="bar"><span class="sub">${rs.length}件</span><span class="sp"></span>${S.table === '設定' ? '' : '<button class="btn p" data-add>追加</button>'}</div><div class="card tw"><table><tr>${S.table === '設定' ? '<th>項目</th>' : ''}${F.map(f => `<th>${esc(f.l || f.k)}</th>`).join('')}<th></th></tr>${rs.map(r => `<tr>${S.table === '設定' ? `<td>${esc({ start: '日報の運用開始日', appUrl: 'アプリのURL', schoolName: '学校名', principal: '校長名' }[r.ID] || r.ID)}<br><span class="sub">${esc(r['説明'])}</span></td>` : ''}${F.map(f => `<td>${esc(show_(f, r))}</td>`).join('')}<td><button class="btn s" data-ed="${esc(r.ID)}">変更</button></td></tr>`).join('')}</table></div>`;
};
V.conf.bind = () => {
  $$('[data-t]').forEach(b => b.onclick = () => { S.table = b.dataset.t; render(); });
  if (S.table === '利用者') {
    if (!USERS) { rpc('users').then(r => { USERS = r; render(); }).catch(e => toast(clean(e), true)); return; }
    const F = [{ k: '氏名', req: 1 }, { k: '役割', t: 'sel', o: Object.entries(ROLE) }, { k: '担当コース', l: '担当コース（委託担当者のみ）', t: 'multi', o: courses(c => c['区分'] === '委託').map(c => c['名称']), w: 1 }, { k: '有効', l: '利用できる', t: 'chk' }];
    const toN = u => Object.assign({}, u, { '担当コース': L.split(u['担当コース']).map(cname).join('、') }), sv = async v => { v['担当コース'] = L.split(v['担当コース']).map(n => (courses().find(c => c['名称'] === n) || {}).ID).filter(Boolean).join(','); USERS = await rpc('saveUser', { row: v }); };
    $('[data-uadd]').onclick = () => form('利用者の追加', F, { ID: uid(), '役割': 'staff', '有効': '1' }, sv);
    $$('[data-u]').forEach(b => b.onclick = () => form('利用者の変更', F, toN(USERS.find(u => u.ID === b.dataset.u)), sv));
    $$('[data-k]').forEach(b => b.onclick = async () => { const u = USERS.find(x => x.ID === b.dataset.k); if (!confirm(`${u['氏名']} さんのキーを発行します。前のキーは使えなくなります。`)) return; b.disabled = true; try { const r = await rpc('issueKey', { id: u.ID }), url = location.href.split('#')[0] + '#key=' + r.key; USERS = null; form(`${u['氏名']} さん専用のURL`, [{ k: 'url', l: '本人だけに渡してください。この画面を閉じると、もう表示できません。', w: 1 }], { url }, async () => {}); } catch (e) { toast(clean(e), true); b.disabled = false; } });
    return;
  }
  const F = DEF()[S.table], add = $('[data-add]');
  if (add) add.onclick = () => form(S.table + 'の追加', F, { ID: uid(), '在籍': '1', '単価': '2200', '源泉': '1' }, v => { const o = { ID: v.ID }; F.forEach(f => o[f.k] = v[f.k]); if (S.table === '訓練生') o['在籍'] = v['在籍']; return save(S.table, [o]); });
  $$('[data-ed]').forEach(b => b.onclick = () => { const r = DB[S.table].find(x => x.ID === b.dataset.ed); form(S.table + 'の変更', F, r, v => save(S.table, [v]), S.table === '設定' ? null : del(S.table, r)); });
};

/* ---------- 委託担当者の画面 ---------- */
V.itaku = () => {
  const cs = courses(c => c['区分'] === '委託' && c['状態'] !== '終了' && ME.courses.includes(c.ID)), rs = L.live(DB['委託実績']);
  return `<h2>委託訓練の人数</h2>${dateBar()}${cs.map(c => { const r = rs.find(x => x['コースID'] === c.ID && x['日付'] === S.date) || {}; const prev = rs.filter(x => x['コースID'] === c.ID && x['日付'] < S.date).sort((a, b) => a['日付'] < b['日付'] ? 1 : -1)[0] || {};
    return `<section class="card" data-c="${esc(c.ID)}"><h3>${esc(c['名称'])} ${r.ID ? '<span class="tag ok">入力済み</span>' : '<span class="tag">未入力</span>'}</h3><div class="grid">
    <div class="f"><label>教室<select data-f="教室">${opt(ROOMS, r['教室'] || prev['教室'] || c['既定教室'])}</select></label></div>${[['午前人数', '午前に出席した訓練生'], ['午後人数', '午後に出席した訓練生'], ['夜間人数', '夜間に出席した訓練生'], ['講師数', '講師の人数']].map(([k, l]) => `<div class="f"><label>${l}<input type="number" min="0" max="200" inputmode="numeric" data-f="${k}" value="${esc(r[k] != null && r.ID ? r[k] : k === '講師数' ? '1' : '')}"></label></div>`).join('')}</div>
    <p class="sub">午前は12時まで、午後は12時〜17時です。12時10分まで訓練があった人は、午前と午後の両方に数えてください。</p><div class="bar" style="margin:0"><button class="btn p" data-save>保存する</button>${r.ID ? '<button class="btn d" data-del>この日の入力を消す</button>' : ''}</div></section>`; }).join('') || '<div class="card"><p>担当のコースが登録されていません。管理者に連絡してください。</p></div>'}
  <div class="card"><h3>最近の入力</h3><div class="tw"><table><tr><th>日付</th><th>コース</th><th class="n">午前</th><th class="n">午後</th><th class="n">夜間</th></tr>${rs.filter(r => IX.course[r['コースID']]).sort((a, b) => a['日付'] < b['日付'] ? 1 : -1).slice(0, 15).map(r => `<tr><td>${jd(r['日付'])}</td><td>${esc(cname(r['コースID']))}</td><td class="n">${esc(r['午前人数'])}</td><td class="n">${esc(r['午後人数'])}</td><td class="n">${esc(r['夜間人数'])}</td></tr>`).join('')}</table></div></div>`;
};
V.itaku.bind = () => { bindDate(); $$('section[data-c] [data-f]').forEach(e => e.addEventListener('input', () => dirty = true));
  $$('section[data-c]').forEach(s => { const cid = s.dataset.c, cur = () => DB['委託実績'].find(x => x.ID === cid + '-' + S.date) || {};
    $('[data-save]', s).onclick = e => { const v = {}; $$('[data-f]', s).forEach(i => v[i.dataset.f] = i.value.trim()); if (!['午前人数', '午後人数', '夜間人数'].some(k => L.num(v[k]))) return toast('人数を入力してください', true); if (Object.entries(v).some(([k, x]) => k !== '教室' && x && !/^\d{1,3}$/.test(x))) return toast('人数は0以上の整数で入力してください', true); act(e.target, () => save('委託実績', [Object.assign({ ID: cid + '-' + S.date, 'コースID': cid, '日付': S.date, '備考': '' }, cur(), v, { '削除': '' })]), '保存しました'); };
    const d = $('[data-del]', s); if (d) d.onclick = () => confirm('この日の入力を消します。よろしいですか？') && act(d, () => save('委託実績', [Object.assign({}, cur(), { '削除': '1' })]), '消しました'); }); };

/* ---------- 全体 ---------- */
const X = { V, S, $, $$, esc, yen, pct, opt, form, del, save, act, toast, setting, render: () => render(), jd, era, uid, TODAY, courses, cname, ROOMS, clean, todo: () => [], get DB() { return DB; }, get IX() { return IX; }, get ME() { return ME; } };
window.FLOW(X);
const NAV = [['home', 'ホーム'], ['wait', '入校待機者'], ['open', '開講準備'], ['att', '出欠'], ['itaku', '委託の人数'], ['nippo', '日報'], ['plan', '日程'], ['rate', '出席率'], ['done', '修了'], ['pay', '講師手当'], ['rent', '貸館'], ['conf', '設定']];
function common() {
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go, b.dataset.rid ? { rec: b.dataset.rid } : b.dataset.cid ? { dc: b.dataset.cid } : b.dataset.date ? { date: b.dataset.date, ym: b.dataset.date.slice(0, 7), tab: 'day' } : {}));
  $$('[data-print]').forEach(b => b.onclick = () => print());
}
function render() {
  pageSize('');
  const it = ME.role === 'itaku'; if (it) S.view = 'itaku'; else ME.courses = courses(c => c['区分'] === '委託').map(c => c.ID);
  const nav = it ? [['itaku', '委託の人数']] : NAV;
  $('#app').innerHTML = `<div class="shell"><nav aria-label="メニュー"><h1>訓練業務管理</h1>${nav.map(([k, l]) => `<button data-nav="${k}"${k === S.view ? ' aria-current="page"' : ''}>${l}</button>`).join('')}<p class="me">${esc(ME.name)}（${ROLE[ME.role]}）<br><button data-reload style="padding:6px 0;border:0;color:#fff;text-decoration:underline">最新のデータを読み込む</button>${DEMO ? `<button data-role style="padding:6px 0;border:0;color:#fff;text-decoration:underline">${it ? '管理者の画面に戻る' : '委託担当者の画面を見る'}</button>` : ''}</p></nav><main>${DEMO ? '<div class="msg in noprint">見本データで動いています。名前はすべて架空で、入力しても保存されません。</div>' : ''}${V[S.view]()}</main></div>`;
  $$('[data-nav]').forEach(b => b.onclick = () => go(b.dataset.nav));
  $('[data-reload]').onclick = async () => { if (!leave()) return; try { await load(); USERS = null; render(); toast('最新のデータにしました'); } catch (e) { toast(clean(e), true); } };
  const rb = $('[data-role]'); if (rb) rb.onclick = async () => { S.demoRole = it ? 'admin' : 'itaku'; S.view = 'home'; await load(); render(); };
  common(); if (V[S.view].bind) V[S.view].bind(); else bindDate();
}
function login(msg) {
  $('#app').innerHTML = `<div class="login card"><h2>訓練業務管理</h2>${msg ? `<div class="msg ng">${esc(msg)}</div>` : ''}<p>管理者から受け取った専用のURLを開くか、アクセスキーを入力してください。</p><form><input id="key" type="password" autocomplete="off" style="width:100%;margin-bottom:10px" aria-label="アクセスキー"><button class="btn p">開く</button></form></div>`;
  $('form').onsubmit = e => { e.preventDefault(); KEY = $('#key').value.trim(); boot(); };
}
async function boot() {
  $('#app').innerHTML = '<p style="padding:24px">読み込んでいます…</p>';
  try { await load(); if (!DEMO) try { localStorage.setItem('jinzai.key', KEY); } catch (e) {} render(); }
  catch (e) { if (/^\[AUTH\]/.test(e.message)) try { localStorage.removeItem('jinzai.key'); } catch (x) {} login(clean(e)); }
}
/* キーはURLの # の後ろで受け取る（# より後ろはサーバーに送られず、通信記録に残らない） */
const m = location.hash.match(/key=([A-Za-z0-9]+)/);
if (m) { KEY = m[1]; history.replaceState(null, '', location.pathname + location.search); }
else try { KEY = localStorage.getItem('jinzai.key') || ''; } catch (e) {}
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
if (DEMO || KEY) boot(); else login();
})();
