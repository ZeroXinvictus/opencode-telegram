const crypto = require("crypto")
const telegram = require("./telegram")
const opencode = require("./opencode")
const views = require("./views")
const store = require("./store")
const runs = require("./runs")
const { escape } = require("./markdown")

const permissions = new Map()
const forms = new Map()
const parents = new Map()

async function owners(sessionId) {
  let current = sessionId
  for (let depth = 0; current && depth < 5; depth++) {
    const running = runs.get(current)
    const chats = running ? [running.chatId] : store.chatsBySession(current)
    if (chats.length) return chats
    if (!parents.has(current)) {
      const info = await opencode.request("GET", `/api/session/${current}`).catch(() => null)
      parents.set(current, info?.parentID || null)
    }
    current = parents.get(current)
  }
  return []
}

async function askPermission(request) {
  for (const chatId of await owners(request.sessionID)) {
    const [html, rows] = views.permission(request)
    const message = await telegram.send(chatId, html, rows)
    const entry = permissions.get(request.id) || { request, messages: [] }
    entry.messages.push({ chatId, messageId: message.message_id })
    permissions.set(request.id, entry)
  }
}

async function replyPermission(id, decision) {
  const entry = permissions.get(id)
  if (!entry) return "Permintaan sudah tidak berlaku."
  await opencode.request("POST", `/api/session/${entry.request.sessionID}/permission/${id}/reply`, { body: { decision } })
  return "Keputusan terkirim."
}

async function permissionDone(id, decision) {
  const entry = permissions.get(id)
  if (!entry) return
  permissions.delete(id)
  const label = { once: "Diizinkan", always: "Diizinkan", reject: "Ditolak" }[decision] || "Selesai"
  for (const { chatId, messageId } of entry.messages) {
    await telegram.edit(chatId, messageId, `<p><b>${label}</b>  ·  ${escape(entry.request.action)}</p><pre>${escape(views.clip(entry.request.resources.join("\n"), 500))}</pre>`)
  }
}

const visible = (field, answer) => (field.when || []).every(rule => rule.op === "neq" ? answer[rule.key] !== rule.value : answer[rule.key] === rule.value)

async function show(state) {
  const [html, rows, options] = views.question(state)
  state.options = options
  if (state.messageId) return telegram.edit(state.chatId, state.messageId, html, rows)
  const message = await telegram.send(state.chatId, html, rows)
  state.messageId = message.message_id
}

async function askForm(form) {
  const [chatId] = await owners(form.sessionID)
  if (!chatId) return
  const state = { key: crypto.randomBytes(4).toString("hex"), chatId, id: form.id, sessionId: form.sessionID, title: form.title, fields: form.fields.filter(field => !field.hidden), answer: {}, index: 0 }
  forms.set(state.key, state)
  await show(state)
}

async function finish(state, text) {
  forms.delete(state.key)
  await telegram.edit(state.chatId, state.messageId, `<p><b>${text}</b></p>`)
}

async function advance(state) {
  do state.index++
  while (state.fields[state.index] && !visible(state.fields[state.index], state.answer))
  if (state.index < state.fields.length) return show(state)
  state.sending = true
  await opencode.request("POST", `/api/session/${state.sessionId}/form/${state.id}/reply`, { body: { answer: state.answer } })
  await finish(state, "Jawaban terkirim")
}

async function pick(key, choice) {
  const state = forms.get(key)
  if (!state) return "Pertanyaan sudah tidak berlaku."
  const field = state.fields[state.index]
  if (choice === "no") {
    state.sending = true
    await opencode.request("DELETE", `/api/session/${state.sessionId}/form/${state.id}`)
    await finish(state, "Pertanyaan dibatalkan")
  } else if (choice === "ok") {
    if (field.type === "external") state.answer[field.key] = true
    await advance(state)
  } else if (field.type === "multiselect") {
    const value = state.options[choice].value
    const chosen = state.answer[field.key] || []
    state.answer[field.key] = chosen.includes(value) ? chosen.filter(item => item !== value) : [...chosen, value]
    await show(state)
  } else {
    state.answer[field.key] = state.options[choice].value
    await advance(state)
  }
  return ""
}

async function typed(chatId, replyTo, text) {
  const state = [...forms.values()].find(item => item.chatId === chatId && item.messageId === replyTo)
  if (!state) return false
  const field = state.fields[state.index]
  const numeric = field.type === "number" || field.type === "integer"
  if (numeric && !Number.isFinite(Number(text))) {
    await telegram.send(chatId, "<p>Jawaban harus berupa angka. Silakan balas kembali pertanyaan tersebut.</p>")
    return true
  }
  state.answer[field.key] = numeric ? Number(text) : field.type === "multiselect" ? [...(state.answer[field.key] || []), text] : text
  await advance(state)
  return true
}

async function formDone(id, text) {
  const state = [...forms.values()].find(item => item.id === id)
  if (state && !state.sending) await finish(state, text)
}

module.exports = { formDone, askPermission, replyPermission, permissionDone, askForm, pick, typed, parents }
