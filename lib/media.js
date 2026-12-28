const fs = require("fs")
const os = require("os")
const path = require("path")
const telegram = require("./telegram")
const opencode = require("./opencode")
const store = require("./store")
const views = require("./views")

const root = path.join(os.tmpdir(), "opencode-telegram")
const outbox = sessionId => path.join(root, sessionId)
const inbox = path.join(os.tmpdir(), "opencode-telegram-inbox")
const marker = "\n\n[Lampiran tersimpan]"
const locks = new Map()
const oversized = new Set()

const kinds = [
  { method: "sendPhoto", field: "photo", action: "upload_photo", types: ["jpg", "jpeg", "png", "webp"], maxMb: 10 },
  { method: "sendAnimation", field: "animation", action: "upload_video", types: ["gif"] },
  { method: "sendVideo", field: "video", action: "upload_video", types: ["mp4"] },
  { method: "sendAudio", field: "audio", action: "upload_voice", types: ["mp3", "m4a"] },
  { method: "sendVoice", field: "voice", action: "upload_voice", types: ["ogg", "opus"] },
  { method: "sendDocument", field: "document", action: "upload_document", types: [] }
]
const fallback = kinds.at(-1)
const megabytes = size => (size / 1048576).toFixed(1) + " MB"

async function announce(sessionId) {
  const folder = outbox(sessionId)
  fs.mkdirSync(folder, { recursive: true })
  const value = "The user talks to you through a Telegram bot. To send them any file (image, video, audio, document, archive), "
    + `copy or create it inside this folder: ${folder}. Every file placed there is delivered to the user automatically and then removed from that folder, `
    + "so put a copy there and keep the original. Do this whenever the user asks to see or receive a file."
  await opencode.request("PUT", `/api/experimental/session/${sessionId}/instructions/entries/telegram-outbox`, { body: { value } })
    .catch(error => console.error(error.message))
}

async function upload(key, kind, file, name, caption) {
  await telegram.action(key, kind.action)
  return telegram.transfer(key, kind.field, kind.method, file, name, caption)
}

async function send(key, file) {
  const name = path.basename(file)
  const { size } = fs.statSync(file)
  if (size > telegram.limits.upload * 1048576 || !size) {
    const reason = size ? `Ukuran ${megabytes(size)} melebihi batas ${telegram.limits.upload} MB.` : "File kosong."
    await telegram.send(key, ...views.notice("File tidak terkirim", `${name}: ${reason} Lokasi: ${file}`))
    return null
  }
  const type = path.extname(name).slice(1).toLowerCase()
  const match = kinds.find(kind => kind.types.includes(type))
  const kind = match && (!match.maxMb || size <= match.maxMb * 1048576) ? match : fallback
  const caption = `${name}  ·  ${size < 1048576 ? Math.ceil(size / 1024) + " KB" : megabytes(size)}`
  const message = await upload(key, kind, file, name, caption).catch(error => {
    if (error.code !== 400 || kind === fallback) throw error
    return upload(key, fallback, file, name, caption)
  })
  store.track(String(key), message.message_id)
  const sent = kinds.find(item => message[item.field]) || fallback
  const found = message[sent.field]
  return { name: caption, method: sent.method, field: sent.field, fileId: (Array.isArray(found) ? found.at(-1) : found)?.file_id }
}

async function receive(sessionId, items) {
  const folder = path.join(inbox, sessionId)
  fs.mkdirSync(folder, { recursive: true })
  const files = []
  const paths = []
  for (const item of items) {
    const safe = path.basename(item.name).replace(new RegExp("[^\\w. ()-]", "g"), "_") || "lampiran"
    const target = path.join(folder, `${Date.now()}-${safe}`)
    await telegram.fetchFile(item.fileId, target)
    const readable = item.mime === "text/plain" || item.mime === "application/pdf" || item.mime.startsWith("image/")
    if (readable && fs.statSync(target).size <= 5 * 1048576) files.push({ uri: `data:${item.mime};base64,${fs.readFileSync(target).toString("base64")}`, name: safe })
    paths.push(target)
  }
  return { files, note: `${marker}\n${paths.join("\n")}` }
}

const strip = text => text.split(marker)[0]

function walk(folder) {
  if (!fs.existsSync(folder)) return []
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(folder, entry.name)
    if (entry.isDirectory()) return walk(full)
    return fs.statSync(full, { throwIfNoEntry: false })?.isFile() ? [full] : []
  })
}

function record(key, sessionId, item) {
  const chat = store.chat(key, {})
  const media = chat.media || {}
  media[sessionId] = [...(media[sessionId] || []), item].slice(-30)
  chat.media = Object.fromEntries(Object.entries(media).slice(-30))
  store.save()
}

async function flush(key, sessionId) {
  const pending = walk(outbox(sessionId)).filter(file => !oversized.has(file))
  for (const file of pending.slice(0, 30)) {
    const item = await send(key, file)
    if (!item) {
      oversized.add(file)
      continue
    }
    fs.rmSync(file, { force: true })
    record(key, sessionId, item)
    await telegram.sleep(300)
  }
  if (pending.length > 30) await telegram.send(key, ...views.notice("Sebagian file tertunda", `${pending.length - 30} file akan dikirim pada giliran berikutnya.`))
}

function sweep(key, sessionId) {
  const next = (locks.get(sessionId) || Promise.resolve()).then(() => flush(key, sessionId)).catch(error => console.error("media:", error.message))
  locks.set(sessionId, next)
  return next
}

async function resend(key, chat) {
  for (const item of chat.media?.[chat.sessionId] || []) {
    const message = await telegram.call(item.method, { ...telegram.target(key), [item.field]: item.fileId, caption: item.name }).catch(() => null)
    if (message) store.track(String(key), message.message_id)
    await telegram.sleep(300)
  }
}

module.exports = { receive, strip, announce, send, sweep, resend }
