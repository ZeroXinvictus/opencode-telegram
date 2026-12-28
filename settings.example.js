module.exports = {
  telegram: {
    token: "ISI_TOKEN_BOT",
    baseUrl: "https://api.telegram.org",
    allowedIds: [],
    editIntervalMs: 1500,
    liveMode: "draft",
    historyLimit: 8,
    maxFileMB: 100,
    notifyAfterSeconds: 20
  },
  opencode: {
    autoStart: true,
    command: "opencode",
    baseUrl: "http://127.0.0.1:4096",
    username: "opencode",
    password: "",
    directory: process.cwd(),
    deletePolicy: "ask",
    busyDelivery: "queue",
    contextWarnPercent: 80
  }
}
