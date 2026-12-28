const path = require("path")
const settings = require("../settings")
const { escape, render } = require("./markdown")

const button = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) })
const clip = (text, size) => String(text).length > size ? String(text).slice(0, size - 1) + "…" : String(text)
const count = value => value >= 1000000 ? (value / 1000000).toFixed(1) + " jt" : value >= 1000 ? (value / 1000).toFixed(1) + " rb" : String(value || 0)
const clock = ms => {
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? `${seconds} detik` : `${Math.floor(seconds / 60)} menit ${seconds % 60} detik`
}
const date = value => new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })
const table = (rows, head) => "<table bordered striped compact>"
  + (head ? "<tr>" + head.map(cell => `<th>${escape(cell)}</th>`).join("") + "</tr>" : "")
  + rows.map(([key, ...values]) => `<tr><td>${escape(key)}</td>${values.map(value => `<td><b>${escape(value)}</b></td>`).join("")}</tr>`).join("")
  + "</table>"
const modelName = model => model ? `${model.providerID}/${model.id}` : "Bawaan"
const labels = { shell: "Terminal", bash: "Terminal", read: "Baca", write: "Tulis", edit: "Ubah", patch: "Ubah", grep: "Cari teks", glob: "Cari file", webfetch: "Buka web", websearch: "Cari web", subagent: "Subagent", question: "Bertanya", skill: "Skill", execute: "Eksekusi" }
const label = name => labels[name] || name
const marks = { running: "◌", done: "●", failed: "×" }
const toolTable = (tools, size) => "<table bordered striped compact>"
  + tools.map(tool => `<tr><td align="center">${marks[tool.status]}</td><td><b>${escape(label(tool.name))}</b></td><td><code>${escape(clip(tool.target || "-", size))}</code></td></tr>`).join("")
  + "</table>"
const heading = (title, subtitle) => `<h3>${escape(title)}</h3>` + (subtitle ? `<p><i>${escape(subtitle)}</i></p>` : "")
const back = () => [button("Kembali ke menu", "home")]
const notice = (title, text, rows) => [`<h3>${escape(title)}</h3><p>${escape(text)}</p>`, rows || []]

function meter(context) {
  if (!context?.limit) return null
  const percent = Math.min(100, Math.round(context.used / context.limit * 100))
  const filled = Math.round(percent / 10)
  return { percent, text: `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}  ${percent}%`, detail: `${count(context.used)} dari ${count(context.limit)} token` }
}

function home(chat, session, busy, context) {
  const gauge = meter(context)
  const project = path.basename(chat.directory) || chat.directory
  const html = `<h2>${escape(project)}</h2>`
    + `<p>${busy ? "<mark>◌ Sedang memproses</mark>" : "● Siap menerima tugas"}</p>`
    + table([
      ["Sesi", session ? clip(session.title || "Tanpa judul", 40) : "Belum dipilih"],
      ["Model", chat.model?.id || "Bawaan"],
      ["Agent", chat.agent || "Bawaan"]
    ])
    + (gauge ? `<p>Konteks <code>${escape(gauge.text)}</code><br><i>${escape(gauge.detail)}</i></p>` : "")
    + (gauge && gauge.percent >= settings.opencode.contextWarnPercent ? "<blockquote><b>Konteks hampir penuh</b><br>Ringkas sesi agar akurasi tetap terjaga.</blockquote>" : "")
    + `<footer>${escape(chat.directory)}</footer>`
  const rows = [
    [button("Sesi baru", "new", "success"), button("Riwayat", "sessions:0", "primary")],
    [button("Model", "providers"), button("Agent", "agents"), button("Proyek", "projects")],
    [button("Perubahan", "diff"), button("Lainnya", "more_menu")]
  ]
  if (busy) rows.push([button("Hentikan", "stop", "danger")])
  return [html, rows]
}

function extras() {
  return [heading("Alat", "Pilih alat untuk sesi dan proyek aktif") + table([
    ["Mesin waktu", "Kembali atau bercabang dari titik lama"],
    ["Penjaga tes", "Tes otomatis setelah perubahan"],
    ["Adu model", "Kirim /duel diikuti tugas"]
  ]), [
    [button("Mesin waktu", "timeline:0", "primary"), button("Penjaga tes", "guard", "primary")],
    [button("Commit", "commit"), button("Ekspor sesi", "export")],
    [button("Konteks", "usage"), button("Ringkas sesi", "compact")],
    [button("File", "files"), button("Perintah", "commands:0")],
    [button("Skill", "skills"), button("Server MCP", "mcp")],
    [button("Bantuan", "help"), button("Bersihkan layar", "clear")],
    back()
  ]]
}

function help(menu) {
  const groups = [
    ["Sesi", ["menu", "status", "new", "sessions", "history", "rename", "fork", "timeline", "compact", "context", "export", "clear"]],
    ["Tugas", ["stop", "retry", "undo", "duel", "guard", "plan", "build", "model", "agent", "cmd"]],
    ["Proyek dan file", ["project", "files", "find", "get", "diff", "commit", "sh", "topic", "worktree"]],
    ["Lainnya", ["skills", "mcp", "help"]]
  ]
  const described = new Map(menu)
  const html = heading("Daftar perintah", "Ketuk kelompok untuk membuka")
    + groups.map(([title, names], i) => `<details${i ? "" : " open"}><summary>${title}</summary>` + table(names.map(name => [`/${name}`, described.get(name)])) + "</details>").join("")
    + "<footer>Pesan biasa dan file yang dikirim diproses sebagai tugas</footer>"
  return [html, [back()]]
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
  const body = items.length ? `<p>${escape(note)}</p>` : "<blockquote>Belum ada data.</blockquote>"
  return [`<h3>${escape(title)}</h3>${body}`, rows]
}

function session(info, active) {
  const html = `<h3>${escape(info.title || "Tanpa judul")}</h3>`
    + table([
      ["Folder", info.location.directory],
      ["Terakhir diubah", date(info.time.updated)],
      ["Token", `${count(info.tokens.input)} masuk, ${count(info.tokens.output)} keluar`],
      ["Biaya", `$${info.cost.toFixed(4)}`]
    ])
  return [html, [
    [button(active ? "Muat ulang percakapan" : "Buka sesi ini", `use:${info.id}`, "success")],
    [button("Hapus sesi", `drop:${info.id}`, "danger"), button("Riwayat sesi", "sessions:0")],
    back()
  ]]
}

function opened(info, shown, older, limit) {
  const html = `<h3>${escape(info.title || "Sesi tanpa judul")}</h3>`
    + `<p>${shown ? `Menampilkan ${shown} aktivitas terakhir.` : "Sesi ini belum memiliki percakapan."}</p>`
    + `<footer>Terakhir diubah ${escape(date(info.time.updated))}</footer>`
  return [html, older ? [[button("Muat lebih banyak", `older:${limit + settings.telegram.historyLimit}`)]] : []]
}

const titles = { running: "Sedang memproses", succeeded: "Tugas selesai", failed: "Tugas gagal", interrupted: "Tugas dihentikan" }

function toolTarget(input) {
  const value = input?.command || input?.filePath || input?.path || input?.pattern || input?.url || input?.query || input?.description
  return value ? clip(String(value).split("\n")[0], 60) : ""
}

function steps(tools, open) {
  if (!tools.length) return ""
  const totals = tools.reduce((all, tool) => ({ ...all, [label(tool.name)]: (all[label(tool.name)] || 0) + 1 }), {})
  const summary = Object.entries(totals).map(([name, total]) => `${name} ${total}`).join(", ")
  return `<details${open ? " open" : ""}><summary>${tools.length} langkah  ·  ${escape(summary)}</summary>`
    + toolTable(tools.slice(-8), 60)
    + "</details>"
}

const body = (answer, size) => render(answer.length > size ? "…\n" + answer.slice(-size) : answer)

function run(state) {
  const live = state.status === "running"
  const answer = [...state.texts.values()].filter(Boolean).join("\n\n")
  const activities = steps([...state.tools.values()], live)
  let html = `<h3>${titles[state.status]}</h3><blockquote expandable>${escape(clip(state.prompt, 600))}</blockquote>`
  if (live) html += activities + (answer ? "<hr/>" + body(answer, 12000) : `<p><i>${escape(activity(state))}</i></p>`)
  else html += (answer ? body(answer, 12000) : "") + (activities ? "<hr/>" + activities : "")
  if (state.error) html += `<blockquote><b>Rincian kesalahan</b><br>${escape(clip(state.error, 900))}</blockquote>`
  if (live && state.pending.size) html += "<hr/>" + queueTable([...state.pending])
  const gauge = meter(state.context)
  const stats = [clock((state.ended || Date.now()) - state.started)]
  if (state.cost) stats.push(`$${state.cost.toFixed(4)}`)
  if (!live && gauge) stats.push(`konteks ${gauge.percent}%`)
  html += `<footer>${escape(stats.join("  ·  "))}</footer>`
  const rows = []
  if (live) {
    rows.push(...queueButtons([...state.pending]), [button("Hentikan", `halt:${state.sessionId}`, "danger")])
  } else {
    rows.push([button("Perubahan", "show:diff", "primary"), ...(state.promptId ? [button("Batalkan", `undo:${state.promptId}`, "danger")] : []), button("Menu", "show:home")])
    if (gauge && gauge.percent >= settings.opencode.contextWarnPercent) rows.push([button("Ringkas sesi", "compact", "primary")])
  }
  return [html, rows]
}

function past(task) {
  const answer = task.texts.join("\n\n")
  let html = `<blockquote expandable>${escape(clip(task.prompt || "(tanpa teks)", 600))}</blockquote>`
    + (task.files.length ? `<p><i>Lampiran: ${escape(task.files.join(", "))}</i></p>` : "")
    + steps(task.tools)
  if (answer) html += "<hr/>" + body(answer, 6000)
  if (task.error) html += `<blockquote><b>Rincian kesalahan</b><br>${escape(clip(task.error, 600))}</blockquote>`
  html += `<footer>${escape(date(task.created))}</footer>`
  return [html, [[button("Batalkan sejak tugas ini", `undo:${task.id}`)]]]
}

function activity(state) {
  if (state.note) return state.note
  const busy = [...state.tools.values()].reverse().find(tool => tool.status === "running")
  if (busy) return `${label(busy.name)} sedang berjalan`
  if (state.texts.size) return "Menyusun jawaban"
  return state.thinking ? "Menganalisis" : "Menunggu respons model"
}

function draft(state) {
  let html = `<tg-thinking>${escape(activity(state))}</tg-thinking>`
  const tools = [...state.tools.values()].slice(-5)
  if (tools.length) html += toolTable(tools, 36)
  const answer = [...state.texts.values()].filter(Boolean).join("\n\n")
  if (answer) html += body(answer, 3000)
  return html + `<footer>${clock(Date.now() - state.started)}</footer>`
}

const queueTable = items => "<p><b>Antrean instruksi</b></p>"
  + table(items.map(([, item], i) => [String(i + 1), clip(item.text, 80), item.delivery === "steer" ? "Disisipkan" : "Menunggu"]))

const queueButtons = items => items.slice(0, 4).map(([id, item], i) => [
  ...(item.delivery === "steer" ? [] : [button(`Sisipkan ${i + 1}`, `steer:${id}`, "primary")]),
  button(`Hapus ${i + 1}`, `unqueue:${id}`)
])

function waiting(state) {
  if (!state.pending.size) return ["<p><b>Antrean kosong</b></p>", []]
  const items = [...state.pending]
  return [queueTable(items), queueButtons(items)]
}

function permission(request) {
  const html = "<h3>Konfirmasi penghapusan</h3>"
    + "<p>Agent meminta izin untuk menjalankan aksi yang dapat menghapus data.</p>"
    + `<pre>${escape(clip(request.resources.join("\n"), 1500))}</pre>`
    + (request.message ? `<p>${escape(request.message)}</p>` : "")
    + `<footer>Jenis aksi: ${escape(request.action)}</footer>`
  return [html, [[button("Izinkan sekali", `perm:once:${request.id}`, "success"), button("Tolak", `perm:reject:${request.id}`, "danger")]]]
}

function question(state) {
  const field = state.fields[state.index]
  const chosen = state.answer[field.key]
  let html = `<h3>${escape(state.title || "Konfirmasi dari agent")}</h3>`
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
  if (field.type === "multiselect" || field.type === "external") actions.push(button("Lanjutkan", `ans:${state.key}:ok`, "primary"))
  actions.push(button("Batal", `ans:${state.key}:no`, "danger"))
  rows.push(actions)
  return [html, rows, options]
}

function diff(files, page = 0) {
  if (!files.length) return ["<h3>Perubahan</h3><blockquote>Tidak ada perubahan pada proyek ini.</blockquote>", [back()]]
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
    + `<footer>+${item.additions}  ·  -${item.deletions}${patch.length > 6000 ? "  ·  Ditampilkan sebagian" : ""}</footer>`
  return [html, [[button("Unduh file ini", `patch:${index}`, "primary"), button("Daftar file", `diff:${Math.floor(index / 10)}`)]]]
}

function commit(draft) {
  const html = "<h3>Tinjau sebelum commit</h3>"
    + table([["Branch", draft.branch], ["Jumlah file", String(draft.files.length)]])
    + `<pre>${escape(draft.message)}</pre>`
    + `<details><summary>Daftar file</summary><pre>${escape(clip(draft.files.join("\n"), 2500))}</pre></details>`
    + (draft.risky.length ? `<blockquote><b>Perhatian: file berikut mungkin berisi data rahasia</b><br>${draft.risky.slice(0, 10).map(escape).join("<br>")}</blockquote>` : "")
    + "<footer>Seluruh file di atas akan disertakan. Balas pesan ini untuk mengubah pesan commit</footer>"
  return [html, [
    [button("Commit", "save:local", "success"), button("Commit dan push", "save:push", "primary")],
    [button("Susun ulang pesan", "commit"), button("Batal", "home", "danger")]
  ]]
}

function shell(command, info, output) {
  const running = !info
  const html = `<h3>${running ? "Menjalankan perintah" : info.exit === 0 ? "Perintah berhasil" : "Perintah gagal"}</h3>`
    + `<pre><code class="language-bash">${escape(clip(command, 800))}</code></pre>`
    + (running ? "" : `<pre>${escape((output || "(tanpa output)").slice(-3000))}</pre><footer>Kode keluar ${escape(info.exit ?? info.status)}</footer>`)
  return [html, []]
}

function usage(data) {
  const gauge = meter({ used: data.window.measured || data.estimatedTotal, limit: data.window.limit })
  const html = "<h3>Penggunaan konteks</h3>"
    + (gauge ? `<p><code>${escape(gauge.text)}</code><br>${escape(gauge.detail)}</p>` : "")
    + table(data.buckets.filter(bucket => bucket.tokens).sort((a, b) => b.tokens - a.tokens).map(bucket => [bucket.id, count(bucket.tokens)]), ["Komponen", "Token"])
    + `<footer>Sudah diringkas ${data.compactionCount} kali</footer>`
  return [html, [[button("Ringkas sesi", "compact", "primary")], back()]]
}

function files(entries, title, note) {
  const html = `<h3>${escape(title)}</h3><p><code>${escape(note)}</code></p>`
    + (entries.length ? `<pre>${escape(clip(entries.slice(0, 80).map(entry => `${entry.type === "directory" ? "[dir] " : "      "}${entry.path}`).join("\n"), 3500))}</pre>` : "<blockquote>Tidak ditemukan.</blockquote>")
    + `<footer>${entries.length} entri</footer>`
  return [html, [back()]]
}

function catalog(title, rows, head) {
  const html = `<h3>${escape(title)}</h3>` + (rows.length ? table(rows.slice(0, 40), head) : "<blockquote>Belum ada yang terpasang.</blockquote>")
  return [html, [back()]]
}

const sideStates = { running: "Bekerja", collecting: "Menghitung", succeeded: "Selesai", failed: "Gagal", interrupted: "Dihentikan" }
const letters = ["A", "B"]

function duelPick(draft, page) {
  const step = draft.chosen.length ? `Model A: ${draft.chosen[0].name}. Sekarang pilih model B.` : "Pilih model A."
  if (draft.provider === null) {
    const providers = draft.providers.map((id, i) => ({ label: `${id} (${draft.models.filter(model => model.providerID === id).length})`, data: `duelprov:${i}` }))
    return list("Adu model", `${step} Tentukan penyedianya terlebih dahulu.`, providers, page, "duelpage", 8)
  }
  const items = draft.models
    .map((model, i) => ({ model, label: model.name, data: `duelpick:${i}`, active: draft.chosen.includes(model) }))
    .filter(item => item.model.providerID === draft.provider)
  const [html, rows] = list("Adu model", step, items, page, "duelpage")
  if (draft.providers.length > 1) rows.splice(-1, 0, [button("Ganti penyedia", "duelprov")])
  return [html, rows]
}

function duel(state) {
  const busy = state.sides.some(side => side.status === "running" || side.status === "collecting")
  const total = (side, key) => side.files.reduce((sum, file) => sum + file[key], 0)
  const row = (label, value) => [label, ...state.sides.map(value)]
  let html = `<h3>${busy ? "Adu model berlangsung" : "Adu model selesai"}</h3><blockquote expandable>${escape(clip(state.task, 600))}</blockquote>`
    + table([
      row("Model", side => clip(side.name, 24)),
      row("Status", side => sideStates[side.status] + (side.status === "running" && side.note ? ` (${side.note})` : "")),
      row("Langkah", side => String(side.steps)),
      row("Durasi", side => clock((side.ended || Date.now()) - state.started)),
      row("Biaya", side => `$${side.cost.toFixed(4)}`),
      ...(busy ? [] : [
        row("File", side => String(side.files.length)),
        row("Baris", side => `+${total(side, "additions")} -${total(side, "deletions")}`)
      ])
    ], ["", "A", "B"])
  html += state.sides.map((side, i) => side.answer || side.files.length
    ? `<details><summary>Model ${letters[i]}: ${escape(clip(side.name, 40))}</summary>`
      + (side.files.length ? `<pre>${escape(clip(side.files.map(file => `${file.file}  +${file.additions} -${file.deletions}`).join("\n"), 1200))}</pre>` : "")
      + body(side.answer || "", 3000) + "</details>"
    : "").join("")
  html += `<footer>${busy ? "Kedua model bekerja pada salinan terpisah. Proyek asli belum berubah" : "Pilih hasil yang akan diterapkan ke proyek"}</footer>`
  const rows = busy ? [[button("Hentikan", "duelstop", "danger")]] : [
    [button("Pakai A", "duelwin:0", "success"), button("Pakai B", "duelwin:1", "success")],
    [button("Patch A", "duelpatch:0"), button("Patch B", "duelpatch:1")],
    [button("Buang keduanya", "duelstop:discard", "danger")]
  ]
  return [html, rows]
}

function point(task, index) {
  const html = "<h3>Titik waktu</h3>"
    + `<blockquote expandable>${escape(clip(task.prompt || "(tanpa teks)", 800))}</blockquote>`
    + steps(task.tools)
    + (task.texts.length ? `<details><summary>Jawaban</summary>${body(task.texts.join("\n\n"), 3000)}</details>` : "")
    + `<footer>${escape(date(task.created))}</footer>`
  return [html, [
    [button("Kembali ke sebelum tugas ini", `jump:${index}`, "danger")],
    [button("Cabangkan dari titik ini", `branch:${index}`, "primary")],
    [button("Daftar titik", "timeline:0")]
  ]]
}

function guard(line) {
  const html = "<h3>Penjaga tes</h3>"
    + (line
      ? `<p>Perintah ini dijalankan otomatis setiap tugas yang mengubah proyek selesai.</p><pre><code class="language-bash">${escape(clip(line, 600))}</code></pre><footer>Kirim /guard off untuk menonaktifkan</footer>`
      : "<blockquote>Belum aktif.</blockquote><p>Contoh penggunaan: <code>/guard npm test</code></p>")
  return [html, line ? [[button("Jalankan sekarang", "guardrun", "primary")], back()] : [back()]]
}

function test(line, result) {
  const title = !result ? "Menjalankan tes" : result.passed ? "Tes lulus" : "Tes gagal"
  const html = `<h3>${title}</h3><pre><code class="language-bash">${escape(clip(line, 600))}</code></pre>`
    + (result ? `<details${result.passed ? "" : " open"}><summary>Output</summary><pre>${escape((result.output || "(tanpa output)").slice(-2500))}</pre></details>`
      + `<footer>${clock(result.duration)}  ·  Kode keluar ${escape(result.code)}</footer>` : "")
  return [html, result && !result.passed ? [[button("Perbaiki", "fix", "success"), button("Jalankan ulang", "guardrun")]] : []]
}

module.exports = {
  duelPick, duel, point, guard, test,
  button, back, notice, home, extras, help, list, session, opened, past, run, draft, waiting,
  permission, question, diff, file, commit, shell, usage, files, catalog, meter, clock, date, table, toolTarget, clip, modelName, label, heading
}
