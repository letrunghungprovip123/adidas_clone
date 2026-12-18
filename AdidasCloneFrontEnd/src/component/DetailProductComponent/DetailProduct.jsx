import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { path } from "../../common/path/path";

const BENEFITS = [
  {
    id: 1,
    label: "Engineered For",
    value: "Hybrid Training",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 48 48"
        className="w-[48px] h-[48px]"
      >
        <path
          fill="currentColor"
          d="M14.003 13a1 1 0 0 1 .965.749l6.014 23.2 1.548-6.191.055-.161A1 1 0 0 1 23.5 30H42v2H24.28l-2.31 9.242a1 1 0 0 1-1.938.009L13.99 17.945l-3.522 13.31A1 1 0 0 1 9.5 32H4v-2h4.73l4.303-16.256a1 1 0 0 1 .97-.744M29 26h-6v-8h-2v-2h2V8h6zm13-10h2v2h-2v8h-6v-8h-5v-2h5V8h6zm-17 8h2V10h-2zm13 0h2V10h-2z"
        ></path>
      </svg>
    ),
  },
  {
    id: 2,
    label: "Best For",
    value: "Running & Lifting",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 48 48"
        className="w-[48px] h-[48px]"
      >
        <path
          fill="currentColor"
          d="M16 34a8 8 0 1 0 16 0h2c0 5.523-4.477 10-10 10s-10-4.477-10-10zm4 0a4 4 0 0 0 8 0v-7h2v7a6 6 0 0 1-12 0v-7h2zm-4-2h-6v-7H8v-2h2v-7h6zm22-9h2v2h-2v7h-6v-7H18v-2h14v-7h6zm-26 7h2V18h-2zm22 0h2V18h-2zM24 8a6 6 0 0 1 6 6v7h-2v-7a4 4 0 0 0-8 0v7h-2v-7a6 6 0 0 1 6-6m0-4c5.523 0 10 4.477 10 10h-2a8 8 0 1 0-16 0h-2c0-5.523 4.477-10 10-10"
        ></path>
      </svg>
    ),
  },
  {
    id: 3,
    label: "Advantage",
    value: "Speed & Grip",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 48 48"
        className="w-[48px] h-[48px]"
      >
        <path
          fill="currentColor"
          d="M30 4c2.94 0 5.465 1.853 7.205 4.56C38.952 11.277 40 14.97 40 19c0 1.442-.26 2.873-.766 4.224l-1.544 4.115a10.9 10.9 0 0 0-.69 3.81V37a7 7 0 0 1-14 0v-5.85c0-1.302-.234-2.593-.69-3.811l-.746-1.987 1.872-.704.746 1.989c.54 1.443.818 2.971.818 4.512V37a5 5 0 0 0 10 0v-.086l-1.465-1.464a7 7 0 0 1 0-9.9l4.178-4.178c.189-.775.287-1.571.287-2.372 0-3.703-.967-7.009-2.477-9.358C34.005 7.282 32.03 6 30 6c-1.813 0-3.804 1.235-5.395 3.298C23.03 11.338 22 14.004 22 16.5h-2c0-3.004 1.22-6.089 3.02-8.423C24.804 5.766 27.315 4 30 4M17.152 7.47a1 1 0 0 1 1.818.772L16.28 19H21a1.001 1.001 0 0 1 .848 1.53l-10 16a1 1 0 0 1-1.818-.772L12.72 25H8a1.001 1.001 0 0 1-.848-1.53zM34.95 26.965a5 5 0 0 0 0 7.07l.05.05v-2.936c0-1.54.277-3.07.818-4.512l.324-.866zM9.804 23H14a1 1 0 0 1 .97 1.242l-1.467 5.866L19.196 21H15a1 1 0 0 1-.97-1.242l1.466-5.866zM35.5 21h-11v-2h11zm-.5-4H25v-2h10z"
        ></path>
      </svg>
    ),
  },
  {
    id: 4,
    label: "Ground Feel",
    value: "Cushioned & Stable",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 48 48"
        className="w-[48px] h-[48px]"
      >
        <path
          fill="currentColor"
          d="M43 42.001H5v-2h38zm-7-11a7 7 0 0 1 7 7h-2a5 5 0 0 0-10 0h-2l-.007-.258a5 5 0 0 0-9.993.258h-2l-.007-.258A5 5 0 0 0 7 38.001H5a7 7 0 0 1 13-3.606A7 7 0 0 1 24 31a7 7 0 0 1 6 3.393 7 7 0 0 1 6-3.393M15 9.622c0-2.227 2.693-3.342 4.268-1.768l8.332 8.333a11 11 0 0 0 4.543 2.735l8.37 2.575a3.523 3.523 0 0 1-.456 6.842l-3.359.56Q36.082 29 35.46 29L9.904 29c-2.627 0-4.54-2.491-3.864-5.03l2.994-11.227a1 1 0 0 1 1.762-.348l.082.128.366.67c.992 1.82 3.756 1.115 3.756-.957zm4.143 13.705a11 11 0 0 0-7.275.017l-3.946 1.391A2 2 0 0 0 9.905 27l25.554.001q.459 0 .911-.075l3.358-.56c.292-.049.552-.18.76-.365h-11.46a13 13 0 0 1-4.271-.722zM17.853 9.27a.5.5 0 0 0-.853.353v2.614c0 3.608-4.188 5.14-6.581 3.076L8.529 22.4l2.673-.943a13 13 0 0 1 8.598-.02l5.614 1.954c1.162.404 2.383.61 3.613.61H40.73a1.52 1.52 0 0 0-.805-.592l-8.37-2.576a13 13 0 0 1-5.37-3.232z"
        ></path>
      </svg>
    ),
  },
];

const FEATURES = [
  {
    id: 1,
    title: "Responsive Cushioning",
    description:
      "ReactX foam and a forefoot Air Zoom unit deliver responsive energy return without feeling overly squishy during heavy lifts or sled work.",
    image:
      "https://static.nike.com/a/images/w_1536,c_auto,ar_4:5,f_auto,q_auto/0864673d-2b13-4138-9e79-b8db20cefb33/image.jpg",
  },
  {
    id: 2,
    title: "Sticky Outsole",
    description:
      "Traction makes all the difference during grip-critical moves. The outsole pairs sticky rubber with high-abrasion rubber for durable, multi-surface traction.",
    image:
      "https://static.nike.com/a/images/w_1536,c_auto,ar_4:5,f_auto,q_auto/a1fd3ae5-dd74-4f47-9c70-fff473e8355f/image.jpg",
  },
  {
    id: 3,
    title: "Midfoot Containment",
    description:
      "Going from burpee broad jumps to sprints isn't easy. An X-shaped overlay on the upper works with the laces to help secure your foot as you switch moves.",
    image:
      "https://static.nike.com/a/images/w_1536,c_auto,ar_4:5,f_auto,q_auto/9ce15fb8-d795-4188-b460-ddee36a786a4/image.jpg",
  },
];

const SHOE_THUMB = "https://content.stylitics.com/images/items/39770880";

const LOOKS = [
  {
    id: 1,
    targetProductId: 19,
    items: [
      {
        id: "look1-tee",
        name: "Nike Dri-FIT Primary Training Tee",
        price: "1,279,000₫",
        productId: 18,
        image: "https://content.stylitics.com/images/items/35707274",
        className: "top-[10.5%] left-[12.5%] w-[37.5%] z-10",
        hotspot: { top: "17%", left: "21%" },
      },
      {
        id: "look1-hoodie",
        name: "Nike Solo Swoosh Fleece Hoodie",
        price: "2,590,000₫",
        productId: 19,
        image: "https://content.stylitics.com/images/items/34088672",
        className: "top-[7.5%] right-[8.5%] w-[41.5%] z-10",
        hotspot: { top: "20%", left: "64%" },
      },
      {
        id: "look1-shorts",
        name: "Nike Unlimited 7\" Versatile Shorts",
        price: "1,490,000₫",
        productId: 20,
        image: "https://content.stylitics.com/images/items/14634236",
        className: "top-[38.5%] left-[33%] w-[33%] z-20",
        hotspot: { top: "46%", left: "42%" },
      },
      {
        id: "look1-bag",
        name: "Nike Heritage Crossbody Bag (4L)",
        price: "999,000₫",
        productId: 24,
        image: "https://content.stylitics.com/images/items/36744831",
        className: "top-[55%] left-[4.5%] w-[29.5%] z-30",
        hotspot: { top: "59%", left: "12%" },
      },
    ],
    shoeClassName: "bottom-[15.5%] right-[11.5%] w-[14.5%] z-20",
  },
  {
    id: 2,
    targetProductId: 25,
    items: [
      {
        id: "look2-tee",
        name: "Nike Pro Dri-FIT Short-Sleeve Top",
        price: "890,000₫",
        productId: 18,
        image: "https://content.stylitics.com/images/items/33346361",
        className: "top-[9.5%] left-[14%] w-[37%] z-20",
        hotspot: { top: "16%", left: "23%" },
      },
      {
        id: "look2-hat",
        name: "Nike Apex Dri-FIT Bucket Hat",
        price: "790,000₫",
        productId: 24,
        image: "https://content.stylitics.com/images/items/25642878",
        className: "top-[20.5%] right-[10%] w-[21.5%] z-20",
        hotspot: { top: "24%", left: "73%" },
      },
      {
        id: "look2-shorts",
        name: "Nike Totality Knit 7\" Shorts",
        price: "1,190,000₫",
        productId: 20,
        image: "https://content.stylitics.com/images/items/24562157",
        className: "top-[39%] left-[35%] w-[31.5%] z-10",
        hotspot: { top: "45%", left: "44%" },
      },
      {
        id: "look2-duffel",
        name: "Nike Brasilia Training Duffel Bag",
        price: "1,190,000₫",
        productId: 25,
        image: "https://content.stylitics.com/images/items/19543814",
        className: "top-[56.5%] left-[2%] w-[29.5%] z-30",
        hotspot: { top: "66%", left: "11%" },
      },
    ],
    shoeClassName: "bottom-[14.5%] right-[13%] w-[14.5%] z-20",
  },
  {
    id: 3,
    targetProductId: 26,
    items: [
      {
        id: "look3-tee",
        name: "Nike Hyverse Dri-FIT Graphic Top",
        price: "1,190,000₫",
        productId: 18,
        image: "https://content.stylitics.com/images/items/27306426",
        className: "top-[8%] left-[11.5%] w-[37.5%] z-10",
        hotspot: { top: "10.5%", left: "12.5%" },
      },
      {
        id: "look3-shorts",
        name: "Nike Challenger Dri-FIT 7\" Shorts",
        price: "1,390,000₫",
        productId: 20,
        image: "https://content.stylitics.com/images/items/35029671",
        className: "top-[37.5%] left-[34%] w-[32.5%] z-20",
        hotspot: { top: "39.5%", left: "34.5%" },
      },
      {
        id: "look3-socks",
        name: "Nike Everyday Plus Cushioned (3 Pairs)",
        price: "390,000₫",
        productId: 26,
        image: "https://content.stylitics.com/images/items/36744823",
        className: "top-[54%] left-[8%] w-[23.5%] z-30",
        hotspot: { top: "55.5%", left: "8.5%" },
      },
    ],
    shoeClassName: "bottom-[15.5%] right-[12%] w-[14.5%] z-20",
  },
];

const DetailProduct = () => {
  const [techSpecsOpen, setTechSpecsOpen] = useState(false);
  const [activeLookModal, setActiveLookModal] = useState(null);
  const navigate = useNavigate();

  return (
    <div className="col-span-12 flex flex-col mt-[84px] mb-[24px]">
      {/* ================================================================ */}
      {/* 1. HEADLINE + 4-ICON BENEFITS BOX + TECH SPECS ACCORDION         */}
      {/* ================================================================ */}
      <section>
        <h2
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[28px] sm:text-[32px] leading-[1.2] tracking-[-0.015em] font-medium text-[#111111] max-w-[760px] mb-[32px]"
        >
          Responsive cushioning and secure stability let you train without
          compromise.
        </h2>

        {/* 4-Column Benefits Box */}
        <div className="bg-[#f5f5f5] rounded-[12px] py-[48px] px-[16px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-center">
          {BENEFITS.map((item, idx) => (
            <div
              key={item.id}
              className={`flex flex-col items-center justify-center text-center px-[24px] py-[16px] ${
                idx < BENEFITS.length - 1
                  ? "lg:border-r lg:border-[#e5e5e5]"
                  : ""
              }`}
            >
              <div className="w-[48px] h-[48px] mb-[20px] text-[#111111] flex items-center justify-center">
                {item.icon}
              </div>
              <p
                style={{
                  fontFamily:
                    "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                }}
                className="text-[14px] leading-[20px] font-normal text-[#111111] mb-[4px]"
              >
                {item.label}
              </p>
              <h4
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[20px] leading-[24px] font-medium text-[#111111]"
              >
                {item.value}
              </h4>
            </div>
          ))}
        </div>

        {/* Tech Specs Expandable Box */}
        <div className="mt-[24px] bg-[#f5f5f5] rounded-[12px] overflow-hidden">
          <button
            type="button"
            onClick={() => setTechSpecsOpen((prev) => !prev)}
            className="w-full px-[32px] py-[28px] flex items-center justify-between text-left cursor-pointer"
          >
            <span
              style={{
                fontFamily:
                  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
              }}
              className="text-[18px] leading-[24px] font-medium text-[#111111]"
            >
              Tech Specs
            </span>
            <svg
              viewBox="0 0 24 24"
              width="20px"
              height="20px"
              fill="none"
              className={`text-[#111111] transition-transform duration-300 ${
                techSpecsOpen ? "rotate-180" : ""
              }`}
            >
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M18.966 8.476L12 15.443 5.033 8.476"
              />
            </svg>
          </button>

          <div
            className={`grid transition-[grid-template-rows] duration-300 ease-out ${
              techSpecsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
            }`}
          >
            <div className="overflow-hidden">
              <div
                style={{
                  fontFamily:
                    "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                }}
                className="px-[32px] pb-[28px] pt-[4px] border-t border-[#e5e5e5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[20px] text-[15px] leading-[22px] text-[#111111]"
              >
                <div>
                  <p className="text-[#707072] text-[13px]">Weight</p>
                  <p className="font-medium mt-[2px]">
                    Approx. 308g (Men&apos;s US 10)
                  </p>
                </div>
                <div>
                  <p className="text-[#707072] text-[13px]">Heel-to-toe drop</p>
                  <p className="font-medium mt-[2px]">8 mm</p>
                </div>
                <div>
                  <p className="text-[#707072] text-[13px]">Midsole</p>
                  <p className="font-medium mt-[2px]">
                    ReactX foam + Forefoot Air Zoom
                  </p>
                </div>
                <div>
                  <p className="text-[#707072] text-[13px]">Outsole</p>
                  <p className="font-medium mt-[2px]">
                    Multi-surface sticky &amp; high-abrasion rubber
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 2. FEATURES THAT PERFORM (3-COLUMN CARDS)                        */}
      {/* ================================================================ */}
      <section className="mt-[84px]">
        <h2
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[28px] sm:text-[32px] leading-[36px] tracking-[-0.015em] font-medium text-[#111111] mb-[28px]"
        >
          Features That Perform
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-[16px]">
          {FEATURES.map((feat) => (
            <div key={feat.id} className="flex flex-col">
              <div className="w-full aspect-[4/5] rounded-[8px] overflow-hidden bg-[#f5f5f5] mb-[20px]">
                <img
                  src={feat.image}
                  alt={feat.title}
                  loading="lazy"
                  className="w-full h-full object-cover object-center"
                />
              </div>

              <h3
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[20px] leading-[24px] font-medium text-[#111111] mb-[10px]"
              >
                {feat.title}
              </h3>

              <p
                style={{
                  fontFamily:
                    "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-normal text-[#707072] pr-[12px]"
              >
                {feat.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ================================================================ */}
      {/* 3. ATHLETE QUOTE SPLIT BANNER                                    */}
      {/* ================================================================ */}
      <section className="mt-[84px]">
        <div className="grid grid-cols-1 lg:grid-cols-2 bg-[#f5f5f5]">
          {/* Left Image */}
          <div className="w-full aspect-square overflow-hidden bg-[#eaeaea]">
            <img
              src="https://static.nike.com/a/images/w_960,c_limit/f8875205-153a-49a3-b9cf-908a4ecd1524/image.jpg"
              alt="Fin Dearsly - Hybrid athlete"
              loading="lazy"
              className="w-full h-full object-cover object-center"
            />
          </div>

          {/* Right Quote */}
          <div className="flex flex-col justify-center px-[32px] sm:px-[56px] lg:px-[64px] py-[48px]">
            <blockquote
              style={{
                fontFamily:
                  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
              }}
              className="text-[24px] sm:text-[32px] lg:text-[36px] leading-[1.2] tracking-[-0.015em] font-medium text-[#111111] mb-[28px] max-w-[540px]"
            >
              &quot;I don&apos;t want to choose between stability, speed, grip
              or comfort. I need one shoe that gives me all of it&quot;.
            </blockquote>

            <div>
              <p
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-medium text-[#111111]"
              >
                Fin Dearsly
              </p>
              <p
                style={{
                  fontFamily:
                    "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                }}
                className="text-[16px] leading-[24px] font-normal text-[#707072] mt-[2px]"
              >
                Hybrid athlete
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* 4. COMPLETE THE LOOK (3 COLLAGE CARDS)                           */}
      {/* ================================================================ */}
      <section className="mt-[84px]">
        <h2
          style={{
            fontFamily:
              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
          }}
          className="text-[24px] leading-[28px] tracking-[-0.01em] font-medium text-[#111111] mb-[24px]"
        >
          Complete the look
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-[12px]">
          {LOOKS.map((look) => (
            <div
              key={look.id}
              onClick={() => setActiveLookModal(look)}
              className="group relative aspect-[1/1.13] bg-[#f2f2f2] rounded-[4px] overflow-hidden cursor-pointer select-none"
            >
              {/* Outfit Items */}
              {look.items.map((item) => (
                <React.Fragment key={item.id}>
                  <img
                    src={item.image}
                    alt={item.name}
                    loading="lazy"
                    className={`absolute object-contain pointer-events-none transition-transform duration-300 ${item.className}`}
                  />

                  {/* Hotspot circle (visible on card hover, matching Card 3 in screenshot) */}
                  <button
                    type="button"
                    aria-label={item.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`${path.detailProductPage}/${item.productId}`);
                    }}
                    style={{
                      top: item.hotspot.top,
                      left: item.hotspot.left,
                    }}
                    className="absolute z-40 w-[22px] h-[22px] rounded-full bg-white border-[5px] border-[#8d8d90]/85 shadow-sm opacity-0 group-hover:opacity-100 hover:scale-125 hover:border-[#111111] transition-all duration-200 cursor-pointer"
                    title={`${item.name} — ${item.price}`}
                  />
                </React.Fragment>
              ))}

              {/* Bottom-right Shoe Pair */}
              <img
                src={SHOE_THUMB}
                alt="Nike Hybrid RN"
                loading="lazy"
                className={`absolute object-contain pointer-events-none ${look.shoeClassName}`}
              />

              {/* Bottom-left Eye Icon -> expands to "View entire look" on hover */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveLookModal(look);
                }}
                className="absolute bottom-[20px] left-[20px] z-40 h-[36px] min-w-[36px] px-[9px] group-hover:px-[14px] rounded-full bg-white hover:bg-[#f9f9f9] flex items-center justify-center gap-0 group-hover:gap-[8px] shadow-[0_2px_8px_rgba(0,0,0,0.06)] transition-all duration-200 cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="18px"
                  height="18px"
                  fill="none"
                  className="text-[#111111] shrink-0"
                >
                  <path
                    stroke="currentColor"
                    strokeWidth="1.5"
                    d="M1.75 12S5.5 5.75 12 5.75 22.25 12 22.25 12 18.5 18.25 12 18.25 1.75 12 1.75 12z"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="2.75"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
                <span
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-[140px] text-[12px] leading-[16px] font-medium text-[#111111] transition-all duration-200"
                >
                  View entire look
                </span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* ================================================================ */}
      {/* QUICK-VIEW MODAL FOR "VIEW ENTIRE LOOK"                          */}
      {/* ================================================================ */}
      {activeLookModal && (
        <div
          onClick={() => setActiveLookModal(null)}
          className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[20px] max-w-[640px] w-full p-[28px] sm:p-[36px] relative shadow-2xl"
          >
            <div className="flex items-center justify-between mb-[24px]">
              <h3
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="text-[22px] leading-[28px] font-medium text-[#111111]"
              >
                Complete the look
              </h3>
              <button
                type="button"
                onClick={() => setActiveLookModal(null)}
                className="w-[36px] h-[36px] rounded-full bg-[#e5e5e5] hover:bg-[#d5d5d5] flex items-center justify-center text-[#111111] cursor-pointer transition-colors"
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                  <path
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    d="M6 6l12 12M18 6L6 18"
                  />
                </svg>
              </button>
            </div>

            <div className="divide-y divide-[#e5e5e5]">
              {activeLookModal.items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    setActiveLookModal(null);
                    navigate(`${path.detailProductPage}/${item.productId}`);
                  }}
                  className="py-[14px] flex items-center justify-between gap-4 hover:bg-[#f9f9f9] px-2 rounded-lg cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-[68px] h-[68px] bg-[#f5f5f5] rounded-[8px] p-2 flex items-center justify-center shrink-0">
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div>
                      <p
                        style={{
                          fontFamily:
                            "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                        }}
                        className="text-[16px] leading-[22px] font-medium text-[#111111]"
                      >
                        {item.name}
                      </p>
                      <p
                        style={{
                          fontFamily:
                            "HerticalNor, 'Helvetica Now Text', Helvetica, Arial, sans-serif",
                        }}
                        className="text-[14px] leading-[20px] text-[#707072] mt-[2px]"
                      >
                        {item.price}
                      </p>
                    </div>
                  </div>

                  <span
                    style={{
                      fontFamily:
                        "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                    }}
                    className="px-[16px] py-[8px] rounded-full bg-[#111111] text-white text-[13px] font-medium shrink-0"
                  >
                    View Product
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DetailProduct;
