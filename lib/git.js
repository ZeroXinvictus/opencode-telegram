const { execFile } = require("child_process")

const git = (cwd, ...args) => new Promise((resolve, reject) => {
  execFile("git", ["-C", cwd, "-c", "core.quotepath=false", ...args], { maxBuffer: 20 * 1024 * 1024, timeout: 120000 }, (error, stdout, stderr) => {
    if (error) reject(new Error((stderr || stdout || error.message).trim()))
    else resolve(stdout.trimEnd())
  })
})

const secret = new RegExp("(^|/)(\\.env[^/]*|settings\\.js|state\\.json|id_rsa|id_ed25519|[^/]*\\.(pem|key|p12|keystore|jks)|[^/]*(secret|credential)[^/]*)$", "i")

async function status(cwd) {
  const output = await git(cwd, "status", "--porcelain", "--untracked-files=all")
  const files = output ? output.split("\n") : []
  return {
    files,
    risky: files.map(line => line.slice(3)).filter(name => secret.test(name)),
    branch: await git(cwd, "branch", "--show-current") || "(detached)"
  }
}

async function commit(cwd, message) {
  await git(cwd, "add", "--all")
  await git(cwd, "commit", "-m", message)
  return git(cwd, "log", "-1", "--format=%h %s")
}

async function push(cwd) {
  const upstream = await git(cwd, "rev-parse", "--abbrev-ref", "@{upstream}").catch(() => null)
  return upstream ? git(cwd, "push") : git(cwd, "push", "--set-upstream", "origin", "HEAD")
}

module.exports = { git, status, commit, push }
