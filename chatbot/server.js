// Small proxy: keeps the Gemini API key on the server. No npm packages needed (Node 18+).
const http = require("http");

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const BASE = process.env.GEMINI_BASE || "https://generativelanguage.googleapis.com";
const ORIGIN = process.env.ALLOWED_ORIGIN || "https://sathishsanthosh831-web.github.io";

const SYSTEM = "You are a friendly chatbot on a college class timetable website. " +
  "Reply in the user's language (Tanglish if they write Tanglish), short and clear. " +
  "For timetable, day order and leave questions use only the TIMETABLE DATA below; " +
  "if it is not there, say you don't know. You can also help with studies and general questions.";

const hits = new Map(); // ip -> request times in the last minute
let dayCount = 0, day = "";

function limited(ip) {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; hits.clear(); }
  const list = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (list.length >= 10 || dayCount >= 500) return true;
  list.push(now); hits.set(ip, list); dayCount++;
  return false;
}

http.createServer((req, res) => {
  const origin = req.headers.origin || "";
  res.setHeader("Access-Control-Allow-Origin", ORIGIN);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  const send = (code, msg) => { res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" }); res.end(msg); };

  if (req.method === "OPTIONS") return send(204, "");
  if (req.method === "GET") return send(200, "ok");
  if (req.method !== "POST" || req.url !== "/chat") return send(404, "not found");
  if (origin !== ORIGIN) return send(403, "forbidden");

  let body = "";
  req.on("data", c => { body += c; if (body.length > 20000) req.destroy(); });
  req.on("end", async () => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").pop().trim();
    if (limited(ip)) return send(429, "limit");
    let contents, context;
    try {
      const data = JSON.parse(body);
      context = String(data.context || "").slice(0, 4000);
      contents = data.messages.slice(-10).map(m => ({
        role: m.role === "model" ? "model" : "user",
        parts: [{ text: String(m.text).slice(0, 1000) }],
      }));
      if (!contents.length) throw new Error("empty");
    } catch (e) { return send(400, "bad request"); }

    try {
      const up = await fetch(`${BASE}/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM + "\n\nTIMETABLE DATA:\n" + context }] },
          contents,
        }),
        signal: AbortSignal.timeout(60000),
      });
      if (!up.ok) { console.error("Gemini", up.status, await up.text()); return send(502, "ai error"); }
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" });
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of up.body) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const parts = JSON.parse(line.slice(5)).candidates?.[0]?.content?.parts || [];
          for (const p of parts) if (p.text && !p.thought) res.write(p.text);
        }
      }
      res.end();
    } catch (e) {
      console.error(e);
      if (res.headersSent) res.end(); else send(502, "ai error");
    }
  });
}).listen(process.env.PORT || 3000);
