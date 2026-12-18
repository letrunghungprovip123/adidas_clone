import React, { useState, useEffect, useRef, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { NikeAiSparkleIcon, NikeVisualSearchCameraIcon } from "./NikeAiIcons";
import NikeAiCards from "./NikeAiCards";
import { sendNikeAiMessage } from "../../api/aiApi";
import { useAiChatStore } from "../../store/useAiChatStore";
import { useCartStore } from "../../store/cartStore";
import { compressImageForAi, formatFileSize } from "../../utils/imageCompress";

const SUGGESTED_PROMPTS = [
  "What are the best shoes for Tempo Runs?",
  "What are Nike's most cushioned running shoes?",
  "What is Tech Fleece?",
  "What's the most popular Jordan shoe?",
  "What walking shoes do you have?",
];

const FONT_MEDIUM =
  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif";
const FONT_REGULAR =
  "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif";

/**
 * Safe lightweight inline markdown renderer (bold **text** + bullet lines).
 * Zero dangerouslySetInnerHTML -> 100% XSS safe.
 */
const renderInlineBold = (text) => {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong
          key={idx}
          style={{ fontFamily: FONT_MEDIUM }}
          className="font-semibold text-[#111111]"
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

const SafeMarkdownText = ({ text }) => {
  const lines = String(text || "")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  return (
    <div className="space-y-[4px]">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (/^[-•*]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-[6px]">
              <span className="mt-[6px] h-[4px] w-[4px] shrink-0 rounded-full bg-[#111111]" />
              <span>{renderInlineBold(trimmed.replace(/^[-•*]\s+/, ""))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
};

/**
 * Floating bottom-right Agentic NikeAI Shopping Concierge Panel.
 * Preserves pixel-perfect nike.com/vn volt-lime design while powering live
 * Gemini 2.5 Flash Function Calling + Elasticsearch/Inventory/Promotion/Order tools.
 */
const NikeAiAssistant = ({ open, initialPrompt = "", onClose }) => {
  const location = useLocation();
  const { items: cartItems, applyAiCartAdd } = useCartStore();
  const { messages, appendMessage, resetConversation, clearPrefill } =
    useAiChatStore();

  const [inputValue, setInputValue] = useState("");
  const [isResponding, setIsResponding] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState(
    "Đang kết nối dữ liệu Nike..."
  );
  const [pendingImage, setPendingImage] = useState(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [imageError, setImageError] = useState("");
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const scrollEndRef = useRef(null);

  // Derive live shopper context automatically from URL + Cart store
  const shopperContext = useMemo(() => {
    const pdpMatch = location.pathname.match(/\/detail-product\/(\d+)/i);
    const viewingProductId = pdpMatch ? Number(pdpMatch[1]) : undefined;

    const normalizedCart = (cartItems || []).slice(0, 10).map((ci) => {
      const price = Math.round(
        Number(ci.product?.base_price_vnd ?? ci.product?.price ?? 0)
      );
      return {
        product_id: Number(ci.product?.id || 0),
        name: String(ci.product?.name || "Nike Product"),
        size: typeof ci.size === "object" ? ci.size?.size : String(ci.size || ""),
        quantity: Number(ci.quantity || 1),
        price_vnd: price,
      };
    });

    const cartSubtotalVnd = normalizedCart.reduce(
      (sum, item) => sum + item.price_vnd * item.quantity,
      0
    );
    const cartItemCount = normalizedCart.reduce(
      (sum, item) => sum + item.quantity,
      0
    );

    const recentProducts = [];
    let lastRecommendedSize;
    for (let i = messages.length - 1; i >= 0; i--) {
      const msgCards = messages[i]?.cards || [];
      if (recentProducts.length === 0) {
        const carousel = msgCards.find((c) => c.type === "product_carousel");
        const comparison = msgCards.find((c) => c.type === "comparison_table");
        const picker = msgCards.find((c) => c.type === "variant_picker");
        if (carousel && Array.isArray(carousel.items) && carousel.items.length > 0) {
          for (const item of carousel.items.slice(0, 6)) {
            recentProducts.push({
              id: Number(item.id),
              name: String(item.name || "Nike Product"),
              price_vnd: Math.round(Number(item.price_vnd || 0)),
            });
          }
        } else if (comparison && Array.isArray(comparison.products) && comparison.products.length > 0) {
          for (const p of comparison.products.slice(0, 4)) {
            recentProducts.push({
              id: Number(p.id),
              name: String(p.name || "Nike Product"),
              price_vnd: Math.round(Number(p.price_vnd || 0)),
            });
          }
        } else if (picker && picker.product_id) {
          recentProducts.push({
            id: Number(picker.product_id),
            name: String(picker.product_name || "Nike Product"),
            price_vnd: Math.round(Number(picker.price_vnd || 0)),
          });
        }
      }
      if (!lastRecommendedSize) {
        const sizeCard = msgCards.find((c) => c.type === "size_guide");
        if (sizeCard?.recommended_eu) {
          lastRecommendedSize = String(sizeCard.recommended_eu);
        }
      }
      if (recentProducts.length > 0 && lastRecommendedSize) break;
    }

    return {
      pathname: location.pathname,
      viewing_product_id: viewingProductId,
      cart_item_count: cartItemCount,
      cart_subtotal_vnd: cartSubtotalVnd,
      cart_items: normalizedCart.filter((i) => i.product_id > 0),
      recent_products: recentProducts.length > 0 ? recentProducts : undefined,
      last_recommended_size: lastRecommendedSize,
    };
  }, [location.pathname, cartItems, messages]);

  // Pre-fill input if opened from Search Overlay with a typed query
  useEffect(() => {
    if (open && initialPrompt) {
      setInputValue(initialPrompt);
      clearPrefill();
    }
  }, [open, initialPrompt, clearPrefill]);

  // Auto-focus input when opened
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  // Close panel on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  // Smooth scroll to latest message or cards
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isResponding]);

  // Reset transient drag overlay when panel closes
  useEffect(() => {
    if (!open) {
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
    }
  }, [open]);

  if (!open) return null;

  const handleImageFile = async (file) => {
    if (!file || isResponding || isProcessingImage) return;
    setImageError("");
    setIsProcessingImage(true);
    try {
      const compressed = await compressImageForAi(file);
      setPendingImage(compressed);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } catch (err) {
      setImageError(err?.message || "Không thể xử lý hình ảnh. Vui lòng thử ảnh khác");
    } finally {
      setIsProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImageFile(file);
    }
  };

  const handlePaste = (e) => {
    if (isResponding || isProcessingImage) return;
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    let imageFile = null;
    if (clipboardData.items) {
      for (const item of clipboardData.items) {
        if (item.kind === "file" && item.type?.startsWith("image/")) {
          imageFile = item.getAsFile();
          break;
        }
      }
    }
    if (!imageFile && clipboardData.files?.length > 0) {
      const candidate = clipboardData.files[0];
      if (candidate?.type?.startsWith("image/")) {
        imageFile = candidate;
      }
    }

    if (imageFile) {
      e.preventDefault();
      handleImageFile(imageFile);
    }
  };

  const hasDraggedFiles = (e) =>
    Array.from(e.dataTransfer?.types || []).includes("Files");

  const handleDragEnter = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "copy";
    }
    if (!isDraggingFile) {
      setIsDraggingFile(true);
    }
  };

  const handleDragLeave = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);

    const droppedFile = e.dataTransfer?.files?.[0];
    if (droppedFile) {
      handleImageFile(droppedFile);
    }
  };

  const handleClearPendingImage = () => {
    setPendingImage(null);
    setImageError("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    inputRef.current?.focus();
  };

  const handleSendMessage = async (rawText) => {
    const isDirectSubmit = typeof rawText !== "string";
    const text = (isDirectSubmit ? inputValue : rawText).trim();
    const attachedImage = isDirectSubmit ? pendingImage : null;
    if ((!text && !attachedImage) || isResponding || isProcessingImage) return;

    // NEVER include base64 image payloads in history; preserve turn context cleanly
    const historyPayload = messages
      .slice(-10)
      .map((m) => {
        const trimmedMsgText = String(m.text || "").trim();
        const normalizedText =
          trimmedMsgText ||
          (m.role === "user" && (m.hasImage || m.thumbUrl)
            ? "[Đã gửi ảnh sản phẩm]"
            : "");
        return {
          role: m.role,
          text: normalizedText,
        };
      })
      .filter((m) => m.text.length > 0);

    appendMessage({
      id: `user-${Date.now()}`,
      role: "user",
      text,
      ...(attachedImage
        ? {
            hasImage: true,
            thumbUrl: attachedImage.thumb_url,
            imagePreviewUrl: attachedImage.preview_url,
            imageName: attachedImage.file_name,
          }
        : {}),
    });

    if (isDirectSubmit) {
      setInputValue("");
      setPendingImage(null);
      setImageError("");
    }
    setIsResponding(true);

    // Dynamic thinking stage hint based on multimodal image or user phrasing
    if (attachedImage) {
      setThinkingLabel("NikeAI đang phân tích hình ảnh & tìm mẫu khớp...");
    } else if (/(thêm|bỏ|cho|mua|lấy).*(giỏ|bag|cart)|add\s+.+\s+to\s+(?:cart|bag)/i.test(text)) {
      setThinkingLabel("Đang kiểm tra kho & thêm vào giỏ...");
    } else if (/(mã giảm|voucher|promo|discount|coupon)/i.test(text)) {
      setThinkingLabel("Đang tra cứu Promotion Service...");
    } else if (/(đơn hàng|order|tracking|giao)/i.test(text)) {
      setThinkingLabel("Đang kiểm tra Order Service...");
    } else if (/(size|cm|chân)/i.test(text)) {
      setThinkingLabel("Đang tính chuẩn Size Nike...");
    } else {
      setThinkingLabel("Đang tìm trong kho Elasticsearch...");
    }

    try {
      const response = await sendNikeAiMessage({
        message: text,
        image: attachedImage
          ? {
              mime_type: attachedImage.mime_type,
              data_base64: attachedImage.data_base64,
            }
          : undefined,
        history: historyPayload,
        context: shopperContext,
      });

      // Automatically execute authoritative client actions (e.g. Zero-Click ADD_TO_CART)
      if (Array.isArray(response?.client_actions)) {
        for (const action of response.client_actions) {
          if (action?.type === "ADD_TO_CART" && action.product && action.variant) {
            await applyAiCartAdd(
              action.product,
              action.variant,
              action.quantity || 1,
              Boolean(action.server_synced)
            );
          }
        }
      }

      appendMessage({
        id: `ai-${Date.now()}`,
        role: "assistant",
        text:
          response?.reply ||
          "Mình đã tìm thấy các gợi ý phù hợp bên dưới cho bạn!",
        cards: Array.isArray(response?.cards) ? response.cards : [],
        followUps: Array.isArray(response?.follow_ups)
          ? response.follow_ups
          : [],
        toolTrace: Array.isArray(response?.tool_trace)
          ? response.tool_trace
          : [],
        meta: response?.meta || null,
      });
    } catch {
      appendMessage({
        id: `ai-err-${Date.now()}`,
        role: "assistant",
        text: "NikeAI đang hơi bận một chút. Bạn thử hỏi lại sau vài giây hoặc dùng thanh Search phía trên nhé!",
        cards: [],
        followUps: [
          "Tìm giày chạy bộ dưới 3 triệu",
          "Có mã giảm giá nào không?",
          "Tư vấn chọn size Nike",
        ],
        toolTrace: [],
      });
    } finally {
      setIsResponding(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSendMessage();
  };

  const handleResetChat = () => {
    resetConversation();
    setInputValue("");
    setPendingImage(null);
    setImageError("");
    setIsProcessingImage(false);
    setIsDraggingFile(false);
    dragDepthRef.current = 0;
    setIsResponding(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    inputRef.current?.focus();
  };

  const canSend =
    (inputValue.trim().length > 0 || Boolean(pendingImage)) &&
    !isResponding &&
    !isProcessingImage;
  const hasMessages = messages.length > 0;
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  })();

  return (
    <aside
      role="dialog"
      aria-label="NikeAI Assistant"
      onPaste={handlePaste}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        boxShadow:
          "0 18px 48px rgba(0, 0, 0, 0.22), 0 4px 14px rgba(0, 0, 0, 0.08)",
      }}
      className="nike-ai-panel-animate fixed bottom-[20px] right-[16px] sm:right-[22px] z-[115] flex h-[646px] max-h-[calc(100vh-110px)] w-[calc(100vw-32px)] sm:w-[356px] flex-col overflow-hidden rounded-[24px]"
    >
      {/* Drag-and-Drop Visual Search Highlight Overlay */}
      {isDraggingFile && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[10px] z-[30] flex flex-col items-center justify-center gap-[10px] rounded-[18px] border-2 border-dashed border-[#111111] bg-[#E2FF6A]/[0.94] px-[20px] text-center backdrop-blur-[2px]"
        >
          <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[#111111] text-[#E2FF6A] shadow-[0_6px_18px_rgba(0,0,0,0.16)]">
            <NikeVisualSearchCameraIcon size={24} className="text-[#E2FF6A]" />
          </span>
          <p
            style={{ fontFamily: FONT_MEDIUM }}
            className="text-[15px] leading-[20px] font-medium text-[#111111]"
          >
            Thả ảnh giày vào đây để tìm kiếm
          </p>
          <p
            style={{ fontFamily: FONT_REGULAR }}
            className="text-[12px] leading-[16px] text-[#111111]/75"
          >
            Hỗ trợ JPG, PNG, WEBP · Tối đa 10 MB
          </p>
        </div>
      )}
      {/* Top Header Strip (richer electric volt-lime) */}
      <div className="flex h-[56px] shrink-0 items-center justify-between bg-[#E2FF6A] px-[18px]">
        {/* Left slot: Reset chat when active, spacer on welcome screen for dead-center NikeAI */}
        <div className="flex w-[32px] items-center justify-start">
          {hasMessages && (
            <button
              type="button"
              onClick={handleResetChat}
              aria-label="New NikeAI chat"
              title="Bắt đầu hội thoại mới"
              className="flex h-[30px] w-[30px] items-center justify-center rounded-full text-[#111111] hover:bg-black/[0.08] transition-colors cursor-pointer"
            >
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
                <path
                  d="M12.5 5L7.5 10l5 5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>

        {/* Center Brand: Sparkle + NikeAI */}
        <div className="flex items-center gap-[6px]">
          <NikeAiSparkleIcon size={19} className="text-[#111111]" />
          <span
            style={{ fontFamily: FONT_MEDIUM }}
            className="text-[15.5px] leading-[20px] font-medium tracking-[-0.01em] text-[#111111]"
          >
            NikeAI
          </span>
        </div>

        {/* Right Close Button */}
        <div className="flex w-[32px] items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close NikeAI"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-full text-[#111111] hover:bg-black/[0.08] transition-colors cursor-pointer"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3.5 3.5l9 9M12.5 3.5l-9 9"
                stroke="currentColor"
                strokeWidth="1.55"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Scrollable Main Content Body (luminous soft-neon volt-lime gradient) */}
      <div
        style={{
          background:
            "linear-gradient(180deg, #ECFF8B 0%, #EAFF82 72%, #E5FE74 100%)",
        }}
        className="nike-ai-scroll flex-1 min-h-0 overflow-y-auto px-[20px] pt-[20px] pb-[12px]"
      >
        {!hasMessages ? (
          <div>
            {/* Hero Welcome Heading (pixel-exact to nike.com/vn) */}
            <h2
              style={{ fontFamily: FONT_REGULAR }}
              className="mb-[26px] text-[29px] leading-[34px] font-normal tracking-[-0.02em] text-[#111111]"
            >
              What are you looking for today?
            </h2>

            {/* Contextual quick-action pill when shopper is viewing a specific Product Detail Page */}
            {shopperContext.viewing_product_id && (
              <button
                type="button"
                onClick={() =>
                  handleSendMessage("Đôi này còn những size nào và có ưu đãi không?")
                }
                style={{ fontFamily: FONT_MEDIUM }}
                className="mb-[14px] inline-flex items-center gap-[6px] rounded-full bg-[#111111] px-[12px] py-[6px] text-[12px] font-medium text-white hover:bg-[#333333] transition-colors cursor-pointer"
              >
                <span className="h-[6px] w-[6px] rounded-full bg-[#E2FF6A]" />
                Kiểm tra tồn kho sản phẩm đang xem
              </button>
            )}

            {/* Subheading */}
            <p
              style={{ fontFamily: FONT_REGULAR }}
              className="mb-[14px] text-[14.5px] leading-[20px] font-normal text-[#111111]"
            >
              Try one of these
            </p>

            {/* 5 Translucent Creamy-White Prompt Cards */}
            <div className="flex flex-col gap-[10px]">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSendMessage(prompt)}
                  style={{ fontFamily: FONT_REGULAR }}
                  className="w-full rounded-[16px] bg-white/[0.58] hover:bg-white/[0.84] active:scale-[0.995] px-[18px] py-[16px] text-left text-[15px] leading-[21px] text-[#111111] transition-all duration-150 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Agentic Concierge Chat Thread + Rich Interactive Cards */
          <div className="flex flex-col gap-[14px] pb-[6px]">
            {messages.map((msg, idx) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div
                    style={{ fontFamily: FONT_REGULAR }}
                    className={`max-w-[85%] rounded-[18px] rounded-br-[5px] bg-[#111111] text-[14px] leading-[20px] text-white ${
                      msg.imagePreviewUrl || msg.thumbUrl
                        ? "p-[8px]"
                        : "px-[15px] py-[10px]"
                    }`}
                  >
                    {(msg.imagePreviewUrl || msg.thumbUrl) && (
                      <div className="overflow-hidden rounded-[12px] bg-white/[0.1]">
                        <img
                          src={msg.imagePreviewUrl || msg.thumbUrl}
                          alt={msg.imageName || "Ảnh sản phẩm đã gửi"}
                          className="block max-h-[168px] w-full max-w-[196px] rounded-[12px] bg-white object-cover"
                        />
                      </div>
                    )}
                    {msg.text ? (
                      <p
                        className={
                          msg.imagePreviewUrl || msg.thumbUrl
                            ? "mt-[6px] px-[6px] pb-[2px] break-words"
                            : "break-words"
                        }
                      >
                        {msg.text}
                      </p>
                    ) : !msg.imagePreviewUrl &&
                      !msg.thumbUrl &&
                      msg.hasImage ? (
                      <p className="text-[12.5px] text-white/80">
                        [Đã gửi ảnh sản phẩm]
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex flex-col items-start">
                  <div className="flex w-full items-start gap-[8px]">
                    <span className="mt-[2px] flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-white/80 shadow-[0_1px_4px_rgba(0,0,0,0.06)]">
                      <NikeAiSparkleIcon size={14} className="text-[#111111]" />
                    </span>
                    <div
                      style={{ fontFamily: FONT_REGULAR }}
                      className="max-w-[88%] rounded-[18px] rounded-bl-[5px] border border-white/60 bg-white/[0.78] px-[14px] py-[10px] text-[13.5px] leading-[20px] text-[#111111]"
                    >
                      <SafeMarkdownText text={msg.text} />
                    </div>
                  </div>

                  {/* Grounded Rich Interactive UI Cards */}
                  {msg.cards?.length > 0 && (
                    <div className="w-full pl-[4px]">
                      <NikeAiCards
                        cards={msg.cards}
                        onQuickSend={handleSendMessage}
                      />
                    </div>
                  )}

                  {/* Dynamic Quick Follow-up Chips on newest assistant turn */}
                  {idx === lastAssistantIdx &&
                    !isResponding &&
                    msg.followUps?.length > 0 && (
                      <div className="mt-[10px] flex flex-wrap gap-[6px] pl-[4px]">
                        {msg.followUps.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => handleSendMessage(chip)}
                            style={{ fontFamily: FONT_MEDIUM }}
                            className="rounded-full border border-black/[0.08] bg-white/[0.66] hover:bg-white/[0.94] px-[12px] py-[6px] text-[12px] leading-[16px] text-[#111111] transition-colors cursor-pointer"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              )
            )}

            {/* Live Thinking Indicator */}
            {isResponding && (
              <div className="flex items-center gap-[8px]">
                <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-white/80">
                  <NikeAiSparkleIcon size={14} className="text-[#111111]" />
                </span>
                <div className="flex items-center gap-[8px] rounded-[18px] rounded-bl-[5px] bg-white/[0.78] px-[14px] py-[10px]">
                  <span className="flex items-center gap-[4px]">
                    <span className="h-[5px] w-[5px] animate-bounce rounded-full bg-[#111111] [animation-delay:0ms]" />
                    <span className="h-[5px] w-[5px] animate-bounce rounded-full bg-[#111111] [animation-delay:120ms]" />
                    <span className="h-[5px] w-[5px] animate-bounce rounded-full bg-[#111111] [animation-delay:240ms]" />
                  </span>
                  <span
                    style={{ fontFamily: FONT_REGULAR }}
                    className="text-[12.5px] text-[#444444]"
                  >
                    {thinkingLabel}
                  </span>
                </div>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Bottom Input Dock (matching richer volt-lime footer band) */}
      <div className="shrink-0 bg-[#E3FF6C] px-[14px] pt-[8px] pb-[14px]">
        {/* Inline validation error banner */}
        {imageError && (
          <div
            role="alert"
            className="mb-[8px] flex items-center justify-between gap-[8px] rounded-[12px] border border-[#DC2626]/25 bg-white/[0.94] px-[10px] py-[7px] text-[12px] leading-[16px] text-[#B91C1C]"
          >
            <span style={{ fontFamily: FONT_MEDIUM }} className="min-w-0 flex-1">
              {imageError}
            </span>
            <button
              type="button"
              onClick={() => setImageError("")}
              aria-label="Đóng thông báo lỗi"
              className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full text-[#B91C1C]/75 hover:bg-black/[0.06] hover:text-[#B91C1C] transition-colors cursor-pointer"
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )}

        {/* Compressing image status pill */}
        {isProcessingImage && (
          <div
            style={{ fontFamily: FONT_REGULAR }}
            className="mb-[8px] flex items-center gap-[8px] rounded-[12px] bg-white/[0.84] px-[12px] py-[7px] text-[12px] text-[#111111]"
          >
            <span className="h-[12px] w-[12px] animate-spin rounded-full border-[1.8px] border-[#111111]/25 border-t-[#111111]" />
            <span>Đang tối ưu hình ảnh...</span>
          </div>
        )}

        {/* Pending Image Preview Chip */}
        {pendingImage && !isProcessingImage && (
          <div className="mb-[8px] flex items-center gap-[10px] rounded-[14px] border border-black/[0.1] bg-white/[0.94] p-[8px] shadow-[0_2px_8px_rgba(0,0,0,0.06)]">
            <img
              src={pendingImage.thumb_url || pendingImage.preview_url}
              alt={pendingImage.file_name || "Ảnh xem trước"}
              className="h-[46px] w-[46px] shrink-0 rounded-[10px] border border-black/[0.08] bg-white object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-[6px]">
                <span
                  style={{ fontFamily: FONT_MEDIUM }}
                  title={pendingImage.file_name}
                  className="truncate text-[12px] leading-[16px] font-medium text-[#111111]"
                >
                  {pendingImage.file_name}
                </span>
                <span
                  style={{ fontFamily: FONT_MEDIUM }}
                  className="shrink-0 rounded-full bg-black/[0.07] px-[6px] py-[1px] text-[10px] leading-[14px] text-[#333333]"
                >
                  {formatFileSize(pendingImage.size_bytes)}
                </span>
              </div>
              <p
                style={{ fontFamily: FONT_REGULAR }}
                className="mt-[2px] text-[11px] leading-[14px] text-[#555555]"
              >
                Nhập thêm yêu cầu (VD: size 41) hoặc bấm Gửi ngay
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearPendingImage}
              aria-label="Xóa ảnh đính kèm"
              title="Xóa ảnh đính kèm"
              className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full bg-black/[0.07] text-[#111111] hover:bg-[#111111] hover:text-white transition-colors cursor-pointer"
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-[8px]">
          {/* Hidden image file picker */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileInputChange}
            className="hidden"
          />

          <div className="flex h-[44px] flex-1 items-center rounded-full border-[1.5px] border-[#111111] bg-white pl-[6px] pr-[12px] focus-within:ring-2 focus-within:ring-black/[0.14]">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isResponding || isProcessingImage}
              aria-label="Tìm giày bằng hình ảnh"
              title="Tìm giày bằng hình ảnh"
              className={`flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full transition-colors ${
                isResponding || isProcessingImage
                  ? "text-[#A3A3A3] cursor-not-allowed"
                  : pendingImage
                  ? "bg-[#111111] text-[#E2FF6A] hover:bg-[#333333] cursor-pointer"
                  : "text-[#111111] hover:bg-black/[0.07] cursor-pointer"
              }`}
            >
              <NikeVisualSearchCameraIcon size={18} className="text-current" />
            </button>

            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={
                pendingImage
                  ? "Thêm size, màu hoặc bấm Gửi..."
                  : "Ask NikeAI beta"
              }
              aria-label="Ask NikeAI beta"
              maxLength={500}
              style={{ fontFamily: FONT_REGULAR }}
              className="h-full min-w-0 flex-1 bg-transparent pl-[6px] text-[14px] leading-[20px] text-[#111111] placeholder:text-[#757575] outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message to NikeAI"
            className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full transition-colors ${
              canSend
                ? "bg-[#111111] text-white hover:bg-[#333333] cursor-pointer"
                : "bg-black/[0.06] text-[#9FB44C] cursor-not-allowed"
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 12.75V3.25M8 3.25L4 7.25M8 3.25l4 4"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </form>
      </div>
    </aside>
  );
};

export default NikeAiAssistant;
