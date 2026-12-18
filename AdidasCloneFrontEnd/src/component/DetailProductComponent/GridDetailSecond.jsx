import React, { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getProductCategory } from "../../api/productApi";
import { path } from "../../common/path/path";
import { Spin } from "antd";

const FALLBACK_IMAGE =
  "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png";

const GridDetailSecond = ({ categoryId, currentProductId }) => {
  const scrollContainerRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const { data: relatedProducts = [], isLoading } = useQuery({
    queryKey: ["related-products", categoryId, currentProductId],
    queryFn: async () => {
      let list = [];

      if (categoryId) {
        const catRes = await getProductCategory(categoryId, 1, 12);
        const catList = Array.isArray(catRes) ? catRes : catRes?.data || [];
        list = catList.filter(
          (p) => String(p.id) !== String(currentProductId)
        );
      }

      if (list.length < 4) {
        const generalRes = await getProductCategory(null, 1, 16);
        const generalList = Array.isArray(generalRes)
          ? generalRes
          : generalRes?.data || [];

        const additional = generalList.filter(
          (p) =>
            String(p.id) !== String(currentProductId) &&
            !list.some((existing) => String(existing.id) === String(p.id))
        );
        list = [...list, ...additional];
      }

      return list.slice(0, 10);
    },
    enabled: true,
  });

  const updateScrollButtons = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollButtons();
    window.addEventListener("resize", updateScrollButtons);
    return () => window.removeEventListener("resize", updateScrollButtons);
  }, [relatedProducts]);

  const scroll = (direction) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const cardWidth = el.querySelector("[data-related-card]")?.offsetWidth || 420;
    const scrollAmount = direction === "left" ? -(cardWidth + 12) : cardWidth + 12;
    el.scrollBy({
      left: scrollAmount,
      behavior: "smooth",
    });
  };

  if (isLoading) {
    return (
      <div className="mt-[58px] col-start-[1] col-end-[-1] py-12 flex justify-center items-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!relatedProducts.length) {
    return null;
  }

  return (
    <div className="mt-[64px] mb-[64px] col-start-[1] col-end-[-1]">
      <div className="flex items-center justify-between mb-[24px]">
        <h3
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[24px] leading-[28px] tracking-[-0.01em] font-medium text-[#111111]"
        >
          You Might Also Like
        </h3>
        <div className="flex items-center gap-[12px]">
          <button
            type="button"
            onClick={() => scroll("left")}
            disabled={!canScrollLeft}
            aria-label="Previous products"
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
            onClick={() => scroll("right")}
            disabled={!canScrollRight}
            aria-label="Next products"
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
        ref={scrollContainerRef}
        onScroll={updateScrollButtons}
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        className="flex gap-[12px] overflow-x-auto pb-4 scroll-smooth [&::-webkit-scrollbar]:hidden"
      >
        {relatedProducts.map((item) => {
          const rawPrice = Math.round(
            Number(item.price ?? item.base_price_vnd ?? 0)
          );
          const formattedPrice = `${rawPrice.toLocaleString("en-US")}₫`;

          const imageUrl =
            item.product_images?.[0]?.image_url ||
            item.images?.[0]?.image_url ||
            FALLBACK_IMAGE;

          const genderLabel =
            item.gender === "MEN"
              ? "Men's Shoes"
              : item.gender === "WOMEN"
                ? "Women's Shoes"
                : "Unisex Shoes";

          return (
            <Link
              key={item.id}
              data-related-card
              to={`${path.detailProductPage}/${item.id}`}
              className="shrink-0 w-[300px] sm:w-[380px] lg:w-[calc((100%-24px)/3.08)] max-w-[460px] group flex flex-col"
            >
              <div className="relative bg-[#f5f5f5] overflow-hidden aspect-square mb-[16px]">
                <img
                  src={imageUrl}
                  alt={item.name}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  loading="lazy"
                />
              </div>

              <div className="pr-[8px]">
                <h4
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[24px] font-medium text-[#111111] line-clamp-1"
                  title={item.name}
                >
                  {item.name}
                </h4>
                <p
                  style={{
                    fontFamily:
                      "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[16px] leading-[24px] font-normal text-[#707072] mt-[1px]"
                >
                  {genderLabel}
                </p>
                <div
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="mt-[10px] font-medium text-[16px] leading-[24px] text-[#111111]"
                >
                  {formattedPrice}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default GridDetailSecond;
