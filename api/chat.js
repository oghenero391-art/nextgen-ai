
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const body = req.body || {};
    const message = body.message;
    const provider = body.provider;

    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 10000
    ) {
      return res.status(400).json({
        error: "Please provide a valid message."
      });
    }

    const providers = {
      openai: {
        key: process.env.OPENAI_API_KEY,
        model: process.env.OPENAI_MODEL
      },
      gemini: {
        key: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL
      },
      claude: {
        key: process.env.ANTHROPIC_API_KEY,
        model: process.env.CLAUDE_MODEL
      }
    };

    const selected = providers[provider];

    if (!selected) {
      return res.status(400).json({
        error: "Please select a supported AI provider."
      });
    }

    if (!selected.key || !selected.model) {
      return res.status(503).json({
        error: "This AI provider is not configured yet."
      });
    }

    let response;
    let answer;

    if (provider === "openai") {
      response = await fetch(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${selected.key}`
          },
          body: JSON.stringify({
            model: selected.model,
            messages: [
              {
                role: "system",
                content: "You are NextGen, the helpful AI assistant of NextGen AI."
              },
              {
                role: "user",
                content: message.trim()
              }
            ]
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error("OpenAI request failed.");
      }

      answer = data.choices?.[0]?.message?.content;
    }

    if (provider === "gemini") {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selected.model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": selected.key
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: "You are NextGen, the helpful AI assistant of NextGen AI."
              }]
            },
            contents: [{
              parts: [{
                text: message.trim()
              }]
            }]
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error("Gemini request failed.");
      }

      answer = data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("");
    }

    if (provider === "claude") {
      response = await fetch(
        "https://api.anthropic.com/v1/messages",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": selected.key,
            "anthropic-version": "2023-06-01"
          },
          body: JSON.stringify({
            model: selected.model,
            max_tokens: 2048,
            system: "You are NextGen, the helpful AI assistant of NextGen AI.",
            messages: [{
              role: "user",
              content: message.trim()
            }]
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error("Claude request failed.");
      }

      answer = data.content
        ?.filter(item => item.type === "text")
        .map(item => item.text)
        .join("\n");
    }

    if (!answer) {
      return res.status(502).json({
        error: "The AI provider returned an empty response."
      });
    }

    return res.status(200).json({
      success: true,
      provider,
      answer
    });

  } catch (error) {
    return res.status(500).json({
      error: "NextGen AI could not complete your request. Please try again."
    });
  }
  }
