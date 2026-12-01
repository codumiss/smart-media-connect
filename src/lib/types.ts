/** DB 테이블 구조는 supabase/migrations 의 SQL 이 기준입니다. */

export type Role = 'student' | 'admin'

/** 학생(재학·졸업) 외에는 관리자 승인이 필요함. manager 는 승인되면 role 이 admin 이 됨 */
export type MemberType = 'student' | 'staff' | 'manager' | 'general'
export type Approval = 'pending' | 'approved' | 'rejected'

const MEMBER_TYPE_LABEL: Record<Exclude<MemberType, 'student'>, string> = {
  staff: '관계자',
  manager: '관리자',
  general: '일반 회원',
}

/** 이름 옆에 보여줄 회원 구분 (학년 · 졸업생 · 관계자 · 관리자 · 일반 회원) */
export function memberLabel(member: { grade: number | null; member_type: MemberType } | null | undefined) {
  if (!member) return ''
  if (member.member_type !== 'student') return MEMBER_TYPE_LABEL[member.member_type]
  return member.grade ? `${member.grade}학년` : '졸업생'
}

export type Profile = {
  id: string
  name: string
  nickname: string
  grade: number | null
  avatar_url: string | null
  role: Role
  member_type: MemberType
  approval: Approval
  created_at: string
}

export type ReportTargetType = 'post' | 'comment' | 'message'
export type ReportReason = 'abuse' | 'spam' | 'sexual' | 'privacy' | 'etc'
export type ReportStatus = 'pending' | 'resolved' | 'dismissed'

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  abuse: '욕설·비방',
  spam: '도배·광고',
  sexual: '음란·선정성',
  privacy: '개인정보 노출',
  etc: '기타',
}

export const REPORT_TARGET_LABEL: Record<ReportTargetType, string> = {
  post: '게시글',
  comment: '댓글',
  message: '채팅',
}

export type Report = {
  id: string
  target_type: ReportTargetType
  target_id: string
  reason: ReportReason
  detail: string | null
  reporter_id: string
  status: ReportStatus
  handled_by: string | null
  handled_at: string | null
  created_at: string
}
