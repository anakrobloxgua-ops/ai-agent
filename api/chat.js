module.exports = async (req, res) => {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(204).end();
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const apiKey = process.env.ENRAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: { message: "Global API is not configured. Add ENRAI_API_KEY in Vercel Environment Variables." } });
  try {
    const upstream = await fetch("https://enrai.web.id/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(req.body || {})
    });
    res.status(upstream.status);
    const contentType = upstream.headers.get("content-type") || "application/json";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (!upstream.body) return res.end();
    if (upstream.status >= 400) {
      const text = await upstream.text();
      return res.end(text);
    }
    const reader = upstream.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) res.status(502).json({ error: { message: "Could not reach Enrai API: " + error.message } });
    else res.end();
  }
};
