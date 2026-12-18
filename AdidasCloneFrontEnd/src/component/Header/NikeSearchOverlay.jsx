import React, { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Spin } from "antd";
import { path } from "../../common/path/path";
import {
  NikeAiSparkleIcon,
  NikeSparkleSearchIcon,
  NikeSwooshIcon,
} from "./NikeAiIcons";

const POPULAR_SEARCH_TERMS = [
  "gift sport",
  "pegasus plus 2",
  "air force 1",
  "jordan",
  "basketball shoes",
  "football shoes",
  "backpack",
  "ja 3",
];

const FONT_MEDIUM =
  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif";
const FONT_REGULAR =
  "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif";

const formatVnd = (price) => {
  const numeric = Number(price);
  if (!Number.isFinite(numeric) || numeric <= 0) return "";
  return `${Math.round(numeric).toLocaleString("vi-VN")}₫`;
};

/**
 * Full-width top Search Overlay Popup modelled pixel-for-pixel on nike.com/vn/.
 * - Top bar: Nike Swoosh (left), wide pill Search input with AI sparkle-magnifier (center), Cancel button (right)
 * - Empty query state: Ask NikeAI neon-lime luminous orb CTA + Popular Search Terms pill chips
 * - Non-empty query state: Live product results grid + quick "Ask NikeAI" escalation
 */
const NikeSearchOverlay = ({
  open,
  query,
  onQueryChange,
  searchData = [],
  isFetching = false,
  onClose,
  onSubmitSearch,
  onOpenNikeAi,
}) => {
  const inputRef = useRef(null);
  const navigate = useNavigate();

  // Auto-focus overlay search input when opened
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  // Close on Escape key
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

  if (!open) return null;

  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;

  const handleChipClick = (term) => {
    onQueryChange(term);
    inputRef.current?.focus();
  };

  const handleKeyDownInput = (e) => {
    if (e.key === "Enter" && trimmedQuery) {
      e.preventDefault();
      onSubmitSearch(trimmedQuery);
    }
  };

  const handleSelectProduct = (productId) => {
    onClose();
    navigate(`${path.detailProductPage}/${productId}`);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Nike Search Overlay"
    >
      {/* White Full-Width Top Search Sheet */}
      <div className="nike-search-sheet-animate relative z-10 w-full bg-white shadow-[0_14px_34px_rgba(0,0,0,0.12)]">
        {/* Top Row: Swoosh | Wide Search Pill | Cancel */}
        <div className="relative mx-auto flex h-[60px] max-w-[1920px] items-center px-[20px] md:px-[48px]">
          {/* Left: Nike Swoosh (Desktop) */}
          <div className="hidden md:flex md:absolute md:left-[48px] md:top-0 h-[60px] items-center">
            <Link
              to={path.homePage}
              onClick={onClose}
              aria-label="Nike Home"
              className="flex h-full items-center text-[#111111]"
            >
              <NikeSwooshIcon width={72} height={60} />
            </Link>
          </div>

          {/* Center: Wide Pill Search Input (aligned to same column as body below) */}
          <div className="w-full md:mx-auto md:max-w-[calc(100%-220px)] lg:max-w-[760px] xl:max-w-[850px]">
            <div className="flex h-[38px] w-full items-center rounded-full bg-[#F5F5F5] hover:bg-[#E5E5E5] focus-within:bg-[#EFEFEF] px-[12px] gap-[10px] transition-colors">
              <span className="flex h-[24px] w-[24px] shrink-0 items-center justify-center text-[#111111]">
                {isFetching ? (
                  <Spin size="small" />
                ) : (
                  <NikeSparkleSearchIcon size={22} className="text-[#111111]" />
                )}
              </span>

              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={handleKeyDownInput}
                placeholder="Search"
                aria-label="Search Nike products"
                style={{ fontFamily: FONT_MEDIUM }}
                className="w-full bg-transparent text-[15.5px] leading-[22px] text-[#111111] placeholder:text-[#707072] outline-none"
              />

              {hasQuery && (
                <button
                  type="button"
                  onClick={() => {
                    onQueryChange("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-[#707072] hover:bg-black/10 hover:text-[#111111] transition-colors cursor-pointer"
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M4 4l8 8M12 4l-8 8"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              )}
            </div>
          </div>

          {/* Right: Cancel Button */}
          <div className="ml-[16px] flex shrink-0 items-center md:ml-0 md:absolute md:right-[48px] md:top-0 md:h-[60px]">
            <button
              type="button"
              onClick={onClose}
              style={{ fontFamily: FONT_MEDIUM }}
              className="text-[15.5px] leading-[24px] font-medium text-[#111111] hover:text-[#707072] transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>

        {/* Body Content Area: Strictly aligned with left edge of the Search Pill */}
        <div className="mx-auto max-w-[1920px] px-[20px] md:px-[48px]">
          <div className="w-full md:mx-auto md:max-w-[calc(100%-220px)] lg:max-w-[760px] xl:max-w-[850px]">
            {!hasQuery ? (
              <div className="pt-[42px] pb-[70px]">
                {/* Ask NikeAI Neon Volt-Lime Orb CTA */}
                <div className="mb-[44px]">
                  <button
                    type="button"
                    onClick={() => onOpenNikeAi()}
                    className="group inline-flex items-center gap-[14px] cursor-pointer focus:outline-none"
                  >
                    <span
                      style={{
                        background:
                          "radial-gradient(circle at 42% 38%, #FFFFFF 0%, #FAFFDA 32%, #E4FF74 68%, #C4F841 100%)",
                        boxShadow:
                          "inset 0 0 8px rgba(190, 245, 58, 0.55), 0 1px 4px rgba(176, 232, 42, 0.32)",
                      }}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full border border-[#B2EA2E] transition-transform duration-200 group-hover:scale-[1.04]"
                    >
                      <NikeAiSparkleIcon size={20} className="text-[#111111]" />
                    </span>
                    <span
                      style={{ fontFamily: FONT_MEDIUM }}
                      className="text-[15.5px] leading-[22px] font-medium text-[#111111] group-hover:text-[#707072] transition-colors"
                    >
                      Ask NikeAI
                    </span>
                  </button>
                </div>

                {/* Popular Search Terms */}
                <div>
                  <h3
                    style={{ fontFamily: FONT_MEDIUM }}
                    className="mb-[16px] text-[14px] leading-[20px] font-medium text-[#707072]"
                  >
                    Popular Search Terms
                  </h3>
                  <div className="flex flex-wrap gap-[12px]">
                    {POPULAR_SEARCH_TERMS.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => handleChipClick(term)}
                        style={{ fontFamily: FONT_MEDIUM }}
                        className="rounded-full bg-[#F5F5F5] hover:bg-[#E5E5E5] px-[18px] py-[8px] text-[15px] leading-[22px] font-medium text-[#111111] transition-colors cursor-pointer"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              /* Live Search Results View when user has typed a query */
              <div className="pt-[28px] pb-[44px]">
                {/* Quick Ask NikeAI with typed query */}
                <div className="mb-[24px] flex flex-wrap items-center justify-between gap-[12px] border-b border-[#EFEFEF] pb-[18px]">
                  <button
                    type="button"
                    onClick={() => onOpenNikeAi(trimmedQuery)}
                    className="group inline-flex items-center gap-[12px] cursor-pointer"
                  >
                    <span
                      style={{
                        background:
                          "radial-gradient(circle at 42% 38%, #FFFFFF 0%, #FAFFDA 32%, #E4FF74 68%, #C4F841 100%)",
                        boxShadow:
                          "inset 0 0 8px rgba(190, 245, 58, 0.55), 0 1px 4px rgba(176, 232, 42, 0.32)",
                      }}
                      className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-[#B2EA2E] transition-transform duration-200 group-hover:scale-[1.04]"
                    >
                      <NikeAiSparkleIcon size={17} className="text-[#111111]" />
                    </span>
                    <span
                      style={{ fontFamily: FONT_MEDIUM }}
                      className="text-[14.5px] font-medium text-[#111111] group-hover:text-[#707072] transition-colors"
                    >
                      Ask NikeAI about &ldquo;{trimmedQuery}&rdquo;
                    </span>
                  </button>

                  {searchData.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSubmitSearch(trimmedQuery)}
                      style={{ fontFamily: FONT_MEDIUM }}
                      className="text-[14px] font-medium text-[#111111] underline underline-offset-4 hover:text-[#707072] cursor-pointer"
                    >
                      View all ({searchData.length})
                    </button>
                  )}
                </div>

                {/* Live Product Matches */}
                {isFetching ? (
                  <div className="flex items-center gap-[10px] py-[28px] text-[14px] text-[#707072]">
                    <Spin size="small" />
                    <span style={{ fontFamily: FONT_REGULAR }}>
                      Searching catalog...
                    </span>
                  </div>
                ) : searchData.length > 0 ? (
                  <div>
                    <h3
                      style={{ fontFamily: FONT_MEDIUM }}
                      className="mb-[14px] text-[14px] leading-[20px] font-medium text-[#707072]"
                    >
                      Top Suggestions
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-[16px]">
                      {searchData.slice(0, 4).map((item) => {
                        const thumb =
                          item.product_images?.[0]?.image_url ||
                          item.images?.[0]?.image_url ||
                          item.image_url ||
                          "/placeholder.png";
                        const priceText = formatVnd(
                          item.base_price_vnd || item.sale_price || item.price
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectProduct(item.id)}
                            className="group flex flex-col text-left cursor-pointer"
                          >
                            <div className="mb-[10px] aspect-square w-full overflow-hidden rounded-[8px] bg-[#F5F5F5]">
                              <img
                                src={thumb}
                                alt={item.name}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                              />
                            </div>
                            <span
                              style={{ fontFamily: FONT_MEDIUM }}
                              className="line-clamp-2 text-[14px] leading-[19px] font-medium text-[#111111]"
                            >
                              {item.name}
                            </span>
                            {priceText && (
                              <span
                                style={{ fontFamily: FONT_REGULAR }}
                                className="mt-[4px] text-[13.5px] leading-[18px] text-[#707072]"
                              >
                                {priceText}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="py-[18px]">
                    <p
                      style={{ fontFamily: FONT_REGULAR }}
                      className="text-[15px] text-[#707072]"
                    >
                      No direct matches found for &ldquo;{trimmedQuery}&rdquo;.
                      Press Enter to browse catalog or ask NikeAI above.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dimmed Dark Backdrop covering the page underneath */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="flex-1 bg-black/45 backdrop-blur-[1px] transition-opacity"
      />
    </div>
  );
};

export default NikeSearchOverlay;
