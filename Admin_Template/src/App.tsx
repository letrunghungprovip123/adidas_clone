import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import SignIn from "./pages/AuthPages/SignIn";
import NotFound from "./pages/OtherPage/NotFound";
import UserProfiles from "./pages/UserProfiles";
import AppLayout from "./layout/AppLayout";
import { ScrollToTop } from "./components/common/ScrollToTop";
import Home from "./pages/Dashboard/Home";
import UserPage from "./pages/UserPages/UserPages.tsx";
import ProductPages from "./pages/ProductPages/ProductPages.tsx";
import OrderPages from "./pages/OrderPages/OrderPages.tsx";
import DiscountPages from "./pages/DiscountPages/DiscountPages.tsx";
import ProductDetailPages from "./pages/ProductsDetailPages/ProductDetailPages.tsx";
import OrderDetailPages from "./pages/OrderDetailPages/OrderDetailPages.tsx";
import ReviewPages from "./pages/ReviewPages/ReviewPages.tsx";
import CategoryPages from "./pages/CategoryPages/CategoryPages.tsx";
import ReturnPages from "./pages/ReturnPages/ReturnPages.tsx";
import InventoryPages from "./pages/InventoryPages/InventoryPages.tsx";
import AdminRouteGuard from "./route/AdminRouteGuard.tsx";

export default function App() {
  return (
    <Router>
      <ScrollToTop />
      <Routes>
        {/* Protected Dashboard Layout */}
        <Route
          element={
            <AdminRouteGuard>
              <AppLayout />
            </AdminRouteGuard>
          }
        >
          <Route index path="/" element={<Home />} />
          <Route path="/orders" element={<OrderPages />} />
          <Route path="/orders/:id" element={<OrderDetailPages />} />
          <Route path="/returns" element={<ReturnPages />} />
          <Route path="/products" element={<ProductPages />} />
          <Route path="/products/:id" element={<ProductDetailPages />} />
          <Route path="/inventory" element={<InventoryPages />} />
          <Route path="/categories" element={<CategoryPages />} />
          <Route path="/users" element={<UserPage />} />
          <Route path="/discount" element={<DiscountPages />} />
          <Route path="/reviews" element={<ReviewPages />} />
          <Route path="/profile" element={<UserProfiles />} />
        </Route>

        {/* Authentication */}
        <Route path="/signin" element={<SignIn />} />

        {/* Fallback Route */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Router>
  );
}
