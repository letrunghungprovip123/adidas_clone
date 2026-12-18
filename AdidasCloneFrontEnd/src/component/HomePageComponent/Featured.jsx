import React from "react";
import { Link } from "react-router-dom";
import data from "../../assets/dataJson/HomePageJson/Featured.json";

const FEATURED_LINKS = [
  "/detail-product/36",
  "/detail-product/18",
  "/detail-product/12",
  "/detail-product/15",
];

const Featured = () => {
  return (
    <section className="mt-[84px] px-[24px] sm:px-[48px]">
      <h2
        style={{
          fontFamily:
            "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
        }}
        className="text-[24px] leading-[28px] font-medium text-[#111111] tracking-[-0.01em] mb-[24px]"
      >
        Featured
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-[12px]">
        {data.map((item, index) => {
          const targetLink = FEATURED_LINKS[index % FEATURED_LINKS.length];
          return (
            <Link
              key={index}
              to={targetLink}
              className="relative group block overflow-hidden bg-[#f5f5f5]"
            >
              <img
                src={item.image}
                alt={item.name}
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.02]"
              />

              <div className="absolute bottom-[36px] left-[36px] text-white z-10">
                <h3
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="text-[20px] sm:text-[24px] leading-[28px] font-medium mb-[18px] drop-shadow-sm"
                >
                  {item.name}
                </h3>
                <span
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="inline-block bg-white text-[#111111] text-[16px] leading-[24px] font-medium rounded-full px-[20px] py-[6px] group-hover:bg-[#e5e5e5] transition-colors"
                >
                  Shop
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export default Featured;
