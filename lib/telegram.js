const settings = require("../settings")
const store = require("./store")

const { token, baseUrl } = settings.telegram
const sleep = ms => new Promise(done => setTimeout(done, ms))

async function call(method, body = {}, signal) {
  const form = body instanceof FormData
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${baseUrl}/bot${token}/${method}`, {
      method: "POST",
      headers: form ? undefined : { "content-type": "application/json" },
      body: form ? body : JSON.stringify(body),
      signal
    })
    const json = await response.json()
    if (json.ok) return json.result
    const wait = json.parameters?.retry_after
    if (wait && attempt < 3) {
      await sleep(wait * 1000 + 200)
      continue
    }
    const error = new Error(`${method}: ${json.description}`)
    error.code = json.error_code
    throw error
  }
}

const plain = html => html
  .replace(new RegExp("<(br|hr)[^>]*>|</(p|h[1-6]|li|tr|pre|summary|blockquote|footer)>", "g"), "\n")
  .replace(new RegExp("</(td|th)>", "g"), "  ")
  .replace(new RegExp("<[^>]+>", "g"), "")
  .replaceAll("&lt;", "<")
  .replaceAll("&gt;", ">")
  .replaceAll("&quot;", "\"")
  .replaceAll("&amp;", "&")
  .slice(0, 4000) || "..."

const markup = rows => ({ inline_keyboard: rows || [] })

function target(key) {
  const [chat, thread] = String(key).split(":")
  return { chat_id: Number(chat), ...(thread ? { message_thread_id: Number(thread) } : {}) }
}

async function send(key, html, rows, extra = {}) {
  const message = await deliver(key, html, rows, extra)
  store.track(String(key), message.message_id)
  return message
}

async function deliver(key, html, rows, extra) {
  const base = { ...target(key), reply_markup: markup(rows), ...extra }
  try {
    return await call("sendRichMessage", { ...base, rich_message: { html, skip_entity_detection: true } })
  } catch (error) {
    if (error.code !== 400) throw error
    console.error(error.message)
    return call("sendMessage", { ...base, text: plain(html) })
  }
}

const draft = (key, draftId, html) => call("sendRichMessageDraft", {
  ...target(key),
  draft_id: draftId,
  can_stop: true,
  rich_message: { html, skip_entity_detection: true }
})

async function edit(key, messageId, html, rows) {
  const base = { chat_id: target(key).chat_id, message_id: messageId, reply_markup: markup(rows) }
  try {
    await call("editMessageText", { ...base, rich_message: { html, skip_entity_detection: true } })
  } catch (error) {
    if (error.message.includes("not modified")) return
    if (error.code !== 400) throw error
    console.error(error.message)
    await call("editMessageText", { ...base, text: plain(html) }).catch(() => {})
  }
}

async function sendFile(key, name, content, caption) {
  const form = new FormData()
  for (const [field, value] of Object.entries(target(key))) form.set(field, String(value))
  form.set("document", new Blob([content]), name)
  if (caption) form.set("caption", caption)
  await action(key, "upload_document").catch(() => {})
  const message = await call("sendDocument", form)
  store.track(String(key), message.message_id)
  return message
}

const action = (key, name) => call("sendChatAction", { ...target(key), action: name }).catch(() => {})

async function download(fileId) {
  const file = await call("getFile", { file_id: fileId })
  const response = await fetch(`${baseUrl}/file/bot${token}/${file.file_path}`)
  return Buffer.from(await response.arrayBuffer())
}

module.exports = { draft, action, target, call, send, edit, sendFile, download, sleep }
