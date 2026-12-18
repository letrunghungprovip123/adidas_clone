import React, { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Pagination, Spin, Empty, Checkbox, Radio, Slider } from "antd";
import CollapseProduct from "./CollapseProduct";
import CardProduct from "../Cards/CardProduct";
import data2 from "../../assets/dataJson/ListProductJson/RelatedStories.json";
import { getProductCategory } from "../../api/productApi";
import { useSearchStore } from "../../store/useSearchStore";

const BodyProduct = ({ sort, onSortChange }) => {
  const [searchParams] = useSearchParams();
  const { results: searchResults, query } = useSearchStore();
  const categoryId = searchParams.get("category");
  const [page, setPage] = useState(1);
  const pageSize = 12;

  const isSearchMode = !!searchResults?.length && !categoryId;

  const categories = [
    "Lifestyle",
    "Jordan",
    "Running",
    "Basketball",
    "Football",
    "Training & Gym",
    "Skateboarding",
    "Golf",
    "Tennis",
    "Athletics",
    "Walking",
  ];

  const [filters, setFilters] = useState({
    brand: [],
    gender: "",
    price: [0, 10000000],
    sizes: [],
    colors: [],
    materials: [],
  });

  useEffect(() => {
    setPage(1);
    setFilters((f) => (f.sizes.length ? { ...f, sizes: [] } : f));
  }, [categoryId]);

  // --- Fetch API (category fallback)
  const { data: rawData, isLoading, isError } = useQuery({
    queryKey: ["products-category", categoryId],
    queryFn: () => getProductCategory(categoryId, 1, 100),
    enabled: !isSearchMode, // gọi API nếu không ở chế độ search
  });

  const apiProducts = useMemo(() => {
    if (!rawData) return [];
    let list = [];
    if (Array.isArray(rawData)) list = rawData;
    else if (Array.isArray(rawData.data)) list = rawData.data;
    else if (Array.isArray(rawData.products)) list = rawData.products;
    else if (Array.isArray(rawData.items)) list = rawData.items;

    return list.map((p) => ({
      ...p,
      price: Number(p.price ?? p.base_price_vnd ?? 0),
      product_images: p.product_images || p.images || [],
      product_variants: p.product_variants || p.variants || [],
    }));
  }, [rawData]);

  // --- Ưu tiên searchResults nếu có
  const allProducts = isSearchMode ? searchResults : apiProducts;
  // --- Generate facets
  const facets = useMemo(() => {
    const brands = new Set();
    const genders = new Set();
    const sizes = new Set();
    const colors = new Set();
    const materials = new Set();

    allProducts.forEach((p) => {
      if (p.brand) brands.add(p.brand);
      if (p.gender) genders.add(p.gender);
      p.product_variants?.forEach((v) => {
        if (v.size) sizes.add(String(v.size));
        if (v.color) colors.add(v.color);
      });
      const attr = p.attributes || {};
      if (attr.color) colors.add(attr.color);
      if (attr.material) materials.add(attr.material);
      if (Array.isArray(attr.size)) {
        attr.size.forEach((s) => sizes.add(String(s).trim()));
      } else if (attr.size) {
        sizes.add(String(attr.size).trim());
      }
    });

    const APPAREL_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "ONE SIZE"];
    const shoeSizes = [];
    const apparelSizes = [];

    Array.from(sizes).forEach((s) => {
      const cleaned = String(s).trim();
      if (!cleaned) return;
      if (/^\d+(\.\d+)?$/.test(cleaned)) {
        shoeSizes.push(cleaned);
      } else {
        apparelSizes.push(cleaned);
      }
    });

    shoeSizes.sort((a, b) => Number(a) - Number(b));
    apparelSizes.sort((a, b) => {
      const idxA = APPAREL_ORDER.indexOf(a.toUpperCase());
      const idxB = APPAREL_ORDER.indexOf(b.toUpperCase());
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    return {
      brands: Array.from(brands),
      genders: Array.from(genders),
      shoeSizes,
      apparelSizes,
      sizes: [...shoeSizes, ...apparelSizes],
      colors: Array.from(colors),
      materials: Array.from(materials),
    };
  }, [allProducts]);

  // --- Filter logic
  const applyFilters = (items) =>
    items.filter((p) => {
      // --- Brand
      if (filters.brand.length && !filters.brand.includes(p.brand))
        return false;

      // --- Gender
      if (filters.gender && p.gender !== filters.gender) return false;

      // --- Price
      const price = Number(p.price ?? p.base_price_vnd ?? 0);
      if (price < filters.price[0] || price > filters.price[1]) return false;

      // --- Variants & Attributes info
      const variants = Array.isArray(p.product_variants)
        ? p.product_variants
        : Array.isArray(p.variants)
        ? p.variants
        : [];
      const attrSizes = Array.isArray(p.attributes?.size)
        ? p.attributes.size.map((s) => String(s).trim())
        : p.attributes?.size
        ? [String(p.attributes.size).trim()]
        : [];
      const sizeSet = new Set([
        ...variants.map((v) => String(v.size).trim()),
        ...attrSizes,
      ]);
      const colorSet = new Set(variants.map((v) => v.color));

      // --- Size filter (chỉ check nếu có chọn)
      if (
        filters.sizes.length > 0 &&
        filters.sizes.every((s) => !sizeSet.has(String(s)))
      ) {
        return false;
      }

      // --- Color filter
      if (filters.colors.length > 0) {
        const attrColor = p.attributes?.color || "";
        const hasVariantColor = filters.colors.some((c) => colorSet.has(c));
        const hasAttrColor = filters.colors.includes(attrColor);
        if (!hasVariantColor && !hasAttrColor) return false;
      }

      // --- Material
      if (filters.materials.length > 0) {
        const mat = p.attributes?.material;
        if (!mat || !filters.materials.includes(mat)) return false;
      }

      return true;
    });
  const applySort = (items) => {
    const sorted = [...items];
    switch (sort) {
      case "price_asc":
        return sorted.sort((a, b) => Number(a.price ?? a.base_price_vnd ?? 0) - Number(b.price ?? b.base_price_vnd ?? 0));
      case "price_desc":
        return sorted.sort((a, b) => Number(b.price ?? b.base_price_vnd ?? 0) - Number(a.price ?? a.base_price_vnd ?? 0));
      case "newest":
        return sorted.sort(
          (a, b) => new Date(b.created_at) - new Date(a.created_at)
        );
      case "name":
        return sorted.sort((a, b) => a.name.localeCompare(b.name));
      default:
        return sorted;
    }
  };

  const filteredSorted = useMemo(
    () => applySort(applyFilters(allProducts)),
    [allProducts, filters, sort]
  );

  const total = filteredSorted.length;
  const start = (page - 1) * pageSize;
  const products = filteredSorted.slice(start, start + pageSize);

  const handleChange = (key, value) => {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: value }));
  };

  const hasActiveFilters =
    filters.brand.length > 0 ||
    Boolean(filters.gender) ||
    filters.sizes.length > 0 ||
    filters.colors.length > 0 ||
    filters.materials.length > 0 ||
    filters.price[0] > 0 ||
    filters.price[1] < 10000000;

  const resetFilters = () => {
    setPage(1);
    setFilters({
      brand: [],
      gender: "",
      price: [0, 10000000],
      sizes: [],
      colors: [],
      materials: [],
    });
  };

  return (
    <div className="flex flex-col lg:flex-row">
      {/* SIDEBAR */}
      <div className="w-full lg:w-[260px] mb-6 lg:mb-0">
        <div className="lg:sticky lg:top-[51px]">
          <div className="overflow-visible lg:overflow-y-auto lg:max-h-[calc(100vh-30px)]">
            <div className="w-full lg:w-[240px] pb-[16px] px-4 lg:pl-[48px]">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="w-full mb-4 py-1.5 px-3 text-xs font-semibold text-black bg-gray-100 hover:bg-gray-200 rounded-full border border-gray-300 transition-colors flex items-center justify-center gap-1.5"
                >
                  <span>Xóa tất cả bộ lọc</span>
                  <span>✕</span>
                </button>
              )}
              <div className="pb-[20px] lg:pb-[40px] flex flex-wrap lg:block gap-3">
                {categories.map((item, index) => (
                  <a
                    key={index}
                    href="#"
                    className="ml-[4px] pb-[10px] pr-[17px] block text-[16px] hover:font-semibold"
                  >
                    {item}
                  </a>
                ))}
              </div>

              <CollapseProduct title="Brand">
                <Checkbox.Group
                  options={facets.brands}
                  value={filters.brand}
                  onChange={(vals) => handleChange("brand", vals)}
                  className="flex flex-col gap-2"
                />
              </CollapseProduct>

              <CollapseProduct title="Gender">
                <Radio.Group
                  onChange={(e) => handleChange("gender", e.target.value)}
                  value={filters.gender}
                  className="flex flex-col gap-2"
                >
                  <Radio value="">Tất cả (All)</Radio>
                  {facets.genders.map((g) => (
                    <Radio key={g} value={g}>
                      {g === "MEN" ? "Nam (Men)" : g === "WOMEN" ? "Nữ (Women)" : g}
                    </Radio>
                  ))}
                </Radio.Group>
              </CollapseProduct>

              <CollapseProduct title="Price Range">
                <Slider
                  range
                  step={100000}
                  min={0}
                  max={10000000}
                  value={filters.price}
                  tooltip={{ formatter: (v) => `${v.toLocaleString()}₫` }}
                  onChange={(vals) => handleChange("price", vals)}
                />
                <div className="text-sm font-medium text-gray-700 mt-1">
                  {filters.price[0].toLocaleString()}₫ -{" "}
                  {filters.price[1].toLocaleString()}₫
                </div>
              </CollapseProduct>

              {facets.sizes.length > 0 && (
                <CollapseProduct title="Size">
                  <Checkbox.Group
                    value={filters.sizes}
                    onChange={(vals) => handleChange("sizes", vals)}
                    className="w-full"
                  >
                    <div className="flex flex-col gap-3 w-full">
                      {facets.shoeSizes.length > 0 && (
                        <div>
                          {facets.apparelSizes.length > 0 && (
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                              Size Giày
                            </div>
                          )}
                          <div className="grid grid-cols-3 gap-y-2 gap-x-1">
                            {facets.shoeSizes.map((s) => (
                              <Checkbox key={s} value={s}>
                                {s}
                              </Checkbox>
                            ))}
                          </div>
                        </div>
                      )}
                      {facets.apparelSizes.length > 0 && (
                        <div>
                          {facets.shoeSizes.length > 0 && (
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
                              Quần áo / Phụ kiện
                            </div>
                          )}
                          <div className="flex flex-wrap gap-y-2 gap-x-3">
                            {facets.apparelSizes.map((s) => (
                              <Checkbox key={s} value={s}>
                                {s}
                              </Checkbox>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </Checkbox.Group>
                </CollapseProduct>
              )}

              <CollapseProduct title="Colour">
                <Checkbox.Group
                  options={facets.colors}
                  value={filters.colors}
                  onChange={(vals) => handleChange("colors", vals)}
                  className="flex flex-col gap-2"
                />
              </CollapseProduct>

              <CollapseProduct title="Material">
                <Checkbox.Group
                  options={facets.materials}
                  value={filters.materials}
                  onChange={(vals) => handleChange("materials", vals)}
                  className="flex flex-col gap-2"
                />
              </CollapseProduct>
            </div>
          </div>
        </div>
      </div>

      {/* MAIN CONTENT */}
      <div className="relative px-4 lg:pl-[40px] lg:pr-[48px] flex-1">
        {isLoading ? (
          <div className="flex justify-center items-center py-20">
            <Spin size="large" />
          </div>
        ) : isError ? (
          <div className="flex justify-center py-20 text-gray-500">
            <Empty description="Không thể tải dữ liệu sản phẩm" />
          </div>
        ) : products.length === 0 ? (
          <div className="flex justify-center py-20 text-gray-500">
            <Empty description="Không có sản phẩm phù hợp" />
          </div>
        ) : (
          <>
            <div className="grid sm:grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[25px] gap-y-[60px]">
              {products.map((product) => (
                <CardProduct key={product.id} product={product} />
              ))}
            </div>

            <div className="flex justify-center mt-[60px] mb-[100px]">
              <Pagination
                current={page}
                total={total}
                pageSize={pageSize}
                showSizeChanger={false}
                onChange={(p) => setPage(p)}
              />
            </div>

            <div className="mb-[80px] mt-[60px]">
              <div className="flex justify-between pr-[48px] mb-[12px]">
                <span className="text-[20px] leading-[1.2]">
                  Related Stories
                </span>
              </div>
              <ul className="overflow-x-auto flex list-none pb-[30px]">
                {data2.map((item, index) => (
                  <li
                    key={index}
                    className="flex-[0_0_80%] sm:flex-[0_0_50%] lg:flex-[0_0_calc(33%-18px)] mr-[12px]"
                  >
                    <a href="#" className="space-y-[8px]">
                      <img src={item.image} alt={item.title} />
                      <div className="text-[#707072] text-[15px]">
                        {item.content}
                      </div>
                      <div className="text-[16px] font-medium">
                        {item.title}
                      </div>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default BodyProduct;
