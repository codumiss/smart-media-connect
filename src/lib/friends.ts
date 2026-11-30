import { db } from './supabase'
import type { MemberType } from './types'

export type PublicProfile = {
  id: string
  name: string
  nickname: string
  grade: number | null
  member_type: MemberType
  handle: string
}

export type Friendship = {
  id: string
  requester_id: string
  addressee_id: string
  status: 'pending' | 'accepted'
}

export const PUBLIC_PROFILE_COLUMNS = 'id, name, nickname, grade, member_type, handle'

/** 나와 상대 사이의 친구 관계 (RLS 로 내가 포함된 행만 조회됨) */
export async function fetchFriendship(otherId: string) {
  const { data } = await db()
    .from('friendships')
    .select('id, requester_id, addressee_id, status')
    .or(`requester_id.eq.${otherId},addressee_id.eq.${otherId}`)
    .maybeSingle()
  return data as Friendship | null
}

export const sendFriendRequest = (userId: string) => db().rpc('send_friend_request', { p_user_id: userId })
export const acceptFriendRequest = (id: string) => db().rpc('accept_friend_request', { p_id: id })
/** 신청 취소 · 거절 · 친구 끊기 */
export const removeFriendship = (id: string) => db().from('friendships').delete().eq('id', id)

/** 수락된 친구 목록 (이름순) */
export async function fetchFriends(myId: string) {
  const { data, error } = await db()
    .from('friendships')
    .select(
      'requester_id, requester:profiles!friendships_requester_id_fkey(id, name, nickname, grade, member_type, handle), addressee:profiles!friendships_addressee_id_fkey(id, name, nickname, grade, member_type, handle)',
    )
    .eq('status', 'accepted')
  if (error) console.error('[friends] 친구 목록 조회 실패', error)
  const rows =
    (data as unknown as { requester_id: string; requester: PublicProfile | null; addressee: PublicProfile | null }[] | null) ?? []
  return rows
    .flatMap((r) => (r.requester_id === myId ? r.addressee : r.requester) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
}
