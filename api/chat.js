
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const { message, provider } = req.body || {};

  if (
    typeof message !== "string" ||
    !message.trim() ||
    message.length > 10000
  ) {
    return res.status(400).json({
      error: "Please provide a valid message."
    });
  }

  if (provider !== "gemini") {
    return res.status(400).json({
      error: "Gemini is the provider connected currently."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  if (!apiKey) {
    return res.status(503).json({
      error: "Gemini API key is not configured."
    });
  }

  try {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: "You are NextGen, an intelligent AI assistant. Give helpful, accurate and clear answers. Respond quickly and directly. Avoid unnecessary reasoning for simple questions."
          }]
        },
        contents: [{
          role: "user",
          parts: [{ text: message.trim() }]
        }],
        generationConfig: {
          maxOutputTokens: 2048,
          thinkingConfig: {
            thinkingLevel: "LOW"
          }
        }
      })
    });

    if (!upstream.ok) {
      const raw = await upstream.text();
      let errorMessage = "Gemini request failed.";

      try {
        errorMessage =
          JSON.parse(raw).error?.message || errorMessage;
      } catch {}

      console.error(
        "Gemini API error:",
        upstream.status,
        raw.slice(0, 1000)
      );

      return res
        .status(upstream.status >= 500 ? 503 : upstream.status)
        .json({ error: errorMessage });
    }

    if (!upstream.body) {
      return res.status(502).json({
        error: "Gemini did not open a response stream."
      });
    }

    res.status(200);
    res.setHeader(
      "Content-Type",
      "text/event-stream; charset=utf-8"
    );
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");

    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();

    let buffer = "";
    let disconnected = false;

    res.on("close", () => {
      if (!res.writableEnded) disconnected = true;
    });

    function sendEvent(payload) {
      if (!disconnected && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    }

    function processEvent(event) {
      const line = event
        .split("\n")
        .find(item => item.startsWith("data:"));

      if (!line) return;

      const rawData = line.slice(5).trim();

      if (!rawData || rawData === "[DONE]") return;

      try {
        const chunk = JSON.parse(rawData);

        const text = (
          chunk.candidates?.[0]?.content?.parts || []
        )
          .map(part => part.text || "")
          .join("");

        if (text) {
          sendEvent({ text });
        }

        if (chunk.error?.message) {
          sendEvent({ error: chunk.error.message });
        }
      } catch (error) {
        console.error("Stream parsing error:", error.message);
      }
    }

    while (true) {
      const { value, done } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split("\n\n");
      buffer = events.pop() || "";

      for (const event of events) {
        processEvent(event);
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) {
      processEvent(buffer);
    }

    if (!disconnected && !res.writableEnded) {
      res.end();
    }

  } catch (error) {
    console.error("NextGen API error:", error);

    if (!res.headersSent) {
      return res.status(500).json({
        error: "Something went wrong. Please try again."
      });
    }

    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          error: "The response was interrupted. Please try again."
        })}\n\n`
      );
      res.end();
    }
  }
}
