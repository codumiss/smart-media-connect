import { Check } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Avatar, Button, EmptyState, ErrorText, Field, Modal, Spinner, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { fetchFriends, type PublicProfile } from '../../lib/friends'

/** 친구를 골라 새 채팅을 시작하거나 그룹에 초대하는 창. onSubmit 은 오류 문장(성공하면 빈 문자열)을 돌려줌 */
export function FriendPicker({
  mode,
  excludeIds = [],
  onClose,
  onSubmit,
}: {
  mode: 'new' | 'invite'
  excludeIds?: string[]
  onClose: () => void
  onSubmit: (userIds: string[], groupName: string) => Promise<string>
}) {
  const { profile } = useAuth()
  const [friends, setFriends] = useState<PublicProfile[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const userId = profile?.id

  useEffect(() => {
    if (!userId) return
    let active = true
    void fetchFriends(userId).then((list) => {
      if (active) setFriends(list)
    })
    return () => {
      active = false
    }
  }, [userId])

  const shown = (friends ?? []).filter((f) => !excludeIds.includes(f.id))
  const isGroup = mode === 'new' && picked.length > 1

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (picked.length === 0) return
    setBusy(true)
    const message = await onSubmit(picked, groupName.trim())
    setBusy(false)
    setError(message)
  }

  return (
    <Modal title={mode === 'new' ? '새 채팅' : '친구 초대'} onClose={onClose}>
      {!friends ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <EmptyState
          size="sm"
          title={friends.length > 0 ? '초대할 수 있는 친구가 없어요.' : '아직 친구가 없어요. 친구 탭에서 아이디로 찾아보세요.'}
        />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {mode === 'new' && <p className="text-sm text-sub">한 명을 고르면 1:1, 여러 명을 고르면 그룹 채팅이 시작돼요.</p>}
          <ul className="max-h-[40dvh] space-y-1 overflow-y-auto">
            {shown.map((f) => {
              const on = picked.includes(f.id)
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked((prev) => (on ? prev.filter((id) => id !== f.id) : [...prev, f.id]))}
                    className={`flex w-full items-center gap-3 rounded-xl p-2 text-left ${on ? 'bg-brand-50' : 'hover:bg-tile'}`}
                  >
                    <Avatar name={f.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{f.name}</span>
                      <span className="block truncate text-xs text-sub">{f.nickname}</span>
                    </span>
                    <span
                      className={`grid size-6 shrink-0 place-items-center rounded-full ${on ? 'bg-brand-600 text-white' : 'border border-black/15'}`}
                    >
                      {on && <Check className="size-4" />}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {isGroup && (
            <Field label="그룹 이름 (선택)" hint="비워 두면 참여자 이름으로 보여요">
              <input className={inputClass} maxLength={50} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            </Field>
          )}
          <ErrorText>{error}</ErrorText>
          <Button type="submit" className="w-full" disabled={busy || picked.length === 0}>
            {mode === 'invite' ? `${picked.length}명 초대` : isGroup ? `${picked.length}명과 그룹 채팅` : '채팅 시작'}
          </Button>
        </form>
      )}
    </Modal>
  )
}
