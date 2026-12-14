
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { prompt } = req.body || {};

    if (
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 2000
    ) {
      return res.status(400).json({
        error: "Enter an image prompt (maximum 2,000 characters)."
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: "Gemini API key is not configured."
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          model: "gemini-3.1-flash-image",
          input: [
            {
              type: "text",
              text: "Generate one image based on this description: " +
                prompt.trim()
            }
          ]
        })
      }
    );

    const raw = await response.text();
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      data = {};
    }

    if (!response.ok) {
      console.error("Gemini image error:", response.status, raw);

      return res.status(
        response.status >= 500 ? 503 : response.status
      ).json({
        error: data.error?.message || "Image generation failed."
      });
    }

    let image = data.output_image || null;

    if (!image && Array.isArray(data.steps)) {
      for (const step of data.steps) {
        for (const item of (step.content || [])) {
          if (item.type === "image" && item.data) {
            image = {
              data: item.data,
              mime_type: item.mime_type || "image/png"
            };
            break;
          }
        }
        if (image) break;
      }
    }

    if (!image?.data) {
      return res.status(502).json({
        error: "Gemini did not return an image."
      });
    }

    return res.status(200).json({
      success: true,
      image: image.data,
      mimeType: image.mime_type || image.mimeType || "image/png"
    });

  } catch (error) {
    console.error("Image generation error:", error);

    return res.status(500).json({
      error: "Something went wrong while generating the image."
    });
  }
}
