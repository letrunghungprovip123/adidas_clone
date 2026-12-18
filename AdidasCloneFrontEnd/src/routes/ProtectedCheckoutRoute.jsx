// src/routes/ProtectedCheckoutRoute.jsx
import React, { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { message } from "antd";
import { useCartStore } from "../store/cartStore";
import { path } from "../common/path/path";
import {
  loadPendingCheckout,
  isPendingCheckoutExpired,
  clearPendingCheckout,
} from "../utils/checkoutSession";

const ProtectedCheckoutRoute = ({ children }) => {
  const { items } = useCartStore();
  const hasCartItems = Array.isArray(items) && items.length > 0;

  const pending = loadPendingCheckout();
  const hasActivePending = Boolean(pending && !isPendingCheckoutExpired(pending));
  const hadExpiredPending = Boolean(pending && isPendingCheckoutExpired(pending));

  useEffect(() => {
    if (!hasCartItems && hadExpiredPending) {
      clearPendingCheckout();
      message.warning(
        "Phiên giữ hàng trước đã hết hạn sau 15 phút. Vui lòng kiểm tra lại giỏ hàng."
      );
    }
  }, [hasCartItems, hadExpiredPending]);

  if (!hasCartItems && !hasActivePending) {
    return (
      <Navigate
        to={hadExpiredPending ? path.cartItems : path.homePage}
        replace
      />
    );
  }

  return children;
};

export default ProtectedCheckoutRoute;
