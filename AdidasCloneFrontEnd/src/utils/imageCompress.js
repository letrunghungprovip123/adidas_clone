const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_DIMENSION = 1024;
const PRIMARY_JPEG_QUALITY = 0.82;
const FALLBACK_JPEG_QUALITY = 0.68;
const MAX_COMPRESSED_BYTES = 900 * 1024; // 900 KB

const THUMB_MAX_DIMENSION = 160;
const THUMB_JPEG_QUALITY = 0.65;
const THUMB_FALLBACK_QUALITY = 0.45;
const MAX_THUMB_BYTES = 10 * 1024; // 10 KB

const DATA_URL_PREFIX = /^data:[^;]+;base64,/;

const stripDataUrlPrefix = (dataUrl) =>
  String(dataUrl || "").replace(DATA_URL_PREFIX, "");

const estimateBase64Bytes = (base64) => {
  if (!base64) return 0;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
};

const loadImageFromObjectUrl = (objectUrl) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Không thể đọc tệp hình ảnh. Vui lòng thử ảnh khác"));
    img.src = objectUrl;
  });

const renderScaledJpegDataUrl = (img, targetWidth, targetHeight, quality) => {
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Trình duyệt không hỗ trợ xử lý ảnh (Canvas 2D)");
  }

  // Fill white background so transparent PNG/WEBP images do not turn black in JPEG
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  return canvas.toDataURL("image/jpeg", quality);
};

export const formatFileSize = (bytes) => {
  const safeBytes = Number(bytes) || 0;
  if (safeBytes < 1024) return `${safeBytes} B`;
  if (safeBytes < 1024 * 1024) return `${Math.max(1, Math.round(safeBytes / 1024))} KB`;
  return `${(safeBytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * Pure-browser image validation, resizing, and JPEG compression for NikeAI Vision Search.
 *
 * @param {File} file
 * @returns {Promise<{
 *   mime_type: 'image/jpeg',
 *   data_base64: string,
 *   preview_url: string,
 *   thumb_url: string,
 *   file_name: string,
 *   width: number,
 *   height: number,
 *   size_bytes: number
 * }>}
 */
export const compressImageForAi = async (file) => {
  if (!file || typeof file !== "object") {
    throw new Error("Vui lòng chọn một tệp hình ảnh hợp lệ");
  }

  const mimeType = String(file.type || "").toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error("Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP");
  }

  if (typeof file.size === "number" && file.size > MAX_RAW_FILE_BYTES) {
    throw new Error("Ảnh quá lớn (tối đa 10 MB)");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromObjectUrl(objectUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;

    if (!naturalWidth || !naturalHeight) {
      throw new Error("Không thể xác định kích thước hình ảnh");
    }

    const maxSide = Math.max(naturalWidth, naturalHeight);
    const scale = maxSide > MAX_DIMENSION ? MAX_DIMENSION / maxSide : 1;
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    let previewUrl = renderScaledJpegDataUrl(
      img,
      width,
      height,
      PRIMARY_JPEG_QUALITY
    );
    let dataBase64 = stripDataUrlPrefix(previewUrl);
    let sizeBytes = estimateBase64Bytes(dataBase64);

    if (sizeBytes > MAX_COMPRESSED_BYTES) {
      previewUrl = renderScaledJpegDataUrl(
        img,
        width,
        height,
        FALLBACK_JPEG_QUALITY
      );
      dataBase64 = stripDataUrlPrefix(previewUrl);
      sizeBytes = estimateBase64Bytes(dataBase64);
    }

    // Generate tiny (< 10 KB) thumbnail for lightweight session persistence & chat bubbles
    const thumbScale =
      maxSide > THUMB_MAX_DIMENSION ? THUMB_MAX_DIMENSION / maxSide : 1;
    const thumbWidth = Math.max(1, Math.round(naturalWidth * thumbScale));
    const thumbHeight = Math.max(1, Math.round(naturalHeight * thumbScale));

    let thumbUrl = renderScaledJpegDataUrl(
      img,
      thumbWidth,
      thumbHeight,
      THUMB_JPEG_QUALITY
    );
    if (estimateBase64Bytes(stripDataUrlPrefix(thumbUrl)) > MAX_THUMB_BYTES) {
      thumbUrl = renderScaledJpegDataUrl(
        img,
        thumbWidth,
        thumbHeight,
        THUMB_FALLBACK_QUALITY
      );
    }

    const rawName = String(file.name || "").trim();
    const fileName = rawName || "pasted-shoe.jpg";

    return {
      mime_type: "image/jpeg",
      data_base64: dataBase64,
      preview_url: previewUrl,
      thumb_url: thumbUrl,
      file_name: fileName,
      width,
      height,
      size_bytes: sizeBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};
