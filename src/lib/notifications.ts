export type Notification = {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  is_read: boolean
  created_at: string
}

export const NOTIFICATION_COLUMNS = 'id, type, title, body, link, is_read, created_at'

/** 알림 벨과 알림 페이지 중 한쪽에서 읽음·삭제하면 다른 쪽도 다시 불러오게 알림 */
const CHANGED = 'smc:notifications-changed'

export const emitNotificationsChanged = () => window.dispatchEvent(new Event(CHANGED))

export function onNotificationsChanged(handler: () => void) {
  window.addEventListener(CHANGED, handler)
  return () => window.removeEventListener(CHANGED, handler)
}
