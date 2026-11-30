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
