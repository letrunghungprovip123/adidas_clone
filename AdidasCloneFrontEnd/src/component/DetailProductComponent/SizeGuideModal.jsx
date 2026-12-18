import React, { useState } from "react";
import { Modal } from "antd";
import { Ruler, Footprints, Check, Info } from "lucide-react";

export default function SizeGuideModal({ open, onClose, selectedSize }) {
  const [activeTab, setActiveTab] = useState("men"); // "men" | "women" | "measure"

  const menSizes = [
    { eu: "38 2/3", us: "6.0", uk: "5.5", cm: "24.0" },
    { eu: "39 1/3", us: "6.5", uk: "6.0", cm: "24.5" },
    { eu: "40", us: "7.0", uk: "6.5", cm: "25.0" },
    { eu: "40 2/3", us: "7.5", uk: "7.0", cm: "25.5" },
    { eu: "41 1/3", us: "8.0", uk: "7.5", cm: "26.0" },
    { eu: "42", us: "8.5", uk: "8.0", cm: "26.5" },
    { eu: "42 2/3", us: "9.0", uk: "8.5", cm: "27.0" },
    { eu: "43 1/3", us: "9.5", uk: "9.0", cm: "27.5" },
    { eu: "44", us: "10.0", uk: "9.5", cm: "28.0" },
    { eu: "44 2/3", us: "10.5", uk: "10.0", cm: "28.5" },
    { eu: "45 1/3", us: "11.0", uk: "10.5", cm: "29.0" },
  ];

  const womenSizes = [
    { eu: "36", us: "5.0", uk: "3.5", cm: "22.0" },
    { eu: "36 2/3", us: "5.5", uk: "4.0", cm: "22.5" },
    { eu: "37 1/3", us: "6.0", uk: "4.5", cm: "23.0" },
    { eu: "38", us: "6.5", uk: "5.0", cm: "23.5" },
    { eu: "38 2/3", us: "7.0", uk: "5.5", cm: "24.0" },
    { eu: "39 1/3", us: "7.5", uk: "6.0", cm: "24.5" },
    { eu: "40", us: "8.0", uk: "6.5", cm: "25.0" },
    { eu: "40 2/3", us: "8.5", uk: "7.0", cm: "25.5" },
    { eu: "41 1/3", us: "9.0", uk: "7.5", cm: "26.0" },
  ];

  const currentList = activeTab === "men" ? menSizes : womenSizes;

  const isMatchedSize = (euVal) => {
    if (!selectedSize) return false;
    const cleanSel = String(selectedSize).trim();
    const cleanEu = String(euVal).trim();
    return cleanEu.startsWith(cleanSel) || cleanSel.startsWith(cleanEu);
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={680}
      styles={{ body: { padding: 0 } }}
    >
      <div className="p-6 space-y-5">
        {/* HEADER */}
        <div className="border-b pb-4">
          <div className="flex items-center gap-2">
            <Ruler className="text-black" size={24} />
            <h2 className="text-xl font-black uppercase tracking-tight text-gray-900">
              Bảng Quy Đổi Kích Thước Giày Adidas
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Bảng quy chuẩn số đo chính hãng quốc tế giữa các hệ đo EU, US, UK và Chiều dài chân (CM).
          </p>
        </div>

        {/* TABS */}
        <div className="flex bg-gray-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab("men")}
            className={`flex-1 py-2 rounded-lg text-xs font-black uppercase transition ${
              activeTab === "men"
                ? "bg-black text-white shadow-sm"
                : "text-gray-600 hover:text-black"
            }`}
          >
            Nam / Unisex
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("women")}
            className={`flex-1 py-2 rounded-lg text-xs font-black uppercase transition ${
              activeTab === "women"
                ? "bg-black text-white shadow-sm"
                : "text-gray-600 hover:text-black"
            }`}
          >
            Nữ (Women)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("measure")}
            className={`flex-1 py-2 rounded-lg text-xs font-black uppercase transition ${
              activeTab === "measure"
                ? "bg-black text-white shadow-sm"
                : "text-gray-600 hover:text-black"
            }`}
          >
            Cách Đo Chân Tại Nhà
          </button>
        </div>

        {/* TAB CONTENT: MATRIX */}
        {activeTab !== "measure" ? (
          <div className="space-y-3">
            <div className="overflow-x-auto border border-gray-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-black text-white font-extrabold uppercase">
                  <tr>
                    <th className="py-3 px-4 text-center">EU (Châu Âu)</th>
                    <th className="py-3 px-4 text-center">US (Mỹ)</th>
                    <th className="py-3 px-4 text-center">UK (Anh)</th>
                    <th className="py-3 px-4 text-center">Chiều dài chân (CM)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 font-medium text-center">
                  {currentList.map((row, idx) => {
                    const isSelected = isMatchedSize(row.eu);
                    return (
                      <tr
                        key={idx}
                        className={`transition ${
                          isSelected
                            ? "bg-black text-white font-black"
                            : "hover:bg-gray-50 text-gray-800"
                        }`}
                      >
                        <td className="py-2.5 px-4 font-bold flex items-center justify-center gap-1.5">
                          <span>{row.eu}</span>
                          {isSelected && (
                            <span className="text-[10px] bg-white text-black font-extrabold px-1.5 py-0.5 rounded-full">
                              Đang chọn
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">{row.us}</td>
                        <td className="py-2.5 px-4">{row.uk}</td>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          {row.cm} cm
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-gray-500 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <Info size={16} className="text-gray-700 flex-shrink-0" />
              <span>
                <strong>Mẹo chọn size:</strong> Nếu kích thước chân của bạn nằm giữa 2 size hoặc bạn có mu bàn chân dày/bè, Adidas khuyên bạn nên chọn tăng lên 0.5 size (nửa cỡ) để có cảm giác thoải mái nhất khi vận động.
              </span>
            </div>
          </div>
        ) : (
          /* TAB CONTENT: HOW TO MEASURE FOOT */
          <div className="space-y-4">
            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 flex items-start gap-3">
              <Footprints className="text-purple-700 flex-shrink-0 mt-0.5" size={24} />
              <div className="text-xs text-purple-950 space-y-1">
                <h4 className="font-extrabold uppercase text-purple-900">
                  Hướng Dẫn Tự Đo Chân Chuẩn Xác Tại Nhà
                </h4>
                <p>
                  Để có kết quả chuẩn nhất, hãy đo chân vào cuối buổi chiều hoặc tối vì bàn chân có xu hướng giãn nở nhẹ sau một ngày hoạt động.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs sm:text-sm text-gray-700">
              <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="w-6 h-6 rounded-full bg-black text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                  1
                </span>
                <div>
                  <strong className="text-black">Chuẩn bị giấy & Đứng sát tường:</strong> Đặt một tờ giấy A4 sát mép chân tường trên mặt sàn cứng và phẳng.
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="w-6 h-6 rounded-full bg-black text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                  2
                </span>
                <div>
                  <strong className="text-black">Đứng lên giấy:</strong> Đặt bàn chân lên giấy sao cho gót chân chạm nhẹ vào tường. Nhớ mang đôi tất (vớ) bạn dự định đi cùng giày.
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="w-6 h-6 rounded-full bg-black text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                  3
                </span>
                <div>
                  <strong className="text-black">Đánh dấu chiều dài:</strong> Dùng bút chì dựng thẳng đứng 90 độ và đánh dấu điểm xa nhất của ngón chân dài nhất trên giấy.
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="w-6 h-6 rounded-full bg-black text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                  4
                </span>
                <div>
                  <strong className="text-black">Đo khoảng cách:</strong> Dùng thước đo khoảng cách từ mép tường đến điểm đã đánh dấu để lấy số đo Centimet (CM) và đối chiếu với bảng size bên trên.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FOOTER ACTION */}
        <div className="pt-2 border-t flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-black hover:bg-gray-800 text-white text-xs font-black uppercase rounded-full transition"
          >
            Đã Hiểu & Đóng Lại
          </button>
        </div>
      </div>
    </Modal>
  );
}
