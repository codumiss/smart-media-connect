-- ============================================================
-- 14. 회원 유형 · 가입 승인
-- ============================================================
-- 학생(재학·졸업)은 바로 이용, 관계자·관리자·일반 회원은 관리자가 승인해야 글을 쓸 수 있음
-- (승인 전에도 로그인해서 보는 것은 가능)

-- ---------- 컬럼 ----------
-- 본인이 고칠 수 있는 칸은 06번에서 정한 name, nickname, grade, avatar_url 뿐이라 아래 두 칸은 직접 못 바꿈
alter table public.profiles
  add column member_type text not null default 'student' check (member_type in ('student', 'staff', 'manager', 'general')),
  add column approval    text not null default 'approved' check (approval in ('pending', 'approved', 'rejected')),
  add constraint profiles_grade_student check (member_type = 'student' or grade is null);
-- 기존 회원은 승인된 상태로 두고, 이후 기본값은 승인 대기
alter table public.profiles alter column approval set default 'pending';

-- 소속·가입 목적: 승인할 때 참고 (본인과 관리자만 조회)
alter table public.profile_private
  add column request_note text check (char_length(request_note) <= 200);

-- ---------- 가입 ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  meta      jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name    text  := nullif(trim(meta ->> 'name'), '');
  v_nick    text  := nullif(trim(meta ->> 'nickname'), '');
  v_type    text  := coalesce(meta ->> 'member_type', 'student');
  v_note    text  := left(nullif(trim(meta ->> 'request_note'), ''), 200);
  v_grade   smallint;
  v_student text  := nullif(trim(meta ->> 'student_id'), '');
begin
  v_name := coalesce(v_name, split_part(new.email, '@', 1));
  v_nick := coalesce(v_nick, 'user_' || substr(new.id::text, 1, 8));
  if exists (select 1 from public.profiles where nickname = v_nick) then
    raise exception '이미 사용 중인 닉네임이에요.';
  end if;

  if v_student is not null and v_student !~ '^[0-9]{6,12}$' then
    v_student := null;
  end if;
  -- 학번이 없거나 알 수 없는 유형이면 일반 회원(승인 대기)으로 가입
  if v_type not in ('student', 'staff', 'manager', 'general') or (v_type = 'student' and v_student is null) then
    v_type := 'general';
  end if;
  if v_type <> 'student' then
    v_student := null;
  elsif (meta ->> 'grade') ~ '^[1-4]$' then
    v_grade := (meta ->> 'grade')::smallint;
  end if;

  insert into public.profiles (id, name, nickname, grade, member_type, approval)
  values (new.id, left(v_name, 30), v_nick, v_grade, v_type,
          case when v_type = 'student' then 'approved' else 'pending' end);

  insert into public.profile_private (id, student_id, email, request_note)
  values (new.id, v_student, new.email, v_note);

  if v_type <> 'student' then
    insert into public.notifications (user_id, type, title, body, link)
    select id, 'member_request', '가입 승인 요청',
      left(v_name, 30) || '님이 '
        || case v_type when 'staff' then '관계자' when 'manager' then '관리자' else '일반 회원' end
        || ' 계정 승인을 요청했습니다.',
      '/admin/members'
    from public.profiles where role = 'admin';
  end if;

  return new;
end;
$$;

-- ---------- 승인 전 작성 차단 ----------
-- 정책 대신 트리거를 써서 RPC(security definer)로 만드는 경우까지 함께 막음
create or replace function public.require_approved()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and (approval = 'approved' or role = 'admin')
  ) then
    raise exception '관리자 승인 후 이용할 수 있어요.';
  end if;
  return new;
end;
$$;

create trigger a_require_approved before insert or update of title, body on public.posts
  for each row execute function public.require_approved();
create trigger a_require_approved before insert or update of body on public.comments
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.messages
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.chat_rooms
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.friendships
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.recruitments
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.applications
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.team_rooms
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.team_members
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.team_meetings
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.team_links
  for each row execute function public.require_approved();
create trigger a_require_approved before insert on public.team_tasks
  for each row execute function public.require_approved();
-- 신고가 3건 쌓이면 글이 자동으로 가려지므로 승인 전 계정의 신고도 막음
create trigger a_require_approved before insert on public.reports
  for each row execute function public.require_approved();

-- ---------- 관리자: 승인 · 거절 ----------
-- '관리자'로 신청한 회원을 승인하면 관리자 권한까지 부여됨
create or replace function public.set_member_approval(p_user_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.profiles;
begin
  if not public.is_admin() then
    raise exception '관리자만 변경할 수 있습니다.';
  end if;
  if p_approve is null then
    raise exception '알 수 없는 값입니다.';
  end if;
  select * into v_row from public.profiles where id = p_user_id for update;
  if v_row.id is null then
    raise exception '회원을 찾을 수 없어요.';
  end if;
  if v_row.member_type = 'student' or v_row.role = 'admin' then
    raise exception '승인 대상이 아닌 회원이에요.';
  end if;
  if v_row.approval = (case when p_approve then 'approved' else 'rejected' end) then
    return;
  end if;

  update public.profiles
  set approval = case when p_approve then 'approved' else 'rejected' end,
      role = case when p_approve and member_type = 'manager' then 'admin' else role end
  where id = p_user_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    p_user_id, 'member_approval',
    case when p_approve then '가입이 승인되었습니다' else '가입이 승인되지 않았습니다' end,
    case when p_approve then '이제 글을 쓰고 대화할 수 있어요.' else '자세한 내용은 학과에 문의해 주세요.' end,
    '/mypage'
  );
end;
$$;

-- 관리자 지정 시 승인 처리, 해제 시 '관리자' 유형은 관계자로 변경
create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception '관리자만 변경할 수 있습니다.';
  end if;
  if p_role is null or p_role not in ('student', 'admin') then
    raise exception '알 수 없는 역할입니다.';
  end if;
  if p_user_id = (select auth.uid()) and p_role <> 'admin' then
    raise exception '자기 자신의 관리자 권한은 해제할 수 없습니다.';
  end if;
  update public.profiles
  set role = p_role,
      approval = case when p_role = 'admin' then 'approved' else approval end,
      member_type = case when p_role = 'student' and member_type = 'manager' then 'staff' else member_type end
  where id = p_user_id;
end;
$$;

-- ---------- 함수 실행 권한 ----------
revoke execute on function
  public.require_approved(),
  public.set_member_approval(uuid, boolean)
from public, anon, authenticated;
grant execute on function public.set_member_approval(uuid, boolean) to authenticated;
