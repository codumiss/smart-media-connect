import { ArrowLeft, ArrowRight, CalendarDays, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Avatar, Button, Card, ErrorText, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { dDayLabel, daysUntil, formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

type Status = 'todo' | 'doing' | 'done'

type Task = {
  id: string
  title: string
  status: Status
  assignee_id: string | null
  due_on: string | null
  created_at: string
}

export type TaskMember = { user_id: string; name: string }

const COLUMNS: { status: Status; label: string; tone: string }[] = [
  { status: 'todo', label: '할 일', tone: 'bg-slate-400' },
  { status: 'doing', label: '진행 중', tone: 'bg-brand-500' },
  { status: 'done', label: '완료', tone: 'bg-signal' },
]
const ORDER: Status[] = ['todo', 'doing', 'done']

/**
 * 팀룸 할 일 보드
 * - 할 일 / 진행 중 / 완료 세 칸, 화살표로 옮김
 * - 담당자·마감일 지정, 담당자에게 알림 (DB 트리거)
 * - 다른 팀원이 바꾸면 실시간으로 반영
 */
export function TeamTasks({ roomId, members }: { roomId: string; members: TaskMember[] }) {
  const { profile } = useAuth()
  const [tasks, setTasks] = useState<Task[]>([])
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [mineOnly, setMineOnly] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data } = await db()
      .from('team_tasks')
      .select('id, title, status, assignee_id, due_on, created_at')
      .eq('room_id', roomId)
      .order('created_at')
    setTasks((data as Task[] | null) ?? [])
  }, [roomId])

  useEffect(() => {
    const client = db()
    void load()
    const channel = client
      .channel(`tasks-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_tasks', filter: `room_id=eq.${roomId}` }, () => {
        void load()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'team_tasks' }, (payload) => {
        const oldId = (payload.old as { id?: string }).id
        if (oldId) setTasks((prev) => prev.filter((t) => t.id !== oldId))
      })
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  }, [roomId, load])

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return
    setError('')
    const { error: insertError } = await db()
      .from('team_tasks')
      .insert({ room_id: roomId, title: title.trim(), assignee_id: assignee || null, due_on: dueOn || null })
    if (insertError) {
      setError(toKoreanError(insertError))
      return
    }
    setTitle('')
    setDueOn('')
    await load()
  }

  async function update(id: string, values: Partial<Pick<Task, 'status' | 'assignee_id'>>) {
    // 화면 먼저 바꾸고 저장 (실패하면 다시 불러옴)
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...values } : t)))
    const { error: updateError } = await db().from('team_tasks').update(values).eq('id', id)
    if (updateError) {
      setError(toKoreanError(updateError))
      await load()
    }
  }

  async function remove(id: string) {
    setTasks((prev) => prev.filter((t) => t.id !== id))
    await db().from('team_tasks').delete().eq('id', id)
  }

  const nameOf = (userId: string | null) => members.find((m) => m.user_id === userId)?.name ?? null
  const visible = mineOnly ? tasks.filter((t) => t.assignee_id === profile?.id) : tasks
  const doneCount = tasks.filter((t) => t.status === 'done').length

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
          <input
            className={inputClass}
            placeholder="할 일 (예: 메인 화면 와이어프레임)"
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <select className={inputClass} value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="담당자">
            <option value="">담당자 없음</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.name}
                {m.user_id === profile?.id ? ' (나)' : ''}
              </option>
            ))}
          </select>
          <input type="date" className={inputClass} value={dueOn} onChange={(e) => setDueOn(e.target.value)} aria-label="마감일" />
          <Button type="submit" disabled={!title.trim()}>
            <Plus className="size-4" />
            추가
          </Button>
        </form>
        <div className="mt-2">
          <ErrorText>{error}</ErrorText>
        </div>
      </Card>

      <div className="flex items-center justify-between text-sm">
        <p className="num font-semibold text-sub">
          완료 {doneCount} / 전체 {tasks.length}
          {tasks.length > 0 && (
            <span className="ml-2 inline-block h-1.5 w-24 overflow-hidden rounded-full bg-black/5 align-middle">
              <span
                className="block h-full rounded-full bg-signal transition-[width] duration-500"
                style={{ width: `${(doneCount / tasks.length) * 100}%` }}
              />
            </span>
          )}
        </p>
        <label className="flex items-center gap-1.5 text-sub">
          <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} className="accent-brand-600" />내 할 일만
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = visible.filter((t) => t.status === col.status)
          return (
            <div key={col.status} className="rounded-card bg-white/60 p-3">
              <p className="flex items-center gap-2 px-1 pb-2 text-sm font-bold">
                <span className={`size-2 rounded-full ${col.tone}`} />
                {col.label}
                <span className="num text-sub">{items.length}</span>
              </p>
              <ul className="space-y-2">
                {items.length === 0 && <li className="rounded-2xl border border-dashed border-black/10 py-6 text-center text-xs text-sub">비어 있어요</li>}
                {items.map((t) => {
                  const idx = ORDER.indexOf(t.status)
                  const name = nameOf(t.assignee_id)
                  const overdue = t.due_on && t.status !== 'done' && daysUntil(t.due_on) < 0
                  return (
                    <li key={t.id} className="group animate-rise rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                      <p className={`text-sm font-semibold ${t.status === 'done' ? 'text-sub line-through' : ''}`}>{t.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                        <select
                          value={t.assignee_id ?? ''}
                          onChange={(e) => void update(t.id, { assignee_id: e.target.value || null })}
                          className="max-w-32 rounded-lg bg-tile px-1.5 py-1 text-xs outline-none"
                          aria-label="담당자 변경"
                        >
                          <option value="">담당자 없음</option>
                          {members.map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        {name && <Avatar name={name} size="sm" />}
                        {t.due_on && (
                          <span
                            className={[
                              'num inline-flex items-center gap-1 rounded-lg px-1.5 py-1 font-semibold',
                              overdue ? 'bg-red-50 text-red-600' : 'bg-tile text-sub',
                            ].join(' ')}
                            title={formatDate(t.due_on)}
                          >
                            <CalendarDays className="size-3" />
                            {t.status === 'done' ? formatDate(t.due_on) : dDayLabel(t.due_on)}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-1">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => void update(t.id, { status: ORDER[idx - 1] })}
                            className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs text-sub hover:bg-tile"
                          >
                            <ArrowLeft className="size-3" />
                            {COLUMNS[idx - 1].label}
                          </button>
                        )}
                        {idx < 2 && (
                          <button
                            type="button"
                            onClick={() => void update(t.id, { status: ORDER[idx + 1] })}
                            className="inline-flex items-center gap-0.5 rounded-lg bg-brand-50 px-1.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                          >
                            {COLUMNS[idx + 1].label}
                            <ArrowRight className="size-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="삭제"
                          onClick={() => void remove(t.id)}
                          className="ml-auto rounded-lg p-1 text-slate-300 hover:text-red-500"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </div>
  )
}
