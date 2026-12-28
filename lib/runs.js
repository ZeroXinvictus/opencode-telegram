const settings = require("../settings")
const telegram = require("./telegram")
const opencode = require("./opencode")
const views = require("./views")
const store = require("./store")
const media = require("./media")

const runs = new Map()
const hooks = {}

async function context(sessionId) {
  const usage = await opencode.request("GET", `/api/experimental/session/${sessionId}/context/usage`, { query: { topItems: 1 } }).catch(() => null)
  return usage && { used: usage.window.measured || usage.estimatedTotal, limit: usage.window.limit }
}

async function render(run) {
  if (!run.live) {
    const [html, rows] = views.run(run)
    return telegram.edit(run.chatId, run.messageId, html, rows)
  }
  if (run.status !== "running") return
  await queueCard(run)
  await telegram.draft(run.chatId, run.draftId, views.draft(run))
}

async function queueCard(run) {
  const [html, rows] = views.waiting(run)
  const signature = JSON.stringify([html, rows])
  if (signature === run.queueSignature || (!run.queueId && !run.pending.size)) return
  run.queueSignature = signature
  if (run.queueId) await telegram.edit(run.chatId, run.queueId, html, rows)
  else run.queueId = (await telegram.send(run.chatId, html, rows)).message_id
}

function paint(run, now) {
  const base = settings.telegram.editIntervalMs
  const wait = String(run.chatId).startsWith("-") ? Math.max(3500, base) : base
  const flush = () => {
    clearTimeout(run.timer)
    run.timer = null
    run.last = Date.now()
    run.painting = run.painting.then(() => render(run)).catch(error => console.error(error.message))
    return run.painting
  }
  if (now) return flush()
  if (!run.timer) run.timer = setTimeout(flush, Math.max(0, run.last + wait - Date.now()))
}

const typing = run => telegram.action(run.chatId, "typing")
const replying = id => id ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : {}

async function open(chatId, sessionId, prompt, replyTo) {
  const run = {
    chatId, sessionId, prompt, replyTo,
    status: "running",
    tools: new Map(),
    texts: new Map(),
    started: Date.now(),
    last: Date.now(),
    pending: new Map(),
    painting: Promise.resolve(),
    live: settings.telegram.liveMode !== "edit" && !String(chatId).startsWith("-"),
    draftId: Math.floor(Math.random() * 2000000000) + 1
  }
  runs.set(sessionId, run)
  await typing(run)
  if (run.live) {
    await telegram.draft(chatId, run.draftId, views.draft(run)).catch(error => {
      console.error(error.message)
      run.live = false
    })
  }
  if (!run.live) {
    const [html, rows] = views.run(run)
    run.messageId = (await telegram.send(chatId, html, rows, replying(replyTo))).message_id
    run.typing = setInterval(() => typing(run), 4500)
  }
  run.tick = setInterval(() => paint(run), run.live ? 5000 : 10000)
  return run
}

function remember(run) {
  const chat = store.chat(run.chatId, {})
  chat.undo = Object.fromEntries([...Object.entries(chat.undo || {}), [run.promptId, run.sessionId]].slice(-30))
  store.save()
}

async function close(run, status, error) {
  clearInterval(run.typing)
  clearInterval(run.tick)
  clearTimeout(run.timer)
  run.timer = null
  runs.delete(run.sessionId)
  run.status = status
  run.error = error
  run.note = ""
  run.ended = Date.now()
  if (run.promptId) remember(run)
  run.context = await context(run.sessionId)
  if (run.live) {
    await run.painting
    if (run.queueId) await telegram.edit(run.chatId, run.queueId, "<p><b>Antrean telah diproses</b></p>").catch(() => {})
    const [html, rows] = views.run(run)
    run.messageId = (await telegram.send(run.chatId, html, rows, replying(run.replyTo))).message_id
  } else await paint(run, true)
  const limit = settings.telegram.notifyAfterSeconds
  if (!run.live && limit && run.ended - run.started >= limit * 1000 && status !== "interrupted") {
    const label = status === "succeeded" ? "Tugas selesai" : "Tugas gagal"
    await telegram.send(run.chatId, `<p><b>${label}</b>  ·  ${views.clock(run.ended - run.started)}  ·  ${run.tools.size} langkah</p>`, [], { reply_parameters: { message_id: run.messageId, allow_sending_without_reply: true } })
  }
  const answer = [...run.texts.values()].join("\n\n")
  if (answer.length > 12000) await telegram.sendFile(run.chatId, "jawaban.md", answer, "Jawaban lengkap terlampir")
  media.sweep(run.chatId, run.sessionId).then(() => hooks.done?.(run)).catch(problem => console.error(problem.message))
}

function handle(type, data) {
  const run = runs.get(data.sessionID)
  if (!run) return
  const textKey = `${data.assistantMessageID}:${data.ordinal}`
  if (type === "session.text.delta") run.texts.set(textKey, (run.texts.get(textKey) || "") + data.delta)
  else if (type === "session.text.ended") run.texts.set(textKey, data.text)
  else if (type === "session.inbox.enqueued" && data.item.type === "user") run.promptId = run.promptId || data.inboxID
  else if (type === "session.inbox.delivered" && run.pending.has(data.inboxID)) {
    run.texts.set(data.inboxID, `> Instruksi tambahan: ${run.pending.get(data.inboxID).text.split("\n").join(" ")}`)
    run.pending.delete(data.inboxID)
  }
  else if (type === "session.inbox.cancelled") run.pending.delete(data.inboxID)
  else if (type === "session.reasoning.started") run.thinking = true
  else if (type === "session.step.started") run.note = ""
  else if (type === "session.retry.scheduled") run.note = `Percobaan ulang ke-${data.attempt}: ${views.clip(data.error.message, 160)}`
  else if (type === "session.compaction.started") run.note = "Meringkas konteks percakapan"
  else if (type === "session.tool.input.started") run.tools.set(data.id, { name: data.name, status: "running", target: "" })
  else if (type === "session.tool.called" && run.tools.has(data.id)) run.tools.get(data.id).target = views.toolTarget(data.input)
  else if (type === "session.tool.success" && run.tools.has(data.id)) {
    run.tools.get(data.id).status = "done"
    media.sweep(run.chatId, run.sessionId)
  }
  else if (type === "session.tool.failed" && run.tools.has(data.id)) run.tools.get(data.id).status = "failed"
  else if (type === "session.usage.updated") Object.assign(run, { tokens: data.tokens, cost: data.cost })
  else if (type === "session.execution.succeeded") return close(run, "succeeded")
  else if (type === "session.execution.failed") return close(run, "failed", data.error.message)
  else if (type === "session.execution.interrupted") return close(run, "interrupted")
  else return
  paint(run)
}

async function recover() {
  if (!runs.size) return
  const active = await opencode.request("GET", "/api/session/active")
  for (const run of [...runs.values()]) {
    if (active[run.sessionId]) continue
    const messages = await opencode.request("GET", `/api/session/${run.sessionId}/message`, { query: { limit: 1, order: "desc", type: "assistant" } })
    const parts = messages[0]?.content?.filter(part => part.type === "text") || []
    run.texts = new Map(parts.map((part, i) => [i, part.text]))
    await close(run, "succeeded")
  }
}

module.exports = { hooks, byChat: key => [...runs.values()].find(run => run.chatId === key), byDraft: id => [...runs.values()].find(run => run.draftId === id), context, open, handle, paint, recover, get: id => runs.get(id) }
