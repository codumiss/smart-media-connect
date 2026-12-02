import { FileText, Paperclip, SendHorizontal, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { formatTime } from '../../lib/format'
import {
  CHAT_FILE_MAX,
  attachmentTypeOf,
  chatFileUrl,
  formatBytes,
  removeChatFile,
  uploadChatFile,
  type AttachmentType,
} from '../../lib/storage'
import { db } from '../../lib/supabase'
import { ProfileModal } from '../ProfileModal'
import { ReportButton } from '../ReportButton'
import { Avatar } from '../ui'

type Message = {
  id: string
  room_id: string
  body: string
  is_anonymous: boolean
  author_id: string | null
  anon_label: string | null
  is_hidden: boolean
  created_at: string
  attachment_path: string | null
  attachment_name: string | null
  attachment_type: AttachmentType | null
  attachment_size: number | null
}

const MESSAGE_COLUMNS =
  'id, room_id, body, is_anonymous, author_id, anon_label, is_hidden, created_at, attachment_path, attachment_name, attachment_type, attachment_size'

/** 사진·파일만 보낼 때 자동으로 들어가는 본문 (채팅 목록 미리보기용, 말풍선에는 안 보임) */
const attachmentBody = (type: AttachmentType, name: string) => `${type === 'image' ? '[사진]' : '[파일]'} ${name}`.slice(0, 2000)

/**
 * 채팅 화면 (소통방, 1:1, 팀 채팅 공용)
 * - 새 메시지는 Supabase Realtime 으로 바로 들어옴
 * - 익명방은 이름 대신 '익명1', '익명2' 로 표시. 내 메시지는 오른쪽
 */
export function ChatRoom({ roomId, className = '' }: { roomId: string; className?: string }) {
  const { profile } = useAuth()
  const [messages, setMessages] = useState<Message[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [mine, setMine] = useState<Set<string>>(new Set())
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  // 첨부할 사진 미리보기 주소 (바뀌거나 화면을 나가면 해제)
  useEffect(() => {
    if (!file || file.type === 'application/pdf') {
      setPreview(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const listRef = useRef<HTMLDivElement | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const namesRef = useRef(names)
  useEffect(() => {
    namesRef.current = names
  }, [names])

  const loadNames = useCallback(async (ids: (string | null)[]) => {
    const missing = [...new Set(ids.filter((v): v is string => !!v && !(v in namesRef.current)))]
    if (missing.length === 0) return
    const { data } = await db().from('profiles').select('id, name').in('id', missing)
    const rows = (data as { id: string; name: string }[] | null) ?? []
    setNames((prev) => ({ ...prev, ...Object.fromEntries(rows.map((r) => [r.id, r.name])) }))
  }, [])

  useEffect(() => {
    let active = true
    const client = db()

    async function load() {
      const { data, error: loadError } = await client
        .from('messages')
        .select(MESSAGE_COLUMNS)
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(150)
      if (!active) return
      if (loadError) setError(toKoreanError(loadError))
      const list = ((data as Message[] | null) ?? []).reverse()
      setMessages(list)
      void loadNames(list.map((m) => m.author_id))
      if (list.length > 0) {
        const { data: own } = await client
          .from('content_authors')
          .select('target_id')
          .eq('target_type', 'message')
          .eq('author_id', profile?.id ?? '')
          .in(
            'target_id',
            list.map((m) => m.id),
          )
        if (active) setMine(new Set(((own as { target_id: string }[] | null) ?? []).map((r) => r.target_id)))
      }
    }
    void load()

    const channel = client
      .channel(`messages-${roomId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
        (payload) => {
          const message = payload.new as Message
          setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
          void loadNames([message.author_id])
        },
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const oldId = (payload.old as { id?: string }).id
        if (oldId) setMessages((prev) => prev.filter((m) => m.id !== oldId))
      })
      .subscribe()

    return () => {
      active = false
      void client.removeChannel(channel)
    }
  }, [roomId, loadNames, profile?.id])

  // 보고 있는 방은 읽음 처리 (채팅 목록의 안 읽은 수)
  useEffect(() => {
    if (document.visibilityState !== 'visible') return
    void db()
      .rpc('mark_chat_read', { p_room_id: roomId })
      .then(({ error: readError }) => {
        if (readError) console.warn('[chat] 읽음 처리 실패', readError.message)
      })
  }, [roomId, messages.length])

  // 새 메시지가 오면 맨 아래로
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  function pickFile(next: File | undefined | null) {
    if (!next) return
    const type = attachmentTypeOf(next)
    if (!type) {
      setError('사진(PNG·JPG·GIF·WEBP)과 PDF 파일만 올릴 수 있어요.')
      return
    }
    if (next.size > CHAT_FILE_MAX) {
      setError(`파일은 ${formatBytes(CHAT_FILE_MAX)} 이하만 올릴 수 있어요.`)
      return
    }
    setError('')
    setFile(next)
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    pickFile(event.dataTransfer.files[0])
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    const typed = text.trim()
    if ((!typed && !file) || sending) return
    setSending(true)
    setError('')

    let attachment: { attachment_path: string; attachment_name: string; attachment_type: AttachmentType; attachment_size: number } | null = null
    if (file) {
      const type = attachmentTypeOf(file)
      if (!type) {
        setSending(false)
        return
      }
      try {
        const path = await uploadChatFile(roomId, file)
        attachment = { attachment_path: path, attachment_name: file.name.slice(0, 200), attachment_type: type, attachment_size: file.size }
      } catch (uploadError) {
        setSending(false)
        setError(toKoreanError(uploadError as { message?: string }))
        return
      }
    }

    const body = typed || (attachment ? attachmentBody(attachment.attachment_type, attachment.attachment_name) : '')
    const { data, error: sendError } = await db()
      .from('messages')
      .insert({ room_id: roomId, body, ...(attachment ?? {}) })
      .select(MESSAGE_COLUMNS)
      .single()
    setSending(false)
    if (sendError || !data) {
      if (attachment) void removeChatFile(attachment.attachment_path)
      setError(toKoreanError(sendError))
      return
    }
    const message = data as Message
    setText('')
    setFile(null)
    setMine((prev) => new Set(prev).add(message.id))
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
  }

  async function remove(id: string) {
    if (!window.confirm('메시지를 삭제할까요?')) return
    const { error: deleteError } = await db().from('messages').delete().eq('id', id)
    if (deleteError) setError(toKoreanError(deleteError))
    else setMessages((prev) => prev.filter((m) => m.id !== id))
  }

  // 사진·파일만 보낸 메시지는 말풍선 없이 첨부만 표시
  const showOnlyAttachment = (m: Message) =>
    !!m.attachment_path && !!m.attachment_type && !m.is_hidden && m.body === attachmentBody(m.attachment_type, m.attachment_name ?? '')

  const isMine = (m: Message) => mine.has(m.id) || (!!m.author_id && m.author_id === profile?.id)

  return (
    <>
    <div
      className={`relative flex flex-col overflow-hidden rounded-card bg-white ${className}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={onDrop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-[20px] border-2 border-dashed border-brand-500 bg-brand-50/90 text-sm font-semibold text-brand-700">
          여기에 놓으면 사진·PDF가 첨부돼요
        </div>
      )}
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && (
          <p className="py-10 text-center text-sm text-slate-400">첫 메시지를 보내 보세요.</p>
        )}
        {messages.map((m, i) => {
          const me = isMine(m)
          const name = m.is_anonymous ? (m.anon_label ?? '익명') : m.author_id ? (names[m.author_id] ?? '…') : '탈퇴한 회원'
          const prev = messages[i - 1]
          const sameAuthor =
            prev && (prev.is_anonymous ? prev.anon_label === m.anon_label : prev.author_id === m.author_id)
          return (
            <div key={m.id} className={`group flex animate-rise gap-2 ${me ? 'flex-row-reverse' : ''}`}>
              {!me &&
                (sameAuthor ? (
                  <span className="w-7 shrink-0" />
                ) : m.author_id ? (
                  <button type="button" aria-label={`${name} 프로필`} onClick={() => setProfileId(m.author_id)} className="shrink-0 self-start">
                    <Avatar name={name} size="sm" />
                  </button>
                ) : (
                  <Avatar name={name} size="sm" muted={m.is_anonymous} />
                ))}
              <div className={`flex max-w-[78%] flex-col ${me ? 'items-end' : 'items-start'}`}>
                {!me && !sameAuthor && <span className="mb-1 text-xs text-slate-500">{name}</span>}
                {m.attachment_path && m.attachment_type && !m.is_hidden && (
                  <div className={`mb-1 flex items-end gap-1.5 ${me ? 'flex-row-reverse' : ''}`}>
                    <ChatAttachment
                      path={m.attachment_path}
                      type={m.attachment_type}
                      name={m.attachment_name ?? '첨부 파일'}
                      size={m.attachment_size}
                      me={me}
                    />
                    {showOnlyAttachment(m) && (
                      <button
                        type="button"
                        aria-label="메시지 메뉴"
                        onClick={() => setSelectedId((v) => (v === m.id ? null : m.id))}
                        className="shrink-0 text-[10px] text-slate-400"
                      >
                        {formatTime(m.created_at)}
                      </button>
                    )}
                  </div>
                )}
                <div className={`items-end gap-1.5 ${me ? 'flex-row-reverse' : ''} ${showOnlyAttachment(m) ? 'hidden' : 'flex'}`}>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId((v) => (v === m.id ? null : m.id))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setSelectedId((v) => (v === m.id ? null : m.id))
                    }}
                    className={[
                      'cursor-pointer rounded-[18px] px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap',
                      me ? 'rounded-br-md bg-brand-600 text-white' : 'rounded-bl-md bg-tile text-ink',
                      m.is_hidden ? 'opacity-50' : '',
                    ].join(' ')}
                  >
                    {m.body}
                  </span>
                  <span className="shrink-0 text-[10px] text-slate-400">{formatTime(m.created_at)}</span>
                </div>
                {/* 메시지를 누르면(PC 는 마우스를 올리면) 신고·삭제 버튼 표시 */}
                <div className={`mt-0.5 gap-2 group-hover:flex ${selectedId === m.id ? 'flex' : 'hidden'}`}>
                  {me ? (
                    <button
                      type="button"
                      onClick={() => void remove(m.id)}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="size-3" />
                      삭제
                    </button>
                  ) : (
                    <ReportButton targetType="message" targetId={m.id} />
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {error && <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>}

      {file && (
        <div className="flex items-center gap-2 border-t border-black/5 bg-tile px-4 py-2 text-sm">
          {file.type === 'application/pdf' ? (
            <FileText className="size-4 shrink-0 text-red-500" />
          ) : (
            preview && <img src={preview} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
          )}
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="shrink-0 text-xs text-slate-400">{formatBytes(file.size)}</span>
          <button type="button" aria-label="첨부 취소" onClick={() => setFile(null)} className="rounded-lg p-1 text-slate-400 hover:bg-black/5">
            <X className="size-4" />
          </button>
        </div>
      )}

      <form onSubmit={send} className="flex items-end gap-2 border-t border-black/5 p-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
          className="hidden"
          onChange={(e) => {
            pickFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button
          type="button"
          aria-label="사진·파일 첨부"
          title="사진·PDF 첨부 (최대 10MB)"
          onClick={() => fileInputRef.current?.click()}
          className="grid size-11 shrink-0 place-items-center rounded-2xl text-slate-500 transition hover:bg-tile hover:text-brand-600 active:scale-90"
        >
          <Paperclip className="size-5" />
        </button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter 전송, Shift+Enter 줄바꿈 (한글 조합 중에는 전송하지 않음)
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder="메시지 입력"
          className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl bg-tile px-4 py-3 text-base outline-none focus:bg-white focus:ring-2 focus:ring-brand-100 md:text-sm"
        />
        <button
          type="submit"
          aria-label="보내기"
          disabled={(!text.trim() && !file) || sending}
          className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-600 text-white transition active:scale-90 disabled:bg-black/5 disabled:text-slate-400"
        >
          {sending ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <SendHorizontal className="size-5" />}
        </button>
      </form>
    </div>
    {profileId && <ProfileModal userId={profileId} onClose={() => setProfileId(null)} />}
    </>
  )
}

/** 말풍선 위 첨부: 사진은 썸네일, PDF는 파일 카드. 누르면 새 탭에서 열림 */
function ChatAttachment({
  path,
  type,
  name,
  size,
  me,
}: {
  path: string
  type: AttachmentType
  name: string
  size: number | null
  me: boolean
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    chatFileUrl(path)
      .then((u) => {
        if (active) setUrl(u)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [path])

  if (type === 'image') {
    return (
      <a
        href={url ?? undefined}
        target="_blank"
        rel="noreferrer"
        className="block overflow-hidden rounded-2xl bg-tile ring-1 ring-black/5"
        aria-label={`${name} 크게 보기`}
      >
        {url ? (
          <img src={url} alt={name} loading="lazy" className="max-h-72 w-auto max-w-[min(16rem,60vw)] object-cover" />
        ) : (
          <div className="grid h-40 w-56 place-items-center text-xs text-slate-400">{failed ? '사진을 불러오지 못했어요' : '불러오는 중…'}</div>
        )}
      </a>
    )
  }

  return (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noreferrer"
      className={`flex w-64 max-w-[70vw] items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 transition hover:brightness-95 ${
        me ? 'bg-brand-50 ring-brand-100' : 'bg-white ring-black/10'
      }`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-50 text-[11px] font-extrabold text-red-600">PDF</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-ink">{name}</span>
        <span className="block text-xs text-slate-500">
          {size ? formatBytes(size) : ''} · {failed ? '열 수 없음' : url ? '눌러서 열기' : '준비 중…'}
        </span>
      </span>
    </a>
  )
}
