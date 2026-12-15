// TNC LG전자 렌탈료 검수 - 개편 구조(상품 1개 = 모델 1개, 렌탈사 줄 = 방문관리별) 비교 계산
// 화면과 무관한 순수 함수만 둔다. content.js 가 window.__tncLgLiving 으로 쓴다.
// 2026-11 개편: LG전자구독(1002) 상품 하나에 렌탈사 줄이 여러 개
//   예) "6개월방문 / 라이트 플러스", "12개월방문 / 라이트 플러스", "24개월방문 / 프리미엄", "셀프관리"
(() => {
  'use strict';
  if (window.__tncLgLiving) return;

  const PERIODS = [36, 48, 60, 72];
  const SLOTS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'];
  const txt = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const hn = (v) => String(v == null ? '' : v).replace(/\s+/g, '').trim();
  const normModel = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z가-힣]/g, '');
  const baseModel = (m) => String(m == null ? '' : m).trim().replace(/\.[A-Za-z0-9]{2,8}$/, '').trim();   // .AKOR 같은 꼬리 떼기
  const keysOf = (...vals) => {
    const out = new Set();
    vals.forEach((v) => [normModel(v), normModel(baseModel(v))].forEach((k) => { if (k.length >= 3) out.add(k); }));
    return [...out];
  };
  const won = (n) => Number(n).toLocaleString('ko-KR');

  // ---- 서비스(케어십) ----
  // 비교용 키: 공백·"서비스" 글자 무시. 라이트 / 라이트플러스 / 프리미엄 / 프리미엄분해세척 / 스탠다드 / 셀프
  function svcKey(t) {
    const s = hn(t).replace(/서비스$/, '');
    if (!s) return '';
    if (/셀프|자가|베이직/.test(s)) return '셀프';
    return s;
  }
  // 같은 계열인지 (라이트 ↔ 라이트플러스 처럼 표기만 다른 경우를 찾을 때)
  const svcFamily = (k) => (/^라이트/.test(k) ? '라이트' : /^프리미엄/.test(k) ? '프리미엄' : k);
  // 사이트 관리주기 표기용 서비스 이름 (사이트에 가장 많이 쓰인 표기: "라이트 플러스")
  function svcLabel(t) {
    const k = svcKey(t);
    if (k === '라이트플러스') return '라이트 플러스';
    if (k === '프리미엄분해세척') return '프리미엄 분해세척';
    return k;
  }

  // 방문주기: "12개월방문" → 12, "셀프관리"·"자가관리" → 0
  function visitOf(t) {
    const s = txt(t);
    if (!s) return null;
    if (/셀프|자가/.test(s)) return 0;
    const m = s.match(/(\d+)\s*개월/);
    return m ? Number(m[1]) : null;
  }
  // 사이트 관리주기 문구에 맞춘 표기
  function cycleText(visit, svc) {
    if (visit === 0) return '셀프관리';
    return `${visit}개월방문 / ${svcLabel(svc)}`;
  }

  // 사이트 렌탈사 줄의 관리주기(goods_mcycle) 해석
  //  "6개월방문 / 라이트 플러스", "36개월방문_라이트", "12개월방문 / 라이트서비스", "12개월방문", "셀프관리", "자가관리"
  function parseCycle(mc, mt) {
    const raw = txt(mc);
    if (!raw) return { raw, visit: mt === 'self' ? 0 : null, svc: mt === 'self' ? '셀프' : '' };
    if (/^(셀프|자가)/.test(raw)) return { raw, visit: 0, svc: '셀프' };
    const m = raw.match(/^(\d+)\s*개월\s*방문\s*(?:[\/_]\s*(.*))?$/);
    if (m) return { raw, visit: Number(m[1]), svc: svcKey(m[2] || '') };
    return { raw, visit: visitOf(raw), svc: '' };
  }

  // ---- 엑셀 ----
  // 헤더: 제품군 | 모델명 | 케어십형태(서비스타입) | 방문주기 | 36개월 | 48개월 | 60개월 | 72개월 (위 5줄 안)
  function findCols(rows) {
    const H = rows.slice(0, 6);
    const maxC = Math.max(0, ...H.map((r) => (r || []).length));
    const cellsOf = (c) => H.map((r) => hn((r || [])[c])).filter(Boolean);
    const find = (re) => { for (let c = 0; c < maxC; c++) if (cellsOf(c).some((t) => re.test(t))) return c; return -1; };
    // alt: 냉장고 엑셀의 "구분1(단품모델명)" — "모델명(CSMS등록)"과 같은 제품의 다른 이름 (사이트엔 둘 중 하나로 등록)
    const col = { fam: find(/^제품군/), model: find(/^(제품)?모델명/), alt: find(/^(구분1|단품모델명)/), svc: find(/^(케어십형태|케어서비스타입|서비스타입|케어십)/), visit: find(/^방문주기/) };
    PERIODS.forEach((p) => {
      col[p] = find(new RegExp('^' + p + '개월(?!방문)'));                   // "36개월방문"(방문주기 값)은 요금 열이 아님
      if (col[p] < 0) col[p] = find(new RegExp('^(엑셀|요금|렌탈료|구독료)?' + p + '(개월)?$'));   // "엑셀 36"·"36" 머리글 (신규제품 등록 엑셀)
    });
    return col;
  }
  // 이 시트가 리빙(개편) 양식인지
  function isLivingSheet(rows) {
    const c = findCols(rows || []);
    return c.model >= 0 && c.visit >= 0 && c.svc >= 0 && c[36] >= 0;
  }
  const priceCell = (v) => {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') return v >= 1000 ? v : null;
    const s = hn(v);
    if (/미운영|미판매|운영안함|없음|^-$/.test(s)) return 'x';     // 이 개월은 운영하지 않음
    const n = Number(s.replace(/[,원]/g, ''));
    return n >= 1000 ? n : null;
  };
  function parseSheet(rows, sheetName) {
    const col = findCols(rows);
    const recs = [], problems = [];
    if (col.model < 0 || col[36] < 0) return { recs, problems: ['모델명 / 36개월 열을 찾지 못함'], col };
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || [];
      const prices = {};
      let any = false;
      PERIODS.forEach((p) => { const v = col[p] >= 0 ? priceCell(r[col[p]]) : null; if (v != null) { prices[p] = v; if (v !== 'x') any = true; } });
      if (!any) continue;                                         // 헤더·빈 줄
      let model = txt(r[col.model]);
      let alt = col.alt >= 0 ? txt(r[col.alt]) : '';
      if (!model && alt) { model = alt; alt = ''; }
      if (normModel(alt) === normModel(model)) alt = '';
      const svcRaw = col.svc >= 0 ? txt(r[col.svc]) : '';
      const visitRaw = col.visit >= 0 ? txt(r[col.visit]) : '';
      const rec = {
        sheet: sheetName || '', row: i + 1, family: col.fam >= 0 ? txt(r[col.fam]) : '', model, alt, svcRaw, svc: svcKey(svcRaw || visitRaw),
        visitRaw, visit: visitOf(visitRaw || svcRaw), prices, keys: keysOf(model, alt), bad: '',
      };
      if (!/[A-Za-z]/.test(model) || !/\d/.test(model) || normModel(model).length < 4) rec.bad = `모델명이 이상함 ("${model}")`;
      else if (rec.visit == null) rec.bad = `방문주기를 읽지 못함 ("${visitRaw}")`;
      else if (rec.visit > 0 && !rec.svc) rec.bad = `케어십형태가 비어 있음`;
      recs.push(rec);
    }
    return { recs, problems, col };
  }

  // 같은 모델·서비스·방문주기 줄을 하나로 묶는다 (값이 같으면 중복, 다르면 충돌)
  const priceSig = (p) => PERIODS.map((x) => (p[x] == null ? '' : p[x])).join('/');
  function groupRecs(recs) {
    const map = new Map(), out = [];
    for (const r of recs) {
      if (r.bad) { out.push({ key: 'bad|' + r.row, model: r.model, alt: r.alt || '', recs: [r], rows: [r.row], bad: r.bad, svc: r.svc, svcRaw: r.svcRaw, visit: r.visit, family: r.family, prices: r.prices, keys: r.keys }); continue; }
      const key = [normModel(baseModel(r.model)), r.svc, r.visit].join('|');
      let g = map.get(key);
      if (!g) { g = { key, model: baseModel(r.model), alt: r.alt || '', recs: [], rows: [], svc: r.svc, svcRaw: r.svcRaw, visit: r.visit, family: r.family, prices: r.prices, keys: [...r.keys] }; map.set(key, g); out.push(g); }
      else r.keys.forEach((k) => { if (!g.keys.includes(k)) g.keys.push(k); });
      if (!g.alt && r.alt) g.alt = r.alt;
      g.recs.push(r); g.rows.push(r.row);
    }
    out.forEach((g) => {
      const sigs = [...new Set(g.recs.map((r) => priceSig(r.prices)))];
      g.conflict = sigs.length > 1 ? g.recs.map((r) => `${r.row}행 ${PERIODS.map((p) => (r.prices[p] === 'x' ? '미운영' : r.prices[p] ? won(r.prices[p]) : '-')).join('/')}`) : null;
      g.dup = !g.conflict && g.recs.length > 1;
    });
    return out;
  }

  // ---- 사이트 상품 (content.js 가 읽어서 넘겨줌) ----
  // prod = { code, model, keyword, name, open, forms: [{ fc, brand, status, card, brief, slots:[{s, period, con, price, saved, mt, mc}] }] }
  function formInfo(f) {
    const cyc = f.slots.map((x) => x.mc).filter(Boolean);
    const mts = f.slots.map((x) => x.mt).filter(Boolean);
    const c = parseCycle(cyc[0] || '', mts[0] || '');
    const mixed = new Set(cyc.map(txt)).size > 1;
    return { ...f, cycle: c.raw, visit: c.visit, svc: c.svc, mixed };
  }
  // 사이트 검색문구 "FX25EAR.AKOR2" = 엑셀 모델명 "FX25EAR2" (꼬리코드 끝 숫자가 모델명 끝에 붙음)
  const suffixDigitKey = (t) => { const m = String(t || '').trim().match(/^(.+)\.[A-Za-z]{3,5}(\d)$/); return m ? normModel(m[1] + m[2]) : ''; };
  // 하이픈 뒤 구분(-S, -S2)을 뗀 앞부분: "N95THO-S2" → "N95THO"
  const hyphenBase = (m) => { const s = baseModel(m); const i = s.lastIndexOf('-'); return i > 2 ? normModel(s.slice(0, i)) : ''; };
  // 정확히 같은 모델이 없을 때 차례로 시도하는 키
  //  strip2: 끝 2 = .AKOR2 개정판 (FG24EN2 → FG24EN)   stripR: 끝 R 없이 등록 (WA2323EGZNR → WA2323EGZN)
  //  hyphen: 하이픈 앞부분으로 등록 (N95THO-S2 → N95THO, B95AWBTH-S2 → B95AWBTH)
  //  strip2·stripR 은 바꾼 모델이 엑셀에 따로 있으면(다른 모델) 쓰지 않음
  const FALLBACK_WHY = { strip2: '끝 2 = .AKOR2 개정판', stripR: '사이트는 끝 R 없이 등록', strip2R: '끝 2·R 없이 등록', hyphen: '하이픈 뒤 -S/-S2 떼고 앞부분으로 등록' };
  //  model 이 배열이면(냉장고: [모델명, 구분1]) 둘 다의 후보를 합친다
  function fallbackKeys(model, xlKeys) {
    if (Array.isArray(model)) {
      const ms = model.filter(Boolean), own = new Set(keysOf(...ms)), out = [];
      ms.forEach((m) => fallbackKeys(m, xlKeys).forEach((x) => { if (!own.has(x.key) && !out.some((y) => y.key === x.key)) out.push(x); }));
      return out;
    }
    const k = normModel(baseModel(model)), out = [];
    const add = (key, why, guard) => { if (key && key.length >= 5 && key !== k && !(guard && xlKeys && xlKeys.has(key)) && !out.some((x) => x.key === key)) out.push({ key, why }); };
    const s2 = /[A-Z]2$/.test(k) ? k.slice(0, -1) : '';
    add(s2, 'strip2', true);
    if (/R$/.test(k) && k.length >= 8) add(k.slice(0, -1), 'stripR', true);
    if (s2 && /R$/.test(s2) && s2.length >= 8) add(s2.slice(0, -1), 'strip2R', true);
    add(hyphenBase(model), 'hyphen', false);
    return out;
  }
  // 다른 렌탈사 상품 목록 행이 이 엑셀 모델과 같은지 (복사 등록 원본 찾기)
  //  row = { model, keyword }
  function rowMatches(model, row, xlKeys) {
    const ms = [].concat(model).filter(Boolean);
    const want = new Set([...keysOf(...ms), ...fallbackKeys(ms, xlKeys).map((x) => x.key)]);
    const sk = siteKeys(row);
    const have = [...sk.main, ...sk.kw, hyphenBase(row.model)].filter(Boolean);
    return have.some((x) => want.has(x));
  }
  function siteKeys(p) {
    const toks = String(p.keyword || '').split(/[,\s]+/).map((x) => x.trim()).filter((x) => x.length >= 5 && /[A-Za-z]/.test(x) && /\d/.test(x));
    const extra = [p.model, ...toks].map(suffixDigitKey).filter((k) => k.length >= 4);
    return { main: keysOf(p.model), kw: [...new Set([...keysOf(...toks), ...extra])] };
  }

  // 엑셀 묶음 하나와 사이트 렌탈사 줄 하나 비교 → 바꿀 것 목록
  function diffForm(g, f) {
    const changes = [], notes = [];
    const slotOf = (p) => f.slots.find((x) => x.period === p && !/_/.test(x.con)) || f.slots.find((x) => x.period === p);
    PERIODS.forEach((p) => {
      const want = g.prices[p];
      const slot = slotOf(p);
      if (want === 'x' || want == null) {
        if (slot && slot.price !== '') notes.push(`${p}개월: 엑셀은 ${want === 'x' ? '미운영' : '빈칸'}인데 사이트에 ${won(slot.price)}원 있음 (자동으로 지우지 않음)`);
        return;
      }
      if (!slot) changes.push({ kind: 'add', period: p, old: '', new: want });
      else if (Number(slot.price) !== Number(want)) changes.push({ kind: 'price', s: slot.s, period: p, con: slot.con, old: slot.price, new: want });
    });
    // 관리주기 표기 (서비스 이름이 다르거나 비어 있으면 엑셀 기준으로)
    const wantCycle = cycleText(g.visit, g.svcRaw || g.svc);
    let cycleTo = null;
    if (g.visit === 0) { if (f.svc !== '셀프' || f.visit !== 0) cycleTo = wantCycle; }
    else if (f.svc !== g.svc || f.visit !== g.visit) cycleTo = wantCycle;
    if (f.mixed) { cycleTo = wantCycle; notes.push('칸마다 관리주기가 달라 엑셀 기준으로 모두 맞춤'); }
    // 금액(할인) = 렌탈료 - 제휴카드
    const card = Number(f.card || 0);
    return { changes, cycleTo, notes, card };
  }
  // 추가안내정보: 총 케어솔루션 요금 = 72개월 × 72, "(6년약정 / N개월 방문 기준)"
  function briefFix(text, g) {
    let t = String(text == null ? '' : text);
    const p72 = g.prices[72];
    if (typeof p72 === 'number') {
      t = t.replace(/(케어솔루션\s*총\s*요금|총\s*케어솔루션\s*요금|케어솔루션\s*요금)(\s*)([\d,]+)(\s*원)/, (m, a, sp, n, w) => a + sp + won(p72 * 72) + w);
      t = t.replace(/(선납금_?(\d+)%\s*:\s*)([\d,]+)(\s*원)/, (m, a, pct, n, w) => a + won(Math.floor((p72 * 72 * Number(pct)) / 100 / 100) * 100) + w);
    }
    if (g.visit > 0) t = t.replace(/(\d+)(\s*개월\s*방문\s*기준)/, (m, n, rest) => g.visit + rest);
    return t;
  }

  // 전체 비교
  //  groups: groupRecs 결과, prods: 진열 상품(렌탈사 줄 포함), hidden: 숨김 상품 [{code, model, keyword, name}]
  function compare(groups, prods, hidden, opts = {}) {
    const brand = String(opts.brand || '1002');
    const P = prods.map((p) => ({ ...p, k: siteKeys(p), lf: (p.forms || []).filter((f) => String(f.brand) === brand && f.status !== 'd').map(formInfo) }));
    const H = (hidden || []).map((p) => ({ ...p, k: siteKeys(p) }));
    const idxMain = new Map(), idxKw = new Map();
    const put = (m, k, p) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(p)) m.get(k).push(p); };
    P.forEach((p) => { p.k.main.forEach((k) => put(idxMain, k, p)); p.k.kw.forEach((k) => put(idxKw, k, p)); });
    // 엑셀 모델명 끝 "2"(.AKOR2 개정판) → 사이트에는 2 없이 등록된 경우가 많음 (FG24EN2 ↔ FG24EN)
    //  단, 2를 뗀 모델이 엑셀에 따로 있으면(N95THO-S2 / N95THO-S) 서로 다른 모델이라 하지 않음
    const xlKeys = new Set(groups.flatMap((g) => (g.bad ? [] : g.keys)));
    // 사이트 모델명 하이픈 앞부분도 찾을 수 있게 (사이트 B95AWBTH-S → B95AWBTH)
    P.forEach((p) => { const hb = hyphenBase(p.model); if (hb && !p.k.main.includes(hb)) put(idxKw, hb, p); });
    const gm = (g) => (g.alt ? [g.model, g.alt] : g.model);         // 냉장고: 모델명(CSMS) + 구분1(단품모델명)
    const findProds = (keys, info, model) => {
      const a = new Set(); keys.forEach((k) => (idxMain.get(k) || []).forEach((p) => a.add(p)));
      if (a.size) return [...a];
      keys.forEach((k) => (idxKw.get(k) || []).forEach((p) => a.add(p)));
      if (a.size) { if (info) info.kw = true; return [...a]; }       // 사이트 모델명이 아니라 검색문구로만 찾음 (X324SM7SK → X324SM7S 상품)
      for (const fb of fallbackKeys(model, xlKeys)) {
        (idxMain.get(fb.key) || []).concat(idxKw.get(fb.key) || []).forEach((p) => a.add(p));
        if (a.size) { if (info) { info.via = fb.why; info.key = fb.key; } return [...a]; }
      }
      return [];
    };
    // 같은 모델의 진열 상품이 여러 개면(아직 하나로 합치지 않은 상품) 그 상품들의 렌탈사 줄을 모두 후보로
    const formsOf = (ps) => ps.flatMap((p) => p.lf.map((f) => ({ ...f, pcode: p.code, pname: p.name })));
    const items = [];
    const used = new Set();                                         // 엑셀과 짝지어진 렌탈사 줄 코드(fc)
    const vLabel = (v) => (v == null ? '-' : v === 0 ? '셀프관리' : v + '개월방문');
    const base = (g) => ({ key: g.key, model: g.model, alt: g.alt || '', family: g.family, rows: g.rows, svc: g.svc, svcRaw: g.svcRaw, visit: g.visit, visitLabel: vLabel(g.visit), prices: g.prices, status: '', code: '', siteName: '', fc: '', cycleFrom: '', cycleTo: null, changes: [], briefFrom: '', briefTo: null, card: 0, notes: [], msg: '' });
    // 1차: 방문주기·서비스가 정확히 같은 렌탈사 줄부터 먼저 짝지어 둔다 (표기만 다른 줄이 먼저 가로채지 않게)
    const pre = new Map();
    const usedBy = new Map();                                       // 렌탈사 줄 코드 → 그 줄과 짝지어진 엑셀 묶음
    for (const g of groups) {
      if (g.bad || g.conflict) continue;
      const inf = {};
      const ps = findProds(g.keys, inf, gm(g));
      if (!ps.length || inf.via === 'hyphen' || inf.kw) continue;   // 하이픈 변형(-S, -S2)·검색문구로만 찾은 모델은 원래 모델 줄이 먼저 짝지어지게 나중에
      const f = formsOf(ps).find((x) => !used.has(x.fc) && x.visit === g.visit && (x.svc === g.svc || g.visit === 0));
      if (f) { used.add(f.fc); usedBy.set(f.fc, g); pre.set(g, f); }
    }
    // 하이픈 변형(-S, -S2)으로만 찾아지는 줄은 맨 나중에 처리 (원래 모델 줄이 사이트 렌탈사 줄을 먼저 가져가게). 결과 순서는 엑셀 순서 그대로
    const isHy = (g) => { if (g.bad || g.conflict) return false; const inf = {}; findProds(g.keys, inf, gm(g)); return inf.via === 'hyphen' || !!inf.kw; };
    const order = groups.map((g, i) => ({ g, i, hy: isHy(g) })).sort((a, b) => (a.hy === b.hy ? a.i - b.i : a.hy ? 1 : -1));
    const slot = new Array(groups.length);
    for (const { g, i } of order) {
      const it = base(g);
      slot[i] = it;
      if (g.bad) { it.status = 'badrow'; it.msg = `엑셀 확인 필요: ${g.bad}`; continue; }
      if (g.dup) it.notes.push(`엑셀에 같은 줄이 ${g.rows.length}번 있음 (${g.rows.join('·')}행, 값 같음)`);
      const how2 = {};
      const ps = findProds(g.keys, how2, gm(g));
      if (how2.via) it.notes.push(`엑셀 ${g.model} = 사이트 ${ps[0].model} 로 봄 (${FALLBACK_WHY[how2.via]}) → 같은 제품인지 확인`);
      if (g.conflict) {
        it.status = 'conflict';
        it.msg = `같은 모델·케어십·방문주기 줄이 여러 개인데 가격이 다름 (36/48/60/72)\n${g.conflict.join('\n')}`;
        if (ps.length) { it.code = ps[0].code; it.siteName = ps[0].name; } else it.notes.push('사이트(LG전자구독·진열)에도 없는 모델');
        continue;
      }
      if (!ps.length) {
        const hk = new Set([...g.keys, ...fallbackKeys(gm(g), xlKeys).map((x) => x.key)]);
        const hid = H.filter((h) => h.k.main.some((k) => hk.has(k)) || h.k.kw.some((k) => hk.has(k)) || hk.has(hyphenBase(h.model)));
        it.status = 'newmodel';
        it.msg = '사이트(LG전자구독·진열)에 없는 모델 → 상품 신규 등록 필요';
        if (g.alt) it.notes.push(`모델명(CSMS) ${g.model} / 구분1 ${g.alt} 둘 다 사이트에 없음`);
        if (hid.length) it.notes.push(`숨김 상품에는 있음: ${hid.slice(0, 5).map((h) => h.code).join(', ')}${hid.length > 5 ? ' 외 ' + (hid.length - 5) + '개' : ''}`);
        continue;
      }
      const prod = ps[0];
      it.code = prod.code; it.siteName = prod.name;
      if (ps.length > 1) it.notes.push(`같은 모델의 진열 상품이 ${ps.length}개: ${ps.map((p) => `${p.code}(${p.model})`).join(', ')} → 하나로 합치기 필요할 수 있음`);
      if (g.alt && !how2.via) {                                       // 사이트가 어느 이름으로 등록했는지
        const ak = keysOf(g.alt), mk = keysOf(g.model);
        const byAlt = ps.some((p) => p.k.main.some((k) => ak.includes(k))), byMain = ps.some((p) => p.k.main.some((k) => mk.includes(k)));
        if (byAlt && !byMain) it.notes.push(`사이트는 구분1 ${g.alt} 이름으로 등록됨`);
      }
      if (!how2.via && !g.keys.some((k) => prod.k.main.includes(k))) it.notes.push(`사이트 모델명 "${prod.model}"과 검색문구로 짝지음`);
      // 렌탈사 줄 고르기: 방문주기+서비스 같음 > 방문주기 같고 서비스 계열 같음 > 방문주기 같고 사이트 서비스 표기 없음
      const all = formsOf(ps);
      const free = all.filter((f) => !used.has(f.fc));
      // 하이픈 변형(-S, -S2): 같은 방문관리 줄을 이미 다른 엑셀 모델(원래 모델 / -S)이 쓰고 있으면 사이트는 한 상품으로 등록된 것
      const takenBy = () => {
        const taken = all.find((x) => used.has(x.fc) && usedBy.has(x.fc) && x.visit === g.visit && (x.svc === g.svc || g.visit === 0 || !x.svc || svcFamily(x.svc) === svcFamily(g.svc)));
        if (!taken) return false;
        {
          const sib = usedBy.get(taken.fc);
          it.code = taken.pcode; it.siteName = taken.pname; it.fc = taken.fc; it.cycleFrom = taken.cycle;
          if (priceSig(sib.prices) === priceSig(g.prices)) {
            it.status = 'nochange';
            it.msg = `사이트는 ${prod.model} 한 상품으로 등록 — 엑셀 ${sib.model}과 가격이 같아 별도 등록 필요 없음`;
          } else {
            it.status = 'variant';
            it.msg = `사이트는 ${prod.model} 한 상품(렌탈사 줄 "${taken.cycle}")으로 등록 — 엑셀 ${sib.model}(${sib.rows.join('·')}행) 가격으로 비교 중\n엑셀 ${g.model}: ${PERIODS.map((p) => (g.prices[p] === 'x' ? '미운영' : g.prices[p] ? won(g.prices[p]) : '-')).join('/')}\n엑셀 ${sib.model}: ${PERIODS.map((p) => (sib.prices[p] === 'x' ? '미운영' : sib.prices[p] ? won(sib.prices[p]) : '-')).join('/')}\n→ 가격이 달라 별도 상품으로 등록할지 확인`;
          }
          return true;
        }
      };
      if (how2.via === 'hyphen' && takenBy()) continue;
      let f = pre.get(g);
      let how = 'exact';
      if (!f && g.visit > 0) { f = free.find((x) => x.visit === g.visit && x.svc && svcFamily(x.svc) === svcFamily(g.svc)); how = 'family'; }
      if (!f && g.visit > 0) { f = free.find((x) => x.visit === g.visit && !x.svc); how = 'nosvc'; }
      if (!f && g.visit === 0) { f = free.find((x) => x.visit == null && !x.svc); how = 'self'; }   // 셀프관리: 관리주기 빈칸 줄
      // 그래도 없으면 하나뿐인 줄로 짝지음 (가격 비교로 확인되게 메모):
      //  othersvc: 같은 방문주기에 서비스 이름만 다른 줄 하나 (사이트 "30개월방문 / 스탠다드" = 엑셀 라이트)
      //  blank: 관리주기 빈칸 줄 하나 / othervisit: 같은 서비스인데 방문주기만 다른 줄 하나 (사이트 36개월방문_프리미엄 → 엑셀 12개월방문 프리미엄)
      const only = (arr) => (arr.length === 1 ? arr[0] : null);
      if (!f && g.visit > 0) { f = only(free.filter((x) => x.visit === g.visit && x.svc && x.svc !== '셀프')); how = 'othersvc'; }
      if (!f && g.visit > 0) { f = only(free.filter((x) => x.visit == null && !x.svc)); how = 'blank'; }
      if (!f && g.visit > 0) { f = only(free.filter((x) => x.visit > 0 && x.visit !== g.visit && x.svc && svcFamily(x.svc) === svcFamily(g.svc))); how = 'othervisit'; }
      if (!f && how2.kw && takenBy()) continue;                       // 검색문구로 찾은 형제 모델(…SK)이 같은 줄을 이미 씀
      if (!f) {
        // 같은 방문주기의 다른 서비스 줄이 이미 다른 엑셀 줄과 짝이 됐을 수도 있으니 안내만
        it.status = 'newcycle';
        it.msg = `상품은 있지만 "${cycleText(g.visit, g.svcRaw || g.svc)}" 렌탈사 줄이 없음 → 방문관리 신규 등록 필요`;
        it.notes.push('사이트 렌탈사 줄: ' + (all.length ? all.map((x) => x.cycle || '(관리주기 빈칸)').join(' | ') : '없음'));
        continue;
      }
      used.add(f.fc); usedBy.set(f.fc, g);
      it.code = f.pcode; it.siteName = f.pname;
      it.fc = f.fc; it.cycleFrom = f.cycle; it.briefFrom = f.brief;
      const d = diffForm(g, f);
      it.changes = d.changes; it.cycleTo = d.cycleTo; it.card = d.card; it.notes.push(...d.notes);
      it.slotsBefore = f.slots;
      if (opts.brief !== false) { const b = briefFix(f.brief, g); if (b !== f.brief) it.briefTo = b; }
      const parts = [];
      d.changes.forEach((c) => parts.push(`${c.period}개월 ${c.old === '' ? '(없음)' : won(c.old)}→${won(c.new)}`));
      if (d.cycleTo) parts.push(`관리주기 "${f.cycle || '빈칸'}"→"${d.cycleTo}"`);
      if (it.briefTo) { const a = (f.brief.match(/요금\s*([\d,]+)\s*원/) || [, ''])[1], b = (it.briefTo.match(/요금\s*([\d,]+)\s*원/) || [, ''])[1]; parts.push(a !== b ? `추가안내 총요금 ${a || '-'}→${b || '-'}` : '추가안내 방문주기 표기'); }
      if (how === 'othersvc') it.notes.push(`사이트 "${f.cycle}"는 서비스 이름이 엑셀 "${g.svcRaw}"와 달라 같은 방문주기 줄로 짝지음 → 가격이 맞는지 확인`);
      if (how === 'blank') it.notes.push('사이트 관리주기가 빈칸인 줄과 짝지음 → 가격이 맞는지 확인');
      if (how === 'othervisit') it.notes.push(`사이트 "${f.cycle}"는 방문주기가 엑셀(${g.visit}개월방문)과 달라도 같은 서비스 줄이라 짝지음 → 관리주기를 엑셀대로 고침`);
      if (how === 'family' || how === 'nosvc') it.notes.push(`사이트 표기 "${f.cycle}"와 엑셀 "${g.svcRaw}"가 달라 같은 방문주기 줄로 짝지음`);
      it.status = parts.length ? 'ok' : 'nochange';
      it.msg = parts.length ? parts.join('\n') : '이미 같은 값';            // 화면에서 줄마다 한 줄씩
    }
    items.push(...slot);
    // 엑셀 모델과 짝이 된 상품인데 엑셀에 없는 방문관리 줄
    const extra = [];
    const seenProd = new Set();
    groups.forEach((g) => { if (!g.bad) findProds(g.keys, null, gm(g)).forEach((p) => seenProd.add(p.code)); });
    P.filter((p) => seenProd.has(p.code)).forEach((p) => {
      p.lf.filter((f) => !used.has(f.fc)).forEach((f) => {
        extra.push({ key: 'site|' + p.code + '|' + f.fc, model: p.model, family: '', rows: [], svc: f.svc, svcRaw: f.svc, visit: f.visit, visitLabel: f.cycle || '(관리주기 빈칸)', prices: {}, status: 'siteonly', code: p.code, siteName: p.name, fc: f.fc, cycleFrom: f.cycle, cycleTo: null, changes: [], briefFrom: '', briefTo: null, card: 0, notes: [], msg: `사이트에만 있는 렌탈사 줄 "${f.cycle || '관리주기 빈칸'}" (${PERIODS.map((x) => { const s = f.slots.find((y) => y.period === x); return s ? x + '개월 ' + won(s.price) : ''; }).filter(Boolean).join(', ')}) → 엑셀에 없음, 확인 필요` });
      });
    });
    return items.concat(extra);
  }

  // 렌탈사 폼(파싱한 문서의 form)에 값 넣기 — 저장은 content.js 가 함
  //  job = { changes, cycleTo, briefTo, card }
  function applyToForm(form, job) {
    const E = (n) => form.elements[n];
    const setv = (n, v) => { const e = E(n); if (e) e.value = v; };
    const info = SLOTS.filter((s) => E('goods_price_' + s)).map((s) => ({ s, per: (E('goods_period_' + s) || {}).value || '', con: (E('goods_con_' + s) || {}).value || '', price: (E('goods_price_' + s) || {}).value || '' }));
    const card = Number((E('goods_discount_card') || {}).value || 0);
    const firstMt = (info.map((x) => (E('goods_mtype_' + x.s) || {}).value).find(Boolean)) || '';
    const firstMc = (info.map((x) => (E('goods_mcycle_' + x.s) || {}).value).find(Boolean)) || '';
    for (const c of job.changes || []) {
      let s = c.s;
      if (c.kind === 'add') {                                     // 새 개월 칸: 빈 칸에 의무·계약·관리유형·관리주기까지 채움
        const empty = info.find((x) => !x.per && !x.con && !x.price);
        if (!empty) throw new Error('빈 렌탈료 칸이 없음');
        s = empty.s; empty.per = 'x';
        setv('goods_period_' + s, `의무${c.period}`); setv('goods_con_' + s, `계약${c.period}개월`);
        setv('goods_mtype_' + s, firstMt); setv('goods_mcycle_' + s, firstMc);
      }
      setv('goods_price_' + s, String(c.new));
      setv('goods_price_saved_' + s, String(Math.max(0, Number(c.new) - card)));
    }
    if (job.cycleTo) {                                            // 값이 있는 모든 칸의 관리주기를 엑셀 기준으로
      SLOTS.forEach((s) => {
        if (!E('goods_price_' + s) || !(E('goods_price_' + s).value || (E('goods_con_' + s) || {}).value)) return;
        setv('goods_mtype_' + s, job.cycleTo === '셀프관리' ? 'self' : 'visit');
        setv('goods_mcycle_' + s, job.cycleTo);
      });
    }
    if (job.briefTo != null && E('goods_briefing')) E('goods_briefing').value = job.briefTo;
  }
  // 저장 뒤 다시 읽은 폼이 원하는 값인지 ('' = 정상)
  function verifyForm(form, job) {
    const E = (n) => form.elements[n];
    const slots = SLOTS.filter((s) => E('goods_price_' + s)).map((s) => ({ period: Number(((E('goods_period_' + s) || {}).value || '').replace(/\D/g, '')), price: Number((E('goods_price_' + s) || {}).value || 0), mc: txt((E('goods_mcycle_' + s) || {}).value) }));
    for (const c of job.changes || []) if (!slots.some((x) => x.period === c.period && x.price === Number(c.new))) return `${c.period}개월 ${won(c.new)}원이 반영되지 않음`;
    if (job.cycleTo && slots.some((x) => x.price && x.mc !== txt(job.cycleTo))) return `관리주기 "${job.cycleTo}"가 반영되지 않음`;
    if (job.briefTo != null && E('goods_briefing') && txt(E('goods_briefing').value) !== txt(job.briefTo)) return '추가안내정보가 반영되지 않음';
    return '';
  }

  window.__tncLgLiving = { PERIODS, svcKey, visitOf, parseCycle, cycleText, isLivingSheet, parseSheet, groupRecs, compare, applyToForm, verifyForm, normModel, keysOf, siteKeys, fallbackKeys, hyphenBase, rowMatches };
})();
