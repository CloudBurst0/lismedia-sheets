# 리스메디아 악보창고

동아리용 기타 악보 웹앱입니다. 가요는 코드악보, 연주곡은 타브 악보(재생·구간반복)로 나뉘어 있고, 접속한 사람은 닉네임만 정하면 곡을 올리고, 남이 올린 곡도 고치고, 곡마다 댓글을 남길 수 있습니다.

- 홈: 많이 연주된 곡, 공지사항, 최근 올라온 곡, 요청 게시판
- 가요: 키 변경, 코드 난이도, 그룹, 전파, 이미지 저장, PDF 코드악보 가져오기, 음원으로 코드 추정
- 연주곡: PDF 악보 올리기(원본 그대로 위아래로 넘겨 보기), Guitar Pro 파일 올리기(재생·속도·메트로놈·구간반복, 트랙 선택)
- 저장: Supabase(무료 DB). 고치기 전 내용은 `revisions` 표에 자동 보관되어 복구할 수 있습니다.

서버 없이 `index.html`만 열면 **체험 모드**로 열립니다(이 브라우저에만 저장).

## 배포 순서 (약 15분, 모두 무료)

### 1. Supabase 준비 (DB)
1. https://supabase.com 에 가입하고 **New project** 를 만듭니다. 지역은 `Northeast Asia (Seoul)` 을 고르면 빠릅니다.
2. 왼쪽 메뉴 **SQL Editor** → **New query** 를 열고 `supabase/schema.sql` 내용을 전부 붙여 넣습니다.
3. 맨 아래 줄의 `여기에-관리자-코드` 를 원하는 문구로 바꾼 뒤 **Run** 을 누릅니다. 이 코드는 공지를 쓸 때 씁니다.
4. 화면 위쪽 **Connect** 버튼(또는 **Project Settings → API Keys**)에서 `Project URL` 과 `Publishable key`(`sb_publishable_` 로 시작)를 복사합니다.

### 2. 앱 설정
`config.js` 를 열어 복사한 두 값을 넣습니다.

```js
window.LISMEDIA_CONFIG = {
  supabaseUrl: 'https://xxxx.supabase.co',
  supabaseAnonKey: 'sb_publishable_...'
};
```

Publishable key 는 공개용이라 GitHub 에 올려도 됩니다. 누가 무엇을 할 수 있는지는 `schema.sql` 의 접근 규칙이 정합니다.

### 3. GitHub Pages 로 공개
1. GitHub 에서 새 저장소(예: `lismedia-sheets`)를 **Public** 으로 만듭니다.
2. 이 폴더 **안의** 파일과 폴더를 모두 선택해 **Add file → Upload files** 화면에 끌어다 놓습니다. (19개 파일, 한 번에 올라감)
3. 저장소 **Settings → Pages** 에서 Source 를 `Deploy from a branch`, Branch 를 `main` / `/ (root)` 로 저장합니다.
4. 1~2분 뒤 `https://<아이디>.github.io/lismedia-sheets/` 주소로 누구나 접속할 수 있습니다.

## 운영 메모
- **공지 쓰기**: 홈의 공지사항 카드 → `공지 쓰기` → 관리자 코드 입력. 공지 삭제는 Supabase **Table Editor → notices** 에서 합니다.
- **삭제된 곡 되살리기**: Table Editor 에서 `songs` 또는 `tabs` 의 `deleted` 를 `false` 로 바꿉니다.
- **잘못 고친 곡 되돌리기**: `revisions` 표에서 해당 곡(`row_id`)의 이전 내용(`old_row`)을 찾아 옮겨 적습니다.
- PDF 원본은 Supabase **Storage → sheets** 에 저장됩니다(한 파일 20MB 까지, 무료 요금제 저장 공간 1GB).
- 그룹과 최근 본 곡, 보기 설정은 각자의 기기에 저장됩니다.
- 무료 요금제는 DB 500MB, 일주일 동안 접속이 없으면 프로젝트가 일시 정지됩니다(대시보드에서 다시 켤 수 있음).

## 포함된 라이브러리
- [alphaTab](https://alphatab.net) (MPL-2.0) — 타브 악보 표시·재생. 악보 아래 `alphaTab.net` 표기는 라이선스상 지우면 안 됩니다.
- [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0)
- [supabase-js](https://github.com/supabase/supabase-js) (MIT)
- Bravura 글꼴 (SIL OFL), Sonivox 사운드폰트 (Apache-2.0)
- Pretendard 글꼴 (SIL OFL, CDN)
