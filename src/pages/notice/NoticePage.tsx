import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Megaphone, Pencil, Pin, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, EmptyState, ErrorText, Field, Modal, PageHeader, Spinner, Tabs, inputClass } from '../../components/ui'
import { toKoreanError } from '../../lib/errors'
import { dDayLabel, formatDate, toDateKey } from '../../lib/format'
import {
  MY_SCHEDULE_STYLE,
  SCHEDULE_CATEGORY,
  isOnDate,
  itemStyle,
  mergeSchedules,
  type Announcement,
  type CalendarItem,
  type MySchedule,
  type Schedule,
} from '../../lib/schedule'
import { db } from '../../lib/supabase'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export default function NoticePage() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'calendar' ? 'calendar' : 'notice'
  const openId = params.get('id')
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [mySchedules, setMySchedules] = useState<MySchedule[]>([])
  const [loading, setLoading] = useState(true)

  const loadMine = useCallback(async () => {
    const { data } = await db().from('my_schedules').select('id, title, description, starts_on, ends_on').order('starts_on')
    setMySchedules((data as MySchedule[] | null) ?? [])
  }, [])

  useEffect(() => {
    const client = db()
    void Promise.all([
      client
        .from('announcements')
        .select('id, title, body, is_pinned, created_at, updated_at')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false }),
      client
        .from('schedules')
        .select('id, title, description, category, starts_on, ends_on, announcement_id')
        .order('starts_on'),
      loadMine(),
    ]).then(([a, s]) => {
      setAnnouncements((a.data as Announcement[] | null) ?? [])
      setSchedules((s.data as Schedule[] | null) ?? [])
      setLoading(false)
    })
  }, [loadMine])

  const showAnnouncement = (id: string) => setParams({ id })

  return (
    <section>
      <PageHeader title="학과 일정" description="학과 공지사항과 학사 일정, 내 일정" icon={CalendarDays} />
      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={(value) => setParams(value === 'calendar' ? { tab: 'calendar' } : {})}
          items={[
            { value: 'notice', label: '공지사항' },
            { value: 'calendar', label: '캘린더' },
          ]}
        />
      </div>
      <div className="mt-4">
        {loading ? (
          <Spinner />
        ) : tab === 'notice' ? (
          <AnnouncementList
            items={announcements}
            openId={openId}
            onToggle={(id) => setParams(id === openId ? {} : { id })}
            schedules={schedules}
          />
        ) : (
          <Calendar
            schedules={schedules}
            mySchedules={mySchedules}
            onChangeMine={loadMine}
            onOpenAnnouncement={showAnnouncement}
          />
        )}
      </div>
    </section>
  )
}

function AnnouncementList({
  items,
  openId,
  onToggle,
  schedules,
}: {
  items: Announcement[]
  openId: string | null
  onToggle: (id: string) => void
  schedules: Schedule[]
}) {
  if (items.length === 0) {
    return (
      <Card>
        <EmptyState icon={Megaphone} title="등록된 공지가 없어요." />
      </Card>
    )
  }
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-slate-100">
        {items.map((item, i) => {
          const open = item.id === openId
          const linked = schedules.filter((s) => s.announcement_id === item.id)
          return (
            <li key={item.id} className="animate-rise" style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
              <button
                type="button"
                onClick={() => onToggle(item.id)}
                aria-expanded={open}
                className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-tile md:px-5"
              >
                {item.is_pinned ? (
                  <Pin className="size-4 shrink-0 fill-current text-brand-600" />
                ) : (
                  <Megaphone className="size-4 shrink-0 text-slate-300" />
                )}
                <span className={`min-w-0 flex-1 truncate ${item.is_pinned ? 'font-semibold' : 'font-medium'}`}>
                  {item.title}
                </span>
                <span className="shrink-0 text-xs text-slate-400">{formatDate(item.created_at)}</span>
                <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
              </button>
              <div
                className={`grid transition-[grid-template-rows] duration-300 ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
              >
                <div className="overflow-hidden">
                  <div className="px-4 pb-5 md:px-5 md:pl-12">
                    <p className="leading-relaxed whitespace-pre-wrap text-slate-700">{item.body}</p>
                    {linked.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {linked.map((s) => (
                          <span
                            key={s.id}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium ${SCHEDULE_CATEGORY[s.category].chip}`}
                          >
                            <CalendarDays className="size-3.5" />
                            {s.title} · {formatDate(s.starts_on)} ({dDayLabel(s.starts_on)})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

type CalendarFilter = 'all' | 'dept' | 'mine'

function Calendar({
  schedules,
  mySchedules,
  onChangeMine,
  onOpenAnnouncement,
}: {
  schedules: Schedule[]
  mySchedules: MySchedule[]
  onChangeMine: () => Promise<void>
  onOpenAnnouncement: (id: string) => void
}) {
  const todayKey = toDateKey(new Date())
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selected, setSelected] = useState(todayKey)
  const [filter, setFilter] = useState<CalendarFilter>('all')
  // 'new' 는 추가, MySchedule 은 수정, null 은 닫힘
  const [editing, setEditing] = useState<MySchedule | 'new' | null>(null)
  const visible = useMemo(
    () => mergeSchedules(filter === 'mine' ? [] : schedules, filter === 'dept' ? [] : mySchedules),
    [filter, schedules, mySchedules],
  )

  async function removeMine(id: string) {
    if (!window.confirm('내 일정을 삭제할까요?')) return
    const { error } = await db().from('my_schedules').delete().eq('id', id)
    if (error) {
      window.alert(toKoreanError(error))
      return
    }
    await onChangeMine()
  }

  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const start = new Date(first)
    start.setDate(1 - first.getDay())
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [month])

  const move = (diff: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + diff, 1))
  const selectedItems = visible.filter((s) => isOnDate(s, selected))
  const upcoming = visible.filter((s) => (s.ends_on ?? s.starts_on) >= todayKey).slice(0, 5)

  return (
    <>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <Tabs
        value={filter}
        onChange={setFilter}
        items={[
          { value: 'all', label: '전체' },
          { value: 'dept', label: '학과 일정' },
          { value: 'mine', label: '내 일정' },
        ]}
      />
      <Button onClick={() => setEditing('new')}>
        <Plus className="size-4" />
        내 일정 추가
      </Button>
    </div>
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Card className="p-4 md:p-5">
        <div className="flex items-center justify-between">
          <button type="button" aria-label="이전 달" onClick={() => move(-1)} className="rounded-lg p-1.5 hover:bg-slate-100">
            <ChevronLeft className="size-5" />
          </button>
          <p className="font-bold">
            {month.getFullYear()}년 {month.getMonth() + 1}월
          </p>
          <button type="button" aria-label="다음 달" onClick={() => move(1)} className="rounded-lg p-1.5 hover:bg-slate-100">
            <ChevronRight className="size-5" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-7 text-center text-xs font-medium text-slate-400">
          {WEEKDAYS.map((w, i) => (
            <span key={w} className={i === 0 ? 'text-red-400' : i === 6 ? 'text-blue-400' : ''}>
              {w}
            </span>
          ))}
        </div>
        <div key={month.toISOString()} className="mt-1 grid animate-page grid-cols-7 gap-0.5">
          {days.map((d) => {
            const key = toDateKey(d)
            const inMonth = d.getMonth() === month.getMonth()
            const items = visible.filter((s) => isOnDate(s, key))
            const isToday = key === todayKey
            const isSelected = key === selected
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelected(key)}
                className={[
                  'flex aspect-square flex-col items-center rounded-xl pt-1.5 text-sm transition md:aspect-auto md:h-16',
                  isSelected ? 'bg-brand-600 text-white' : 'hover:bg-slate-100',
                  inMonth ? '' : 'opacity-30',
                ].join(' ')}
              >
                <span
                  className={[
                    'grid size-6 place-items-center rounded-full text-[13px]',
                    isToday && !isSelected ? 'bg-brand-100 font-bold text-brand-700' : '',
                  ].join(' ')}
                >
                  {d.getDate()}
                </span>
                <span className="mt-1 flex gap-0.5">
                  {items.slice(0, 3).map((s) => (
                    <span
                      key={s.id}
                      className={`size-1.5 rounded-full ${isSelected ? 'bg-white' : itemStyle(s).dot}`}
                    />
                  ))}
                </span>
              </button>
            )
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500">
          {[...Object.values(SCHEDULE_CATEGORY), MY_SCHEDULE_STYLE].map((c) => (
            <span key={c.label} className="inline-flex items-center gap-1">
              <span className={`size-2 rounded-full ${c.dot}`} />
              {c.label}
            </span>
          ))}
        </div>
      </Card>

      <div className="space-y-4">
        <Card className="p-4 md:p-5">
          <p className="font-semibold">{formatDate(selected)}</p>
          {selectedItems.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">일정이 없어요.</p>
          ) : (
            <ul key={selected} className="mt-3 space-y-2">
              {selectedItems.map((s) => (
                <ScheduleItem key={s.id} schedule={s} onOpenAnnouncement={onOpenAnnouncement} onEdit={setEditing} onRemove={removeMine} />
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-4 md:p-5">
          <p className="font-semibold">다가오는 일정</p>
          {upcoming.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">예정된 일정이 없어요.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {upcoming.map((s) => (
                <ScheduleItem key={s.id} schedule={s} onOpenAnnouncement={onOpenAnnouncement} onEdit={setEditing} onRemove={removeMine} showDate />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
    {editing && (
      <MyScheduleModal
        target={editing === 'new' ? null : editing}
        defaultDate={selected}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null)
          // '학과 일정'만 보는 중이면 방금 저장한 일정이 안 보이므로 전체로 전환
          if (filter === 'dept') setFilter('all')
          await onChangeMine()
        }}
      />
    )}
    </>
  )
}

/** 내 일정 추가·수정 창 */
function MyScheduleModal({
  target,
  defaultDate,
  onClose,
  onSaved,
}: {
  target: MySchedule | null
  defaultDate: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [form, setForm] = useState({
    title: target?.title ?? '',
    description: target?.description ?? '',
    startsOn: target?.starts_on ?? defaultDate,
    endsOn: target?.ends_on ?? '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.title.trim() || !form.startsOn) return
    if (form.endsOn && form.endsOn < form.startsOn) {
      setError('종료일은 시작일보다 빠를 수 없어요.')
      return
    }
    setBusy(true)
    const values = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      starts_on: form.startsOn,
      ends_on: form.endsOn || null,
    }
    const { error: saveError } = target
      ? await db().from('my_schedules').update(values).eq('id', target.id)
      : await db().from('my_schedules').insert(values)
    setBusy(false)
    if (saveError) {
      setError(toKoreanError(saveError))
      return
    }
    await onSaved()
  }

  return (
    <Modal title={target ? '내 일정 수정' : '내 일정 추가'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="일정 이름" hint="내 일정은 나만 볼 수 있어요">
          <input className={inputClass} maxLength={100} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="시작일">
            <input type="date" className={inputClass} value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />
          </Field>
          <Field label="종료일 (선택)">
            <input
              type="date"
              className={inputClass}
              min={form.startsOn || undefined}
              value={form.endsOn}
              onChange={(e) => setForm({ ...form, endsOn: e.target.value })}
            />
          </Field>
        </div>
        <Field label="메모 (선택)">
          <input
            className={inputClass}
            maxLength={500}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" disabled={busy || !form.title.trim() || !form.startsOn}>
            {target ? '수정' : '추가'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function ScheduleItem({
  schedule: s,
  onOpenAnnouncement,
  onEdit,
  onRemove,
  showDate = false,
}: {
  schedule: CalendarItem
  onOpenAnnouncement: (id: string) => void
  onEdit: (schedule: MySchedule) => void
  onRemove: (id: string) => Promise<void>
  showDate?: boolean
}) {
  const cat = itemStyle(s)
  return (
    <li className="flex animate-rise gap-3 rounded-xl bg-tile p-3">
      <span className={`mt-1.5 size-2 shrink-0 rounded-full ${cat.dot}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{s.title}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          <span className={`mr-1 rounded px-1.5 py-0.5 font-semibold ${cat.chip}`}>{s.mine ? cat.label : `학과 · ${cat.label}`}</span>
          {showDate && ` · ${formatDate(s.starts_on)}${s.ends_on && s.ends_on !== s.starts_on ? ` ~ ${formatDate(s.ends_on)}` : ''}`}
        </p>
        {s.description && <p className="mt-1 text-xs text-slate-600">{s.description}</p>}
        {s.mine && (
          <span className="mt-1 flex gap-1">
            <button type="button" aria-label="내 일정 수정" onClick={() => onEdit(s)} className="p-1 text-slate-400 hover:text-slate-700">
              <Pencil className="size-3.5" />
            </button>
            <button type="button" aria-label="내 일정 삭제" onClick={() => void onRemove(s.id)} className="p-1 text-slate-400 hover:text-red-500">
              <Trash2 className="size-3.5" />
            </button>
          </span>
        )}
        {!s.mine && s.announcement_id && (
          <button
            type="button"
            onClick={() => onOpenAnnouncement(s.announcement_id!)}
            className="mt-1 text-xs font-semibold text-brand-600"
          >
            관련 공지 보기
          </button>
        )}
      </div>
      <span className="shrink-0 text-xs font-semibold text-slate-500">{dDayLabel(s.starts_on)}</span>
    </li>
  )
}
