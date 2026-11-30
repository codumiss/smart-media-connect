import { ArrowLeft, Lock, LogOut, MessagesSquare, UserPlus, Users, VenetianMask } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChatRoom } from '../../components/chat/ChatRoom'
import { ProfileModal } from '../../components/ProfileModal'
import { Avatar, Card, EmptyState, ErrorText, Modal, Spinner } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { db } from '../../lib/supabase'
import { JoinRoomForm } from '../community/JoinRoomForm'
import { FriendPicker } from './FriendPicker'

type Room = {
  id: string
  kind: 'open' | 'team' | 'direct' | 'group'
  name: string | null
  description: string | null
  is_anonymous: boolean
  has_password: boolean
  team_room_id: string | null
  chat_members: { user_id: string; profiles: { name: string } | null }[]
}

export default function ChatRoomPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { profile } = useAuth()
  const [room, setRoom] = useState<Room | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [memberCount, setMemberCount] = useState<number | null>(null)
  const [showMembers, setShowMembers] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [profileId, setProfileId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const client = db()
    const [roomRes, countRes] = await Promise.all([
      client
        .from('chat_rooms')
        .select('id, kind, name, description, is_anonymous, has_password, team_room_id, chat_members(user_id, profiles(name))')
        .eq('id', id)
        .maybeSingle(),
      client.rpc('chat_member_counts'),
    ])
    const counts = (countRes.data as { room_id: string; member_count: number }[] | null) ?? []
    return {
      room: roomRes.data as Room | null,
      error: roomRes.error ? toKoreanError(roomRes.error) : '',
      count: counts.find((c) => c.room_id === id)?.member_count ?? null,
    }
  }, [id])

  const show = useCallback((result: Awaited<ReturnType<typeof load>>) => {
    setRoom(result.room)
    setError(result.error)
    setMemberCount(result.count)
    setReady(true)
  }, [])

  useEffect(() => {
    let active = true
    setReady(false)
    setShowMembers(false)
    setProfileId(null)
    void load().then((result) => {
      if (active) show(result)
    })
    return () => {
      active = false
    }
  }, [load, show])

  const listPath = room?.kind === 'open' ? '/community?category=free' : '/chat'

  async function invite(userIds: string[]) {
    const { error: inviteError } = await db().rpc('invite_to_group', { p_room_id: id, p_user_ids: userIds })
    if (inviteError) return toKoreanError(inviteError)
    setInviting(false)
    show(await load())
    return ''
  }

  async function leave() {
    if (!window.confirm('이 방에서 나갈까요?')) return
    const { error: leaveError } = await db().from('chat_members').delete().eq('room_id', id).eq('user_id', profile?.id ?? '')
    if (leaveError) setError(toKoreanError(leaveError))
    else navigate(listPath, { replace: true })
  }

  if (!ready) return <Spinner />
  if (!room) {
    return (
      <EmptyState
        title={error || '방을 찾을 수 없어요.'}
        action={
          <Link to="/chat" className="text-sm font-semibold text-brand-600">
            채팅으로
          </Link>
        }
      />
    )
  }
  if (room.kind === 'team' && room.team_room_id) return <Navigate to={`/team/${room.team_room_id}`} replace />

  // 소통방은 정보방 아래 주소로 (메뉴 표시가 맞도록)
  if (room.kind === 'open' && pathname.startsWith('/chat/')) return <Navigate to={`/community/rooms/${room.id}`} replace />

  const joined = room.chat_members.some((m) => m.user_id === profile?.id)
  // 공개 소통방은 '참여하기'를 눌러야 들어갈 수 있음
  if (room.kind === 'open' && !joined) {
    return (
      <section className="mx-auto max-w-md">
        <Link to={listPath} className="inline-flex items-center gap-1 text-sm text-sub hover:text-ink">
          <ArrowLeft className="size-4" />
          소통방
        </Link>
        <Card className="mt-3 p-6 text-center">
          <span
            className={`mx-auto grid size-14 place-items-center rounded-2xl ${room.is_anonymous ? 'bg-ink text-white' : 'bg-brand-50 text-brand-600'}`}
          >
            {room.is_anonymous ? <VenetianMask className="size-7" /> : <MessagesSquare className="size-7" />}
          </span>
          <h1 className="mt-3 text-xl font-extrabold tracking-tight">{room.name}</h1>
          <p className="mt-1 text-sm text-sub">{room.description ?? '설명 없음'}</p>
          <p className="mt-3 mb-5 flex items-center justify-center gap-3 text-sm text-sub">
            <span>{room.is_anonymous ? '익명방' : '실명방'}</span>
            <span className="num inline-flex items-center gap-1">
              <Users className="size-4" />
              {memberCount ?? 0}명 참여 중
            </span>
            {room.has_password && (
              <span className="inline-flex items-center gap-1">
                <Lock className="size-4" />
                비밀방
              </span>
            )}
          </p>
          <JoinRoomForm
            roomId={room.id}
            hasPassword={room.has_password}
            onJoined={() => void load().then(show)}
          />
        </Card>
      </section>
    )
  }

  const title =
    room.kind === 'direct'
      ? (room.chat_members.find((m) => m.user_id !== profile?.id)?.profiles?.name ?? '1:1 대화')
      : (room.name ??
        (room.chat_members
          .filter((m) => m.user_id !== profile?.id)
          .map((m) => m.profiles?.name)
          .filter(Boolean)
          .join(', ') || '그룹 채팅'))

  return (
    <section>
      <div
        className={[
          'flex items-center gap-2 rounded-card px-3 py-3 md:px-4',
          room.is_anonymous ? 'bg-ink text-white' : 'bg-white',
        ].join(' ')}
      >
        <Link
          to={listPath}
          aria-label="목록으로"
          className={`rounded-xl p-1.5 ${room.is_anonymous ? 'text-white/70 hover:bg-white/10' : 'text-slate-500 hover:bg-tile'}`}
        >
          <ArrowLeft className="size-5" />
        </Link>
        {room.is_anonymous && (
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-white/10">
            <VenetianMask className="size-5" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 truncate text-lg font-extrabold tracking-tight md:text-xl">
            <span className="truncate">{title}</span>
            {room.is_anonymous && (
              <span className="shrink-0 rounded-full bg-star px-2 py-0.5 text-[11px] font-bold text-ink">익명</span>
            )}
          </h1>
          <p className={`truncate text-xs ${room.is_anonymous ? 'text-white/70' : 'text-sub'}`}>
            {room.kind === 'direct'
              ? '1:1 대화'
              : room.kind === 'group'
                ? '그룹 채팅'
              : room.is_anonymous
                ? '이름 대신 익명 번호로 표시돼요 · 신고된 글은 관리자가 확인해요'
                : `실명방${room.description ? ` · ${room.description}` : ''}`}
          </p>
        </div>
        {room.kind === 'open' && room.is_anonymous && (
          <span className="num inline-flex shrink-0 items-center gap-1 text-xs text-white/70">
            <Users className="size-3.5" />
            {memberCount ?? 0}명
          </span>
        )}
        {room.kind === 'group' && (
          <button
            type="button"
            onClick={() => setInviting(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-sub hover:bg-tile"
          >
            <UserPlus className="size-3.5" />
            초대
          </button>
        )}
        {!room.is_anonymous && (
          <button
            type="button"
            onClick={() => setShowMembers(true)}
            className="num inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-sub hover:bg-tile"
          >
            <Users className="size-3.5" />
            {room.chat_members.length}명
          </button>
        )}
        <button
          type="button"
          onClick={() => void leave()}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs ${room.is_anonymous ? 'text-white/70 hover:bg-white/10' : 'text-sub hover:bg-tile'}`}
        >
          <LogOut className="size-3.5" />
          나가기
        </button>
      </div>
      <div className="mt-2">
        <ErrorText>{error}</ErrorText>
      </div>
      <ChatRoom roomId={room.id} className="mt-3 h-[calc(100dvh-17rem)] md:h-[calc(100dvh-11rem)]" />
      {inviting && (
        <FriendPicker
          mode="invite"
          excludeIds={room.chat_members.map((m) => m.user_id)}
          onClose={() => setInviting(false)}
          onSubmit={invite}
        />
      )}
      {showMembers && (
        <Modal title={`참여자 ${room.chat_members.length}명`} onClose={() => setShowMembers(false)}>
          <ul className="space-y-1">
            {room.chat_members.map((m) => {
              const name = m.profiles?.name ?? '알 수 없음'
              return (
                <li key={m.user_id}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMembers(false)
                      setProfileId(m.user_id)
                    }}
                    className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-tile"
                  >
                    <Avatar name={name} />
                    <span className="truncate text-sm font-semibold">{name}</span>
                    {m.user_id === profile?.id && <span className="text-sm text-brand-600">(나)</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </Modal>
      )}
      {profileId && <ProfileModal userId={profileId} onClose={() => setProfileId(null)} />}
    </section>
  )
}
