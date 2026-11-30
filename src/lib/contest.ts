import { db } from './supabase'

export type ContestField = 'dev' | 'design' | 'video' | 'game' | 'ai' | 'hackathon' | 'startup' | 'education' | 'etc'

export type Contest = {
  id: string
  title: string
  host: string | null
  field: ContestField
  summary: string | null
  eligibility: string | null
  prize: string | null
  starts_on: string | null
  ends_on: string
  url: string | null
  created_at: string
}

export const CONTEST_FIELDS: { value: ContestField; label: string }[] = [
  { value: 'dev', label: '웹·앱 개발' },
  { value: 'design', label: 'UI/UX 디자인' },
  { value: 'video', label: '영상·콘텐츠' },
  { value: 'game', label: '게임' },
  { value: 'ai', label: 'AI·데이터' },
  { value: 'hackathon', label: '해커톤' },
  { value: 'startup', label: '창업·아이디어' },
  { value: 'education', label: '교육·부트캠프' },
  { value: 'etc', label: '기타' },
]

export const CONTEST_FIELD_LABEL = Object.fromEntries(CONTEST_FIELDS.map((f) => [f.value, f.label])) as Record<
  ContestField,
  string
>

/** 내 캘린더에 추가한 공모전 id */
export async function fetchCalendarContestIds() {
  const { data, error } = await db().from('my_schedules').select('contest_id').not('contest_id', 'is', null)
  if (error) console.error('[contest] 캘린더 조회 실패', error)
  return new Set(((data as { contest_id: string }[] | null) ?? []).map((r) => r.contest_id))
}

/** 접수 마감일을 내 일정에 추가하거나 빼기 */
export function toggleContestCalendar(contest: Pick<Contest, 'id' | 'title' | 'ends_on'>, added: boolean) {
  const table = db().from('my_schedules')
  return added
    ? table.delete().eq('contest_id', contest.id)
    : table.insert({
        title: `[공모전 마감] ${contest.title}`.slice(0, 100),
        starts_on: contest.ends_on,
        contest_id: contest.id,
      })
}
