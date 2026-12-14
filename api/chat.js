
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const { message, provider, image } = req.body || {};

  const userMessage =
    typeof message === "string" ? message.trim() : "";

  if (userMessage.length > 10000) {
    return res.status(400).json({
      error: "Your message is too long."
    });
  }

  if (!userMessage && !image) {
    return res.status(400).json({
      error: "Please enter a message or select an image."
    });
  }

  if (provider !== "gemini") {
    return res.status(400).json({
      error: "Gemini is the connected provider."
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";

  if (!apiKey) {
    return res.status(503).json({
      error: "Gemini API key is not configured."
    });
  }

  const parts = [];

  if (userMessage) {
    parts.push({ text: userMessage });
  } else {
    parts.push({
      text: "Please carefully analyze this image and describe what you see."
    });
  }

  if (image) {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif"
    ];

    if (
      typeof image.mimeType !== "string" ||
      !allowedTypes.includes(image.mimeType) ||
      typeof image.data !== "string" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)
    ) {
      return res.status(400).json({
        error: "Please select a valid JPEG, PNG, WebP or GIF image."
      });
    }

    // Keep the encoded image small enough for typical serverless limits.
    if (image.data.length > 4000000) {
      return res.status(413).json({
        error: "Image is too large. Please use an image smaller than about 3 MB."
      });
    }

    parts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.data
      }
    });
  }

  let reader;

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
            text:
              "You are NextGen, an intelligent AI assistant. Give helpful, accurate and clear answers. Respond directly and naturally. When a user sends an image, carefully analyze its visible contents and answer their question about it. Do not claim to see details that are not visible."
          }]
        },
        contents: [{
          role: "user",
          parts
        }],
        generationConfig: {
          maxOutputTokens: 2048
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
        error: "Gemini did not return a response stream."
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

    reader = upstream.body.getReader();

    const decoder = new TextDecoder();

    let buffer = "";
    let disconnected = false;

    res.on("close", () => {
      if (!res.writableEnded) {
        disconnected = true;
        reader.cancel().catch(() => {});
      }
    });

    function sendEvent(payload) {
      if (!disconnected && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    }

    function processEvent(event) {
      const dataLines = event
        .split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trim());

      if (!dataLines.length) return;

      const rawData = dataLines.join("\n");

      if (!rawData || rawData === "[DONE]") return;

      try {
        const chunk = JSON.parse(rawData);

        if (chunk.error?.message) {
          sendEvent({
            error: chunk.error.message
          });
          return;
        }

        const responseParts =
          chunk.candidates?.[0]?.content?.parts || [];

        for (const part of responseParts) {
          if (typeof part.text === "string" && part.text) {
            sendEvent({
              text: part.text
            });
          }
        }
      } catch (error) {
        console.error(
          "Gemini stream parsing error:",
          error.message
        );
      }
    }

    while (!disconnected) {
      const { value, done } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, {
        stream: true
      });

      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";

      for (const event of events) {
        processEvent(event);
      }
    }

    buffer += decoder.decode();

    if (buffer.trim() && !disconnected) {
      processEvent(buffer);
    }

    if (!disconnected && !res.writableEnded) {
      res.end();
    }

  } catch (error) {
    console.error("NextGen streaming error:", error);

    if (reader) {
      reader.cancel().catch(() => {});
    }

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
