import { MessageSquare, UserCheck, UserPlus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { toKoreanError } from '../lib/errors'
import {
  PUBLIC_PROFILE_COLUMNS,
  acceptFriendRequest,
  fetchFriendship,
  removeFriendship,
  sendFriendRequest,
  type Friendship,
  type PublicProfile,
} from '../lib/friends'
import { db } from '../lib/supabase'
import { memberLabel } from '../lib/types'
import { Avatar, Button, ErrorText, Modal, Spinner } from './ui'

/** 상대 프로필: 친구 신청·수락, 1:1 대화. 익명 글·익명방에서는 열지 않음 */
export function ProfileModal({ userId, onClose, onChange }: { userId: string; onClose: () => void; onChange?: () => void }) {
  const { profile: me } = useAuth()
  const navigate = useNavigate()
  const [user, setUser] = useState<PublicProfile | null>(null)
  const [friendship, setFriendship] = useState<Friendship | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isMe = userId === me?.id

  const load = useCallback(async () => {
    const [{ data }, relation] = await Promise.all([
      db().from('profiles').select(PUBLIC_PROFILE_COLUMNS).eq('id', userId).maybeSingle(),
      isMe ? null : fetchFriendship(userId),
    ])
    setUser(data as PublicProfile | null)
    setFriendship(relation)
    setLoading(false)
  }, [userId, isMe])

  useEffect(() => {
    void load()
  }, [load])

  async function run(action: PromiseLike<{ error: unknown }>) {
    setBusy(true)
    setError('')
    const { error: actionError } = await action
    if (actionError) setError(toKoreanError(actionError))
    await load()
    setBusy(false)
    onChange?.()
  }

  async function chat() {
    const { data, error: rpcError } = await db().rpc('start_direct_chat', { p_user_id: userId })
    if (rpcError) {
      setError(toKoreanError(rpcError))
      return
    }
    onClose()
    navigate(`/chat/${data as string}`)
  }

  return (
    <Modal title="프로필" onClose={onClose}>
      {loading ? (
        <Spinner />
      ) : !user ? (
        <p className="py-6 text-center text-sm text-sub">찾을 수 없는 회원이에요.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} />
            <div className="min-w-0">
              <p className="truncate font-bold">
                {user.name}
                {isMe && <span className="ml-1 font-normal text-brand-600">(나)</span>}
              </p>
              <p className="truncate text-sm text-sub">
                {user.nickname} · {memberLabel(user)}
              </p>
              <p className="truncate text-xs text-slate-400">아이디 {user.handle}</p>
            </div>
          </div>
          <ErrorText>{error}</ErrorText>
          {!isMe && (
            <div className="flex flex-wrap gap-2">
              {!friendship ? (
                <Button disabled={busy} onClick={() => void run(sendFriendRequest(userId))}>
                  <UserPlus className="size-4" />
                  친구 신청
                </Button>
              ) : friendship.status === 'accepted' ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-4 py-2.5 text-sm font-bold text-brand-700">
                  <UserCheck className="size-4" />
                  친구
                </span>
              ) : friendship.requester_id === me?.id ? (
                <Button variant="secondary" disabled={busy} onClick={() => void run(removeFriendship(friendship.id))}>
                  신청 취소
                </Button>
              ) : (
                <>
                  <Button disabled={busy} onClick={() => void run(acceptFriendRequest(friendship.id))}>
                    친구 수락
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => void run(removeFriendship(friendship.id))}>
                    거절
                  </Button>
                </>
              )}
              {friendship?.status === 'accepted' && (
                <Button variant="secondary" onClick={() => void chat()}>
                  <MessageSquare className="size-4" />
                  1:1 대화
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
