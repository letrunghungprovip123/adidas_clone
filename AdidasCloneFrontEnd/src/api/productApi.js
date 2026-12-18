import api from "./client";

export const getProductCategory = async (id, page = 1, limit = 50) => {
  const url = id
    ? `/products/category/${id}?page=${page}&limit=${limit}`
    : `/products?page=${page}&limit=${limit}`;
  const res = await api.get(url);

  return res.data;
};

export const getProductById = async (id) => {
  const res = await api.get(`/products/${id}`);
  return res.data;
};

export const searchProduct = async (data) =>
  await api.get(`/products/search?q=${encodeURIComponent(data ?? "")}`);

export const aiGenerator = async (data) =>
  await api.post("/products/ai-suggest", data);
