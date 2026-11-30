import { CalendarCheck, CalendarDays, CalendarPlus, ExternalLink, Pencil, Plus, Star, Trash2, Trophy, UserPlus, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Card, EmptyState, ErrorText, Field, Modal, PageHeader, Spinner, Tabs, buttonClass, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import {
  CONTEST_FIELDS,
  CONTEST_FIELD_LABEL,
  fetchCalendarContestIds,
  toggleContestCalendar,
  type Contest,
  type ContestField,
} from '../../lib/contest'
import { toKoreanError } from '../../lib/errors'
import { dDayLabel, daysUntil, formatDate, toDateKey } from '../../lib/format'
import { db } from '../../lib/supabase'

type ContestRow = Contest & { recruitments: { count: number }[] }
type View = 'open' | 'saved' | 'closed'

/**
 * 공모전·대외활동 게시판
 * - 관리자가 등록, 학생은 분야별로 보고 관심 공모전을 저장
 * - "이 공모전으로 팀원 모집" → 정보방 모집 글 작성으로 바로 연결 (공모전 발견 → 팀원 모집 → 팀룸)
 */
export default function ContestPage() {
  const { profile, isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const [contests, setContests] = useState<ContestRow[]>([])
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [inCalendar, setInCalendar] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>('open')
  const [field, setField] = useState<ContestField | 'all'>('all')
  const [editing, setEditing] = useState<Contest | 'new' | null>(null)

  const openId = params.get('id')
  const selected = contests.find((c) => c.id === openId) ?? null

  const load = useCallback(async () => {
    if (!profile) return
    const client = db()
    const [c, b, calendar] = await Promise.all([
      client.from('contests').select('*, recruitments(count)').order('ends_on'),
      client.from('contest_bookmarks').select('contest_id').eq('user_id', profile.id),
      fetchCalendarContestIds(),
    ])
    setInCalendar(calendar)
    setContests((c.data as ContestRow[] | null) ?? [])
    setSaved(new Set(((b.data as { contest_id: string }[] | null) ?? []).map((r) => r.contest_id)))
    setLoading(false)
  }, [profile])

  useEffect(() => {
    void load()
  }, [load])

  const today = toDateKey(new Date())
  const filtered = useMemo(() => {
    return contests
      .filter((c) => (field === 'all' ? true : c.field === field))
      .filter((c) => {
        if (view === 'saved') return saved.has(c.id)
        if (view === 'closed') return c.ends_on < today
        return c.ends_on >= today
      })
      .sort((a, b) => (view === 'closed' ? b.ends_on.localeCompare(a.ends_on) : a.ends_on.localeCompare(b.ends_on)))
  }, [contests, field, view, saved, today])

  async function toggleSave(id: string) {
    const client = db()
    const isSaved = saved.has(id)
    setSaved((prev) => {
      const next = new Set(prev)
      if (isSaved) next.delete(id)
      else next.add(id)
      return next
    })
    const { error } = isSaved
      ? await client.from('contest_bookmarks').delete().eq('contest_id', id).eq('user_id', profile?.id ?? '')
      : await client.from('contest_bookmarks').insert({ contest_id: id })
    if (error) void load()
  }

  async function toggleCalendar(contest: Contest) {
    setError('')
    const { error: calendarError } = await toggleContestCalendar(contest, inCalendar.has(contest.id))
    if (calendarError) setError(toKoreanError(calendarError))
    setInCalendar(await fetchCalendarContestIds())
  }

  const openCount = contests.filter((c) => c.ends_on >= today).length

  return (
    <section>
      <PageHeader
        title="공모전"
        description="공모전·대외활동을 보고, 바로 팀원을 모집해요"
        icon={Trophy}
        action={
          isAdmin && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="size-4" />
              공모전 등록
            </Button>
          )
        }
      />

      <div className="mt-6 space-y-3">
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: 'open', label: `접수 중 ${openCount}` },
            { value: 'saved', label: `관심 ${saved.size}` },
            { value: 'closed', label: '마감' },
          ]}
        />
        <Tabs
          size="sm"
          title="분야 선택"
          value={field}
          onChange={setField}
          items={[{ value: 'all' as const, label: '전체 분야' }, ...CONTEST_FIELDS]}
        />
        <ErrorText>{error}</ErrorText>
      </div>

      <div className="mt-4">
        {loading ? (
          <Spinner />
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              title={
                view === 'saved'
                  ? '관심 공모전이 없어요. 별을 눌러 저장해 보세요.'
                  : contests.length === 0
                    ? isAdmin
                      ? '등록된 공모전이 없어요. 공모전 등록 버튼으로 추가해 주세요.'
                      : '등록된 공모전이 없어요. 관리자가 곧 올릴 예정이에요.'
                    : '조건에 맞는 공모전이 없어요.'
              }
            />
          </Card>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((c, i) => {
              const days = daysUntil(c.ends_on)
              const urgent = days >= 0 && days <= 7
              const recruitCount = c.recruitments[0]?.count ?? 0
              return (
                <li key={c.id} className="animate-rise" style={{ animationDelay: `${Math.min(i, 9) * 40}ms` }}>
                  <div className="group relative flex h-full flex-col rounded-card bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-float">
                    <button
                      type="button"
                      onClick={() => setParams({ id: c.id })}
                      className="absolute inset-0 rounded-card"
                      aria-label={`${c.title} 자세히 보기`}
                    />
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-tile px-2.5 py-0.5 text-xs font-semibold text-sub">
                        {CONTEST_FIELD_LABEL[c.field]}
                      </span>
                      <span
                        className={[
                          'num rounded-full px-2.5 py-0.5 text-xs font-bold',
                          days < 0 ? 'bg-black/5 text-sub' : urgent ? 'bg-star text-ink' : 'bg-brand-50 text-brand-700',
                        ].join(' ')}
                      >
                        {dDayLabel(c.ends_on)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void toggleCalendar(c)}
                        aria-label={inCalendar.has(c.id) ? '캘린더에서 빼기' : '캘린더 추가'}
                        aria-pressed={inCalendar.has(c.id)}
                        className="relative z-10 ml-auto rounded-full p-1.5 text-slate-300 transition hover:bg-tile active:scale-90"
                      >
                        {inCalendar.has(c.id) ? (
                          <CalendarCheck className="size-5 text-brand-600" />
                        ) : (
                          <CalendarPlus className="size-5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleSave(c.id)}
                        aria-label={saved.has(c.id) ? '관심 해제' : '관심 저장'}
                        aria-pressed={saved.has(c.id)}
                        className="relative z-10 rounded-full p-1.5 text-slate-300 transition hover:bg-tile active:scale-90"
                      >
                        <Star className={`size-5 ${saved.has(c.id) ? 'fill-star text-star' : ''}`} />
                      </button>
                    </div>
                    <p className="mt-2 line-clamp-2 text-[17px] leading-snug font-extrabold tracking-[-0.02em]">{c.title}</p>
                    {c.host && <p className="mt-1 truncate text-sm text-sub">{c.host}</p>}
                    <div className="mt-auto flex items-center justify-between pt-4 text-xs text-sub">
                      <span className="num inline-flex items-center gap-1">
                        <CalendarDays className="size-3.5" />
                        {formatDate(c.ends_on)} 마감
                      </span>
                      {recruitCount > 0 && (
                        <span className="num inline-flex items-center gap-1 font-semibold text-brand-700">
                          <Users className="size-3.5" />
                          모집 글 {recruitCount}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {selected && (
        <ContestDetail
          contest={selected}
          saved={saved.has(selected.id)}
          onToggleSave={() => void toggleSave(selected.id)}
          inCalendar={inCalendar.has(selected.id)}
          onToggleCalendar={() => void toggleCalendar(selected)}
          calendarError={error}
          onClose={() => setParams({})}
          onEdit={() => {
            setEditing(selected)
            setParams({})
          }}
          onDeleted={() => {
            setParams({})
            void load()
          }}
        />
      )}
      {editing && (
        <ContestForm
          contest={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      )}
    </section>
  )
}

type LinkedRecruit = {
  post_id: string
  project_name: string
  status: 'open' | 'closed'
  headcount: number | null
  posts: { title: string; is_hidden: boolean } | null
}

function ContestDetail({
  contest: c,
  saved,
  onToggleSave,
  inCalendar,
  onToggleCalendar,
  calendarError,
  onClose,
  onEdit,
  onDeleted,
}: {
  contest: Contest
  saved: boolean
  onToggleSave: () => void
  inCalendar: boolean
  onToggleCalendar: () => void
  calendarError: string
  onClose: () => void
  onEdit: () => void
  onDeleted: () => void
}) {
  const { isAdmin } = useAuth()
  const [recruits, setRecruits] = useState<LinkedRecruit[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    void db()
      .from('recruitments')
      .select('post_id, project_name, status, headcount, posts(title, is_hidden)')
      .eq('contest_id', c.id)
      .then(({ data }) => setRecruits(((data as LinkedRecruit[] | null) ?? []).filter((r) => r.posts && !r.posts.is_hidden)))
  }, [c.id])

  async function remove() {
    if (!window.confirm('공모전을 삭제할까요? 연결된 모집 글은 남아 있어요.')) return
    const { error: deleteError } = await db().from('contests').delete().eq('id', c.id)
    if (deleteError) setError(toKoreanError(deleteError))
    else onDeleted()
  }

  const closed = c.ends_on < toDateKey(new Date())
  const rows: [string, string | null][] = [
    ['주최', c.host],
    ['분야', CONTEST_FIELD_LABEL[c.field]],
    ['접수 기간', `${c.starts_on ? `${formatDate(c.starts_on)} ~ ` : ''}${formatDate(c.ends_on)} (${dDayLabel(c.ends_on)})`],
    ['참가 자격', c.eligibility],
    ['시상·혜택', c.prize],
  ]

  return (
    <Modal title={c.title} onClose={onClose}>
      <dl className="space-y-2 text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="flex gap-3">
              <dt className="w-16 shrink-0 text-sub">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
      </dl>
      {c.summary && <p className="mt-4 rounded-2xl bg-tile p-4 text-sm leading-relaxed whitespace-pre-wrap">{c.summary}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {c.url && (
          <a href={c.url} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
            <ExternalLink className="size-3.5" />
            공고 원문
          </a>
        )}
        <Button size="sm" variant="secondary" onClick={onToggleSave}>
          <Star className={`size-3.5 ${saved ? 'fill-star text-star' : ''}`} />
          {saved ? '관심 해제' : '관심'}
        </Button>
        <Button size="sm" variant="secondary" onClick={onToggleCalendar}>
          {inCalendar ? <CalendarCheck className="size-3.5 text-brand-600" /> : <CalendarPlus className="size-3.5" />}
          {inCalendar ? '캘린더에서 빼기' : '캘린더 추가'}
        </Button>
      </div>
      <div className="mt-2">
        <ErrorText>{calendarError}</ErrorText>
      </div>

      <div className="mt-5 border-t border-black/5 pt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">이 공모전 팀원 모집</h3>
          {!closed && (
            <Link to={`/community/new?category=recruit&contest=${c.id}`} className={buttonClass('primary', 'sm')}>
              <UserPlus className="size-3.5" />
              팀원 모집하기
            </Link>
          )}
        </div>
        {recruits?.some((r) => r.status === 'open') && (
          <Link to={`/community?category=recruit&contest=${c.id}`} className={`${buttonClass('secondary', 'sm')} mt-3 w-full`}>
            <Users className="size-3.5" />
            모집 중인 팀 확인하기 ({recruits.filter((r) => r.status === 'open').length})
          </Link>
        )}
        {recruits === null ? (
          <Spinner className="py-4" />
        ) : recruits.length === 0 ? (
          <p className="mt-2 text-sm text-sub">아직 모집 글이 없어요.{!closed && ' 첫 팀을 꾸려 보세요.'}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {recruits.map((r) => (
              <li key={r.post_id}>
                <Link
                  to={`/community/${r.post_id}`}
                  className="flex items-center gap-2 rounded-2xl bg-tile px-3 py-2.5 text-sm transition hover:bg-black/5"
                >
                  <span
                    className={[
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
                      r.status === 'open' ? 'bg-star text-ink' : 'bg-black/5 text-sub',
                    ].join(' ')}
                  >
                    {r.status === 'open' ? '모집중' : '마감'}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{r.posts?.title ?? r.project_name}</span>
                  {r.headcount && <span className="num shrink-0 text-xs text-sub">{r.headcount}명</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {isAdmin && (
        <div className="mt-5 flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button size="sm" variant="ghost" onClick={onEdit}>
            <Pencil className="size-3.5" />
            수정
          </Button>
          <Button size="sm" variant="ghost" className="text-red-600" onClick={() => void remove()}>
            <Trash2 className="size-3.5" />
            삭제
          </Button>
        </div>
      )}
      <div className="mt-2">
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}

/** 관리자: 공모전 등록·수정 */
function ContestForm({ contest, onClose, onSaved }: { contest: Contest | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    title: contest?.title ?? '',
    host: contest?.host ?? '',
    field: (contest?.field ?? 'dev') as ContestField,
    startsOn: contest?.starts_on ?? '',
    endsOn: contest?.ends_on ?? '',
    eligibility: contest?.eligibility ?? '',
    prize: contest?.prize ?? '',
    url: contest?.url ?? '',
    summary: contest?.summary ?? '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.title.trim() || !form.endsOn) {
      setError('공모전 이름과 마감일을 입력해 주세요.')
      return
    }
    const url = form.url.trim()
    const values = {
      title: form.title.trim(),
      host: form.host.trim() || null,
      field: form.field,
      starts_on: form.startsOn || null,
      ends_on: form.endsOn,
      eligibility: form.eligibility.trim() || null,
      prize: form.prize.trim() || null,
      url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null,
      summary: form.summary.trim() || null,
    }
    setBusy(true)
    const { error: saveError } = contest
      ? await db().from('contests').update(values).eq('id', contest.id)
      : await db().from('contests').insert(values)
    setBusy(false)
    if (saveError) setError(toKoreanError(saveError))
    else onSaved()
  }

  return (
    <Modal title={contest ? '공모전 수정' : '공모전 등록'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="공모전 이름">
          <input className={inputClass} maxLength={150} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="주최·주관">
            <input className={inputClass} value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} />
          </Field>
          <Field label="분야">
            <select
              className={inputClass}
              value={form.field}
              onChange={(e) => setForm({ ...form, field: e.target.value as ContestField })}
            >
              {CONTEST_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="접수 시작">
            <input type="date" className={inputClass} value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
          </Field>
          <Field label="접수 마감">
            <input
              type="date"
              className={inputClass}
              min={form.startsOn || undefined}
              value={form.endsOn}
              onChange={(e) => setForm({ ...form, endsOn: e.target.value })}
            />
          </Field>
        </div>
        <Field label="참가 자격">
          <input className={inputClass} value={form.eligibility} onChange={(e) => setForm({ ...form, eligibility: e.target.value })} />
        </Field>
        <Field label="시상·혜택">
          <input className={inputClass} value={form.prize} onChange={(e) => setForm({ ...form, prize: e.target.value })} />
        </Field>
        <Field label="공고 원문 링크">
          <input className={inputClass} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
        </Field>
        <Field label="내용 요약">
          <textarea
            className={`${inputClass} min-h-24`}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" className="w-full" disabled={busy}>
          {contest ? '수정' : '등록'}
        </Button>
      </form>
    </Modal>
  )
}
