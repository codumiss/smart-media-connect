import { MessageCircle, Plus, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar, Button, Card, EmptyState, ErrorText, PageHeader, Spinner, Tabs } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { db } from '../../lib/supabase'
import { Friends } from '../mypage/Friends'
import { FriendPicker } from './FriendPicker'

type Chat = {
  id: string
  kind: 'direct' | 'group'
  name: string | null
  last_message: string | null
  last_message_at: string
  unread_count: number
  others: { id: string; name: string }[]
}

/** 채팅: 친구와 1:1·그룹 대화 (학과 전체 소통방은 정보방에 있음) */
export default function ChatPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'friends' ? 'friends' : 'chats'
  const [chats, setChats] = useState<Chat[] | null>(null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const userId = profile?.id

  const load = useCallback(async () => {
    const { data, error: loadError } = await db().rpc('my_chats')
    setError(loadError ? toKoreanError(loadError) : '')
    setChats((data as Chat[] | null) ?? [])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // 새 메시지가 오면 목록(마지막 메시지·안 읽은 수)을 다시 불러옴. 연달아 오면 한 번만
  useEffect(() => {
    if (!userId) return
    const client = db()
    let timer: ReturnType<typeof setTimeout> | undefined
    const channel = client
      .channel(`chat-list-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => void load(), 400)
      })
      .subscribe()
    return () => {
      clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [userId, load])

  async function start(userIds: string[], groupName: string) {
    const { data, error: startError } =
      userIds.length === 1
        ? await db().rpc('start_direct_chat', { p_user_id: userIds[0] })
        : await db().rpc('create_group_chat', { p_name: groupName, p_user_ids: userIds })
    if (startError) return toKoreanError(startError)
    navigate(`/chat/${data as string}`)
    return ''
  }

  const unreadTotal = (chats ?? []).reduce((sum, c) => sum + c.unread_count, 0)

  return (
    <section>
      <PageHeader
        title="채팅"
        description="친구와 1:1 또는 그룹으로 대화해요"
        icon={MessageCircle}
        action={
          <Button onClick={() => setPicking(true)}>
            <Plus className="size-4" />
            새 채팅
          </Button>
        }
      />
      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={(value) => setParams(value === 'friends' ? { tab: 'friends' } : {}, { replace: true })}
          items={[
            { value: 'chats', label: unreadTotal > 0 ? `채팅 ${unreadTotal}` : '채팅' },
            { value: 'friends', label: '친구' },
          ]}
        />
      </div>

      <div className="mt-4">
        {tab === 'friends' ? (
          <Friends />
        ) : (
          <>
            <ErrorText>{error}</ErrorText>
            <Card className="overflow-hidden">
              {!chats ? (
                <Spinner />
              ) : chats.length === 0 ? (
                <EmptyState title="아직 채팅이 없어요. '새 채팅'을 눌러 친구와 대화를 시작해 보세요." />
              ) : (
                <ul className="divide-y divide-black/5">
                  {chats.map((c) => {
                    const names = c.others.map((o) => o.name).join(', ')
                    const title = c.name ?? (names || '대화 상대 없음')
                    return (
                      <li key={c.id}>
                        <Link to={`/chat/${c.id}`} className="flex items-center gap-3 px-4 py-4 hover:bg-tile md:px-5">
                          {c.kind === 'group' ? (
                            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
                              <Users className="size-4" />
                            </span>
                          ) : (
                            <Avatar name={title} />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[15px] font-bold">{title}</span>
                              {c.kind === 'group' && <span className="num shrink-0 text-xs text-sub">{c.others.length + 1}</span>}
                            </span>
                            <span className="block truncate text-sm text-sub">{c.last_message ?? '아직 메시지가 없어요.'}</span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            <span className="text-xs text-sub">{timeAgo(c.last_message_at)}</span>
                            {c.unread_count > 0 && (
                              <span className="num min-w-5 rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[11px] font-bold text-white">
                                {c.unread_count > 99 ? '99+' : c.unread_count}
                              </span>
                            )}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>

      {picking && <FriendPicker mode="new" onClose={() => setPicking(false)} onSubmit={start} />}
    </section>
  )
}
