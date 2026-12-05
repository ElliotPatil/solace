import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {
  buildProviderRequest,
  createOpenRouterProvider,
  type CompanionInput,
} from './provider.js'

type Request = { method?: string; headers: Record<string,string|string[]|undefined>; body?: unknown }
type Response = { status: (code:number)=>Response; json: (body:unknown)=>void; setHeader: (name:string,value:string)=>void }

const WINDOW_MS = 60_000
const MAX_REQUESTS = 12
const requestCounts = new Map<string,{ count:number; resetAt:number }>()

function getAdminAuth() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    if (!raw) throw new Error('Firebase server authentication is not configured.')
    const serviceAccount = JSON.parse(raw)
    initializeApp({ credential: cert(serviceAccount) })
  }
  return getAuth()
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

export default async function handler(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'POST') { res.setHeader('Allow','POST'); return res.status(405).json({ error:'Method not allowed.' }) }
  const origin = req.headers.origin
  const host = req.headers['x-forwarded-host'] || req.headers.host
  if (typeof origin === 'string' && typeof host === 'string') {
    try { if (new URL(origin).host !== host) return res.status(403).json({ error:'Cross-origin requests are not allowed.' }) }
    catch { return res.status(403).json({ error:'Invalid request origin.' }) }
  }
  const contentLength = Number(req.headers['content-length'] || 0)
  if (contentLength > 24_000) return res.status(413).json({ error:'Request is too large.' })

  const authorization = req.headers.authorization
  const bearer = typeof authorization === 'string' ? authorization.match(/^Bearer (.+)$/i)?.[1] : undefined
  if (!bearer) return res.status(401).json({ error:'Sign in is required.' })

  let adminAuth
  try { adminAuth = getAdminAuth() }
  catch { return res.status(503).json({ error:'Server authentication is not configured yet.' }) }
  let uid: string
  try {
    const decoded = await adminAuth.verifyIdToken(bearer, true)
    uid = decoded.uid
  } catch {
    return res.status(401).json({ error:'Your session could not be verified. Please sign in again.' })
  }

  const now = Date.now()
  const bucket = requestCounts.get(uid)
  if (bucket && bucket.resetAt > now && bucket.count >= MAX_REQUESTS) return res.status(429).json({ error:'Please wait a moment before sending another message.' })
  if (!bucket || bucket.resetAt <= now) requestCounts.set(uid,{ count:1, resetAt:now+WINDOW_MS })
  else bucket.count += 1

  const body = req.body as Record<string,unknown> | null
  if (!body || typeof body !== 'object' || JSON.stringify(body).length > 24_000 || !text(body.message,4000) || !text(body.conversationId,100)) return res.status(400).json({ error:'The message is invalid.' })
  if (!Array.isArray(body.history) || body.history.length > 12) return res.status(400).json({ error:'Conversation history is invalid.' })
  for (const item of body.history) {
    if (!item || typeof item !== 'object') return res.status(400).json({ error:'Conversation history is invalid.' })
    const row = item as Record<string,unknown>
    if (!['user','assistant'].includes(String(row.role)) || typeof row.content !== 'string' || row.content.length > 4000) return res.status(400).json({ error:'Conversation history is invalid.' })
  }
  if (body.context !== undefined) {
    if (!Array.isArray(body.context) || body.context.length > 8) return res.status(400).json({ error:'Shared context is invalid.' })
    for (const item of body.context) {
      if (!item || typeof item !== 'object') return res.status(400).json({ error:'Shared context is invalid.' })
      const row = item as Record<string,unknown>
      if (row.privacy !== 'ai-readable' || !['memory','reflection','experience'].includes(String(row.kind)) || typeof row.title !== 'string' || row.title.length > 120 || typeof row.body !== 'string' || row.body.length > 4000 || typeof row.createdAt !== 'string' || row.createdAt.length > 40 || !Array.isArray(row.tags) || row.tags.length > 12 || row.tags.some(tag => typeof tag !== 'string' || tag.length > 40)) return res.status(400).json({ error:'Shared context is invalid.' })
    }
  }

  // Keep provider credentials and model selection on the server only.
  const model = process.env.OPENROUTER_MODEL
  if (!process.env.OPENROUTER_API_KEY || !model) {
    return res.status(503).json({ error:'The AI provider is not configured on the server yet.' })
  }

  // The client currently includes the latest message in history. Remove that
  // final copy because buildProviderRequest appends the current message itself.
  const receivedHistory = body.history as Array<{ role: 'user' | 'assistant'; content: string }>
  const history = receivedHistory.at(-1)?.role === 'user' &&
    receivedHistory.at(-1)?.content === body.message
      ? receivedHistory.slice(0, -1)
      : receivedHistory

  const input: CompanionInput = {
    message: body.message,
    history,
    context: (body.context ?? []) as CompanionInput['context'],
  }

  try {
    const provider = createOpenRouterProvider(model)
    const reply = await provider.generate(buildProviderRequest(input))
    return res.status(200).json({ reply })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The Companion could not respond right now.'
    return res.status(502).json({ error: message })
  }
}
