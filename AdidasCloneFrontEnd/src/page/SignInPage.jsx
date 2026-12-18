import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { login, socialLogin } from "../api/authApi";
import { Button, message } from "antd";
import { useNavigate, useLocation } from "react-router-dom";
import { path } from "../common/path/path";
import { setStorage } from "../utils/storages/setStorage";
import { signInWithPopup } from "firebase/auth";
import { auth, googleProvider, facebookProvider } from "../firebase/config";
import useUserStore from "../store/userStore";
import { useCartStore } from "../store/cartStore";
import api from "../api/client";
import { getFriendlyErrorMessage } from "../utils/friendlyError";

export default function SignInPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [socialLoading, setSocialLoading] = useState(false);
  const [pendingSocialProvider, setPendingSocialProvider] = useState(null);
  const [messageApi, contextHolder] = message.useMessage();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || path.homePage;

  const handlePostLogin = async (rawToken, rawRefreshToken, authProvider = null) => {
    if (!rawToken) {
      console.warn("No token received in handlePostLogin");
      return;
    }
    const cleanToken =
      typeof rawToken === "string"
        ? rawToken.replace(/^["']|["']$/g, "").trim()
        : rawToken;

    setStorage("access_token", cleanToken);
    if (rawRefreshToken && typeof rawRefreshToken === "string") {
      setStorage("refresh_token", rawRefreshToken.replace(/^["']|["']$/g, "").trim());
    }
    if (authProvider) {
      localStorage.setItem("auth_provider", authProvider);
    } else {
      localStorage.removeItem("auth_provider");
    }
    window.dispatchEvent(new Event("auth-change"));

    const guestSessionId = localStorage.getItem("guest_session_id");
    if (guestSessionId) {
      try {
        await api.post("/cart/merge", { guest_session_id: guestSessionId });
      } catch (err) {
        console.warn("Cart merge skipped or failed", err);
      }
    }
    await useUserStore.getState().fetchUser();
    if (useCartStore.getState().fetchCart) {
      await useCartStore.getState().fetchCart();
    }
    window.dispatchEvent(new Event("auth-change"));
  };

  // === LOGIN TRUYỀN THỐNG ===
  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: async (res) => {
      const token =
        res.access_token ||
        res.token ||
        res.data?.access_token ||
        res.data?.token ||
        res.data?.data?.token ||
        res.data?.data?.access_token;
      const refreshToken =
        res.refresh_token ||
        res.data?.refresh_token ||
        res.data?.data?.refresh_token;
      await handlePostLogin(token, refreshToken);
      messageApi.success("Đăng nhập thành công!");
      setTimeout(() => navigate(redirectTo, { replace: true }), 800);
    },
    onError: (error) => {
      messageApi.error(
        getFriendlyErrorMessage(
          error,
          "Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại."
        )
      );
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!email || !password) {
      return messageApi.warning("Vui lòng nhập đầy đủ email và mật khẩu");
    }
    if (!loginMutation.isPending) {
      loginMutation.mutate({ email, password });
    }
  };

  // === LOGIN MẠNG XÃ HỘI ===
  const socialMutation = useMutation({
    mutationFn: socialLogin,
    onSuccess: async (res) => {
      setSocialLoading(false);
      const token =
        res.access_token ||
        res.token ||
        res.data?.access_token ||
        res.data?.token ||
        res.data?.data?.token ||
        res.data?.data?.access_token;
      const refreshToken =
        res.refresh_token ||
        res.data?.refresh_token ||
        res.data?.data?.refresh_token;
      const resolvedProvider =
        res.account?.social_provider ||
        res.data?.account?.social_provider ||
        pendingSocialProvider ||
        "google";
      await handlePostLogin(token, refreshToken, resolvedProvider);
      setPendingSocialProvider(null);
      messageApi.success("Đăng nhập thành công!");
      setTimeout(() => navigate(redirectTo, { replace: true }), 800);
    },
    onError: (err) => {
      setSocialLoading(false);
      setPendingSocialProvider(null);
      console.error("Social login error:", err);
      messageApi.error(
        getFriendlyErrorMessage(
          err,
          "Không thể đăng nhập bằng mạng xã hội. Vui lòng thử lại."
        )
      );
    },
  });

  const handleSocialLogin = async (providerName) => {
    try {
      setSocialLoading(true);
      setPendingSocialProvider(providerName);
      const provider =
        providerName === "google" ? googleProvider : facebookProvider;

      const result = await signInWithPopup(auth, provider);
      const idToken = await result.user.getIdToken();

      // 👉 Gửi token Firebase lên backend
      socialMutation.mutate({ idToken });
    } catch (error) {
      setSocialLoading(false);
      setPendingSocialProvider(null);
      console.error(`${providerName} login failed:`, error);
      if (error.code === "auth/popup-closed-by-user")
        return messageApi.warning("Cửa sổ đăng nhập đã bị đóng");
      messageApi.error(`Đăng nhập bằng ${providerName} thất bại!`);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center px-4">
      {contextHolder}
      <div className="w-full max-w-md">
        {/* Nike Logos */}
        <div className="flex items-center justify-center gap-4 mb-12">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            role="img"
            width="74px"
            height="74px"
            fill="none"
          >
            <path
              fill="currentColor"
              fillRule="evenodd"
              d="M21 8.719L7.836 14.303C6.74 14.768 5.818 15 5.075 15c-.836 0-1.445-.295-1.819-.884-.485-.76-.273-1.982.559-3.272.494-.754 1.122-1.446 1.734-2.108-.144.234-1.415 2.349-.025 3.345.275.2.666.298 1.147.298.386 0 .829-.063 1.316-.19L21 8.719z"
              clipRule="evenodd"
            ></path>
          </svg>
        </div>

        <h1 className="text-3xl font-medium text-center mb-3">
          Enter your email to join us or sign in.
        </h1>

        {/* Login Form */}
        <div className="space-y-4">
          <input
            type="email"
            placeholder="Email*"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded text-base focus:outline-none focus:border-black"
          />
          <input
            type="password"
            placeholder="Password*"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded text-base focus:outline-none focus:border-black"
          />

          <p className="text-sm text-gray-600 py-2">
            By continuing, I agree to Nike’s{" "}
            <a href="#" className="underline hover:text-black">
              Privacy Policy
            </a>{" "}
            and{" "}
            <a href="#" className="underline hover:text-black">
              Terms of Use
            </a>
            .
          </p>

          <Button
            type="primary"
            loading={loginMutation.isPending}
            onClick={handleSubmit}
            block
            className="!bg-black !border-black !rounded-full !py-5 hover:!bg-gray-800 text-base font-medium"
          >
            Sign In
          </Button>
        </div>

        {/* Divider */}
        <div className="flex items-center gap-4 my-6">
          <div className="flex-1 border-t border-gray-300"></div>
          <span className="text-gray-500 text-sm">OR</span>
          <div className="flex-1 border-t border-gray-300"></div>
        </div>

        {/* === SOCIAL LOGIN === */}
        <div className="space-y-3">
          <Button
            onClick={() => handleSocialLogin("google")}
            loading={socialLoading}
            disabled={loginMutation.isPending || socialLoading}
            block
            className="!px-6 !py-5 flex items-center justify-center gap-3 border-2 border-gray-300 rounded-full hover:border-black transition"
          >
            <img
              src="https://www.svgrepo.com/show/475656/google-color.svg"
              alt="Google"
              className="w-5 h-5"
            />
            <span className="font-medium">Continue with Google</span>
          </Button>

          <Button
            onClick={() => handleSocialLogin("facebook")}
            loading={socialLoading}
            disabled={loginMutation.isPending || socialLoading}
            block
            className="!px-6 !py-5 flex items-center justify-center gap-3 border-2 border-gray-300 rounded-full hover:border-black transition"
          >
            <img
              src="https://www.svgrepo.com/show/475647/facebook-color.svg"
              alt="Facebook"
              className="w-5 h-5"
            />
            <span className="font-medium">Continue with Facebook</span>
          </Button>
        </div>
      </div>
      <div className="mt-8 text-center space-y-3">
        <div className="text-sm text-gray-600">
          Not a Member?{" "}
          <button
            type="button"
            onClick={() => {
              navigate(path.signUpPage);
            }}
            className="text-black underline font-medium hover:no-underline cursor-pointer bg-transparent border-0 p-0"
          >
            Join Us
          </button>
        </div>
        <div className="flex items-center justify-center gap-4 text-sm">
          <button
            type="button"
            onClick={() => {
              navigate(path.forgotpass);
            }}
            className="text-gray-600 hover:text-black underline cursor-pointer bg-transparent border-0 p-0"
          >
            Forgot Password?
          </button>
          <span className="text-gray-300">|</span>
          <button
            type="button"
            onClick={() => navigate(path.ordertracking)}
            className="text-gray-600 hover:text-black underline cursor-pointer bg-transparent border-0 p-0"
          >
            Track Order
          </button>
        </div>
      </div>
    </div>
  );
}
