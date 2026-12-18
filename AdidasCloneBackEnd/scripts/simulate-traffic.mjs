#!/usr/bin/env node

/**
 * Traffic Simulator for Prometheus & Grafana Demo
 * Sends realistic API requests to API Gateway (:4300) to populate Grafana charts in real time.
 */

const BASE_URL = process.env.GATEWAY_URL || 'http://localhost:4300';
const ENDPOINTS = [
  { method: 'GET', path: '/categories' },
  { method: 'GET', path: '/products/search?q=running' },
  { method: 'GET', path: '/orders/all-orders' },
  { method: 'GET', path: '/admin/reviews' }
];

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendRequest(ep) {
  const url = `${BASE_URL}${ep.path}`;
  const start = performance.now();
  try {
    const res = await fetch(url, { method: ep.method });
    const duration = Math.round(performance.now() - start);
    const cacheHeader = res.headers.get('x-cache') || 'BYPASS';
    const traceId = res.headers.get('x-trace-id') || 'none';
    console.log(`[${new Date().toLocaleTimeString()}] ${ep.method} ${ep.path.padEnd(30)} -> HTTP ${res.status} (${duration}ms) [Cache: ${cacheHeader}] [Trace: ${traceId.slice(0, 8)}...]`);
  } catch (err) {
    console.error(`[ERR] ${ep.method} ${ep.path}: ${err.message}`);
  }
}

async function main() {
  const rounds = parseInt(process.argv[2] || '30', 10);
  console.log(`\n🚀 Starting Adidas Traffic Simulator (${rounds} rounds) -> ${BASE_URL}`);
  console.log(`📊 Open Grafana at http://localhost:3100 to watch charts update live!\n`);

  for (let i = 1; i <= rounds; i++) {
    const ep = ENDPOINTS[Math.floor(Math.random() * ENDPOINTS.length)];
    await sendRequest(ep);
    await sleep(200 + Math.random() * 400); // 200ms - 600ms delay between requests
  }

  console.log(`\n✅ Traffic simulation finished! Refresh your Grafana dashboard at http://localhost:3100 to see the results.`);
}

main();
