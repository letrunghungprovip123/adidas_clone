import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export const useAiChatStore = create(
  persist(
    (set) => ({
      isOpen: false,
      prefillPrompt: "",
      messages: [], // [{ id, role, text, thumbUrl, hasImage, imageName, cards, followUps, toolTrace, meta }]

      openPanel: (prefill = "") =>
        set({
          isOpen: true,
          prefillPrompt: typeof prefill === "string" ? prefill : "",
        }),

      closePanel: () => set({ isOpen: false }),

      clearPrefill: () => set({ prefillPrompt: "" }),

      appendMessage: (msg) =>
        set((state) => ({
          messages: [...state.messages.slice(-30), msg],
        })),

      resetConversation: () =>
        set({
          messages: [],
          prefillPrompt: "",
        }),
    }),
    {
      name: "nike-ai-chat-session",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({
        messages: state.messages.slice(-20).map((msg) => {
          if (!msg || typeof msg !== "object") return msg;
          const {
            imagePreviewUrl: _imagePreviewUrl,
            preview_url: _previewUrl,
            data_base64: _dataBase64,
            image: _image,
            ...safeMsg
          } = msg;

          // Keep only lightweight (< 10 KB) thumbnail in sessionStorage to prevent QuotaExceededError
          if (
            typeof safeMsg.thumbUrl === "string" &&
            safeMsg.thumbUrl.length > 16000
          ) {
            delete safeMsg.thumbUrl;
          }

          return safeMsg;
        }),
      }),
    }
  )
);
