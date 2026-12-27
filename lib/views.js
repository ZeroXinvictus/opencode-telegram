const path = require("path")
const settings = require("../settings")
const { escape, render } = require("./markdown")

const button = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) })
const clip = (text, size) => String(text).length > size ? String(text).slice(0, size - 1) + "…" : String(text)
const count = value => value >= 1000000 ? (value / 1000000).toFixed(1) + "M" : value >= 1000 ? (value / 1000).toFixed(1) + "k" : String(value || 0)
const clock = ms => {
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? `${seconds} dtk` : `${Math.floor(seconds / 60)} mnt ${seconds % 60} dtk`
}
const table = (rows, caption) => "<table bordered striped compact>"
  + (caption ? `<caption>${escape(caption)}</caption>` : "")
  + rows.map(([key, value]) => `<tr><td>${escape(key)}</td><td><b>${escape(value)}</b></td></tr>`).join("")
  + "</table>"
const modelName = model => model ? `${model.providerID}/${model.id}` : "bawaan"
const back = () => [button("Kembali ke menu", "home")]

function meter(context) {
  if (!context?.limit) return null
  const percent = Math.min(100, Math.round(context.used / context.limit * 100))
  const filled = Math.round(percent / 10)
  return { percent, text: `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}  ${percent}%  ${count(context.used)} / ${count(context.limit)}` }
}

function home(chat, session, busy, context) {
  const gauge = meter(context)
  const html = "<h2>OpenCode Control</h2>"
    + table([
      ["Status", busy ? "Sedang bekerja" : "Siaga"],
      ["Proyek", path.basename(chat.directory) || chat.directory],
      ["Sesi", session ? clip(session.title || "Tanpa judul", 40) : "Belum dipilih"],
      ["Model", modelName(chat.model)],
      ["Agent", chat.agent || "bawaan"],
      ...(gauge ? [["Konteks", gauge.text]] : []),
      ...(session ? [["Token", `${count(session.tokens.input)} masuk, ${count(session.tokens.output)} keluar`], ["Biaya", `$${session.cost.toFixed(4)}`]] : [])
    ])
    + `<p><code>${escape(chat.directory)}</code></p>`
    + (gauge && gauge.percent >= settings.opencode.contextWarnPercent ? "<blockquote><b>Konteks hampir penuh</b><br>Ringkas sesi supaya jawaban tetap akurat</blockquote>" : "")
    + "<footer>Kirim pesan apa saja untuk memberi tugas</footer>"
  return [html, [
    [button("Sesi baru", "new", "success"), button("Daftar sesi", "sessions:0", "primary")],
    [button("Model", "providers", "primary"), button("Agent", "agents", "primary")],
    [button("Proyek", "projects"), button("Perintah", "commands:0")],
    [button("Perubahan", "diff"), button("Ringkas sesi", "compact")],
    [button("Segarkan", "home"), button("Hentikan", "stop", "danger")]
  ]]
}

function list(title, note, items, page, prefix, size = 6) {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(page, pages - 1)
  const rows = items.slice(current * size, current * size + size).map(item => [button(clip(item.label, 48), item.data, item.active ? "success" : undefined)])
  if (pages > 1) rows.push([
    button("Sebelumnya", `${prefix}:${(current + pages - 1) % pages}`),
    button(`${current + 1} / ${pages}`, `${prefix}:${current}`),
    button("Berikutnya", `${prefix}:${(current + 1) % pages}`)
  ])
  rows.push(back())
  const body = items.length ? `<p>${escape(note)}</p>` : "<blockquote>Belum ada data</blockquote>"
  return [`<h3>${escape(title)}</h3>${body}`, rows]
}

function session(info, active) {
  const html = `<h3>${escape(info.title || "Tanpa judul")}</h3>`
    + table([
      ["Folder", info.location.directory],
      ["Diubah", new Date(info.time.updated).toLocaleString("id-ID")],
      ["Token", `${count(info.tokens.input)} masuk, ${count(info.tokens.output)} keluar`],
      ["Biaya", `$${info.cost.toFixed(4)}`]
    ])
  return [html, [
    [button(active ? "Sedang dipakai" : "Pakai sesi ini", `use:${info.id}`, "success")],
    [button("Hapus", `drop:${info.id}`, "danger"), button("Daftar sesi", "sessions:0")],
    back()
  ]]
}

const states = { running: "jalan", done: "selesai", failed: "gagal" }
const titles = { running: "Sedang bekerja", succeeded: "Selesai", failed: "Gagal", interrupted: "Dihentikan" }

function toolTarget(input) {
  const value = input?.command || input?.filePath || input?.path || input?.pattern || input?.url || input?.query || input?.description
  return value ? clip(String(value).split("\n")[0], 60) : ""
}

function run(state) {
  const live = state.status === "running"
  let html = `<h3>${titles[state.status]}</h3><blockquote expandable>${escape(clip(state.prompt, 600))}</blockquote>`
  const tools = [...state.tools.values()]
  if (tools.length) {
    const totals = tools.reduce((all, tool) => ({ ...all, [tool.name]: (all[tool.name] || 0) + 1 }), {})
    const shown = tools.slice(-8)
    html += `<details${live ? " open" : ""}><summary>Aktivitas: ${tools.length} langkah</summary><table bordered striped compact>`
      + shown.map(tool => `<tr><td><b>${escape(tool.name)}</b></td><td><code>${escape(tool.target || "-")}</code></td><td>${tool.status === "running" ? "<mark>jalan</mark>" : states[tool.status]}</td></tr>`).join("")
      + "</table>"
      + `<p>${escape(Object.entries(totals).map(([name, total]) => `${name} ${total}x`).join("  ·  "))}</p></details>`
  }
  const answer = [...state.texts.values()].filter(Boolean).join("\n\n")
  if (answer) html += "<hr/>" + render(answer.length > 12000 ? "…\n" + answer.slice(-12000) : answer)
  else if (live) html += `<p><i>${escape(state.note || (state.thinking ? "Memikirkan langkah" : "Menunggu model"))}</i></p>`
  if (live && answer && state.note) html += `<p><i>${escape(state.note)}</i></p>`
  if (state.error) html += `<blockquote><b>Kesalahan</b><br>${escape(clip(state.error, 900))}</blockquote>`
  if (live && state.pending.size) {
    html += "<hr/><p><b>Antrean</b></p><table bordered striped compact>"
      + [...state.pending.values()].map((item, i) => `<tr><td>${i + 1}</td><td>${escape(clip(item.text, 80))}</td><td>${item.delivery === "steer" ? "menyela" : "menunggu"}</td></tr>`).join("")
      + "</table>"
  }
  const gauge = meter(state.context)
  if (!live && gauge) html += `<p><code>${escape(gauge.text)}</code></p>`
  const stats = [clock((state.ended || Date.now()) - state.started)]
  if (state.tokens) stats.push(`${count(state.tokens.input)} masuk`, `${count(state.tokens.output)} keluar`)
  if (state.tokens) stats.push("total sesi")
  if (state.cost) stats.push(`$${state.cost.toFixed(4)}`)
  html += `<footer>${escape(stats.join("  ·  "))}</footer>`
  const rows = []
  if (live) {
    [...state.pending].slice(0, 4).forEach(([id, item], i) => rows.push([
      ...(item.delivery === "steer" ? [] : [button(`Sela dengan ${i + 1}`, `steer:${id}`, "primary")]),
      button(`Buang ${i + 1}`, `unqueue:${id}`)
    ]))
    rows.push([button("Hentikan", `halt:${state.sessionId}`, "danger")])
  } else {
    rows.push([button("Lihat perubahan", "show:diff", "primary"), button("Menu", "show:home")])
    if (state.promptId) rows.push([
      button("Undo tugas ini", `undo:${state.promptId}`, "danger"),
      ...(gauge && gauge.percent >= settings.opencode.contextWarnPercent ? [button("Ringkas sesi", "compact", "primary")] : [])
    ])
  }
  return [html, rows]
}

function activity(state) {
  if (state.note) return state.note
  const busy = [...state.tools.values()].reverse().find(tool => tool.status === "running")
  if (busy) return `Menjalankan ${busy.name}`
  if (state.texts.size) return "Menulis jawaban"
  return state.thinking ? "Memikirkan langkah" : "Menunggu model"
}

function draft(state) {
  let html = `<tg-thinking>${escape(activity(state))}</tg-thinking>`
  const tools = [...state.tools.values()].slice(-5)
  if (tools.length) {
    html += "<table bordered striped compact>"
      + tools.map(tool => `<tr><td><b>${escape(tool.name)}</b></td><td><code>${escape(clip(tool.target || "-", 36))}</code></td><td>${tool.status === "running" ? "<mark>jalan</mark>" : states[tool.status]}</td></tr>`).join("")
      + "</table>"
  }
  const answer = [...state.texts.values()].filter(Boolean).join("\n\n")
  if (answer) html += render(answer.length > 3000 ? "…\n" + answer.slice(-3000) : answer)
  return html + `<footer>${clock(Date.now() - state.started)}</footer>`
}

function waiting(state) {
  if (!state.pending.size) return ["<p><b>Antrean kosong</b></p>", []]
  const items = [...state.pending]
  const html = "<h3>Antrean</h3><table bordered striped compact>"
    + items.map(([, item], i) => `<tr><td>${i + 1}</td><td>${escape(clip(item.text, 80))}</td><td>${item.delivery === "steer" ? "menyela" : "menunggu"}</td></tr>`).join("")
    + "</table>"
  return [html, items.slice(0, 4).map(([id, item], i) => [
    ...(item.delivery === "steer" ? [] : [button(`Sela dengan ${i + 1}`, `steer:${id}`, "primary")]),
    button(`Buang ${i + 1}`, `unqueue:${id}`)
  ])]
}

function permission(request) {
  const html = "<h3>Butuh izin</h3>"
    + table([["Aksi", request.action]])
    + `<pre>${escape(clip(request.resources.join("\n"), 1500))}</pre>`
    + (request.message ? `<p>${escape(request.message)}</p>` : "")
  return [html, [
    [button("Izinkan sekali", `perm:once:${request.id}`, "success"), button("Selalu", `perm:always:${request.id}`, "primary")],
    [button("Tolak", `perm:reject:${request.id}`, "danger")]
  ]]
}

function question(state) {
  const field = state.fields[state.index]
  const chosen = state.answer[field.key]
  let html = `<h3>${escape(state.title || "Pertanyaan")}</h3>`
    + `<p><b>${escape(field.title || field.key)}</b></p>`
    + (field.description ? `<p>${escape(field.description)}</p>` : "")
  const options = field.type === "boolean"
    ? [{ value: true, label: "Ya" }, { value: false, label: "Tidak" }]
    : field.options || []
  if (options.some(option => option.description)) {
    html += "<ul>" + options.map(option => `<li><b>${escape(option.label)}</b> ${escape(option.description || "")}</li>`).join("") + "</ul>"
  }
  const rows = options.map((option, i) => [button(clip(option.label, 48), `ans:${state.key}:${i}`, chosen?.includes?.(option.value) ? "success" : undefined)])
  if (field.type === "external") html += `<p><a href="${escape(field.url)}">Buka tautan</a></p>`
  const typed = !options.length || field.custom
  if (typed && field.type !== "external") html += "<footer>Balas pesan ini untuk mengetik jawaban</footer>"
  const actions = []
  if (field.type === "multiselect" || field.type === "external") actions.push(button("Lanjut", `ans:${state.key}:ok`, "primary"))
  actions.push(button("Batal", `ans:${state.key}:no`, "danger"))
  rows.push(actions)
  return [html, rows, options]
}

function diff(files, page = 0) {
  if (!files.length) return ["<h3>Perubahan</h3><blockquote>Tidak ada perubahan di proyek ini</blockquote>", [back()]]
  const total = key => files.reduce((sum, file) => sum + file[key], 0)
  const size = 10
  const pages = Math.ceil(files.length / size)
  const current = Math.min(page, pages - 1)
  const shown = files.slice(current * size, current * size + size)
  const html = "<h3>Perubahan</h3><table bordered striped compact><tr><th>No</th><th>File</th><th>Tambah</th><th>Hapus</th></tr>"
    + shown.map((file, i) => `<tr><td>${current * size + i + 1}</td><td><code>${escape(clip(file.file, 48))}</code></td><td align="right">+${file.additions}</td><td align="right">-${file.deletions}</td></tr>`).join("")
    + "</table>"
    + `<footer>${files.length} file  ·  +${total("additions")}  ·  -${total("deletions")}</footer>`
  const numbers = shown.map((file, i) => button(String(current * size + i + 1), `file:${current * size + i}`))
  const rows = []
  for (let i = 0; i < numbers.length; i += 5) rows.push(numbers.slice(i, i + 5))
  if (pages > 1) rows.push([button("Sebelumnya", `diff:${(current + pages - 1) % pages}`), button(`${current + 1} / ${pages}`, `diff:${current}`), button("Berikutnya", `diff:${(current + 1) % pages}`)])
  rows.push([button("Commit", "commit", "success"), button("Unduh patch", "patch", "primary")], back())
  return [html, rows]
}

function file(item, index) {
  const patch = item.patch || "(tanpa patch)"
  const html = `<h3>${escape(path.basename(item.file))}</h3><p><code>${escape(item.file)}</code></p>`
    + `<pre><code class="language-diff">${escape(patch.slice(0, 6000))}</code></pre>`
    + `<footer>+${item.additions}  ·  -${item.deletions}${patch.length > 6000 ? "  ·  dipotong" : ""}</footer>`
  return [html, [[button("Unduh file ini", `patch:${index}`, "primary"), button("Daftar file", `diff:${Math.floor(index / 10)}`)]]]
}

function commit(draft) {
  const html = "<h3>Siap commit</h3>"
    + table([["Branch", draft.branch], ["File", String(draft.files.length)]])
    + `<pre>${escape(draft.message)}</pre>`
    + `<details><summary>Daftar file</summary><pre>${escape(clip(draft.files.join("\n"), 2500))}</pre></details>`
    + (draft.risky.length ? `<blockquote><b>Periksa dulu, mungkin berisi rahasia</b><br>${draft.risky.slice(0, 10).map(escape).join("<br>")}</blockquote>` : "")
    + "<footer>Semua file di daftar ikut di-commit. Balas pesan ini untuk mengganti pesan commit</footer>"
  return [html, [
    [button("Commit", "save:local", "success"), button("Commit dan push", "save:push", "primary")],
    [button("Tulis ulang", "commit"), button("Batal", "home", "danger")]
  ]]
}

function shell(command, info, output) {
  const running = !info
  const html = `<h3>${running ? "Menjalankan perintah" : info.exit === 0 ? "Perintah berhasil" : "Perintah gagal"}</h3>`
    + `<pre><code class="language-bash">${escape(clip(command, 800))}</code></pre>`
    + (running ? "" : `<pre>${escape((output || "(tanpa output)").slice(-3000))}</pre><footer>exit ${info.exit ?? info.status}</footer>`)
  return [html, []]
}

const notice = (title, text, rows) => [`<h3>${escape(title)}</h3><p>${escape(text)}</p>`, rows || []]

module.exports = { draft, waiting, file, commit, meter, clock, button, back, home, list, session, run, permission, question, diff, shell, notice, table, toolTarget, clip, modelName }
