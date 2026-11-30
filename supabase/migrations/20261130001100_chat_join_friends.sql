-- ============================================================
-- 11. 소통방 참여(비밀번호·인원수) · 회원 아이디 · 친구 · 닉네임 중복 차단
-- ============================================================

-- ---------- 소통방 비밀번호 ----------
alter table public.chat_rooms add column has_password boolean not null default false;

-- 비밀번호(암호화된 값)와 틀린 횟수: 아무도 직접 읽을 수 없고 아래 함수만 사용
create table public.chat_room_passwords (
  room_id  uuid primary key references public.chat_rooms (id) on delete cascade,
  hash     text not null
);
alter table public.chat_room_passwords enable row level security;

create table public.chat_join_attempts (
  room_id    uuid not null references public.chat_rooms (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  fails      int not null default 0,
  last_at    timestamptz not null default now(),
  primary key (room_id, user_id)
);
alter table public.chat_join_attempts enable row level security;

revoke all on public.chat_room_passwords, public.chat_join_attempts from anon, authenticated;

-- 방 만들기 (비밀번호가 없으면 누구나 참여 가능) → 방 id
create or replace function public.create_chat_room(
  p_name text, p_description text, p_anonymous boolean, p_password text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_room uuid;
  v_pw   text := nullif(p_password, '');
begin
  if (select auth.uid()) is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if nullif(trim(p_name), '') is null then
    raise exception '방 이름을 입력해 주세요.';
  end if;
  if v_pw is not null and char_length(v_pw) not between 4 and 20 then
    raise exception '비밀번호는 4~20자로 입력해 주세요.';
  end if;

  insert into public.chat_rooms (kind, name, description, is_anonymous, has_password)
  values ('open', trim(p_name), nullif(trim(p_description), ''), coalesce(p_anonymous, false), v_pw is not null)
  returning id into v_room;

  if v_pw is not null then
    insert into public.chat_room_passwords (room_id, hash)
    values (v_room, extensions.crypt(v_pw, extensions.gen_salt('bf')));
  end if;
  return v_room;
end;
$$;

-- 방 참여 → 성공하면 true, 비밀번호가 틀리면 false (5번 틀리면 5분 동안 막음)
create or replace function public.join_chat_room(p_room_id uuid, p_password text default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_locked boolean;
  v_hash   text;
  v_try    public.chat_join_attempts%rowtype;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  select has_password into v_locked from public.chat_rooms where id = p_room_id and kind = 'open';
  if v_locked is null then
    raise exception '없는 방입니다.';
  end if;
  if exists (select 1 from public.chat_members where room_id = p_room_id and user_id = v_uid) then
    return true;
  end if;

  if v_locked then
    -- 동시에 여러 번 시도해도 횟수가 정확하도록 행을 먼저 만들고 잠금
    insert into public.chat_join_attempts (room_id, user_id) values (p_room_id, v_uid) on conflict do nothing;
    select * into v_try from public.chat_join_attempts
    where room_id = p_room_id and user_id = v_uid for update;
    if v_try.fails >= 5 then
      if v_try.last_at > now() - interval '5 minutes' then
        raise exception '비밀번호를 여러 번 틀렸어요. 5분 뒤에 다시 시도해 주세요.';
      end if;
      update public.chat_join_attempts set fails = 0 where room_id = p_room_id and user_id = v_uid;
    end if;

    select hash into v_hash from public.chat_room_passwords where room_id = p_room_id;
    if v_hash is null or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
      update public.chat_join_attempts set fails = fails + 1, last_at = now()
      where room_id = p_room_id and user_id = v_uid;
      return false;
    end if;
    delete from public.chat_join_attempts where room_id = p_room_id and user_id = v_uid;
  end if;

  insert into public.chat_members (room_id, user_id) values (p_room_id, v_uid) on conflict do nothing;
  return true;
end;
$$;

-- 공개 소통방의 참여 인원 (누구인지는 알 수 없고 숫자만)
create or replace function public.chat_member_counts()
returns table (room_id uuid, member_count bigint)
language sql stable security definer set search_path = ''
as $$
  select r.id, count(m.user_id)
  from public.chat_rooms r
  left join public.chat_members m on m.room_id = r.id
  where r.kind = 'open'
  group by r.id;
$$;

-- 비밀번호 방은 함수를 거치지 않고 직접 참여할 수 없음
drop policy "chat_members: 공개방 참여" on public.chat_members;
create policy "chat_members: 비밀번호 없는 공개방 참여"
  on public.chat_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.chat_rooms r where r.id = room_id and r.kind = 'open' and not r.has_password
    )
  );

-- 익명방에서는 참여자 목록(누가 들어와 있는지)을 다른 학생이 볼 수 없게 함
create or replace function public.is_anonymous_chat(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select is_anonymous from public.chat_rooms where id = p_room_id), true);
$$;

drop policy "chat_members: 같은 방 참여자 조회" on public.chat_members;
create policy "chat_members: 본인·같은 실명방 참여자 조회"
  on public.chat_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or (public.is_chat_member(room_id) and not public.is_anonymous_chat(room_id))
    or public.is_admin()
  );

-- ---------- 회원 고유 아이디 ----------
-- 가입하면 자동으로 만들어지고 마이페이지에서 바꿀 수 있음
alter table public.profiles
  add column handle text not null unique
    default ('sm_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    check (handle ~ '^[a-z0-9_]{4,20}$');
grant update (handle) on public.profiles to authenticated;

-- ---------- 친구 ----------
create table public.friendships (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references public.profiles (id) on delete cascade,
  addressee_id  uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at    timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
-- 두 사람 사이에는 한 건만
create unique index friendships_pair_idx on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_addressee_idx on public.friendships (addressee_id);
alter table public.friendships enable row level security;

create policy "friendships: 본인 관련 조회" on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
-- 신청 취소 / 거절 / 친구 끊기
create policy "friendships: 본인 관련 삭제" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
grant select, delete on public.friendships to authenticated;

-- 친구 신청 수락 (받은 사람만)
create or replace function public.accept_friend_request(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_requester uuid;
  v_name      text;
begin
  update public.friendships set status = 'accepted'
  where id = p_id and addressee_id = v_uid and status = 'pending'
  returning requester_id into v_requester;
  if v_requester is null then
    raise exception '이미 처리됐거나 없는 친구 신청이에요.';
  end if;
  select name into v_name from public.profiles where id = v_uid;
  insert into public.notifications (user_id, type, title, body, link)
  values (v_requester, 'friend_accept', '친구가 되었습니다', v_name || '님이 친구 신청을 수락했습니다.', '/mypage?tab=friends');
end;
$$;

-- 친구 신청. 상대가 이미 나에게 신청했으면 바로 친구가 됨
create or replace function public.send_friend_request(p_user_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_row  public.friendships%rowtype;
  v_name text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_user_id = v_uid then
    raise exception '자기 자신에게는 친구 신청을 할 수 없어요.';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception '없는 사용자입니다.';
  end if;

  select * into v_row from public.friendships
  where least(requester_id, addressee_id) = least(v_uid, p_user_id)
    and greatest(requester_id, addressee_id) = greatest(v_uid, p_user_id);
  if v_row.id is not null then
    if v_row.status = 'accepted' then
      raise exception '이미 친구예요.';
    end if;
    if v_row.requester_id = v_uid then
      raise exception '이미 친구 신청을 보냈어요.';
    end if;
    perform public.accept_friend_request(v_row.id);
    return;
  end if;

  insert into public.friendships (requester_id, addressee_id) values (v_uid, p_user_id);
  select name into v_name from public.profiles where id = v_uid;
  -- 취소 후 다시 신청해도 읽지 않은 신청 알림이 쌓이지 않게 함
  delete from public.notifications
  where user_id = p_user_id and type = 'friend_request' and not is_read
    and body = v_name || '님이 친구 신청을 보냈습니다.';
  insert into public.notifications (user_id, type, title, body, link)
  values (p_user_id, 'friend_request', '새 친구 신청', v_name || '님이 친구 신청을 보냈습니다.', '/mypage?tab=friends');
end;
$$;

-- ---------- 가입 시 닉네임 중복 차단 ----------
-- 이전에는 중복이면 뒤에 글자를 붙여 가입시켰지만, 이제 가입 자체를 막음
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  meta      jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name    text  := nullif(trim(meta ->> 'name'), '');
  v_nick    text  := nullif(trim(meta ->> 'nickname'), '');
  v_grade   smallint;
  v_student text  := nullif(trim(meta ->> 'student_id'), '');
begin
  if (meta ->> 'grade') ~ '^[1-4]$' then
    v_grade := (meta ->> 'grade')::smallint;
  end if;

  v_name := coalesce(v_name, split_part(new.email, '@', 1));
  v_nick := coalesce(v_nick, 'user_' || substr(new.id::text, 1, 8));
  if exists (select 1 from public.profiles where nickname = v_nick) then
    raise exception '이미 사용 중인 닉네임이에요.';
  end if;

  if v_student is not null and v_student !~ '^[0-9]{6,12}$' then
    v_student := null;
  end if;

  insert into public.profiles (id, name, nickname, grade)
  values (new.id, left(v_name, 30), v_nick, v_grade);

  insert into public.profile_private (id, student_id, email)
  values (new.id, v_student, new.email);

  return new;
end;
$$;

-- ---------- 함수 실행 권한 ----------
revoke execute on function
  public.create_chat_room(text, text, boolean, text),
  public.join_chat_room(uuid, text),
  public.chat_member_counts(),
  public.is_anonymous_chat(uuid),
  public.accept_friend_request(uuid),
  public.send_friend_request(uuid)
from public, anon;
grant execute on function
  public.create_chat_room(text, text, boolean, text),
  public.join_chat_room(uuid, text),
  public.chat_member_counts(),
  public.is_anonymous_chat(uuid),
  public.accept_friend_request(uuid),
  public.send_friend_request(uuid)
to authenticated;
