import React, { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import data from "../../assets/dataJson/HomePageJson/ShopThirdKits.json";
import { path } from "../../common/path/path";

// Map each Third Kit card to a real product ID so clicking opens a working detail page
const PRODUCT_ID_MAP = [18, 19, 23, 20, 14, 15, 16, 13, 12, 10];

const ShopThirdKits = () => {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const updateScrollButtons = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener("resize", updateScrollButtons);
    return () => window.removeEventListener("resize", updateScrollButtons);
  }, []);

  const handleScroll = (direction) => {
    const el = scrollRef.current;
    if (!el) return;
    const cardWidth =
      el.querySelector("[data-thirdkit-card]")?.offsetWidth || 440;
    const delta = direction === "left" ? -(cardWidth + 12) : cardWidth + 12;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <section className="mt-[84px] mb-[20px]">
      {/* Header Bar */}
      <div className="px-[24px] sm:px-[48px] flex items-center justify-between mb-[24px]">
        <h2
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[24px] leading-[28px] font-medium text-[#111111] tracking-[-0.01em]"
        >
          Shop Third Kits
        </h2>

        <div className="flex items-center gap-[12px]">
          <Link
            to="/list-product?category=2"
            style={{
              fontFamily:
                "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
            }}
            className="text-[16px] leading-[24px] font-medium text-[#111111] hover:text-[#707072] transition-colors mr-[4px]"
          >
            Shop
          </Link>

          <button
            type="button"
            onClick={() => handleScroll("left")}
            disabled={!canScrollLeft}
            aria-label="Previous kits"
            className={`w-[48px] h-[48px] rounded-full flex items-center justify-center transition-colors ${
              canScrollLeft
                ? "bg-[#e5e5e5] hover:bg-[#d5d5d5] text-[#111111] cursor-pointer"
                : "bg-[#f5f5f5] text-[#cacacb] cursor-default"
            }`}
          >
            <svg
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              role="img"
              width="24px"
              height="24px"
              fill="none"
            >
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M15.525 18.966L8.558 12l6.967-6.967"
              />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => handleScroll("right")}
            disabled={!canScrollRight}
            aria-label="Next kits"
            className={`w-[48px] h-[48px] rounded-full flex items-center justify-center transition-colors ${
              canScrollRight
                ? "bg-[#e5e5e5] hover:bg-[#d5d5d5] text-[#111111] cursor-pointer"
                : "bg-[#f5f5f5] text-[#cacacb] cursor-default"
            }`}
          >
            <svg
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              role="img"
              width="24px"
              height="24px"
              fill="none"
            >
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M8.474 18.966L15.44 12 8.474 5.033"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Product Cards */}
      <div
        ref={scrollRef}
        onScroll={updateScrollButtons}
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        className="flex gap-[12px] overflow-x-auto scroll-smooth pl-[24px] sm:pl-[48px] pr-[24px] sm:pr-[48px] pb-[8px] [&::-webkit-scrollbar]:hidden"
      >
        {data.map((item, index) => {
          const targetProductId =
            PRODUCT_ID_MAP[index % PRODUCT_ID_MAP.length];
          return (
            <Link
              key={index}
              data-thirdkit-card
              to={`${path.detailProductPage}/${targetProductId}`}
              className="group block shrink-0 w-[300px] sm:w-[380px] lg:w-[calc((100vw-96px-24px)/3.08)] max-w-[460px]"
            >
              <div className="w-full aspect-square bg-[#f5f5f5] overflow-hidden mb-[16px]">
                <img
                  src={item.image}
                  alt={item.category}
                  loading="lazy"
                  className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
                />
              </div>

              <div className="pr-[8px]">
                <h4
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[24px] font-medium text-[#111111] line-clamp-1"
                >
                  {item.category}
                </h4>
                <p
                  style={{
                    fontFamily:
                      "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[24px] font-normal text-[#707072] mt-[1px] line-clamp-1"
                >
                  {item.title}
                </p>
                <h3
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[24px] font-medium text-[#111111] mt-[10px]"
                >
                  {item.price}
                </h3>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export default ShopThirdKits;
