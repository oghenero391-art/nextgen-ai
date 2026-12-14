
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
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
    const model =
      process.env.GEMINI_MODEL || "gemini-3.8-flash";

    if (!apiKey) {
      return res.status(503).json({
        error: "Gemini API key is not configured."
      });
    }

    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    let lastError = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text:
                  "You are NextGen, the intelligent AI assistant of NextGen AI. Give helpful, clear and accurate answers."
              }]
            },
            contents: [{
              role: "user",
              parts: [{
                text: message.trim()
              }]
            }]
          })
        });

        const raw = await response.text();

        let data;

        try {
          data = JSON.parse(raw);
        } catch {
          data = {
            error: {
              message: raw.slice(0, 500)
            }
          };
        }

        if (!response.ok) {
          const errorMessage =
            data.error?.message || "Gemini request failed.";

          console.error("Gemini API error:", {
            status: response.status,
            message: errorMessage,
            attempt
          });

          lastError = {
            status: response.status,
            message: errorMessage
          };

          if (
            [500, 502, 503, 504].includes(response.status) &&
            attempt < 3
          ) {
            const retryAfter =
              Number(response.headers.get("retry-after"));

            const delay = Number.isFinite(retryAfter) &&
              retryAfter > 0
                ? Math.min(retryAfter * 1000, 10000)
                : attempt * 1500 + Math.random() * 500;

            await new Promise(resolve =>
              setTimeout(resolve, delay)
            );

            continue;
          }

          return res.status(
            response.status >= 500 ? 503 : response.status
          ).json({
            error: errorMessage,
            provider: "gemini"
          });
        }

        const answer = data.candidates?.[0]?.content?.parts
          ?.map(part => part.text || "")
          .join("");

        if (!answer) {
          return res.status(502).json({
            error: "Gemini returned an empty response."
          });
        }

        return res.status(200).json({
          success: true,
          provider: "gemini",
          answer
        });

      } catch (error) {
        console.error("Gemini connection error:", {
          message: error.message,
          attempt
        });

        lastError = {
          status: 503,
          message: error.message
        };

        if (attempt < 3) {
          await new Promise(resolve =>
            setTimeout(resolve, attempt * 1500)
          );
          continue;
        }
      }
    }

    return res.status(503).json({
      error: lastError?.message ||
        "Gemini is temporarily unavailable. Please try again.",
      provider: "gemini"
    });

  } catch (error) {
    console.error("NextGen server error:", error);

    return res.status(500).json({
      error: "Something went wrong. Please try again."
    });
  }
}
