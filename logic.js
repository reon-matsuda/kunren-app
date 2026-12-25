/* =====================================================================
 * 計算ルール（画面とは独立。ここだけ読めば計算の考え方が分かります）
 * ===================================================================== */
(function (root) {
  'use strict';
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const on = v => v === '1' || v === true || v === 'TRUE' || v === '☑';
  const live = rows => (rows || []).filter(r => !on(r['削除']));
  const nameKey = s => String(s || '').replace(/[\s　]/g, '');
  const BANDS = ['午前', '午後', '夜間'];
  const TRAIN_ROOMS = ['101', '201', '202', '203', '204', '205', '講堂', '301', '302', '303', '304', '305', '306', '第1実習場', '第2実習場', '第3実習場'];
  const KEN_ROOMS = ['第1教室', '実習室', '講師控室', '視聴覚室', '第2教室', '第3教室', '第4教室'];
  const RATE = { '第1教室': 550, '実習室': 990, '第2教室': 660, '第3教室': 490, '第4教室': 530, '視聴覚室': 1700, '講師控室': 220 };
  const EQUIP = { 'VHS': 500, 'DVD': 500, 'マイク': 500, 'スクリーン': 500, 'プロジェクター': 500, 'パソコン': 500, '発電機': 2000 };
  const CATS = ['長期', '短期', '委託', '研修講習', '試験会場', '会議'];
  const RENT_CAT = { '研修・講習': '研修講習', '試験会場等': '試験会場', '会議等': '会議' };
  const DAY_MIN = 410;           // 助成金：1日の実訓練時間 6時間50分
  const PASS = 0.8;

  const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const wday = d => '日月火水木金土'[new Date(d + 'T00:00:00Z').getUTCDay()];
  const split = s => String(s || '').split(/[、,\n]/).map(x => x.trim()).filter(Boolean);
  const active = s => s['状態'] !== '中止';

  /* ---- 出欠記号：1限=1文字。 0未入力 1出席 2欠席 3遅刻・早退（出席扱い） ---- */
  const bandRange = (band) => band === '午前' ? [0, 4] : band === '午後' ? [4, 8] : [0, 8];
  const isAtt = c => c === '1' || c === '3';

  function index(db) {
    const x = { sess: {}, att: {}, course: {}, tr: {}, trByCourse: {} };
    live(db['コース']).forEach(c => x.course[c.ID] = c);
    live(db['訓練生']).forEach(t => { x.tr[t.ID] = t; (x.trByCourse[t['コースID']] = x.trByCourse[t['コースID']] || []).push(t); });
    Object.values(x.trByCourse).forEach(a => a.sort((p, q) => num(p['番号']) - num(q['番号'])));
    live(db['日程']).forEach(s => (x.sess[s['コースID'] + '|' + s['日付']] = x.sess[s['コースID'] + '|' + s['日付']] || []).push(s));
    live(db['出欠']).forEach(a => x.att[a['訓練生ID'] + '|' + a['日付']] = a);
    return x;
  }

  /* その日その人の、訓練がある時限の位置（0始まり） */
  function periodsOf(sessions) {
    const p = []; let night = 0;
    sessions.filter(active).forEach(s => {
      const n = num(s['時限']);
      if (s['帯'] === '夜間') { for (let i = 0; i < n; i++) p.push({ i: night + i, s }); night += n; }
      else { const st = s['帯'] === '午前' ? 0 : 4; for (let i = 0; i < n; i++) p.push({ i: st + i, s }); }
    });
    return p;
  }

  /* ---- 学校の出席率 ----
   * 長期：年間計画の全時限が分母（研修旅行・式も含む）。
   * 短期：式・試験は分母にも欠席にも入れない。 */
  function schoolRate(db, traineeId, today, ix) {
    ix = ix || index(db);
    const t = ix.tr[traineeId], c = ix.course[t['コースID']], long = c['区分'] === '長期';
    let total = 0, absent = 0, late = 0, held = 0, missing = [];
    Object.keys(ix.sess).filter(k => k.startsWith(c.ID + '|')).forEach(k => {
      const d = k.split('|')[1], a = ix.att[traineeId + '|' + d], mark = a ? a['記号'] : '';
      let miss = false;
      periodsOf(ix.sess[k]).forEach(({ i, s }) => {
        if (!long && (s['種別'] === '式' || s['種別'] === '試験')) return;
        total++;
        const m = mark[i] || '0';
        if (m === '2') absent++;
        if (m === '3') late++;
        if (m !== '0') held++; else if (d <= today) miss = true;
      });
      if (miss) missing.push(d);
    });
    const limit = Math.floor(total * (1 - PASS) + 1e-9);
    return { total, absent, late, held, present: held - absent, missing: missing.sort(),
      absentRate: total ? absent / total : 0, best: total ? (total - absent) / total : 0,
      soFar: held ? (held - absent) / held : null, left: limit - absent, ok: absent <= limit };
  }

  /* ---- 届出計画：その日に有効な版 ----
   * 変更届は「変更前後の早い方の日の前日まで」が期限なので、
   * 提出日より後の訓練日にだけ新しい版を使う。 */
  function plansOf(db, courseId) { return live(db['届出計画']).filter(p => p['コースID'] === courseId).sort((a, b) => a['提出日'] < b['提出日'] ? -1 : 1); }
  function filedDays(db, courseId) {
    const ps = plansOf(db, courseId), out = [];
    ps.forEach((p, i) => {
      const next = ps[i + 1];
      live(db['届出日程']).filter(r => r['計画ID'] === p.ID).forEach(r => {
        if (i > 0 && r['日付'] <= p['提出日']) return;
        if (next && r['日付'] > next['提出日']) return;
        out.push(Object.assign({ plan: p['版'] }, r));
      });
    });
    return out.sort((a, b) => a['日付'] < b['日付'] ? -1 : 1);
  }
  const subj = s => String(s || '').replace(/\s/g, '');
  function dayContent(sessions) {
    const g = b => subj((sessions.find(s => s['帯'] === b && active(s)) || {})['科目名']);
    return [g('午前'), g('午後')];
  }
  function sameContent(filed, sessions) {
    return [subj(filed['午前']), subj(filed['午後'])].sort().join('|') === dayContent(sessions).sort().join('|');
  }

  /* ---- 助成金の出席率 ----
   * 分母：届出計画の対象時間（1日6時間50分、式は30分、研修旅行は0分）
   * 受講：欠席3時限までは出席扱い、4〜7時限の欠席は半日、全欠席は0。
   * 届出計画にない日に受けた訓練は受講に入れない。
   * strict … 届出と科目が違う日も受講に入れない（支給要領どおりの厳しい計算） */
  function subsidyRate(db, traineeId, today, ix, until) {
    ix = ix || index(db);
    const t = ix.tr[traineeId], cid = t['コースID'], days = filedDays(db, cid);
    if (!days.length) return null;
    let total = 0, lost = 0, strictLost = 0, notFiled = [], diff = [], rows = [];
    const filedSet = {};
    days.forEach(f => {
      filedSet[f['日付']] = 1;
      const full = num(f['対象分']); total += full;
      const ss = (ix.sess[cid + '|' + f['日付']] || []).filter(active);
      let credit = full, why = '';
      if (!full) { why = '対象外（研修旅行など）'; }
      else if (until && f['日付'] > until) { why = ''; }
      else if (!ss.length) { credit = 0; why = '届出の日に訓練なし'; }
      else {
        const a = ix.att[traineeId + '|' + f['日付']], ps = periodsOf(ss);
        const ab = a ? ps.filter(({ i }) => a['記号'][i] === '2').length : 0;
        if (ps.length && ab === ps.length) { credit = 0; why = '欠席'; }
        else if (ab >= 4) { credit = Math.min(full, DAY_MIN / 2); why = '半日欠席'; }
        else if (full < DAY_MIN) why = '式（30分）';
        if (credit && full === DAY_MIN && !sameContent(f, ss)) { diff.push(f['日付']); strictLost += credit; why = (why ? why + '・' : '') + '届出と科目が違う'; }
      }
      lost += full - credit;
      rows.push({ d: f['日付'], plan: f.plan, full, credit, why });
    });
    Object.keys(ix.sess).filter(k => k.startsWith(cid + '|')).forEach(k => {
      const d = k.split('|')[1], ss = ix.sess[k].filter(active);
      if (ss.length && !filedSet[d] && ss.some(s => s['種別'] !== '研修旅行')) notFiled.push(d);
    });
    const limit = total * (1 - PASS);
    return { total, lost, best: total ? (total - lost) / total : 0, strict: total ? (total - lost - strictLost) / total : 0,
      left: limit - lost, ok: lost <= limit + 1e-9, notFiled: notFiled.sort(), diff, rows };
  }

  /* ---- 変更届の期限 ---- */
  const changeDeadline = (oldDay, newDay) => addDays(!newDay || oldDay < newDay ? oldDay : newDay, -1);
  function filingAlerts(db, today, ix) {
    ix = ix || index(db); const out = [];
    live(db['コース']).filter(c => plansOf(db, c.ID).length).forEach(c => {
      const f = {}; filedDays(db, c.ID).forEach(r => f[r['日付']] = r);
      const a = {}; Object.keys(ix.sess).filter(k => k.startsWith(c.ID + '|') && ix.sess[k].some(active)).forEach(k => a[k.split('|')[1]] = ix.sess[k]);
      Object.keys(f).filter(d => d > today && !a[d]).forEach(d => out.push({ course: c.ID, date: d, type: '日付', text: '届出の日に訓練がありません', due: addDays(d, -1) }));
      Object.keys(a).filter(d => d > today && !f[d]).forEach(d => out.push({ course: c.ID, date: d, type: '日付', text: '届出にない日に訓練があります', due: addDays(d, -1) }));
      Object.keys(a).filter(d => d > today && f[d] && num(f[d]['対象分']) === DAY_MIN && !sameContent(f[d], a[d])).forEach(d => out.push({ course: c.ID, date: d, type: '科目', text: '届出と科目が違います', due: addDays(d, -1) }));
    });
    return out.sort((p, q) => p.due < q.due ? -1 : 1);
  }

  /* ---- 貸館：時間帯への割り振りと料金 ---- */
  const hm = s => { const m = String(s || '').split(':'); return num(m[0]) + num(m[1]) / 60; };
  const hhmm = h => Math.floor(h) + ':' + String(Math.round((h % 1) * 60)).padStart(2, '0');
  function rentalSlices(b) {
    const s = hm(b['開始']), e = hm(b['終了']), seg = [[0, 12], [12, 17], [17, 24]];
    let left = Math.ceil(e - s - 1e-9); const out = {};
    seg.forEach(([a, z], i) => {
      const h = Math.min(z, e) - Math.max(a, s);
      if (h <= 1e-9 || left <= 0) return;
      const n = Math.min(left, Math.ceil(h - 1e-9)); left -= n;
      out[BANDS[i]] = { hours: n, from: hhmm(Math.max(a, s)), to: hhmm(Math.min(z, e)) };
    });
    return out;
  }
  const rentMul = b => (on(b['市外']) ? 2 : 1) * (on(b['営利']) ? 2 : 1);
  const equipFee = b => split(b['設備']).reduce((a, x) => a + (EQUIP[x] || 0), 0);
  function rentalFee(b) {
    if (on(b['キャンセル'])) return { room: 0, equip: 0 };
    const h = Math.ceil(hm(b['終了']) - hm(b['開始']) - 1e-9);
    return { room: split(b['施設']).reduce((a, r) => a + (RATE[r] || 0) * h * rentMul(b), 0), equip: equipFee(b) };
  }

  /* ---- 日報 ---- */
  function dayReport(db, date, ix) {
    ix = ix || index(db);
    const cells = {}, warn = [], info = { '午前': 0, '午後': 0, '夜間': 0 }, infoCat = {}, who = { '午前': new Set(), '午後': new Set(), '夜間': new Set() };
    const cat = {}; CATS.forEach(c => { cat[c] = {}; infoCat[c] = 0; });
    const cell = (r, b) => cells[r + '|' + b] = cells[r + '|' + b] || { names: [], people: 0, fee: 0, equip: 0, from: '', to: '', c: {} };
    const put = (r, b, name, n, c, ex) => {
      if (!r) { if (n) warn.push(`${name}（${b}）の教室が決まっていません`); return; }
      const x = cell(r, b); if (!x.names.includes(name)) x.names.push(name);
      x.people += n; x.c[c] = (x.c[c] || 0) + n;
      if (ex) { x.fee += ex.fee || 0; x.equip += ex.equip || 0; x.from = ex.from || ''; x.to = ex.to || ''; }
    };
    /* 1) 長期・短期：出席者＋講師。4限(12:10まで)に出た人は、その教室の午後にも数える */
    const slots = {};
    Object.keys(ix.sess).filter(k => k.endsWith('|' + date)).forEach(k => {
      const cid = k.split('|')[0], c = ix.course[cid]; if (!c) return;
      const ss = ix.sess[k].filter(active), trs = (ix.trByCourse[cid] || []).filter(t => t['在籍'] !== '0');
      if (!ss.length || ss.every(s => s['種別'] === '研修旅行')) return;
      const seen = { '午前': new Set(), '午後': new Set(), '夜間': new Set() };
      const noInput = trs.filter(t => { const a = ix.att[t.ID + '|' + date]; return !a || !periodsOf(ss).every(({ i }) => (a['記号'][i] || '0') !== '0'); });
      if (noInput.length) warn.push(`${c['名称']}：出欠が未入力の人が${noInput.length}人います（出席とみなして仮計算）`);
      const okAt = (t, i) => { const a = ix.att[t.ID + '|' + date], m = a ? (a['記号'][i] || '0') : '0'; return m === '0' || isAtt(m); };
      const byBand = {};
      ss.forEach(s => {
        const b = s['帯'], ps = periodsOf(ss).filter(p => p.s === s).map(p => p.i);
        const add = (band, idxs) => {
          const g = slots[band + '|' + s['教室'] + '|' + nameKey(s['講師'])] = slots[band + '|' + s['教室'] + '|' + nameKey(s['講師'])] || { band, room: s['教室'], teacher: s['講師'], names: [], tr: new Set(), cat: c['区分'] };
          const p = trs.filter(t => idxs.some(i => okAt(t, i)));
          if (!p.length) return;
          if (!g.names.includes(c['名称'])) g.names.push(c['名称']);
          p.forEach(t => { g.tr.add(t.ID); if (b !== '夜間') seen[band].add(t.ID); });
        };
        add(b, ps);
        if (b === '午前' && ps.includes(3)) add('午後', [3]);
      });
      ['午前', '午後'].forEach(b => { info[b] += seen[b].size; infoCat[c['区分']] += seen[b].size; if (seen[b].size) who[b].add('訓練生'); });
    });
    /* 同じ教室・同じ帯・同じ科で講師だけ替わる場合は二重に数えない */
    const merged = {};
    Object.values(slots).filter(g => g.tr.size).forEach(g => {
      const k = g.band + '|' + g.room, m = merged[k] = merged[k] || { band: g.band, room: g.room, cat: g.cat, names: [], tr: new Set(), te: new Set() };
      g.names.forEach(n => m.names.includes(n) || m.names.push(n)); g.tr.forEach(t => m.tr.add(t)); m.te.add(nameKey(g.teacher) || '講師');
    });
    Object.values(merged).forEach(m => put(m.room, m.band, m.names.join('・'), m.tr.size + 1, m.cat));
    /* 2) 委託訓練：担当者が入れた人数 */
    let itaku = false; const itakuB = {};
    live(db['委託実績']).filter(r => r['日付'] === date).forEach(r => {
      const c = ix.course[r['コースID']] || { '名称': '委託訓練' };
      BANDS.forEach(b => {
        const n = num(r[b + '人数']); if (!n) return;
        itaku = true; itakuB[b] = 1; put(r['教室'], b, c['名称'], n + num(r['講師数'] === '' ? 1 : r['講師数']), '委託');
        if (b !== '夜間') { info[b] += n; infoCat['委託'] += n; who[b].add('委託'); }
      });
    });
    /* 3) 貸館 */
    const taken = {};
    live(db['貸館']).filter(r => r['日付'] === date && !on(r['キャンセル'])).forEach(r => {
      const sl = rentalSlices(r), rooms = split(r['施設']), n = num(r['人員']), c = RENT_CAT[r['種類']] || '研修講習', main = rooms.find(x => x !== '講師控室') || rooms[0];
      let first = true;
      BANDS.forEach(b => {
        if (!sl[b]) return;
        rooms.filter(x => KEN_ROOMS.includes(x) || TRAIN_ROOMS.includes(x)).forEach(x => {
          if (x === '講師控室') taken[b] = 1;
          put(x, b, r['団体'], x === main ? n : x === '講師控室' ? 2 : num(r['副室人数'] || 5), c,
            { fee: (RATE[x] || 0) * sl[b].hours * rentMul(r), equip: first && x === main ? equipFee(r) : 0, from: sl[b].from, to: sl[b].to });
        });
        first = false;
        const half = Math.ceil(n / 2); info[b] += half; infoCat[c] += half; who[b].add('貸館');
      });
      const other = rooms.filter(x => !KEN_ROOMS.includes(x) && !TRAIN_ROOMS.includes(x) && !['基本料金', '冷暖房費', '駐車場'].includes(x));
      if (other.length) warn.push(`${r['団体']}：施設名「${other.join('・')}」は日報に載せられません`);
    });
    /* 4) 職業相談：委託訓練のある日は午前・午後2人ずつ。貸館が控室を使う帯は貸館を優先 */
    if (itaku) ['午前', '午後'].forEach(b => { if (!taken[b]) put('講師控室', b, '職業相談', 2, '委託'); });

    /* 重なりの警告（別々の利用が同じ教室・同じ帯にある） */
    Object.keys(cells).forEach(k => { if (cells[k].names.length > 1) { const [r, b] = k.split('|'); warn.push(`${r}（${b}）に複数の利用があります：${cells[k].names.join('／')}`); } });

    const sum = { train: {}, ken: {}, fee: {}, equip: {} };
    BANDS.forEach(b => {
      const s = (rs, f) => rs.reduce((a, r) => a + ((cells[r + '|' + b] || {})[f] || 0), 0);
      sum.train[b] = s(TRAIN_ROOMS, 'people'); sum.ken[b] = s(KEN_ROOMS, 'people') + info[b]; sum.fee[b] = s(KEN_ROOMS, 'fee'); sum.equip[b] = s(KEN_ROOMS, 'equip');
    });
    const catTotal = {}; CATS.forEach(c => { catTotal[c] = infoCat[c] + Object.values(cells).reduce((a, x) => a + (x.c[c] || 0), 0); });
    const all = o => BANDS.reduce((a, b) => a + o[b], 0);
    const total = all(sum.train) + all(sum.ken), catSum = CATS.reduce((a, c) => a + catTotal[c], 0);
    if (total !== catSum) warn.push(`教室別 ${total}人 と 種類別 ${catSum}人 が合いません`);
    return { date, cells, info, infoCat, infoWho: { '午前': [...who['午前']], '午後': [...who['午後']], '夜間': [...who['夜間']] }, sum, catTotal, total, catSum, warn };
  }

  function monthReport(db, ym, ix) {
    ix = ix || index(db); const out = [];
    for (let d = ym + '-01'; d.slice(0, 7) === ym; d = addDays(d, 1)) out.push(dayReport(db, d, ix));
    return out;
  }
  /* 4月1日からの累計：運用開始日より前は「月次繰越」を使う */
  function cumulative(db, date, ix) {
    ix = ix || index(db);
    const y = num(date.slice(0, 4)) - (date.slice(5, 7) < '04' ? 1 : 0), from = y + '-04-01';
    const start = ((db['設定'] || []).find(r => r.ID === 'start') || {})['値'] || from;
    const t = {}; CATS.forEach(c => t[c] = 0);
    const have = {};
    live(db['月次繰越']).filter(r => r['年月'] >= from.slice(0, 7) && r['年月'] < start.slice(0, 7) && r['年月'] <= date.slice(0, 7)).forEach(r => { have[r['年月']] = 1; CATS.forEach(c => t[c] += num(r[c])); });
    const lack = [];
    for (let m = from.slice(0, 7); m < start.slice(0, 7) && m <= date.slice(0, 7); m = addDays(m + '-28', 5).slice(0, 7)) if (!have[m]) lack.push(m);
    for (let d = start > from ? start : from; d <= date; d = addDays(d, 1)) { const r = dayReport(db, d, ix); CATS.forEach(c => t[c] += r.catTotal[c]); }
    return { t, lack };
  }

  /* ---- 講師手当 ----
   * 1時限2,200円。合同授業（同じ日・帯・講師）は1回だけ。
   * 全員欠席や中止でも、前日までに講師へ連絡できなかった日は満額（手当欄が空＝支給、「なし」＝支給なし） */
  function teacherPay(db, ym, ix) {
    ix = ix || index(db);
    const T = {}; live(db['講師']).forEach(t => T[nameKey(t['氏名'])] = t);
    const seen = {}, rows = {}, unresolved = [];
    const order = c => num((ix.course[c] || {})['表示順']);
    const add = (cid, teacher, date, n, kind) => {
      const t = T[nameKey(teacher)] || { '氏名': teacher, '単価': '2200', '源泉': '1' };
      if (!num(t['単価'])) return;
      const k = cid + '|' + nameKey(teacher), r = rows[k] = rows[k] || { course: cid, teacher: t['氏名'], unit: num(t['単価']), days: {}, periods: 0, tax: on(t['源泉']) };
      r.days[date] = (r.days[date] || 0) + n; r.periods += n;
    };
    live(db['日程']).filter(s => s['日付'].slice(0, 7) === ym && s['講師'] && s['手当'] !== 'なし' && s['種別'] !== '研修旅行' && (active(s) || s['手当'] === '支給'))
      .sort((a, b) => order(a['コースID']) - order(b['コースID'])).forEach(s => {
        const c = ix.course[s['コースID']] || {}; if (c['区分'] === '委託') return;
        if (s['講師'].includes('/')) { unresolved.push(s); return; }
        const k = s['日付'] + '|' + s['帯'] + '|' + nameKey(s['講師']), n = num(s['時限']);
        if (seen[k] && seen[k] !== s['コースID']) return; seen[k] = s['コースID'];
        add(s['コースID'], s['講師'], s['日付'], n);
      });
    live(db['手当追加']).filter(x => x['日付'].slice(0, 7) === ym).forEach(x => add(x['コースID'], x['講師'], x['日付'], num(x['時限'])));
    const list = Object.values(rows).map(r => { r.pay = r.periods * r.unit; r.taxYen = r.tax ? Math.floor(r.pay * 0.1021 + 1e-6) : 0; r.net = r.pay - r.taxYen; return r; })
      .sort((a, b) => order(a.course) - order(b.course) || (a.teacher < b.teacher ? -1 : 1));
    return { list, unresolved, pay: list.reduce((a, r) => a + r.pay, 0), tax: list.reduce((a, r) => a + r.taxYen, 0) };
  }

  /* ---- 講師手当の支給データ（Accessの「T講師手当データ」と同じ列） ---- */
  const TAX = 0.1021;
  function payRecords(db, payDate) {
    const by = (t, k) => { const o = {}; live(db[t]).forEach(r => { if (r[k]) o[r[k]] = r; }); return o; };
    const te = by('講師', '講師CD'), su = by('科目マスター', '科目CD'), un = by('単価マスター', '単価CD');
    return live(db['手当データ']).filter(r => !payDate || r['支払日'] === payDate).map(r => {
      const unit = num((un[r['単価CD']] || {})['単価']), hours = num(r['時間']), amount = Math.floor(unit * hours + 1e-6), t = te[r['講師CD']];
      const taxable = !t || on(t['源泉']), tax = taxable ? Math.floor(amount * TAX + 1e-6) : 0, adj = num(r['税調整額']), fare = num(r['交通費']);
      return { row: r, no: r.NO, payDate: r['支払日'], month: String(num(r['月CD'])), tcd: r['講師CD'], teacher: String((t || {})['氏名'] || '（講師CD ' + r['講師CD'] + '）').replace(/　/g, ' '), scd: r['科目CD'], subject: (su[r['科目CD']] || {})['科目名'] || '', unit, hours, amount, tax, adj, fare, net: amount - tax - adj + fare };
    }).sort((a, b) => (a.scd + a.tcd < b.scd + b.tcd ? -1 : 1));
  }
  /* 訓練の実績から、その月の支給データの案を作る */
  function payDraft(db, ym, payDate) {
    const p = teacherPay(db, ym), ix = index(db), te = {}, un = {}, bad = [];
    live(db['講師']).forEach(t => te[nameKey(t['氏名'])] = t); live(db['単価マスター']).forEach(u => un[num(u['単価'])] = u['単価CD']);
    let no = live(db['手当データ']).concat((db['手当データ'] || []).filter(r => on(r['削除']))).reduce((m, r) => Math.max(m, num(r.NO)), 0);
    const rows = p.list.map(r => {
      const t = te[nameKey(r.teacher)] || {}, c = ix.course[r.course] || {};
      if (!t['講師CD']) bad.push(`講師「${r.teacher}」に講師CDがありません`); if (!c['科目CD']) bad.push(`コース「${c['名称'] || r.course}」に科目CDがありません`); if (!un[r.unit]) bad.push(`単価${r.unit}円が単価マスターにありません`);
      no++; return { ID: 'pay-' + no, NO: String(no), '支払日': payDate, '月CD': ym.slice(5), '講師CD': t['講師CD'] || '', '科目CD': c['科目CD'] || '', '単価CD': un[r.unit] || '', '時間': String(r.periods), '交通費': '0', '税調整額': '0' };
    });
    return { rows, bad: [...new Set(bad)], unresolved: p.unresolved };
  }

  const autoNotes = (db, d) => [...new Set(live(db['貸館']).filter(x => x['日付'] === d && !on(x['キャンセル'])).map(x => `・${x['団体']}：${x['目的']}`))].join('\n');


  /* =====================================================================
   * 第2版：開講可否・修了・募集の期限
   * ===================================================================== */
  /* 開講可否判断ツール（Ver.3.0.0）と同じ計算。c＝採算の1行、o＝人数などの条件 */
  function profit(db, c, o, today) {
    const n1 = num(o.対象), n2 = num(o.対象外), n3 = num(o.高齢), n = n1 + n3, y = +today.slice(0, 4) - (+today.slice(5, 7) >= 4 ? 0 : 1);
    let grant = num(c['補助単価']);
    if (c['補助方式'] === '定額' && n > 0) { const ken = n >= 3 ? 1799000 + n * 76000 : (num(c['猶予年数']) - (y - num(c['最終3人年度'])) >= 0 ? 2027000 : 0); grant += (ken + ken * 3 / 2 / 6) / n; }
    const price = {}; live(db['教材']).forEach(t => price[t['教材名']] = num(t['単価']));
    const names = String(c['教材'] || '').split('|').filter(Boolean), books = names.reduce((a, t) => a + (price[t] || 0), 0), noPrice = names.filter(t => !(t in price));
    const per = (on(c['教材別途']) ? 0 : books) + 500 * num(c['月数']) + num(c['その他人']);
    const income = (grant + num(c['受講料対象'])) * n1 + num(c['受講料対象外']) * n2 + (grant + num(c['受講料対象外'])) * n3;
    const teacher = 2200 * num(c['時間']) * num(c['日数']) + (num(c['月数']) >= 3 ? 2200 : 0);
    const fixed = teacher + (on(o.先生教材) ? books + num(c['先生加算']) : 0) + (on(o.学校教材) ? books : 0) + num(c['その他固定']);
    const guard = on(o.夜) ? 1894 * 4.5 * num(o.開放日数) : on(o.土) ? 2046 * 3.5 * num(o.開放日数) : 0;
    const variable = per * (n1 + n2 + n3), gain = income - variable - fixed - guard;
    return { grant, books, noPrice, per, income, teacher, fixed, guard, variable, gain, ok: gain >= 30000, empty: !num(c['日数']) && c['補助方式'] !== '定額' };
  }
  const addMonths = (d, k) => { const [y, m, q] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + k, Math.min(q, last))).toISOString().slice(0, 10); };
  /* 募集の期限：3か月前に動き出し、2か月前までに案内、2週間前に開講案内 */
  const recruitDates = start => ({ start: addMonths(start, -3), dm: addMonths(start, -2), guide: addDays(start, -14) });
  function recruitTodo(r, today) {
    if (!r['開講日'] || r['判断'] === '見送り' && r['案内送付日'] || r['コースID'] || r['開講日'] < today) return null;
    const d = recruitDates(r['開講日']);
    if (!r['DM送付日'] && !r['判断']) return today >= d.start ? { what: '案内DMを送る', by: d.dm } : null;
    if (!r['判断']) return today >= addDays(d.guide, -14) ? { what: '開講できるか判断する', by: d.guide } : null;
    if (!r['案内送付日']) return today >= addDays(d.guide, -14) || r['判断'] === '見送り' ? { what: r['判断'] === '見送り' ? '見送りの連絡を送る' : '開講案内と日程を送る', by: d.guide } : null;
    return { what: '開講準備をしてコースを作る', by: r['開講日'] };
  }
  /* 次の修了番号（年度の令和年ごとの通し番号） */
  const nextCert = (db, date) => { const y = +date.slice(0, 4) - 2018 - (+date.slice(5, 7) >= 4 ? 0 : 1); return { year: y, no: live(db['修了者']).filter(r => num(r['年']) === y).reduce((m, r) => Math.max(m, num(r['番'])), 0) + 1 }; };
  /* 貼り付けた日程表の読み取り：日付・科目・時限・講師・教室・時間帯（タブ区切り） */
  function parsePlan(text, year, course) {
    const out = [], bad = []; let py = year, pm = 0;
    String(text || '').split(/\r?\n/).forEach((l, i) => {
      if (!l.trim()) return; const c = l.split('\t').map(x => x.trim().normalize('NFKC')), m = c[0].match(/^(?:(\d{4})[\/\-年])?(\d{1,2})[\/\-月](\d{1,2})日?/);
      if (!m) { bad.push(`${i + 1}行目：日付が読み取れません（${c[0].slice(0, 12)}）`); return; }
      if (m[1]) py = +m[1]; else if (pm && +m[2] < pm - 6) py++; pm = +m[2];
      const d = `${py}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, t = new Date(d + 'T00:00:00Z');
      if (isNaN(t) || t.toISOString().slice(0, 10) !== d) { bad.push(`${i + 1}行目：${c[0]}という日はありません`); return; }
      const name = l.split('\t')[1] ? l.split('\t')[1].trim() : '', k = num(c[2]);
      if (!name) { bad.push(`${i + 1}行目：科目名がありません`); return; } if (!(k >= 1 && k <= 8)) { bad.push(`${i + 1}行目：時限は1〜8の数字で入れてください`); return; }
      const band = ['午前', '午後', '夜間'].includes(c[5]) ? c[5] : course['時間帯'] === '夜' ? '夜間' : '午前', kind = /入\s*校\s*式|修\s*了\s*式/.test(name) ? '式' : /試験/.test(name) ? '試験' : /研修旅行/.test(name) ? '研修旅行' : '通常';
      const base = `${course.ID}-${d}-${band}`, dup = out.filter(x => x.ID.startsWith(base)).length;
      out.push({ ID: base + (dup ? '-' + (dup + 1) : ''), 'コースID': course.ID, '日付': d, '帯': band, '科目名': name, '時限': String(k), '講師': (l.split('\t')[3] || '').trim(), '教室': c[4] || course['既定教室'] || '', '種別': kind, '状態': '', '手当': '', '備考': '' });
    });
    return { rows: out, bad };
  }
  const api = { profit, addMonths, recruitDates, recruitTodo, nextCert, parsePlan, autoNotes, payRecords, payDraft, num, on, live, nameKey, BANDS, TRAIN_ROOMS, KEN_ROOMS, CATS, EQUIP, RATE, DAY_MIN, addDays, wday, split, active, index, periodsOf, schoolRate, plansOf, filedDays, subsidyRate, changeDeadline, filingAlerts, rentalSlices, rentalFee, dayReport, monthReport, cumulative, teacherPay, sameContent };
  if (typeof module !== 'undefined') module.exports = api; else root.L = api;
})(typeof window !== 'undefined' ? window : globalThis);
