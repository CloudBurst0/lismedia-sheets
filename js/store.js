/* 데이터 계층: config.js 에 Supabase 주소가 있으면 공용 DB, 없으면 이 브라우저에만 저장하는 체험 모드 */
(function () {
  const cfg = window.LISMEDIA_CONFIG || {};
  const live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  const sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: false } }) : null;
  const TABLE = { song: 'songs', tab: 'tabs' };
  const listeners = { song: [], tab: [], comments: [], requests: [], notices: [] };
  const emit = k => listeners[k].forEach(f => { try { f(); } catch (e) {} });
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const now = () => new Date().toISOString();

  /* ---------- 체험 모드 저장소 ---------- */
  const LKEY = 'lm_demo_db_v1';
  function demoDb() {
    let d = null; try { d = JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch (e) {}
    if (!d) { d = window.LM_SEED ? JSON.parse(JSON.stringify(window.LM_SEED)) : { songs: [], tabs: [], comments: [], requests: [], notices: [] }; saveDemo(d); }
    return d;
  }
  function saveDemo(d) { try { localStorage.setItem(LKEY, JSON.stringify(d)); } catch (e) { throw new Error('이 브라우저 저장 공간이 가득 참'); } }

  const fail = e => { throw new Error((e && (e.message || e.details)) || '서버와 통신하지 못했음'); };

  const Store = {
    live,
    async list(kind) {
      if (!live) return demoDb()[TABLE[kind]].filter(r => !r.deleted);
      const cols = kind === 'song' ? '*'
        : 'id,title,artist,src,pdf_url,reviewed,play_count,created_by,updated_by,created_at,updated_at';
      const { data, error } = await sb.from(TABLE[kind]).select(cols).eq('deleted', false).order('title').limit(5000);
      if (error) fail(error); return data;
    },
    async get(kind, id) {
      if (!live) return demoDb()[TABLE[kind]].find(r => r.id === id) || null;
      const { data, error } = await sb.from(TABLE[kind]).select('*').eq('id', id).maybeSingle();
      if (error) fail(error); return data;
    },
    async save(kind, row, nick) {
      const r = Object.assign({}, row); delete r.play_count; delete r.created_at; r.updated_by = nick || ''; r.updated_at = now();
      if (!live) {
        const d = demoDb(), t = d[TABLE[kind]], i = t.findIndex(x => x.id === r.id);
        if (i >= 0) t[i] = Object.assign({}, t[i], r); else t.push(Object.assign({ id: uuid(), play_count: 0, deleted: false, created_by: nick || '', created_at: now() }, r));
        const out = i >= 0 ? t[i] : t[t.length - 1]; saveDemo(d); emit(kind); return out;
      }
      const run = async rr => {
        if (rr.id) { const id = rr.id, body = Object.assign({}, rr); delete body.id; return await sb.from(TABLE[kind]).update(body).eq('id', id).select().single(); }
        const body = Object.assign({}, rr, { created_by: nick || '' }); delete body.id; return await sb.from(TABLE[kind]).insert(body).select().single();
      };
      let { data, error } = await run(r);
      /* DB에 원본 PDF 칸(pdf_url)이 아직 없으면 그 칸만 빼고 저장하고 알려 줌 */
      if (error && 'pdf_url' in r && /pdf_url/.test(error.message || '')) { const r2 = Object.assign({}, r); delete r2.pdf_url; ({ data, error } = await run(r2)); if (!error) Store.missingPdfColumn = true; }
      if (error) fail(error); return data;
    },
    async remove(kind, id, nick) { return Store.save(kind, { id, deleted: true }, nick); },
    /* PDF 원본 올리기: 공용 모드는 Supabase 보관함, 체험 모드는 이 브라우저 */
    async uploadPdf(file) {
      if (!live) {
        if (file.size > 3 * 1024 * 1024) throw new Error('체험 모드에서는 3MB 이하 PDF만 올릴 수 있음');
        return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('파일을 읽지 못했음')); r.readAsDataURL(file); });
      }
      const path = new Date().toISOString().slice(0, 10) + '/' + uuid() + '.pdf';
      const { error } = await sb.storage.from('sheets').upload(path, file, { contentType: 'application/pdf', upsert: false });
      if (error) fail(error);
      return sb.storage.from('sheets').getPublicUrl(path).data.publicUrl;
    },
    async play(kind, id) {
      if (!live) { const d = demoDb(), r = d[TABLE[kind]].find(x => x.id === id); if (r) { r.play_count = (r.play_count || 0) + 1; saveDemo(d); } return; }
      await sb.rpc('add_play', { kind, row_id: id });
    },
    async comments(type, id) {
      if (!live) return demoDb().comments.filter(c => c.target_type === type && c.target_id === id).sort((a, b) => a.created_at < b.created_at ? -1 : 1);
      const { data, error } = await sb.from('comments').select('*').eq('target_type', type).eq('target_id', id).order('created_at').limit(500);
      if (error) fail(error); return data;
    },
    async commentCounts() {
      if (!live) { const m = {}; demoDb().comments.forEach(c => { m[c.target_id] = (m[c.target_id] || 0) + 1; }); return m; }
      const { data } = await sb.from('comments').select('target_id').limit(10000); const m = {};
      (data || []).forEach(c => { m[c.target_id] = (m[c.target_id] || 0) + 1; }); return m;
    },
    async addComment(type, id, nick, body) {
      const row = { target_type: type, target_id: id, nickname: nick, body };
      if (!live) { const d = demoDb(); d.comments.push(Object.assign({ id: uuid(), created_at: now() }, row)); saveDemo(d); emit('comments'); return; }
      const { error } = await sb.from('comments').insert(row); if (error) fail(error);
    },
    async requests() {
      if (!live) return demoDb().requests.slice().sort((a, b) => a.created_at < b.created_at ? 1 : -1);
      const { data, error } = await sb.from('requests').select('*').order('created_at', { ascending: false }).limit(300);
      if (error) fail(error); return data;
    },
    async addRequest(nick, title, body) {
      const row = { nickname: nick, title, body };
      if (!live) { const d = demoDb(); d.requests.push(Object.assign({ id: uuid(), done: false, created_at: now() }, row)); saveDemo(d); emit('requests'); return; }
      const { error } = await sb.from('requests').insert(row); if (error) fail(error);
    },
    async setRequestDone(id, done) {
      if (!live) { const d = demoDb(), r = d.requests.find(x => x.id === id); if (r) r.done = done; saveDemo(d); emit('requests'); return; }
      const { error } = await sb.from('requests').update({ done }).eq('id', id); if (error) fail(error);
    },
    async notices() {
      if (!live) return demoDb().notices.slice().sort((a, b) => a.created_at < b.created_at ? 1 : -1);
      const { data, error } = await sb.from('notices').select('*').order('created_at', { ascending: false }).limit(30);
      if (error) fail(error); return data;
    },
    async postNotice(code, title, body) {
      if (!live) { const d = demoDb(); d.notices.push({ id: uuid(), title, body, created_at: now() }); saveDemo(d); emit('notices'); return; }
      const { error } = await sb.rpc('post_notice', { code, n_title: title, n_body: body }); if (error) fail(error);
    },
    async deleteNotice(code, id) {
      if (!live) { const d = demoDb(); d.notices = d.notices.filter(n => n.id !== id); saveDemo(d); emit('notices'); return; }
      const { error } = await sb.rpc('delete_notice', { code, n_id: id }); if (error) fail(error);
    },
    on(kind, fn) { listeners[kind].push(fn); },
    /* 실시간: 표 변경 알림, 접속자, 전파·확성기 */
    room: null,
    connect(nick, handlers) {
      if (!live) return;
      const tables = { songs: 'song', tabs: 'tab', comments: 'comments', requests: 'requests', notices: 'notices' };
      const ch = sb.channel('db-changes');
      Object.keys(tables).forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => emit(tables[t])));
      ch.subscribe();
      const me = uuid();
      const room = sb.channel('lounge', { config: { presence: { key: me }, broadcast: { self: false } } });
      room.on('presence', { event: 'sync' }, () => { const st = room.presenceState(), list = [];
        Object.keys(st).forEach(k => { const p = st[k][0]; if (p) list.push({ nick: String(p.nick || '').slice(0, 20), me: k === me }); }); handlers.peers(list); });
      room.on('broadcast', { event: 'spread' }, ({ payload }) => handlers.spread(payload || {}));
      room.on('broadcast', { event: 'shout' }, ({ payload }) => handlers.shout(payload || {}));
      room.subscribe(st => { if (st === 'SUBSCRIBED') room.track({ nick }); });
      Store.room = room;
    },
    rename(nick) { if (Store.room) Store.room.track({ nick }); },
    send(event, payload) { if (!Store.room) return false; Store.room.send({ type: 'broadcast', event, payload }); return true; }
  };
  window.Store = Store;
})();
