module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const apiKey = process.env.ENRAI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: { message: "Global API is not configured. Add ENRAI_API_KEY in Vercel Environment Variables." } });
  try {
    const upstream = await fetch("https://enrai.web.id/v1/models", {
      headers: { "Authorization": `Bearer ${apiKey}` }
    });
    const body = await upstream.text();
    res.status(upstream.status).setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  } catch (error) {
    res.status(502).json({ error: { message: "Could not reach Enrai API: " + error.message } });
  }
};