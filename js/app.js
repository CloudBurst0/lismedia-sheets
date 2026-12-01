/* 앱 뼈대: 화면 전환, 닉네임, 홈, 공지, 요청, 댓글, 접속자 */
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  function toast(msg, ms) { const t = el('div', 'toast', msg); $('toasts').append(t); setTimeout(() => t.remove(), ms || 3600); }
  const COLORS = ['#0f7b6c', '#2f5aa8', '#8b3d8a', '#b0581c', '#3d7a2a', '#a33a5b', '#4a5bbf', '#5e6a78'];
  const colorOf = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.codePointAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  function avatar(name, cls) { const a = el('span', cls || 'av', [...String(name || '?')][0]); a.style.background = colorOf(name); a.setAttribute('aria-hidden', 'true'); return a; }
  function ago(iso) {
    const d = new Date(iso), s = (Date.now() - d) / 1000;
    if (!isFinite(s)) return '';
    if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    if (s < 86400 * 7) return Math.floor(s / 86400) + '일 전';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  const LM = window.LM = { $, el, LS, toast, avatar, ago, colorOf, nick: LS.get('lm_nick', ''), views: {}, cache: { song: [], tab: [] }, counts: {} };

  /* ---------- 닉네임 ---------- */
  function renderNick() {
    const c = $('nickChip'); c.textContent = '';
    c.append(avatar(LM.nick || '?'), el('span', null, LM.nick || '이름 정하기'));
    $('hello').textContent = LM.nick ? LM.nick + '님, 반가워요' : '';
    $('reqAs').textContent = LM.nick ? LM.nick + ' 이름으로 올라가요' : '';
  }
  function askNick(force) {
    if (LM.nick && !force) return;
    $('nickInput').value = LM.nick || ''; $('nickModal').hidden = false; setTimeout(() => $('nickInput').focus(), 30);
  }
  $('nickForm').onsubmit = e => {
    e.preventDefault(); const v = $('nickInput').value.trim().slice(0, 20); if (!v) return;
    LM.nick = v; LS.set('lm_nick', v); $('nickModal').hidden = true; renderNick(); Store.rename(v);
    if (!LM.connected) connect();
    document.dispatchEvent(new Event('lm:nick'));
  };
  $('nickChip').onclick = () => askNick(true);
  LM.requireNick = () => { if (LM.nick) return true; askNick(true); return false; };

  /* ---------- 화면 전환: #/home, #/songs, #/songs/<id>, #/tabs/<id>, #/requests ---------- */
  function route() {
    const parts = (location.hash || '#/home').replace(/^#\/?/, '').split('/');
    let view = parts[0] || 'home'; if (!['home', 'songs', 'tabs', 'requests'].includes(view)) view = 'home';
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === view));
    document.title = { home: '리스메디아 악보창고', songs: '가요 · 리스메디아 악보창고', tabs: '연주곡 · 리스메디아 악보창고', requests: '요청 게시판 · 리스메디아 악보창고' }[view];
    const fn = LM.views[view]; if (fn) fn(parts.slice(1).join('/') || null);
    if (view === 'home') renderHome();
    if (view === 'requests') renderRequests();
  }
  LM.go = h => { if (location.hash === h) route(); else location.hash = h; };
  window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

  /* ---------- 목록 캐시 ---------- */
  async function refresh(kind) {
    try { LM.cache[kind] = await Store.list(kind); } catch (e) { toast('목록을 불러오지 못했어요: ' + e.message); }
    document.dispatchEvent(new CustomEvent('lm:list', { detail: kind }));
    if (!$('view-home').hidden) renderHome();
  }
  LM.refresh = refresh;

  /* ---------- 홈 ---------- */
  let topKind = 'all';
  const kindPath = { song: '#/songs/', tab: '#/tabs/' };
  function itemLink(r, kind, end) {
    const a = el('a'); a.href = kindPath[kind] + r.id;
    const m = el('span', 'item-main'); m.append(el('span', 'item-title', r.title || '(제목 없음)'), el('span', 'item-sub', r.artist || (kind === 'tab' ? '연주자 미상' : '가수 미상')));
    const e = el('span', 'item-end'); e.append(el('span', 'badge' + (kind === 'tab' ? ' accent' : ''), kind === 'tab' ? '연주곡' : '가요'));
    if (end) e.append(el('span', null, end));
    a.append(m, e); return a;
  }
  function renderHome() {
    const all = LM.cache.song.map(r => ({ r, k: 'song' })).concat(LM.cache.tab.map(r => ({ r, k: 'tab' })));
    const top = all.filter(x => topKind === 'all' || x.k === topKind).filter(x => (x.r.play_count || 0) > 0).sort((a, b) => (b.r.play_count || 0) - (a.r.play_count || 0)).slice(0, 8);
    const tl = $('topList'); tl.textContent = '';
    top.forEach(x => { const li = el('li'); li.append(itemLink(x.r, x.k, (x.r.play_count || 0) + '회')); tl.append(li); });
    if (!top.length) tl.append(el('li', 'empty-line', '아직 연주 기록이 없어요. 곡을 열면 연주 횟수가 올라가요.'));
    const nl = $('newList'); nl.textContent = '';
    all.slice().sort((a, b) => (a.r.created_at < b.r.created_at ? 1 : -1)).slice(0, 6).forEach(x => { const li = el('li'); li.append(itemLink(x.r, x.k, ago(x.r.created_at))); nl.append(li); });
    if (!all.length) nl.append(el('li', 'empty-line', '아직 올라온 곡이 없어요.'));
    homeSearch();
  }
  function homeSearch() {
    const q = $('homeSearch').value.toLowerCase().replace(/\s+/g, ''), ul = $('homeResults'); ul.textContent = '';
    if (!q) { ul.hidden = true; return; }
    const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
    const hits = LM.cache.song.map(r => ({ r, k: 'song' })).concat(LM.cache.tab.map(r => ({ r, k: 'tab' })))
      .filter(x => norm(x.r.title).includes(q) || norm(x.r.artist).includes(q) || norm(x.r.alt).includes(q) || (x.r.tags || []).some(t => norm(t).includes(q)) || norm(String(x.r.body || '').replace(/\[[^\]]*\]/g, '')).includes(q)).slice(0, 8);
    hits.forEach(x => { const li = el('li'); li.append(itemLink(x.r, x.k)); ul.append(li); });
    if (!hits.length) ul.append(el('li', 'empty-line', '  찾는 곡이 없어요. 요청 게시판에 남겨 주세요.'));
    ul.hidden = false;
  }
  $('homeSearch').oninput = homeSearch;
  document.querySelectorAll('[data-top]').forEach(b => b.onclick = () => { topKind = b.dataset.top; document.querySelectorAll('[data-top]').forEach(x => x.classList.toggle('on', x === b)); renderHome(); });

  async function renderNotices() {
    const box = $('noticeList'); let list = [];
    try { list = await Store.notices(); } catch (e) {}
    box.textContent = '';
    list.slice(0, 3).forEach(n => {
      const d = el('div', 'notice'), h = el('div', 'notice-title');
      h.append(el('span', null, n.title), el('span', 'notice-date', ago(n.created_at)));
      d.append(h); if (n.body) d.append(el('p', 'notice-body', n.body));
      box.append(d);
    });
    if (!list.length) box.append(el('div', 'empty-line', '등록된 공지가 없어요.'));
  }
  $('noticeAdmin').onclick = () => { $('noticeModal').hidden = false; $('nTitle').focus(); };
  $('noticeCancel').onclick = () => { $('noticeModal').hidden = true; };
  $('noticeForm').onsubmit = async e => {
    e.preventDefault();
    try { await Store.postNotice($('nCode').value, $('nTitle').value.trim(), $('nBody').value.trim()); $('noticeModal').hidden = true; $('nTitle').value = $('nBody').value = $('nCode').value = ''; toast('공지를 올렸어요.'); renderNotices(); }
    catch (err) { toast(/관리자 코드/.test(err.message) ? '관리자 코드가 맞지 않아요.' : '공지를 올리지 못했어요: ' + err.message); }
  };

  /* ---------- 요청 ---------- */
  let reqFilter = 'open';
  async function renderRequests() {
    let list = []; try { list = await Store.requests(); } catch (e) { toast('요청을 불러오지 못했어요.'); }
    const draw = (ul, rows, big) => {
      ul.textContent = '';
      rows.forEach(r => {
        const li = el('li', r.done ? 'done' : ''), t = el('div', 'req-title', r.title);
        const btn = el('button', 'req-done-btn' + (r.done ? ' done' : ''), r.done ? '완료' : '진행 중'); btn.type = 'button';
        btn.title = r.done ? '진행 중으로 되돌리기' : '완료로 바꾸기';
        btn.onclick = async () => { try { await Store.setRequestDone(r.id, !r.done); renderRequests(); } catch (e) { toast('바꾸지 못했어요.'); } };
        li.append(t, btn, el('div', 'req-meta', r.nickname + ' · ' + ago(r.created_at)));
        if (big && r.body) li.append(el('p', 'req-body', r.body));
        ul.append(li);
      });
      if (!rows.length) ul.append(el('li', 'empty-line', big ? '해당하는 요청이 없어요.' : '아직 요청이 없어요.'));
    };
    draw($('reqPreview'), list.filter(r => !r.done).slice(0, 4), false);
    draw($('reqList'), list.filter(r => reqFilter === 'all' || (reqFilter === 'done') === !!r.done), true);
  }
  LM.renderRequests = renderRequests;
  document.querySelectorAll('#reqFilter button').forEach(b => b.onclick = () => { reqFilter = b.dataset.f; document.querySelectorAll('#reqFilter button').forEach(x => x.classList.toggle('on', x === b)); renderRequests(); });
  $('reqForm').onsubmit = async e => {
    e.preventDefault(); if (!LM.requireNick()) return;
    const t = $('reqTitle').value.trim(); if (!t) return;
    try { await Store.addRequest(LM.nick, t, $('reqBody').value.trim()); $('reqTitle').value = $('reqBody').value = ''; toast('요청을 올렸어요.'); renderRequests(); }
    catch (err) { toast('요청을 올리지 못했어요: ' + err.message); }
  };

  /* ---------- 곡별 댓글 ---------- */
  LM.comments = async function (box, type, id) {
    box.textContent = ''; box.dataset.id = id;
    const h = el('h2'); h.append('댓글 '); const cnt = el('span', null, ''); h.append(cnt); box.append(h);
    const ul = el('ul', 'c-list'); box.append(ul);
    const form = el('form', 'c-form'), inner = el('div', 'box'), ta = el('textarea'); ta.maxLength = 1000; ta.placeholder = '연주 팁, 틀린 코드, 감상 등을 남겨 주세요'; ta.setAttribute('aria-label', '댓글 입력'); ta.id = 'cmt-' + type;
    const row = el('div', 'row'), btn = el('button', 'btn primary sm', '댓글 남기기'); btn.type = 'submit'; row.append(btn);
    inner.append(ta, row); form.append(avatar(LM.nick || '?'), inner); box.append(form);
    async function load() {
      let list = []; try { list = await Store.comments(type, id); } catch (e) {}
      if (box.dataset.id !== id) return;
      ul.textContent = ''; cnt.textContent = list.length ? String(list.length) : '';
      list.forEach(c => {
        const li = el('li', 'c-item'), main = el('div'), head = el('div', 'c-head');
        head.append(el('span', 'c-name', c.nickname), el('span', 'c-time', ago(c.created_at)));
        main.append(head, el('p', 'c-body', c.body)); li.append(avatar(c.nickname), main); ul.append(li);
      });
      if (!list.length) ul.append(el('li', 'empty-line', '첫 댓글을 남겨 보세요.'));
    }
    form.onsubmit = async e => {
      e.preventDefault(); if (!LM.requireNick()) return;
      const v = ta.value.trim(); if (!v) return; btn.disabled = true;
      try { await Store.addComment(type, id, LM.nick, v); ta.value = ''; await load(); } catch (err) { toast('댓글을 남기지 못했어요: ' + err.message); }
      btn.disabled = false;
    };
    box._reload = load; await load();
  };
  Store.on('comments', () => document.querySelectorAll('.comments').forEach(b => b._reload && !b.closest('[hidden]') && b._reload()));

  /* ---------- 실시간 접속자, 확성기 ---------- */
  function connect() {
    if (!Store.live || !LM.nick) return; LM.connected = true;
    Store.connect(LM.nick, {
      peers(list) {
        $('onlineBtn').hidden = false; $('onlineCount').textContent = list.length;
        const box = $('onlineList'); box.textContent = '';
        list.forEach(p => box.append(el('span', p.me ? 'me' : '', p.me ? p.nick + ' (나)' : p.nick)));
      },
      spread(p) { document.dispatchEvent(new CustomEvent('lm:spread', { detail: p })); },
      shout(p) { if (typeof p.text === 'string' && p.text.trim()) toast('📣 ' + String(p.from || '누군가').slice(0, 20) + ': ' + p.text.slice(0, 120), 7000); }
    });
  }
  $('onlineBtn').onclick = () => { $('onlinePop').hidden = !$('onlinePop').hidden; };
  document.addEventListener('click', e => { if (!$('onlinePop').hidden && !e.target.closest('#onlinePop,#onlineBtn')) $('onlinePop').hidden = true; });
  $('shoutForm').onsubmit = e => {
    e.preventDefault(); const t = $('shoutText').value.trim(); if (!t) return;
    if (Store.send('shout', { text: t, from: LM.nick })) { toast('📣 나: ' + t); $('shoutText').value = ''; $('onlinePop').hidden = true; }
  };

  /* ---------- 시작 ---------- */
  Store.on('song', () => refresh('song')); Store.on('tab', () => refresh('tab'));
  Store.on('requests', () => renderRequests()); Store.on('notices', () => renderNotices());
  $('modeFoot').textContent = Store.live ? '곡과 수정 내용은 모두 공용 저장소에 바로 반영돼요. 고치기 전 내용은 자동으로 보관돼요.'
    : '체험 모드: 아직 서버가 연결되지 않아 이 브라우저에만 저장돼요. (config.js 설정 필요)';
  $('demoBadge').hidden = Store.live;
  renderNick();
  window.addEventListener('DOMContentLoaded', async () => {
    if (!LM.nick) askNick(true); else connect();
    await Promise.all([refresh('song'), refresh('tab')]);
    renderNotices(); renderRequests(); route();
  });
})();
