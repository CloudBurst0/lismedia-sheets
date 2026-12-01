/* 연주곡: 타브 악보 재생, 구간반복, 트랙 선택, Guitar Pro 가져오기, 편집 */
(function () {
  const { $, el, toast } = LM;
  const T = { cur: null, tab: null, q: '', api: null, ready: false, bars: 0, tabOnly: false, sel: new Set([0]), selFor: null };
  let libs = null; const played = {};
  const view = $('view-tabs');
  const status = (t, err) => { $('tabStatus').textContent = t || ''; $('tabStatus').classList.toggle('err', !!err); };
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(src)); document.head.append(s); });
  const abs = p => new URL(p, document.baseURI).href;

  function parseTex(tex) { const imp = new alphaTab.importer.AlphaTexImporter(); imp.initFromString(tex, new alphaTab.Settings()); return imp.readScore(); }
  const trackCount = tex => { try { return parseTex(tex).tracks.length; } catch (e) { return 0; } };

  async function ensureLibs() {
    if (!libs) libs = loadScript('lib/alphaTab.min.js'); await libs;
    if (T.api) return;
    const api = T.api = new alphaTab.AlphaTabApi($('at'), {
      core: { scriptFile: abs('lib/alphaTab.min.js'), useWorkers: false, smuflFontSources: new Map([[alphaTab.FontFileFormat.Woff2, abs('lib/Bravura.woff2')]]) },
      display: { staveProfile: alphaTab.StaveProfile.ScoreTab, scale: 0.95 },
      player: { playerMode: alphaTab.PlayerMode.EnabledSynthesizer, enableCursor: true, enableUserInteraction: true, outputMode: alphaTab.PlayerOutputMode.WebAudioScriptProcessor, scrollElement: document.scrollingElement || document.documentElement, scrollOffsetY: -150, scrollMode: alphaTab.ScrollMode.Off }
    });
    api.error.on(e => status('악보를 그리지 못했어요: ' + ((e && e.message) || '알 수 없는 오류'), true));
    api.scoreLoaded.on(score => { T.bars = score.masterBars.length; $('loopA').max = $('loopB').max = T.bars; $('loopA').value = 1; $('loopB').value = Math.min(4, T.bars); setLoop(false); $('barCount').textContent = '전체 ' + T.bars + '마디'; renderTrackBar(); applyTracks(false); });
    api.playerReady.on(() => { T.ready = true; $('playBtn').disabled = false; $('stopBtn').disabled = false; status(''); applyTracks(false); });
    api.playerStateChanged.on(e => { const on = e.state === 1; api.settings.player.scrollMode = on ? alphaTab.ScrollMode.Continuous : alphaTab.ScrollMode.Off; $('playIcon').setAttribute('d', on ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z'); $('playBtn').setAttribute('aria-label', on ? '일시정지' : '재생'); });
    api.playbackRangeChanged.on(e => {
      const r = e.playbackRange, mb = api.score && api.score.masterBars; if (!r || !mb) return;
      let a = 1, b = mb.length; mb.forEach((m, i) => { if (m.start <= r.startTick) a = i + 1; if (m.start < r.endTick) b = i + 1; });
      $('loopA').value = a; $('loopB').value = b;
    });
    status('소리 재료를 불러오는 중이에요.');
    const fromScript = () => loadScript('lib/sonivox-sf.js').then(() => { const bin = atob(window.LM_SF2 || ''); if (!bin) throw 0; const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); window.LM_SF2 = null; return u; });
    fetch('lib/sonivox.sf2').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Uint8Array(b)).catch(fromScript)
      .then(u => api.loadSoundFont(u, false)).catch(() => status('소리 재료를 불러오지 못해 재생은 안 돼요. 악보는 볼 수 있어요.', true));
  }

  function setLoop(on) {
    const api = T.api; if (!api || !api.score) return;
    const mb = api.score.masterBars; let a = Math.max(1, Math.min(mb.length, parseInt($('loopA').value, 10) || 1)), b = Math.max(a, Math.min(mb.length, parseInt($('loopB').value, 10) || a));
    $('loopA').value = a; $('loopB').value = b;
    if (on) { api.playbackRange = { startTick: mb[a - 1].start, endTick: mb[b - 1].start + mb[b - 1].calculateDuration() }; api.isLooping = true; } else { api.playbackRange = null; api.isLooping = false; }
    $('loopBtn').classList.toggle('on', on); $('loopBtn').textContent = on ? a + '~' + b + '마디 반복 중' : '반복 켜기';
  }

  /* 트랙(1번 기타, 2번 기타…) 선택 */
  function trackName(n) {
    n = String(n || '').trim(); if (!n) return '기타';
    if (!/[\u0080-ÿ]/.test(n)) return n;
    try { if ([...n].every(ch => ch.charCodeAt(0) < 256)) { const d = new TextDecoder('euc-kr', { fatal: true }).decode(Uint8Array.from(n, ch => ch.charCodeAt(0))); if (d) return d; } } catch (e) {}
    return '기타';
  }
  function applyTracks(render) {
    const api = T.api; if (!api || !api.score) return;
    const all = api.score.tracks, on = all.filter((_, i) => T.sel.has(i)), off = all.filter((_, i) => !T.sel.has(i));
    if (render) api.renderTracks(on);
    if (T.ready) { try { if (on.length) api.changeTrackMute(on, false); if (off.length) api.changeTrackMute(off, true); } catch (e) {} }
  }
  function renderTrackBar() {
    const bar = $('trackBar'), tracks = (T.api && T.api.score && T.api.score.tracks) || [];
    bar.textContent = ''; bar.hidden = tracks.length < 2; if (tracks.length < 2) return;
    bar.append(el('span', 'tlabel', '트랙'));
    tracks.forEach((t, i) => {
      const b = el('button', 'btn sm' + (T.sel.has(i) ? ' on' : ''), (i + 1) + '. ' + trackName(t.name)); b.type = 'button'; b.setAttribute('aria-pressed', String(T.sel.has(i)));
      b.onclick = () => { if (T.sel.has(i)) { if (T.sel.size === 1) return toast('트랙은 하나 이상 켜 두어야 해요.'); T.sel.delete(i); } else T.sel.add(i); renderTrackBar(); applyTracks(true); };
      bar.append(b);
    });
    const all = el('button', 'btn sm', '모두 함께'); all.type = 'button'; all.onclick = () => { tracks.forEach((_, i) => T.sel.add(i)); renderTrackBar(); applyTracks(true); };
    bar.append(all, el('span', 'tlabel', '켠 트랙만 보이고 소리가 나요'));
  }

  /* ---------- 목록 ---------- */
  function renderList() {
    const ul = $('tabList'); ul.textContent = ''; const k = T.q.toLowerCase().replace(/\s+/g, '');
    const arr = LM.cache.tab.filter(t => !k || ((t.title || '') + (t.artist || '')).toLowerCase().replace(/\s+/g, '').includes(k)).sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ko'));
    arr.forEach(t => {
      const li = el('li'), b = el('button'); b.type = 'button'; if (t.id === T.cur) b.setAttribute('aria-current', 'true');
      b.append(el('span', 'item-title', t.title || '(제목 없음)'));
      const sub = el('span', 'item-sub'); sub.append(el('span', null, t.artist || '연주자 미상'), el('span', 'badge', t.src === 'gp' ? 'GP' : t.src === 'pdf' ? 'PDF' : '직접 입력'));
      if (!t.reviewed) sub.append(el('span', 'badge warn', '검수 전'));
      b.append(sub); b.onclick = () => LM.go('#/tabs/' + t.id); li.append(b); ul.append(li);
    });
    $('tabListNote').textContent = !LM.cache.tab.length ? '아직 연주곡이 없어요. Guitar Pro 파일을 올리거나 새 타브를 만들어 주세요.' : arr.length ? arr.length + '곡' : '검색 결과가 없어요.';
  }

  async function openTab(id) {
    $('tabEdit').hidden = true;
    if (!id) { T.cur = null; T.tab = null; view.classList.remove('has-doc'); $('tabEmpty').hidden = false; $('tabBody').hidden = true; renderList(); if (T.api && T.api.playerState === 1) T.api.stop(); return; }
    view.classList.add('has-doc');
    let t = null; try { t = await Store.get('tab', id); } catch (e) {}
    if (!t || t.deleted) { $('tabEmpty').hidden = false; $('tabBody').hidden = true; $('tabEmpty').firstElementChild.textContent = '이 곡을 찾을 수 없어요. 삭제됐을 수 있어요.'; return; }
    const changed = T.cur !== id; T.cur = id; T.tab = t; renderList();
    const isPdf = t.src === 'pdf' && !!t.pdf_url;
    $('playerBox').hidden = isPdf; $('scoreBox').hidden = isPdf; $('pdfView').hidden = !isPdf; $('texFields').hidden = isPdf;
    if (!played[id]) { played[id] = 1; Store.play('tab', id).catch(() => {}); }
    $('tabEmpty').hidden = true; $('tabBody').hidden = false;
    $('tTitle').textContent = t.title || '(제목 없음)';
    const sub = $('tSub'); sub.textContent = ''; sub.append(el('span', null, t.artist || '연주자 미상'));
    if (!t.reviewed) sub.append(el('span', 'badge warn', '검수 전'));
    sub.append(el('span', 'by', (t.updated_by ? t.updated_by + ' 님이 ' + LM.ago(t.updated_at) + ' 수정' : '') + (t.play_count ? ' · ' + t.play_count + '회 연주' : '')));
    $('teTitle').value = t.title || ''; $('teArtist').value = t.artist || ''; $('teTex').value = t.tex || ''; $('teReviewed').checked = !!t.reviewed;
    $('tabDel').textContent = '삭제'; delete $('tabDel').dataset.armed;
    if (changed) { LM.comments($('tabComments'), 'tab', id); window.scrollTo(0, 0); }
    if (isPdf) { if (T.api && T.api.playerState === 1) T.api.pause(); if (changed || T.pdfShown !== t.pdf_url) showPdf(t.pdf_url); return; }
    try { await ensureLibs(); } catch (e) { return status('악보 표시 부품을 불러오지 못했어요.', true); }
    if (changed || !T.shownTex || T.shownTex !== t.tex) showTex(t.tex);
  }
  function showTex(tex) {
    const n = trackCount(tex);
    if (!n) { status('타브 글에 문법 오류가 있어 그리지 못했어요. 수정에서 고친 뒤 악보에 반영을 눌러 주세요.', true); $('tabEdit').hidden = false; return false; }
    if (T.selFor !== T.cur || [...T.sel].some(i => i >= n)) { T.sel = new Set(Array.from({ length: n }, (_, i) => i)); T.selFor = T.cur; }
    if (T.api.playerState === 1) T.api.stop();
    status(T.ready ? '' : '소리 재료를 불러오는 중이에요.'); T.shownTex = tex;
    T.api.tex(tex, [...T.sel].sort((a, b) => a - b)); return true;
  }

  /* PDF 원본을 쪽마다 그려 위아래로 이어 붙임 */
  let pdfDoc = null, pdfZoom = 1, pdfJob = 0;
  async function showPdf(url) {
    T.pdfShown = url; const job = ++pdfJob, box = $('pdfPages'); box.textContent = ''; $('pdfInfo').textContent = 'PDF를 여는 중이에요.';
    $('pdfOpen').hidden = !/^https:\/\//.test(url); if (/^https:\/\//.test(url)) $('pdfOpen').href = url;
    try {
      await LM.loadPdfLib();
      const src = /^data:/.test(url) ? { data: Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0)) } : { url };
      src.cMapUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/'; src.cMapPacked = true;
      const doc = await window.pdfjsLib.getDocument(src).promise; if (job !== pdfJob) return;
      if (pdfDoc && pdfDoc !== doc) { try { pdfDoc.destroy(); } catch (e) {} }
      pdfDoc = doc; $('pdfInfo').textContent = '전체 ' + doc.numPages + '쪽 · 아래로 넘겨 보세요'; await drawPdf(job);
    } catch (e) { if (job === pdfJob) $('pdfInfo').textContent = 'PDF를 열지 못했어요. 파일이 지워졌거나 손상됐을 수 있어요.'; }
  }
  async function drawPdf(job) {
    const box = $('pdfPages'), doc = pdfDoc; if (!doc) return; box.textContent = '';
    const width = Math.min(1000, Math.max(280, box.clientWidth || 800)) * pdfZoom, dpr = Math.min(2, window.devicePixelRatio || 1);
    $('pdfZoom').textContent = Math.round(pdfZoom * 100) + '%';
    for (let n = 1; n <= doc.numPages; n++) {
      if (job !== pdfJob) return;
      const page = await doc.getPage(n), vp0 = page.getViewport({ scale: 1 }), scale = width / vp0.width, vp = page.getViewport({ scale: scale * dpr });
      const wrap = el('div', 'pg'), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      cv.style.width = Math.round(width) + 'px'; cv.setAttribute('aria-label', n + '쪽'); wrap.append(cv, el('span', 'pg-no', n + ' / ' + doc.numPages)); box.append(wrap);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    }
  }
  const zoom = d => { pdfZoom = Math.min(2.5, Math.max(0.5, Math.round((pdfZoom + d) * 100) / 100)); drawPdf(++pdfJob); };
  $('pdfZoomIn').onclick = () => zoom(0.25); $('pdfZoomOut').onclick = () => zoom(-0.25);
  async function uploadPdf(file) {
    if (!LM.requireNick()) return;
    const msg = $('tabUpMsg'); msg.classList.remove('err');
    if (file.type && file.type !== 'application/pdf') { msg.classList.add('err'); msg.textContent = 'PDF 파일만 올릴 수 있어요.'; return; }
    if (file.size > 20 * 1024 * 1024) { msg.classList.add('err'); msg.textContent = '20MB 이하 PDF만 올릴 수 있어요.'; return; }
    msg.textContent = 'PDF를 올리는 중이에요.';
    try {
      const url = await Store.uploadPdf(file);
      const saved = await Store.save('tab', { title: file.name.replace(/\.pdf$/i, '').slice(0, 120) || 'PDF 악보', artist: '', tex: '', src: 'pdf', pdf_url: url, reviewed: false }, LM.nick);
      msg.textContent = '올렸어요. 제목과 연주자는 수정에서 고칠 수 있어요.'; await LM.refresh('tab'); LM.go('#/tabs/' + saved.id);
      setTimeout(() => { $('tabEdit').hidden = false; $('teTitle').focus(); }, 500);
    } catch (e) { msg.classList.add('err'); msg.textContent = '올리지 못했어요: ' + e.message; }
  }
  window.addEventListener('resize', () => { if (!$('pdfView').hidden && pdfDoc) { clearTimeout(T.rz); T.rz = setTimeout(() => drawPdf(++pdfJob), 300); } });

  async function createTab(title, artist, tex, src) {
    if (!LM.requireNick()) return null;
    try { const saved = await Store.save('tab', { title: (title || '새 타브').slice(0, 120), artist: (artist || '').slice(0, 80), tex, src, reviewed: false }, LM.nick); await LM.refresh('tab'); LM.go('#/tabs/' + saved.id); return saved.id; }
    catch (e) { toast('저장하지 못했어요: ' + e.message, 6000); return null; }
  }
  async function importGp(file) {
    if (!LM.requireNick()) return;
    status('');
    try {
      await ensureLibs();
      const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(await file.arrayBuffer()), new alphaTab.Settings());
      const tex = new alphaTab.exporter.AlphaTexExporter().exportToString(score, new alphaTab.Settings());
      if (tex.length > 400000) return toast('파일이 너무 커서 올릴 수 없어요. 트랙을 줄인 파일로 다시 해 주세요.', 6000);
      const id = await createTab(score.title || file.name.replace(/\.[^.]+$/, ''), score.artist || '', tex, 'gp');
      if (id) toast('올렸어요. 트랙이 여러 개면 위에서 골라 들을 수 있어요.');
    } catch (e) { toast('이 파일을 읽지 못했어요. Guitar Pro(gp3~gp8) 또는 MusicXML 파일인지 확인해 주세요.', 6000); }
  }

  /* ---------- 이벤트 ---------- */
  $('tq').oninput = e => { T.q = e.target.value; renderList(); };
  $('tabPdfFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadPdf(f); };
  $('gpFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importGp(f); };
  $('newTabBtn').onclick = async () => { await ensureLibs().catch(() => {}); const id = await createTab('새 타브', '', '\\title "새 타브"\n\\tempo 80\n.\n:8 3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 |\n:1 (3.5 2.4 0.3 1.2 0.1)', 'manual'); if (id) setTimeout(() => { $('tabEdit').hidden = false; }, 400); };
  $('playBtn').onclick = () => { if (T.api && T.ready) T.api.playPause(); };
  $('stopBtn').onclick = () => { if (T.api) T.api.stop(); };
  $('speedSel').onchange = e => { if (T.api) T.api.playbackSpeed = parseFloat(e.target.value); };
  $('loopBtn').onclick = () => setLoop(!$('loopBtn').classList.contains('on'));
  $('loopA').onchange = $('loopB').onchange = () => { if ($('loopBtn').classList.contains('on')) setLoop(true); };
  const press = (id, fn) => { $(id).onclick = e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', String(on)); fn(on); }; };
  press('metroBtn', on => { if (T.api) T.api.metronomeVolume = on ? 1 : 0; });
  press('countBtn', on => { if (T.api) T.api.countInVolume = on ? 1 : 0; });
  press('tabOnlyBtn', on => { if (!T.api) return; T.api.settings.display.staveProfile = on ? alphaTab.StaveProfile.Tab : alphaTab.StaveProfile.ScoreTab; T.api.updateSettings(); if (T.tab) showTex(T.shownTex || T.tab.tex); });
  $('tabEditBtn').onclick = () => { if (!LM.requireNick()) return; $('tabEdit').hidden = !$('tabEdit').hidden; };
  $('teApply').onclick = () => { if (showTex($('teTex').value)) toast('악보에 반영했어요. 저장을 눌러야 모두에게 보여요.'); };
  $('tabEdit').onsubmit = async e => {
    e.preventDefault(); if (!LM.requireNick() || !T.tab) return;
    const isPdf = T.tab.src === 'pdf', tex = $('teTex').value;
    if (!isPdf && !trackCount(tex)) return toast('타브 글에 문법 오류가 있어 저장하지 않았어요.', 5000);
    const row = { id: T.tab.id, title: $('teTitle').value.trim() || '(제목 없음)', artist: $('teArtist').value.trim(), reviewed: $('teReviewed').checked }; if (!isPdf) row.tex = tex;
    try { await Store.save('tab', row, LM.nick); toast('저장했어요.'); await LM.refresh('tab'); T.cur = null; openTab(T.tab.id); }
    catch (err) { toast('저장하지 못했어요: ' + err.message, 6000); }
  };
  $('tabDel').onclick = async e => {
    const b = e.currentTarget; if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = '한 번 더 누르면 삭제'; return; }
    try { if (T.api) T.api.stop(); await Store.remove('tab', T.cur, LM.nick); toast('삭제했어요. 운영진이 복구할 수 있어요.'); await LM.refresh('tab'); LM.go('#/tabs'); }
    catch (err) { toast('삭제하지 못했어요: ' + err.message); }
  };
  document.addEventListener('lm:list', ev => { if (ev.detail === 'tab') renderList(); });
  document.addEventListener('lm:spread', ev => { const d = ev.detail || {}; if (d.kind === 'tab' && typeof d.id === 'string') { LM.go('#/tabs/' + d.id); toast(String(d.from || '누군가').slice(0, 20) + '님이 이 곡을 전파했어요.'); } });
  window.addEventListener('hashchange', () => { if (!/^#\/tabs/.test(location.hash) && T.api && T.api.playerState === 1) T.api.pause(); });
  LM.views.tabs = arg => { renderList(); openTab(arg); };
})();
