const fs = require("fs")
const path = require("path")
const git = require("./git")
const opencode = require("./opencode")
const telegram = require("./telegram")
const views = require("./views")
const runs = require("./runs")
const { escape } = require("./markdown")

const drafts = new Map()

const idle = chat => {
  if (runs.get(chat.sessionId)) throw new Error("Agent masih memproses tugas. Tunggu hingga selesai atau hentikan terlebih dahulu.")
}

async function writeMessage(chat, state) {
  const fallback = `Update ${state.files.length} file`
  if (!chat.sessionId) return fallback
  const patch = await git.git(chat.directory, "diff", "HEAD").catch(() => "")
  const prompt = "Tulis satu pesan commit git untuk perubahan berikut. Baris pertama maksimal 72 karakter. Jawab hanya pesannya.\n\n"
    + state.files.join("\n").slice(0, 3000) + "\n\n" + patch.slice(0, 12000)
  const result = await opencode.request("POST", `/api/session/${chat.sessionId}/generate`, { body: { prompt } }).catch(() => null)
  return result?.text?.split("`").join("").replace(new RegExp("^[#\\s]+"), "").trim().slice(0, 1000) || fallback
}

async function prepare(key, chat, messageId) {
  idle(chat)
  const state = await git.status(chat.directory)
  if (!state.files.length) return views.notice("Commit", "Tidak ada perubahan untuk di-commit.", [views.back()])
  await telegram.action(key, "typing")
  const draft = { ...state, directory: chat.directory, message: await writeMessage(chat, state), messageId }
  drafts.set(key, draft)
  return views.commit(draft)
}

async function save(key, chat, mode) {
  const draft = drafts.get(key)
  if (!draft || draft.directory !== chat.directory) return views.notice("Commit", "Draf sudah tidak berlaku. Buka kembali dari menu Perubahan.", [views.back()])
  idle(chat)
  const state = await git.status(draft.directory)
  if (state.files.join("\n") !== draft.files.join("\n")) {
    Object.assign(draft, state)
    return views.commit(draft)
  }
  drafts.delete(key)
  const line = await git.commit(draft.directory, draft.message)
  if (mode !== "push") return views.notice("Commit tersimpan", line, [views.back()])
  await telegram.action(key, "upload_document")
  try {
    await git.push(draft.directory)
  } catch (error) {
    return views.notice("Commit tersimpan, push gagal", `${line}. ${views.clip(error.message, 600)}`, [views.back()])
  }
  return views.notice("Commit dan push berhasil", `${line} telah dikirim ke branch ${draft.branch}.`, [views.back()])
}

async function retitle(key, replyTo, text) {
  const draft = drafts.get(key)
  if (!draft || draft.messageId !== replyTo) return false
  draft.message = text.slice(0, 1000)
  const [html, rows] = views.commit(draft)
  await telegram.edit(key, draft.messageId, html, rows)
  return true
}

function askUndo(chat, promptId) {
  if (!chat.undo?.[promptId]) return views.notice("Pembatalan", "Titik pemulihan sudah tidak tersimpan.")
  return views.notice("Batalkan tugas", "File dan percakapan akan dikembalikan ke kondisi sebelum tugas ini, termasuk seluruh tugas setelahnya pada sesi yang sama.", [[
    views.button("Ya, kembalikan", `revert:${promptId}`, "danger"),
    views.button("Batal", "home")
  ]])
}

async function revert(chat, promptId) {
  const sessionId = chat.undo?.[promptId]
  if (!sessionId) return views.notice("Pembatalan", "Titik pemulihan sudah tidak tersimpan.")
  if (runs.get(sessionId)) throw new Error("Agent masih memproses tugas. Hentikan terlebih dahulu.")
  const result = await opencode.request("POST", `/api/session/${sessionId}/revert/stage`, { body: { messageID: promptId, files: true } })
  const files = result.files || []
  const html = "<h3>Kondisi sebelumnya dipulihkan</h3>"
    + (files.length ? `<pre>${escape(views.clip(files.map(item => item.file).join("\n"), 2000))}</pre>` : "<p>Tidak ada file yang berubah pada tugas tersebut.</p>")
    + "<footer>Pilih Terapkan untuk menyimpan secara permanen, atau Pulihkan untuk mengembalikan hasil tugas</footer>"
  return [html, [[views.button("Terapkan", `keep:${promptId}`, "success"), views.button("Pulihkan", `restore:${promptId}`, "primary")]]]
}

async function settle(chat, promptId, keep) {
  const sessionId = chat.undo?.[promptId]
  if (!sessionId) return views.notice("Pembatalan", "Titik pemulihan sudah tidak tersimpan.")
  if (keep) await opencode.request("POST", `/api/session/${sessionId}/revert/commit`)
  else await opencode.request("DELETE", `/api/session/${sessionId}/revert`)
  return views.notice("Pembatalan", keep ? "Perubahan telah diterapkan secara permanen." : "Hasil tugas telah dipulihkan.", [views.back()])
}

async function worktree(chat, name) {
  if (!new RegExp("^[\\w][\\w.-]{0,40}$").test(name)) throw new Error("Nama hanya boleh berisi huruf, angka, titik, tanda hubung, dan garis bawah.")
  const root = await git.git(chat.directory, "rev-parse", "--show-toplevel")
  const folder = path.join(path.dirname(root), `${path.basename(root)}-${name}`)
  if (fs.existsSync(folder)) return folder
  const exists = await git.git(root, "rev-parse", "--verify", `refs/heads/${name}`).catch(() => null)
  await git.git(root, "worktree", "add", folder, ...(exists ? [name] : ["-b", name]))
  return folder
}

module.exports = { prepare, save, retitle, askUndo, revert, settle, worktree }
