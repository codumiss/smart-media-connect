import { CornerDownRight, MessageCircle, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ReportButton } from '../../components/ReportButton'
import { Avatar, Button, ErrorText } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { db } from '../../lib/supabase'

type Comment = {
  id: string
  parent_id: string | null
  body: string
  is_anonymous: boolean
  is_hidden: boolean
  created_at: string
  author: { nickname: string } | null
}

type Reaction = { likes: number; dislikes: number; mine: number }

const NO_REACTION: Reaction = { likes: 0, dislikes: 0, mine: 0 }

/** 댓글·답글(한 단계)·좋아요/싫어요 */
export function Comments({ postId }: { postId: string }) {
  const { isAdmin, canWrite, profile } = useAuth()
  const [comments, setComments] = useState<Comment[]>([])
  const [reactions, setReactions] = useState<Record<string, Reaction>>({})
  const [mine, setMine] = useState<Set<string>>(new Set())
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [error, setError] = useState('')

  const loadReactions = useCallback(async () => {
    const { data } = await db().rpc('comment_reaction_counts', { p_post_id: postId })
    const rows = (data as ({ comment_id: string } & Reaction)[] | null) ?? []
    setReactions(Object.fromEntries(rows.map((r) => [r.comment_id, r])))
  }, [postId])

  const load = useCallback(async () => {
    const client = db()
    const [{ data, error: loadError }] = await Promise.all([
      client
        .from('comments')
        .select('id, parent_id, body, is_anonymous, is_hidden, created_at, author:profiles!comments_author_id_fkey(nickname)')
        .eq('post_id', postId)
        .order('created_at'),
      loadReactions(),
    ])
    if (loadError) setError(toKoreanError(loadError))
    const list = (data as unknown as Comment[] | null) ?? []
    setComments(list)
    // 내가 쓴 댓글 (익명 포함) — 실제 작성자 기록은 본인 것만 조회됨
    if (list.length > 0) {
      const { data: own } = await client
        .from('content_authors')
        .select('target_id')
        .eq('target_type', 'comment')
        .eq('author_id', profile?.id ?? '')
        .in(
          'target_id',
          list.map((c) => c.id),
        )
      setMine(new Set(((own as { target_id: string }[] | null) ?? []).map((r) => r.target_id)))
    }
  }, [postId, profile?.id, loadReactions])

  useEffect(() => {
    void load()
  }, [load])

  /** 성공하면 true */
  async function add(body: string, anonymous: boolean, parentId: string | null) {
    setError('')
    const { error: insertError } = await db()
      .from('comments')
      .insert({ post_id: postId, body, is_anonymous: anonymous, parent_id: parentId })
    if (insertError) {
      setError(toKoreanError(insertError))
      return false
    }
    setReplyTo(null)
    await load()
    return true
  }

  async function remove(id: string, replyCount: number) {
    const message = replyCount > 0 ? `댓글을 삭제할까요? 답글 ${replyCount}개도 함께 삭제돼요.` : '댓글을 삭제할까요?'
    if (!window.confirm(message)) return
    const { error: deleteError } = await db().from('comments').delete().eq('id', id)
    if (deleteError) {
      setError(toKoreanError(deleteError))
      return
    }
    await load()
  }

  async function react(id: string, value: 1 | -1) {
    const current = reactions[id] ?? NO_REACTION
    const next = current.mine === value ? 0 : value
    // 화면 먼저 바꾸고 저장 (실패하면 다시 불러옴)
    setReactions((prev) => ({
      ...prev,
      [id]: {
        likes: current.likes + (next === 1 ? 1 : 0) - (current.mine === 1 ? 1 : 0),
        dislikes: current.dislikes + (next === -1 ? 1 : 0) - (current.mine === -1 ? 1 : 0),
        mine: next,
      },
    }))
    const { error: reactError } = await db().rpc('set_comment_reaction', { p_comment_id: id, p_value: next })
    if (reactError) {
      setError(toKoreanError(reactError))
      await loadReactions()
    }
  }

  const ids = new Set(comments.map((c) => c.id))
  const replies = new Map<string, Comment[]>()
  for (const c of comments) if (c.parent_id) replies.set(c.parent_id, [...(replies.get(c.parent_id) ?? []), c])
  // 가려져서 볼 수 없는 댓글의 답글도 빠지지 않게, 원 댓글 자리를 함께 표시
  const roots: { id: string; comment: Comment | null }[] = []
  for (const c of comments) {
    if (!c.parent_id) roots.push({ id: c.id, comment: c })
    else if (!ids.has(c.parent_id) && !roots.some((r) => r.id === c.parent_id)) roots.push({ id: c.parent_id, comment: null })
  }

  function renderComment(c: Comment, isReply: boolean) {
    const name = c.is_anonymous ? '익명' : (c.author?.nickname ?? '탈퇴한 회원')
    const isMine = mine.has(c.id)
    const reaction = reactions[c.id] ?? NO_REACTION
    const reactionClass = (on: boolean, color: string) =>
      `num inline-flex items-center gap-1 rounded-full px-2 py-1 transition active:scale-90 ${on ? color : 'text-slate-500 hover:bg-tile'}`
    return (
      <div className="flex gap-3">
        {isReply && <CornerDownRight className="mt-1 size-4 shrink-0 text-slate-400" />}
        <Avatar name={name} size="sm" muted={c.is_anonymous} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 text-xs">
            <span className="font-semibold text-slate-700">
              {name}
              {isMine && <span className="ml-1 font-normal text-brand-600">(나)</span>}
            </span>
            <span className="text-slate-400">{timeAgo(c.created_at)}</span>
            {c.is_hidden && <span className="text-red-500">가려진 댓글</span>}
          </div>
          <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">{c.body}</p>
          <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-1 text-xs">
            {!c.is_hidden && (
              <>
                <button
                  type="button"
                  aria-label={`좋아요 ${reaction.likes}`}
                  aria-pressed={reaction.mine === 1}
                  onClick={() => void react(c.id, 1)}
                  className={reactionClass(reaction.mine === 1, 'bg-brand-50 font-bold text-brand-700')}
                >
                  <ThumbsUp className="size-3.5" />
                  {reaction.likes}
                </button>
                <button
                  type="button"
                  aria-label={`싫어요 ${reaction.dislikes}`}
                  aria-pressed={reaction.mine === -1}
                  onClick={() => void react(c.id, -1)}
                  className={reactionClass(reaction.mine === -1, 'bg-red-50 font-bold text-red-600')}
                >
                  <ThumbsDown className="size-3.5" />
                  {reaction.dislikes}
                </button>
                {!isReply && canWrite && (
                  <button
                    type="button"
                    onClick={() => setReplyTo((v) => (v === c.id ? null : c.id))}
                    className="rounded-full px-2 py-1 font-semibold text-slate-500 hover:bg-tile"
                  >
                    {replyTo === c.id ? '답글 취소' : '답글'}
                  </button>
                )}
              </>
            )}
            <span className="ml-auto flex items-center gap-2">
              {!isMine && <ReportButton targetType="comment" targetId={c.id} />}
              {(isMine || isAdmin) && (
                <button
                  type="button"
                  onClick={() => void remove(c.id, replies.get(c.id)?.length ?? 0)}
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-red-500"
                >
                  <Trash2 className="size-3.5" />
                  삭제
                </button>
              )}
            </span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <h2 className="flex items-center gap-1.5 font-bold text-brand-700">
        <MessageCircle className="size-4" />
        댓글 <span className="num">{comments.length}</span>
      </h2>

      <ul className="mt-3 space-y-2">
        {roots.map(({ id, comment }) => (
          <li key={id} className="animate-rise rounded-2xl bg-white p-3.5">
            {comment ? renderComment(comment, false) : <p className="text-sm text-slate-400">가려진 댓글이에요.</p>}
            {(replies.get(id) ?? []).length > 0 && (
              <ul className="mt-3 space-y-2 md:pl-6">
                {(replies.get(id) ?? []).map((r) => (
                  <li key={r.id} className="rounded-xl bg-tile p-3">
                    {renderComment(r, true)}
                  </li>
                ))}
              </ul>
            )}
            {replyTo === id && (
              <div className="mt-3 md:pl-6">
                <CommentForm placeholder="답글을 남겨 보세요" onSubmit={(body, anonymous) => add(body, anonymous, id)} />
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-4">
        {canWrite ? (
          <CommentForm placeholder="댓글을 남겨 보세요" onSubmit={(body, anonymous) => add(body, anonymous, null)} />
        ) : (
          <p className="rounded-2xl bg-white p-4 text-center text-sm text-sub">관리자 승인 후 댓글을 쓸 수 있어요.</p>
        )}
      </div>
      <div className="mt-2">
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  )
}

function CommentForm({
  placeholder,
  onSubmit,
}: {
  placeholder: string
  onSubmit: (body: string, anonymous: boolean) => Promise<boolean>
}) {
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!body.trim()) return
    setSubmitting(true)
    const ok = await onSubmit(body.trim(), anonymous)
    setSubmitting(false)
    if (ok) setBody('')
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-brand-200 bg-white p-3">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={1000}
        rows={2}
        placeholder={placeholder}
        className="w-full resize-none text-base outline-none md:text-sm"
      />
      <div className="mt-2 flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(e) => setAnonymous(e.target.checked)}
            className="size-3.5 accent-brand-600"
          />
          익명
        </label>
        <Button type="submit" size="sm" disabled={submitting || !body.trim()}>
          등록
        </Button>
      </div>
    </form>
  )
}
