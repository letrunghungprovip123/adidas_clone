import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import BodyProduct from "../component/ListProductComponent/BodyProduct";

const ListProductPage = () => {
  const [sort, setSort] = useState("");
  const [searchParams] = useSearchParams();
  const categoryId = searchParams.get("category");

  const titleMap = {
    "1": "Tất Cả Giày Thể Thao (Shoes)",
    "2": "Áo Thể Thao (T-Shirts & Polos)",
    "3": "Giày Chạy Bộ (Running Shoes)",
    "4": "Giày Bóng Rổ (Basketball Shoes)",
    "5": "Sneaker Lifestyle & Originals",
    "6": "Bộ Sưu Tập Thời Trang Nam (Men)",
    "7": "Bộ Sưu Tập Thời Trang Nữ (Women)",
    "8": "Phụ Kiện Thể Thao (Accessories)",
    "9": "Bộ Sưu Tập Trẻ Em (Kids)",
    "10": "Bộ Sưu Tập Jordan (Iconic)",
    "11": "Bộ Sưu Tập Air Max",
  };

  const currentTitle = categoryId && titleMap[categoryId] ? titleMap[categoryId] : "Tất Cả Sản Phẩm Thể Thao";

  return (
    <>
      <div className="h-[15px]"></div>

      <div className="px-[48px] pb-[15px] pt-[8px] flex flex-wrap items-end">
        <h1 className="text-[24px] leading-[1.3] pb-[2px] font-bold flex-1">
          {currentTitle}
        </h1>
        <nav className="inline-flex">
          <button className="flex text-[16px] pr-[25px] items-center">
            {/* <span className="pr-[8px] opacity-85">Hide Filters</span> */}
            {/* <svg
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
                d="M21 8.25H10m-5.25 0H3"
              />
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M7.5 6a2.25 2.25 0 100 4.5A2.25 2.25 0 007.5 6z"
              />
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M3 15.75h10.75m5 0H21"
              />
              <path
                stroke="currentColor"
                strokeWidth="1.5"
                d="M16.5 13.5a2.25 2.25 0 100 4.5 2.25 2.25 0 000-4.5z"
              />
            </svg> */}
          </button>
          <div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="border border-[#E5E5E5] hover:border-black rounded-full px-4 py-2 text-sm font-medium bg-white text-[#111111] focus:outline-none transition-all cursor-pointer shadow-sm"
            >
              <option value="">Sắp xếp theo (Mặc định)</option>
              <option value="price_asc">Giá: Thấp đến Cao</option>
              <option value="price_desc">Giá: Cao đến Thấp</option>
              <option value="newest">Mới nhất</option>
              <option value="name">Tên (A → Z)</option>
            </select>
          </div>
        </nav>
      </div>

      <div className="h-[15px]"></div>

      <BodyProduct sort={sort} onSortChange={setSort} />
    </>
  );
};

export default ListProductPage;
