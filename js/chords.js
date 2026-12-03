/* 음원에서 코드 진행을 추정함: 크로마(12음 세기) + 코드 틀 맞추기 + 급한 바뀜 억제 */
(function (root) {
  const NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const QUALS = [['', [0,4,7], 0.02], ['m', [0,3,7], 0.02], ['7', [0,4,7,10], 0], ['m7', [0,3,7,10], 0]];
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) { let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  }
  /* samples: 모노 Float32Array. 결과: {chords:[{t, name}], key, duration} */
  async function analyze(samples, sr, onProgress) {
    const dec = Math.max(1, Math.round(sr / 11025)), fs = sr / dec, len = Math.floor(samples.length / dec);
    const x = new Float32Array(len);
    for (let i = 0; i < len; i++) { let s = 0; for (let k = 0; k < dec; k++) s += samples[i * dec + k]; x[i] = s / dec; }
    const N = 4096, hop = 2048, win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const binPc = new Int8Array(N / 2).fill(-1);
    for (let b = 1; b < N / 2; b++) { const f = b * fs / N; if (f >= 62 && f <= 1050) binPc[b] = ((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12; }
    const frames = [], energy = [], re = new Float32Array(N), im = new Float32Array(N);
    const total = Math.max(0, Math.floor((len - N) / hop) + 1);
    for (let fi = 0; fi < total; fi++) {
      const o = fi * hop; let en = 0;
      for (let i = 0; i < N; i++) { const v = x[o + i]; re[i] = v * win[i]; im[i] = 0; en += v * v; }
      fft(re, im);
      const c = new Float32Array(12);
      for (let b = 1; b < N / 2; b++) if (binPc[b] >= 0) c[binPc[b]] += Math.sqrt(Math.hypot(re[b], im[b]));
      frames.push(c); energy.push(en / N);
      if (onProgress && fi % 200 === 0) { onProgress(fi / total); await new Promise(r => setTimeout(r, 0)); }
    }
    const T = frames.length; if (!T) return { chords: [], key: 'C', duration: 0 };
    const sm = frames.map((_, i) => { const c = new Float32Array(12); for (let k = Math.max(0, i - 2); k <= Math.min(T - 1, i + 2); k++) for (let p = 0; p < 12; p++) c[p] += frames[k][p]; return c; });
    const maxEn = Math.max.apply(null, energy.slice().sort((a, b) => a - b).slice(-Math.max(1, T >> 3)));
    const tpl = []; for (let r = 0; r < 12; r++) for (const [q, iv, bias] of QUALS) { const v = new Float32Array(12); iv.forEach(i => { v[(r + i) % 12] = 1; }); tpl.push({ name: NAMES[r] + q, v, n: Math.sqrt(iv.length), bias }); }
    const S = tpl.length + 1, NONE = tpl.length, PEN = 0.07;
    const score = sm.map((c, i) => { const row = new Float32Array(S); let nn = 0; for (let p = 0; p < 12; p++) nn += c[p] * c[p]; nn = Math.sqrt(nn) || 1;
      for (let s = 0; s < NONE; s++) { let d = 0; const t = tpl[s]; for (let p = 0; p < 12; p++) d += c[p] * t.v[p]; row[s] = d / (nn * t.n) + t.bias; }
      row[NONE] = energy[i] < maxEn * 0.002 ? 2 : 0; return row; });
    let prev = Float32Array.from(score[0]); const back = [];
    for (let i = 1; i < T; i++) { let bi = 0; for (let s = 1; s < S; s++) if (prev[s] > prev[bi]) bi = s;
      const cur = new Float32Array(S), bk = new Int16Array(S);
      for (let s = 0; s < S; s++) { if (prev[s] >= prev[bi] - PEN) { cur[s] = prev[s]; bk[s] = s; } else { cur[s] = prev[bi] - PEN; bk[s] = bi; } cur[s] += score[i][s]; }
      back.push(bk); prev = cur; }
    let st = 0; for (let s = 1; s < S; s++) if (prev[s] > prev[st]) st = s;
    const path = new Int16Array(T); path[T - 1] = st; for (let i = T - 1; i > 0; i--) { st = back[i - 1][st]; path[i - 1] = st; }
    const dt = hop / fs; let segs = [];
    for (let i = 0; i < T; i++) { if (!segs.length || segs[segs.length - 1].s !== path[i]) segs.push({ s: path[i], t: i * dt, n: 1 }); else segs[segs.length - 1].n++; }
    segs = segs.filter(g => g.n * dt >= 0.5 && g.s !== NONE);
    const chords = []; for (const g of segs) { const name = tpl[g.s].name; if (!chords.length || chords[chords.length - 1].name !== name) chords.push({ t: g.t, name }); }
    const sum = new Float32Array(12); frames.forEach(c => { for (let p = 0; p < 12; p++) sum[p] += c[p]; });
    const MAJ = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88], MIN = [6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
    const corr = (prof, r) => { let ma = 0, mb = 0; for (let p = 0; p < 12; p++) { ma += sum[(p + r) % 12]; mb += prof[p]; } ma /= 12; mb /= 12; let n = 0, da = 0, db = 0; for (let p = 0; p < 12; p++) { const a = sum[(p + r) % 12] - ma, b = prof[p] - mb; n += a * b; da += a * a; db += b * b; } return n / Math.sqrt(da * db || 1); };
    let best = -2, key = 'C'; const KM = ['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B'], Km = ['Cm','C#m','Dm','Ebm','Em','Fm','F#m','Gm','G#m','Am','Bbm','Bm'];
    for (let r = 0; r < 12; r++) { const a = corr(MAJ, r), b = corr(MIN, r); if (a > best) { best = a; key = KM[r]; } if (b > best) { best = b; key = Km[r]; } }
    return { chords, key, duration: len / fs };
  }
  const mmss = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  /* 가사 줄이 있으면 줄 길이에 비례해 코드를 나눠 얹고, 없으면 시간표가 붙은 코드 진행표를 만듦 */
  function draft(chords, lyricLines) {
    const lines = (lyricLines || []).map(l => l.trim()).filter(Boolean);
    if (!chords.length) return '';
    if (!lines.length) { const out = []; for (let i = 0; i < chords.length; i += 4) { if (i % 16 === 0) out.push((i ? '\n' : '') + '# ' + mmss(chords[i].t)); out.push(chords.slice(i, i + 4).map(c => '[' + c.name + ']').join('    ')); } return out.join('\n'); }
    const lyr = lines.filter(l => !l.startsWith('#')), totalLen = lyr.reduce((a, l) => a + l.length, 0) || 1;
    let ci = 0, used = 0; const out = [];
    for (const l of lines) {
      if (l.startsWith('#')) { out.push('', l); continue; }
      used += l.length; const upto = Math.max(ci + 1, Math.round(chords.length * used / totalLen));
      const mine = chords.slice(ci, Math.min(chords.length, upto)); ci += mine.length;
      const words = l.split(/(\s+)/); const starts = []; let pos = 0; words.forEach(w => { if (w.trim()) starts.push(pos); pos += w.length; });
      const ins = mine.map((c, k) => ({ at: starts[Math.min(starts.length - 1, Math.floor(k * starts.length / mine.length))] || 0, c: c.name }));
      let s = l; for (let k = ins.length - 1; k >= 0; k--) s = s.slice(0, ins[k].at) + '[' + ins[k].c + ']' + s.slice(ins[k].at);
      out.push(s);
    }
    return out.join('\n').trim();
  }
  /* PDF 글자 조각(위치 포함)을 "코드 줄 + 가사 줄"로 묶어 [코드]가사 형식으로 바꿈. 글자가 들어 있는 PDF만 됨 */
  const CH = /^[A-G][#b]?(maj|min|dim|aug|sus|add|m|M)?[0-9]{0,2}((sus|add|maj|M)[0-9]{0,2}|[#b+\-][0-9]{1,2}|\([^)]{1,6}\))*(\/[A-G][#b]?)?$/;
  const SEC = /^[\[(<]?\s*(verse|chorus|bridge|intro|outro|pre-?chorus|interlude|hook|간주|전주|후주|후렴|브릿지|브리지|벌스|코러스|[0-9]\s*절)[^\n]{0,12}$/i;
  const normCh = t => t.replace(/♯/g, '#').replace(/♭/g, 'b').replace(/^[|:\s]+|[|:\s]+$/g, '');
  /* 악보 PDF 읽기: 1) 제목·가수·조표를 먼저 읽고 2) 음표 글꼴은 버리되 코드에 붙은 #·b만 살려 코드 줄을 뽑고
     3) 가사 없는 코드 줄은 코드만 남기고 4) 코드 줄 아래 가사 줄은 가로 위치로 맞춰 얹음. 쪽 머리글·바닥글은 버림 */
  const HAN = /[가-힣]/, MARK = /^(mf|mp|f{1,3}|p{1,3}|sfz|rit\.?|cresc\.?|dim\.?|decresc\.?|d\.?\s?s\.?|d\.?\s?c\.?|fine|coda|to coda|a tempo|tempo|simile|capo.*|[0-9.\s]+|[♩♪=\s0-9]+)$/i;
  const MUSICFONT = /maestro|petrucci|bravura|sonata|emmentaler|leland|petaluma|engraver|gonville|feta|opus|inkpen|helsinki|norfolk|november|musescore|mscore|finale|sibelius|music|notation|dingbat|symbol|wingding/i, TEXTFONT = /text|chord|lyric/i;
  const isMusic = f => MUSICFONT.test(f || '') && !TEXTFONT.test(f || '');
  const BASS = /^\/[A-G][#b]?$/;
  function buildRow(r) {
    r.items.sort((a, b) => a.x - b.x); r.text = ''; r.xs = []; let prevIt = null; r.font = r.items[0].font || '';
    const pieceRow = r.items.every(i => /^[A-G#b♯♭\/mMajsudig0-9+()\-\s.|:xNC%]*$/.test(i.s));
    if (pieceRow) r.items.forEach(i => { i.s = i.s.replace(/(add|sus|maj|dim|aug|m|M)\s+(?=\d)/g, '$1'); });
    for (const it of r.items) {
      const bare = it.s.trim(); if (!bare.replace(/_+/g, '')) continue;
      const cw = it.w / Math.max(1, it.s.length), han = HAN.test(it.s);
      if (/^[-–—－]+$/.test(bare)) { r.join = !han && bare !== '－'; continue; }
      if (prevIt) {
        const gap = it.x - (prevIt.x + prevIt.w), hy = r.join || /[-–]$/.test(prevIt.s.trim());
        const syl = han && HAN.test(prevIt.s) && bare.length <= 1 && prevIt.s.trim().length <= 1;
        if (hy) { r.text = r.text.replace(/[-–\s]+$/, ''); r.xs.length = r.text.length; }
        else if ((pieceRow ? ((/^[A-G]/.test(bare) && !/\/$/.test(prevIt.s.trim())) || (!/^(m|maj|min|M|dim|aug|sus|add|[0-9]|\/|#|b|\(|\))/.test(bare) && gap > r.h * 0.25)) : (syl ? gap > r.h * 3.2 : gap > r.h * 0.25)) && r.text && !/\s$/.test(r.text)) { r.text += ' '; r.xs.push(prevIt.x + prevIt.w); }
      }
      r.join = false;
      for (let k = 0; k < it.s.length; k++) {
        const c = it.s[k];
        if (c === '_' || c === '－' || (han && /\s/.test(c))) continue;      /* 악보 가사는 음절 사이 빈칸이 음표 간격이라 붙임 */
        if (/\s/.test(c) && (!r.text || /\s$/.test(r.text))) continue;
        r.text += c; r.xs.push(it.x + cw * k);
      }
      prevIt = it;
    }
    const txt = r.text.replace(/\s+/g, ' ').trim(); r.clean = txt; r.toks = [];
    const re = /\S+/g; let m;
    while ((m = re.exec(r.text))) {
      let t = normCh(m[0]), x = r.xs[m.index], off = m.index;
      while (!CH.test(t)) { const sp = /^(.+?\/[A-G][#b]?)([A-G].*)$/.exec(t) || /^([A-G][#b]?[^A-G\/]*)([A-G].*)$/.exec(t); if (!sp || !CH.test(sp[1])) break; r.toks.push({ t: sp[1], x }); off += sp[1].length; x = r.xs[off] != null ? r.xs[off] : x + 6; t = sp[2]; }
      r.toks.push({ t, x });
    }
    const real = r.toks.filter(t => t.t && !/^(x\d+|\d+x|N\.?C\.?|%|[-–—]+|\d+\.?)$/i.test(t.t));
    r.chord = real.length > 0 && real.every(t => CH.test(t.t) || BASS.test(t.t)) && real.some(t => CH.test(t.t) || BASS.test(t.t)); r.chords = real;
    const words = txt.split(' ').filter(Boolean), han = (txt.match(/[가-힣]/g) || []).length, uniq = new Set(words).size;
    const avg = words.length ? txt.replace(/\s/g, '').length / words.length : 0;
    const EXPR = /^(a|tempo|rit\.?|ritard\.?|rall\.?|accel\.?|cresc\.?|dim\.?|decresc\.?|poco|molto|più|meno|sempre|subito|fine|coda|to|al|d\.s\.|d\.c\.|segno|fade|out|repeat|simile|mf|mp|p+|f+|sfz)$/i;
    r.lyric = !r.chord && !MARK.test(txt) && !(words.length && words.every(w => EXPR.test(w))) && !(words.length >= 4 && uniq <= 2) && (han >= 2 || (han === 1 && words.length === 1 && txt.length <= 2) || (words.filter(w => /^[A-Za-z',.!?]{2,}$/.test(w)).length >= 2 && avg >= 1.8));
  }
  function mergeLine(ch, ly) {
    let line = ly.text.replace(/\s+$/, ''); const ins = [];
    for (const c of ch.chords) { let k = 0; while (k < line.length && ly.xs[k] + ly.h * 0.3 < c.x) k++; while (k > 0 && k < line.length && /\s/.test(line[k - 1]) === false && /\s/.test(line[k]) ) k++; ins.push({ k, t: c.t }); }
    for (let j = ins.length - 1; j >= 0; j--) { const pad = ins[j].k >= line.length && !/\s$/.test(line) ? ' ' : ''; line = line.slice(0, ins[j].k) + pad + '[' + ins[j].t + ']' + line.slice(ins[j].k); }
    return line.replace(/^(\[[^\]]+\])?\s*\d\s*[.)]\s*/, '$1');
  }
  const SHARPKEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#'], FLATKEYS = ['C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb'], RELMIN = { C: 'Am', G: 'Em', D: 'Bm', A: 'F#m', E: 'C#m', B: 'G#m', 'F#': 'Ebm', F: 'Dm', Bb: 'Gm', Eb: 'Cm', Ab: 'Fm', Db: 'Bbm', Gb: 'Ebm' };
  function keyFromSignature(items) {
    const mus = items.filter(i => isMusic(i.font) && (i.h || 0) >= 15 && i.str);
    const clefs = mus.filter(i => /^[&?B]/.test(i.str.trim())).sort((a, b) => b.y - a.y || a.x - b.x);
    if (!clefs.length) return '';
    const c = clefs[0]; let sh = 0, fl = 0;
    const own = c.str.trim().slice(1).replace(/[^#b]/g, ''); if (own[0] === '#') sh += own.length; else fl += own.length;  /* '& b' 처럼 음자리표와 한 덩어리로 찍힌 조표 */
    mus.forEach(i => { const t = i.str.replace(/\s/g, ''); if (i !== c && /^[#b]+[c0-9.]*$/.test(t) && Math.abs(i.y - c.y) < 24 && i.x > c.x + 4 && i.x < c.x + (c.w || 16) + 34) { const k = t.replace(/[^#b]/g, ''); if (k[0] === '#') sh += k.length; else fl += k.length; } });
    return sh ? SHARPKEYS[Math.min(sh, 6)] : fl ? FLATKEYS[Math.min(fl, 6)] : 'C';
  }
  /* 도돌이표와 1번·2번 괄호가 있으면 실제 연주 순서대로 펼침: 1절은 처음~1번 괄호, 2절은 도돌이표 시작~(1번 괄호 건너뜀)~2번 괄호~끝 */
  function sliceRow(ly, x0, x1) {
    let text = '', xs = [];
    for (let k = 0; k < ly.text.length; k++) { const x = ly.xs[k]; if (x >= x0 && x < x1) { text += ly.text[k]; xs.push(x); } }
    const lead = text.length - text.replace(/^\s+/, '').length;
    return { text: text.slice(lead), xs: xs.slice(lead), h: ly.h };
  }
  /* k번째 가사 줄을 쓰되, 그 줄이 비어 있는 자리는 첫째 줄로 채움 (예: 2절 가사가 일부 마디에만 적힌 악보) */
  function composeLine(ls, k) {
    if (!ls.length) return null;
    const base = ls[0], over = ls[Math.min(k, ls.length - 1)];
    if (over === base) return base;
    const pts = [];
    for (let i = 0; i < over.text.length; i++) pts.push({ c: over.text[i], x: over.xs[i] });
    const ox = over.xs.filter((x, i) => !/\s/.test(over.text[i])), tol = (over.h || 10) * 0.9;
    for (let i = 0; i < base.text.length; i++) { const x = base.xs[i]; if (!ox.some(o => Math.abs(o - x) < tol)) pts.push({ c: base.text[i], x }); }
    pts.sort((p, q) => p.x - q.x);
    let text = '', xs = []; pts.forEach(p => { if (/\s/.test(p.c) && (!text || /\s$/.test(text))) return; text += p.c; xs.push(p.x); });
    return { text, xs, h: over.h };
  }
  /* 도돌이표·1/2/3번 괄호·𝄋 D.S.·D.C.·To Coda·𝄌 Coda·Fine 을 읽어 실제 연주 순서대로 펼침 */
  function unroll(systems, marks) {
    const pick = (m, test) => { let best = -1, bd = 1e9; systems.forEach((g, i) => { if (!g.ch || g.ch.page !== m.page) return; const d = test(g.ch.y - m.y); if (d != null && d < bd) { bd = d; best = i; } }); return best; };
    const at = m => {
      let i;
      if (m.type === 'repeat') i = pick(m, d => d > 0 && d < 45 ? d : null);
      else if (m.type === 'ds' || m.type === 'dc' || m.type === 'fine') i = pick(m, d => d > 0 && d < 100 ? d : null);
      else i = pick(m, d => d > -30 && d < 14 ? Math.abs(d) : null);
      if (i < 0) return null;
      if (m.type === 'volta') { const near = systems[i].ch.chords.filter(c => c.x <= m.x + 2 && m.x - c.x < 20).map(c => c.x); return { s: i, x: near.length ? Math.min.apply(null, near) - 5 : m.x - 10 }; }
      if (m.type === 'segno' || m.type === 'coda' || m.type === 'repeat') return { s: i, x: m.x - (m.type === 'repeat' ? 10 : 5) };
      return { s: i, x: m.end };
    };
    const lt = (p, q) => p.s < q.s || (p.s === q.s && p.x < q.x);
    const START = { s: 0, x: -Infinity }, END = { s: systems.length - 1, x: Infinity };
    const one = type => { const m = marks.find(k => k.type === type); return m ? at(m) : null; };
    /* 괄호(1·2·3번 끝맺음) */
    const endings = marks.filter(m => m.type === 'volta').map(m => ({ pos: at(m), ns: m.ns && m.ns.length ? m.ns : [m.n] })).filter(e => e.pos).sort((p, q) => lt(p.pos, q.pos) ? -1 : 1);
    const passes = endings.length >= 2 ? Math.max.apply(null, endings.map(e => Math.max.apply(null, e.ns))) : 0;
    const reps = marks.filter(m => m.type === 'repeat').map(at).filter(Boolean).sort((p, q) => lt(p, q) ? -1 : 1);
    const DSm = marks.find(k => k.type === 'ds' || k.type === 'dc'), J = DSm ? at(DSm) : null;
    const SEG = one('segno'), CODA = one('coda'), TOC = one('tocoda'), FINE = one('fine');
    const target = J ? (DSm.type === 'ds' ? SEG : START) : null;
    /* 괄호 없이 도돌이표만 있는 경우: 그 구간에 가사가 두 줄 이상일 때만 펼침 (점음표를 도돌이표로 잘못 본 경우 대비) */
    let simple = null;
    if (!passes && reps.length) {
      const first = reps[0], second = reps[1];
      const multi = (a, b) => systems.some((g, i) => g.ly && g.ly.length > 1 && i >= a.s && i <= b.s);
      if (second && multi(first, second)) simple = { A: first, E: second };
      else if (!second && multi(START, first)) simple = { A: START, E: first };
    }
    if (!passes && !simple && !(J && target)) return null;
    const firstEnd = passes ? endings[0].pos : null;
    let A = START; if (passes) reps.filter(p => lt(p, firstEnd)).forEach(p => { if (lt(A, p)) A = p; });
    if (simple) A = simple.A;
    const regionEnd = passes ? firstEnd : simple ? simple.E : null;
    const render = (ranges, k) => {
      const lines = [];
      ranges.forEach(([from, to]) => {
        for (let i = from.s; i <= to.s && i < systems.length; i++) {
          const g = systems[i];
          if (g.label) { if (k === 0) { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); lines.push('# ' + g.label); } continue; }
          const x0 = i === from.s ? from.x : -Infinity, x1 = i === to.s ? to.x : Infinity;
          const pos = { s: i, x: x0 === -Infinity ? -1e9 : x0 };
          const inRep = regionEnd && !lt(pos, A) && lt(pos, regionEnd);
          const ls = g.ly || [], li = k === 'ds' ? ls.length - 1 : inRep ? k : 0;
          const line = composeLine(ls, Math.max(0, li));
          const ly = line ? sliceRow(line, x0, x1) : null;
          const chords = g.ch ? g.ch.chords.filter(c => c.x >= x0 && c.x < x1) : [];
          if (ly && ly.text.trim() && chords.length > 1 && ly.xs[0] > chords[chords.length - 1].x) { lines.push(chords.map(c => '[' + c.t + ']').join('  ')); lines.push(ly.text.trim()); }
          else if (ly && ly.text.trim()) lines.push(chords.length ? mergeLine({ chords }, ly) : ly.text.trim().replace(/^\d\s*[.)]\s*/, ''));
          else if (chords.length) lines.push(chords.map(c => '[' + c.t + ']').join('  '));
        }
      });
      return lines;
    };
    const out = [], push = (ranges, k) => out.push.apply(out, render(ranges, k));
    let cur = START, lastPass = 0;
    if (passes) {
      for (let k = 1; k <= passes; k++) {
        const ei = endings.findIndex(e => e.ns.indexOf(k) >= 0); if (ei < 0) continue;
        if (out.length) out.push('');
        out.push('# ' + k + '절');
        const ranges = [[k === 1 ? START : A, firstEnd]];
        if (ei < endings.length - 1) ranges.push([endings[ei].pos, endings[ei + 1].pos]);
        if (k === 1 && ei === 0 && endings.length > 1) ranges.splice(0, 2, [START, endings[1].pos]);
        if (ei === endings.length - 1) { push(ranges, k - 1); cur = endings[ei].pos; lastPass = k - 1; break; }
        push(ranges, k - 1);
      }
    } else if (simple) {
      out.push('# 1절'); push([[START, simple.E]], 0); out.push('', '# 2절'); cur = simple.A; lastPass = 1;
    }
    if (J && target && !lt(J, cur)) {
      push([[cur, J]], lastPass);
      out.push('', DSm.type === 'ds' ? '# 𝄋 부터 다시 (D.S.)' : '# 처음부터 다시 (D.C.)');
      if (TOC && CODA && lt(target, TOC)) { push([[target, TOC]], 'ds'); out.push('', '# Coda'); push([[CODA, END]], 'ds'); }
      else if (FINE && lt(target, FINE)) push([[target, FINE]], 'ds');
      else push([[target, END]], 'ds');
    } else push([[cur, END]], lastPass);
    return out;
  }
  function pdfToBody(pages) {
    const rows = [], headItems = [], marks = [];
    const key0 = pages.length ? keyFromSignature(pages[0]) : '';
    /* 반복 표시 수집: 1번·2번 괄호, 도돌이표 점, 𝄋(세뇨), 𝄌(코다), To Coda, D.S., D.C., Fine */
    const markText = t => /^[1-4](\.|,)?(\s*[,&]?\s*[1-4]\.?)*$/.test(t) ? 'volta' : /^To\s*Coda/i.test(t) ? 'tocoda' : /^D\.\s?S\./i.test(t) ? 'ds' : /^D\.\s?C\./i.test(t) ? 'dc' : /^Fine$/i.test(t) ? 'fine' : '';
    pages.forEach((items, pi) => {
      const clefs = items.filter(i => isMusic(i.font) && /^[&?]/.test((i.str || '').trim()) && (i.h || 0) >= 15);
      items.forEach(i => {
        const t = (i.str || '').trim(); if (!t) return;
        if (!isMusic(i.font)) {
          const k = markText(t); if (!k) return;
          if (k === 'volta') {
            const c0 = clefs.length ? clefs[0].x : 30;
            if ((i.h || 10) >= 11 || i.x < c0 + 25) return;                       /* 쪽 번호·마디 번호 제외 */
            if (!/\./.test(t) && /italic|oblique|bold/i.test(i.font || '')) return; /* 기울임 마디 번호, 굵은 셋잇단 3 제외 */
          }
          marks.push({ type: k, n: parseInt(t, 10), ns: (t.match(/[1-4]/g) || []).map(Number), al: /coda/i.test(t) && k !== 'tocoda' ? 'coda' : /fine/i.test(t) && k !== 'fine' ? 'fine' : '', page: pi, x: i.x, end: i.x + (i.w || 0), y: i.y, key: pi + ':' + Math.round(i.x) + ':' + Math.round(i.y) });
          return;
        }
        if ((i.h || 0) >= 15 && t === '%') marks.push({ type: 'segno', page: pi, x: i.x, y: i.y });
        else if ((i.h || 0) >= 15 && /^(fi|Ø|ø|Þ|þ|Φ)$/.test(t)) marks.push({ type: 'coda', page: pi, x: i.x, y: i.y });
        else if (/^[&?]\s*[b#n\s]*\.$/.test(t) && (i.h || 0) >= 15) {   /* 음자리표·조표 바로 뒤에 붙은 도돌이표 시작 점 */
          marks.push({ type: 'repeat', page: pi, x: i.x + (i.w || 20), y: i.y });
        } else { /* 도돌이표 점이 '..' 한 덩어리로 찍힌 경우 (점음표 화음은 제외) */
          const m = /^([b#n\s]*)\.\s?\.$/.exec(t), c = m && clefs.find(k => Math.abs(k.y - i.y) < 16);
          const dotted = m && items.some(n => isMusic(n.font) && /[œ˙w]/.test(n.str || '') && n.x < i.x && n.x + (n.w || 8) > i.x - 9 && Math.abs(n.y - i.y) < 14);
          if (m && c && !dotted) marks.push({ type: 'repeat', page: pi, x: i.x + (i.w || 0) * m[1].length / Math.max(1, t.length), y: i.y });
        }
      });
      const dots = items.filter(i => isMusic(i.font) && (i.str || '').trim() === '.');
      dots.forEach(a => dots.forEach(b => {
        if (a === b || Math.abs(a.x - b.x) > 0.6 || a.y <= b.y || a.y - b.y > 7) return;
        const c = clefs.find(k => Math.abs(k.y - b.y) < 12); if (!c) return;
        const o1 = b.y - c.y, o2 = a.y - c.y;
        /* 바로 왼쪽에 음표 머리가 있으면 점음표의 점이지 도돌이표가 아님 */
        const dotted = items.some(n => isMusic(n.font) && /[œ˙w]/.test(n.str || '') && n.x < a.x && n.x + (n.w || 8) > a.x - 9 && Math.abs(n.y - a.y) < 14);
        if (!dotted && o1 > 0.5 && o1 < 4.5 && o2 > 5 && o2 < 9) marks.push({ type: 'repeat', page: pi, x: a.x, y: (a.y + b.y) / 2 });
      }));
    });
    const volta = new Set(marks.filter(m => m.key).map(m => m.key));
    pages.forEach((items, pi) => {
      const text = items.filter(i => i.str && i.str.trim() && !isMusic(i.font) && !volta.has(pi + ':' + Math.round(i.x) + ':' + Math.round(i.y))).map(i => ({ s: i.str, x: i.x, y: i.y, w: i.w, h: i.h || 10, font: i.font || '' }));
      /* 음표 글꼴로 찍힌 작은 #·b 가 코드 글자 바로 오른쪽 위에 붙어 있으면 코드의 일부로 되살림 */
      const chordish = t => /^[A-G#b0-9()\/mMajsudig+\s]*$/.test(t.s) && (t.h || 10) < 11;
      items.filter(i => isMusic(i.font) && /^[()]$/.test((i.str || '').trim())).forEach(a => {
        const open = a.str.trim() === '(';
        const host = text.find(t => chordish(t) && Math.abs(t.y - a.y) < 10 && (open ? Math.abs(t.x - (a.x + (a.w || 2))) < 3.5 || Math.abs(t.x - a.x) < 3.5 : Math.abs(a.x - (t.x + t.w)) < 3.5));
        if (host) text.push({ s: a.str.trim(), x: open ? Math.min(a.x, host.x - 0.5) : Math.max(a.x, host.x + host.w), y: host.y, w: 1, h: host.h, font: host.font });
      });
      items.filter(i => isMusic(i.font) && (i.h || 0) < 16 && /^[#b]$/.test((i.str || '').trim())).forEach(a => {
        const host = text.find(t => Math.abs(a.x - (t.x + t.w)) < 2.6 && a.y - t.y > -2 && a.y - t.y < 9 && /[A-G(]$|\/[A-G]$/.test(t.s.trim()));
        if (host) text.push({ s: a.str.trim(), x: a.x, y: host.y, w: a.w, h: host.h, font: host.font });
      });
      text.sort((a, b) => b.y - a.y || a.x - b.x); let cur = null;
      for (const it of text) {
        if (!cur || Math.abs(cur.y - it.y) > Math.max(2, it.h * 0.45)) { cur = { page: pi, y: it.y, h: it.h, items: [] }; rows.push(cur); }
        cur.items.push(it); cur.h = Math.max(cur.h, it.h);
      }
    });
    rows.forEach(buildRow);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]; if (!r.chord) continue;
      while (rows[i + 1] && rows[i + 1].page === r.page && r.y - rows[i + 1].y < 15 && rows[i + 1].chord) {
        const n = rows.splice(i + 1, 1)[0]; r.items = r.items.concat(n.items); r.y = Math.min(r.y, n.y); r.h = Math.max(r.h, n.h); buildRow(r);
      }
    }
    /* 쪽마다 첫 코드 줄보다 위에 있는 글은 머리글: 첫 쪽이면 제목·가수, 다른 쪽이면 버림 */
    const firstOn = {}; rows.forEach(r => { if (firstOn[r.page] == null && (r.chord || (SEC.test(r.clean) && !r.chord))) firstOn[r.page] = r; });
    const hasChords = rows.some(r => r.chord);
    const isHead = r => firstOn[r.page] && r !== firstOn[r.page] && r.y > firstOn[r.page].y + firstOn[r.page].h * 0.5;
    rows.filter(r => r.page === 0 && isHead(r)).forEach(r => r.items.forEach(i => { if (i.s.trim() && !MARK.test(i.s.trim())) headItems.push(i); }));
    let title = '', artist = '';
    if (headItems.length) {
      const big = headItems.slice().sort((a, b) => b.h - a.h)[0]; title = big.s.trim();
      headItems.filter(i => i !== big && i.h >= big.h * 0.6 && i.y < big.y && big.y - i.y < big.h * 1.6).sort((a, b) => b.y - a.y).forEach(i => { title += ' ' + i.s.trim(); });
      const credit = w => { for (const i of headItems) { if (i === big || title.indexOf(i.s.trim()) >= 0) continue; const t = i.s.trim(); let m = new RegExp('^(.{1,30}?)\\s*' + w + '$').exec(t) || new RegExp('^' + w + '\\s*[:：]?\\s*(.{1,30})$').exec(t); if (m && m[1].trim() && !/수록곡/.test(m[1])) return m[1].trim(); } return ''; };
      artist = credit('(?:노래|가수)') || credit('(?:Artist|Sung by|Performed by)');
      if (!artist) { /* 한 줄에 여러 정보가 붙어 있을 때: '… 김범수 노래' 의 마지막 이름 */
        const lines = rows.filter(r => r.page === 0 && isHead(r)).map(r => r.clean);
        for (const l of lines) { const ms = [...l.matchAll(/([^\s'"()]{1,20})\s*(?:노래|가수)(?=\s|$)/g)]; if (ms.length) artist = ms[ms.length - 1][1]; }
      }
      if (!artist) artist = credit('작곡') || credit('(?:Music by|Composed by)');
    }
    const flat = title.replace(/\s+/g, '');
    const body = rows.filter(r => !isHead(r) && (r.chord || r.lyric || SEC.test(r.clean)) && !(flat.length >= 2 && !r.chord && r.clean.replace(/\s+/g, '').length <= flat.length + 4 && r.clean.replace(/\s+/g, '').indexOf(flat.slice(0, Math.min(flat.length, 8))) >= 0));
    const chordRows = body.filter(r => r.chord), gaps = [];
    for (let i = 1; i < chordRows.length; i++) if (chordRows[i].page === chordRows[i - 1].page) gaps.push(chordRows[i - 1].y - chordRows[i].y);
    gaps.sort((a, b) => a - b); const span = gaps.length ? gaps[gaps.length >> 1] * 0.92 : 220;
    /* 코드 줄 아래에 실제로 붙은 가사 줄의 글꼴을 기준으로, 떨어져 있는 다른 글꼴의 글(바닥글·안내문)은 버림 */
    const fontCount = {}; let sysOf = null;
    for (const r of body) { if (r.chord) sysOf = r; else if (r.lyric && sysOf && sysOf.page === r.page && sysOf.y - r.y < span) fontCount[r.font] = (fontCount[r.font] || 0) + 1; }
    const lyricFont = Object.keys(fontCount).sort((a, b) => fontCount[b] - fontCount[a])[0];
    /* 베이스만 적힌 /A 같은 조각은 앞 코드에 붙임 */
    let last = '';
    chordRows.forEach(r => { r.chords = r.chords.filter(c => { if (BASS.test(c.t)) { if (!last) return false; c.t = last.split('/')[0] + c.t; } else last = c.t; return true; }); });
    const systems = []; let sys = null;
    for (const r of body) {
      if (SEC.test(r.clean) && !r.chord) { systems.push({ label: r.clean.replace(/^[\[(<]\s*|\s*[\])>:]+$/g, '') }); sys = null; continue; }
      if (r.chord) { if (r.chords.length) { sys = { ch: r, ly: [] }; systems.push(sys); } continue; }
      if (sys && sys.ch && sys.ch.page === r.page && sys.ch.y - r.y < span) sys.ly.push(r);
      else if (hasChords && lyricFont && r.font !== lyricFont) continue;
      else if (sys && !sys.ch && sys.page === r.page && sys.ly[sys.ly.length - 1].y - r.y < r.h * 2.2) sys.ly.push(r);
      else { sys = { ch: null, ly: [r], page: r.page }; systems.push(sys); }
    }
    const verses = Math.max.apply(null, [1].concat(systems.map(g => g.ly ? g.ly.length : 0)));
    const out = []; let used = 0, lastChord = '', firstChord = '';
    const unrolled = unroll(systems, marks);
    if (unrolled) {
      systems.forEach(g => { if (g.ch) { used += g.ch.chords.length; if (!firstChord) firstChord = g.ch.chords[0].t; lastChord = g.ch.chords[g.ch.chords.length - 1].t; } });
      out.push.apply(out, unrolled);
    } else
    for (let v = 0; v < verses; v++) {
      if (verses > 1) { if (out.length) out.push(''); out.push('# ' + (v + 1) + '절'); }
      for (const g of systems) {
        if (g.label) { if (v === 0) { if (out.length && out[out.length - 1] !== '') out.push(''); out.push('# ' + g.label); } continue; }
        const ly = g.ly[v];
        if (g.ch && v === 0) { used += g.ch.chords.length; if (!firstChord) firstChord = g.ch.chords[0].t; lastChord = g.ch.chords[g.ch.chords.length - 1].t; }
        if (ly && g.ch && g.ch.chords.length > 1 && ly.xs.length && ly.xs[0] > g.ch.chords[g.ch.chords.length - 1].x) { if (v === 0) out.push(g.ch.chords.map(c => '[' + c.t + ']').join('  ')); out.push(ly.text.trim()); }
        else if (ly && g.ch) out.push(mergeLine(g.ch, ly));
        else if (ly) out.push(ly.text.trim().replace(/^\d\s*[.)]\s*/, ''));
        else if (g.ch && v === 0) out.push(g.ch.chords.map(c => '[' + c.t + ']').join('  '));
      }
    }
    let key = key0; const rel = RELMIN[key0], base = c => (/^([A-G][#b]?m?)(?!aj)/.exec(c.split('/')[0]) || [])[1] || '';
    if (rel && base(lastChord) === rel && base(firstChord) === rel) key = rel;
    return { body: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), title: title.replace(/\s+/g, ' ').trim(), artist, key, chords: used, lines: rows.length, verses };
  }
  root.LMChords = { analyze, draft, pdfToBody };
})(typeof window !== 'undefined' ? window : globalThis);
