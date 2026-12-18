import http from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_TARGETS = {
  storefront: process.env.V2_STOREFRONT_BFF_URL || 'http://127.0.0.1:4301',
  admin: process.env.V2_ADMIN_BFF_URL || 'http://127.0.0.1:4302',
  ai: process.env.V2_AI_ASSISTANT_URL || 'http://127.0.0.1:4109'
};

/**
 * Resolve upstream service matching infra/edge/kong.yml routing rules 1-for-1.
 *
 * @param {string} method
 * @param {string} pathname
 * @param {{ storefront?: string; admin?: string; ai?: string }} [targets]
 * @returns {{ targetName: 'ai' | 'admin' | 'storefront'; baseUrl: string }}
 */
export function resolveUpstream(method, pathname, targets = DEFAULT_TARGETS) {
  const m = String(method || 'GET').toUpperCase();
  const cleanPath = String(pathname || '/').split('?')[0] || '/';
  const resolved = {
    storefront: targets?.storefront || DEFAULT_TARGETS.storefront,
    admin: targets?.admin || DEFAULT_TARGETS.admin,
    ai: targets?.ai || DEFAULT_TARGETS.ai
  };

  // 1. AI Assistant Service routes
  const isAiChat = (m === 'POST' || m === 'OPTIONS') && /^\/(api\/v1\/)?ai(\/|$)/.test(cleanPath);
  const isAiDocs = m === 'GET' && /^\/ai\/api\/docs/.test(cleanPath);
  if (isAiChat || isAiDocs) {
    return { targetName: 'ai', baseUrl: resolved.ai };
  }

  // 2. Admin BFF routes
  const isAdminRoute =
    /^\/(api\/v1\/)?admin(\/|$)/.test(cleanPath) ||
    /^\/orders\/all-orders(\/|$)/.test(cleanPath) ||
    /^\/orders\/[^/]+\/status$/.test(cleanPath) ||
    /^\/products\/product-image$/.test(cleanPath) ||
    /^\/products\/product-variant(\/|$)/.test(cleanPath) ||
    (['POST', 'PATCH', 'DELETE'].includes(m) &&
      /^\/products(\/|$)/.test(cleanPath) &&
      cleanPath !== '/products/ai-suggest') ||
    (['GET', 'POST', 'PATCH', 'DELETE'].includes(m) &&
      /^\/discounts(\/|$)/.test(cleanPath) &&
      !(m === 'POST' && cleanPath === '/discounts/apply')) ||
    (['GET', 'POST', 'DELETE'].includes(m) &&
      /^\/users(\/|$)/.test(cleanPath) &&
      cleanPath !== '/users/me' &&
      cleanPath !== '/users/getById') ||
    /^\/(api\/v1\/)?(observability|dashboard)(\/|$)/.test(cleanPath);

  if (isAdminRoute) {
    return { targetName: 'admin', baseUrl: resolved.admin };
  }

  // 3. Storefront BFF routes (default)
  return { targetName: 'storefront', baseUrl: resolved.storefront };
}

/**
 * Create a streaming HTTP reverse proxy mirroring Kong edge routing for local dev.
 * Pipes raw request streams verbatim so Stripe HMAC webhooks and multipart uploads
 * preserve exact bytes.
 *
 * @param {{ storefront?: string; admin?: string; ai?: string }} [targets]
 * @returns {http.Server}
 */
export function createEdgeProxyServer(targets = DEFAULT_TARGETS) {
  const resolvedTargets = {
    storefront: targets?.storefront || DEFAULT_TARGETS.storefront,
    admin: targets?.admin || DEFAULT_TARGETS.admin,
    ai: targets?.ai || DEFAULT_TARGETS.ai
  };

  return http.createServer((req, res) => {
    const rawUrl = req.url || '/';
    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      const payload = JSON.stringify({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Malformed request URL'
      });
      res.writeHead(400, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(payload)
      });
      res.end(payload);
      return;
    }

    const { targetName, baseUrl } = resolveUpstream(
      req.method || 'GET',
      parsedUrl.pathname,
      resolvedTargets
    );
    const upstreamUrl = new URL(`${parsedUrl.pathname}${parsedUrl.search}`, baseUrl);

    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase();
      if (lower === 'x-internal-actor' || lower === 'x-edge-gateway') {
        continue;
      }
      if (value !== undefined) {
        headers[key] = value;
      }
    }

    headers['host'] = upstreamUrl.host;
    headers['x-edge-gateway'] = 'local-edge-proxy';
    if (req.headers.host && !headers['x-forwarded-host']) {
      headers['x-forwarded-host'] = req.headers.host;
    }
    if (!headers['x-forwarded-proto']) {
      headers['x-forwarded-proto'] = 'http';
    }

    const proxyReq = http.request(
      {
        hostname: upstreamUrl.hostname,
        port: upstreamUrl.port ? Number(upstreamUrl.port) : 80,
        method: req.method || 'GET',
        path: `${upstreamUrl.pathname}${upstreamUrl.search}`,
        headers
      },
      upstreamRes => {
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      }
    );

    proxyReq.on('error', err => {
      if (!res.headersSent) {
        const payload = JSON.stringify({
          type: 'about:blank',
          title: 'Bad Gateway',
          status: 502,
          detail: `Upstream ${targetName} (${baseUrl}) unreachable: ${err.message}`,
          upstream: targetName
        });
        res.writeHead(502, {
          'content-type': 'application/json; charset=utf-8',
          'content-length': Buffer.byteLength(payload)
        });
        res.end(payload);
      } else {
        res.destroy(err);
      }
    });

    req.on('aborted', () => {
      proxyReq.destroy();
    });
    req.on('error', () => {
      proxyReq.destroy();
    });

    req.pipe(proxyReq);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 4300);
  const host = process.env.HOST || '127.0.0.1';
  const server = createEdgeProxyServer();

  server.listen(port, host, () => {
    console.log(
      `[local-edge-proxy] listening on http://${host}:${port} ` +
        `(storefront=${DEFAULT_TARGETS.storefront}, admin=${DEFAULT_TARGETS.admin}, ai=${DEFAULT_TARGETS.ai})`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
