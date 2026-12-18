import React, { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import data from "../../assets/dataJson/HomePageJson/ShopBySport.json";

const SPORT_LINKS = [
  "/detail-product/14", // Basketball
  "/detail-product/18", // Football
  "/detail-product/10", // Running
  "/detail-product/35", // Tennis
  "/detail-product/20", // Golf
  "/detail-product/37", // Skateboarding
];

const ShopBySport = () => {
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
    const delta = direction === "left" ? -420 : 420;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <section className="mt-[84px]">
      <div className="px-[24px] sm:px-[48px] flex items-center justify-between mb-[24px]">
        <h2
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[24px] leading-[28px] font-medium text-[#111111] tracking-[-0.01em]"
        >
          Shop by Sport
        </h2>

        <div className="flex items-center gap-[12px]">
          <button
            type="button"
            onClick={() => handleScroll("left")}
            disabled={!canScrollLeft}
            aria-label="Previous sports"
            className={`w-[48px] h-[48px] rounded-full flex items-center justify-center transition-colors ${
              canScrollLeft
                ? "bg-[#e5e5e5] hover:bg-[#d5d5d5] text-[#111111] cursor-pointer"
                : "bg-[#f5f5f5] text-[#cacacb] cursor-default"
            }`}
          >
            <svg viewBox="0 0 24 24" width="24px" height="24px" fill="none">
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
            aria-label="Next sports"
            className={`w-[48px] h-[48px] rounded-full flex items-center justify-center transition-colors ${
              canScrollRight
                ? "bg-[#e5e5e5] hover:bg-[#d5d5d5] text-[#111111] cursor-pointer"
                : "bg-[#f5f5f5] text-[#cacacb] cursor-default"
            }`}
          >
            <svg viewBox="0 0 24 24" width="24px" height="24px" fill="none">
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M8.474 18.966L15.44 12 8.474 5.033"
              />
            </svg>
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={updateScrollButtons}
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        className="flex overflow-x-auto gap-[12px] pl-[24px] sm:pl-[48px] pr-[24px] sm:pr-[48px] pb-[8px] scroll-smooth [&::-webkit-scrollbar]:hidden"
      >
        {data.map((item, index) => (
          <Link
            key={index}
            to={SPORT_LINKS[index % SPORT_LINKS.length]}
            className="group shrink-0 w-[300px] sm:w-[380px] lg:w-[calc((100vw-96px-24px)/3.08)] max-w-[460px] block"
          >
            <div className="overflow-hidden bg-[#f5f5f5]">
              <img
                src={item.image}
                alt={item.name}
                loading="lazy"
                className="w-full h-auto object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </div>
            <p
              style={{
                fontFamily:
                  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
              }}
              className="mt-[16px] text-[20px] leading-[24px] font-medium text-[#111111]"
            >
              {item.name}
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default ShopBySport;
