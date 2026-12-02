import { CalendarClock, MapPin, Pencil, Plus, Trash2, User } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, ErrorText, Field, Modal, PageHeader, Spinner, Tabs, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { db } from '../../lib/supabase'

type Course = {
  id: string
  grade: number
  title: string
  professor: string | null
  room: string | null
  day: number
  start_min: number
  end_min: number
  color: string | null
}

type GradeTab = '1' | '2' | '3' | '4'

const DAYS = ['월', '화', '수', '목', '금']

/** 에브리타임 느낌의 파스텔 색 (배경 · 글자) */
const COLORS: Record<string, { bg: string; fg: string; label: string }> = {
  coral: { bg: '#ffd9cf', fg: '#8a3320', label: '코랄' },
  peach: { bg: '#ffe6c2', fg: '#7a4a0c', label: '피치' },
  lemon: { bg: '#fff3b0', fg: '#6b5900', label: '레몬' },
  mint: { bg: '#cdf2dc', fg: '#1d6b3f', label: '민트' },
  teal: { bg: '#c7ece9', fg: '#155e59', label: '청록' },
  sky: { bg: '#cfe6fb', fg: '#155289', label: '하늘' },
  lavender: { bg: '#e3dbfb', fg: '#4b3794', label: '라벤더' },
  pink: { bg: '#fbd6e6', fg: '#8a2652', label: '핑크' },
}
const COLOR_KEYS = Object.keys(COLORS)

/** 색을 안 고르면 과목 이름으로 자동 배정 (같은 과목은 항상 같은 색) */
function colorOf(course: Pick<Course, 'title' | 'color'>) {
  if (course.color && COLORS[course.color]) return COLORS[course.color]
  let hash = 0
  for (const ch of course.title) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return COLORS[COLOR_KEYS[hash % COLOR_KEYS.length]]
}

const toLabel = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
const TIME_OPTIONS = Array.from({ length: (22 - 8) * 2 + 1 }, (_, i) => 8 * 60 + i * 30)

export default function TimetablePage() {
  const { isAdmin } = useAuth()
  const [grade, setGrade] = useState<GradeTab>('1')
  const [courses, setCourses] = useState<Course[]>([])
  const [professors, setProfessors] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Course | null>(null)
  const [editing, setEditing] = useState<Partial<Course> | null>(null)

  const load = useCallback(async () => {
    const client = db()
    const [courseRes, profRes] = await Promise.all([
      client
        .from('timetable_courses')
        .select('id, grade, title, professor, room, day, start_min, end_min, color')
        .order('start_min'),
      client.from('dept_professors').select('name').order('sort_order'),
    ])
    setCourses((courseRes.data as Course[] | null) ?? [])
    setProfessors(((profRes.data as { name: string }[] | null) ?? []).map((p) => p.name))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const list = useMemo(() => courses.filter((c) => c.grade === Number(grade)), [courses, grade])
  const counts = useMemo(() => [1, 2, 3, 4].map((g) => courses.filter((c) => c.grade === g).length), [courses])

  return (
    <section>
      <PageHeader
        title="시간표"
        description="학년별 이번 학기 수업 시간표"
        icon={CalendarClock}
        action={
          isAdmin && (
            <Button onClick={() => setEditing({ grade: Number(grade), day: 0, start_min: 9 * 60, end_min: 10 * 60 + 30 })}>
              <Plus className="size-4" />
              수업 추가
            </Button>
          )
        }
      />

      <div className="mt-5">
        <Tabs
          value={grade}
          onChange={setGrade}
          items={(['1', '2', '3', '4'] as GradeTab[]).map((g) => ({
            value: g,
            label: `${g}학년${counts[Number(g) - 1] ? ` · ${counts[Number(g) - 1]}` : ''}`,
          }))}
        />
      </div>

      <div className="mt-4">
        {loading ? (
          <Spinner />
        ) : (
          <TimetableGrid courses={list} isAdmin={isAdmin} onSelect={setSelected} onAddAt={(day, start) => setEditing({ grade: Number(grade), day, start_min: start, end_min: start + 90 })} />
        )}
      </div>

      {isAdmin && (
        <p className="mt-3 text-xs text-sub">관리자만 보이는 안내: 빈 칸을 누르면 그 시간에 수업을 추가하고, 수업을 누르면 수정·삭제할 수 있어요.</p>
      )}

      {selected && (
        <Modal title={selected.title} onClose={() => setSelected(null)}>
          <CourseDetail
            course={selected}
            isAdmin={isAdmin}
            onEdit={() => {
              setEditing(selected)
              setSelected(null)
            }}
            onDeleted={() => {
              setSelected(null)
              void load()
            }}
          />
        </Modal>
      )}

      {editing && (
        <Modal title={editing.id ? '수업 수정' : '수업 추가'} onClose={() => setEditing(null)}>
          <CourseForm
            initial={editing}
            professors={professors}
            onSaved={() => {
              setEditing(null)
              void load()
            }}
          />
        </Modal>
      )}
    </section>
  )
}

function TimetableGrid({
  courses,
  isAdmin,
  onSelect,
  onAddAt,
}: {
  courses: Course[]
  isAdmin: boolean
  onSelect: (c: Course) => void
  onAddAt: (day: number, start: number) => void
}) {
  // 표시 범위: 기본 9~18시, 수업이 더 이르거나 늦으면 넓힘
  const startHour = Math.min(9, ...courses.map((c) => Math.floor(c.start_min / 60)))
  const endHour = Math.max(18, ...courses.map((c) => Math.ceil(c.end_min / 60)))
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i)
  const HOUR = 56 // 1시간 높이(px)

  const today = new Date()
  const todayIdx = today.getDay() - 1 // 월=0
  const nowMin = today.getHours() * 60 + today.getMinutes()
  const showNow = todayIdx >= 0 && todayIdx <= 4 && nowMin >= startHour * 60 && nowMin <= endHour * 60

  return (
    <div className="overflow-hidden rounded-card bg-white ring-1 ring-black/5">
      {/* 요일 헤더 */}
      <div className="grid grid-cols-[2.5rem_repeat(5,minmax(0,1fr))] border-b border-black/5 md:grid-cols-[3.25rem_repeat(5,minmax(0,1fr))]">
        <div />
        {DAYS.map((d, i) => (
          <div key={d} className={`py-2.5 text-center text-sm font-bold ${i === todayIdx ? 'text-brand-600' : 'text-slate-500'}`}>
            {d}
            {i === todayIdx && <span className="ml-1 inline-block size-1.5 -translate-y-0.5 rounded-full bg-brand-500" />}
          </div>
        ))}
      </div>

      <div className="relative grid grid-cols-[2.5rem_repeat(5,minmax(0,1fr))] md:grid-cols-[3.25rem_repeat(5,minmax(0,1fr))]">
        {/* 시간 축 */}
        <div>
          {hours.map((h) => (
            <div key={h} style={{ height: HOUR }} className="border-b border-black/5 pr-1.5 pt-1 text-right text-[11px] font-medium text-slate-400 md:text-xs">
              {h}
            </div>
          ))}
        </div>

        {DAYS.map((d, dayIdx) => (
          <div key={d} className={`relative border-l border-black/5 ${dayIdx === todayIdx ? 'bg-brand-50/40' : ''}`}>
            {hours.map((h) => (
              <button
                key={h}
                type="button"
                tabIndex={isAdmin ? 0 : -1}
                aria-label={isAdmin ? `${d}요일 ${h}시에 수업 추가` : undefined}
                disabled={!isAdmin}
                onClick={() => onAddAt(dayIdx, h * 60)}
                style={{ height: HOUR }}
                className={`block w-full border-b border-black/5 ${isAdmin ? 'cursor-copy hover:bg-brand-50/60' : 'cursor-default'}`}
              />
            ))}

            {courses
              .filter((c) => c.day === dayIdx)
              .map((c) => {
                const color = colorOf(c)
                const top = ((c.start_min - startHour * 60) / 60) * HOUR
                const height = Math.max(((c.end_min - c.start_min) / 60) * HOUR - 2, 22)
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelect(c)}
                    style={{ top: top + 1, height, background: color.bg, color: color.fg }}
                    className="absolute inset-x-0.5 animate-pop overflow-hidden rounded-lg px-1.5 py-1 text-left transition hover:brightness-95 active:scale-[0.98] md:inset-x-1 md:rounded-xl md:px-2 md:py-1.5"
                  >
                    <span className="line-clamp-2 text-[11px] leading-tight font-bold md:text-[13px]">{c.title}</span>
                    {height > 40 && c.room && <span className="mt-0.5 block truncate text-[10px] opacity-80 md:text-[11px]">{c.room}</span>}
                    {height > 62 && c.professor && <span className="block truncate text-[10px] opacity-80 md:text-[11px]">{c.professor}</span>}
                  </button>
                )
              })}

            {showNow && dayIdx === todayIdx && (
              <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: ((nowMin - startHour * 60) / 60) * HOUR }}>
                <div className="relative h-0.5 bg-red-400">
                  <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-red-400" />
                </div>
              </div>
            )}
          </div>
        ))}

        {courses.length === 0 && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <p className="rounded-full bg-white/90 px-4 py-2 text-sm text-sub ring-1 ring-black/5">
              {isAdmin ? '빈 칸을 눌러 첫 수업을 추가해 보세요' : '아직 등록된 수업이 없어요'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

function CourseDetail({
  course,
  isAdmin,
  onEdit,
  onDeleted,
}: {
  course: Course
  isAdmin: boolean
  onEdit: () => void
  onDeleted: () => void
}) {
  const [error, setError] = useState('')
  const color = colorOf(course)

  async function remove() {
    if (!window.confirm(`'${course.title}' 수업을 시간표에서 삭제할까요?`)) return
    const { error: deleteError } = await db().from('timetable_courses').delete().eq('id', course.id)
    if (deleteError) setError(toKoreanError(deleteError))
    else onDeleted()
  }

  return (
    <div className="space-y-3">
      <div className="rounded-2xl px-4 py-3 text-sm font-semibold" style={{ background: color.bg, color: color.fg }}>
        {course.grade}학년 · {DAYS[course.day]}요일 {toLabel(course.start_min)} ~ {toLabel(course.end_min)}
      </div>
      <ul className="space-y-2 text-sm">
        <li className="flex items-center gap-2 text-slate-700">
          <User className="size-4 text-slate-400" />
          {course.professor || '담당 교수 미정'}
        </li>
        <li className="flex items-center gap-2 text-slate-700">
          <MapPin className="size-4 text-slate-400" />
          {course.room || '강의실 미정'}
        </li>
      </ul>
      <ErrorText>{error}</ErrorText>
      {isAdmin && (
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => void remove()}>
            <Trash2 className="size-4" />
            삭제
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            <Pencil className="size-4" />
            수정
          </Button>
        </div>
      )}
    </div>
  )
}

function CourseForm({ initial, professors, onSaved }: { initial: Partial<Course>; professors: string[]; onSaved: () => void }) {
  const [form, setForm] = useState({
    grade: initial.grade ?? 1,
    title: initial.title ?? '',
    professor: initial.professor ?? '',
    room: initial.room ?? '',
    day: initial.day ?? 0,
    start_min: initial.start_min ?? 540,
    end_min: initial.end_min ?? 630,
    color: initial.color ?? '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.title.trim()) return setError('과목 이름을 입력해 주세요.')
    if (form.end_min <= form.start_min) return setError('끝나는 시간이 시작 시간보다 늦어야 해요.')
    setSaving(true)
    const row = {
      grade: form.grade,
      title: form.title.trim(),
      professor: form.professor.trim() || null,
      room: form.room.trim() || null,
      day: form.day,
      start_min: form.start_min,
      end_min: form.end_min,
      color: form.color || null,
    }
    const { error: saveError } = initial.id
      ? await db().from('timetable_courses').update(row).eq('id', initial.id)
      : await db().from('timetable_courses').insert(row)
    setSaving(false)
    if (saveError) setError(toKoreanError(saveError))
    else onSaved()
  }

  const preview = colorOf({ title: form.title || '과목', color: form.color || null })

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="학년">
          <select className={inputClass} value={form.grade} onChange={(e) => setForm({ ...form, grade: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((g) => (
              <option key={g} value={g}>
                {g}학년
              </option>
            ))}
          </select>
        </Field>
        <Field label="요일">
          <select className={inputClass} value={form.day} onChange={(e) => setForm({ ...form, day: Number(e.target.value) })}>
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}요일
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="과목 이름">
        <input className={inputClass} value={form.title} maxLength={40} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="시작">
          <select className={inputClass} value={form.start_min} onChange={(e) => setForm({ ...form, start_min: Number(e.target.value) })}>
            {TIME_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {toLabel(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="끝">
          <select className={inputClass} value={form.end_min} onChange={(e) => setForm({ ...form, end_min: Number(e.target.value) })}>
            {TIME_OPTIONS.filter((t) => t > form.start_min).map((t) => (
              <option key={t} value={t}>
                {toLabel(t)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="담당 교수">
          <input className={inputClass} list="professor-names" value={form.professor} maxLength={30} onChange={(e) => setForm({ ...form, professor: e.target.value })} />
          <datalist id="professor-names">
            {professors.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
        <Field label="강의실">
          <input className={inputClass} value={form.room} maxLength={30} placeholder="공학1관 201호" onChange={(e) => setForm({ ...form, room: e.target.value })} />
        </Field>
      </div>
      <Field label="색">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setForm({ ...form, color: '' })}
            className={`h-8 rounded-full px-3 text-xs font-semibold ring-1 ${form.color === '' ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-black/10'}`}
          >
            자동
          </button>
          {COLOR_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              aria-label={COLORS[key].label}
              onClick={() => setForm({ ...form, color: key })}
              style={{ background: COLORS[key].bg }}
              className={`size-8 rounded-full ring-offset-2 transition ${form.color === key ? 'ring-2 ring-ink' : 'ring-1 ring-black/5'}`}
            />
          ))}
        </div>
      </Field>
      <div className="rounded-xl px-3 py-2 text-sm font-bold" style={{ background: preview.bg, color: preview.fg }}>
        {form.title || '미리보기'} <span className="font-medium opacity-80">· {DAYS[form.day]} {toLabel(form.start_min)}~{toLabel(form.end_min)}</span>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end pt-1">
        <Button type="submit" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </Button>
      </div>
    </form>
  )
}
