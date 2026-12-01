/**
 * 팀룸 화상회의 입장 토큰 발급 (Vercel Serverless Function)
 *
 * 1) 요청 헤더의 Supabase 로그인 토큰으로 사용자를 확인하고
 * 2) 그 사용자가 해당 팀룸의 팀원인지 확인한 뒤
 * 3) LiveKit 방(team-<팀룸 id>) 입장 토큰을 만들어 돌려준다.
 *
 * 필요한 환경 변수 (Vercel 프로젝트 설정 / .env.local)
 *   LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (이미 있는 값 재사용)
 */
import { createClient } from '@supabase/supabase-js'
import { AccessToken } from 'livekit-server-sdk'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export async function POST(request: Request): Promise<Response> {
  const livekitUrl = process.env.LIVEKIT_URL
  const apiKey = process.env.LIVEKIT_API_KEY
  const apiSecret = process.env.LIVEKIT_API_SECRET
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY

  if (!livekitUrl || !apiKey || !apiSecret || !supabaseUrl || !supabaseAnonKey) {
    return json(500, { error: '화상회의 서버 설정(LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET)이 없어요.' })
  }

  const accessToken = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!accessToken) return json(401, { error: '로그인이 필요해요.' })

  const body = (await request.json().catch(() => null)) as { roomId?: unknown } | null
  const roomId = typeof body?.roomId === 'string' ? body.roomId : ''
  if (!/^[0-9a-f-]{36}$/i.test(roomId)) return json(400, { error: '잘못된 팀룸이에요.' })

  // 사용자 토큰으로 Supabase 에 접속 → RLS 가 그대로 적용됨
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: userData, error: userError } = await supabase.auth.getUser(accessToken)
  const user = userData?.user
  if (userError || !user) return json(401, { error: '로그인이 만료됐어요. 다시 로그인해 주세요.' })

  const { data: member } = await supabase
    .from('team_members')
    .select('user_id')
    .eq('room_id', roomId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!member) return json(403, { error: '이 팀룸의 팀원만 화상회의에 참여할 수 있어요.' })

  const { data: profile } = await supabase.from('profiles').select('name, nickname').eq('id', user.id).maybeSingle()
  const displayName = (profile as { name?: string; nickname?: string } | null)?.name || '팀원'

  const token = new AccessToken(apiKey, apiSecret, { identity: user.id, name: displayName, ttl: '3h' })
  token.addGrant({
    room: `team-${roomId}`,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  })

  return json(200, { token: await token.toJwt(), url: livekitUrl })
}
