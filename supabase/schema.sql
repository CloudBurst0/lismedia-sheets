-- 리스메디아 악보창고 DB 설정
-- Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여 넣고 Run 을 누르면 됨.
-- 맨 아래 '관리자 코드' 줄의 '여기에-관리자-코드' 를 원하는 문구로 바꾼 뒤 실행할 것.

create extension if not exists pgcrypto;

-- 가요(코드악보)
create table if not exists songs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  artist text not null default '' check (char_length(artist) <= 80),
  alt text not null default '' check (char_length(alt) <= 200),
  year int,
  orig_key text not null default 'C' check (char_length(orig_key) <= 4),
  rec_key text not null default '' check (char_length(rec_key) <= 4),
  tags text[] not null default '{}',
  yt text not null default '' check (char_length(yt) <= 300),
  body text not null default '' check (char_length(body) <= 30000),
  reviewed boolean not null default false,
  play_count int not null default 0,
  deleted boolean not null default false,
  created_by text not null default '' check (char_length(created_by) <= 20),
  updated_by text not null default '' check (char_length(updated_by) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 연주곡(타브)
create table if not exists tabs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  artist text not null default '' check (char_length(artist) <= 80),
  tex text not null default '' check (char_length(tex) <= 400000),
  pdf_url text not null default '' check (char_length(pdf_url) <= 500),
  src text not null default 'manual' check (src in ('manual', 'gp', 'pdf')),
  reviewed boolean not null default false,
  play_count int not null default 0,
  deleted boolean not null default false,
  created_by text not null default '' check (char_length(created_by) <= 20),
  updated_by text not null default '' check (char_length(updated_by) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table tabs add column if not exists pdf_url text not null default '';
alter table songs add column if not exists pdf_url text not null default '';  -- 가요 원본 PDF

-- 곡별 댓글
create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('song', 'tab')),
  target_id uuid not null,
  nickname text not null check (char_length(nickname) between 1 and 20),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists comments_target on comments (target_type, target_id, created_at);

-- 이용자 요청
create table if not exists requests (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 1 and 20),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 1000),
  done boolean not null default false,
  created_at timestamptz not null default now()
);

-- 공지사항 (관리자 코드로만 작성)
create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 3000),
  created_at timestamptz not null default now()
);

-- 수정 이력: 누구나 고칠 수 있으므로, 고치기 전 내용을 자동으로 남겨 둠 (대시보드에서 복구)
create table if not exists revisions (
  id bigserial primary key,
  table_name text not null,
  row_id uuid not null,
  old_row jsonb not null,
  changed_at timestamptz not null default now()
);

create table if not exists admin_secret (id int primary key default 1 check (id = 1), code_hash text not null);

create or replace function keep_revision() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.play_count is distinct from old.play_count and (to_jsonb(new) - 'play_count' - 'updated_at') = (to_jsonb(old) - 'play_count' - 'updated_at') then
    return new;  -- 연주수만 바뀐 것은 이력으로 남기지 않음
  end if;
  insert into revisions (table_name, row_id, old_row) values (tg_table_name, old.id, to_jsonb(old));
  new.updated_at := now();
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end $$;

drop trigger if exists songs_rev on songs;
create trigger songs_rev before update on songs for each row execute function keep_revision();
drop trigger if exists tabs_rev on tabs;
create trigger tabs_rev before update on tabs for each row execute function keep_revision();

-- 연주수 올리기
create or replace function add_play(kind text, row_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if kind = 'song' then update songs set play_count = play_count + 1 where id = row_id;
  elsif kind = 'tab' then update tabs set play_count = play_count + 1 where id = row_id; end if;
end $$;

-- 공지 작성·삭제 (관리자 코드 확인)
create or replace function post_notice(code text, n_title text, n_body text) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from admin_secret where code_hash = crypt(code, code_hash)) then raise exception '관리자 코드가 맞지 않음'; end if;
  insert into notices (title, body) values (n_title, coalesce(n_body, ''));
end $$;
create or replace function delete_notice(code text, n_id uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from admin_secret where code_hash = crypt(code, code_hash)) then raise exception '관리자 코드가 맞지 않음'; end if;
  delete from notices where id = n_id;
end $$;

-- 접근 규칙: 누구나 읽고, 올리고, 고칠 수 있음. 지우기는 deleted 표시로만 (실제 삭제는 대시보드에서)
alter table songs enable row level security;
alter table tabs enable row level security;
alter table comments enable row level security;
alter table requests enable row level security;
alter table notices enable row level security;
alter table revisions enable row level security;
alter table admin_secret enable row level security;

drop policy if exists "read songs" on songs;    create policy "read songs" on songs for select using (true);
drop policy if exists "add songs" on songs;     create policy "add songs" on songs for insert with check (true);
drop policy if exists "edit songs" on songs;    create policy "edit songs" on songs for update using (true) with check (true);
drop policy if exists "read tabs" on tabs;      create policy "read tabs" on tabs for select using (true);
drop policy if exists "add tabs" on tabs;       create policy "add tabs" on tabs for insert with check (true);
drop policy if exists "edit tabs" on tabs;      create policy "edit tabs" on tabs for update using (true) with check (true);
drop policy if exists "read comments" on comments; create policy "read comments" on comments for select using (true);
drop policy if exists "add comments" on comments;  create policy "add comments" on comments for insert with check (true);
drop policy if exists "read requests" on requests; create policy "read requests" on requests for select using (true);
drop policy if exists "add requests" on requests;  create policy "add requests" on requests for insert with check (true);
drop policy if exists "edit requests" on requests; create policy "edit requests" on requests for update using (true) with check (true);
drop policy if exists "read notices" on notices;   create policy "read notices" on notices for select using (true);
-- revisions, admin_secret 은 정책 없음 = 앱에서 읽거나 쓸 수 없음

-- 앱(공개 키)이 표에 접근할 권한. 새 Supabase 프로젝트는 이것이 자동으로 주어지지 않을 수 있음
grant usage on schema public to anon, authenticated;
grant select, insert, update on songs, tabs, comments, requests to anon, authenticated;
grant select on notices to anon, authenticated;
grant execute on function add_play(text, uuid) to authenticated;
grant execute on function post_notice(text, text, text) to authenticated;
grant execute on function delete_notice(text, uuid) to authenticated;
grant execute on function add_play(text, uuid) to anon;
grant execute on function post_notice(text, text, text) to anon;
grant execute on function delete_notice(text, uuid) to anon;

-- 실시간 반영
do $$ begin
  begin alter publication supabase_realtime add table songs; exception when others then null; end;
  begin alter publication supabase_realtime add table tabs; exception when others then null; end;
  begin alter publication supabase_realtime add table comments; exception when others then null; end;
  begin alter publication supabase_realtime add table requests; exception when others then null; end;
  begin alter publication supabase_realtime add table notices; exception when others then null; end;
end $$;

-- PDF 악보 보관함: 누구나 올리고 볼 수 있음, PDF 만, 한 파일 20MB 까지
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sheets', 'sheets', true, 20971520, array['application/pdf'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "upload sheets" on storage.objects;
create policy "upload sheets" on storage.objects for insert to anon, authenticated with check (bucket_id = 'sheets');
drop policy if exists "read sheets" on storage.objects;
create policy "read sheets" on storage.objects for select to anon, authenticated using (bucket_id = 'sheets');

-- 관리자 코드 (공지 작성용). 따옴표 안을 바꿀 것
insert into admin_secret (id, code_hash) values (1, crypt('여기에-관리자-코드', gen_salt('bf')))
on conflict (id) do update set code_hash = excluded.code_hash;
