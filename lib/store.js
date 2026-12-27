const fs = require("fs")
const path = require("path")

const file = path.join(__dirname, "..", "state.json")
let data = {}
try {
  data = JSON.parse(fs.readFileSync(file, "utf8"))
} catch {}

const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 2))

module.exports = {
  chat(id, defaults) {
    data[id] = data[id] || { ...defaults }
    return data[id]
  },
  save,
  chatsBySession(sessionId) {
    return Object.keys(data).filter(id => data[id].sessionId === sessionId)
  }
}
