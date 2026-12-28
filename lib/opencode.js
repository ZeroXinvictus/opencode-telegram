const { spawn } = require("child_process")
const settings = require("../settings")

const config = settings.opencode
let password = config.password
let child = null

const headers = () => password
  ? { authorization: "Basic " + Buffer.from(`${config.username}:${password}`).toString("base64") }
  : {}

async function request(method, path, { query, body, raw } = {}) {
  const url = new URL(path, config.baseUrl)
  for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value)
  const response = await fetch(url, {
    method,
    headers: { ...headers(), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await response.text()
  const json = text ? JSON.parse(text) : {}
  if (!response.ok) throw new Error(json.message || `OpenCode ${response.status} pada ${path}`)
  return raw || json.data === undefined ? json : json.data
}

const reachable = () => fetch(new URL("/api/info", config.baseUrl), { headers: headers() })
  .then(response => response.status)
  .catch(() => 0)

async function start() {
  const status = await reachable()
  if (status === 200) return
  if (status === 401) throw new Error("Server OpenCode sudah jalan dengan password lain. Matikan proses opencode serve yang lama, atau isi password-nya di settings.js")
  if (!config.autoStart) throw new Error(`Server OpenCode tidak ditemukan di ${config.baseUrl}`)
  const url = new URL(config.baseUrl)
  child = spawn(config.command, ["serve", "--hostname", url.hostname, "--port", url.port || "4096"], {
    cwd: config.directory,
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"]
  })
  let failure = null
  const read = chunk => {
    const found = String(chunk).match(new RegExp("server password\\s+(\\S+)"))
    if (found) password = found[1]
  }
  child.stdout.on("data", read)
  child.stderr.on("data", read)
  child.on("error", error => { failure = error })
  child.on("exit", code => { failure = new Error(`opencode serve berhenti dengan kode ${code}`) })
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise(done => setTimeout(done, 500))
    if (failure) throw failure
    if (await reachable() === 200) return
  }
  throw new Error("opencode serve tidak siap setelah 30 detik")
}

const stop = () => child?.kill()

async function events(onEvent, onConnect) {
  for (;;) {
    try {
      const response = await fetch(new URL("/api/event", config.baseUrl), { headers: headers() })
      if (!response.ok) throw new Error(`event stream ${response.status}`)
      const decoder = new TextDecoder()
      let buffer = ""
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true })
        const blocks = buffer.split("\n\n")
        buffer = blocks.pop()
        for (const block of blocks) {
          const line = block.split("\n").find(item => item.startsWith("data:"))
          if (!line) continue
          const event = JSON.parse(line.slice(5))
          if (event.type === "server.connected") await onConnect()
          else await Promise.resolve(onEvent(event)).catch(error => console.error(event.type, error.message))
        }
      }
    } catch (error) {
      console.error("event:", error.message)
    }
    await new Promise(done => setTimeout(done, 2000))
  }
}

module.exports = { request, start, stop, events }
