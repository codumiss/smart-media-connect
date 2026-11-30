import { ChevronRight, Lock, MessagesSquare, Plus, Users, VenetianMask } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Card, EmptyState, ErrorText, Field, Modal, Spinner, Tabs, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { db } from '../../lib/supabase'
import { JoinRoomForm, joinRoom } from './JoinRoomForm'

type OpenRoom = {
  id: string
  name: string
  description: string | null
  is_anonymous: boolean
  has_password: boolean
  last_message_at: string | null
}

type Filter = 'all' | 'joined' | 'named' | 'anon'

/** 처음에 보여줄 방 개수 (아래 자유 글이 너무 밀리지 않게) */
const PREVIEW = 3

/** 정보방 '자유'의 소통방: 전체 방 둘러보기와 내가 참여한 방. 방은 '참여'를 눌러야 들어갈 수 있음 */
export function OpenRooms() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [joining, setJoining] = useState<OpenRoom | null>(null)
  const [joinBusy, setJoinBusy] = useState(false)
  const [error, setError] = useState('')
  const [openRooms, setOpenRooms] = useState<OpenRoom[]>([])
  const [joined, setJoined] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!profile) return
    const client = db()
    const [openRes, joinedRes, countRes] = await Promise.all([
      client
        .from('chat_rooms')
        .select('id, name, description, is_anonymous, has_password, last_message_at')
        .eq('kind', 'open')
        .order('last_message_at', { ascending: false, nullsFirst: false }),
      client.from('chat_members').select('room_id').eq('user_id', profile.id),
      client.rpc('chat_member_counts'),
    ])
    if (openRes.error) setError(toKoreanError(openRes.error))
    const countRows = (countRes.data as { room_id: string; member_count: number }[] | null) ?? []
    setCounts(Object.fromEntries(countRows.map((c) => [c.room_id, c.member_count])))
    setOpenRooms((openRes.data as OpenRoom[] | null) ?? [])
    setJoined(new Set(((joinedRes.data as { room_id: string }[] | null) ?? []).map((r) => r.room_id)))
    setLoading(false)
  }, [profile])

  useEffect(() => {
    void load()
  }, [load])

  // 비밀번호가 있으면 입력 창을 열고, 없으면 바로 참여
  async function join(room: OpenRoom) {
    if (room.has_password) {
      setJoining(room)
      return
    }
    setJoinBusy(true)
    const message = await joinRoom(room.id)
    setJoinBusy(false)
    setError(message)
    if (!message) navigate(`/community/rooms/${room.id}`)
  }

  const joinedOpen = openRooms.filter((r) => joined.has(r.id))

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-[-0.02em]">소통방</h2>
        <Button size="sm" className="shrink-0" onClick={() => setCreating(true)}>
          <Plus className="size-3.5" />
          방 만들기
        </Button>
      </div>
      <div className="mt-3">
        <Tabs
          size="sm"
          title="소통방 선택"
          value={filter}
          onChange={(value) => {
            setFilter(value)
            setShowAll(false)
          }}
          items={[
            { value: 'all', label: '전체 방' },
            { value: 'joined', label: `내가 참여한 방 ${joinedOpen.length}` },
            { value: 'named', label: '실명방' },
            { value: 'anon', label: '익명방' },
          ]}
        />
      </div>

      <div className="mt-3">
        <ErrorText>{error}</ErrorText>
      </div>

      <Card className="mt-3 overflow-hidden">
        {loading ? (
          <Spinner />
        ) : (
          (() => {
            const matched =
              filter === 'joined'
                ? joinedOpen
                : openRooms.filter((r) => filter === 'all' || (filter === 'anon') === r.is_anonymous)
            const shownOpen = showAll ? matched : matched.slice(0, PREVIEW)
            if (shownOpen.length === 0) {
              return (
                <EmptyState
                  title={
                    filter === 'joined'
                      ? '참여한 방이 없어요. 전체에서 방을 둘러보고 참여해 보세요.'
                      : '아직 방이 없어요. 첫 방을 만들어 보세요.'
                  }
                />
              )
            }
            return (
              <>
              <ul className="divide-y divide-black/5">
                {shownOpen.map((room, i) => (
                  <li
                    key={room.id}
                    className={`flex animate-rise items-center ${room.is_anonymous ? 'bg-slate-900/[0.03] hover:bg-slate-900/[0.06]' : 'hover:bg-tile'}`}
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <Link
                      to={`/community/rooms/${room.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3 px-4 py-4 md:px-5"
                    >
                      <span
                        className={[
                          'grid size-11 shrink-0 place-items-center rounded-2xl md:size-12',
                          room.is_anonymous ? 'bg-ink text-white' : 'bg-brand-50 text-brand-600',
                        ].join(' ')}
                      >
                        {room.is_anonymous ? <VenetianMask className="size-6" /> : <MessagesSquare className="size-6" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[15px] font-bold">
                          <span className="max-w-full truncate">{room.name}</span>
                          {room.is_anonymous ? (
                            <span className="shrink-0 rounded-full bg-star px-2 py-0.5 text-[11px] font-bold text-ink">익명</span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-sub">실명</span>
                          )}
                          {room.has_password && <Lock aria-label="비밀방" className="size-3.5 shrink-0 text-sub" />}
                          {joined.has(room.id) && (
                            <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                              참여 중
                            </span>
                          )}
                        </p>
                        <p className="truncate text-sm text-sub">{room.description ?? '설명 없음'}</p>
                        <p className="num mt-0.5 flex items-center gap-1 text-xs text-sub">
                          <Users className="size-3.5" />
                          {counts[room.id] ?? 0}명 참여 중
                          {room.last_message_at && <span>· {timeAgo(room.last_message_at)}</span>}
                        </p>
                      </div>
                      {joined.has(room.id) && <ChevronRight className="size-4 shrink-0 text-slate-300" />}
                    </Link>
                    {!joined.has(room.id) && (
                      <Button size="sm" className="mr-4 shrink-0 md:mr-5" disabled={joinBusy} onClick={() => void join(room)}>
                        참여
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {matched.length > PREVIEW && (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="w-full border-t border-black/5 py-3 text-sm font-semibold text-brand-600 hover:bg-tile"
                >
                  {showAll ? '접기' : `방 ${matched.length}개 모두 보기`}
                </button>
              )}
              </>
            )
          })()
        )}
      </Card>

      {joining && (
        <Modal title={`${joining.name} 참여`} onClose={() => setJoining(null)}>
          <JoinRoomForm
            roomId={joining.id}
            hasPassword={joining.has_password}
            onJoined={() => navigate(`/community/rooms/${joining.id}`)}
          />
        </Modal>
      )}
      {creating && <CreateRoomModal onClose={() => setCreating(false)} onCreated={(id) => navigate(`/community/rooms/${id}`)} />}
    </section>
  )
}

function CreateRoomModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [locked, setLocked] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    if (locked && password.length < 4) {
      setError('비밀번호는 4자 이상으로 입력해 주세요.')
      return
    }
    setSubmitting(true)
    const { data, error: insertError } = await db().rpc('create_chat_room', {
      p_name: name.trim(),
      p_description: description.trim(),
      p_anonymous: anonymous,
      p_password: locked ? password : null,
    })
    setSubmitting(false)
    if (insertError || !data) {
      setError(toKoreanError(insertError))
      return
    }
    onCreated(data as string)
  }

  return (
    <Modal title="소통방 만들기" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="방 이름">
          <input className={inputClass} maxLength={50} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="설명">
          <input
            className={inputClass}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          {[
            { value: false, label: '실명방', desc: '이름이 보여요' },
            { value: true, label: '익명방', desc: '익명1, 익명2로 보여요' },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setAnonymous(opt.value)}
              className={[
                'rounded-2xl border p-3 text-left transition',
                anonymous === opt.value ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-100' : 'border-black/10',
              ].join(' ')}
            >
              <p className="text-sm font-semibold">{opt.label}</p>
              <p className="text-xs text-slate-500">{opt.desc}</p>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => setLocked(e.target.checked)}
            className="size-4 accent-brand-600"
          />
          비밀번호 설정 (비밀방)
        </label>
        {locked && (
          <Field label="방 비밀번호" hint="4~20자. 참여하려면 이 비밀번호를 입력해야 해요">
            <input
              type="password"
              autoComplete="new-password"
              maxLength={20}
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
        )}
        <ErrorText>{error}</ErrorText>
        <Button type="submit" className="w-full" disabled={submitting || !name.trim()}>
          만들기
        </Button>
      </form>
    </Modal>
  )
}
