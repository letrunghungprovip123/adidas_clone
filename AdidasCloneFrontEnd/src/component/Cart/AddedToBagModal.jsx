// src/component/Cart/AddedToBagModal.jsx
import React, { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Check, X } from "lucide-react";
import { useCartStore } from "../../store/cartStore";
import { path } from "../../common/path/path";

const FALLBACK_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

export default function AddedToBagModal() {
  const navigate = useNavigate();
  const modalRef = useRef(null);

  const { addedToBagModal, closeAddedToBag, getCount } = useCartStore();
  const { isOpen, item, timestamp } = addedToBagModal || {};

  // Local state for smooth entrance & exit transition
  const [isRendered, setIsRendered] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  // Total quantity in bag (e.g. "View Bag (4)")
  const totalCount = getCount();

  // =========================================================================
  // 1. ANIMATION MOUNT & MICRO-INTERACTION TRANSITION HANDLER (0ms delay, ~280ms smooth reveal)
  // =========================================================================
  useEffect(() => {
    let raf1;
    let raf2;
    let timerId;

    if (isOpen && item) {
      setIsRendered(true);
      setIsVisible(false);
      // Double rAF guarantees the browser paints the initial (opacity-0, -translate-y-3) frame
      // before transitioning to (opacity-100, translate-y-0) in the very next frame (~16ms)
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setIsVisible(false);
      timerId = setTimeout(() => {
        setIsRendered(false);
      }, 240);
      return () => clearTimeout(timerId);
    }
  }, [isOpen, item, timestamp]);

  // =========================================================================
  // 2. ⏱️ AUTO-DISMISS AFTER 10 SECONDS
  // =========================================================================
  useEffect(() => {
    if (!isOpen) return;

    const autoCloseTimer = setTimeout(() => {
      closeAddedToBag();
    }, 10000); // 10s auto-dismiss

    return () => clearTimeout(autoCloseTimer);
  }, [isOpen, timestamp, closeAddedToBag]);

  // =========================================================================
  // 3. 🚫 LOCK SCROLL WITHOUT LAYOUT SHIFT & RESTORE ON CLOSE
  // =========================================================================
  useEffect(() => {
    if (!isOpen) return;

    const preventTouch = (e) => {
      if (modalRef.current && modalRef.current.contains(e.target)) {
        return;
      }
      e.preventDefault();
    };

    const preventWheel = (e) => {
      if (modalRef.current && modalRef.current.contains(e.target)) {
        return;
      }
      e.preventDefault();
    };

    const preventScrollKeys = (e) => {
      const scrollKeys = [
        "ArrowUp",
        "ArrowDown",
        "PageUp",
        "PageDown",
        "Home",
        "End",
        " ",
      ];
      if (scrollKeys.includes(e.key)) {
        e.preventDefault();
      }
    };

    document.addEventListener("touchmove", preventTouch, { passive: false });
    window.addEventListener("wheel", preventWheel, { passive: false });
    window.addEventListener("keydown", preventScrollKeys, { passive: false });

    return () => {
      document.removeEventListener("touchmove", preventTouch);
      window.removeEventListener("wheel", preventWheel);
      window.removeEventListener("keydown", preventScrollKeys);
    };
  }, [isOpen]);

  // =========================================================================
  // 4. ⌨️ ESCAPE KEY & OUTSIDE CLICK TO CLOSE
  // =========================================================================
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === "Escape") closeAddedToBag();
    };

    const handlePointerDown = (e) => {
      if (modalRef.current && !modalRef.current.contains(e.target)) {
        closeAddedToBag();
      }
    };

    const attachTimer = setTimeout(() => {
      window.addEventListener("keydown", handleKeyDown);
      document.addEventListener("mousedown", handlePointerDown);
      document.addEventListener("touchstart", handlePointerDown);
    }, 50);

    return () => {
      clearTimeout(attachTimer);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [isOpen, closeAddedToBag]);

  // Format currency matching Nike VN: "6,329,000" + underlined "₫"
  const formattedPriceNumber = useMemo(() => {
    if (!item?.price && item?.price !== 0) return "";
    return new Intl.NumberFormat("en-US").format(Math.round(item.price));
  }, [item?.price]);

  // Format size: e.g. "Size US XL" or "Size EU 42" or "Size M"
  const formattedSize = useMemo(() => {
    if (!item?.size) return "";
    const s = String(item.size).trim();
    if (s.toLowerCase().startsWith("size")) return s;
    if (/^\d/.test(s)) return `Size EU ${s}`;
    if (/^(xs|s|m|l|xl|xxl|2xl|3xl)$/i.test(s))
      return `Size US ${s.toUpperCase()}`;
    return `Size ${s}`;
  }, [item?.size]);

  if ((!isRendered && !isOpen) || !item) return null;

  const handleViewBag = () => {
    closeAddedToBag();
    navigate(path.cartItems);
  };

  const handleCheckout = () => {
    closeAddedToBag();
    navigate(path.cartCheckout);
  };

  return (
    <>
      {/* =========================================================================
          DARK BACKDROP OVERLAY (Starts strictly below MiddleHeader `top-full`,
          never darkening TopHeader or MiddleHeader)
         ========================================================================= */}
      <div
        onClick={closeAddedToBag}
        aria-hidden="true"
        className={`absolute top-full left-0 right-0 h-[200vh] z-40 bg-black/35 transition-opacity duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
          isVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />

      {/* =========================================================================
          FLYOUT CARD (Flush `top-0` right under MiddleHeader & below Bag icon,
          with square top corners and rounded bottom corners like Nike.com)
         ========================================================================= */}
      <div className="max-w-[1920px] mx-auto px-[16px] sm:px-[24px] md:px-[48px] relative pointer-events-none z-50">
        <div
          ref={modalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Added to Bag Notification"
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
          }}
          className={`absolute top-0 right-[16px] sm:right-[24px] md:right-[36px] pointer-events-auto w-[408px] max-w-[calc(100vw-32px)] bg-white rounded-t-none rounded-b-[24px] shadow-[0_14px_32px_rgba(0,0,0,0.14)] px-[24px] pt-[20px] pb-[24px] origin-top-right will-change-[opacity,transform] transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] select-none ${
            isVisible
              ? "opacity-100 translate-y-0 scale-100"
              : "opacity-0 -translate-y-[10px] scale-[0.98] pointer-events-none"
          }`}
        >
          {/* ================= HEADER ROW: Checkmark + "Added to Bag" + Gray Circle X ================= */}
          <div className="flex items-center justify-between mb-[20px]">
            <div className="flex items-center gap-[10px]">
              <div className="w-[20px] h-[20px] rounded-full bg-[#007D48] text-white flex items-center justify-center flex-shrink-0">
                <Check size={13} strokeWidth={3} />
              </div>
              <span className="font-medium text-[16px] leading-[24px] text-[#111111]">
                Added to Bag
              </span>
            </div>

            <button
              type="button"
              onClick={closeAddedToBag}
              aria-label="Close"
              className="w-[36px] h-[36px] rounded-full bg-[#F5F5F5] hover:bg-[#E5E5E5] flex items-center justify-center text-[#111111] transition-colors cursor-pointer"
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>

          {/* ================= PRODUCT DETAILS ROW ================= */}
          <div className="flex items-start gap-[16px] mb-[24px]">
            {/* Product Thumbnail (100x100 square, no border, object-cover) */}
            <div className="w-[100px] h-[100px] bg-[#F5F5F5] flex-shrink-0 overflow-hidden flex items-center justify-center">
              <img
                src={item.image || FALLBACK_IMAGE}
                alt={item.name}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_IMAGE;
                }}
              />
            </div>

            {/* Product Info */}
            <div className="flex-1 min-w-0">
              <h4
                title={item.name}
                className="font-medium text-[16px] leading-[22px] text-[#111111] line-clamp-2"
              >
                {item.name}
              </h4>

              {item.subtitle && (
                <p
                  style={{
                    fontFamily:
                      "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[22px] font-normal text-[#707072] mt-[2px] truncate"
                >
                  {item.subtitle}
                </p>
              )}

              {formattedSize && (
                <p
                  style={{
                    fontFamily:
                      "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[22px] font-normal text-[#707072] mt-[2px]"
                >
                  {formattedSize}
                </p>
              )}

              {formattedPriceNumber && (
                <p className="font-medium text-[16px] leading-[24px] text-[#111111] mt-[4px]">
                  {formattedPriceNumber}
                  <span className="underline">₫</span>
                </p>
              )}
            </div>
          </div>

          {/* ================= ACTION BUTTONS STACK ================= */}
          <div className="flex flex-col gap-[12px]">
            {/* View Bag Button */}
            <button
              type="button"
              onClick={handleViewBag}
              className="w-full h-[52px] px-6 rounded-full border border-[#CACACB] hover:border-[#111111] bg-white text-[#111111] text-[16px] font-medium transition-colors flex items-center justify-center cursor-pointer active:scale-[0.99]"
            >
              View Bag ({totalCount})
            </button>

            {/* Checkout Button */}
            <button
              type="button"
              onClick={handleCheckout}
              className="w-full h-[52px] px-6 rounded-full bg-[#111111] hover:bg-[#333333] text-white text-[16px] font-medium transition-colors flex items-center justify-center cursor-pointer active:scale-[0.99]"
            >
              Checkout
            </button>
          </div>
        </div>
      </div>
    </>
  );
}