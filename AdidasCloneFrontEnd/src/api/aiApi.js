import api from "./client";

/**
 * Send a message (optionally multimodal with an image) to the Agentic NikeAI
 * Shopping Concierge (`POST /api/v1/ai/chat`).
 * Axios client automatically attaches Authorization Bearer JWT if logged in.
 */
export const sendNikeAiMessage = async ({
  message,
  image,
  history = [],
  context = {},
}) => {
  const payload = {
    message: message ?? "",
    history,
    context,
  };

  if (image && image.mime_type && image.data_base64) {
    payload.image = {
      mime_type: image.mime_type,
      data_base64: image.data_base64,
    };
  }

  const res = await api.post("/api/v1/ai/chat", payload, { timeout: 30000 });
  return res.data?.data ?? res.data;
};
