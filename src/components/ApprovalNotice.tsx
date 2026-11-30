import { Clock } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../lib/auth'

/** 가입 승인 전인 회원에게 화면 위에 보여주는 안내 */
export function ApprovalNotice() {
  const { profile, canWrite, refreshProfile } = useAuth()
  const [checking, setChecking] = useState(false)
  if (!profile || canWrite) return null

  async function check() {
    setChecking(true)
    await refreshProfile()
    setChecking(false)
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <Clock className="size-4 shrink-0" />
      <p className="min-w-48 flex-1">
        {profile.approval === 'pending'
          ? '관리자 승인을 기다리고 있어요. 둘러보기는 가능하고, 글쓰기와 채팅은 승인 후 이용할 수 있어요.'
          : '가입이 승인되지 않아 글쓰기와 채팅을 이용할 수 없어요. 학과에 문의해 주세요.'}
      </p>
      <button type="button" disabled={checking} onClick={() => void check()} className="shrink-0 font-semibold underline">
        {checking ? '확인 중…' : '승인 확인'}
      </button>
    </div>
  )
}
