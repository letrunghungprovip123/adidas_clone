import React, { useState, useEffect } from "react";
import { Select, Spin, Space } from "antd";
import { getProvinces, getDistricts, getWards } from "../../api/shippingApi";

export default function GhnAddressSelect({ value = {}, onChange, disabled = false }) {
  const [provinces, setProvinces] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [wards, setWards] = useState([]);

  const [loadingProvinces, setLoadingProvinces] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);
  const [loadingWards, setLoadingWards] = useState(false);

  // Load provinces on mount
  useEffect(() => {
    let mounted = true;
    setLoadingProvinces(true);
    getProvinces()
      .then((data) => {
        if (mounted) setProvinces(Array.isArray(data) ? data : []);
      })
      .catch((err) => console.error("Error loading provinces:", err))
      .finally(() => {
        if (mounted) setLoadingProvinces(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // When province changes, load districts
  useEffect(() => {
    let mounted = true;
    if (!value?.province_id) {
      setDistricts([]);
      setWards([]);
      return;
    }
    setLoadingDistricts(true);
    getDistricts(value.province_id)
      .then((data) => {
        if (mounted) setDistricts(Array.isArray(data) ? data : []);
      })
      .catch((err) => console.error("Error loading districts:", err))
      .finally(() => {
        if (mounted) setLoadingDistricts(false);
      });
    return () => {
      mounted = false;
    };
  }, [value?.province_id]);

  // When district changes, load wards
  useEffect(() => {
    let mounted = true;
    if (!value?.district_id) {
      setWards([]);
      return;
    }
    setLoadingWards(true);
    getWards(value.district_id)
      .then((data) => {
        if (mounted) setWards(Array.isArray(data) ? data : []);
      })
      .catch((err) => console.error("Error loading wards:", err))
      .finally(() => {
        if (mounted) setLoadingWards(false);
      });
    return () => {
      mounted = false;
    };
  }, [value?.district_id]);

  const handleProvinceSelect = (provId, option) => {
    onChange?.({
      province_id: provId,
      province_name: option?.label || "",
      district_id: null,
      district_name: "",
      ward_code: null,
      ward_name: "",
    });
  };

  const handleDistrictSelect = (distId, option) => {
    onChange?.({
      ...value,
      district_id: distId,
      district_name: option?.label || "",
      ward_code: null,
      ward_name: "",
    });
  };

  const handleWardSelect = (wardCode, option) => {
    onChange?.({
      ...value,
      ward_code: wardCode,
      ward_name: option?.label || "",
    });
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
          Tỉnh / Thành phố *
        </label>
        <Select
          showSearch
          placeholder="Chọn Tỉnh / Thành phố"
          className="w-full !h-10 text-sm"
          value={value?.province_id || undefined}
          onChange={handleProvinceSelect}
          disabled={disabled || loadingProvinces}
          loading={loadingProvinces}
          filterOption={(input, option) =>
            (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
          }
          options={provinces.map((p) => ({
            value: p.id,
            label: p.name,
          }))}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
            Quận / Huyện *
          </label>
          <Select
            showSearch
            placeholder="Chọn Quận / Huyện"
            className="w-full !h-10 text-sm"
            value={value?.district_id || undefined}
            onChange={handleDistrictSelect}
            disabled={disabled || !value?.province_id || loadingDistricts}
            loading={loadingDistricts}
            filterOption={(input, option) =>
              (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
            }
            options={districts.map((d) => ({
              value: d.id,
              label: d.name,
            }))}
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
            Phường / Xã *
          </label>
          <Select
            showSearch
            placeholder="Chọn Phường / Xã"
            className="w-full !h-10 text-sm"
            value={value?.ward_code || undefined}
            onChange={handleWardSelect}
            disabled={disabled || !value?.district_id || loadingWards}
            loading={loadingWards}
            filterOption={(input, option) =>
              (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
            }
            options={wards.map((w) => ({
              value: w.code,
              label: w.name,
            }))}
          />
        </div>
      </div>
    </div>
  );
}
