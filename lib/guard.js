const { spawn } = require("child_process")
const settings = require("../settings")
const telegram = require("./telegram")
const views = require("./views")
const store = require("./store")

const busy = new Set()
const writers = ["edit", "write", "patch", "shell", "execute", "subagent"]
const command = chat => chat.guard ?? settings.opencode.testCommand

function execute(directory, line) {
  return new Promise(resolve => {
    const started = Date.now()
    const grouped = process.platform !== "win32"
    const child = spawn(line, { cwd: directory, shell: true, detached: grouped })
    let output = ""
    let expired = false
    const collect = chunk => output = (output + chunk).slice(-20000)
    child.stdout.on("data", collect)
    child.stderr.on("data", collect)
    const timer = setTimeout(() => {
      expired = true
      if (grouped) process.kill(-child.pid, "SIGKILL")
      else child.kill()
    }, settings.opencode.testTimeoutSeconds * 1000)
    const finish = code => {
      clearTimeout(timer)
      resolve({ code: expired ? "waktu habis" : code, passed: code === 0 && !expired, output: output.trim(), duration: Date.now() - started })
    }
    child.on("error", error => {
      collect(error.message)
      finish(1)
    })
    child.on("close", finish)
  })
}

async function check(key, chat) {
  const line = command(chat)
  if (!line) return "Perintah tes belum diatur."
  if (busy.has(key)) return "Tes masih berjalan."
  busy.add(key)
  try {
    const message = await telegram.send(key, ...views.test(line))
    const result = await execute(chat.directory, line)
    chat.guardLast = { command: line, output: result.output.slice(-6000), code: result.code }
    store.save()
    await telegram.edit(key, message.message_id, ...views.test(line, result))
    return ""
  } finally {
    busy.delete(key)
  }
}

async function after(run) {
  if (run.status !== "succeeded") return
  const chat = store.chat(run.chatId, {})
  const changed = [...run.tools.values()].some(tool => writers.includes(tool.name))
  if (changed && chat.directory && command(chat)) await check(run.chatId, chat)
}

const repair = chat => chat.guardLast && `Perintah tes \`${chat.guardLast.command}\` gagal dengan kode ${chat.guardLast.code}. `
  + `Perbaiki penyebabnya, lalu jalankan ulang tes untuk memastikan berhasil. Jangan mengubah tes hanya agar lolos.\n\nOutput:\n${chat.guardLast.output}`

module.exports = { command, check, after, repair }
