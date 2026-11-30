import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toKoreanError } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { AuthShell, Field, inputClass, primaryButtonClass } from './AuthShell'

type NicknameState = 'idle' | 'checking' | 'ok' | 'taken'

/**
 * 회원가입
 * 학생은 바로 이용하고, 관계자·관리자·일반인은 가입 후 관리자가 승인해야 글을 쓸 수 있습니다.
 * (supabase/migrations/20261201001400_member_types_approval.sql 참고)
 */
export default function SignupPage() {
  const [form, setForm] = useState({
    name: '',
    studentId: '',
    kind: '1',
    requestNote: '',
    nickname: '',
    email: '',
    password: '',
    passwordConfirm: '',
  })
  const [nicknameState, setNicknameState] = useState<NicknameState>('idle')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sentConfirmMail, setSentConfirmMail] = useState(false)

  // 학년 또는 졸업생이면 학생, 나머지는 승인이 필요한 회원 유형
  const isStudent = /^[1-4]$/.test(form.kind) || form.kind === 'graduate'

  // 확인 요청이 늦게 돌아와 그 사이 바꾼 닉네임에 잘못 표시되는 것을 막음
  const nicknameRef = useRef('')

  const update = (key: keyof typeof form) => (value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (key === 'nickname') {
      nicknameRef.current = value.trim()
      setNicknameState('idle')
    }
  }

  async function checkNickname() {
    const nickname = form.nickname.trim()
    if (!supabase || nickname.length < 2) return null
    setNicknameState('checking')
    const { data, error: rpcError } = await supabase.rpc('is_nickname_available', { p_nickname: nickname })
    if (nicknameRef.current === nickname) setNicknameState(rpcError ? 'idle' : data ? 'ok' : 'taken')
    return rpcError ? null : Boolean(data)
  }

  function validate() {
    if (form.name.trim().length < 1) return '이름을 입력해 주세요.'
    if (isStudent && !/^[0-9]{6,12}$/.test(form.studentId.trim())) return '학번은 숫자 6~12자리로 입력해 주세요.'
    if (!isStudent && !form.requestNote.trim()) return '소속과 가입 목적을 입력해 주세요.'
    if (form.nickname.trim().length < 2 || form.nickname.trim().length > 20) return '닉네임은 2~20자로 입력해 주세요.'
    if (nicknameState === 'taken') return '이미 사용 중인 닉네임이에요.'
    if (form.password.length < 6) return '비밀번호는 6자 이상이어야 해요.'
    if (form.password !== form.passwordConfirm) return '비밀번호가 서로 달라요.'
    return ''
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!supabase) return
    const message = validate()
    if (message) {
      setError(message)
      return
    }
    setError('')
    setSubmitting(true)

    // 가입 직전에 한 번 더 확인 (중복이거나 확인하지 못하면 가입하지 않음)
    const available = await checkNickname()
    if (!available) {
      setSubmitting(false)
      setError(available === false ? '이미 사용 중인 닉네임이에요. 다른 닉네임을 입력해 주세요.' : '닉네임을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
      return
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        data: {
          name: form.name.trim(),
          ...(isStudent
            ? { member_type: 'student', student_id: form.studentId.trim(), grade: form.kind }
            : { member_type: form.kind, request_note: form.requestNote.trim() }),
          nickname: form.nickname.trim(),
        },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    })
    setSubmitting(false)

    if (signUpError) {
      setError(toKoreanError(signUpError))
      return
    }
    // Supabase 에서 이메일 인증을 켜 두었으면 세션 없이 돌아옴 → 메일 확인 안내
    // 인증을 꺼 두었으면 바로 로그인되고 GuestOnly 가 홈으로 이동시킴
    if (!data.session) setSentConfirmMail(true)
  }

  if (sentConfirmMail) {
    return (
      <AuthShell title="메일을 확인해 주세요" description={`${form.email} 로 인증 메일을 보냈어요.`}>
        <p className="text-sm text-slate-600">메일의 링크를 누르면 가입이 끝나고 로그인할 수 있어요.</p>
        <Link to="/login" className={`${primaryButtonClass} mt-5 block text-center`}>
          로그인 화면으로
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="회원가입" description="스마트미디어학과 구성원이 함께 쓰는 공간이에요.">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="이름">
            <input required className={inputClass} value={form.name} onChange={(e) => update('name')(e.target.value)} />
          </Field>
          <Field label="회원 구분">
            <select className={inputClass} value={form.kind} onChange={(e) => update('kind')(e.target.value)}>
              <optgroup label="학생">
                <option value="1">1학년</option>
                <option value="2">2학년</option>
                <option value="3">3학년</option>
                <option value="4">4학년</option>
                <option value="graduate">졸업생</option>
              </optgroup>
              <optgroup label="승인 필요">
                <option value="staff">관계자 (교수·조교 등)</option>
                <option value="manager">관리자</option>
                <option value="general">일반인</option>
              </optgroup>
            </select>
          </Field>
        </div>

        {isStudent ? (
          <Field label="학번">
            <input
              required
              inputMode="numeric"
              className={inputClass}
              value={form.studentId}
              onChange={(e) => update('studentId')(e.target.value.replace(/[^0-9]/g, ''))}
            />
          </Field>
        ) : (
          <>
            <p className="rounded-xl bg-brand-50 px-3.5 py-3 text-sm leading-relaxed text-brand-700">
              가입하면 바로 둘러볼 수 있고, 글쓰기와 채팅은 관리자 승인 후 이용할 수 있어요.
            </p>
            <Field
              label="소속 · 가입 목적"
              hint={<span className="text-slate-400">승인할 때 참고해요. 본인과 관리자만 볼 수 있어요.</span>}
            >
              <textarea
                required
                rows={2}
                maxLength={200}
                placeholder="예: 스마트미디어학과 조교, 학과 공지 관리"
                className={`${inputClass} resize-none`}
                value={form.requestNote}
                onChange={(e) => update('requestNote')(e.target.value)}
              />
            </Field>
          </>
        )}

        <Field
          label="닉네임"
          hint={
            nicknameState === 'ok' ? (
              <span className="text-emerald-600">사용할 수 있는 닉네임이에요.</span>
            ) : nicknameState === 'taken' ? (
              <span className="text-red-600">이미 사용 중인 닉네임이에요.</span>
            ) : (
              <span className="text-slate-400">2~20자. 실명 소통에서는 이름, 정보방에서는 닉네임이 보여요.</span>
            )
          }
        >
          <input
            required
            className={inputClass}
            value={form.nickname}
            onChange={(e) => update('nickname')(e.target.value)}
            onBlur={() => void checkNickname()}
          />
        </Field>

        <Field label="이메일">
          <input
            type="email"
            autoComplete="email"
            required
            className={inputClass}
            value={form.email}
            onChange={(e) => update('email')(e.target.value)}
          />
        </Field>

        <Field label="비밀번호">
          <input
            type="password"
            autoComplete="new-password"
            required
            className={inputClass}
            value={form.password}
            onChange={(e) => update('password')(e.target.value)}
          />
        </Field>
        <Field label="비밀번호 확인">
          <input
            type="password"
            autoComplete="new-password"
            required
            className={inputClass}
            value={form.passwordConfirm}
            onChange={(e) => update('passwordConfirm')(e.target.value)}
          />
        </Field>

        {error && <p className="animate-rise rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <button type="submit" className={primaryButtonClass} disabled={submitting || !supabase}>
          {submitting ? '가입 중…' : '가입하기'}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-slate-500">
        이미 계정이 있나요?{' '}
        <Link to="/login" className="font-semibold text-brand-600">
          로그인
        </Link>
      </p>
    </AuthShell>
  )
}
