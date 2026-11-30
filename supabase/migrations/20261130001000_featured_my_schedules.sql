-- ============================================================
-- 10. 홈 메인 배너(관리자 지정) · 내 일정(개인)
-- ============================================================

-- ---------- 홈 메인 배너 ----------
-- featured_at 이 있으면 홈 메인에 표시. 가장 최근에 띄운 항목이 크게, 나머지는 작게 보임
-- (권한은 기존 announcements / schedules 정책 그대로: 관리자만 수정)
alter table public.announcements add column featured_at timestamptz;
alter table public.schedules add column featured_at timestamptz;

-- 지금은 학과 작품 공모전 일정을 메인에 띄움 (같은 시각이면 날짜가 빠른 일정이 크게)
update public.schedules set featured_at = now()
where (title, starts_on) in (
  ('작품 결과물 제출 마감', date '2026-11-30'),
  ('발표 자료(PPT) 제출 마감', date '2026-12-02'),
  ('작품 최종 발표', date '2026-12-02')
);

-- ---------- 내 일정 (본인만 조회·수정, 관리자도 볼 수 없음) ----------
create table public.my_schedules (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  title        text not null check (char_length(title) between 1 and 100),
  description  text check (char_length(description) <= 500),
  starts_on    date not null,
  ends_on      date,
  created_at   timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index my_schedules_user_idx on public.my_schedules (user_id, starts_on);
alter table public.my_schedules enable row level security;

create policy "my_schedules: 본인 조회" on public.my_schedules for select to authenticated
  using (user_id = (select auth.uid()));
create policy "my_schedules: 본인 등록" on public.my_schedules for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "my_schedules: 본인 수정" on public.my_schedules for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "my_schedules: 본인 삭제" on public.my_schedules for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, delete on public.my_schedules to authenticated;
grant insert (title, description, starts_on, ends_on) on public.my_schedules to authenticated;
grant update (title, description, starts_on, ends_on) on public.my_schedules to authenticated;
