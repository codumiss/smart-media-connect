-- ============================================================
-- 15. 채팅 첨부(사진·PDF) · 학년별 시간표 · 학과 소개(교수진·학생회)
-- ============================================================
-- Supabase 대시보드 → SQL Editor 에 붙여넣고 실행하세요. (여러 번 실행해도 안전)

-- ---------- 1) 채팅 첨부 ----------
alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text check (char_length(attachment_name) <= 200),
  add column if not exists attachment_type text check (attachment_type in ('image', 'pdf')),
  add column if not exists attachment_size int check (attachment_size between 1 and 10485760);

-- 첨부 파일은 반드시 그 채팅방 폴더(방 id/...) 안에 있어야 함
alter table public.messages drop constraint if exists messages_attachment_in_room;
alter table public.messages add constraint messages_attachment_in_room
  check (attachment_path is null or split_part(attachment_path, '/', 1) = room_id::text);

grant insert (attachment_path, attachment_name, attachment_type, attachment_size) on public.messages to authenticated;

-- 채팅 파일 버킷: 비공개, 10MB, 이미지·PDF만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 10485760,
        array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 폴더 이름(채팅방 id)이 올바른 uuid 이고 내가 참여 중인 방인지
create or replace function public.can_use_chat_folder(p_folder text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_folder is null or p_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_chat_member(p_folder::uuid) or public.is_admin();
end;
$$;

drop policy if exists "chat-files: 참여 중인 방에 업로드" on storage.objects;
create policy "chat-files: 참여 중인 방에 업로드"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.can_use_chat_folder((storage.foldername(name))[1]));

drop policy if exists "chat-files: 참여 중인 방 파일 보기" on storage.objects;
create policy "chat-files: 참여 중인 방 파일 보기"
  on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.can_use_chat_folder((storage.foldername(name))[1]));

drop policy if exists "chat-files: 올린 사람·관리자 삭제" on storage.objects;
create policy "chat-files: 올린 사람·관리자 삭제"
  on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and (owner_id = (select auth.uid())::text or public.is_admin()));

-- ---------- 2) 학과 사진 버킷 (교수진·학생회 사진, 누구나 보기 / 관리자만 올리기) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dept-photos', 'dept-photos', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "dept-photos: 관리자 업로드" on storage.objects;
create policy "dept-photos: 관리자 업로드"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'dept-photos' and public.is_admin());

drop policy if exists "dept-photos: 관리자 수정" on storage.objects;
create policy "dept-photos: 관리자 수정"
  on storage.objects for update to authenticated
  using (bucket_id = 'dept-photos' and public.is_admin());

drop policy if exists "dept-photos: 관리자 삭제" on storage.objects;
create policy "dept-photos: 관리자 삭제"
  on storage.objects for delete to authenticated
  using (bucket_id = 'dept-photos' and public.is_admin());

-- ---------- 3) 학년별 시간표 ----------
-- day: 0=월 ~ 4=금, 시간은 0시부터 지난 '분' (예: 9시 30분 = 570)
create table if not exists public.timetable_courses (
  id          uuid primary key default gen_random_uuid(),
  grade       int  not null check (grade between 1 and 4),
  title       text not null check (char_length(title) between 1 and 40),
  professor   text check (char_length(professor) <= 30),
  room        text check (char_length(room) <= 30),
  day         int  not null check (day between 0 and 4),
  start_min   int  not null check (start_min between 420 and 1320),
  end_min     int  not null check (end_min between 450 and 1380),
  color       text check (char_length(color) <= 20),
  created_at  timestamptz not null default now(),
  check (end_min > start_min)
);
create index if not exists timetable_courses_grade_idx on public.timetable_courses (grade, day, start_min);

-- ---------- 4) 학과 소개: 교수진 ----------
create table if not exists public.dept_professors (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 30),
  position     text not null default '교수' check (char_length(position) between 1 and 20),
  role_badge   text check (char_length(role_badge) <= 20),          -- 예: 학과장
  affiliation  text check (char_length(affiliation) <= 60),
  lab          text check (char_length(lab) <= 40),
  phone        text check (char_length(phone) <= 30),
  fields       text check (char_length(fields) <= 400),              -- '/' 로 구분
  photo_url    text check (char_length(photo_url) <= 500),
  sort_order   int  not null default 0,
  created_at   timestamptz not null default now()
);

-- ---------- 5) 학과 소개: 학생회 ----------
create table if not exists public.council_members (
  id             uuid primary key default gen_random_uuid(),
  section        text not null check (char_length(section) between 1 and 20),   -- 예: 회장단, 기획부
  section_order  int  not null default 0,
  position       text not null check (char_length(position) between 1 and 20),  -- 예: 학생회장, 부장
  name           text check (char_length(name) <= 30),                           -- 비어 있으면 '미정'
  grade          int  check (grade between 1 and 4),
  photo_url      text check (char_length(photo_url) <= 500),
  sort_order     int  not null default 0,
  created_at     timestamptz not null default now()
);

-- ---------- RLS: 로그인한 누구나 보기, 관리자만 수정 ----------
alter table public.timetable_courses enable row level security;
alter table public.dept_professors   enable row level security;
alter table public.council_members   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['timetable_courses', 'dept_professors', 'council_members'] loop
    execute format('drop policy if exists "%1$s: 누구나 조회" on public.%1$I', t);
    execute format('create policy "%1$s: 누구나 조회" on public.%1$I for select to authenticated using (true)', t);
    execute format('drop policy if exists "%1$s: 관리자 추가" on public.%1$I', t);
    execute format('create policy "%1$s: 관리자 추가" on public.%1$I for insert to authenticated with check (public.is_admin())', t);
    execute format('drop policy if exists "%1$s: 관리자 수정" on public.%1$I', t);
    execute format('create policy "%1$s: 관리자 수정" on public.%1$I for update to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('drop policy if exists "%1$s: 관리자 삭제" on public.%1$I', t);
    execute format('create policy "%1$s: 관리자 삭제" on public.%1$I for delete to authenticated using (public.is_admin())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- ---------- 기본 데이터 (비어 있을 때만) ----------
-- 교수진: 학과 홈페이지(smart.jj.ac.kr) 교수소개에 공개된 정보
insert into public.dept_professors (name, position, role_badge, affiliation, lab, phone, fields, sort_order)
select * from (values
  ('최은복', '교수', '학과장', '소프트웨어융합대학 스마트미디어학과', '공학1관 319호', '063-220-2937',
   '프로그래밍의이해 / 웹프로그래밍 / 컴퓨터네트워크 / 웹서버응용 / 스마트웹 / 정보보안실무', 1),
  ('이영재', '교수', null, '소프트웨어융합대학 스마트미디어학과', '공학1관 317호', '063-220-2936',
   '코딩기초 / 자바프로그래밍 / 스마트폰앱개발 / Smart비전 / 미디어콘텐츠 / 스마트미디어응용', 2),
  ('강응관', '교수', null, '소프트웨어융합대학 스마트미디어학과', '공학1관 318호', '063-220-2902',
   '영상기초 / 영상이해및응용 / 스마트기술이해및응용 / 앱디자인 / UI&UX디자인 / 융합서비스개발 / 스마트미디어세미나', 3),
  ('한동욱', '교수', null, '소프트웨어융합대학 스마트미디어학과', '공학1관 417호', '063-220-2229',
   '4차산업혁명개론 / 데이터베이스 / 빅데이터기초 / 스마트콘텐츠창업 / 데이터사이언스프로젝트', 4),
  ('조삼호', '교수', null, '소프트웨어융합대학 스마트미디어학과', null, '063-220-2045',
   '자료구조와알고리즘 / 파이썬응용프로그램 / 소프트웨어공학 / 고급빅데이터응용', 5)
) as v(name, position, role_badge, affiliation, lab, phone, fields, sort_order)
where not exists (select 1 from public.dept_professors);

-- 학생회: 직책만 만들어 두고 이름은 사이트에서 관리자가 입력
insert into public.council_members (section, section_order, position, name, grade, sort_order)
select * from (values
  ('회장단', 0, '학생회장', null::text, null::int, 1),
  ('회장단', 0, '부학생회장', null, null, 2),
  ('총무부', 1, '부장', null, null, 1),
  ('기획부', 2, '부장', null, null, 1),
  ('홍보부', 3, '부장', null, null, 1),
  ('학년 대표', 4, '1학년 대표', null, 1, 1),
  ('학년 대표', 4, '2학년 대표', null, 2, 2),
  ('학년 대표', 4, '3학년 대표', null, 3, 3),
  ('학년 대표', 4, '4학년 대표', null, 4, 4)
) as v(section, section_order, position, name, grade, sort_order)
where not exists (select 1 from public.council_members);
