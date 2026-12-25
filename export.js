/* =====================================================================
 * 元の様式での出力
 *  - Excel：元のファイルの書式を保ったまま、値だけを差し込む
 *  - 講師手当の3様式：元のAccessレポートと同じ座標・書体で描く
 * ===================================================================== */
(function () {
  'use strict';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const loaded = {};
  const script = src => loaded[src] = loaded[src] || new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; ng(new Error('様式の読み込みに失敗しました')); }; document.head.append(s); });
  const colNo = r => { let n = 0; for (const c of r.replace(/\d+/, '')) n = n * 26 + c.charCodeAt(0) - 64; return n; };

  /* ---------- Excelのひな形 ---------- */
  async function open(name) {
    await script('vendor/jszip.min.js'); if (!(window.TPL || {})[name]) await script('vendor/templates.js?v=2'); if (!window.TPL[name]) await script('vendor/forms.js?v=2');
    const zip = await JSZip.loadAsync(window.TPL[name], { base64: true }), P = new DOMParser(), X = new XMLSerializer();
    const xml = async p => P.parseFromString(await zip.file(p).async('string'), 'application/xml');
    const wb = await xml('xl/workbook.xml'), rel = await xml('xl/_rels/workbook.xml.rels'), docs = {};
    const path = {}; [...rel.getElementsByTagName('Relationship')].forEach(r => path[r.getAttribute('Id')] = r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/'));
    const sheets = {}; [...wb.getElementsByTagNameNS(NS, 'sheet')].forEach(s => sheets[s.getAttribute('name')] = path[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')]);
    async function sheet(n) {
      const p = sheets[n]; if (!p) throw new Error('様式に「' + n + '」がありません');
      const d = docs[p] = docs[p] || await xml(p), data = d.getElementsByTagNameNS(NS, 'sheetData')[0];
      const rows = {}; [...data.children].forEach(r => rows[r.getAttribute('r')] = r);
      const row = r => { if (!rows[r]) { const e = d.createElementNS(NS, 'row'); e.setAttribute('r', r); const nx = [...data.children].find(x => +x.getAttribute('r') > r); data.insertBefore(e, nx || null); rows[r] = e; } return rows[r]; };
      return {
        set(ref, v) {
          const e = row(+ref.replace(/\D+/, '')); let c = [...e.children].find(x => x.getAttribute('r') === ref);
          if (!c) { c = d.createElementNS(NS, 'c'); c.setAttribute('r', ref); const n0 = colNo(ref), nx = [...e.children].find(x => colNo(x.getAttribute('r')) > n0); e.insertBefore(c, nx || null); }
          while (c.firstChild) c.firstChild.remove(); c.removeAttribute('t');
          if (v === '' || v == null) return;
          if (v.f) { const x = d.createElementNS(NS, 'f'); x.textContent = v.f; c.append(x); }
          else if (typeof v === 'number') { const x = d.createElementNS(NS, 'v'); x.textContent = v; c.append(x); }
          else { c.setAttribute('t', 'inlineStr'); const i = d.createElementNS(NS, 'is'), t = d.createElementNS(NS, 't'); t.setAttribute('xml:space', 'preserve'); t.textContent = v; i.append(t); c.append(i); }
        },
        hide(r, h) { const e = row(r); if (h) e.setAttribute('hidden', '1'); else e.removeAttribute('hidden'); }
      };
    }
    const visible = (n, on) => { const e = [...wb.getElementsByTagNameNS(NS, 'sheet')].find(x => x.getAttribute('name') === n); if (on) e.removeAttribute('state'); else e.setAttribute('state', 'hidden'); };
    async function done(file) {
      Object.keys(docs).forEach(p => zip.file(p, X.serializeToString(docs[p])));
      /* 開いたときに全部の数式を計算し直させる */
      let cp = wb.getElementsByTagNameNS(NS, 'calcPr')[0]; if (!cp) { cp = wb.createElementNS(NS, 'calcPr'); wb.documentElement.append(cp); } cp.setAttribute('fullCalcOnLoad', '1');
      zip.file('xl/workbook.xml', X.serializeToString(wb));
      const b = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      saveBlob(b, file);
    }
    return { sheet, done, visible };
  }
  function saveBlob(b, file) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

  /* 日報（1か月分のブック） */
  async function nippo(db, ym) {
    const w = await open('nippo'), ix = L.index(db), [y, m] = ym.split('-').map(Number), z = n => n ? n : '';
    const c = await w.sheet('整理シート'); c.set('E3', y); c.set('E4', m);
    const carry = m === 4 ? {} : L.cumulative(db, L.addDays(ym + '-01', -1), ix).t, CC = { '長期': 'O', '短期': 'P', '委託': 'Q', '研修講習': 'T', '試験会場': 'U', '会議': 'V' };
    const s0 = await w.sheet('0日'); L.CATS.forEach(k => s0.set(CC[k] + '11', z(carry[k])));
    const KEN = { '第1教室': 11, '実習室': 17, '講師控室': 23, '視聴覚室': 29, '第2教室': 35, '第3教室': 41, '第4教室': 47 };
    for (const r of L.monthReport(db, ym, ix)) {
      if (!r.total && !db['日報'].some(x => x['日付'] === r.date)) continue;
      const s = await w.sheet(+r.date.slice(8) + '日'), cat = {}, add = (row, o) => { cat[row] = cat[row] || {}; Object.keys(o).forEach(k => cat[row][k] = (cat[row][k] || 0) + o[k]); };
      s.set('B2', Math.round(Date.parse(r.date + 'T00:00:00Z') / 864e5) + 25569);
      L.BANDS.forEach((b, i) => {
        L.TRAIN_ROOMS.forEach((rm, j) => { const x = r.cells[rm + '|' + b]; if (!x) return; const q = 10 + j * 2, col = 'CDE'[i]; s.set(col + q, x.names.join('・')); s.set(col + (q + 1), z(x.people)); add(q + 1, x.c); });
        Object.keys(KEN).forEach(rm => { const x = r.cells[rm + '|' + b]; if (!x) return; const q = KEN[rm], col = 'IJK'[i]; s.set(col + q, x.names.join('・')); s.set(col + (q + 1), x.from ? x.from + '-' + x.to : ''); s.set(col + (q + 2), z(x.people)); s.set(col + (q + 3), z(x.fee)); if (x.equip) s.set(col + (q + 4), x.equip); add(q + 2, x.c); });
        if (r.info[b]) { s.set('IJK'[i] + '54', r.infoWho[b].join('・')); s.set('IJK'[i] + '55', r.info[b]); }
      });
      add(55, r.infoCat); Object.keys(cat).forEach(q => L.CATS.forEach(k => { if (cat[q][k]) s.set(CC[k] + q, cat[q][k]); }));
      const n = L.live(db['日報']).find(x => x['日付'] === r.date); if (n) s.set('C4', n['天候']); { String((n ? n['特記事項'] : L.autoNotes(db, r.date)) || '').split('\n').slice(0, 9).forEach((t, i) => s.set('B' + (49 + i), t)); }
    }
    await w.done(`教室利用状況（日報）_R${String(y - 2018).padStart(2, '0')}.${String(m).padStart(2, '0')}.xlsx`);
  }

  /* 事業主向け出席状況（訓練生ごとのブック） */
  async function owner(db, tid, extra, principal) {
    const w = await open('owner'), ix = L.index(db), t = ix.tr[tid], c = ix.course[t['コースID']], gr = +((c['名称'].match(/(\d)年$/) || [])[1] || 1), fy = +c['年度'];
    const s = await w.sheet('氏名'); s.set('A1', c['名称'].replace(/\d年$/, '')); s.set('B1', t['氏名']); s.set('D3', fy - gr + 1);
    const tot = L.schoolRate(db, tid, '0000-00-00', ix).total; s.set(['D15', 'D29', 'D43'][gr - 1], tot);
    const by = {}; Object.keys(ix.sess).filter(k => k.startsWith(c.ID + '|')).forEach(k => { const d = k.split('|')[1]; if (ix.sess[k].some(L.active)) (by[d.slice(0, 7)] = by[d.slice(0, 7)] || []).push(d); });
    for (const ym of Object.keys(by).sort()) {
      const m = +ym.slice(5), q = await w.sheet(`${gr}年${m}`), ds = by[ym].sort(); if (ds.length > 9) throw new Error(`${m}月の訓練日が${ds.length}日あり、様式の9行に入りません。画面の様式を印刷してください`);
      ds.forEach((d, i) => { q.set('H' + (3 + i), +d.slice(8)); const a = ix.att[tid + '|' + d]; L.periodsOf(ix.sess[c.ID + '|' + d]).forEach(p => { const k = a && +a['記号'][p.i]; if (k) q.set('IJKLMNOP'[p.i] + (3 + i), k); }); });
      const ZM = String(m).replace(/\d/g, x => '０１２３４５６７８９'[x]), sp = m === 4 ? '４月' : `４～　${ZM}月`;
      q.set('H20', `${ZM}月分　出　席　状　況`); q.set('D44', ` ５．出席時数（${sp}）`); q.set('D46', ` ６．欠席時数（${sp}）`); q.set('D48', ` ７．欠 席 率（${sp}）`);
      q.set('M17', '校長　' + principal); (extra(tid, ym) || []).forEach((x, i) => q.set('D' + (56 + i), x));
    }
    await w.done(`${c['名称']}_${t['氏名'].replace(/[\s　]/g, '')}_出席状況.xlsx`);
  }

  /* 講師手当支給明細表（月ごと） */
  async function payBook(db, ym) {
    const w = await open('pay'), s = await w.sheet('支給明細表'), ix = L.index(db), p = L.teacherPay(db, ym, ix), [y, m] = ym.split('-').map(Number);
    s.set('E1', `令和${y - 2018}年${m}月分　　講師手当支給明細表`);
    /* [題名の行, 見出しの行, 最初の行, 最後の行, 合計の行] */
    const SEC = [[3, 5, 6, 18, 19], [21, 23, 24, 29, 30], [32, 34, 35, 42, 43], [45, 47, 48, 50, 51], [53, 55, 56, 57, 58], [60, 62, 63, 64, 65], [67, 69, 70, 75, 76], [78, 80, 81, 86, 87], [89, 91, 92, 92, 93], [95, 97, 98, 103, 104]], used = {};
    const by = {}; p.list.forEach(r => (by[r.course] = by[r.course] || []).push(r));
    const pref = ['木造建築', '左官', '塑性'];
    for (const cid of Object.keys(by)) {
      const c = ix.course[cid] || { '名称': cid, '区分': '' }, rs = by[cid], k = pref.findIndex(x => c['名称'].startsWith(x)); let i = k >= 0 && !used[k] ? k : -1;
      if (i < 0) i = SEC.map((q, j) => [j, q[3] - q[2] + 1]).filter(([j, n]) => j > 2 && !used[j] && n >= rs.length).sort((a, b) => a[1] - b[1]).map(x => x[0])[0];
      if (i == null || rs.length > SEC[i][3] - SEC[i][2] + 1) throw new Error(`${c['名称']}の講師が、元の様式の行数に入りきりません`);
      used[i] = 1; const q = SEC[i], ds = [...new Set(rs.flatMap(r => Object.keys(r.days)))].sort(), C = n => (n > 26 ? 'A' : '') + String.fromCharCode(64 + (n > 26 ? n - 26 : n));
      if (ds.length > 25) throw new Error('支給日が様式の列数に入りきりません');
      s.set('E' + q[0], (c['区分'] === '長期' ? '普通課程　' : c['区分'] === '委託' ? '委託　' : '短期課程　') + c['名称'].replace(/\d年$/, ''));
      ds.forEach((d, j) => s.set(C(7 + j) + q[1], +d.slice(8)));
      rs.forEach((r, n) => { const z = q[2] + n; s.set('A' + z, r.teacher); s.set('B' + z, r.unit); s.set('E' + z, n + 1); ds.forEach((d, j) => { if (r.days[d]) s.set(C(7 + j) + z, r.days[d]); }); });
      for (let r = q[0]; r <= q[4] + 1; r++) s.hide(r, r >= q[2] + rs.length && r <= q[3]);
    }
    SEC.forEach((q, i) => { if (!used[i]) for (let r = q[0]; r <= q[4] + 1; r++) if (r <= 104) s.hide(r, true); });
    await w.done(`講師手当支給明細表_R${String(y - 2018).padStart(2, '0')}.${String(m).padStart(2, '0')}.xlsx`);
  }

  /* ---------- 講師手当の3様式（Accessレポートと同じ配置。単位はポイント） ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Y = n => '¥' + Number(n || 0).toLocaleString('ja-JP');
  const T = (x, top, size, s, o) => `<text x="${x}" y="${(top + size * .86).toFixed(1)}" font-size="${size}"${o && o.r ? ' text-anchor="end"' : ''}${o && o.b ? ' font-weight="700"' : ''}${o && o.f ? ` fill="${o.f}"` : ''} xml:space="preserve">${esc(s)}</text>`;
  const R = (x, y, w, h, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
  const page = (w, h, font, body) => `<svg class="pg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="font-family:${font}" fill="#000">${body}</svg>`;
  const MARU = "'HG丸ｺﾞｼｯｸM-PRO','HGMaruGothicMPRO','BIZ UDPGothic','Hiragino Maru Gothic ProN','Kosugi Maru',sans-serif", PG = "'ＭＳ Ｐゴシック','MS PGothic','Hiragino Sans','Noto Sans JP',sans-serif", MIN = "'ＭＳ 明朝','MS Mincho','Hiragino Mincho ProN','Noto Serif JP',serif";
  const two = n => { const p = String(n).split(/[\s　]+/); return [p[0], p.slice(1).join(' ')]; };

  function slips(recs, payDate) {
    const by = {}; recs.forEach(r => (by[r.tcd + r.teacher] = by[r.tcd + r.teacher] || []).push(r));
    const pd = payDate.replace(/-/g, '/'), pages = []; let y = 80.3, cur = [];
    Object.keys(by).sort().forEach(k => {
      const rs = by[k].sort((a, b) => (a.scd + a.month < b.scd + b.month ? -1 : 1)), h = 121.2 + 25.05 * rs.length;
      if (y + h > 693 && cur.length) { pages.push(cur); cur = []; y = 80.3; }
      const [f, g] = two(rs[0].teacher), t = n => rs.reduce((a, r) => a + r[n], 0), a = y; let o = R(17, a, 480.2, 59, '#ececec');
      o += T(20.6, a + 9.4, 13, f, { b: 1 }) + T(59.8, a + 9.4, 13, g, { b: 1 }) + T(116.1, a + 9.3, 13, '殿') + T(142.5, a + 6.3, 11, '講師手当支給明細書', { b: 1 }) + T(260.4, a + 6.3, 11, '職業訓練法人', { b: 1 }) + T(337.9, a + 6.3, 11, '上越職業訓練協会', { b: 1 }) + T(489.6, a + 17.6, 9, pd, { r: 1, f: '#282828' })
        + T(20.5, a + 29, 9, '講師№:', { f: '#576793' }) + T(60.4, a + 29, 9, rs[0].tcd)
        + [[191.1, '単'], [211, '価'], [234.9, '時間'], [273.4, '支給額'], [323, '所得税'], [385.3, '交通費'], [440, '支払支給額']].map(([x, s]) => T(x, a + 32.1, 10, s, { f: '#282828' })).join('')
        + [[23.7, '月分'], [90.2, '科'], [120, '目'], [149.9, '名']].map(([x, s]) => T(x, a + 43.7, 10, s, { f: '#282828' })).join('');
      rs.forEach((r, i) => { const q = a + 59 + 25.05 * i; o += R(17, q, 480.2, 25.05, i % 2 ? '#eeeeee' : '#d8d8d8') + T(41.2, q + 6.2, 9, r.month, { r: 1, f: '#282828' }) + T(51.4, q + 6.3, 10, r.subject, { f: '#282828' }) + [[223.3, Y(r.unit)], [309.1, Y(r.amount)], [362.5, Y(r.tax)], [414.3, Y(r.fare)], [485.6, Y(r.net)]].map(([x, s]) => T(x, q + 6.3, 10, s, { r: 1, f: '#282828' })).join('') + T(251, q + 6.2, 9, r.hours, { r: 1, f: '#282828' }); });
      const q = a + 71.2 + 25.05 * rs.length; o += T(206.8, q, 10, '合計') + [[304, t('amount')], [362.6, t('tax')], [417.4, t('fare')], [485.2, t('net')]].map(([x, n]) => T(x, q, 10, Y(n), { r: 1 })).join('');
      o += `<line x1="29" x2="485" y1="${a + 109.8 + 25.05 * rs.length}" y2="${a + 109.8 + 25.05 * rs.length}" stroke="#bfbfbf" stroke-width="3" stroke-dasharray="6"/>`;
      cur.push(o); y += h;
    });
    if (cur.length) pages.push(cur);
    const head = [[23.7, '支払月'], [83.5, '科'], [113.3, '目'], [143.2, '名'], [177, '単'], [196.8, '価'], [226.2, '時間'], [270.4, '支給額'], [314.6, '所得税'], [376.8, '交通費'], [431.8, '支払支給額']].map(([x, s]) => T(x, 38.9, 10, s)).join('') + '<line x1="18.8" x2="483" y1="63" y2="65.6" stroke="#969696" stroke-width="3" stroke-dasharray=".75"/>';
    return pages.map((p, i) => page(515.88, 728.52, MARU, head + p.join('') + T(409.9, 700.2, 8, `${i + 1}/${pages.length} ページ`, { f: '#2da2bf' }))).join('');
  }
  function labels(recs) {
    const seen = {}, list = recs.filter(r => { const k = r.tcd + '|' + r.teacher; if (seen[k]) { if (!seen[k].months.includes(r.month)) seen[k].months.push(r.month); return false; } seen[k] = { r, months: [r.month] }; return true; }).map(r => seen[r.tcd + '|' + r.teacher]).sort((a, b) => (a.r.tcd < b.r.tcd ? -1 : 1));
    const out = []; for (let i = 0; i < list.length; i += 12) out.push(page(595.32, 841.92, MIN, list.slice(i, i + 12).map((q, j) => { const x = j % 2 * 248.3, y = Math.floor(j / 2) * 119.85, [f, g] = two(q.r.teacher); return T(77 + x, 67.6 + y, 12, q.months.join('・') + '月分') + T(71.8 + x, 95.6 + y, 16, f) + T(114.5 + x, 95.6 + y, 16, g) + T(114.5 + x + g.length * 16 + 14.6, 95.6 + y, 16, '殿') + T(148 + x, 127.7 + y, 12, '講師№') + T(191.8 + x, 127.7 + y, 12, q.r.tcd); }).join('')));
    return out.join('');
  }
  function ledger(recs, payDate, today) {
    const jp = d => `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8)}日`, by = {}; recs.forEach(r => (by[r.scd] = by[r.scd] || []).push(r));
    const blue = '#5c83b4', pages = [[]]; let y = 74.1; const need = h => { if (y + h > 556) { pages.push([]); y = 74.1; } }, put = s => pages[pages.length - 1].push(s);
    const S = (rs, k) => rs.reduce((a, r) => a + r[k], 0), B = { b: 1 };
    Object.keys(by).sort().forEach((k, gi) => {
      const rs = by[k].sort((a, b) => (a.tcd < b.tcd ? -1 : 1)); need(48); put(T(36.2, y, 9, k, { f: blue, b: 1 })); y += 13.8;
      rs.forEach(r => { need(17.3); put(T(29.9, y, 9, r.subject) + T(125.8, y, 9, r.payDate.replace(/-/g, '/')) + T(198.6, y, 9, r.month, { r: 1 }) + T(203.1, y, 9, r.tcd) + T(246.3, y, 9, two(r.teacher)[0]) + T(246.3 + Math.max(2, two(r.teacher)[0].length) * 9 + 6, y, 9, two(r.teacher)[1]) + [[365.6, Y(r.unit)], [405.4, r.hours], [474.2, Y(r.amount)], [529.6, Y(r.adj)], [576, Y(r.tax)], [635.2, Y(r.fare)], [714.8, Y(r.net)]].map(([x, s]) => T(x, y, 9, s, { r: 1 })).join('') + T(777.4, y + 2.8, 9, r.no, { r: 1 })); y += 17.27; });
      need(24); y -= 2.9; put(T(36.8, y, 9, `集計 '科目CD' =  ${k} (${rs.length} 詳細レコード)`)); y += 10.8; put(T(36.7, y, 9, '合計', B) + [[471.7, 'amount'], [528.4, 'adj'], [579.1, 'tax'], [636.2, 'fare'], [717.8, 'net']].map(([x, n]) => T(x, y + .6, 9, Y(S(rs, n)), { r: 1 })).join('')); y += 13.1;
    });
    need(12); y += 4.1; put(T(363.7, y, 9, '総計', B) + [[473.7, 'amount'], [527.7, 'adj'], [592.1, 'tax'], [641, 'fare'], [721.8, 'net']].map(([x, n]) => T(x, y, 9, Y(S(recs, n)), { r: 1 })).join(''));
    const H = [[35.4, 70.8, '科目CD'], [73.8, 118.8, '科目名'], [121.8, 171, '支払日'], [174, 199.2, '月'], [202.2, 242.4, '講師CD'], [245.4, 318, '氏　 名'], [321, 366, '単価'], [369, 406.2, '時間'], [409.2, 474.6, '金額'], [477.6, 530.4, '税調整額'], [533.4, 576.6, '所得税'], [579.6, 636, '交通費'], [664.2, 715.2, '支給額'], [728.5, 779.5, 'RC-№']];
    return pages.map((p, i) => page(841.92, 595.32, PG, (i ? '' : T(21.6, 21.7, 20, '科目別 講師手当データ一覧', { b: 1, f: '#242732' }) + T(693.4, 24.6, 8, jp(today))) + H.map(([a, b, s]) => R(a, 46, (b - a).toFixed(1), 14.4, '#a0a1a2') + `<text x="${(a + b) / 2}" y="54.5" font-size="9" text-anchor="middle" font-weight="700" fill="#242732" xml:space="preserve">${s}</text>`).join('') + p.join('') + T(21.6, 568, 8, jp(today)) + T(799.2, 568, 8, `${i + 1}/${pages.length} ページ`, { r: 1 }))).join('');
  }

  /* ---------- 第2版の様式 ---------- */
  const serial = d => d ? Math.round(Date.parse(d + 'T00:00:00Z') / 864e5) + 25569 : '';
  const xe = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const safe = s => String(s).replace(/[\\/:*?"<>|\s　]/g, '');
  /* Wordのひな形に差し込む。list が2件以上なら、1人1ページで1つのファイルにまとめる */
  async function word(name, list, file) {
    await script('vendor/jszip.min.js'); if (!(window.TPL || {})[name]) await script('vendor/forms.js?v=2');
    const zip = await JSZip.loadAsync(window.TPL[name], { base64: true }), p = 'word/document.xml', t = await zip.file(p).async('string');
    const a = t.indexOf('<w:body>') + 8, z = t.lastIndexOf('<w:sectPr'), body = t.slice(a, z), fill = v => body.replace(/\{\{(.+?)\}\}/g, (m, k) => { if (!(k in v)) throw new Error('差し込む項目「' + k + '」がありません'); return xe(v[k]); });
    zip.file(p, t.slice(0, a) + list.map(fill).join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>') + t.slice(z));
    saveBlob(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), file);
  }
  /* 修了証書（1ファイル20人まで） */
  async function cert(list, o, principal) {
    for (let k = 0; k < list.length; k += 20) {
      const w = await open('cert'), s = await w.sheet('入力シート'), g = list.slice(k, k + 20); s.set('J2', o.科); s.set('J4', o.日.slice(0, 4) - 2018); s.set('J5', +o.日.slice(5, 7)); s.set('J6', +o.日.slice(8)); s.set('J8', o.時間);
      for (let i = 0; i < 20; i++) { const n = i ? `(${i + 1})` : '修了証書(1)', r = 11 + i, x = g[i]; w.visible(n, !!x); if (!x) continue; s.set('I' + r, x.氏名); s.set('J' + r, serial(x.生年月日)); s.set('K' + r, `${o.年} -`); s.set('L' + r, x.番); const c = await w.sheet(n); c.set('P35', o.課程); c.set('P53', principal.replace(/[\s　]/g, '').split('').join(' ')); }
      await w.done(`修了証書_${safe(o.科)}${list.length > 20 ? '_' + (k / 20 + 1) : ''}.xlsx`);
    }
  }
  /* 修了者名簿 */
  async function roll(list, file) {
    if (list.length > 200) throw new Error('一度に出せるのは200人までです');
    const w = await open('roll'), s = await w.sheet('修了者');
    list.forEach((x, i) => { const r = 5 + i; [['C', +x['年']], ['D', '-'], ['E', +x['番']], ['F', x['課程']], ['G', x['科目名']], ['H', +x['時間'] || x['時間']], ['I', x['氏名']], ['J', serial(x['生年月日'])], ['K', serial(x['修了日'])], ['L', x['郵便番号'] ? '〒' : ''], ['M', x['郵便番号']], ['N', x['住所']], ['P', x['事業所']]].forEach(([c, v]) => s.set(c + r, v)); });
    for (let r = 5 + list.length; r < 205; r++) s.hide(r, true);
    await w.done(file);
  }
  /* 金種表 */
  async function coin(recs, payDate, month) {
    const w = await open('coin'), s = await w.sheet('金種表'), by = {}; recs.forEach(r => { const k = r.tcd + '|' + r.teacher; by[k] = (by[k] || 0) + r.net; }); const ks = Object.keys(by).sort();
    if (ks.length > 36) throw new Error('金種表に入るのは36人までです');
    s.set('B1', serial(payDate)); s.set('E1', `${month}月講師手当　金種`); ks.forEach((k, i) => { const r = 3 + i; s.set('A' + r, i + 1); s.set('B' + r, k.split('|')[0]); s.set('C' + r, k.split('|')[1]); s.set('D' + r, by[k]); });
    for (let r = 3 + ks.length; r < 39; r++) s.hide(r, true); await w.done(`講師金種_${payDate}.xlsx`);
  }
  /* 訓練生名簿（雇用保険の番号は、データに入れていないので空欄のまま） */
  async function meibo(list, o) {
    if (list.length > 51) throw new Error('名簿に入るのは51人までです');
    const w = await open('meibo'), s = await w.sheet('訓練生名簿'), dt = d => d ? ['R' + (d.slice(0, 4) - 2018), +d.slice(5, 7), +d.slice(8)] : ['', '', ''];
    list.forEach((x, i) => { const r = 4 + i, a = dt(o.開始), b = dt(o.終了), g = String(x['卒業'] || '').split('.'), age = x['生年月日'] && o.開始 ? o.開始.slice(0, 4) - x['生年月日'].slice(0, 4) - (o.開始.slice(5) < x['生年月日'].slice(5) ? 1 : 0) : '';
      const v = { B: i + 1, C: o.課程, D: o.科, E: o.時間, F: a[0], G: a[1], H: a[2], I: b[0], J: b[1], K: b[2], L: x['氏名'], M: x['フリガナ'], N: x['性別'], O: x['本籍'], P: serial(x['生年月日']), Q: age, R: x['最終学歴'], S: x['学部科'], T: g[0], U: g[1], V: g[2], W: x['電話'], X: x['携帯'], Y: x['郵便番号'], Z: x['住所'], AA: x['事業所'], AB: x['事業所電話'], AC: x['事業所FAX'], AD: x['事業所郵便番号'], AE: x['事業所住所'], AF: serial(x['雇用年月日']), AN: x['メール'] };
      Object.keys(v).forEach(c => s.set(c + r, v[c] == null ? '' : v[c])); });
    for (let r = 4 + Math.max(list.length, 1); r < 55; r++) s.hide(r, true); await w.done(`訓練生名簿_${safe(o.科)}.xlsx`);
  }
  /* 出席簿・指導日誌（手書き用。入力済みの欠席があれば「/」を入れる） */
  async function book(db, cid, hand) {
    const ix = L.index(db), c = ix.course[cid], trs = (ix.trByCourse[cid] || []).filter(t => t['在籍'] !== '0').sort((a, b) => a['番号'] - b['番号']); if (trs.length > 20) throw new Error('出席簿に入るのは20人までです');
    const days = {}; Object.keys(ix.sess).filter(k => k.startsWith(cid + '|')).forEach(k => { const ss = ix.sess[k].filter(L.active); if (ss.length) days[k.split('|')[1]] = ss; });
    const ds = Object.keys(days).sort(); if (!ds.length) throw new Error('日程がまだ登録されていません');
    const special = [], normal = [], subj = [], S = {}, B = L.BANDS;
    ds.forEach(d => { const ss = days[d].slice().sort((a, b) => B.indexOf(a['帯']) - B.indexOf(b['帯'])), ps = L.periodsOf(ix.sess[cid + '|' + d]);
      [[special, ss.filter(s => s['種別'] === '式' || s['種別'] === '試験')], [normal, ss.filter(s => s['種別'] !== '式' && s['種別'] !== '試験')]].forEach(([to, g]) => {
        if (!g.length) return; if (to === normal) { const names = [...new Set(g.map(s => s['科目名']))], h = g.reduce((a, s) => a + +s['時限'], 0); if (h > 4) throw new Error(`${d}は${h}時限あります。この様式は1日4時限までです`); const key = names.join('・'); g = [{ key, h, t: [...new Set(g.map(s => s['講師']).filter(Boolean))].join('・'), g }]; } else g = g.map(s => ({ key: s['科目名'], h: +s['時限'], t: s['種別'] === '式' ? '' : s['講師'], g: [s] }));
        g.forEach(q => { const id = [q.key, q.h, q.t].join('|'); if (!S[id]) { S[id] = subj.push({ n: q.key, h: q.h, t: q.t }); } to.push({ d, no: S[id], per: ps.filter(p => q.g.includes(p.s)).map(p => p.i) }); });
      }); });
    if (subj.length > 20) throw new Error('科目と講師の組み合わせが20を超え、様式に入りません'); if (special.length > 10) throw new Error('式と試験が10日を超え、様式に入りません');
    const lines = [special]; normal.forEach(x => { let l = lines[lines.length - 1]; if (lines.length === 1 || l.length >= 10 || l[0].d.slice(0, 7) !== x.d.slice(0, 7)) lines.push(l = []); l.push(x); }); if (lines.length > 10 || normal.length > 54) throw new Error('訓練日が多く、この様式に入りきりません');
    const w = await open('book'), A = await w.sheet('出席簿Ａ'), Bk = await w.sheet('出席簿Ｂ'), col = n => (n > 26 ? String.fromCharCode(64 + Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + (n - 1) % 26);
    A.set('B2', +c['年度'] - 2018); A.set('D2', c['名称']); trs.forEach((t, i) => A.set('D' + (5 + i), t['氏名'])); subj.forEach((s, i) => { const r = 3 + i; Bk.set('O' + r, s.n); Bk.set('P' + r, s.h); Bk.set('R' + r, s.t); Bk.set('S' + r, s.t ? s.t.split('・').map(x => x.split(/[\s　]/)[0]).join('・') : '　'); });
    for (let i = 0; i < lines.length; i++) { const nm = '出' + String(i + 1).padStart(2, '0'), q = await w.sheet(nm); w.visible(nm, true); lines[i].forEach((x, j) => { const C = col(3 + j); Bk.set(C + (2 + i), serial(x.d)); Bk.set(C + (14 + i), x.no); trs.forEach((t, k) => { const a = ix.att[t.ID + '|' + x.d]; if (a) x.per.forEach((p, e) => { if (!hand && a['記号'][p] === '2') q.set(col(5 + j * 4 + e) + (6 + k), '/'); }); }); }); }
    for (let i = lines.length + 1; i <= 10; i++) w.visible('出' + String(i).padStart(2, '0'), false);
    for (let i = 1; i <= lines.length; i++) { const q = await w.sheet('出' + String(i).padStart(2, '0')); for (let r = 6; r < 26; r++) { if (hand) ['AT', 'AV', 'AW', 'AZ', 'BB', 'BC', 'BF'].forEach(C => q.set(C + r, '')); else if (i === lines.length && i > 1) q.set('BF' + r, { f: `IF($C${r}="","","出席率 "&TEXT((出席簿Ａ!F${r - 1}-出席簿Ａ!J${r - 1}-出席簿Ａ!H${r - 1}+出席簿Ａ!L${r - 1})/(出席簿Ａ!F${r - 1}-出席簿Ａ!J${r - 1}),"0.0%"))` }); } }
    const title = (c['区分'] === '長期' ? '普通課程　' : '短期課程　') + c['名称'], n = Math.ceil(normal.length / 6) + 1; (await w.sheet('出00')).set('AL1', title);
    for (let i = 1; i <= 10; i++) { const nm = '指' + String(i).padStart(2, '0'); w.visible(nm, i <= n); const q = i <= n ? await w.sheet(nm) : null; if (i < 3 && q) q.set('H1', title); if (hand && q) [12, 24, 36].forEach(r => 'GHIJKSTUVW'.split('').forEach(C => q.set(C + r, ''))); }
    await w.done(`出席簿と指導日誌_${hand ? '手書き用_' : ''}${safe(c['名称'])}.xlsx`);
  }
  async function blank() { await script('vendor/forms.js?v=2'); const b = Uint8Array.from(atob(window.TPL.gansho), c => c.charCodeAt(0)); saveBlob(new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), '入校願書.docx'); }
  window.EX = { word, cert, roll, coin, meibo, book, blank, nippo, owner, payBook, slips, labels, ledger, saveBlob };
})();
