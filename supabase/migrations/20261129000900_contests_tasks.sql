-- ============================================================
-- 09. 공모전 게시판 · 관심 공모전 · 팀룸 할 일 · 댓글 알림
-- ============================================================

-- ---------- 공모전 (관리자 등록) ----------
-- field: dev(웹·앱 개발) design(UI/UX 디자인) video(영상·콘텐츠) game(게임) ai(AI·데이터)
--        hackathon(해커톤) startup(창업·아이디어) education(교육·부트캠프) etc(기타)
create table public.contests (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 150),
  host         text check (char_length(host) <= 100),                 -- 주최·주관
  field        text not null default 'etc'
               check (field in ('dev', 'design', 'video', 'game', 'ai', 'hackathon', 'startup', 'education', 'etc')),
  summary      text check (char_length(summary) <= 3000),             -- 내용 요약
  eligibility  text check (char_length(eligibility) <= 300),          -- 참가 자격
  prize        text check (char_length(prize) <= 200),                -- 시상·혜택
  starts_on    date,                                                  -- 접수 시작
  ends_on      date not null,                                         -- 접수 마감
  url          text check (url is null or url ~* '^https?://'),       -- 원문 링크
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  check (starts_on is null or starts_on <= ends_on)
);
create index contests_deadline_idx on public.contests (ends_on);
alter table public.contests enable row level security;

create policy "contests: 로그인 회원 조회" on public.contests for select to authenticated using (true);
create policy "contests: 관리자 등록" on public.contests for insert to authenticated with check (public.is_admin());
create policy "contests: 관리자 수정" on public.contests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "contests: 관리자 삭제" on public.contests for delete to authenticated using (public.is_admin());

-- 관심 공모전 (본인 것만)
create table public.contest_bookmarks (
  contest_id  uuid not null references public.contests (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  created_at  timestamptz not null default now(),
  primary key (contest_id, user_id)
);
create index contest_bookmarks_user_idx on public.contest_bookmarks (user_id);
alter table public.contest_bookmarks enable row level security;

create policy "contest_bookmarks: 본인 조회" on public.contest_bookmarks for select to authenticated
  using (user_id = (select auth.uid()));
create policy "contest_bookmarks: 본인 저장" on public.contest_bookmarks for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "contest_bookmarks: 본인 취소" on public.contest_bookmarks for delete to authenticated
  using (user_id = (select auth.uid()));

-- 모집 글 ↔ 공모전 연결
alter table public.recruitments
  add column contest_id uuid references public.contests (id) on delete set null;
create index recruitments_contest_idx on public.recruitments (contest_id);

-- ---------- 팀룸 할 일 ----------
create table public.team_tasks (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.team_rooms (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  status       text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  assignee_id  uuid references public.profiles (id) on delete set null,
  due_on       date,
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index team_tasks_room_idx on public.team_tasks (room_id, status);
alter table public.team_tasks enable row level security;
create trigger team_tasks_updated_at before update on public.team_tasks
  for each row execute function public.set_updated_at();

-- 담당자는 그 팀의 팀원이어야 함
create or replace function public.is_room_member_user(p_room_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.team_members where room_id = p_room_id and user_id = p_user_id);
$$;

create policy "team_tasks: 팀원 조회" on public.team_tasks for select to authenticated
  using (public.is_team_member(room_id) or public.is_admin());
create policy "team_tasks: 팀원 등록" on public.team_tasks for insert to authenticated
  with check (
    public.is_team_member(room_id)
    and created_by = (select auth.uid())
    and (assignee_id is null or public.is_room_member_user(room_id, assignee_id))
  );
create policy "team_tasks: 팀원 수정" on public.team_tasks for update to authenticated
  using (public.is_team_member(room_id))
  with check (
    public.is_team_member(room_id)
    and (assignee_id is null or public.is_room_member_user(room_id, assignee_id))
  );
create policy "team_tasks: 팀원 삭제" on public.team_tasks for delete to authenticated
  using (public.is_team_member(room_id));

-- 담당자로 지정되면 알림 (자기 자신 지정은 제외)
create or replace function public.notify_task_assignee()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_room text;
begin
  if new.assignee_id is null or new.assignee_id = (select auth.uid()) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.assignee_id is not distinct from new.assignee_id then
    return new;
  end if;
  select name into v_room from public.team_rooms where id = new.room_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (new.assignee_id, 'task', '할 일이 배정되었습니다', v_room || ' · ' || new.title,
          '/team/' || new.room_id || '?tab=tasks');
  return new;
end;
$$;

create trigger team_tasks_notify after insert or update of assignee_id on public.team_tasks
  for each row execute function public.notify_task_assignee();

-- ---------- 댓글 알림 ----------
-- 내 글에 다른 사람이 댓글을 달면 글 작성자에게 알림 (익명 글도 실제 작성자에게 전달)
create or replace function public.notify_new_comment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner  uuid;
  v_title  text;
  v_writer uuid := (select auth.uid());
begin
  select ca.author_id, p.title into v_owner, v_title
  from public.posts p
  join public.content_authors ca on ca.target_type = 'post' and ca.target_id = p.id
  where p.id = new.post_id;

  if v_owner is not null and v_owner is distinct from v_writer then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_owner, 'comment', '내 글에 댓글이 달렸습니다', left(v_title, 40), '/community/' || new.post_id);
  end if;
  return new;
end;
$$;

create trigger comments_notify after insert on public.comments
  for each row execute function public.notify_new_comment();

-- ---------- 권한 ----------
grant select, insert, update, delete on public.contests to authenticated;
grant select, delete on public.contest_bookmarks to authenticated;
grant insert (contest_id) on public.contest_bookmarks to authenticated;
grant insert (contest_id) on public.recruitments to authenticated;
grant update (contest_id) on public.recruitments to authenticated;
grant select, delete on public.team_tasks to authenticated;
grant insert (room_id, title, status, assignee_id, due_on) on public.team_tasks to authenticated;
grant update (title, status, assignee_id, due_on) on public.team_tasks to authenticated;

revoke execute on function public.is_room_member_user(uuid, uuid) from public, anon;
grant execute on function public.is_room_member_user(uuid, uuid) to authenticated;
revoke execute on function public.notify_task_assignee() from public, anon, authenticated;
revoke execute on function public.notify_new_comment() from public, anon, authenticated;

-- 할 일 보드는 팀원 화면에 실시간 반영
alter publication supabase_realtime add table public.team_tasks;
