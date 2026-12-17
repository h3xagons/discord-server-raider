import http from "node:http";
import { Client, GatewayIntentBits } from "discord.js";

const PORT = process.env.PORT || 3000;

let activeRun = {
  running: false,
  stopRequested: false,
  logs: [],
};

function logMessage(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  activeRun.logs.push(line);
  if (activeRun.logs.length > 300) {
    activeRun.logs.shift();
  }
  console.log(line);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runSender(config) {
  if (activeRun.running) {
    return;
  }

  activeRun = {
    running: true,
    stopRequested: false,
    logs: [],
  };

  logMessage("Starting client...");

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  try {
    await client.login(config.token);
    logMessage(`Logged in as ${client.user.tag}`);

    const channel = await client.channels.fetch(config.channelId);
    if (!channel || !channel.isTextBased() || typeof channel.send !== "function") {
      throw new Error("Channel not found or not a sendable text channel.");
    }

    const allowedMentions = {
      parse: [],
      users: [],
      roles: [],
    };
    if (config.ping.includes("@everyone") || config.ping.includes("@here")) {
      allowedMentions.parse.push("everyone");
    }
    const roleMatches = [...config.ping.matchAll(/<@&(\d+)>/g)].map((m) => m[1]);
    if (roleMatches.length > 0) {
      allowedMentions.roles = roleMatches;
    }
    const userMatches = [...config.ping.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]);
    if (userMatches.length > 0) {
      allowedMentions.users = userMatches;
    }

    for (let i = 1; i <= config.count; i++) {
      if (activeRun.stopRequested) {
        logMessage("Stopped by user.");
        break;
      }

      const parts = [];
      if (config.ping) parts.push(config.ping);
      parts.push(config.message);
      if (config.addCounter) parts.push(`(${i}/${config.count})`);

      const content = parts.join(" ");

      await channel.send({
        content,
        tts: Boolean(config.tts),
        allowedMentions,
      });

      logMessage(`Sent ${i}/${config.count}`);

      if (i < config.count && !activeRun.stopRequested) {
        await sleep(config.delay * 1000);
      }
    }

    logMessage("Finished.");
  } catch (err) {
    logMessage(`Error: ${err.message || String(err)}`);
  } finally {
    try {
      await client.destroy();
    } catch {}
    activeRun.running = false;
    activeRun.stopRequested = false;
  }
}

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Discord Sender GUI</title>
  <style>
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #1e1f22;
      color: #f2f3f5;
      margin: 0;
      padding: 24px;
    }
    .card {
      max-width: 560px;
      margin: 0 auto;
      background: #2b2d31;
      padding: 20px;
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
    }
    h1 { margin-top: 0; font-size: 1.3rem; }
    label { display: block; margin-top: 12px; font-size: 0.9rem; color: #dbdee1; }
    input[type="text"], input[type="password"], input[type="number"], textarea {
      width: 100%;
      box-sizing: border-box;
      margin-top: 4px;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid #3f4147;
      background: #1e1f22;
      color: #f2f3f5;
      font-size: 0.95rem;
    }
    textarea { min-height: 76px; resize: vertical; }
    .row { display: flex; gap: 12px; }
    .row > div { flex: 1; }
    .options { display: flex; gap: 18px; margin-top: 12px; flex-wrap: wrap; }
    .options label { margin-top: 0; display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .buttons { display: flex; gap: 10px; margin-top: 16px; }
    button {
      flex: 1;
      padding: 10px 14px;
      border: none;
      border-radius: 6px;
      font-weight: 600;
      cursor: pointer;
      font-size: 0.95rem;
    }
    #startBtn { background: #5865f2; color: white; }
    #startBtn:disabled { opacity: 0.5; cursor: not-allowed; }
    #stopBtn { background: #da373c; color: white; }
    #stopBtn:disabled { opacity: 0.5; cursor: not-allowed; }
    pre {
      margin-top: 16px;
      background: #111214;
      padding: 12px;
      border-radius: 6px;
      height: 180px;
      overflow-y: auto;
      font-size: 0.85rem;
      white-space: pre-wrap;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>Discord Message Sender</h1>

    <label>Bot Token</label>
    <input id="token" type="password" placeholder="Paste bot token here" />

    <label>Channel ID</label>
    <input id="channelId" type="text" placeholder="e.g. 123456789012345678" />

    <label>Who to Ping (default @everyone, or leave blank)</label>
    <input id="ping" type="text" value="@everyone" />

    <label>Message</label>
    <textarea id="message" placeholder="Type your message..."></textarea>

    <div class="row">
      <div>
        <label>Number of Messages</label>
        <input id="count" type="number" min="1" value="5" />
      </div>
      <div>
        <label>Delay (seconds)</label>
        <input id="delay" type="number" min="0" step="0.1" value="2" />
      </div>
    </div>

    <div class="options">
      <label><input id="tts" type="checkbox" /> Enable TTS</label>
      <label><input id="addCounter" type="checkbox" checked /> Add counter (1/5)</label>
    </div>

    <div class="buttons">
      <button id="startBtn" type="button">Start Sending</button>
      <button id="stopBtn" type="button" disabled>Stop</button>
    </div>

    <pre id="logs">Ready.</pre>
  </div>

  <script>
    const startBtn = document.getElementById("startBtn");
    const stopBtn = document.getElementById("stopBtn");
    const logsEl = document.getElementById("logs");

    startBtn.addEventListener("click", async () => {
      const payload = {
        token: document.getElementById("token").value.trim(),
        channelId: document.getElementById("channelId").value.trim(),
        ping: document.getElementById("ping").value.trim(),
        message: document.getElementById("message").value.trim(),
        count: Number(document.getElementById("count").value),
        delay: Number(document.getElementById("delay").value),
        tts: document.getElementById("tts").checked,
        addCounter: document.getElementById("addCounter").checked,
      };

      if (!payload.token || !payload.channelId || !payload.message) {
        alert("Please fill in Bot Token, Channel ID, and Message.");
        return;
      }
      if (!Number.isInteger(payload.count) || payload.count < 1) {
        alert("Number of messages must be at least 1.");
        return;
      }
      if (Number.isNaN(payload.delay) || payload.delay < 0) {
        alert("Delay must be 0 or greater.");
        return;
      }

      const res = await fetch("/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to start");
      }
    });

    stopBtn.addEventListener("click", async () => {
      await fetch("/stop", { method: "POST" });
    });

    async function pollStatus() {
      try {
        const res = await fetch("/status");
        const data = await res.json();
        startBtn.disabled = data.running;
        stopBtn.disabled = !data.running;
        if (data.logs && data.logs.length > 0) {
          logsEl.textContent = data.logs.join("\\n");
          logsEl.scrollTop = logsEl.scrollHeight;
        }
      } catch {}
    }

    setInterval(pollStatus, 700);
    pollStatus();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(HTML_PAGE);
    return;
  }

  if (req.method === "GET" && req.url === "/status") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        running: activeRun.running,
        logs: activeRun.logs,
      })
    );
    return;
  }

  if (req.method === "POST" && req.url === "/start") {
    if (activeRun.running) {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Already running." }));
      return;
    }

    let body = "";
    for await (const chunk of req) {
      body += chunk;
    }

    try {
      const config = JSON.parse(body);
      runSender(config);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON body." }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/stop") {
    activeRun.stopRequested = true;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`GUI running at http://localhost:${PORT}`);
});
