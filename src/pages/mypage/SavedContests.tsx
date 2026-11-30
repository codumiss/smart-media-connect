import { CalendarCheck, CalendarPlus, Star } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, EmptyState, ErrorText, Spinner } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { CONTEST_FIELD_LABEL, fetchCalendarContestIds, toggleContestCalendar, type Contest } from '../../lib/contest'
import { toKoreanError } from '../../lib/errors'
import { dDayLabel, formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

/** 관심 저장한 공모전 */
export function SavedContests() {
  const { profile } = useAuth()
  const userId = profile?.id
  const [contests, setContests] = useState<Contest[] | null>(null)
  const [inCalendar, setInCalendar] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!userId) return
    const [saved, calendar] = await Promise.all([
      db().from('contest_bookmarks').select('contests(*)').eq('user_id', userId),
      fetchCalendarContestIds(),
    ])
    if (saved.error) setError(toKoreanError(saved.error))
    const rows = (saved.data as unknown as { contests: Contest | null }[] | null) ?? []
    setContests(rows.flatMap((r) => r.contests ?? []).sort((a, b) => a.ends_on.localeCompare(b.ends_on)))
    setInCalendar(calendar)
  }, [userId])

  useEffect(() => {
    void load()
  }, [load])

  async function run(action: PromiseLike<{ error: unknown }>) {
    setError('')
    const { error: actionError } = await action
    if (actionError) setError(toKoreanError(actionError))
    await load()
  }

  if (!contests) return <Spinner />

  return (
    <div className="space-y-3">
      <ErrorText>{error}</ErrorText>
      <Card className="overflow-hidden">
        {contests.length === 0 ? (
          <EmptyState title="관심 저장한 공모전이 없어요. 공모전에서 별을 눌러 저장해 보세요." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {contests.map((c) => {
              const added = inCalendar.has(c.id)
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-3.5 md:px-5">
                  <Link to={`/contest?id=${c.id}`} className="min-w-0 flex-1 basis-48">
                    <span className="block truncate text-sm font-semibold">{c.title}</span>
                    <span className="num block text-xs text-slate-500">
                      {CONTEST_FIELD_LABEL[c.field]} · {formatDate(c.ends_on)} 마감 ({dDayLabel(c.ends_on)})
                    </span>
                  </Link>
                  <Button size="sm" variant="secondary" onClick={() => void run(toggleContestCalendar(c, added))}>
                    {added ? <CalendarCheck className="size-3.5 text-brand-600" /> : <CalendarPlus className="size-3.5" />}
                    {added ? '캘린더에서 빼기' : '캘린더 추가'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void run(db().from('contest_bookmarks').delete().eq('contest_id', c.id).eq('user_id', userId ?? ''))}
                  >
                    <Star className="size-3.5 fill-star text-star" />
                    관심 해제
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
