// src/utils/storage/setStorage.js
export const setStorage = (key, value) => {
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
      return;
    }
    // If value is already a string (e.g. JWT token or ID), do NOT double-quote it
    const data =
      typeof value === "string"
        ? value.replace(/^["']|["']$/g, "").trim()
        : JSON.stringify(value);
    localStorage.setItem(key, data);
  } catch (error) {
    console.error(`Lỗi khi lưu ${key} vào localStorage:`, error);
  }
};
