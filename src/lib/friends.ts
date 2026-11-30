import { db } from './supabase'

export type PublicProfile = {
  id: string
  name: string
  nickname: string
  grade: number | null
  handle: string
}

export type Friendship = {
  id: string
  requester_id: string
  addressee_id: string
  status: 'pending' | 'accepted'
}

export const PUBLIC_PROFILE_COLUMNS = 'id, name, nickname, grade, handle'

export const HANDLE_PATTERN = /^[a-z0-9_]{4,20}$/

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
