const settings = require("../settings")

const commands = [
  "rm", "rm *", "* rm *", "*/rm *", "* -c *rm *", "rmdir *", "unlink *", "shred *", "truncate *",
  "*-delete*", "git clean*", "git rm *", "git reset --hard*", "git branch -D*", "git push *--force*",
  "del *", "rd *", "Remove-Item*"
]

const open = ["read", "shell", "glob", "grep", "webfetch", "websearch", "subagent", "skill", "external_directory", "execute"]

function rules(agent) {
  const effect = settings.opencode.deletePolicy === "deny" ? "deny" : "ask"
  const allowed = agent === "plan" ? open : [...open, "edit"]
  return [
    ...allowed.map(action => ({ action, resource: "*", effect: "allow" })),
    ...commands.map(resource => ({ action: "shell", resource, effect })),
    { action: "*delete*", resource: "*", effect },
    { action: "*remove*", resource: "*", effect }
  ]
}

module.exports = rules
