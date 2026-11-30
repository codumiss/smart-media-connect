import { EyeOff, Heart, MessageCircle, NotebookText, PenLine, Search, Trophy, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, ErrorText, PageHeader, Spinner, Tabs, buttonClass } from '../../components/ui'
import { toKoreanError } from '../../lib/errors'
import { dDayLabel, timeAgo } from '../../lib/format'
import { db } from '../../lib/supabase'
import { OpenRooms } from './OpenRooms'
import { CATEGORIES, CATEGORY_LABEL, postAuthorName, type PostCategory, type PostRow } from './shared'

type ListRow = PostRow & { comments: { count: number }[]; post_likes: { count: number }[] }

/** 정보방: 카테고리별 글. '자유'에는 소통방이 함께 보임 */
export default function CommunityPage() {
  const [params, setParams] = useSearchParams()
  const category: PostCategory | 'all' = CATEGORIES.find((c) => c.value === params.get('category'))?.value ?? 'all'
  // 공모전 상세의 '모집 중인 팀 확인하기'로 들어오면 그 공모전의 모집 글만
  const contestId = category === 'recruit' ? params.get('contest') : null
  const [contestTitle, setContestTitle] = useState('')
  const [posts, setPosts] = useState<ListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    let query = db()
      .from('posts')
      .select(
        `id, category, title, body, is_anonymous, is_hidden, author_id, created_at, updated_at, author:profiles!posts_author_id_fkey(name, nickname), recruitments${contestId ? '!inner' : ''}(*), comments(count), post_likes(count)`,
      )
      .order('created_at', { ascending: false })
      .limit(100)
    if (category !== 'all') query = query.eq('category', category)
    if (contestId) query = query.eq('recruitments.contest_id', contestId)
    void query.then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) setError(toKoreanError(loadError))
      setPosts((data as unknown as ListRow[] | null) ?? [])
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [category, contestId])

  useEffect(() => {
    if (!contestId) return
    let active = true
    setContestTitle('')
    void db()
      .from('contests')
      .select('title')
      .eq('id', contestId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setContestTitle((data as { title: string } | null)?.title ?? '공모전')
      })
    return () => {
      active = false
    }
  }, [contestId])

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    if (!q) return posts
    return posts.filter((p) => `${p.title} ${p.body}`.toLowerCase().includes(q))
  }, [posts, keyword])

  const currentCategory = CATEGORIES.find((c) => c.value === category)

  return (
    <section>
      <PageHeader
        title="정보방"
        description={currentCategory?.description ?? '전공 및 학교생활 정보를 카테고리별로 공유해요'}
        icon={NotebookText}
        action={
          <Link
            to={`/community/new${category !== 'all' ? `?category=${category}${contestId ? `&contest=${contestId}` : ''}` : ''}`}
            className={buttonClass('primary')}
          >
            <PenLine className="size-4" />
            글쓰기
          </Link>
        }
      />

      <div className="mt-6">
        <Tabs
          title="카테고리 선택"
          value={category}
          onChange={(value) => setParams(value === 'all' ? {} : { category: value })}
          items={[{ value: 'all' as const, label: '전체' }, ...CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]}
        />
      </div>

      {contestId && (
        <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full bg-brand-50 py-1.5 pr-2 pl-3.5 text-sm font-semibold text-brand-700">
          <Trophy className="size-4 shrink-0" />
          <span className="truncate">{contestTitle} 모집 글</span>
          <button
            type="button"
            aria-label="전체 모집 글 보기"
            onClick={() => setParams({ category: 'recruit' })}
            className="shrink-0 rounded-full p-1 hover:bg-brand-100"
          >
            <X className="size-3.5" />
          </button>
        </p>
      )}

      {category === 'free' && (
        <div className="mt-5">
          <OpenRooms />
          <h2 className="mt-7 text-lg font-extrabold tracking-[-0.02em]">자유 글</h2>
        </div>
      )}

      <div className="relative mt-4">
        <Search className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="제목, 내용 검색"
          className="w-full rounded-2xl bg-white py-3 pr-3 pl-10 text-base outline-none focus:ring-2 focus:ring-brand-100 md:text-sm"
        />
      </div>

      <div className="mt-4">
        <ErrorText>{error}</ErrorText>
      </div>

      <div className="mt-2">
        {loading ? (
          <Spinner />
        ) : filtered.length === 0 ? (
          <div className="rounded-card bg-white">
          <EmptyState
            icon={NotebookText}
            title={keyword ? '검색 결과가 없어요.' : '아직 글이 없어요. 첫 글을 남겨 보세요.'}
            action={
              !keyword && (
                <Link to="/community/new" className={buttonClass('secondary', 'sm')}>
                  글쓰기
                </Link>
              )
            }
          />
          </div>
        ) : (
          <ul className="space-y-3">
            {filtered.map((post, i) => (
              <PostItem key={post.id} post={post} index={i} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function PostMeta({ post }: { post: ListRow }) {
  return (
    <div className="mt-2 flex items-center gap-3 text-xs text-sub">
      <span>{postAuthorName(post)}</span>
      <span>{timeAgo(post.created_at)}</span>
      <span className="num ml-auto inline-flex items-center gap-1">
        <Heart className="size-3.5" />
        {post.post_likes[0]?.count ?? 0}
      </span>
      <span className="num inline-flex items-center gap-1">
        <MessageCircle className="size-3.5" />
        {post.comments[0]?.count ?? 0}
      </span>
    </div>
  )
}

/** 글 상자: 모집 글도 같은 모양이고 모집 정보(상태·마감·분야)만 덧붙음 */
function PostItem({ post, index }: { post: ListRow; index: number }) {
  const rec = post.recruitments
  const open = rec?.status === 'open'
  const tags = (rec?.fields ?? '')
    .split(/[,·/]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 4)
  const info = [rec?.headcount ? `${rec.headcount}명 모집` : '', rec?.method ?? ''].filter(Boolean).join(' · ')
  return (
    <li className="animate-rise" style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
      <Link to={`/community/${post.id}`} className="block rounded-card bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-float md:p-5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-full bg-tile px-2.5 py-0.5 font-bold text-sub">{CATEGORY_LABEL[post.category]}</span>
          {rec && (
            <span className={`rounded-full px-2.5 py-0.5 font-bold ${open ? 'bg-star text-ink' : 'bg-black/10 text-sub'}`}>
              {open ? '모집중' : '모집 마감'}
            </span>
          )}
          {open && rec?.deadline && (
            <span className="num rounded-full bg-black/5 px-2.5 py-0.5 font-semibold text-sub">마감 {dDayLabel(rec.deadline)}</span>
          )}
          {post.is_hidden && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-red-600">
              <EyeOff className="size-3" />
              가려진 글
            </span>
          )}
        </div>
        <p className="mt-2 truncate text-[17px] font-bold tracking-[-0.01em]">{post.title}</p>
        <p className="mt-0.5 line-clamp-2 text-sm text-sub">{post.body}</p>
        {(tags.length > 0 || info) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            {tags.map((t) => (
              <span key={t} className="rounded-lg bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">
                {t}
              </span>
            ))}
            {info && <span className="num font-semibold text-sub">{info}</span>}
          </div>
        )}
        <PostMeta post={post} />
      </Link>
    </li>
  )
}
