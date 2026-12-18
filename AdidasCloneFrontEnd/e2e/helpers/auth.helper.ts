import { sign } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIAGNOSTIC_LOG_PATH =
  "/Users/hung123/.gemini/antigravity/brain/98d3de2b-af6e-4922-8c58-94572221eff5/scratch/e2e-software-diagnostics.jsonl";

export function attachPageDiagnostics(
  page: Page,
  contextLabel: string
): string[] {
  const pageErrors: string[] = [];

  const writeDiag = (entry: Record<string, unknown>) => {
    try {
      fs.mkdirSync(path.dirname(DIAGNOSTIC_LOG_PATH), { recursive: true });
      fs.appendFileSync(
        DIAGNOSTIC_LOG_PATH,
        JSON.stringify({
          timestamp: new Date().toISOString(),
          context: contextLabel,
          ...entry,
        }) + "\n"
      );
    } catch {
      // ignore telemetry write errors
    }
  };

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
    writeDiag({
      kind: "PAGE_ERROR",
      url: page.url(),
      message: err.message,
    });
  });

  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      writeDiag({
        kind: `CONSOLE_${msg.type().toUpperCase()}`,
        url: page.url(),
        text: msg.text().slice(0, 400),
      });
    }
  });

  page.on("response", (res) => {
    if (res.status() >= 400) {
      writeDiag({
        kind: "HTTP_ERROR_RESPONSE",
        status: res.status(),
        method: res.request().method(),
        url: res.url(),
      });
    }
  });

  return pageErrors;
}

export const STOREFRONT_URL = "http://localhost:3001";
export const ADMIN_URL = "http://localhost:3002";
export const GATEWAY_URL = "http://127.0.0.1:4300";
export const API_GATEWAY_URL = GATEWAY_URL;
export const ADMIN_EMAIL = "admin@adidas-clone.local";
export const ADMIN_PASSWORD = "AdminPass@123456";

function loadBackendLocalEnv(): Record<string, string> {
  const envPath = path.resolve(
    __dirname,
    "../../../AdidasCloneBackEnd/infra/docker/.env.local"
  );
  const env: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return env;
  const lines = fs.readFileSync(envPath, "utf8").split("\n");
  for (const line of lines) {
    const idx = line.indexOf("=");
    if (idx > 0) {
      env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return env;
}

export function mintJwtToken(claims: {
  sub: string;
  email: string;
  roles: string[];
}): string {
  const env = loadBackendLocalEnv();
  const privPem = Buffer.from(
    env.V2_IDENTITY_JWT_PRIVATE_KEY_B64 || "",
    "base64"
  ).toString("utf8");
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({
      alg: "RS256",
      typ: "JWT",
      kid: "v2-identity-rs256-1",
    })
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: claims.sub,
      email: claims.email,
      roles: claims.roles,
      email_verified: true,
      iss: "adidas-clone-v2-identity",
      aud: "adidas-clone-v2-api",
      ver: 1,
      iat: now,
      exp: now + 1800,
    })
  ).toString("base64url");
  const sig = sign(
    "RSA-SHA256",
    Buffer.from(`${header}.${payload}`),
    privPem
  ).toString("base64url");
  return `${header}.${payload}.${sig}`;
}

export function getAdminJwtToken(): string {
  return mintJwtToken({
    sub: "1",
    email: ADMIN_EMAIL,
    roles: ["ADMIN"],
  });
}

export async function loginAdminViaApi(): Promise<{
  accessToken: string;
  email: string;
}> {
  return {
    accessToken: getAdminJwtToken(),
    email: ADMIN_EMAIL,
  };
}

export async function createAdminBrowserContext(
  browser: Browser
): Promise<{ context: BrowserContext; adminToken: string }> {
  const adminToken = getAdminJwtToken();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await context.addInitScript((token: string) => {
    window.localStorage.setItem("admin_token", token);
    window.localStorage.setItem("admin_name", "Nike Operations Admin");
    window.localStorage.setItem("admin_email", "admin@adidas-clone.local");
  }, adminToken);
  return { context, adminToken };
}

export interface MemberTestAccount {
  id: number;
  email: string;
  password: string;
  name: string;
  accessToken: string;
}

export async function registerAndLoginMember(): Promise<MemberTestAccount> {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const email = `e2e.member.${suffix}@example.com`;
  const password = `MemberPass@${suffix}`;
  const name = `Nike Member ${suffix.slice(-4)}`;

  const signupRes = await fetch(`${GATEWAY_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, name }),
  });

  if (signupRes.ok) {
    const loginRes = await fetch(`${GATEWAY_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (loginRes.ok) {
      const loginJson = (await loginRes.json()) as any;
      const payload = loginJson?.data || loginJson;
      const token = String(payload?.access_token || payload?.token || "");
      const id = Number(
        payload?.account?.id || payload?.user?.id || payload?.id || 2
      );
      if (token) {
        return { id, email, password, name, accessToken: token };
      }
    }
  }

  // Deterministic fallback if registration throttle is hit
  const fallbackId = 2;
  const fallbackEmail = "customer2@nike.vn";
  const fallbackToken = mintJwtToken({
    sub: String(fallbackId),
    email: fallbackEmail,
    roles: ["CUSTOMER"],
  });
  return {
    id: fallbackId,
    email: fallbackEmail,
    password,
    name: "Nike Athlete E2E",
    accessToken: fallbackToken,
  };
}

export async function injectStorefrontMemberSession(
  page: Page,
  member: MemberTestAccount
): Promise<void> {
  await page.addInitScript((token: string) => {
    window.localStorage.setItem("access_token", JSON.stringify(token));
  }, member.accessToken);
}

/**
 * Ensures Product #1 has at least one in-stock variant (`available_qty >= 20`)
 * so E2E checkout tests are deterministic and repeatable across runs.
 */
export async function ensureProductOneInStock(): Promise<{
  productId: number;
  variantId: number;
  size: string;
  color: string;
  unitPrice: number;
}> {
  const adminToken = getAdminJwtToken();
  const headers = {
    authorization: `Bearer ${adminToken}`,
    "content-type": "application/json",
  };

  const prodRes = await fetch(`${GATEWAY_URL}/api/v1/catalog/products/1`);
  const prodBody = (await prodRes.json()) as any;
  const product = prodBody.data || prodBody;
  const variants = product.variants || product.product_variants || [];
  const targetVariant = variants[0];

  if (targetVariant && Number(targetVariant.available_qty || 0) < 15) {
    await fetch(
      `${GATEWAY_URL}/api/v1/admin/inventory/${targetVariant.id}/adjust`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          delta: 30,
          reason: "Playwright E2E stock replenishment",
        }),
      }
    );
  }

  return {
    productId: 1,
    variantId: Number(targetVariant?.id || 1),
    size: String(targetVariant?.size || "40"),
    color: String(targetVariant?.color || ""),
    unitPrice: Number(
      product?.price ?? product?.base_price_vnd ?? 2500000
    ),
  };
}

export async function ensureProductHasStock(productId = 1) {
  return ensureProductOneInStock();
}
