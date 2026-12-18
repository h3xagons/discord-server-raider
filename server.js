import http from "node:http";
import { Client, GatewayIntentBits } from "discord.js";

const PORT = process.env.PORT || 3000;

const botRuns = new Map();

function ensureRun(id, label = id) {
  if (!botRuns.has(id)) {
    botRuns.set(id, {
      id,
      label,
      running: false,
      stopRequested: false,
      logs: [],
    });
  }
  return botRuns.get(id);
}

function logBot(run, msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  run.logs.push(line);
  if (run.logs.length > 300) {
    run.logs.shift();
  }
  console.log(`[${run.label}] ${line}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runSingleBot(config) {
  const id = String(config.id || "bot-1");
  const label = String(config.label || id);
  const run = ensureRun(id, label);

  if (run.running) {
    return;
  }

  run.label = label;
  run.running = true;
  run.stopRequested = false;
  run.logs = [];

  logBot(run, "Starting client...");

  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  if (client.rest && typeof client.rest.on === "function") {
    client.rest.on("rateLimit", (info) => {
      const ms = info?.retryAfter ?? info?.timeToReset ?? 0;
      logBot(run, `Rate limited (${info?.global ? "global" : "route"}), retry in ${ms}ms`);
    });
  }

  try {
    await client.login(config.token);
    logBot(run, `Logged in as ${client.user.tag}`);

    const channel = await client.channels.fetch(config.channelId);
    if (!channel || !channel.isTextBased() || typeof channel.send !== "function") {
      throw new Error("Channel not found or not a sendable text channel.");
    }

    const ping = String(config.ping || "").trim();
    const allowedMentions = {
      parse: [],
      users: [],
      roles: [],
    };
    if (ping.includes("@everyone") || ping.includes("@here")) {
      allowedMentions.parse.push("everyone");
    }
    const roleMatches = [...ping.matchAll(/<@&(\d+)>/g)].map((m) => m[1]);
    if (roleMatches.length > 0) {
      allowedMentions.roles = roleMatches;
    }
    const userMatches = [...ping.matchAll(/<@!?(\d+)>/g)].map((m) => m[1]);
    if (userMatches.length > 0) {
      allowedMentions.users = userMatches;
    }

    const count = Number(config.count);
    const delay = Number(config.delay);

    for (let i = 1; i <= count; i++) {
      if (run.stopRequested) {
        logBot(run, "Stopped by user.");
        break;
      }

      const parts = [];
      if (ping) parts.push(ping);
      parts.push(String(config.message));
      if (config.addCounter) parts.push(`(${i}/${count})`);

      await channel.send({
        content: parts.join(" "),
        tts: Boolean(config.tts),
        allowedMentions,
      });

      logBot(run, `Sent ${i}/${count}`);

      if (i < count && !run.stopRequested) {
        await sleep(delay * 1000);
      }
    }

    logBot(run, "Finished.");
  } catch (err) {
    logBot(run, `Error: ${err.message || String(err)}`);
  } finally {
    try {
      await client.destroy();
    } catch {}
    run.running = false;
    run.stopRequested = false;
  }
}

const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Multi-Bot Discord Sender</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #1e1f22; color: #f2f3f5; margin: 0; padding: 24px; }
    .wrap { max-width: 920px; margin: 0 auto; }
    .toolbar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; align-items: center; }
    .bots { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 16px; }
    .card { background: #2b2d31; padding: 16px; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,0.3); }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    label { display: block; margin-top: 10px; font-size: 0.85rem; color: #dbdee1; }
    input[type="text"], input[type="password"], input[type="number"], textarea {
      width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px;
      border-radius: 6px; border: 1px solid #3f4147; background: #1e1f22; color: #f2f3f5;
    }
    textarea { min-height: 64px; resize: vertical; }
    .row { display: flex; gap: 10px; }
    .row > div { flex: 1; }
    .options { display: flex; gap: 14px; margin-top: 10px; flex-wrap: wrap; }
    .options label { margin-top: 0; display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .buttons { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    button { padding: 9px 12px; border: none; border-radius: 6px; font-weight: 600; cursor: pointer; }
    .primary { background: #5865f2; color: #fff; }
    .danger { background: #da373c; color: #fff; }
    .neutral { background: #4e5058; color: #fff; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    pre {
      margin-top: 12px; background: #111214; padding: 10px; border-radius: 6px;
      height: 140px; overflow-y: auto; font-size: 0.8rem; white-space: pre-wrap;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="toolbar">
      <h1 style="margin:0;font-size:1.35rem;flex:1;">Multi-Bot Discord Sender</h1>
      <button id="addBotBtn" class="neutral" type="button">+ Add Bot</button>
      <button id="startAllBtn" class="primary" type="button">Start All</button>
      <button id="stopAllBtn" class="danger" type="button">Stop All</button>
    </div>
    <div id="botsContainer" class="bots"></div>
  </div>

  <script>
    const container = document.getElementById("botsContainer");
    let botCounter = 0;

    function createBotCard(initial = {}) {
      botCounter += 1;
      const id = initial.id || "bot-" + botCounter;
      const card = document.createElement("div");
      card.className = "card";
      card.dataset.botId = id;

      card.innerHTML =
        '<div class="card-head">' +
          '<input class="labelInput" type="text" value="' + (initial.label || "Bot " + botCounter) + '" style="margin-top:0;font-weight:600;" />' +
          '<button class="neutral removeBtn" type="button">Remove</button>' +
        '</div>' +
        '<label>Bot Token</label><input class="tokenInput" type="password" placeholder="Paste bot token" />' +
        '<label>Channel ID</label><input class="channelInput" type="text" placeholder="e.g. 123456789012345678" />' +
        '<label>Who to Ping (optional)</label><input class="pingInput" type="text" value="@everyone" />' +
        '<label>Message</label><textarea class="msgInput" placeholder="Message for this bot..."></textarea>' +
        '<div class="row">' +
          '<div><label>Count</label><input class="countInput" type="number" min="1" value="5" /></div>' +
          '<div><label>Delay (s)</label><input class="delayInput" type="number" min="0" step="0.1" value="2" /></div>' +
        '</div>' +
        '<div class="options">' +
          '<label><input class="ttsInput" type="checkbox" /> TTS</label>' +
          '<label><input class="counterInput" type="checkbox" checked /> Counter (1/5)</label>' +
        '</div>' +
        '<div class="buttons">' +
          '<button class="primary startBtn" type="button">Start</button>' +
          '<button class="danger stopBtn" type="button" disabled>Stop</button>' +
        '</div>' +
        '<pre class="logsBox">Ready.</pre>';

      card.querySelector(".removeBtn").addEventListener("click", () => {
        if (container.children.length > 1) card.remove();
      });

      card.querySelector(".startBtn").addEventListener("click", () => startCard(card));
      card.querySelector(".stopBtn").addEventListener("click", () => stopBot(id));

      container.appendChild(card);
    }

    function readCard(card) {
      return {
        id: card.dataset.botId,
        label: card.querySelector(".labelInput").value.trim() || card.dataset.botId,
        token: card.querySelector(".tokenInput").value.trim(),
        channelId: card.querySelector(".channelInput").value.trim(),
        ping: card.querySelector(".pingInput").value.trim(),
        message: card.querySelector(".msgInput").value.trim(),
        count: Number(card.querySelector(".countInput").value),
        delay: Number(card.querySelector(".delayInput").value),
        tts: card.querySelector(".ttsInput").checked,
        addCounter: card.querySelector(".counterInput").checked,
      };
    }

    async function startCard(card) {
      const payload = readCard(card);
      if (!payload.token || !payload.channelId || !payload.message) {
        alert(payload.label + ": fill in Bot Token, Channel ID, and Message.");
        return;
      }
      const res = await fetch("/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bots: [payload] }),
      });
      const data = await res.json();
      if (!res.ok) alert(data.error || "Failed to start");
    }

    async function stopBot(id) {
      await fetch("/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id] }),
      });
    }

    document.getElementById("addBotBtn").addEventListener("click", () => createBotCard());

    document.getElementById("startAllBtn").addEventListener("click", async () => {
      const cards = [...container.querySelectorAll(".card")];
      const bots = cards.map(readCard).filter((b) => b.token && b.channelId && b.message);
      if (bots.length === 0) {
        alert("Fill in Token, Channel ID, and Message on at least one bot.");
        return;
      }
      await fetch("/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bots }),
      });
    });

    document.getElementById("stopAllBtn").addEventListener("click", async () => {
      const ids = [...container.querySelectorAll(".card")].map((c) => c.dataset.botId);
      await fetch("/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
    });

    async function pollStatus() {
      try {
        const res = await fetch("/status");
        const data = await res.json();
        const runs = data.bots || {};
        for (const card of container.querySelectorAll(".card")) {
          const id = card.dataset.botId;
          const run = runs[id];
          const startBtn = card.querySelector(".startBtn");
          const stopBtn = card.querySelector(".stopBtn");
          const logsBox = card.querySelector(".logsBox");
          if (run) {
            startBtn.disabled = Boolean(run.running);
            stopBtn.disabled = !run.running;
            if (Array.isArray(run.logs) && run.logs.length > 0) {
              logsBox.textContent = run.logs.join("\\n");
              logsBox.scrollTop = logsBox.scrollHeight;
            }
          }
        }
      } catch {}
    }

    createBotCard({ label: "Bot 1" });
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
    const bots = {};
    for (const [id, run] of botRuns.entries()) {
      bots[id] = {
        label: run.label,
        running: run.running,
        logs: run.logs,
      };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ bots }));
    return;
  }

  if (req.method === "POST" && req.url === "/start") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const parsed = JSON.parse(body);
      const bots = Array.isArray(parsed.bots) ? parsed.bots : [parsed];
      for (const cfg of bots) {
        if (cfg && cfg.token && cfg.channelId && cfg.message) {
          runSingleBot(cfg);
        }
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON body." }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/stop") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const parsed = JSON.parse(body);
      const ids = Array.isArray(parsed.ids) ? parsed.ids : [];
      for (const id of ids) {
        const run = botRuns.get(id);
        if (run) run.stopRequested = true;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON body." }));
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`GUI running at http://localhost:${PORT}`);
});
