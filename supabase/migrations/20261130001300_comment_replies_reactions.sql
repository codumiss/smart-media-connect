-- ============================================================
-- 13. 대댓글 · 댓글 좋아요/싫어요
-- ============================================================

-- ---------- 대댓글 (한 단계) ----------
-- 원 댓글을 지우면 답글도 함께 삭제
alter table public.comments
  add column parent_id uuid references public.comments (id) on delete cascade;
create index comments_parent_idx on public.comments (parent_id);
grant insert (parent_id) on public.comments to authenticated;

-- 답글은 같은 글의 댓글에만. 답글에 답글을 달면 같은 원 댓글 아래에 붙임
create or replace function public.comment_check_parent()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_post uuid;
  v_root uuid;
begin
  if new.parent_id is null then
    return new;
  end if;
  select post_id, coalesce(parent_id, id) into v_post, v_root from public.comments where id = new.parent_id;
  if v_post is null or v_post <> new.post_id then
    raise exception '답글을 달 댓글을 찾을 수 없어요.';
  end if;
  new.parent_id := v_root;
  return new;
end;
$$;
create trigger comments_check_parent before insert on public.comments
  for each row execute function public.comment_check_parent();

-- 댓글 알림: 글 작성자 + (답글이면) 원 댓글 작성자. 본인에게는 보내지 않음
create or replace function public.notify_new_comment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_owner  uuid;
  v_title  text;
  v_parent uuid;
  v_writer uuid := (select auth.uid());
begin
  select ca.author_id, p.title into v_owner, v_title
  from public.posts p
  join public.content_authors ca on ca.target_type = 'post' and ca.target_id = p.id
  where p.id = new.post_id;

  if new.parent_id is not null then
    select author_id into v_parent from public.content_authors
    where target_type = 'comment' and target_id = new.parent_id;
    if v_parent is not null and v_parent is distinct from v_writer then
      insert into public.notifications (user_id, type, title, body, link)
      values (v_parent, 'reply', '내 댓글에 답글이 달렸습니다', left(v_title, 40), '/community/' || new.post_id);
    end if;
  end if;

  if v_owner is not null and v_owner is distinct from v_writer and v_owner is distinct from v_parent then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_owner, 'comment', '내 글에 댓글이 달렸습니다', left(v_title, 40), '/community/' || new.post_id);
  end if;
  return new;
end;
$$;

-- ---------- 좋아요(1) / 싫어요(-1) ----------
-- 누가 눌렀는지는 아무도 볼 수 없고 아래 함수로 숫자만 조회
create table public.comment_reactions (
  comment_id  uuid not null references public.comments (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  value       smallint not null check (value in (1, -1)),
  created_at  timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index comment_reactions_user_idx on public.comment_reactions (user_id);
alter table public.comment_reactions enable row level security;
revoke all on public.comment_reactions from anon, authenticated;

create or replace function public.comment_reaction_counts(p_post_id uuid)
returns table (comment_id uuid, likes bigint, dislikes bigint, mine smallint)
language sql stable security definer set search_path = ''
as $$
  select r.comment_id,
    count(*) filter (where r.value = 1),
    count(*) filter (where r.value = -1),
    coalesce(max(r.value) filter (where r.user_id = (select auth.uid())), 0)::smallint
  from public.comment_reactions r
  join public.comments c on c.id = r.comment_id
  where c.post_id = p_post_id and not c.is_hidden
  group by r.comment_id;
$$;

-- p_value: 1 좋아요, -1 싫어요, 0 취소
create or replace function public.set_comment_reaction(p_comment_id uuid, p_value int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;
  if p_value is null or p_value not in (1, 0, -1) then
    raise exception '알 수 없는 값입니다.';
  end if;
  if not exists (select 1 from public.comments where id = p_comment_id and not is_hidden) then
    raise exception '댓글을 찾을 수 없어요.';
  end if;
  if p_value = 0 then
    delete from public.comment_reactions where comment_id = p_comment_id and user_id = v_uid;
  else
    insert into public.comment_reactions (comment_id, user_id, value) values (p_comment_id, v_uid, p_value)
    on conflict (comment_id, user_id) do update set value = excluded.value;
  end if;
end;
$$;

-- ---------- 함수 실행 권한 ----------
revoke execute on function
  public.comment_check_parent(),
  public.comment_reaction_counts(uuid),
  public.set_comment_reaction(uuid, int)
from public, anon, authenticated;
grant execute on function
  public.comment_reaction_counts(uuid),
  public.set_comment_reaction(uuid, int)
to authenticated;
