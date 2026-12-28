const fs = require("fs")
const os = require("os")
const path = require("path")
const settings = require("../settings")
const git = require("./git")
const opencode = require("./opencode")
const telegram = require("./telegram")
const views = require("./views")
const store = require("./store")
const rules = require("./rules")

const picks = new Map()
const timers = new Map()
const painted = new Map()

const home = () => [views.back()]
const running = duel => duel.sides.some(side => side.status === "running")

function paint(key, now) {
  const flush = () => {
    clearTimeout(timers.get(key))
    timers.delete(key)
    const duel = store.chat(key, {}).duel
    if (!duel) return
    painted.set(key, Date.now())
    telegram.edit(key, duel.messageId, ...views.duel(duel)).catch(error => console.error(error.message))
  }
  if (now) return flush()
  const wait = String(key).startsWith("-") ? 3500 : Math.max(2000, settings.telegram.editIntervalMs)
  if (!timers.has(key)) timers.set(key, setTimeout(flush, Math.max(0, (painted.get(key) || 0) + wait - Date.now())))
}

async function show(key, chat) {
  const [html, rows] = views.duel(chat.duel)
  chat.duel.messageId = (await telegram.send(key, html, rows)).message_id
  store.save()
}

async function begin(key, chat, task) {
  if (chat.duel) return show(key, chat)
  if (!task) return views.notice("Adu model", "Dua model mengerjakan tugas yang sama secara terpisah, lalu Anda memilih hasil terbaik. Contoh penggunaan: /duel rapikan validasi form", home())
  const clean = await git.status(chat.directory).catch(() => null)
  if (!clean) return views.notice("Adu model", "Fitur ini memerlukan folder proyek berbasis git.", home())
  if (clean.files.length) return views.notice("Adu model", "Masih ada perubahan yang belum di-commit. Commit terlebih dahulu agar kedua model memulai dari kondisi yang sama.", [[views.button("Commit", "commit", "success")]])
  const list = () => opencode.request("GET", "/api/model", { query: { "location[directory]": chat.directory } })
  let models = await list()
  if (models.length < 2) {
    await telegram.sleep(2500)
    models = await list()
  }
  if (models.length < 2) return views.notice("Adu model", "Diperlukan minimal dua model yang aktif di OpenCode.", home())
  const preferred = model => model.providerID === chat.model?.providerID ? 0 : 1
  models.sort((a, b) => preferred(a) - preferred(b) || a.providerID.localeCompare(b.providerID))
  const providers = [...new Set(models.map(model => model.providerID))]
  picks.set(key, { task, models, providers, provider: providers.length > 1 ? null : providers[0], chosen: [], directory: chat.directory })
  return views.duelPick(picks.get(key), 0)
}

function page(key, number) {
  const draft = picks.get(key)
  return draft ? views.duelPick(draft, number) : views.notice("Adu model", "Pilihan sudah tidak berlaku. Kirim ulang /duel.", home())
}

function provider(key, index) {
  const draft = picks.get(key)
  if (draft) draft.provider = draft.providers[index] ?? null
  return page(key, 0)
}

async function remove(root, duel) {
  for (const side of duel.sides) {
    if (side.sessionId) {
      await opencode.request("POST", `/api/session/${side.sessionId}/interrupt`).catch(() => {})
      await opencode.request("DELETE", `/api/session/${side.sessionId}`).catch(() => {})
    }
    await git.git(root, "worktree", "remove", "--force", side.folder).catch(() => fs.rmSync(side.folder, { recursive: true, force: true }))
  }
  await git.git(root, "worktree", "prune").catch(() => {})
}

async function cleanup(chat) {
  const duel = chat.duel
  delete chat.duel
  store.save()
  if (duel) await remove(duel.root, duel)
}

async function start(key, chat, draft, messageId) {
  const root = await git.git(draft.directory, "rev-parse", "--show-toplevel")
  const base = await git.git(root, "rev-parse", "HEAD")
  const prefix = await git.git(draft.directory, "rev-parse", "--show-prefix")
  const duel = { messageId, root, base, task: draft.task, started: Date.now(), sides: [] }
  try {
    for (const model of draft.chosen) {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-duel-"))
      const side = { name: model.name, folder, status: "running", steps: 0, cost: 0, answer: "", files: [] }
      duel.sides.push(side)
      await git.git(root, "worktree", "add", "--detach", folder, base)
      const directory = path.join(folder, prefix)
      fs.mkdirSync(directory, { recursive: true })
      const session = await opencode.request("POST", "/api/session", {
        body: { location: { directory }, model: { id: model.id, providerID: model.providerID }, agent: "build", permissions: rules("build") }
      })
      side.sessionId = session.id
    }
  } catch (error) {
    await remove(root, duel)
    throw error
  }
  chat.duel = duel
  store.save()
  for (const side of duel.sides) {
    await opencode.request("POST", `/api/session/${side.sessionId}/prompt`, { body: { text: duel.task } }).catch(error => {
      Object.assign(side, { status: "failed", answer: error.message, ended: Date.now() })
    })
  }
  store.save()
  return views.duel(duel)
}

async function pick(key, chat, index, messageId) {
  const draft = picks.get(key)
  if (!draft || chat.duel || draft.directory !== chat.directory) return views.notice("Adu model", "Pilihan sudah tidak berlaku. Kirim ulang /duel.", home())
  const model = draft.models[index]
  if (!model || draft.chosen.includes(model)) return views.duelPick(draft, 0)
  draft.chosen.push(model)
  if (draft.chosen.length < 2) {
    if (draft.providers.length > 1) draft.provider = null
    return views.duelPick(draft, 0)
  }
  picks.delete(key)
  return start(key, chat, draft, messageId)
}

async function collect(duel, side) {
  await git.git(side.folder, "add", "--all")
  const output = await git.git(side.folder, "diff", "--cached", "--numstat", duel.base)
  side.files = output ? output.split("\n").map(line => {
    const [added, deleted, ...name] = line.split("\t")
    return { file: name.join("\t"), additions: Number(added) || 0, deletions: Number(deleted) || 0 }
  }) : []
}

async function finish(key, duel, side, status, error) {
  if (side.status !== "running") return
  side.status = "collecting"
  await collect(duel, side).catch(problem => console.error(problem.message))
  Object.assign(side, { status, ended: Date.now() })
  if (error) side.answer = error
  store.save()
  paint(key, !running(duel))
}

const outcomes = { "session.execution.succeeded": "succeeded", "session.execution.failed": "failed", "session.execution.interrupted": "interrupted" }

function handle(type, data) {
  const key = store.duelOwner(data.sessionID)
  if (!key) return false
  const duel = store.chat(key, {}).duel
  const side = duel.sides.find(item => item.sessionId === data.sessionID)
  if (outcomes[type]) {
    finish(key, duel, side, outcomes[type], data.error?.message).catch(error => console.error(error.message))
    return true
  }
  if (type === "session.tool.input.started") Object.assign(side, { steps: side.steps + 1, note: data.name })
  else if (type === "session.retry.scheduled") side.note = `percobaan ulang ${data.attempt}`
  else if (type === "session.text.ended") side.answer = data.text
  else if (type === "session.usage.updated") side.cost = data.cost
  else return true
  paint(key)
  return true
}

async function recover() {
  const list = store.duels()
  if (!list.length) return
  const active = await opencode.request("GET", "/api/session/active")
  for (const [key, duel] of list) {
    for (const side of duel.sides) {
      if (side.status === "collecting") side.status = "running"
      if (!active[side.sessionId]) await finish(key, duel, side, "succeeded")
    }
  }
}

async function writePatch(duel, side) {
  const file = path.join(os.tmpdir(), `opencode-duel-${side.sessionId}.patch`)
  await git.git(side.folder, "diff", "--cached", "--binary", `--output=${file}`, duel.base)
  return file
}

async function patch(key, chat, index) {
  const side = chat.duel?.sides[index]
  if (!side) return "Adu model sudah selesai."
  const file = await writePatch(chat.duel, side)
  await telegram.sendFile(key, `model-${index ? "b" : "a"}.patch`, fs.readFileSync(file), side.name)
  fs.rmSync(file, { force: true })
  return ""
}

async function choose(chat, index) {
  const duel = chat.duel
  if (!duel) return views.notice("Adu model", "Adu model sudah selesai.", home())
  if (running(duel)) throw new Error("Tunggu hingga kedua model selesai.")
  const side = duel.sides[index]
  const file = await writePatch(duel, side)
  try {
    if (!fs.statSync(file).size) throw new Error("Model ini tidak menghasilkan perubahan.")
    await git.git(duel.root, "apply", file).catch(() => git.git(duel.root, "apply", "--3way", file))
  } finally {
    fs.rmSync(file, { force: true })
  }
  await cleanup(chat)
  return views.notice("Hasil diterapkan", `Perubahan dari ${side.name} telah diterapkan ke proyek dan belum di-commit.`, [[views.button("Lihat perubahan", "show:diff", "primary"), views.button("Commit", "commit", "success")]])
}

async function stop(chat) {
  for (const side of chat.duel?.sides || []) await opencode.request("POST", `/api/session/${side.sessionId}/interrupt`).catch(() => {})
  return "Adu model dihentikan."
}

async function discard(chat) {
  await cleanup(chat)
  return views.notice("Adu model", "Kedua hasil telah dibuang. Proyek tidak berubah.", home())
}

module.exports = { begin, page, provider, pick, handle, recover, patch, choose, stop, discard }
