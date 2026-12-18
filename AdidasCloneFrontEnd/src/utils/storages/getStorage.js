// src/utils/storage/getStorage.js
export const getStorage = (key) => {
  try {
    const data = localStorage.getItem(key);
    if (!data) return null;
    try {
      const parsed = JSON.parse(data);
      if (typeof parsed === "string") {
        return parsed.replace(/^["']|["']$/g, "").trim();
      }
      return parsed;
    } catch {
      // If JSON.parse fails (e.g. raw JWT token without JSON stringify quotes), return stripped string
      return typeof data === "string"
        ? data.replace(/^["']|["']$/g, "").trim()
        : data;
    }
  } catch (error) {
    console.error(`Lỗi khi đọc ${key} từ localStorage:`, error);
    return null;
  }
};
