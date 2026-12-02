import { db } from './supabase'

/** 채팅 첨부 최대 크기 (Supabase 버킷 설정과 같게) */
export const CHAT_FILE_MAX = 10 * 1024 * 1024
export const DEPT_PHOTO_MAX = 5 * 1024 * 1024

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

export type AttachmentType = 'image' | 'pdf'

export function attachmentTypeOf(file: File): AttachmentType | null {
  if (IMAGE_TYPES.includes(file.type)) return 'image'
  if (file.type === 'application/pdf') return 'pdf'
  return null
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

function extOf(file: File) {
  const fromName = file.name.split('.').pop()?.toLowerCase()
  if (fromName && /^[a-z0-9]{1,5}$/.test(fromName)) return fromName
  return file.type === 'application/pdf' ? 'pdf' : 'jpg'
}

/** 채팅방 폴더(방 id/...)에 파일 업로드 → 저장 경로 반환 */
export async function uploadChatFile(roomId: string, file: File) {
  const path = `${roomId}/${crypto.randomUUID()}.${extOf(file)}`
  const { error } = await db().storage.from('chat-files').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return path
}

export async function removeChatFile(path: string) {
  await db().storage.from('chat-files').remove([path])
}

// 비공개 파일 주소는 1시간짜리 서명 URL 로 열고, 같은 화면에서는 재사용
const signedCache = new Map<string, { url: string; expires: number }>()

export async function chatFileUrl(path: string) {
  const cached = signedCache.get(path)
  if (cached && cached.expires > Date.now()) return cached.url
  const { data, error } = await db().storage.from('chat-files').createSignedUrl(path, 3600)
  if (error || !data) throw error ?? new Error('파일 주소를 만들지 못했어요.')
  signedCache.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 })
  return data.signedUrl
}

/** 교수진·학생회 사진 업로드 (관리자만, 공개 버킷) → 공개 주소 반환 */
export async function uploadDeptPhoto(folder: 'professors' | 'council', file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('PNG, JPG, WEBP 사진만 올릴 수 있어요.')
  if (file.size > DEPT_PHOTO_MAX) throw new Error('사진은 5MB 이하만 올릴 수 있어요.')
  const path = `${folder}/${crypto.randomUUID()}.${extOf(file)}`
  const { error } = await db().storage.from('dept-photos').upload(path, file, { contentType: file.type })
  if (error) throw error
  return db().storage.from('dept-photos').getPublicUrl(path).data.publicUrl
}
