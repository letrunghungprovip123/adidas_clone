import React, { useState, useEffect } from "react";
import { Dropdown } from "../ui/dropdown/Dropdown";
import { Link } from "react-router";
import {
  UserOutlined,
  LogoutOutlined,
  ShoppingOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";

export default function UserDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");

  useEffect(() => {
    const name = localStorage.getItem("admin_name") || "Quản trị viên";
    const email = localStorage.getItem("admin_email") || "admin@nike.local";

    setAdminName(name);
    setAdminEmail(email);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("admin_token");
    localStorage.removeItem("admin_refresh_token");
    localStorage.removeItem("admin_name");
    localStorage.removeItem("admin_email");

    window.location.href = "/signin";
  };

  const toggleDropdown = () => setIsOpen(!isOpen);
  const closeDropdown = () => setIsOpen(false);

  // Avatar chữ cái đầu phong cách Nike
  const renderInitialAvatar = () => {
    const letter = adminName ? adminName.charAt(0).toUpperCase() : "A";
    return (
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-black text-white font-black text-sm shadow-sm">
        {letter}
      </div>
    );
  };

  return (
    <div className="relative">
      {/* TRIGGER BUTTON */}
      <button
        onClick={toggleDropdown}
        className="flex items-center text-gray-700 dropdown-toggle dark:text-gray-400 p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition"
      >
        <span className="mr-2 overflow-hidden rounded-full h-10 w-10">
          {renderInitialAvatar()}
        </span>

        <div className="hidden sm:block text-left mr-1">
          <span className="block text-xs font-black text-gray-900 dark:text-white leading-tight">
            {adminName}
          </span>
          <span className="block text-[10px] font-semibold text-gray-500 leading-tight">
            Super Admin
          </span>
        </div>

        <svg
          className={`stroke-gray-500 dark:stroke-gray-400 transition-transform duration-200 ml-1 ${
            isOpen ? "rotate-180" : ""
          }`}
          width="16"
          height="16"
          viewBox="0 0 18 20"
          fill="none"
        >
          <path
            d="M4.3125 8.65625L9 13.3437L13.6875 8.65625"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* DROPDOWN MENU */}
      <Dropdown
        isOpen={isOpen}
        onClose={closeDropdown}
        className="absolute right-0 mt-[14px] flex w-[260px] flex-col rounded-2xl border border-gray-200 bg-white p-3 shadow-xl dark:border-gray-800 dark:bg-gray-900"
      >
        {/* USER INFO HEADER */}
        <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800">
          <span className="block font-black text-gray-900 text-xs dark:text-white">
            {adminName}
          </span>
          <span className="mt-0.5 block text-[11px] font-mono text-gray-500 dark:text-gray-400 truncate">
            {adminEmail}
          </span>
          <span className="mt-1.5 inline-block rounded bg-black px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider">
            Toàn quyền Quản trị
          </span>
        </div>

        {/* MENU ITEMS */}
        <ul className="flex flex-col gap-1 py-2 border-b border-gray-100 dark:border-gray-800 text-xs font-semibold">
          <li>
            <Link
              to="/profile"
              onClick={closeDropdown}
              className="flex items-center gap-2.5 px-3 py-2 text-gray-700 rounded-lg hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5 transition"
            >
              <UserOutlined />
              <span>Hồ sơ quản trị viên</span>
            </Link>
          </li>
          <li>
            <Link
              to="/orders"
              onClick={closeDropdown}
              className="flex items-center gap-2.5 px-3 py-2 text-gray-700 rounded-lg hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5 transition"
            >
              <ShoppingOutlined />
              <span>Quản lý đơn hàng (OMS)</span>
            </Link>
          </li>
        </ul>

        {/* LOGOUT */}
        <button
          onClick={handleLogout}
          className="flex items-center gap-2.5 px-3 py-2 mt-1 text-xs font-bold text-red-600 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition text-left w-full"
        >
          <LogoutOutlined />
          <span>Đăng xuất hệ thống</span>
        </button>
      </Dropdown>
    </div>
  );
}
