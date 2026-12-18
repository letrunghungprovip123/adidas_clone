import React, { useEffect } from "react";
import { useParams } from "react-router-dom";
import GridDetailFirst from "../component/DetailProductComponent/GridDetailFirst";
import GridDetailSecond from "../component/DetailProductComponent/GridDetailSecond";
import DetailProduct from "../component/DetailProductComponent/DetailProduct";
import { useQuery } from "@tanstack/react-query";
import { getProductById } from "../api/productApi";

const DetailProductPage = () => {
  const { id } = useParams();

  // Scroll to top when product ID changes
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [id]);

  // Lấy thông tin sản phẩm
  const { data: productData } = useQuery({
    queryKey: ["product", id],
    queryFn: () => getProductById(id),
    select: (res) => res.data,
  });

  return (
    <div className="max-w-[1920px] mx-auto px-[48px] grid grid-cols-12 relative">
      <GridDetailFirst />
      <DetailProduct />
      <GridDetailSecond
        categoryId={productData?.category_id}
        currentProductId={id}
      />
    </div>
  );
};

export default DetailProductPage;
