module.exports = {
  telegram: {
    token: "ISI_TOKEN_BOT",
    baseUrl: "https://api.telegram.org",
    allowedIds: [],
    editIntervalMs: 1500,
    liveMode: "draft",
    notifyAfterSeconds: 20
  },
  opencode: {
    autoStart: true,
    command: "opencode",
    baseUrl: "http://127.0.0.1:4096",
    username: "opencode",
    password: "",
    directory: process.cwd(),
    permissions: [
      { action: "*", resource: "*", effect: "allow" },
      { action: "bash", resource: "*", effect: "allow" },
      { action: "shell", resource: "*", effect: "allow" },
      { action: "write", resource: "*", effect: "allow" },
      { action: "edit", resource: "*", effect: "allow" },
      { action: "delete", resource: "*", effect: "ask" },
      { action: "shell", resource: "rm *", effect: "ask" },
      { action: "shell", resource: "rmdir *", effect: "ask" },
      { action: "shell", resource: "unlink *", effect: "ask" },
      { action: "shell", resource: "shred *", effect: "ask" }
    ],
    busyDelivery: "queue",
    contextWarnPercent: 80
  }
}
