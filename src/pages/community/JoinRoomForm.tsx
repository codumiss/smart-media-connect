import { useState, type FormEvent } from 'react'
import { Button, ErrorText, Field, inputClass } from '../../components/ui'
import { toKoreanError } from '../../lib/errors'
import { db } from '../../lib/supabase'

/** 방 참여: 성공하면 빈 문자열, 실패하면 보여줄 오류 문장 */
export async function joinRoom(roomId: string, password = '') {
  const { data, error } = await db().rpc('join_chat_room', { p_room_id: roomId, p_password: password || null })
  if (error) return toKoreanError(error)
  return data ? '' : '비밀번호가 맞지 않아요.'
}

/** 참여 버튼 (비밀번호 방이면 비밀번호 입력칸도 함께) */
export function JoinRoomForm({ roomId, hasPassword, onJoined }: { roomId: string; hasPassword: boolean; onJoined: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const message = await joinRoom(roomId, password)
    setBusy(false)
    setError(message)
    if (!message) onJoined()
  }

  return (
    <form onSubmit={submit} className="space-y-3 text-left">
      {hasPassword && (
        <Field label="방 비밀번호">
          <input
            type="password"
            autoComplete="off"
            autoFocus
            maxLength={20}
            className={inputClass}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
      )}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="w-full" disabled={busy || (hasPassword && !password)}>
        참여하기
      </Button>
    </form>
  )
}
