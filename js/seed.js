/* 체험 모드(서버 연결 전)에서만 쓰는 예시 데이터. 서버에 연결하면 쓰이지 않음 */
window.LM_SEED = (function () {
  const t = (d) => new Date(Date.UTC(2026, 11, 1) - d * 3600e3).toISOString();
  return {
    songs: [
      { id: 's-arirang', title: '아리랑', artist: '전통 민요', alt: '본조 아리랑', year: null, orig_key: 'G', rec_key: '', tags: ['민요', '합창'], yt: '', reviewed: true, play_count: 12, deleted: false, created_by: '운영진', updated_by: '운영진', created_at: t(90), updated_at: t(90),
        body: '# 후렴\n[G]아리랑 [C]아리[G]랑 아라[D7]리[G]요\n[G]아리랑 [C]고개[G/B]로 넘어[D7]간[G]다\n\n# 1절\n[G]나를 버리고 [C]가시는 [G]님은\n[G]십 리도 [C]못 가[G]서 발병 [D7]난[G]다' },
      { id: 's-miryang', title: '밀양 아리랑', artist: '전통 민요', alt: '날 좀 보소', year: null, orig_key: 'Am', rec_key: '', tags: ['민요'], yt: '', reviewed: true, play_count: 7, deleted: false, created_by: '운영진', updated_by: '운영진', created_at: t(80), updated_at: t(80),
        body: '# 1절\n[Am]날 좀 보소 날 좀 보소 [C]날 좀 보[Am]소\n[Am]동지섣달 꽃 본 듯이 [E7]날 좀 보[Am]소\n\n# 후렴\n[C]아리아리랑 [G]스리스리랑 [Am]아라리가 났네\n[Am]아리랑 [E7]고개로 [Am]날 넘겨 주소' },
      { id: 's-doraji', title: '도라지 타령', artist: '전통 민요', alt: '도라지', year: null, orig_key: 'Em', rec_key: '', tags: ['민요', '3박자'], yt: '', reviewed: false, play_count: 3, deleted: false, created_by: '운영진', updated_by: '운영진', created_at: t(40), updated_at: t(40),
        body: '# 1절\n[Em]도라지 도라지 [G]백도라지\n[Em]심심 산천의 [Bm7]백도라[Em]지\n\n# 후렴\n[G]에헤요 에헤요 [D]에헤야\n[Em]어여라 난다 [Bm7]지화자 좋[Em]다' },
      { id: 's-amazing', title: 'Amazing Grace', artist: 'John Newton', alt: '나 같은 죄인 살리신', year: 1779, orig_key: 'G', rec_key: 'E', tags: ['찬송', '영어'], yt: '', reviewed: true, play_count: 9, deleted: false, created_by: '운영진', updated_by: '운영진', created_at: t(20), updated_at: t(20),
        body: '# Verse 1\nA[G]mazing [G/B]grace, how [C]sweet the [G]sound\nThat [G]saved a [Em7]wretch like [D]me [D7]\nI [G]once was [G7]lost, but [Cmaj7]now am [G]found\nWas [Em]blind, but [D7sus4]now I [G]see' }
    ],
    tabs: [
      { id: 't-arp', title: '아르페지오 연습 (C-Am-F-G)', artist: '연습용 예시', src: 'manual', reviewed: true, play_count: 15, deleted: false, created_by: '운영진', updated_by: '운영진', created_at: t(60), updated_at: t(60),
        tex: '\\title "아르페지오 연습 (C-Am-F-G)"\n\\tempo 72\n.\n:8 3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 |\n:8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 |\n:8 1.6 3.4 2.3 1.2 1.1 1.2 2.3 3.4 |\n:8 3.6 0.4 0.3 0.2 3.1 0.2 0.3 0.4 |\n:8 3.5 2.4 0.3 1.2 0.1 1.2 0.3 2.4 |\n:8 0.5 2.4 2.3 1.2 0.1 1.2 2.3 2.4 |\n:8 1.6 3.4 2.3 1.2 1.1 1.2 2.3 3.4 |\n:1 (3.6 2.5 0.4 0.3 0.2 3.1)' }
    ],
    comments: [
      { id: 'c1', target_type: 'song', target_id: 's-arirang', nickname: '운영진', body: '후렴은 다 같이 부르는 부분이라 반주를 크게 쳐 주세요.', created_at: t(30) }
    ],
    requests: [
      { id: 'r1', nickname: '운영진', title: '연말 공연곡 악보 올려 주세요', body: '12월 공연 셋리스트 곡 위주로 부탁드려요.', done: false, created_at: t(10) }
    ],
    notices: [
      { id: 'n1', title: '리스메디아 악보창고를 열었습니다', body: '곡은 누구나 올리고 고칠 수 있어요. 고치기 전 내용은 자동으로 보관되니 편하게 다듬어 주세요.', created_at: t(5) }
    ]
  };
})();
