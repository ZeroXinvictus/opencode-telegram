const settings = require("./settings")
const telegram = require("./lib/telegram")
const opencode = require("./lib/opencode")
const runs = require("./lib/runs")
const asks = require("./lib/asks")
const bot = require("./lib/bot")
const duel = require("./lib/duel")

async function onEvent({ type, data }) {
  if (type === "session.created" && data.parentID) asks.parents.set(data.sessionID, data.parentID)
  else if (type === "permission.asked") await asks.askPermission(data)
  else if (type === "permission.replied") await asks.permissionDone(data.requestID, data.reply)
  else if (type === "form.created") await asks.askForm(data.form)
  else if (type === "form.replied") await asks.formDone(data.id, "Sudah dijawab")
  else if (type === "form.cancelled") await asks.formDone(data.id, "Pertanyaan dibatalkan")
  else if (type === "session.shell.ended") await bot.shellDone(data)
  else if (type.startsWith("session.") && !duel.handle(type, data)) await runs.handle(type, data)
}

async function poll() {
  let offset = 0
  for (;;) {
    try {
      const updates = await telegram.call("getUpdates", { offset, timeout: 50, allowed_updates: ["message", "callback_query", "stopped_message_generation"] }, AbortSignal.timeout(60000))
      for (const item of updates) {
        offset = item.update_id + 1
        bot.update(item).catch(error => console.error(error.message))
      }
    } catch (error) {
      console.error("telegram:", error.message)
      if (error.code === 401) process.exit(1)
      await telegram.sleep(3000)
    }
  }
}

async function main() {
  await opencode.start()
  const me = await telegram.call("getMe")
  await telegram.call("setMyCommands", { commands: bot.menu.map(([command, description]) => ({ command, description })) })
  opencode.events(onEvent, async () => {
    await runs.recover()
    await duel.recover()
  })
  console.log(`@${me.username} aktif, OpenCode di ${settings.opencode.baseUrl}`)
  if (!settings.telegram.allowedIds.length) console.log("allowedIds masih kosong, kirim pesan ke bot untuk melihat ID kamu")
  await poll()
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    opencode.stop()
    process.exit(0)
  })
}

main().catch(error => {
  console.error(error.message)
  opencode.stop()
  process.exit(1)
})
