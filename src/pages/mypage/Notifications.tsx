import { Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, EmptyState, ErrorText, Spinner, Tabs } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { NOTIFICATION_COLUMNS, emitNotificationsChanged, onNotificationsChanged, type Notification } from '../../lib/notifications'
import { db } from '../../lib/supabase'

const PAGE_SIZE = 30

/** 알림 전체 목록: 안 읽은 알림만 보기, 읽음 처리, 삭제 */
export function Notifications() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const userId = profile?.id
  const [items, setItems] = useState<Notification[] | null>(null)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    let query = db().from('notifications').select(NOTIFICATION_COLUMNS)
    if (filter === 'unread') query = query.eq('is_read', false)
    const { data, error: loadError } = await query.order('created_at', { ascending: false }).limit(limit)
    if (loadError) setError(toKoreanError(loadError))
    setItems((data as Notification[] | null) ?? [])
  }, [filter, limit])

  useEffect(() => {
    void load()
    return onNotificationsChanged(() => void load())
  }, [load])

  // 보고 있는 동안 새로 온 알림도 바로 표시
  useEffect(() => {
    if (!userId) return
    const client = db()
    const channel = client
      .channel(`notifications-page-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  }, [userId, load])

  async function run(action: PromiseLike<{ error: unknown }>) {
    setError('')
    const { error: actionError } = await action
    if (actionError) setError(toKoreanError(actionError))
    emitNotificationsChanged()
  }

  async function openItem(item: Notification) {
    if (!item.is_read) await run(db().from('notifications').update({ is_read: true }).eq('id', item.id))
    if (item.link) navigate(item.link)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={filter}
          onChange={(value) => {
            setFilter(value)
            setLimit(PAGE_SIZE)
          }}
          items={[
            { value: 'all', label: '전체' },
            { value: 'unread', label: '안 읽음' },
          ]}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void run(db().from('notifications').update({ is_read: true }).eq('is_read', false))}
        >
          모두 읽음
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <Card className="overflow-hidden">
        {!items ? (
          <Spinner />
        ) : items.length === 0 ? (
          <EmptyState title={filter === 'unread' ? '안 읽은 알림이 없어요.' : '아직 알림이 없어요.'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-1 pr-3 hover:bg-tile">
                <button type="button" onClick={() => void openItem(item)} className="flex min-w-0 flex-1 gap-3 px-4 py-3.5 text-left md:px-5">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.is_read ? 'bg-transparent' : 'bg-brand-600'}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${item.is_read ? 'font-medium text-slate-500' : 'font-bold'}`}>{item.title}</span>
                    {item.body && <span className="block truncate text-xs text-slate-500">{item.body}</span>}
                    <span className="mt-0.5 block text-[11px] text-slate-400">{timeAgo(item.created_at)}</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="알림 삭제"
                  onClick={() => void run(db().from('notifications').delete().eq('id', item.id))}
                  className="shrink-0 p-2 text-slate-400 hover:text-red-500"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {items && items.length >= limit && (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
            더 보기
          </Button>
        </div>
      )}
    </div>
  )
}
