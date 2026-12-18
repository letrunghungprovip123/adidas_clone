import React from "react";
import Header from "../component/Header/Header";
import { Outlet, useLocation } from "react-router-dom";
import Footer from "../component/Footer/Footer";

const UserTemplate = () => {
  const location = useLocation();
  const isMinimalHeaderPage =
    location.pathname.startsWith("/cart-checkout") ||
    location.pathname.startsWith("/order-success");

  return (
    <>
      <div className="max-w-[2500px] mx-auto relative">
        {!isMinimalHeaderPage && <Header />}
        <main className="pb-[56px]">
          <Outlet />
        </main>
        <Footer />
      </div>
    </>
  );
};

export default UserTemplate;
