import { Search } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ProfileModal } from '../../components/ProfileModal'
import { Avatar, Button, Card, EmptyState, ErrorText, Spinner, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { acceptFriendRequest, removeFriendship, type Friendship, type PublicProfile } from '../../lib/friends'
import { db } from '../../lib/supabase'

type Row = Friendship & { requester: PublicProfile | null; addressee: PublicProfile | null }

/** 친구 관리: 아이디로 찾기, 받은·보낸 신청, 친구 목록 */
export function Friends() {
  const { profile } = useAuth()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [keyword, setKeyword] = useState('')
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error: loadError } = await db()
      .from('friendships')
      .select(
        'id, requester_id, addressee_id, status, requester:profiles!friendships_requester_id_fkey(id, name, nickname, grade, member_type, handle), addressee:profiles!friendships_addressee_id_fkey(id, name, nickname, grade, member_type, handle)',
      )
      .order('created_at', { ascending: false })
    if (loadError) setError(toKoreanError(loadError))
    setRows((data as unknown as Row[] | null) ?? [])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function search(event: FormEvent) {
    event.preventDefault()
    const handle = keyword.trim().replace(/^@/, '').toLowerCase()
    if (!handle) return
    setError('')
    const { data, error: searchError } = await db().from('profiles').select('id').eq('handle', handle).maybeSingle()
    if (searchError) setError(toKoreanError(searchError))
    else if (!data) setError('그 아이디를 쓰는 회원이 없어요.')
    else setOpenId((data as { id: string }).id)
  }

  async function run(action: PromiseLike<{ error: unknown }>) {
    setError('')
    const { error: actionError } = await action
    if (actionError) setError(toKoreanError(actionError))
    await load()
  }

  if (!rows) return <Spinner />

  const other = (r: Row) => (r.requester_id === profile?.id ? r.addressee : r.requester)
  const received = rows.filter((r) => r.status === 'pending' && r.addressee_id === profile?.id)
  const sent = rows.filter((r) => r.status === 'pending' && r.requester_id === profile?.id)
  const friends = rows.filter((r) => r.status === 'accepted')

  const list = (items: Row[], actions: (r: Row) => ReactNode) => (
    <ul className="divide-y divide-slate-100">
      {items.map((r) => {
        const user = other(r)
        return (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3.5 md:px-5">
            <button
              type="button"
              disabled={!user}
              onClick={() => user && setOpenId(user.id)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <Avatar name={user?.name ?? '?'} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{user?.name ?? '알 수 없음'}</span>
                <span className="block truncate text-xs text-slate-500">{user && `${user.nickname} · 아이디 ${user.handle}`}</span>
              </span>
            </button>
            {actions(r)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <form onSubmit={search} className="flex gap-2">
          <input
            className={inputClass}
            aria-label="친구 아이디"
            placeholder="친구 아이디로 찾기"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Button type="submit" className="shrink-0" disabled={!keyword.trim()}>
            <Search className="size-4" />
            찾기
          </Button>
        </form>
      </Card>
      <ErrorText>{error}</ErrorText>

      {received.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-4 text-sm font-bold md:px-5">받은 신청 {received.length}</h2>
          {list(received, (r) => (
            <>
              <Button size="sm" onClick={() => void run(acceptFriendRequest(r.id))}>
                수락
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void run(removeFriendship(r.id))}>
                거절
              </Button>
            </>
          ))}
        </Card>
      )}

      {sent.length > 0 && (
        <Card className="overflow-hidden">
          <h2 className="px-4 pt-4 text-sm font-bold md:px-5">보낸 신청 {sent.length}</h2>
          {list(sent, (r) => (
            <Button size="sm" variant="secondary" onClick={() => void run(removeFriendship(r.id))}>
              취소
            </Button>
          ))}
        </Card>
      )}

      <Card className="overflow-hidden">
        <h2 className="px-4 pt-4 text-sm font-bold md:px-5">친구 {friends.length}</h2>
        {friends.length === 0 ? (
          <EmptyState size="sm" title="아직 친구가 없어요. 아이디로 찾거나 소통방에서 프로필을 눌러 신청해 보세요." />
        ) : (
          list(friends, (r) => (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (window.confirm(`${other(r)?.name ?? '이 회원'}님을 친구에서 삭제할까요?`)) void run(removeFriendship(r.id))
              }}
            >
              친구 삭제
            </Button>
          ))
        )}
      </Card>

      {openId && <ProfileModal userId={openId} onClose={() => setOpenId(null)} onChange={() => void load()} />}
    </div>
  )
}
