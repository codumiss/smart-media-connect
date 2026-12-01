import '@livekit/components-styles'
import { LiveKitRoom, VideoConference } from '@livekit/components-react'
import { Camera, Mic, MonitorUp, Video } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, ErrorText } from '../ui'
import { db } from '../../lib/supabase'

type Connection = { token: string; url: string }

/** 팀룸 화상회의: 카메라·마이크·화면 공유 (LiveKit) */
export default function VideoCall({ roomId, roomName }: { roomId: string; roomName: string }) {
  const [connection, setConnection] = useState<Connection | null>(null)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  async function join() {
    setJoining(true)
    setError('')
    try {
      const { data } = await db().auth.getSession()
      const accessToken = data.session?.access_token
      if (!accessToken) throw new Error('로그인이 필요해요.')

      const res = await fetch('/api/livekit-token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ roomId }),
      })
      const body = (await res.json().catch(() => ({}))) as Partial<Connection> & { error?: string }
      if (!res.ok || !body.token || !body.url) throw new Error(body.error ?? '화상회의에 연결하지 못했어요.')
      setConnection({ token: body.token, url: body.url })
    } catch (err) {
      setError(err instanceof Error ? err.message : '화상회의에 연결하지 못했어요.')
    } finally {
      setJoining(false)
    }
  }

  if (connection) {
    return (
      <div className="overflow-hidden rounded-card bg-ink" data-lk-theme="default">
        <LiveKitRoom
          serverUrl={connection.url}
          token={connection.token}
          connect
          audio
          video={false}
          onDisconnected={() => setConnection(null)}
          onError={(err) => setError(err.message)}
          className="h-[calc(100dvh-20rem)] min-h-96 md:h-[calc(100dvh-16rem)]"
        >
          <VideoConference />
        </LiveKitRoom>
      </div>
    )
  }

  return (
    <Card className="p-6 text-center md:p-10">
      <span className="mx-auto grid size-16 place-items-center rounded-[20px] bg-ink text-star">
        <Video className="size-8" />
      </span>
      <h2 className="mt-4 text-lg font-extrabold tracking-[-0.03em]">{roomName} 화상회의</h2>
      <p className="mt-1 text-sm text-sub">팀원들과 얼굴 보고 이야기하고, 내 화면을 실시간으로 공유해 보세요.</p>

      <ul className="mx-auto mt-5 grid max-w-md gap-2 text-left text-sm text-slate-600 sm:grid-cols-3">
        <li className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2.5">
          <Mic className="size-4 text-brand-600" />
          음성 대화
        </li>
        <li className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2.5">
          <Camera className="size-4 text-brand-600" />
          카메라
        </li>
        <li className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2.5">
          <MonitorUp className="size-4 text-brand-600" />
          화면 공유
        </li>
      </ul>

      <div className="mt-6 flex justify-center">
        <Button onClick={() => void join()} disabled={joining}>
          <Video className="size-4" />
          {joining ? '연결 중…' : '화상회의 참여'}
        </Button>
      </div>
      <div className="mt-3">
        <ErrorText>{error}</ErrorText>
      </div>
      <p className="mt-4 text-xs text-slate-400">
        마이크는 켜진 상태로, 카메라는 꺼진 상태로 들어가요. 화면 공유는 PC 브라우저에서만 쓸 수 있어요.
      </p>
    </Card>
  )
}
