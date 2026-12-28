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
    data[id] = data[id] || {}
    for (const [field, value] of Object.entries(defaults)) if (data[id][field] === undefined) data[id][field] = value
    return data[id]
  },
  save,
  track(key, messageId) {
    const list = data[key]?.messages || []
    data[key] = data[key] || {}
    data[key].messages = [...list, messageId].slice(-3000)
    save()
  },
  take(key) {
    const list = data[key]?.messages || []
    if (data[key]) data[key].messages = []
    save()
    return list
  },
  chatsBySession(sessionId) {
    const owner = module.exports.duelOwner(sessionId)
    return owner ? [owner] : Object.keys(data).filter(id => data[id]?.sessionId === sessionId)
  },
  duels() {
    return Object.entries(data).filter(([, chat]) => chat.duel).map(([key, chat]) => [key, chat.duel])
  },
  duelOwner(sessionId) {
    return Object.keys(data).find(id => data[id]?.duel?.sides.some(side => side.sessionId === sessionId))
  }
}
