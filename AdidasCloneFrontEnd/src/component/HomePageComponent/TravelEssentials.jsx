import React, { useRef, useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getProductCategory } from "../../api/productApi";
import { path } from "../../common/path/path";

const CURATED_ESSENTIALS = [
  {
    id: 25,
    name: "Nike Carry-On Luggage",
    subtitle: "56cm (approx.) Hardshell (52L)",
    price: 6379000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/u_126ab356-44d8-4a06-89b4-fcdcc8df0245,c_scale,fl_relative,w_1.0,h_1.0,fl_layer_apply/f359f330-b2f1-4875-9cb2-0820339dae6d/AIR+JORDAN+1+LOW+SE.png",
  },
  {
    id: 38,
    name: "Nike Air Max 95 Big Bubble GORE-TEX",
    subtitle: "Men's Winterized Shoes",
    price: 5869000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/5bd30c3e-63e8-4ac8-862a-ff141ab37e72/AIR+MAX+TL+2.5.png",
  },
  {
    id: 19,
    name: "Nike 24.7 ImpossiblySoft Plush",
    subtitle: "Men's Therma-FIT Jacket",
    price: 5259000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/b28ec80a-e46e-4e2e-9a5e-3137cbb48160/NIKE+CORTEZ+SE.png",
  },
  {
    id: 20,
    name: "ACG 'Lava Flow' Therma-FIT",
    subtitle: "Men's Insulated Jacket",
    price: 4999000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/7d944533-8894-4d75-bda2-2f7f8565ebaa/KILLSHOT+2+PRM.png",
  },
  {
    id: 15,
    name: "Nike Air Force 1 '07",
    subtitle: "Men's Shoes",
    price: 2990000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/c90f7949-b685-485e-8602-23f1d079cd3a/AIR+FORCE+1+%2707+WB.png",
  },
  {
    id: 16,
    name: "Nike Dunk Low Retro",
    subtitle: "Men's Shoes",
    price: 3190000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/d9eaab9f-5089-47b5-9095-df566497c83e/NIKE+DUNK+LOW+RETRO+LTD+HWN.png",
  },
  {
    id: 13,
    name: "Air Jordan 1 Mid GTX",
    subtitle: "Men's Winterized Shoes",
    price: 3990000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/4cde9042-7bbf-4bc3-9870-2891c27e7888/AIR+FORCE+1+GTX.png",
  },
  {
    id: 12,
    name: "Nike Vaporfly 3 Electric",
    subtitle: "Men's Road Racing Shoes",
    price: 7290000,
    image:
      "https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png",
  },
];

const formatVndPrice = (value) => {
  const num = Math.round(Number(value) || 0);
  return `${num.toLocaleString("en-US")}₫`;
};

const getSubtitleForProduct = (product, fallbackSubtitle) => {
  if (fallbackSubtitle) return fallbackSubtitle;
  const genderLabel =
    product.gender === "MEN"
      ? "Men's"
      : product.gender === "WOMEN"
        ? "Women's"
        : "Unisex";
  const lower = (product.name || "").toLowerCase();
  if (lower.includes("hoodie") || lower.includes("jacket")) {
    return `${genderLabel} Therma-FIT Tops`;
  }
  if (lower.includes("bag") || lower.includes("backpack")) {
    return "56cm (approx.) Travel Gear (52L)";
  }
  if (lower.includes("jogger") || lower.includes("tight") || lower.includes("legging")) {
    return `${genderLabel} Sportswear Bottoms`;
  }
  return `${genderLabel} Shoes`;
};

const TravelEssentials = () => {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const { data: apiProducts } = useQuery({
    queryKey: ["homepage-travel-essentials"],
    queryFn: () => getProductCategory(null, 1, 40),
    staleTime: 60 * 1000,
  });

  const products = useMemo(() => {
    const rawList = Array.isArray(apiProducts)
      ? apiProducts
      : apiProducts?.data || [];

    if (!rawList.length) {
      return CURATED_ESSENTIALS;
    }

    const byId = new Map(rawList.map((p) => [Number(p.id), p]));

    // Map curated items to live DB products so clicking always opens the real product detail page
    const merged = CURATED_ESSENTIALS.map((item) => {
      const dbProd = byId.get(Number(item.id));
      const dbImg =
        dbProd?.product_images?.[0]?.image_url ||
        dbProd?.images?.[0]?.image_url;
      return {
        id: dbProd?.id ?? item.id,
        name: dbProd?.name || item.name,
        subtitle: getSubtitleForProduct(dbProd || {}, item.subtitle),
        price: Number(dbProd?.price ?? dbProd?.base_price_vnd ?? item.price),
        image: dbImg || item.image,
      };
    });

    // Also append extra live products from DB if available
    const usedIds = new Set(merged.map((m) => Number(m.id)));
    const extras = rawList
      .filter(
        (p) =>
          !usedIds.has(Number(p.id)) &&
          (p.product_images?.[0]?.image_url || p.images?.[0]?.image_url)
      )
      .slice(0, 4)
      .map((p) => ({
        id: p.id,
        name: p.name,
        subtitle: getSubtitleForProduct(p),
        price: Number(p.price ?? p.base_price_vnd ?? 2990000),
        image: p.product_images?.[0]?.image_url || p.images?.[0]?.image_url,
      }));

    return [...merged, ...extras];
  }, [apiProducts]);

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
  }, [products]);

  const handleScroll = (direction) => {
    const el = scrollRef.current;
    if (!el) return;
    const cardWidth = el.querySelector("[data-carousel-card]")?.offsetWidth || 440;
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
          Travel Essentials
        </h2>

        <div className="flex items-center gap-[12px]">
          <Link
            to="/list-product"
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
            aria-label="Previous products"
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
            aria-label="Next products"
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

      {/* Horizontal Carousel */}
      <div
        ref={scrollRef}
        onScroll={updateScrollButtons}
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        className="flex gap-[12px] overflow-x-auto scroll-smooth pl-[24px] sm:pl-[48px] pr-[24px] sm:pr-[48px] pb-[8px] [&::-webkit-scrollbar]:hidden"
      >
        {products.map((item) => (
          <Link
            key={item.id}
            data-carousel-card
            to={`${path.detailProductPage}/${item.id}`}
            className="group block shrink-0 w-[300px] sm:w-[380px] lg:w-[calc((100vw-96px-24px)/3.08)] max-w-[460px]"
          >
            <div className="w-full aspect-square bg-[#f5f5f5] overflow-hidden mb-[16px]">
              <img
                src={item.image}
                alt={item.name}
                loading="lazy"
                className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </div>

            <div className="pr-[8px]">
              <h3
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-medium text-[#111111] line-clamp-1"
              >
                {item.name}
              </h3>
              <p
                style={{
                  fontFamily:
                    "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-normal text-[#707072] mt-[1px] line-clamp-1"
              >
                {item.subtitle}
              </p>
              <p
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-medium text-[#111111] mt-[10px]"
              >
                {formatVndPrice(item.price)}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default TravelEssentials;
