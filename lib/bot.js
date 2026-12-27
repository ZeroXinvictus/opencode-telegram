const fs = require("fs")
const path = require("path")
const settings = require("../settings")
const telegram = require("./telegram")
const opencode = require("./opencode")
const views = require("./views")
const runs = require("./runs")
const asks = require("./asks")
const store = require("./store")
const work = require("./work")

const cache = new Map()
const shells = new Map()

function chatOf(key) {
  const [root, thread] = String(key).split(":")
  const parent = thread ? chatOf(root) : null
  return store.chat(key, { directory: parent?.directory || path.resolve(settings.opencode.directory), sessionId: null, model: parent?.model || null, agent: parent?.agent || null })
}

const keyOf = message => message.is_topic_message ? `${message.chat.id}:${message.message_thread_id}` : String(message.chat.id)
const memo = id => {
  if (!cache.has(id)) cache.set(id, {})
  return cache.get(id)
}
const location = chat => ({ "location[directory]": chat.directory })

async function current(chat) {
  if (!chat.sessionId) return null
  return opencode.request("GET", `/api/session/${chat.sessionId}`).catch(() => null)
}

async function create(chat) {
  const info = await opencode.request("POST", "/api/session", {
    body: {
      location: { directory: chat.directory },
      ...(chat.model ? { model: chat.model } : {}),
      ...(chat.agent ? { agent: chat.agent } : {}),
      permissions: settings.opencode.askBefore.map(action => ({ action, resource: "*", effect: "ask" }))
    }
  })
  chat.sessionId = info.id
  store.save()
  return info
}

const ensure = async chat => await current(chat) || create(chat)

const screens = {
  async home(chatId, chat) {
    const session = await current(chat)
    return views.home(chat, session, Boolean(runs.get(chat.sessionId)), session && await runs.context(session.id))
  },
  async sessions(chatId, chat, page) {
    const all = await opencode.request("GET", "/api/session", { query: { directory: chat.directory, order: "desc", limit: 60, parentID: "null" } })
    const items = all.map(item => ({ label: item.title || `Tanpa judul  ·  ${new Date(item.time.updated).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}`, data: `open:${item.id}`, active: item.id === chat.sessionId }))
    return views.list("Daftar sesi", `${items.length} sesi di ${path.basename(chat.directory)}`, items, page, "sessions")
  },
  async providers(chatId, chat) {
    const [models, providers] = await Promise.all([
      opencode.request("GET", "/api/model", { query: location(chat) }),
      opencode.request("GET", "/api/provider", { query: location(chat) })
    ])
    memo(chatId).models = models
    memo(chatId).providers = [...new Set(models.map(model => model.providerID))]
    const items = memo(chatId).providers.map((id, i) => ({
      label: `${providers.find(item => item.id === id)?.name || id} (${models.filter(model => model.providerID === id).length})`,
      data: `models:${i}:0`,
      active: chat.model?.providerID === id
    }))
    return views.list("Pilih provider", `Model aktif: ${views.modelName(chat.model)}`, items, 0, "providers", 20)
  },
  async models(chatId, chat, provider, page = 0) {
    if (!memo(chatId).providers) return screens.providers(chatId, chat)
    const id = memo(chatId).providers[provider]
    const items = memo(chatId).models
      .map((model, i) => ({ model, label: model.name, data: `model:${i}`, active: chat.model?.id === model.id && chat.model?.providerID === model.providerID }))
      .filter(item => item.model.providerID === id)
    return views.list(`Model ${id}`, "Ketuk untuk memakai", items, page, `models:${provider}`)
  },
  async agents(chatId, chat) {
    const agents = (await opencode.request("GET", "/api/agent", { query: location(chat) })).filter(agent => !agent.hidden && agent.mode !== "subagent")
    memo(chatId).agents = agents
    const items = agents.map((agent, i) => ({ label: agent.name || agent.id, data: `agent:${i}`, active: chat.agent === agent.id }))
    return views.list("Pilih agent", `Agent aktif: ${chat.agent || "bawaan"}`, items, 0, "agents", 12)
  },
  async projects(chatId, chat) {
    const all = await opencode.request("GET", "/api/session", { query: { order: "desc", limit: 100 } })
    const folders = [...new Set([path.resolve(settings.opencode.directory), chat.directory, ...all.map(item => item.location.directory)])].slice(0, 12)
    memo(chatId).folders = folders
    const items = folders.map((folder, i) => ({ label: folder.split(path.sep).slice(-2).join(path.sep), data: `folder:${i}`, active: folder === chat.directory }))
    return views.list("Pilih proyek", "Atau kirim /project diikuti path folder", items, 0, "projects", 12)
  },
  async commands(chatId, chat, page = 0) {
    const commands = await opencode.request("GET", "/api/command", { query: location(chat) })
    memo(chatId).commands = commands
    const items = commands.map((command, i) => ({ label: `/${command.name}`, data: `cmd:${i}` }))
    return views.list("Perintah OpenCode", "Ketuk untuk menjalankan, atau ketik /nama diikuti argumen", items, page, "commands")
  },
  async diff(chatId, chat, page = 0) {
    const files = await opencode.request("GET", "/api/vcs/diff", { query: { ...location(chat), mode: "working" } })
    memo(chatId).diff = files
    return views.diff(files, page)
  }
}

async function useFolder(chat, folder) {
  chat.directory = folder
  chat.sessionId = null
  store.save()
}

async function submit(chatId, text, replyTo, files, command) {
  const chat = chatOf(chatId)
  await ensure(chat)
  const id = chat.sessionId
  const running = runs.get(id)
  const shown = command ? `/${command} ${text}` : text
  const run = running || await runs.open(chatId, id, shown, replyTo)
  const delivery = running ? settings.opencode.busyDelivery : undefined
  const body = { text, ...(files ? { files } : {}), ...(delivery ? { delivery } : {}) }
  try {
    if (command) return await opencode.request("POST", `/api/session/${id}/command`, { body: { name: command, ...body } })
    const admitted = await opencode.request("POST", `/api/session/${id}/prompt`, { body })
    if (running) {
      run.pending.set(admitted.id, { text: shown, delivery })
      await runs.paint(run, true)
    }
  } catch (error) {
    if (running) throw error
    await runs.handle("session.execution.failed", { sessionID: id, error })
  }
}

async function runShell(chatId, command) {
  const chat = chatOf(chatId)
  await ensure(chat)
  const [html] = views.shell(command)
  const message = await telegram.send(chatId, html)
  shells.set(chat.sessionId, [...(shells.get(chat.sessionId) || []), { chatId, messageId: message.message_id, command }])
  try {
    await opencode.request("POST", `/api/session/${chat.sessionId}/shell`, { body: { command } })
  } catch (error) {
    shells.set(chat.sessionId, shells.get(chat.sessionId).filter(item => item.messageId !== message.message_id))
    const [failed] = views.notice("Perintah gagal", error.message)
    await telegram.edit(chatId, message.message_id, failed)
  }
}

async function shellDone(data) {
  const queue = shells.get(data.sessionID) || []
  const index = queue.findIndex(item => item.command === data.shell.command)
  if (index < 0) return
  const [item] = queue.splice(index, 1)
  const [html] = views.shell(item.command, data.shell, data.output.output)
  await telegram.edit(item.chatId, item.messageId, html)
  if (data.output.output.length > 3000) await telegram.sendFile(item.chatId, "output.txt", data.output.output, "Output lengkap")
}

async function stopSession(sessionId) {
  if (!sessionId) return "Belum ada sesi"
  const result = await opencode.request("POST", `/api/session/${sessionId}/interrupt`)
  return result.interrupted ? "Dihentikan" : "Tidak ada yang berjalan"
}

async function compact(chat) {
  if (!chat.sessionId) return "Belum ada sesi"
  await opencode.request("POST", `/api/session/${chat.sessionId}/compact`, { body: {} })
  return "Sesi sedang diringkas"
}

const actions = {
  async new(ctx) {
    await create(ctx.chat)
    ctx.toast = "Sesi baru siap"
    return ["home"]
  },
  async open(ctx, id) {
    const info = await opencode.request("GET", `/api/session/${id}`)
    return { view: views.session(info, ctx.chat.sessionId === id) }
  },
  async use(ctx, id) {
    const info = await opencode.request("GET", `/api/session/${id}`)
    Object.assign(ctx.chat, { sessionId: id, directory: info.location.directory, model: info.model || ctx.chat.model, agent: info.agent || ctx.chat.agent })
    store.save()
    return ["home"]
  },
  async drop(ctx, id) {
    return { view: views.notice("Hapus sesi", "Sesi beserta turunannya akan hilang permanen.", [[views.button("Ya, hapus", `wipe:${id}`, "danger"), views.button("Batal", `open:${id}`)]]) }
  },
  async wipe(ctx, id) {
    await opencode.request("DELETE", `/api/session/${id}`)
    if (ctx.chat.sessionId === id) ctx.chat.sessionId = null
    store.save()
    ctx.toast = "Sesi dihapus"
    return ["sessions", 0]
  },
  async model(ctx, index) {
    const model = memo(ctx.chatId).models?.[index]
    if (!model) return ["providers"]
    ctx.chat.model = { id: model.id, providerID: model.providerID }
    store.save()
    if (await current(ctx.chat)) await opencode.request("POST", `/api/session/${ctx.chat.sessionId}/model`, { body: { model: ctx.chat.model } })
    ctx.toast = model.name
    return ["home"]
  },
  async agent(ctx, index) {
    const agent = memo(ctx.chatId).agents?.[index]
    if (!agent) return ["agents"]
    ctx.chat.agent = agent.id
    store.save()
    if (await current(ctx.chat)) await opencode.request("POST", `/api/session/${ctx.chat.sessionId}/agent`, { body: { agent: agent.id } })
    return ["home"]
  },
  async folder(ctx, index) {
    const folder = memo(ctx.chatId).folders?.[index]
    if (!folder) return ["projects"]
    await useFolder(ctx.chat, folder)
    return ["home"]
  },
  async cmd(ctx, index) {
    const command = memo(ctx.chatId).commands?.[index]
    if (!command) return ["commands"]
    await submit(ctx.chatId, "", null, null, command.name)
    ctx.toast = `/${command.name} dijalankan`
  },
  async stop(ctx) {
    ctx.toast = await stopSession(ctx.chat.sessionId)
  },
  async halt(ctx, id) {
    ctx.toast = await stopSession(id)
  },
  async compact(ctx) {
    ctx.toast = await compact(ctx.chat)
  },
  async patch(ctx, index) {
    const files = memo(ctx.chatId).diff
    if (!files?.length) return ["diff"]
    const chosen = index === undefined ? files : [files[index]].filter(Boolean)
    await telegram.sendFile(ctx.chatId, "perubahan.patch", chosen.map(file => file.patch).join("\n"))
  },
  async file(ctx, index) {
    const item = memo(ctx.chatId).diff?.[index]
    if (!item) return ["diff"]
    return { view: views.file(item, Number(index)) }
  },
  async commit(ctx) {
    return { view: await work.prepare(ctx.chatId, ctx.chat, ctx.messageId) }
  },
  async save(ctx, mode) {
    return { view: await work.save(ctx.chatId, ctx.chat, mode) }
  },
  async undo(ctx, promptId) {
    await telegram.send(ctx.chatId, ...work.askUndo(ctx.chat, promptId))
  },
  async revert(ctx, promptId) {
    return { view: await work.revert(ctx.chat, promptId) }
  },
  async keep(ctx, promptId) {
    return { view: await work.settle(ctx.chat, promptId, true) }
  },
  async restore(ctx, promptId) {
    return { view: await work.settle(ctx.chat, promptId, false) }
  },
  async steer(ctx, inboxId) {
    const run = runs.get(ctx.chat.sessionId)
    const item = run?.pending.get(inboxId)
    if (!item) {
      ctx.toast = "Pesan sudah diproses"
      return
    }
    await opencode.request("PATCH", `/api/session/${run.sessionId}/inbox/${inboxId}`, { body: { delivery: "steer" } })
    item.delivery = "steer"
    await runs.paint(run, true)
    ctx.toast = "Akan menyela di langkah berikutnya"
  },
  async unqueue(ctx, inboxId) {
    const run = runs.get(ctx.chat.sessionId)
    if (!run?.pending.has(inboxId)) {
      ctx.toast = "Pesan sudah diproses"
      return
    }
    await opencode.request("DELETE", `/api/session/${run.sessionId}/inbox/${inboxId}`)
    run.pending.delete(inboxId)
    await runs.paint(run, true)
    ctx.toast = "Dibuang dari antrean"
  },
  async show(ctx, name) {
    const [html, rows] = await screens[name](ctx.chatId, ctx.chat)
    await telegram.send(ctx.chatId, html, rows)
  },
  async perm(ctx, decision, id) {
    ctx.toast = await asks.replyPermission(id, decision)
  },
  async ans(ctx, key, choice) {
    ctx.toast = await asks.pick(key, choice)
  }
}

async function callback(query) {
  const chatId = keyOf(query.message)
  const ctx = { chatId, chat: chatOf(chatId), messageId: query.message.message_id, toast: "" }
  const [name, ...args] = query.data.split(":")
  try {
    let next = actions[name] ? await actions[name](ctx, ...args) : [name, ...args.map(Number)]
    if (next) {
      const [html, rows] = next.view || await screens[next[0]](chatId, ctx.chat, ...next.slice(1))
      await telegram.edit(chatId, query.message.message_id, html, rows)
    }
  } catch (error) {
    console.error(error.message)
    ctx.toast = views.clip(error.message, 180)
  }
  await telegram.call("answerCallbackQuery", { callback_query_id: query.id, text: ctx.toast }).catch(() => {})
}

const reply = (chatId, [html, rows]) => telegram.send(chatId, html, rows)

const menu = [
  ["menu", "Panel kontrol"],
  ["new", "Sesi baru"],
  ["sessions", "Daftar sesi"],
  ["model", "Ganti model"],
  ["agent", "Ganti agent"],
  ["project", "Ganti folder proyek"],
  ["diff", "Lihat perubahan"],
  ["sh", "Jalankan perintah shell"],
  ["commit", "Commit dan push"],
  ["topic", "Buat topik untuk folder lain"],
  ["worktree", "Sesi paralel di branch terpisah"],
  ["cmd", "Perintah OpenCode"],
  ["compact", "Ringkas sesi"],
  ["stop", "Hentikan proses"]
]

const commands = {
  start: id => screens.home(id, chatOf(id)),
  menu: id => screens.home(id, chatOf(id)),
  help: id => screens.home(id, chatOf(id)),
  sessions: id => screens.sessions(id, chatOf(id), 0),
  model: id => screens.providers(id, chatOf(id)),
  agent: id => screens.agents(id, chatOf(id)),
  diff: id => screens.diff(id, chatOf(id)),
  cmd: id => screens.commands(id, chatOf(id)),
  async commit(id) {
    const [html] = views.notice("Commit", "Menyiapkan pesan commit")
    const message = await telegram.send(id, html)
    await telegram.edit(id, message.message_id, ...await work.prepare(id, chatOf(id), message.message_id))
  },
  async topic(id, argument) {
    const [name, ...rest] = argument.split(" ")
    if (!name) return views.notice("Topik", "Contoh: /topic backend ../server")
    const folder = path.resolve(chatOf(id).directory, rest.join(" ") || ".")
    if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return views.notice("Folder tidak ditemukan", folder)
    await openTopic(id, name, folder)
  },
  async worktree(id, argument) {
    if (!argument) return views.notice("Worktree", "Contoh: /worktree fitur-login")
    const folder = await work.worktree(chatOf(id), argument)
    await openTopic(id, argument, folder)
  },
  async new(id) {
    await create(chatOf(id))
    return screens.home(id, chatOf(id))
  },
  async stop(id) {
    return views.notice("Hentikan", await stopSession(chatOf(id).sessionId))
  },
  async compact(id) {
    return views.notice("Ringkas sesi", await compact(chatOf(id)))
  },
  async project(id, argument) {
    const chat = chatOf(id)
    if (!argument) return screens.projects(id, chat)
    const folder = path.resolve(chat.directory, argument)
    const stat = fs.statSync(folder, { throwIfNoEntry: false })
    if (!stat?.isDirectory()) return views.notice("Folder tidak ditemukan", folder)
    await useFolder(chat, folder)
    return screens.home(id, chat)
  },
  async sh(id, argument) {
    if (!argument) return views.notice("Shell", "Contoh: /sh git status")
    await runShell(id, argument)
  }
}

async function openTopic(key, name, folder) {
  const { chat_id } = telegram.target(key)
  const topic = await telegram.call("createForumTopic", { chat_id, name: name.slice(0, 128) }).catch(() => null)
  const next = topic ? `${chat_id}:${topic.message_thread_id}` : key
  await useFolder(chatOf(next), folder)
  if (!topic) await reply(key, views.notice("Topik belum aktif", "Folder dipasang di chat ini. Untuk sesi paralel, aktifkan mode topik bot di @BotFather."))
  await reply(next, await screens.home(next, chatOf(next)))
}

async function attachment(message) {
  const photo = message.photo?.at(-1)
  const item = photo || message.document || message.voice || message.audio || message.video
  if (!item) return null
  if (item.file_size > 10 * 1024 * 1024) throw new Error("File terlalu besar, maksimal 10 MB")
  const content = await telegram.download(item.file_id)
  const name = item.file_name || (photo ? "foto.jpg" : "lampiran")
  const textual = new RegExp("\\.(txt|md|js|cjs|mjs|ts|tsx|jsx|json|py|go|rs|java|kt|c|h|cpp|css|html|yml|yaml|toml|sh|log|csv|xml|sql)$", "i")
  const mime = textual.test(name) ? "text/plain" : photo ? "image/jpeg" : item.mime_type || "application/octet-stream"
  return [{ uri: `data:${mime};base64,${content.toString("base64")}`, name }]
}

async function message(input) {
  const chatId = keyOf(input)
  const text = input.text || input.caption || ""
  if (input.forum_topic_created) return
  if (input.reply_to_message && text && !text.startsWith("/")) {
    const replied = input.reply_to_message.message_id
    if (await work.retitle(chatId, replied, text)) return
    if (await asks.typed(chatId, replied, text)) return
  }
  if (text.startsWith("/")) {
    const [head, ...rest] = text.split(" ")
    const name = head.slice(1).split("@")[0].toLowerCase()
    const argument = rest.join(" ").trim()
    if (commands[name]) {
      const view = await commands[name](chatId, argument)
      if (view) await reply(chatId, view)
      return
    }
    const known = await opencode.request("GET", "/api/command", { query: location(chatOf(chatId)) })
    const found = known.find(command => command.name === head.slice(1))
    if (found) return submit(chatId, argument, input.message_id, await attachment(input), found.name)
  }
  const files = await attachment(input)
  if (!text && !files) return
  await submit(chatId, text || "Periksa lampiran ini", input.message_id, files)
}

const lanes = new Map()

function lane(chatId, task) {
  const next = (lanes.get(chatId) || Promise.resolve()).then(task, task)
  lanes.set(chatId, next.catch(() => {}))
  return next
}

async function update(item) {
  const stopped = item.stopped_message_generation
  if (stopped) {
    const run = runs.byDraft(stopped.draft_id)
    if (run && settings.telegram.allowedIds.includes(stopped.chat.id)) await stopSession(run.sessionId)
    return
  }
  const from = item.message?.from || item.callback_query?.from
  if (!from) return
  if (!settings.telegram.allowedIds.includes(from.id)) {
    if (item.message?.chat.type === "private") await reply(from.id, views.notice("Akses ditolak", `ID kamu ${from.id}. Masukkan ke allowedIds di settings.js lalu jalankan ulang.`))
    return
  }
  if (item.callback_query?.message) return callback(item.callback_query)
  if (!item.message) return
  try {
    await lane(keyOf(item.message), () => message(item.message))
  } catch (error) {
    console.error(error.message)
    await reply(keyOf(item.message), views.notice("Gagal", views.clip(error.message, 600)))
  }
}

module.exports = { update, shellDone, menu }
