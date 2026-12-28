module.exports = {
  telegram: {
    token: "ISI_TOKEN_BOT",
    baseUrl: "http://127.0.0.1:8081",
    allowedIds: [],
    editIntervalMs: 1500,
    liveMode: "draft",
    historyLimit: 8,
    notifyAfterSeconds: 20,
    localApi: true,
    maxFileMb: 1000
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
    contextWarnPercent: 80,
    testCommand: "",
    testTimeoutSeconds: 600
  }
}
