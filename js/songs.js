/* 가요: 코드악보 보기·키 변경·편집·PDF 가져오기·음원 코드 추정 */
(function () {
  const { $, el, LS, toast } = LM;

  /* ---------- 코드 계산 ---------- */
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const MIN = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
  const FLATKEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
  const noteIdx = n => { const i = SHARP.indexOf(n); return i >= 0 ? i : FLAT.indexOf(n); };
  const mod12 = n => ((n % 12) + 12) % 12;
  const keyIdx = k => { const m = /^([A-G][#b]?)(m?)$/.exec(k || ''); return m ? noteIdx(m[1]) : 0; };
  const keyName = (orig, shift) => (/m$/.test(orig || '') ? MIN : MAJ)[mod12(keyIdx(orig) + shift)];
  function simplify(q, lv) {
    if (lv >= 3) return q;
    const min = /^m(?!aj)/.test(q) || /^dim/.test(q);
    const dom = (/(7|9|11|13)/.test(q) && !/^(maj|M)/.test(q) && !/add|dim/.test(q)) || /^m7|^m9|^m11/.test(q);
    return lv === 1 ? (min ? 'm' : '') : (min ? 'm' : '') + (dom ? '7' : '');
  }
  function fmtChord(ch, shift, lv, flats) {
    const m = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(ch.trim()); if (!m) return ch;
    const names = flats ? FLAT : SHARP;
    let out = names[mod12(noteIdx(m[1]) + shift)] + simplify(m[2], lv);
    if (m[3] && lv >= 4) out += '/' + names[mod12(noteIdx(m[3]) + shift)];
    return out;
  }
  function parseBody(body) {
    const secs = []; let cur = null;
    const open = label => { cur = { label, lines: [] }; secs.push(cur); };
    for (const raw of String(body || '').split(/\r?\n/)) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) { cur = null; continue; }
      if (line.trim().startsWith('#')) { open(line.trim().replace(/^#+\s*/, '')); continue; }
      if (!cur) open('');
      const segs = []; const re = /\[([^\]\n]{1,12})\]/g; let last = 0, m, pend = '';
      while ((m = re.exec(line))) { const t = line.slice(last, m.index); if (t || pend) segs.push({ c: pend, t }); pend = m[1]; last = re.lastIndex; }
      const tail = line.slice(last); if (tail || pend) segs.push({ c: pend, t: tail });
      cur.lines.push(segs);
    }
    return secs.filter(s => s.lines.length);
  }
  const stripChords = b => String(b || '').replace(/\[[^\]\n]{1,12}\]/g, '').replace(/^#.*$/gm, '');
  function renderSheet(target, song, shift, opt) {
    target.textContent = '';
    target.className = 'sheet' + (opt.chords ? '' : ' nochords') + (opt.breaks ? '' : ' flow');
    const flats = FLATKEYS.has(keyName(song.orig_key || 'C', shift));
    for (const s of parseBody(song.body)) {
      const sec = el('div', 'sec'); if (s.label) sec.append(el('div', 'sec-label', s.label));
      const body = el('div', 'sec-body');
      for (const segs of s.lines) {
        const ln = el('div', 'ln');
        for (const g of segs) { const w = el('span', 'seg-w'); w.append(el('span', 'ch', g.c ? fmtChord(g.c, shift, opt.level, flats) : ''), el('span', 'ly', g.t || ' ')); ln.append(w); }
        body.append(ln);
      }
      sec.append(body); target.append(sec);
    }
    if (!target.children.length) target.append(el('p', 'hint', '아직 가사가 없어요.'));
  }

  /* ---------- 원본 PDF 보기 (곡 화면·수정 화면 공용) ---------- */
  const toBytes = src => /^data:/.test(src) ? Uint8Array.from(atob(src.split(',')[1]), c => c.charCodeAt(0)) : null;
  function makeViewer(pre) {
    const V = { doc: null, zoom: 1, job: 0, src: null };
    const pages = $(pre + 'Pages'), info = $(pre + 'Info');
    async function draw() {
      const job = ++V.job, doc = V.doc; if (!doc) return; pages.textContent = '';
      const width = Math.max(240, (pages.clientWidth || 600) - 8) * V.zoom, dpr = Math.min(2, window.devicePixelRatio || 1);
      $(pre + 'Zoom').textContent = Math.round(V.zoom * 100) + '%';
      for (let n = 1; n <= doc.numPages; n++) {
        if (job !== V.job) return;
        const page = await doc.getPage(n), vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / vp0.width * dpr });
        const wrap = el('div', 'pg'), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        cv.style.width = Math.round(width) + 'px'; cv.setAttribute('aria-label', n + '쪽'); wrap.append(cv, el('span', 'pg-no', n + ' / ' + doc.numPages)); pages.append(wrap);
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      }
    }
    V.load = async src => {
      if (src === V.src && V.doc) return draw();
      V.src = src; const job = ++V.job; pages.textContent = ''; info.textContent = '원본 악보를 여는 중이에요.';
      try {
        await loadPdfLib();
        const bytes = src instanceof Uint8Array ? src.slice() : toBytes(src);
        const doc = await window.pdfjsLib.getDocument(Object.assign(bytes ? { data: bytes } : { url: src }, { cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/', cMapPacked: true })).promise;
        if (job !== V.job) return;
        if (V.doc) { try { V.doc.destroy(); } catch (e) {} }
        V.doc = doc; info.textContent = '원본 ' + doc.numPages + '쪽'; await draw();
      } catch (e) { if (job === V.job) info.textContent = '원본 악보를 열지 못했어요.'; }
    };
    V.clear = () => { V.job++; V.src = null; pages.textContent = ''; if (V.doc) { try { V.doc.destroy(); } catch (e) {} } V.doc = null; };
    const z = d => { V.zoom = Math.min(2.5, Math.max(0.5, Math.round((V.zoom + d) * 100) / 100)); draw(); };
    $(pre + 'In').onclick = () => z(0.25); $(pre + 'Out').onclick = () => z(-0.25);
    window.addEventListener('resize', () => { if (V.doc && !pages.closest('[hidden]')) { clearTimeout(V.rz); V.rz = setTimeout(draw, 300); } });
    return V;
  }

  /* ---------- 상태 ---------- */
  const set = Object.assign({ size: 18, gap: 1, chords: true, breaks: true, level: 4, recv: true, pager: true, sort: 'title' }, LS.get('lm_view', {}));
  const saveSet = () => LS.set('lm_view', set);
  const S = { q: '', group: 'all', cur: null, song: null, shift: 0, editing: null, loadedFor: null };
  let personal = LS.get('lm_me', { recent: [], groups: [] });
  const savePersonal = () => LS.set('lm_me', personal);
  const sessShift = {}, played = {};
  const groupById = id => personal.groups.find(g => g.id === id);
  const view = $('view-songs');

  /* ---------- 목록 ---------- */
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
  function score(s, q) {
    if (!q) return 1; let sc = 0;
    if (norm(s.title).includes(q)) sc += 8; if (norm(s.alt).includes(q)) sc += 6; if (norm(s.artist).includes(q)) sc += 5;
    if ((s.tags || []).some(t => norm(t).includes(q))) sc += 3; if (norm(stripChords(s.body)).includes(q)) sc += 1; return sc;
  }
  function visible() {
    const all = LM.cache.song, q = norm(S.q); let arr;
    if (S.group === 'recent') arr = personal.recent.map(id => all.find(s => s.id === id)).filter(Boolean);
    else if (S.group !== 'all') { const g = groupById(S.group); arr = g ? g.items.map(i => all.find(s => s.id === i.id)).filter(Boolean) : []; }
    else arr = all.slice();
    arr = arr.map(s => ({ s, sc: score(s, q) })).filter(x => x.sc > 0);
    const cmp = (a, b) => String(a || '').localeCompare(String(b || ''), 'ko');
    const by = { title: (a, b) => cmp(a.s.title, b.s.title), artist: (a, b) => cmp(a.s.artist, b.s.artist) || cmp(a.s.title, b.s.title),
      new: (a, b) => (a.s.created_at < b.s.created_at ? 1 : -1), play: (a, b) => (b.s.play_count || 0) - (a.s.play_count || 0), rel: (a, b) => b.sc - a.sc || cmp(a.s.title, b.s.title) };
    if (!(S.group === 'recent' && !q)) arr.sort(by[set.sort] || by.title);
    return arr.map(x => x.s);
  }
  function renderGroups() {
    const sel = $('groupSel'); sel.textContent = '';
    const add = (v, t) => { const o = el('option', null, t); o.value = v; sel.append(o); };
    add('all', '전체 곡'); add('recent', '최근 본 곡'); personal.groups.forEach(g => add(g.id, g.name));
    if (S.group !== 'all' && S.group !== 'recent' && !groupById(S.group)) S.group = 'all';
    sel.value = S.group;
  }
  function renderList() {
    const ul = $('songList'); ul.textContent = ''; const arr = visible();
    for (const s of arr) {
      const li = el('li'), b = el('button'); b.type = 'button';
      if (S.cur === s.id) b.setAttribute('aria-current', 'true');
      b.append(el('span', 'item-title', s.title || '(제목 없음)'));
      const sub = el('span', 'item-sub'); sub.append(el('span', null, s.artist || '가수 미상'), el('span', 'badge', keyName(s.orig_key || 'C', 0)));
      if (!s.reviewed) sub.append(el('span', 'badge warn', '검수 전'));
      b.append(sub); b.onclick = () => LM.go('#/songs/' + s.id); li.append(b); ul.append(li);
    }
    $('listNote').textContent = !LM.cache.song.length ? '아직 올라온 곡이 없어요. 곡 올리기를 눌러 첫 곡을 넣어 주세요.' : !arr.length ? (S.q ? '검색 결과가 없어요.' : '이 그룹에 담긴 곡이 없어요.') : arr.length + '곡';
    $('sortSel').value = set.sort;
  }

  /* ---------- 보기 ---------- */
  const defShift = s => s.rec_key ? mod12(keyIdx(s.rec_key) - keyIdx(s.orig_key || 'C')) : 0;
  async function openSong(id, shift) {
    $('editForm').hidden = true;
    if (!id) { S.cur = null; S.song = null; view.classList.remove('has-doc'); $('songEmpty').hidden = false; $('songBody').hidden = true; renderList(); return; }
    view.classList.add('has-doc');
    let s = LM.cache.song.find(x => x.id === id) || null;
    if (!s || s.body == null) { try { s = await Store.get('song', id); } catch (e) { s = null; } }
    if (!s || s.deleted) { $('songEmpty').hidden = false; $('songBody').hidden = true; $('songEmpty').firstElementChild.textContent = '이 곡을 찾을 수 없어요. 삭제됐을 수 있어요.'; return; }
    const changed = S.cur !== id; S.cur = id; S.song = s;
    const g = groupById(S.group), item = g && g.items.find(i => i.id === id);
    S.shift = shift != null ? shift : item && item.shift != null ? item.shift : sessShift[id] != null ? sessShift[id] : defShift(s);
    personal.recent = [id].concat(personal.recent.filter(x => x !== id)).slice(0, 40); savePersonal();
    if (!played[id]) { played[id] = 1; Store.play('song', id).catch(() => {}); }
    $('songEmpty').hidden = true; $('songBody').hidden = false; renderList(); renderSong();
    if (changed) { LM.comments($('songComments'), 'song', id); window.scrollTo(0, 0); closeOrig(); }
  }
  function setShift(n) {
    S.shift = mod12(n); sessShift[S.cur] = S.shift;
    const g = groupById(S.group), item = g && g.items.find(i => i.id === S.cur);
    if (item) { item.shift = S.shift; savePersonal(); }
    renderSong();
  }
  function renderSong() {
    const s = S.song; if (!s) return;
    $('sTitle').textContent = s.title || '(제목 없음)';
    const sub = $('sSub'); sub.textContent = '';
    sub.append(el('span', null, s.artist || '가수 미상'));
    sub.append(el('span', 'badge', '원래 키 ' + keyName(s.orig_key || 'C', 0)));
    if (s.rec_key) sub.append(el('span', 'badge accent', '권장 키 ' + s.rec_key));
    if (!s.reviewed) sub.append(el('span', 'badge warn', '검수 전'));
    if (/^https:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//.test(s.yt || '')) { const a = el('a', null, '유튜브에서 듣기'); a.href = s.yt; a.target = '_blank'; a.rel = 'noopener'; sub.append(a); }
    $('origBtn').hidden = !s.pdf_url;
    sub.append(el('span', 'by', (s.updated_by ? s.updated_by + ' 님이 ' + LM.ago(s.updated_at) + ' 수정' : '') + (s.play_count ? ' · ' + s.play_count + '회 연주' : '')));
    const ks = $('keySel'); ks.textContent = '';
    for (let i = 0; i < 12; i++) { const o = el('option', null, keyName(s.orig_key || 'C', i) + (i === 0 ? ' (원)' : '')); o.value = i; ks.append(o); }
    ks.value = S.shift; $('levelSel').value = set.level;
    $('fVal').textContent = set.size; $('gVal').textContent = set.gap.toFixed(1);
    $('optChords').checked = set.chords; $('optBreaks').checked = set.breaks; $('optPager').checked = set.pager; $('optRecv').checked = set.recv;
    $('pager').hidden = !set.pager;
    const sh = $('sheet'); renderSheet(sh, s, S.shift, set);
    sh.style.fontSize = set.size + 'px'; sh.style.lineHeight = String(1.4 * set.gap);
    sh.querySelectorAll('.sec').forEach(x => { x.style.marginBottom = (1.2 * set.gap) + 'em'; });
    renderGroupPop();
  }
  function renderGroupPop() {
    const box = $('groupChecks'); box.textContent = '';
    if (!personal.groups.length) box.append(el('p', 'hint', '아직 만든 그룹이 없어요. 이름을 적고 만들면 이 곡이 바로 담겨요.'));
    personal.groups.forEach(g => {
      const lab = el('label', 'switch'), cb = el('input'); cb.type = 'checkbox'; cb.id = 'gc_' + g.id; cb.checked = g.items.some(i => i.id === S.cur);
      cb.onchange = () => { if (cb.checked) g.items.push({ id: S.cur, shift: S.shift }); else g.items = g.items.filter(i => i.id !== S.cur); savePersonal(); renderList(); };
      lab.append(cb, el('span', null, g.name + ' (' + g.items.length + '곡)')); box.append(lab);
    });
  }

  /* ---------- 이미지 저장 ---------- */
  function exportPng() {
    const s = S.song; if (!s) return;
    const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
    const W = Math.min(1200, Math.max(360, $('sheet').clientWidth || 800)), pad = 28, sc = 2, fs = set.size;
    const fam = '"Pretendard Variable", Pretendard, sans-serif', fL = fs + 'px ' + fam, fC = '700 ' + Math.round(fs * 0.8) + 'px ' + fam;
    const mc = document.createElement('canvas').getContext('2d');
    const chH = set.chords ? fs * 0.8 * 1.3 : 0, rowH = (chH + fs * 1.4) * set.gap, flats = FLATKEYS.has(keyName(s.orig_key || 'C', S.shift));
    const ops = []; let y = pad + 70; const cols = [col('--ink'), col('--ly2'), col('--ly3'), col('--ly4')];
    parseBody(s.body).forEach((sec, si) => {
      if (sec.label) { ops.push({ t: sec.label, x: pad, y: y + 12, f: '700 12px ' + fam, c: col('--faint') }); y += 20; }
      for (const segs of sec.lines) {
        let x = pad;
        for (const g of segs) {
          const c = g.c ? fmtChord(g.c, S.shift, set.level, flats) : '';
          mc.font = fL; const wt = mc.measureText(g.t || ' ').width; mc.font = fC; const wc = set.chords && c ? mc.measureText(c).width + fs * 0.4 : 0;
          const w = Math.max(wt, wc); if (x + w > W - pad && x > pad) { x = pad; y += rowH; }
          if (set.chords && c) ops.push({ t: c, x, y: y + chH * 0.8, f: fC, c: col('--accent') });
          ops.push({ t: g.t, x, y: y + chH + fs, f: fL, c: cols[si % 4] }); x += w;
        }
        y += rowH;
      }
      y += fs * 0.9 * set.gap;
    });
    const cv = document.createElement('canvas'); cv.width = W * sc; cv.height = Math.ceil(y + pad) * sc;
    const cx = cv.getContext('2d'); cx.scale(sc, sc); cx.fillStyle = col('--bg'); cx.fillRect(0, 0, W, y + pad);
    cx.fillStyle = col('--ink'); cx.font = '800 26px ' + fam; cx.fillText(s.title || '', pad, pad + 26);
    cx.fillStyle = col('--sub'); cx.font = '14px ' + fam; cx.fillText((s.artist || '') + '  ·  키 ' + keyName(s.orig_key || 'C', S.shift) + '  ·  리스메디아 악보창고', pad, pad + 50);
    ops.forEach(o => { cx.font = o.f; cx.fillStyle = o.c; cx.fillText(o.t, o.x, o.y); });
    cv.toBlob(blob => {
      if (!blob) return toast('이미지를 만들지 못했어요.');
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = (s.title || 'song').replace(/[\\/:*?"<>|]/g, '') + '_' + keyName(s.orig_key || 'C', S.shift) + '.png';
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  }

  /* ---------- 편집 ---------- */
  function fillKeySel(sel, none) {
    sel.textContent = ''; if (none) { const o = el('option', null, '없음'); o.value = ''; sel.append(o); }
    MAJ.concat(MIN).forEach(k => { const o = el('option', null, k); o.value = k; sel.append(o); });
  }
  function openEditor(s) {
    if (!LM.requireNick()) return;
    S.editing = s ? s.id : null; view.classList.add('has-doc');
    $('editTitle').textContent = s ? '곡 수정' : '곡 올리기';
    $('fTitle').value = s ? s.title || '' : ''; $('fArtist').value = s ? s.artist || '' : '';
    $('fAlt').value = s ? s.alt || '' : ''; $('fYear').value = s && s.year ? s.year : '';
    $('fOrig').value = s ? s.orig_key || 'C' : 'C'; $('fRec').value = s ? s.rec_key || '' : '';
    $('fTags').value = s ? (s.tags || []).join(', ') : ''; $('fYt').value = s ? s.yt || '' : '';
    $('fBody').value = s ? s.body || '' : ''; $('fReviewed').checked = !!(s && s.reviewed);
    $('importMsg').textContent = ''; $('importMsg').classList.remove('err');
    S.pdfUrl = s && s.pdf_url ? s.pdf_url : ''; S.pdfPending = null; showEditPdf(S.pdfUrl || null);
    $('delBtn').hidden = !s; $('delBtn').textContent = '곡 삭제'; delete $('delBtn').dataset.armed;
    $('songEmpty').hidden = true; $('songBody').hidden = true; $('editForm').hidden = false; drawPreview(); window.scrollTo(0, 0); $('fTitle').focus();
  }
  function closeEditor() { $('editForm').hidden = true; S.editing = null; editViewer.clear(); if (S.song) { $('songBody').hidden = false; } else { view.classList.remove('has-doc'); $('songEmpty').hidden = false; } }
  const drawPreview = () => renderSheet($('preview'), { body: $('fBody').value, orig_key: $('fOrig').value }, 0, { chords: true, breaks: true, level: 4 });
  $('editForm').onsubmit = async e => {
    e.preventDefault(); if (!LM.requireNick()) return;
    const list = v => v.split(',').map(x => x.trim()).filter(Boolean).slice(0, 12);
    const row = { title: $('fTitle').value.trim(), artist: $('fArtist').value.trim(), alt: $('fAlt').value.trim(), year: parseInt($('fYear').value, 10) || null,
      orig_key: $('fOrig').value, rec_key: $('fRec').value, tags: list($('fTags').value), yt: $('fYt').value.trim(), body: $('fBody').value, reviewed: $('fReviewed').checked };
    if (!row.title) return toast('곡 제목을 적어 주세요.');
    if (S.editing) row.id = S.editing;
    $('saveBtn').disabled = true;
    try {
      if (S.pdfPending) { $('importMsg').textContent = '원본 PDF를 올리는 중이에요.'; await S.pdfPending; }
      if (S.pdfUrl || (S.song && S.song.pdf_url)) row.pdf_url = S.pdfUrl || '';
      const saved = await Store.save('song', row, LM.nick);
      if (Store.missingPdfColumn && row.pdf_url) toast('저장했지만 원본 PDF는 연결되지 않았어요. 운영자가 DB에 원본 PDF 칸을 추가해야 해요.', 7000); else toast('저장했어요.');
      await LM.refresh('song'); S.editing = null; S.cur = null; LM.go('#/songs/' + saved.id);
    } catch (err) { toast('저장하지 못했어요: ' + err.message, 6000); }
    $('saveBtn').disabled = false;
  };
  $('delBtn').onclick = async e => {
    const b = e.currentTarget; if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = '한 번 더 누르면 삭제'; return; }
    try { await Store.remove('song', S.editing, LM.nick); toast('곡을 삭제했어요. 운영진이 복구할 수 있어요.'); await LM.refresh('song'); S.editing = null; S.song = null; LM.go('#/songs'); }
    catch (err) { toast('삭제하지 못했어요: ' + err.message); }
  };
  $('cancelBtn').onclick = closeEditor;
  $('fBody').oninput = drawPreview; $('fOrig').onchange = drawPreview;

  /* PDF 코드악보 → 제목·가수·키·가사와 코드 */
  let pdfReady = null;
  async function loadPdfLib() {
    if (window.pdfjsLib) return;
    pdfReady = pdfReady || new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'lib/pdf.min.js'; sc.onload = res; sc.onerror = rej; document.head.append(sc); });
    await pdfReady; window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', document.baseURI).href;
  }
  LM.loadPdfLib = loadPdfLib;
  $('chordPdf').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const msg = $('importMsg'); msg.classList.remove('err'); msg.textContent = 'PDF를 읽는 중이에요.';
    try {
      await loadPdfLib();
      const bytes = new Uint8Array(await f.arrayBuffer()); attachOriginal(f, bytes);
      const pdf = await window.pdfjsLib.getDocument({ data: bytes.slice(), cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/', cMapPacked: true }).promise, pages = [];
      for (let p = 1; p <= Math.min(pdf.numPages, 10); p++) {
        const page = await pdf.getPage(p); try { await page.getOperatorList(); } catch (e2) {}
        const tc = await page.getTextContent();
        pages.push(tc.items.filter(i => typeof i.str === 'string' && i.transform).map(i => { let font = ''; try { font = (page.commonObjs.get(i.fontName) || {}).name || ''; } catch (e2) {}
          return { str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) || 10, font }; }));
      }
      const r = window.LMChords.pdfToBody(pages);
      if (!r.body) { msg.classList.add('err'); msg.textContent = '이 PDF에는 글자 정보가 없어 읽을 수 없어요. 스캔하거나 사진으로 만든 PDF는 지원하지 않아요.'; return; }
      if (r.body.indexOf(String.fromCharCode(65533)) >= 0) { msg.classList.add('err'); msg.textContent = '이 PDF는 글꼴이 특수해서 글자를 제대로 읽지 못했어요.'; return; }
      $('fBody').value = r.body;
      if (r.title) $('fTitle').value = r.title.slice(0, 120);
      if (r.artist) $('fArtist').value = r.artist.slice(0, 80);
      if (r.key && [...$('fOrig').options].some(o => o.value === r.key)) $('fOrig').value = r.key;
      drawPreview();
      msg.textContent = r.chords ? '가사와 코드 ' + r.chords + '개를 가져왔어요' + (r.key ? ' · 조표로 본 원래 키 ' + r.key : '') + '. 띄어쓰기와 코드 위치는 미리보기로 확인해 주세요.'
        : '글자는 가져왔지만 코드 줄을 찾지 못했어요. 가사만 들어갔어요.';
    } catch (err) { msg.classList.add('err'); msg.textContent = 'PDF를 읽지 못했어요. (' + String((err && err.message) || err).slice(0, 100) + ')'; }
  };
  /* 원본 PDF를 수정 화면 옆에 띄우고, 저장할 때 함께 올림 */
  const editViewer = makeViewer('ep'), songViewer = makeViewer('sp');
  function showEditPdf(src) {
    const on = !!src; $('editPdf').hidden = !on; $('editForm').classList.toggle('with-pdf', on);
    if (on) editViewer.load(src); else editViewer.clear();
  }
  function attachOriginal(file, bytes) {
    if (file.size > 20 * 1024 * 1024) { toast('20MB가 넘는 PDF는 원본으로 붙일 수 없어요. 내용만 가져올게요.', 5000); return; }
    showEditPdf(bytes);
    S.pdfPending = Store.uploadPdf(file).then(u => { S.pdfUrl = u; }).catch(err => { toast('원본 PDF를 올리지 못했어요: ' + err.message, 6000); S.pdfUrl = S.song && S.editing ? (S.song.pdf_url || '') : ''; }).finally(() => { S.pdfPending = null; });
  }
  $('attachPdf').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.type && f.type !== 'application/pdf') return toast('PDF 파일만 붙일 수 있어요.');
    attachOriginal(f, new Uint8Array(await f.arrayBuffer()));
    $('importMsg').classList.remove('err'); $('importMsg').textContent = '원본 PDF를 붙였어요. 가사와 코드는 그대로 두었어요.';
  };
  $('epRemove').onclick = () => { S.pdfUrl = ''; S.pdfPending = null; showEditPdf(null); $('importMsg').textContent = '원본 PDF를 뗐어요. 저장하면 반영돼요.'; };
  /* 곡 화면의 원본 악보 */
  function closeOrig() { $('songPdf').hidden = true; $('origBtn').setAttribute('aria-expanded', 'false'); $('origBtn').textContent = '원본 악보'; songViewer.clear(); }
  $('origBtn').onclick = () => {
    if (!$('songPdf').hidden) return closeOrig();
    const u = S.song && S.song.pdf_url; if (!u) return;
    $('songPdf').hidden = false; $('origBtn').setAttribute('aria-expanded', 'true'); $('origBtn').textContent = '원본 닫기';
    $('spOpen').hidden = !/^https:\/\//.test(u); if (/^https:\/\//.test(u)) $('spOpen').href = u;
    songViewer.load(u); $('songPdf').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('spClose').onclick = closeOrig;

  /* 음원 → 코드 초안 */
  $('audioFile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const msg = $('importMsg'); msg.classList.remove('err'); msg.textContent = '음원을 여는 중이에요.'; let ac = null;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const buf = await ac.decodeAudioData(await f.arrayBuffer());
      const n = Math.min(buf.length, Math.floor(buf.sampleRate * 600)), mono = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
      const r = await window.LMChords.analyze(mono, buf.sampleRate, p => { msg.textContent = '코드를 추정하는 중이에요 ' + Math.round(p * 100) + '%'; });
      if (!r.chords.length) { msg.classList.add('err'); msg.textContent = '코드를 찾지 못했어요. 반주가 또렷한 음원으로 다시 해 주세요.'; return; }
      const has = /\[[^\]]+\]/.test($('fBody').value), lines = $('fBody').value.split(/\r?\n/);
      const useLyr = !has && lines.some(l => l.trim() && !l.trim().startsWith('#'));
      $('fBody').value = window.LMChords.draft(r.chords, useLyr ? lines : []); $('fOrig').value = r.key; drawPreview();
      msg.textContent = '코드 ' + r.chords.length + '개, 키 ' + r.key + '로 추정했어요. 자동 추정이라 들으면서 고쳐 주세요.';
    } catch (err) { msg.classList.add('err'); msg.textContent = '이 파일은 열 수 없어요. mp3, m4a, wav로 다시 해 주세요.'; }
    finally { if (ac && ac.close) ac.close().catch(() => {}); }
  };

  /* ---------- 이벤트 ---------- */
  $('q').oninput = e => { S.q = e.target.value; renderList(); };
  $('sortSel').onchange = e => { set.sort = e.target.value; saveSet(); renderList(); };
  $('groupSel').onchange = e => { S.group = e.target.value; renderGroups(); renderList(); };
  $('newSongBtn').onclick = () => openEditor(null);
  $('editBtn').onclick = () => openEditor(S.song);
  $('flatBtn').onclick = () => setShift(S.shift - 1); $('sharpBtn').onclick = () => setShift(S.shift + 1);
  $('keySel').onchange = e => setShift(parseInt(e.target.value, 10));
  $('levelSel').onchange = e => { set.level = parseInt(e.target.value, 10); saveSet(); renderSong(); };
  const step = (k, d, lo, hi) => () => { set[k] = Math.min(hi, Math.max(lo, Math.round((set[k] + d) * 100) / 100)); saveSet(); renderSong(); };
  $('fMinus').onclick = step('size', -2, 12, 40); $('fPlus').onclick = step('size', 2, 12, 40);
  $('gMinus').onclick = step('gap', -0.1, 0.8, 2); $('gPlus').onclick = step('gap', 0.1, 0.8, 2);
  [['optChords', 'chords'], ['optBreaks', 'breaks'], ['optPager', 'pager'], ['optRecv', 'recv']].forEach(([id, k]) => { $(id).onchange = e => { set[k] = e.target.checked; saveSet(); renderSong(); }; });
  const pop = (btn, panel, other) => () => { const open = $(panel).hidden; $(panel).hidden = !open; $(btn).setAttribute('aria-expanded', String(open)); $(other).hidden = true; };
  $('viewBtn').onclick = pop('viewBtn', 'viewPop', 'groupPop'); $('groupBtn').onclick = pop('groupBtn', 'groupPop', 'viewPop');
  $('groupForm').onsubmit = e => {
    e.preventDefault(); const n = $('groupName').value.trim(); if (!n) return;
    personal.groups.push({ id: 'g' + Date.now().toString(36), name: n, items: S.cur ? [{ id: S.cur, shift: S.shift }] : [] });
    $('groupName').value = ''; savePersonal(); renderGroups(); renderGroupPop(); toast('"' + n + '" 그룹을 만들고 이 곡을 담았어요.');
  };
  $('upBtn').onclick = () => window.scrollBy({ top: -window.innerHeight / 2, behavior: 'smooth' });
  $('downBtn').onclick = () => window.scrollBy({ top: window.innerHeight / 2, behavior: 'smooth' });
  $('pngBtn').onclick = exportPng;
  $('fullBtn').onclick = () => {
    const on = !document.body.classList.contains('bare'); document.body.classList.toggle('bare', on);
    try { if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
    if (on) toast('전체화면이에요. Esc 키나 곡 제목 아래를 다시 누르면 돌아와요.');
  };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('bare'); });
  $('sheet').addEventListener('dblclick', () => { if (document.body.classList.contains('bare')) $('fullBtn').click(); });
  if (Store.live) $('spreadBtn').hidden = false;
  $('spreadBtn').onclick = () => { if (S.cur && Store.send('spread', { kind: 'song', id: S.cur, shift: S.shift, from: LM.nick })) toast('지금 접속한 모두에게 이 곡을 전파했어요.'); };
  document.addEventListener('lm:spread', ev => {
    const d = ev.detail || {}; if (d.kind !== 'song' || typeof d.id !== 'string') return;
    const who = String(d.from || '누군가').slice(0, 20);
    if (!set.recv) return toast(who + '님이 곡을 전파했지만 전파 받기가 꺼져 있어요.');
    if (!$('editForm').hidden) return toast(who + '님이 곡을 전파했어요. 편집 중이라 화면은 그대로 둘게요.');
    sessShift[d.id] = Number.isInteger(d.shift) ? mod12(d.shift) : undefined; LM.go('#/songs/' + d.id); toast(who + '님이 이 곡을 전파했어요.');
  });
  document.addEventListener('lm:list', ev => { if (ev.detail !== 'song') return; renderList();
    if (S.cur && $('editForm').hidden) { const fresh = LM.cache.song.find(x => x.id === S.cur); if (fresh && fresh.updated_at !== (S.song && S.song.updated_at)) { S.song = fresh; renderSong(); } } });

  /* 댓글창이 보이면 반 화면 이동 버튼을 숨겨 겹치지 않게 함 */
  if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(en => { $('pager').classList.toggle('away', en.isIntersecting); }), { rootMargin: '0px 0px -40px 0px' }).observe($('songComments'));
  fillKeySel($('fOrig'), false); fillKeySel($('fRec'), true); renderGroups();
  LM.views.songs = arg => { renderGroups(); if (arg === 'new') return openEditor(null); openSong(arg); };
})();
