import { Building2, Camera, Check, GraduationCap, MapPin, Pencil, Phone, Plus, School, Trash2, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Card, ErrorText, Field, Modal, PageHeader, Spinner, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { toKoreanError } from '../../lib/errors'
import { uploadDeptPhoto } from '../../lib/storage'
import { db } from '../../lib/supabase'

type Professor = {
  id: string
  name: string
  position: string
  role_badge: string | null
  affiliation: string | null
  lab: string | null
  phone: string | null
  fields: string | null
  photo_url: string | null
  sort_order: number
}

type CouncilMember = {
  id: string
  section: string
  section_order: number
  position: string
  name: string | null
  grade: number | null
  photo_url: string | null
  sort_order: number
}

/** 교수님마다 다른 색 (사진이 없을 때 이니셜 배경) */
const TONES = ['bg-brand-100 text-brand-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800', 'bg-violet-100 text-violet-700', 'bg-rose-100 text-rose-700']

export default function AboutPage() {
  const { isAdmin } = useAuth()
  const [professors, setProfessors] = useState<Professor[]>([])
  const [council, setCouncil] = useState<CouncilMember[]>([])
  const [loading, setLoading] = useState(true)
  const [editMode, setEditMode] = useState(false)
  const [openProf, setOpenProf] = useState<Professor | null>(null)
  const [editProf, setEditProf] = useState<Partial<Professor> | null>(null)
  const [editMember, setEditMember] = useState<Partial<CouncilMember> | null>(null)

  const load = useCallback(async () => {
    const client = db()
    const [profRes, councilRes] = await Promise.all([
      client
        .from('dept_professors')
        .select('id, name, position, role_badge, affiliation, lab, phone, fields, photo_url, sort_order')
        .order('sort_order')
        .order('created_at'),
      client
        .from('council_members')
        .select('id, section, section_order, position, name, grade, photo_url, sort_order')
        .order('section_order')
        .order('sort_order'),
    ])
    setProfessors((profRes.data as Professor[] | null) ?? [])
    setCouncil((councilRes.data as CouncilMember[] | null) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // 학생회: 부서(section)별로 묶기. 맨 앞 부서(회장단)는 조직도 꼭대기
  const sections = useMemo(() => {
    const map = new Map<string, CouncilMember[]>()
    for (const m of council) map.set(m.section, [...(map.get(m.section) ?? []), m])
    return [...map.entries()].map(([name, members]) => ({ name, order: members[0].section_order, members }))
  }, [council])
  const [top, ...branches] = sections

  const nextSectionOrder = sections.length ? Math.max(...sections.map((s) => s.order)) + 1 : 0

  return (
    <section>
      <PageHeader
        title="학과 소개"
        description="스마트미디어학과 교수진과 학생회를 소개해요"
        icon={School}
        action={
          isAdmin && (
            <Button variant={editMode ? 'primary' : 'secondary'} onClick={() => setEditMode((v) => !v)}>
              {editMode ? <Check className="size-4" /> : <Pencil className="size-4" />}
              {editMode ? '편집 끝내기' : '편집'}
            </Button>
          )
        }
      />

      {/* 학과 한 줄 소개 */}
      <div className="mt-5 flex items-center gap-4 overflow-hidden rounded-card bg-hero p-5 text-white md:p-7">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-white/70 md:text-sm">전주대학교 소프트웨어융합대학</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-[-0.03em] md:text-3xl">스마트미디어학과</h2>
          <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold md:text-sm">
            <span className="rounded-full bg-white/15 px-3 py-1">교수진 {professors.length}명</span>
            <span className="rounded-full bg-white/15 px-3 py-1">학생회 {sections.length}개 조직</span>
          </div>
        </div>
        <img src="/images/mascot.png" alt="" className="-my-4 w-24 shrink-0 md:w-32" />
      </div>

      {editMode && (
        <p className="mt-3 rounded-2xl bg-star/30 px-4 py-2.5 text-sm font-medium text-amber-900">
          편집 중이에요. 카드를 눌러 이름·직책·사진을 바꾸고, + 버튼으로 새로 추가할 수 있어요.
        </p>
      )}

      {loading ? (
        <Spinner />
      ) : (
        <>
          {/* ---------- 교수진 ---------- */}
          <h2 className="mt-8 flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em]">
            <GraduationCap className="size-5 text-brand-600" />
            교수진
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {professors.map((p, i) => (
              <ProfessorCard
                key={p.id}
                professor={p}
                tone={TONES[i % TONES.length]}
                editMode={editMode}
                onOpen={() => (editMode ? setEditProf(p) : setOpenProf(p))}
              />
            ))}
            {editMode && (
              <AddTile label="교수 추가" onClick={() => setEditProf({ position: '교수', affiliation: '소프트웨어융합대학 스마트미디어학과', sort_order: professors.length + 1 })} />
            )}
          </div>

          {/* ---------- 학생회 조직도 ---------- */}
          <h2 className="mt-10 flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em]">
            <Users className="size-5 text-brand-600" />
            학생회 조직도
          </h2>

          {sections.length === 0 ? (
            <Card className="mt-3 p-6 text-center text-sm text-sub">
              {isAdmin ? '편집을 눌러 학생회 조직을 추가해 보세요.' : '학생회 정보가 곧 올라와요.'}
            </Card>
          ) : (
            <div className="mt-3 rounded-card bg-white p-4 md:p-6">
              {/* 꼭대기: 회장단 */}
              <div className="flex flex-col items-center">
                <span className="rounded-full bg-ink px-3 py-1 text-xs font-bold text-white">{top.name}</span>
                <div className="mt-3 flex flex-wrap justify-center gap-3">
                  {top.members.map((m) => (
                    <MemberCard key={m.id} member={m} large editMode={editMode} onClick={() => editMode && setEditMember(m)} />
                  ))}
                  {editMode && <AddTile small label="추가" onClick={() => setEditMember({ section: top.name, section_order: top.order, sort_order: top.members.length + 1 })} />}
                </div>
              </div>

              {branches.length > 0 && (
                <>
                  {/* 연결선 */}
                  <div className="mx-auto h-6 w-px bg-black/15" />
                  <div className="relative hidden md:block">
                    <div
                      className="mx-auto h-px bg-black/15"
                      style={{ width: `${((branches.length - 1) / branches.length) * 100}%` }}
                    />
                  </div>
                  <div
                    className="grid gap-3 md:gap-4"
                    style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${branches.length > 4 ? 9 : 10}rem), 1fr))` }}
                  >
                    {branches.map((section) => (
                      <div key={section.name} className="flex flex-col items-center">
                        <div className="hidden h-4 w-px bg-black/15 md:block" />
                        <div className="w-full rounded-3xl bg-tile p-3">
                          <p className="text-center text-sm font-extrabold">{section.name}</p>
                          <div className="mt-2 space-y-2">
                            {section.members.map((m) => (
                              <MemberCard key={m.id} member={m} editMode={editMode} onClick={() => editMode && setEditMember(m)} />
                            ))}
                            {editMode && (
                              <AddTile small label="추가" onClick={() => setEditMember({ section: section.name, section_order: section.order, sort_order: section.members.length + 1 })} />
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {editMode && (
                <div className="mt-5 flex justify-center">
                  <Button variant="secondary" onClick={() => setEditMember({ section: '', section_order: nextSectionOrder, sort_order: 1 })}>
                    <Plus className="size-4" />
                    부서 추가
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {openProf && (
        <Modal title={`${openProf.name} ${openProf.position}`} onClose={() => setOpenProf(null)}>
          <ProfessorDetail professor={openProf} />
        </Modal>
      )}
      {editProf && (
        <Modal title={editProf.id ? '교수 정보 수정' : '교수 추가'} onClose={() => setEditProf(null)}>
          <ProfessorForm
            initial={editProf}
            onDone={() => {
              setEditProf(null)
              void load()
            }}
          />
        </Modal>
      )}
      {editMember && (
        <Modal title={editMember.id ? '학생회 정보 수정' : editMember.section ? `${editMember.section}에 추가` : '부서 추가'} onClose={() => setEditMember(null)}>
          <MemberForm
            initial={editMember}
            sections={sections.map((s) => ({ name: s.name, order: s.order }))}
            nextSectionOrder={nextSectionOrder}
            onDone={() => {
              setEditMember(null)
              void load()
            }}
          />
        </Modal>
      )}
    </section>
  )
}

function Photo({ url, name, className, tone }: { url: string | null; name: string; className: string; tone: string }) {
  return url ? (
    <img src={url} alt={`${name} 사진`} className={`${className} object-cover`} />
  ) : (
    <span className={`${className} grid place-items-center font-extrabold ${tone}`}>{name.slice(0, 1) || '?'}</span>
  )
}

function ProfessorCard({ professor: p, tone, editMode, onOpen }: { professor: Professor; tone: string; editMode: boolean; onOpen: () => void }) {
  const fields = (p.fields ?? '').split('/').map((f) => f.trim()).filter(Boolean)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex animate-rise flex-col rounded-card bg-white p-4 text-left transition hover:-translate-y-0.5 hover:shadow-float md:p-5 ${editMode ? 'outline-2 outline-dashed outline-brand-200' : ''}`}
    >
      <div className="flex items-center gap-3.5">
        <Photo url={p.photo_url} name={p.name} tone={tone} className="size-16 shrink-0 rounded-2xl text-2xl" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-lg font-extrabold tracking-[-0.02em]">{p.name}</p>
            <span className="text-sm text-sub">{p.position}</span>
          </div>
          {p.role_badge && <span className="mt-1 inline-block rounded-full bg-star px-2.5 py-0.5 text-[11px] font-bold text-amber-950">{p.role_badge}</span>}
        </div>
        {editMode && <Pencil className="ml-auto size-4 shrink-0 text-brand-600" />}
      </div>
      <ul className="mt-3 space-y-1 text-sm text-slate-600">
        {p.lab && (
          <li className="flex items-center gap-2">
            <MapPin className="size-3.5 text-slate-400" />
            {p.lab}
          </li>
        )}
        {p.phone && (
          <li className="flex items-center gap-2">
            <Phone className="size-3.5 text-slate-400" />
            {p.phone}
          </li>
        )}
      </ul>
      {fields.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {fields.slice(0, 4).map((f) => (
            <span key={f} className="rounded-full bg-tile px-2.5 py-1 text-xs font-medium text-slate-600">
              {f}
            </span>
          ))}
          {fields.length > 4 && <span className="rounded-full px-1.5 py-1 text-xs text-slate-400">+{fields.length - 4}</span>}
        </div>
      )}
    </button>
  )
}

function ProfessorDetail({ professor: p }: { professor: Professor }) {
  const fields = (p.fields ?? '').split('/').map((f) => f.trim()).filter(Boolean)
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <Photo url={p.photo_url} name={p.name} tone={TONES[0]} className="size-20 shrink-0 rounded-3xl text-3xl" />
        <div>
          {p.role_badge && <span className="inline-block rounded-full bg-star px-2.5 py-0.5 text-xs font-bold text-amber-950">{p.role_badge}</span>}
          <p className="mt-1 text-sm text-sub">{p.affiliation}</p>
        </div>
      </div>
      <dl className="grid grid-cols-[4.5rem_1fr] gap-y-2 text-sm">
        <dt className="flex items-center gap-1.5 text-slate-400">
          <Building2 className="size-3.5" />
          연구실
        </dt>
        <dd>{p.lab || '-'}</dd>
        <dt className="flex items-center gap-1.5 text-slate-400">
          <Phone className="size-3.5" />
          전화
        </dt>
        <dd>{p.phone ? <a href={`tel:${p.phone}`} className="text-brand-600 hover:underline">{p.phone}</a> : '-'}</dd>
      </dl>
      {fields.length > 0 && (
        <div>
          <p className="text-sm font-semibold">강의 분야</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {fields.map((f) => (
              <span key={f} className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                {f}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function MemberCard({ member: m, large = false, editMode, onClick }: { member: CouncilMember; large?: boolean; editMode: boolean; onClick: () => void }) {
  const name = m.name?.trim() || '미정'
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!editMode}
      className={[
        'flex items-center gap-3 rounded-2xl bg-white text-left transition',
        large ? 'min-w-44 px-4 py-3 ring-1 ring-black/10' : 'w-full px-3 py-2.5',
        editMode ? 'cursor-pointer outline-2 outline-dashed outline-brand-200 hover:outline-brand-500' : 'cursor-default',
      ].join(' ')}
    >
      <Photo
        url={m.photo_url}
        name={m.name?.trim() || m.position}
        tone={m.name ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-400'}
        className={`${large ? 'size-12 text-lg' : 'size-9 text-sm'} shrink-0 rounded-full`}
      />
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-brand-600">{m.position}</span>
        <span className={`block truncate font-bold ${large ? 'text-base' : 'text-sm'} ${m.name ? 'text-ink' : 'text-slate-400'}`}>
          {name}
          {m.grade && m.name ? <span className="ml-1 text-xs font-medium text-slate-400">{m.grade}학년</span> : null}
        </span>
      </span>
    </button>
  )
}

function AddTile({ label, onClick, small = false }: { label: string; onClick: () => void; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-brand-200 font-semibold text-brand-600 transition hover:border-brand-500 hover:bg-brand-50 ${
        small ? 'w-full px-3 py-2 text-xs' : 'min-h-40 rounded-card text-sm'
      }`}
    >
      <Plus className="size-4" />
      {label}
    </button>
  )
}

function PhotoInput({ url, onChange, folder }: { url: string | null; onChange: (url: string | null) => void; folder: 'professors' | 'council' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="flex items-center gap-3">
      {url ? <img src={url} alt="" className="size-14 rounded-2xl object-cover" /> : <span className="grid size-14 place-items-center rounded-2xl bg-tile text-slate-400"><Camera className="size-5" /></span>}
      <div className="flex flex-col gap-1">
        <label className="cursor-pointer text-sm font-semibold text-brand-600 hover:underline">
          {busy ? '올리는 중…' : url ? '사진 바꾸기' : '사진 올리기'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setBusy(true)
              setError('')
              try {
                onChange(await uploadDeptPhoto(folder, file))
              } catch (err) {
                setError(toKoreanError(err as { message?: string }))
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
        {url && (
          <button type="button" onClick={() => onChange(null)} className="text-left text-xs text-slate-400 hover:text-red-500">
            사진 빼기
          </button>
        )}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  )
}

function ProfessorForm({ initial, onDone }: { initial: Partial<Professor>; onDone: () => void }) {
  const [form, setForm] = useState({
    name: initial.name ?? '',
    position: initial.position ?? '교수',
    role_badge: initial.role_badge ?? '',
    affiliation: initial.affiliation ?? '',
    lab: initial.lab ?? '',
    phone: initial.phone ?? '',
    fields: initial.fields ?? '',
    photo_url: initial.photo_url ?? null,
    sort_order: initial.sort_order ?? 0,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.name.trim()) return setError('이름을 입력해 주세요.')
    setSaving(true)
    const row = {
      name: form.name.trim(),
      position: form.position.trim() || '교수',
      role_badge: form.role_badge.trim() || null,
      affiliation: form.affiliation.trim() || null,
      lab: form.lab.trim() || null,
      phone: form.phone.trim() || null,
      fields: form.fields.trim() || null,
      photo_url: form.photo_url,
      sort_order: Number(form.sort_order) || 0,
    }
    const { error: saveError } = initial.id
      ? await db().from('dept_professors').update(row).eq('id', initial.id)
      : await db().from('dept_professors').insert(row)
    setSaving(false)
    if (saveError) setError(toKoreanError(saveError))
    else onDone()
  }

  async function remove() {
    if (!initial.id || !window.confirm(`${form.name} 교수님을 목록에서 뺄까요?`)) return
    const { error: deleteError } = await db().from('dept_professors').delete().eq('id', initial.id)
    if (deleteError) setError(toKoreanError(deleteError))
    else onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <PhotoInput url={form.photo_url} folder="professors" onChange={(url) => setForm({ ...form, photo_url: url })} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="이름">
          <input className={inputClass} value={form.name} maxLength={30} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="직위">
          <input className={inputClass} value={form.position} maxLength={20} placeholder="교수" onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="보직 배지" hint="예: 학과장 (없으면 비워 두기)">
          <input className={inputClass} value={form.role_badge} maxLength={20} onChange={(e) => setForm({ ...form, role_badge: e.target.value })} />
        </Field>
        <Field label="표시 순서">
          <input type="number" className={inputClass} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="소속">
        <input className={inputClass} value={form.affiliation} maxLength={60} onChange={(e) => setForm({ ...form, affiliation: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="연구실">
          <input className={inputClass} value={form.lab} maxLength={40} onChange={(e) => setForm({ ...form, lab: e.target.value })} />
        </Field>
        <Field label="전화번호">
          <input className={inputClass} value={form.phone} maxLength={30} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
      </div>
      <Field label="강의 분야" hint="/ 로 구분해서 입력">
        <textarea className={inputClass} rows={3} value={form.fields} maxLength={400} onChange={(e) => setForm({ ...form, fields: e.target.value })} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-between gap-2 pt-1">
        {initial.id ? (
          <Button variant="ghost" onClick={() => void remove()}>
            <Trash2 className="size-4" />
            삭제
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </Button>
      </div>
    </form>
  )
}

function MemberForm({
  initial,
  sections,
  nextSectionOrder,
  onDone,
}: {
  initial: Partial<CouncilMember>
  sections: { name: string; order: number }[]
  nextSectionOrder: number
  onDone: () => void
}) {
  const [form, setForm] = useState({
    section: initial.section ?? '',
    position: initial.position ?? '',
    name: initial.name ?? '',
    grade: initial.grade ?? 0,
    photo_url: initial.photo_url ?? null,
    sort_order: initial.sort_order ?? 1,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.section.trim()) return setError('부서 이름을 입력해 주세요. (예: 회장단, 기획부)')
    if (!form.position.trim()) return setError('직책을 입력해 주세요. (예: 부장, 부원)')
    setSaving(true)
    const existing = sections.find((s) => s.name === form.section.trim())
    const row = {
      section: form.section.trim(),
      section_order: existing ? existing.order : initial.section === form.section.trim() ? (initial.section_order ?? nextSectionOrder) : nextSectionOrder,
      position: form.position.trim(),
      name: form.name.trim() || null,
      grade: form.grade || null,
      photo_url: form.photo_url,
      sort_order: Number(form.sort_order) || 0,
    }
    const { error: saveError } = initial.id
      ? await db().from('council_members').update(row).eq('id', initial.id)
      : await db().from('council_members').insert(row)
    setSaving(false)
    if (saveError) setError(toKoreanError(saveError))
    else onDone()
  }

  async function remove() {
    if (!initial.id || !window.confirm('이 자리를 조직도에서 삭제할까요?')) return
    const { error: deleteError } = await db().from('council_members').delete().eq('id', initial.id)
    if (deleteError) setError(toKoreanError(deleteError))
    else onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <PhotoInput url={form.photo_url} folder="council" onChange={(url) => setForm({ ...form, photo_url: url })} />
      <Field label="부서" hint="새 이름을 쓰면 새 부서가 만들어져요">
        <input className={inputClass} list="council-sections" value={form.section} maxLength={20} placeholder="기획부" onChange={(e) => setForm({ ...form, section: e.target.value })} />
        <datalist id="council-sections">
          {sections.map((s) => (
            <option key={s.name} value={s.name} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="직책">
          <input className={inputClass} value={form.position} maxLength={20} placeholder="부장" onChange={(e) => setForm({ ...form, position: e.target.value })} />
        </Field>
        <Field label="이름" hint="비우면 '미정'으로 보여요">
          <input className={inputClass} value={form.name} maxLength={30} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="학년">
          <select className={inputClass} value={form.grade} onChange={(e) => setForm({ ...form, grade: Number(e.target.value) })}>
            <option value={0}>표시 안 함</option>
            {[1, 2, 3, 4].map((g) => (
              <option key={g} value={g}>
                {g}학년
              </option>
            ))}
          </select>
        </Field>
        <Field label="부서 안 순서">
          <input type="number" className={inputClass} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-between gap-2 pt-1">
        {initial.id ? (
          <Button variant="ghost" onClick={() => void remove()}>
            <Trash2 className="size-4" />
            삭제
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={saving}>
          {saving ? '저장 중…' : '저장'}
        </Button>
      </div>
    </form>
  )
}
