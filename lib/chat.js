const settings = require("../settings")
const telegram = require("./telegram")
const opencode = require("./opencode")
const views = require("./views")
const store = require("./store")
const media = require("./media")

async function clear(key) {
  const ids = store.take(key)
  const { chat_id } = telegram.target(key)
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100)
    await telegram.call("deleteMessages", { chat_id, message_ids: batch }).catch(async () => {
      for (const id of batch) await telegram.call("deleteMessage", { chat_id, message_id: id }).catch(() => {})
    })
  }
}

function group(messages) {
  const tasks = []
  for (const item of messages) {
    if (item.type === "user") tasks.push({ id: item.id, prompt: media.strip(item.text), files: (item.files || []).map(file => file.name).filter(Boolean), texts: [], tools: [], created: item.time.created })
    else if (item.type === "shell") tasks.push({ shell: item })
    else if (item.type === "assistant" && tasks.length && !tasks.at(-1).shell) {
      const task = tasks.at(-1)
      for (const part of item.content) {
        if (part.type === "text" && part.text) task.texts.push(part.text)
        if (part.type === "tool") task.tools.push({ name: part.name, target: views.toolTarget(part.state.input), status: part.state.status === "error" ? "failed" : "done" })
      }
      if (item.error) task.error = item.error.message
    }
  }
  return tasks
}

async function load(sessionId, limit) {
  const path = `/api/session/${sessionId}/message`
  let query = { limit: 200, order: "desc" }
  const messages = []
  for (let page = 0; page < 15; page++) {
    const response = await opencode.request("GET", path, { query, raw: true })
    messages.push(...response.data)
    const full = messages.filter(item => item.type === "user" || item.type === "shell").length > limit
    if (full || response.data.length < 200 || !response.cursor?.next) break
    query = { limit: 200, cursor: response.cursor.next }
  }
  const tasks = group(messages.reverse())
  return { tasks: tasks.slice(-limit), older: tasks.length > limit }
}

async function restore(key, chat, limit = settings.telegram.historyLimit) {
  const info = await opencode.request("GET", `/api/session/${chat.sessionId}`)
  const { tasks, older } = await load(chat.sessionId, limit)
  await telegram.send(key, ...views.opened(info, tasks.length, older, limit))
  for (const task of tasks) {
    if (task.shell) {
      const [html] = views.shell(task.shell.command, task.shell, task.shell.output?.output)
      await telegram.send(key, html)
    } else {
      chat.undo = Object.fromEntries([...Object.entries(chat.undo || {}), [task.id, chat.sessionId]].slice(-60))
      await telegram.send(key, ...views.past(task))
    }
    await telegram.sleep(350)
  }
  await media.resend(key, chat)
  store.save()
}

module.exports = { clear, restore, load }
