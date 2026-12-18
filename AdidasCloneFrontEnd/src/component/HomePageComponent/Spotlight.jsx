import React from "react";
import { Link } from "react-router-dom";
import spotlightData from "../../assets/dataJson/HomePageJson/Spotlight.json";

const Spotlight = () => {
  return (
    <section className="pt-[128px] pb-[144px] px-[24px] sm:px-[48px]">
      {/* Header */}
      <div className="text-center max-w-[760px] mx-auto">
        <h2
          style={{ fontFamily: "NikeFont, sans-serif" }}
          className="text-[52px] sm:text-[64px] md:text-[72px] lg:text-[76px] leading-[0.86] tracking-[-0.015em] font-extrabold text-[#111111] uppercase select-none"
        >
          SPOTLIGHT
        </h2>
        <p
          style={{
            fontFamily:
              "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
          }}
          className="mt-[10px] text-[16px] leading-[24px] text-[#111111] font-normal"
        >
          Classic silhouettes and cutting-edge innovation to build your game
          from the ground up.
        </p>
      </div>

      {/* 2x8 Grid */}
      <div className="max-w-[872px] mx-auto mt-[72px] grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-x-[24px] gap-y-[52px] justify-items-center items-start">
        {spotlightData.map((item) => (
          <Link
            key={item.id}
            to={item.link}
            className="group flex flex-col items-center text-center cursor-pointer w-[88px]"
          >
            <div className="w-[68px] h-[68px] flex items-end justify-center mb-[6px]">
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
                className="w-[68px] h-[68px] object-contain object-bottom transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            <span
              style={{
                fontFamily:
                  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
              }}
              className="text-[13px] leading-[17px] font-medium text-[#111111] group-hover:text-[#707072] transition-colors duration-150 max-w-[88px]"
            >
              {item.title}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};

export default Spotlight;
