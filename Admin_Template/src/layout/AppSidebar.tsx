import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  GridIcon,
  HorizontaLDots,
  UserCircleIcon,
} from "../icons";
import {
  CubeIcon,
  ClipboardDocumentListIcon,
  TagIcon,
  ChatBubbleLeftRightIcon,
  Squares2X2Icon,
  ArrowPathRoundedSquareIcon,
  ArchiveBoxIcon,
} from "@heroicons/react/24/solid";
import { useSidebar } from "../context/SidebarContext";

type NavItem = {
  name: string;
  icon: React.ReactNode;
  path: string;
};

const navItems: NavItem[] = [
  {
    icon: <GridIcon />,
    name: "Dashboard",
    path: "/",
  },
  {
    icon: <ClipboardDocumentListIcon />,
    name: "Quản Lý Đơn Hàng",
    path: "/orders",
  },
  {
    icon: <ArrowPathRoundedSquareIcon />,
    name: "Đổi Trả & Hoàn Tiền",
    path: "/returns",
  },
  {
    icon: <CubeIcon />,
    name: "Quản Lý Sản Phẩm",
    path: "/products",
  },
  {
    icon: <ArchiveBoxIcon />,
    name: "Quản Lý Kho",
    path: "/inventory",
  },
  {
    icon: <Squares2X2Icon />,
    name: "Quản Lý Danh Mục",
    path: "/categories",
  },
  {
    icon: <UserCircleIcon />,
    name: "Quản Lý Người Dùng",
    path: "/users",
  },
  {
    icon: <TagIcon />,
    name: "Mã Giảm Giá & Voucher",
    path: "/discount",
  },
  {
    icon: <ChatBubbleLeftRightIcon />,
    name: "Kiểm Duyệt Đánh Giá",
    path: "/reviews",
  },
];

const AppSidebar: React.FC = () => {
  const { isExpanded, isMobileOpen, isHovered, setIsHovered } = useSidebar();
  const location = useLocation();

  const isActive = useCallback(
    (path: string) => {
      if (path === "/") return location.pathname === "/";
      return location.pathname.startsWith(path);
    },
    [location.pathname]
  );

  return (
    <aside
      className={`fixed mt-16 flex flex-col lg:mt-0 top-0 px-5 left-0 bg-white dark:bg-gray-900 dark:border-gray-800 text-gray-900 h-screen transition-all duration-300 ease-in-out z-50 border-r border-gray-200 
        ${
          isExpanded || isMobileOpen
            ? "w-[290px]"
            : isHovered
            ? "w-[290px]"
            : "w-[90px]"
        }
        ${isMobileOpen ? "translate-x-0" : "-translate-x-full"}
        lg:translate-x-0`}
      onMouseEnter={() => !isExpanded && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* BRAND LOGO */}
      <div
        className={`py-3 flex ${
          !isExpanded && !isHovered ? "lg:justify-center" : "justify-start"
        }`}
      >
        <Link to="/" className="flex justify-center items-center gap-[10px]">
          {isExpanded || isHovered || isMobileOpen ? (
            <>
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 24 24"
                role="img"
                width="64px"
                height="64px"
                fill="none"
              >
                <path
                  fill="currentColor"
                  fillRule="evenodd"
                  d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                  clipRule="evenodd"
                ></path>
              </svg>
              <div>
                <div className="text-[28px] font-black leading-none tracking-tight">Nike</div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Operations</div>
              </div>
            </>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="36px"
              height="36px"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
                clipRule="evenodd"
              ></path>
            </svg>
          )}
        </Link>
      </div>

      {/* NAVIGATION MENU */}
      <div className="flex flex-col overflow-y-auto duration-300 ease-linear no-scrollbar">
        <nav className="mb-6">
          <div className="flex flex-col gap-4">
            <div>
              <h2
                className={`mb-4 text-xs font-bold uppercase tracking-wider text-gray-400 ${
                  !isExpanded && !isHovered
                    ? "lg:justify-center"
                    : "justify-start"
                }`}
              >
                {isExpanded || isHovered || isMobileOpen ? (
                  "Hệ Thống Quản Trị"
                ) : (
                  <HorizontaLDots className="size-6" />
                )}
              </h2>

              <ul className="flex flex-col gap-1.5">
                {navItems.map((nav) => {
                  const active = isActive(nav.path);
                  return (
                    <li key={nav.name}>
                      <Link
                        to={nav.path}
                        className={`menu-item group ${
                          active ? "menu-item-active" : "menu-item-inactive"
                        }`}
                      >
                        <span
                          className={`menu-item-icon-size ${
                            active
                              ? "menu-item-icon-active"
                              : "menu-item-icon-inactive"
                          }`}
                        >
                          {nav.icon}
                        </span>
                        {(isExpanded || isHovered || isMobileOpen) && (
                          <span className="menu-item-text font-semibold text-xs tracking-normal">
                            {nav.name}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </nav>
      </div>
    </aside>
  );
};

export default AppSidebar;
