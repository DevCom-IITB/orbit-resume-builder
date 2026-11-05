import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getShared, postSharedComment, type ReviewComment } from '../../lib/api'

/** Public review page: the PDF and a comment box. No sign-in. */
export default function SharedReview() {
    const { token = '' } = useParams()
    const [data, setData] = useState<{
        title: string
        pdfUrl: string
        allowComments: boolean
    } | null>(null)
    const [comments, setComments] = useState<ReviewComment[]>([])
    const [error, setError] = useState<string | null>(null)
    const [name, setName] = useState(() => {
        try {
            return localStorage.getItem('orbit:reviewer') ?? ''
        } catch {
            return ''
        }
    })
    const [text, setText] = useState('')
    const [sending, setSending] = useState(false)

    useEffect(() => {
        getShared(token)
            .then((d) => {
                setData({
                    title: d.title,
                    pdfUrl: d.pdfUrl,
                    allowComments: d.allowComments,
                })
                setComments(d.comments)
            })
            .catch((err) => {
                setError(
                    err?.response?.status === 404
                        ? 'This link has expired or was turned off.'
                        : 'Could not open this resume right now.'
                )
            })
    }, [token])

    const send = async () => {
        setSending(true)
        setError(null)
        try {
            const c = await postSharedComment(token, name.trim(), text.trim())
            setComments((cur) => [...cur, c])
            setText('')
            try {
                localStorage.setItem('orbit:reviewer', name.trim())
            } catch {
                /* private mode: fine */
            }
        } catch (err) {
            const e = err as { response?: { data?: { error?: string } } }
            setError(e.response?.data?.error ?? 'Could not post your comment.')
        } finally {
            setSending(false)
        }
    }

    if (error && !data) return <p style={{ padding: 32 }}>{error}</p>
    if (!data) return <p style={{ padding: 32 }}>Loading…</p>

    return (
        <div className="review-page">
            <header>
                <h1>{data.title}</h1>
                <p>
                    You are reviewing this resume. Only people with this link
                    can see it.
                </p>
            </header>
            <div className="review-body">
                <iframe title="Resume" src={`${data.pdfUrl}#toolbar=0`} />
                <aside>
                    <h2>Comments ({comments.length})</h2>
                    <ul>
                        {comments.map((c) => (
                            <li key={c.id}>
                                <strong>{c.authorName}</strong>
                                <p>{c.text}</p>
                            </li>
                        ))}
                    </ul>
                    {data.allowComments ? (
                        <form
                            onSubmit={(e) => {
                                e.preventDefault()
                                void send()
                            }}
                        >
                            <label>
                                Your name
                                <input
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    maxLength={80}
                                    required
                                />
                            </label>
                            <label>
                                Comment
                                <textarea
                                    value={text}
                                    onChange={(e) => setText(e.target.value)}
                                    maxLength={1000}
                                    rows={4}
                                    required
                                    placeholder="What would make this stronger?"
                                />
                            </label>
                            {error && <p className="err">{error}</p>}
                            <button
                                type="submit"
                                disabled={
                                    sending || !name.trim() || !text.trim()
                                }
                            >
                                {sending ? 'Sending…' : 'Post comment'}
                            </button>
                        </form>
                    ) : (
                        <p>Comments are turned off for this link.</p>
                    )}
                </aside>
            </div>
        </div>
    )
}
