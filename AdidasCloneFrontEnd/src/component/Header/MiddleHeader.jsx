import React, { useState, useMemo, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCategories } from "../../api/categoriesApi";
import { Spin, Menu, Drawer, message } from "antd";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { path } from "../../common/path/path";
import { useCartStore } from "../../store/cartStore";
import { searchProduct } from "../../api/productApi";
import { useSearchStore } from "../../store/useSearchStore";
import { useAiChatStore } from "../../store/useAiChatStore";
import useUserStore from "../../store/userStore";
import { getStorage } from "../../utils/storages/getStorage";
import { removeStorage } from "../../utils/storages/removeStorage";
import AddedToBagModal from "../Cart/AddedToBagModal";
import { NikeSparkleSearchIcon } from "./NikeAiIcons";
import NikeSearchOverlay from "./NikeSearchOverlay";
import NikeAiAssistant from "./NikeAiAssistant";

const MiddleHeader = () => {
  const { getCount, clearCart } = useCartStore();
  const { user, clearUser } = useUserStore();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeNavKey, setActiveNavKey] = useState(null);
  const closeTimerRef = useRef(null);

  const navigate = useNavigate();
  const location = useLocation();
  const [token, setToken] = useState(() => getStorage("access_token"));
  const { setResults } = useSearchStore();

  useEffect(() => {
    setToken(getStorage("access_token"));
  }, [location.pathname]);

  useEffect(() => {
    const handleAuthChange = () => setToken(getStorage("access_token"));
    window.addEventListener("auth-change", handleAuthChange);
    window.addEventListener("storage", handleAuthChange);
    return () => {
      window.removeEventListener("auth-change", handleAuthChange);
      window.removeEventListener("storage", handleAuthChange);
    };
  }, []);

  const openNavMenu = (key) => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setActiveNavKey(key);
  };

  const scheduleCloseNavMenu = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setActiveNavKey(null);
    }, 110);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  // =============== CATEGORY MENU ===============
  const { data: rawCategories } = useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  const categoryList = useMemo(() => {
    if (Array.isArray(rawCategories)) return rawCategories;
    if (Array.isArray(rawCategories?.data)) return rawCategories.data;
    if (Array.isArray(rawCategories?.items)) return rawCategories.items;
    return [];
  }, [rawCategories]);

  const findCatId = (keyword, fallbackId = 1) => {
    if (!categoryList.length) return fallbackId;
    const match = categoryList.find(
      (c) =>
        c.slug?.toLowerCase().includes(keyword.toLowerCase()) ||
        c.name?.toLowerCase().includes(keyword.toLowerCase())
    );
    return match ? match.id : fallbackId;
  };

  const navItems = [
    { label: "New & Featured", key: "featured" },
    { label: "Men", key: "men" },
    { label: "Women", key: "women" },
    { label: "Kids", key: "kids" },
    { label: "Sale", key: "sale" },
  ];

  const handleNavigateCategory = (catId) => {
    setActiveNavKey(null);
    if (catId) {
      navigate(`${path.listProductPage}?category=${catId}`);
    } else {
      navigate(path.listProductPage);
    }
  };

  const getNavContent = (key) => {
    switch (key) {
      case "men":
        return {
          sections: [
            {
              heading: "Featured",
              items: [
                { label: "New Arrivals", catId: findCatId("quan-ao-nam", 6) },
                { label: "Bestsellers", catId: findCatId("giay", 1) },
                { label: "Shop All Sale", catId: findCatId("giay", 1) },
                { label: "Jordan", catId: findCatId("jordan", 10) },
                { label: "Air Max Collection", catId: findCatId("air-max", 11) },
                { label: "Travel Essentials", catId: findCatId("phu-kien", 8) },
              ],
            },
            {
              heading: "Shoes",
              items: [
                { label: "All Shoes", catId: findCatId("giay", 1) },
                { label: "Lifestyle", catId: findCatId("lifestyle", 5) },
                { label: "Jordan", catId: findCatId("jordan", 10) },
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Basketball", catId: findCatId("bong-ro", 4) },
                { label: "Football", catId: findCatId("giay", 1) },
                { label: "Gym and Training", catId: findCatId("giay", 1) },
                { label: "Sandals and Slides", catId: findCatId("giay", 1) },
              ],
            },
            {
              heading: "Clothing",
              items: [
                { label: "All Clothing", catId: findCatId("quan-ao-nam", 6) },
                { label: "Tops and T-Shirts", catId: findCatId("ao", 2) },
                { label: "Hoodies and Sweatshirts", catId: findCatId("quan-ao-nam", 6) },
                { label: "Jackets and Gilets", catId: findCatId("quan-ao-nam", 6) },
                { label: "Pants and Leggings", catId: findCatId("quan-ao-nam", 6) },
                { label: "Shorts", catId: findCatId("quan-ao-nam", 6) },
                { label: "Tracksuits", catId: findCatId("quan-ao-nam", 6) },
              ],
            },
            {
              heading: "Shop By Sport",
              items: [
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Basketball", catId: findCatId("bong-ro", 4) },
                { label: "Football", catId: findCatId("giay", 1) },
                { label: "Golf", catId: findCatId("ao", 2) },
                { label: "Tennis", catId: findCatId("lifestyle", 5) },
                { label: "Gym and Training", catId: findCatId("quan-ao-nam", 6) },
                { label: "Accessories and Equipment", catId: findCatId("phu-kien", 8) },
                { label: "ACG", catId: findCatId("quan-ao-nam", 6), highlight: true },
              ],
            },
          ],
        };

      case "women":
        return {
          sections: [
            {
              heading: "Featured",
              items: [
                { label: "New Arrivals", catId: findCatId("quan-ao-nu", 7) },
                { label: "Bestsellers", catId: findCatId("giay", 1) },
                { label: "Colour of the Season", catId: findCatId("lifestyle", 5) },
                { label: "24.7 Collection", catId: findCatId("quan-ao-nu", 7) },
                { label: "Air Max", catId: findCatId("air-max", 11) },
                { label: "Shop All Sale", catId: findCatId("quan-ao-nu", 7) },
              ],
            },
            {
              heading: "Shoes",
              items: [
                { label: "All Shoes", catId: findCatId("giay", 1) },
                { label: "Lifestyle", catId: findCatId("lifestyle", 5) },
                { label: "Jordan", catId: findCatId("jordan", 10) },
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Gym and Training", catId: findCatId("giay", 1) },
                { label: "Sandals and Slides", catId: findCatId("giay", 1) },
              ],
            },
            {
              heading: "Clothing",
              items: [
                { label: "All Clothing", catId: findCatId("quan-ao-nu", 7) },
                { label: "Performance Essentials", catId: findCatId("quan-ao-nu", 7) },
                { label: "Tops and T-Shirts", catId: findCatId("ao", 2) },
                { label: "Sports Bras", catId: findCatId("quan-ao-nu", 7) },
                { label: "Pants and Leggings", catId: findCatId("quan-ao-nu", 7) },
                { label: "Shorts", catId: findCatId("quan-ao-nu", 7) },
                { label: "Hoodies and Sweatshirts", catId: findCatId("quan-ao-nu", 7) },
              ],
            },
            {
              heading: "Shop By Sport",
              items: [
                { label: "Yoga", catId: findCatId("quan-ao-nu", 7) },
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Gym and Training", catId: findCatId("quan-ao-nu", 7) },
                { label: "Basketball", catId: findCatId("bong-ro", 4) },
                { label: "Tennis", catId: findCatId("lifestyle", 5) },
                { label: "Golf", catId: findCatId("ao", 2) },
                { label: "Bags and Backpacks", catId: findCatId("phu-kien", 8) },
              ],
            },
          ],
        };

      case "kids":
        return {
          sections: [
            {
              heading: "Featured",
              items: [
                { label: "New Arrivals", catId: findCatId("tre-em", 9) },
                { label: "Bestsellers", catId: findCatId("tre-em", 9) },
                { label: "Back to School", catId: findCatId("phu-kien", 8) },
                { label: "Teen Essentials", catId: findCatId("tre-em", 9) },
                { label: "Shop All Sale", catId: findCatId("tre-em", 9) },
              ],
            },
            {
              heading: "Kids Shoes",
              items: [
                { label: "All Shoes", catId: findCatId("tre-em", 9) },
                { label: "Older Kids (7 - 14 years)", catId: findCatId("tre-em", 9) },
                { label: "Younger Kids (4 - 7 years)", catId: findCatId("tre-em", 9) },
                { label: "Baby and Toddler (0 - 4 years)", catId: findCatId("tre-em", 9) },
                { label: "Lifestyle", catId: findCatId("lifestyle", 5) },
                { label: "Jordan", catId: findCatId("jordan", 10) },
                { label: "Running", catId: findCatId("chay-bo", 3) },
              ],
            },
            {
              heading: "Kids Clothing",
              items: [
                { label: "All Clothing", catId: findCatId("tre-em", 9) },
                { label: "Tops and T-Shirts", catId: findCatId("ao", 2) },
                { label: "Hoodies and Sweatshirts", catId: findCatId("tre-em", 9) },
                { label: "Tracksuits", catId: findCatId("tre-em", 9) },
                { label: "Shorts", catId: findCatId("tre-em", 9) },
                { label: "Pants and Leggings", catId: findCatId("tre-em", 9) },
              ],
            },
            {
              heading: "Shop By Sport",
              items: [
                { label: "Football", catId: findCatId("tre-em", 9) },
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Basketball", catId: findCatId("bong-ro", 4) },
                { label: "Gym and Training", catId: findCatId("tre-em", 9) },
                { label: "Bags and Backpacks", catId: findCatId("phu-kien", 8) },
                { label: "Hats and Headwear", catId: findCatId("phu-kien", 8) },
              ],
            },
          ],
        };

      case "sale":
        return {
          sections: [
            {
              heading: "Sale & Offers",
              items: [
                { label: "Shop All Sale", catId: findCatId("giay", 1) },
                { label: "Bestsellers", catId: findCatId("lifestyle", 5) },
                { label: "Last Chance", catId: findCatId("chay-bo", 3) },
                { label: "Member Exclusives", catId: findCatId("jordan", 10) },
              ],
            },
            {
              heading: "Men's Sale",
              items: [
                { label: "Shoes", catId: findCatId("giay", 1) },
                { label: "Clothing", catId: findCatId("quan-ao-nam", 6) },
                { label: "Accessories and Equipment", catId: findCatId("phu-kien", 8) },
              ],
            },
            {
              heading: "Women's Sale",
              items: [
                { label: "Shoes", catId: findCatId("giay", 1) },
                { label: "Clothing", catId: findCatId("quan-ao-nu", 7) },
                { label: "Accessories and Equipment", catId: findCatId("phu-kien", 8) },
              ],
            },
            {
              heading: "Kids' Sale",
              items: [
                { label: "Shoes", catId: findCatId("tre-em", 9) },
                { label: "Clothing", catId: findCatId("tre-em", 9) },
                { label: "Accessories and Equipment", catId: findCatId("phu-kien", 8) },
              ],
            },
          ],
        };

      case "featured":
      default:
        return {
          sections: [
            {
              heading: "Featured",
              items: [
                { label: "Upcoming Drops", catId: findCatId("giay", 1) },
                { label: "New Arrivals", catId: findCatId("lifestyle", 5) },
                { label: "Bestsellers", catId: findCatId("giay", 1) },
                { label: "SNKRS Launch Calendar", catId: findCatId("jordan", 10) },
                { label: "Customise with Nike By You", catId: findCatId("lifestyle", 5) },
                { label: "Jordan", catId: findCatId("jordan", 10) },
                { label: "Kobe Bryant", catId: findCatId("bong-ro", 4) },
                { label: "LeBron James", catId: findCatId("bong-ro", 4) },
              ],
            },
            {
              heading: "Trending",
              items: [
                { label: "Travel Essentials", catId: findCatId("phu-kien", 8) },
                { label: "Sun-Ready Performance", catId: findCatId("ao", 2) },
                { label: "Just Do the Work", catId: findCatId("quan-ao-nam", 6) },
                { label: "More Colours, More Running", catId: findCatId("chay-bo", 3) },
                { label: "What's Trending", catId: findCatId("lifestyle", 5) },
                { label: "24.7 Collection", catId: findCatId("quan-ao-nu", 7) },
                { label: "Colours of the Season", catId: findCatId("lifestyle", 5) },
                { label: "Retro Running", catId: findCatId("chay-bo", 3) },
                { label: "Running Shoe Finder", catId: findCatId("chay-bo", 3) },
                { label: "Nike Mind", catId: findCatId("lifestyle", 5) },
              ],
            },
            {
              heading: "Shop Icons",
              items: [
                { label: "Lifestyle", catId: findCatId("lifestyle", 5) },
                { label: "Air Force 1", catId: findCatId("lifestyle", 5) },
                { label: "Air Jordan 1", catId: findCatId("jordan", 10) },
                { label: "Air Max", catId: findCatId("air-max", 11) },
                { label: "Dunk", catId: findCatId("lifestyle", 5) },
                { label: "Cortez", catId: findCatId("lifestyle", 5) },
                { label: "Blazer", catId: findCatId("lifestyle", 5) },
                { label: "Pegasus", catId: findCatId("chay-bo", 3) },
                { label: "Vomero", catId: findCatId("chay-bo", 3) },
              ],
            },
            {
              heading: "Shop By Sport",
              items: [
                { label: "Running", catId: findCatId("chay-bo", 3) },
                { label: "Basketball", catId: findCatId("bong-ro", 4) },
                { label: "Football", catId: findCatId("giay", 1) },
                { label: "Golf", catId: findCatId("ao", 2) },
                { label: "Tennis & Pickleball", catId: findCatId("lifestyle", 5) },
                { label: "Gym & Training", catId: findCatId("quan-ao-nam", 6) },
                { label: "Yoga", catId: findCatId("quan-ao-nu", 7) },
                { label: "Skateboarding", catId: findCatId("lifestyle", 5) },
                { label: "Trail Running", catId: findCatId("chay-bo", 3) },
                { label: "ACG", catId: findCatId("quan-ao-nam", 6), highlight: true },
              ],
            },
          ],
        };
    }
  };

  // =============== SEARCH + NIKEAI FEATURE ===============
  const [query, setQuery] = useState("");
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(false);
  const {
    isOpen: nikeAiOpen,
    prefillPrompt: nikeAiInitialPrompt,
    openPanel: openNikeAiPanel,
    closePanel: closeNikeAiPanel,
  } = useAiChatStore();

  const { data: searchRes, isFetching } = useQuery({
    queryKey: ["search", query],
    queryFn: () => searchProduct(query),
    enabled: query.trim().length > 1,
  });

  const searchData = useMemo(() => {
    const raw = searchRes?.data?.data ?? searchRes?.data?.items ?? searchRes?.data;
    return Array.isArray(raw) ? raw : [];
  }, [searchRes]);

  const handleOpenSearchOverlay = () => {
    setActiveNavKey(null);
    setSearchOverlayOpen(true);
  };

  const handleCloseSearchOverlay = () => {
    setSearchOverlayOpen(false);
  };

  const handleOpenNikeAi = (prefillPrompt = "") => {
    setSearchOverlayOpen(false);
    setActiveNavKey(null);
    openNikeAiPanel(prefillPrompt);
  };

  const handleSubmitSearch = (searchText) => {
    const term = (searchText ?? query).trim();
    if (!term) return;
    setResults(searchData, term);
    setSearchOverlayOpen(false);
    navigate(path.listProductPage);
  };

  const activeConfig = activeNavKey ? getNavContent(activeNavKey) : null;

  // =============== RENDER HEADER ===============
  return (
    <div
      className="sticky top-0 z-50 bg-white w-full"
      onMouseLeave={scheduleCloseNavMenu}
    >
      {/* Main Bar */}
      <div className="px-[24px] md:px-[48px] max-w-[1920px] mx-auto grid grid-cols-12 grid-rows-[60px] items-center h-[60px] bg-white relative z-50">
        {/* Logo */}
        <div className="col-span-2 md:col-span-3 h-[60px] flex items-center">
          <Link to={path.homePage} className="flex items-center h-full">
            <svg
              aria-hidden="true"
              className="swoosh-svg block"
              focusable="false"
              viewBox="0 0 24 24"
              role="img"
              width="64px"
              height="60px"
              fill="none"
            >
              <path
                fill="currentColor"
                fillRule="evenodd"
                d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                clipRule="evenodd"
              />
            </svg>
          </Link>
        </div>

        {/* Navigation */}
        <div className="hidden md:flex md:col-span-6 h-[60px] items-center justify-center">
          <nav className="h-full flex items-center justify-center">
            <ul
              style={{
                fontFamily:
                  "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
              }}
              className="m-0 p-0 list-none hidden md:flex items-center gap-[28px] text-[#111111] text-[16px] leading-[24px] font-medium h-full"
            >
              {navItems.map((item) => {
                const isActive = activeNavKey === item.key;
                return (
                  <li
                    key={item.key}
                    onMouseEnter={() => openNavMenu(item.key)}
                    className="h-full flex items-center m-0 p-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.key === "men")
                          handleNavigateCategory(findCatId("quan-ao-nam", 6));
                        else if (item.key === "women")
                          handleNavigateCategory(findCatId("quan-ao-nu", 7));
                        else if (item.key === "kids")
                          handleNavigateCategory(findCatId("tre-em", 9));
                        else handleNavigateCategory(null);
                      }}
                      className={`cursor-pointer py-[4px] border-t-2 border-t-transparent border-b-2 transition-colors duration-150 flex items-center ${
                        isActive
                          ? "border-b-[#111111] text-[#111111]"
                          : "border-b-transparent text-[#111111] hover:border-b-[#111111]"
                      }`}
                    >
                      {item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        {/* MOBILE SEARCH + BAG + HAMBURGER */}
        <div className="md:hidden col-span-10 flex justify-end items-center gap-2 pr-2">
          {/* Mobile Search Trigger */}
          <button
            type="button"
            onClick={handleOpenSearchOverlay}
            className="p-2 hover:bg-[#f5f5f5] rounded-full transition-colors flex items-center justify-center text-[#111111]"
            aria-label="Open search"
          >
            <NikeSparkleSearchIcon size={22} className="text-[#111111]" />
          </button>

          {/* Mobile Cart */}
          <Link
            to={path.cartItems}
            className="relative p-2 hover:bg-[#f5f5f5] rounded-full transition-colors flex items-center justify-center text-[#111111]"
            aria-label="Bag"
          >
            <div className="relative w-[24px] h-[24px] flex items-center justify-center">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  stroke="currentColor"
                  strokeWidth="1.5"
                  d="M8.25 8.25V6a2.25 2.25 0 012.25-2.25h3a2.25 2.25 0 110 4.5H3.75v8.25a3.75 3.75 0 003.75 3.75h9a3.75 3.75 0 003.75-3.75V8.25H17.5"
                />
              </svg>
              {getCount() !== 0 && (
                <span
                  style={{
                    fontFamily:
                      "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                  }}
                  className="absolute inset-0 flex items-center justify-center pt-[5px] text-[10px] leading-none font-medium text-[#111111] pointer-events-none"
                >
                  {getCount()}
                </span>
              )}
            </div>
          </Link>

          <button
            onClick={() => setDrawerOpen(true)}
            className="p-1 hover:bg-[#f5f5f5] rounded-full transition text-[#111111]"
            aria-label="Open menu"
          >
            <svg width="26" height="26" viewBox="0 0 24 24">
              <path
                stroke="currentColor"
                strokeWidth="2"
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
        </div>

        {/* Search + Icons */}
        <div className="col-span-3 h-[60px] hidden md:flex justify-end items-center gap-3">
          <div className="flex items-center gap-3 h-full">
            {/* Nike Sparkle Search Pill (click opens full-width Search Overlay) */}
            <div
              onClick={handleOpenSearchOverlay}
              className="w-[180px] h-[36px] rounded-full bg-[#F5F5F5] hover:bg-[#E5E5E5] px-[10px] flex items-center gap-[8px] transition-colors cursor-text"
            >
              <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center text-[#111111]">
                {isFetching ? (
                  <Spin size="small" />
                ) : (
                  <NikeSparkleSearchIcon size={22} className="text-[#111111]" />
                )}
              </span>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (query.trim()) {
                      handleSubmitSearch(query);
                    } else {
                      handleOpenSearchOverlay();
                    }
                  }
                }}
                placeholder="Search"
                aria-label="Search"
                style={{
                  fontFamily:
                    "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                }}
                className="w-full bg-transparent text-[15px] leading-[20px] text-[#111111] placeholder:text-[#707072] outline-none cursor-text"
              />
            </div>

            {/* Wishlist */}
            <Link
              to={path.wishlist}
              className="p-2 hover:bg-[#f5f5f5] rounded-full transition-colors"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  stroke="currentColor"
                  strokeWidth="1.5"
                  d="M16.794 3.75c1.324 0 2.568.516 3.504 1.451a4.96 4.96 0 010 7.008L12 20.508l-8.299-8.299a4.96 4.96 0 010-7.007A4.923 4.923 0 017.205 3.75c1.324 0 2.568.516 3.504 1.451l.76.76.531.531.53-.531.76-.76a4.926 4.926 0 013.504-1.451"
                />
              </svg>
            </Link>

            {/* Cart */}
            <Link
              to={path.cartItems}
              className="relative p-2 hover:bg-[#f5f5f5] rounded-full transition-colors flex items-center justify-center"
            >
              <div className="relative w-[24px] h-[24px] flex items-center justify-center">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path
                    stroke="currentColor"
                    strokeWidth="1.5"
                    d="M8.25 8.25V6a2.25 2.25 0 012.25-2.25h3a2.25 2.25 0 110 4.5H3.75v8.25a3.75 3.75 0 003.75 3.75h9a3.75 3.75 0 003.75-3.75V8.25H17.5"
                  />
                </svg>
                {getCount() !== 0 && (
                  <span
                    style={{
                      fontFamily:
                        "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                    }}
                    className="absolute inset-0 flex items-center justify-center pt-[5px] text-[10px] leading-none font-medium text-[#111111] pointer-events-none"
                  >
                    {getCount()}
                  </span>
                )}
              </div>
            </Link>
          </div>
        </div>
      </div>

      {/* =============== FULL-WIDTH NIKE SLIDE-DOWN MEGA MENU =============== */}
      <div
        onMouseEnter={() => {
          if (activeNavKey) openNavMenu(activeNavKey);
        }}
        className={`hidden md:grid absolute left-0 right-0 top-full w-full bg-white z-50 transition-[grid-template-rows,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          activeNavKey
            ? "grid-rows-[1fr] shadow-[0_14px_28px_rgba(0,0,0,0.08)]"
            : "grid-rows-[0fr] pointer-events-none"
        }`}
      >
        <div className="overflow-hidden">
          {activeConfig && (
            <div
              key={activeNavKey}
              className="max-w-[900px] mx-auto pt-[38px] pb-[54px] px-[24px] grid grid-cols-4 gap-x-[56px]"
            >
              {activeConfig.sections.map((sec, colIdx) => (
                <div key={sec.heading} className="flex flex-col">
                  {/* Column Heading */}
                  <h4
                    style={{
                      fontFamily:
                        "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                      animationDelay: `${110 + colIdx * 45}ms`,
                    }}
                    className="nike-nav-item-animate text-[14px] leading-[20px] font-medium text-[#111111] mb-[16px]"
                  >
                    {sec.heading}
                  </h4>

                  {/* Column Links */}
                  <ul className="flex flex-col space-y-[10px]">
                    {sec.items.map((item, itemIdx) => (
                      <li
                        key={item.label}
                        style={{
                          animationDelay: `${140 + colIdx * 45 + itemIdx * 18}ms`,
                        }}
                        className="nike-nav-item-animate"
                      >
                        <button
                          type="button"
                          onClick={() => handleNavigateCategory(item.catId)}
                          style={{
                            fontFamily:
                              "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
                          }}
                          className={`text-left text-[12px] leading-[18px] font-medium transition-colors duration-150 cursor-pointer block ${
                            item.highlight
                              ? "text-[#ff5000] hover:text-[#d44000]"
                              : "text-[#707072] hover:text-[#111111]"
                          }`}
                        >
                          {item.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* =============== DARKENED PAGE BACKDROP OVERLAY =============== */}
      <div
        onMouseEnter={scheduleCloseNavMenu}
        onClick={() => setActiveNavKey(null)}
        className={`hidden md:block fixed inset-x-0 top-[96px] bottom-0 bg-black/35 backdrop-blur-[1.5px] z-40 transition-opacity duration-300 ${
          activeNavKey
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
      />

      {/* === MOBILE DRAWER MENU === */}
      <Drawer
        title="Menu"
        placement="left"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={300}
      >
        <Menu mode="inline">
          {navItems.map((item) => {
            const config = getNavContent(item.key);
            return (
              <Menu.SubMenu key={item.key} title={item.label}>
                {config.sections.map((sec, secIdx) => (
                  <Menu.ItemGroup key={secIdx} title={sec.heading}>
                    {sec.items.map((subItem, subIdx) => (
                      <Menu.Item
                        key={`${secIdx}-${subIdx}`}
                        onClick={() => {
                          handleNavigateCategory(subItem.catId);
                          setDrawerOpen(false);
                        }}
                      >
                        {subItem.label}
                      </Menu.Item>
                    ))}
                  </Menu.ItemGroup>
                ))}
              </Menu.SubMenu>
            );
          })}

          <Menu.Divider />
          <Menu.Item
            onClick={() => {
              navigate(path.wishlist);
              setDrawerOpen(false);
            }}
          >
            Wishlist
          </Menu.Item>
          <Menu.Item
            onClick={() => {
              navigate(path.cartItems);
              setDrawerOpen(false);
            }}
          >
            Giỏ hàng ({getCount()})
          </Menu.Item>
          {!token && (
            <Menu.Item
              onClick={() => {
                navigate(path.ordertracking);
                setDrawerOpen(false);
              }}
            >
              Track Order
            </Menu.Item>
          )}
          {!token ? (
            <>
              <Menu.Item
                onClick={() => {
                  navigate(path.signUpPage);
                  setDrawerOpen(false);
                }}
              >
                Join Us
              </Menu.Item>
              <Menu.Item
                onClick={() => {
                  navigate(path.signInPage);
                  setDrawerOpen(false);
                }}
              >
                Sign In
              </Menu.Item>
            </>
          ) : (
            <>
              <Menu.Item
                onClick={() => {
                  navigate("/profile");
                  setDrawerOpen(false);
                }}
              >
                Profile ({user?.name ? user.name.split(" ")[0] : "Member"})
              </Menu.Item>
              <Menu.Item
                onClick={() => {
                  navigate(path.orderhistory);
                  setDrawerOpen(false);
                }}
              >
                Order History
              </Menu.Item>
              <Menu.Item
                onClick={() => {
                  navigate(path.address);
                  setDrawerOpen(false);
                }}
              >
                Address Management
              </Menu.Item>
              <Menu.Item
                className="!text-red-500 font-medium"
                onClick={() => {
                  removeStorage("access_token");
                  removeStorage("cart_storage");
                  removeStorage("user-store");
                  clearCart();
                  clearUser();
                  setToken(null);
                  window.dispatchEvent(new Event("auth-change"));
                  message.success("Logged out successfully!");
                  setDrawerOpen(false);
                  navigate(path.homePage);
                }}
              >
                Log Out
              </Menu.Item>
            </>
          )}
        </Menu>
      </Drawer>

      {/* Full-Width Nike Search Overlay Popup */}
      <NikeSearchOverlay
        open={searchOverlayOpen}
        query={query}
        onQueryChange={setQuery}
        searchData={searchData}
        isFetching={isFetching}
        onClose={handleCloseSearchOverlay}
        onSubmitSearch={handleSubmitSearch}
        onOpenNikeAi={handleOpenNikeAi}
      />

      {/* Floating Bottom-Right NikeAI Assistant Panel */}
      <NikeAiAssistant
        open={nikeAiOpen}
        initialPrompt={nikeAiInitialPrompt}
        onClose={closeNikeAiPanel}
      />

      {/* Added to Bag Flyout Modal + Dark Backdrop */}
      <AddedToBagModal />
    </div>
  );
};

export default MiddleHeader;
