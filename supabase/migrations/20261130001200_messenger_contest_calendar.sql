-- ============================================================
-- 12. 채팅(친구 1:1·그룹) · 공모전 캘린더 추가
-- ============================================================

-- ---------- 그룹 채팅 ----------
-- kind: open(정보방의 소통방) / team(팀룸 전용) / direct(1:1) / group(친구 그룹)
alter table public.chat_rooms drop constraint chat_rooms_kind_check;
alter table public.chat_rooms add constraint chat_rooms_kind_check
  check (kind in ('open', 'team', 'direct', 'group'));

-- 어디까지 읽었는지 (안 읽은 메시지 수 계산용)
alter table public.chat_members add column last_read_at timestamptz not null default now();

create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and least(requester_id, addressee_id) = least(p_a, p_b)
      and greatest(requester_id, addressee_id) = greatest(p_a, p_b)
  );
$$;

-- 내부용: 친구인지 확인하고 방에 넣은 뒤 알림
create or replace function public.add_group_members(p_room_id uuid, p_user_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_name text;
  v_id   uuid;
begin
  select name into v_name from public.profiles where id = v_uid;
  for v_id in select distinct unnest(p_user_ids) loop
    if not public.are_friends(v_uid, v_id) then
      raise exception '친구만 초대할 수 있어요.';
    end if;
    insert into public.chat_members (room_id, user_id) values (p_room_id, v_id) on conflict do nothing;
    if found then
      insert into public.notifications (user_id, type, title, body, link)
      values (v_id, 'group_invite', '그룹 채팅에 초대되었습니다', v_name || '님이 그룹 채팅에 초대했습니다.', '/chat/' || p_room_id);
    end if;
  end loop;
end;
$$;

-- 그룹 채팅 만들기 (나를 제외하고 친구 2명 이상) → 방 id
create or replace function public.create_group_chat(p_name text, p_user_ids uuid[])
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_room uuid;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if (select count(distinct x) from unnest(p_user_ids) x) not between 2 and 49 then
    raise exception '그룹 채팅은 친구 2~49명을 골라 주세요.';
  end if;
  insert into public.chat_rooms (kind, name, created_by)
  values ('group', nullif(trim(p_name), ''), v_uid)
  returning id into v_room;
  insert into public.chat_members (room_id, user_id) values (v_room, v_uid);
  perform public.add_group_members(v_room, p_user_ids);
  return v_room;
end;
$$;

-- 그룹에 친구 더 초대
create or replace function public.invite_to_group(p_room_id uuid, p_user_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.chat_rooms where id = p_room_id and kind = 'group')
     or not public.is_chat_member(p_room_id) then
    raise exception '참여 중인 그룹 채팅이 아니에요.';
  end if;
  if (select count(*) from public.chat_members where room_id = p_room_id) + coalesce(cardinality(p_user_ids), 0) > 50 then
    raise exception '그룹 채팅은 50명까지 참여할 수 있어요.';
  end if;
  perform public.add_group_members(p_room_id, p_user_ids);
end;
$$;

-- 내 채팅 목록: 1:1·그룹의 마지막 메시지, 안 읽은 수, 상대 이름
create or replace function public.my_chats()
returns table (
  id uuid, kind text, name text, last_message text, last_message_at timestamptz,
  unread_count bigint, others jsonb
)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.kind, r.name, lm.body, coalesce(lm.created_at, r.created_at),
    (select count(*) from public.messages m
     where m.room_id = r.id and not m.is_hidden and m.created_at > me.last_read_at
       and m.author_id is distinct from me.user_id),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name)
      from public.chat_members cm join public.profiles p on p.id = cm.user_id
      where cm.room_id = r.id and cm.user_id <> me.user_id
    ), '[]'::jsonb)
  from public.chat_members me
  join public.chat_rooms r on r.id = me.room_id and r.kind in ('direct', 'group')
  left join lateral (
    select m.body, m.created_at from public.messages m
    where m.room_id = r.id and not m.is_hidden
    order by m.created_at desc limit 1
  ) lm on true
  where me.user_id = (select auth.uid())
  order by 5 desc;
$$;

create or replace function public.mark_chat_read(p_room_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.chat_members set last_read_at = now()
  where room_id = p_room_id and user_id = (select auth.uid());
$$;

-- ---------- 공모전 → 내 캘린더 ----------
alter table public.my_schedules
  add column contest_id uuid references public.contests (id) on delete set null,
  add constraint my_schedules_contest_key unique (user_id, contest_id);
create index my_schedules_contest_idx on public.my_schedules (contest_id);
grant insert (contest_id) on public.my_schedules to authenticated;

-- 관리자가 마감일을 바꾸면 캘린더에 추가해 둔 날짜도 같이 변경
create or replace function public.sync_contest_schedules()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.my_schedules set starts_on = new.ends_on, ends_on = null where contest_id = new.id;
  return new;
end;
$$;
create trigger contests_sync_schedules after update of ends_on on public.contests
  for each row when (old.ends_on is distinct from new.ends_on)
  execute function public.sync_contest_schedules();

-- ---------- 함수 실행 권한 ----------
revoke execute on function
  public.are_friends(uuid, uuid),
  public.add_group_members(uuid, uuid[]),
  public.sync_contest_schedules(),
  public.create_group_chat(text, uuid[]),
  public.invite_to_group(uuid, uuid[]),
  public.my_chats(),
  public.mark_chat_read(uuid)
from public, anon, authenticated;
grant execute on function
  public.create_group_chat(text, uuid[]),
  public.invite_to_group(uuid, uuid[]),
  public.my_chats(),
  public.mark_chat_read(uuid)
to authenticated;
