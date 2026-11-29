import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Lock, Send, Sparkles, Trash2, ShieldCheck, MessageCircle, Plus } from 'lucide-react'
import { auth } from '../firebase'
import { getEntries, getCompanionConversations, saveCompanionConversation, deleteCompanionConversation, type Entry, type CompanionConversation, type CompanionMessage } from '../db'

type Props = { user: { getIdToken: () => Promise<string> } | null; entries: Entry[] }

function newId() { return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2) }

export default function AICompanionPage({ user, entries }: Props) {
  const [conversations, setConversations] = useState<CompanionConversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [includeContext, setIncludeContext] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    getCompanionConversations().then(items => {
      if (!alive) return
      setConversations(items)
      setActiveId(items[0]?.id ?? null)
    }).catch(() => { if (alive) setNotice('Conversations could not be loaded on this device.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const active = conversations.find(item => item.id === activeId) ?? null
  const eligibleEntries = useMemo(() => entries
    .filter(entry => entry.privacy === 'ai-readable')
    .sort((a,b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8)
    .map(entry => ({ title: entry.title.slice(0,120), body: entry.body.slice(0,900), kind: entry.kind, createdAt: entry.createdAt, tags: (entry.tags || []).slice(0,8).map(tag => tag.slice(0,40)) }))
    .filter(entry => entry.title || entry.body), [entries])

  async function persist(next: CompanionConversation[]) {
    setConversations(next)
    const current = next.find(item => item.id === activeId)
    if (current) await saveCompanionConversation(current)
  }

  function startConversation() {
    const item: CompanionConversation = { id: newId(), title: 'A new conversation', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }
    setConversations(current => [item, ...current])
    setActiveId(item.id)
    void saveCompanionConversation(item)
    setNotice('')
  }

  async function removeConversation(id: string) {
    await deleteCompanionConversation(id)
    const remaining = conversations.filter(item => item.id !== id)
    setConversations(remaining)
    if (activeId === id) setActiveId(remaining[0]?.id ?? null)
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || busy) return
    if (!user) { setNotice('Sign in to use the Companion. Your conversations remain stored on this device.'); return }
    let conversation = active
    if (!conversation) {
      conversation = { id: newId(), title: text.slice(0,48), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }
      setActiveId(conversation.id)
    }
    const userMessage: CompanionMessage = { id: newId(), role: 'user', content: text, createdAt: new Date().toISOString() }
    const nextConversation: CompanionConversation = { ...conversation, title: conversation.messages.length ? conversation.title : text.slice(0,48), updatedAt: new Date().toISOString(), messages: [...conversation.messages, userMessage] }
    const nextList = [nextConversation, ...conversations.filter(item => item.id !== nextConversation.id)]
    setConversations(nextList)
    await saveCompanionConversation(nextConversation)
    setDraft('')
    setBusy(true)
    setNotice('')
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/companion/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          message: text,
          conversationId: conversation.id,
          history: nextConversation.messages.slice(-12).map(message => ({ role: message.role, content: message.content })),
          context: includeContext ? eligibleEntries : [],
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'The Companion could not respond right now.')
      if (typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('The Companion returned an empty response.')
      const assistantMessage: CompanionMessage = { id: newId(), role: 'assistant', content: result.reply.slice(0,6000), createdAt: new Date().toISOString() }
      const completed = { ...nextConversation, updatedAt: new Date().toISOString(), messages: [...nextConversation.messages, assistantMessage] }
      setConversations(current => [completed, ...current.filter(item => item.id !== completed.id)])
      await saveCompanionConversation(completed)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The Companion could not respond right now.')
    } finally { setBusy(false) }
  }

  return <div className="content inner-page companion-page">
    <div className="inner-kicker">YOUR SPACE · OPTIONAL AI</div>
    <div className="companion-heading"><div><h1>A thoughtful conversation.</h1><p className="inner-description">A space to explore a thought, ask a question, or find a useful next step. You stay in control.</p></div><button className="new-button" type="button" onClick={startConversation}><Plus size={15}/> New chat</button></div>
    <div className="companion-privacy"><ShieldCheck size={16}/><span><strong>Private by default.</strong> Conversations are saved on this device. Journal context is off unless you turn it on. Private entries are never selected.</span></div>
    {!user && <div className="companion-notice"><Lock size={15}/> Sign in to use the Companion. Your existing local conversations remain on this device.</div>}
    <div className="companion-layout">
      <aside className="companion-sidebar"><div className="companion-sidebar-title">YOUR CONVERSATIONS</div>{loading?<p className="companion-empty-small">Loading…</p>:conversations.length===0?<p className="companion-empty-small">Your conversations will appear here.</p>:conversations.map(item=><div className={'companion-thread '+(activeId===item.id?'active':'')} key={item.id}><button type="button" onClick={()=>setActiveId(item.id)}><MessageCircle size={14}/><span>{item.title}</span></button><button type="button" aria-label="Delete conversation" onClick={()=>void removeConversation(item.id)}><Trash2 size={13}/></button></div>)}</aside>
      <section className="companion-chat" aria-label="AI Companion conversation">
        <div className="companion-messages">{active?.messages.length ? active.messages.map(message=><article className={'companion-message '+message.role} key={message.id}><span>{message.role==='user'?'YOU':'SOLACE'}</span><p>{message.content}</p></article>):<div className="companion-welcome"><div className="companion-orb"><Sparkles size={22}/></div><h2>Where would you like to begin?</h2><p>You don't need a perfectly formed question. Start with whatever is on your mind.</p><div className="companion-suggestions"><button type="button" onClick={()=>setDraft('Help me think through something that has been on my mind.')}>Think something through</button><button type="button" onClick={()=>setDraft('Help me find one small, useful next step.')}>Find a next step</button><button type="button" onClick={()=>setDraft('I want to explore an idea I am curious about.')}>Explore an idea</button></div></div>}
          {busy&&<div className="companion-typing"><i/><i/><i/><span>Thinking…</span></div>}
        </div>
        <div className="companion-composer-wrap">
          <label className="companion-context-toggle"><input type="checkbox" checked={includeContext} onChange={event=>setIncludeContext(event.target.checked)}/><span>Allow relevant AI-readable entries as context ({eligibleEntries.length} available)</span></label>
          {includeContext&&<p className="companion-context-note">Only up to 8 entries marked “AI-readable” will be shared for this request. Photos, audio, drafts, private entries and other journal content are excluded.</p>}
          <form className="companion-composer" onSubmit={sendMessage}><textarea value={draft} onChange={event=>setDraft(event.target.value)} rows={2} maxLength={4000} placeholder="Write what's on your mind…" aria-label="Your message"/><button type="submit" disabled={!draft.trim()||busy||!user} aria-label="Send message"><Send size={17}/></button></form>
          <div className="companion-composer-footer"><span><Lock size={11}/> Saved locally · {draft.length}/4000</span><span>AI responses require a configured provider</span></div>
        </div>
      </section>
    </div>
    {notice&&<div className="companion-notice" role="status">{notice}</div>}
    <p className="companion-disclaimer">Solace is a reflection tool, not a person or a substitute for trusted people or professional support.</p>
  </div>
}
