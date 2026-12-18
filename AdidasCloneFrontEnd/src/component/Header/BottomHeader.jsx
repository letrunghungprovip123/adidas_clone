import React from "react";
import { Link } from "react-router-dom";
import { path } from "../../common/path/path";

const BottomHeader = () => {
  return (
    <div className="py-[10px] px-4 overflow-hidden whitespace-nowrap min-h-[58px] flex flex-col gap-[2px] items-center justify-center bg-[#F5F5F5] border-b border-[#E5E5E5] transition-all">
      <span
        style={{
          fontFamily:
            "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
        }}
        className="text-[15px] sm:text-[16px] leading-[22px] font-medium text-[#111111]"
      >
        New Styles On Sale: Up To 40% Off
      </span>
      <Link
        to={path.listProductPage}
        style={{
          fontFamily:
            "HerticalMedium, 'Helvetica Now Text Medium', Helvetica, Arial, sans-serif",
        }}
        className="text-[12px] leading-[18px] font-medium text-[#111111] underline hover:text-[#707072] transition-colors"
      >
        Shop All Our New Markdowns
      </Link>
    </div>
  );
};

export default BottomHeader;
