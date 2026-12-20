<div align="center">

# Nike Digital Commerce Platform — Event-Driven Microservices & WMS

**A full-stack distributed e-commerce & warehouse management platform built with NestJS Microservices, React, PostgreSQL (Database-per-Service), gRPC, RabbitMQ, Elasticsearch, Redis, Stripe, GHN Shipping & Agentic AI.**

[![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-Microservices-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![RabbitMQ](https://img.shields.io/badge/RabbitMQ-AMQP-FF6600?logo=rabbitmq&logoColor=white)](https://www.rabbitmq.com/)
[![gRPC](https://img.shields.io/badge/gRPC-Protobuf-244C5A?logo=google&logoColor=white)](https://grpc.io/)
[![Elasticsearch](https://img.shields.io/badge/Elasticsearch-8.15-005571?logo=elasticsearch&logoColor=white)](https://www.elastic.co/)
[![Stripe](https://img.shields.io/badge/Stripe-Payments-635BFF?logo=stripe&logoColor=white)](https://stripe.com/)
[![CI](https://img.shields.io/badge/Tests-113%2B%20Automated-2EA44F?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)

<br/>

[![Watch Demo on YouTube](https://img.shields.io/badge/▶_WATCH_FULL_DEMO_ON_YOUTUBE-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID)
[![Architecture Diagrams](https://img.shields.io/badge/Architecture_Diagrams-docs/diagrams-1E3A5F?style=for-the-badge)](docs/diagrams)
[![OpenAPI Swagger](https://img.shields.io/badge/API_Docs-Swagger_OpenAPI-85EA2D?style=for-the-badge&logo=swagger&logoColor=black)](#quick-start)

</div>

---

## 🎥 Video Demo

> **Full end-to-end walkthrough** covering Storefront browsing, Elasticsearch search, Agentic NikeAI visual search, Stripe/COD Checkout Saga, live GHN shipping waybill generation, Post-Delivery RMA Refund Saga, and the 4-tab Admin Warehouse Management System (WMS).

<div align="center">
  <a href="https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID" target="_blank">
    <img src="docs/report/screenshots/nikeai_agentic_compare_verify.png" alt="Watch Project Demo on YouTube" width="85%" />
  </a>
  <br/>
  <sub><i>Click the image above or <a href="https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID">watch directly on YouTube</a></i></sub>
</div>

---

## ✨ Key Engineering Highlights

- **True Microservices Architecture (12 Services · 7 Databases · 0 Cross-DB FKs):** Strict Database-per-Service isolation across `identity_db`, `customer_db`, `catalog_db`, `inventory_db`, `order_db`, `payment_db`, and `promotion_db` (55 tables total), fronted by **Kong Edge Gateway** and **Dual BFFs** (`storefront-bff` & `admin-bff`).
- **Distributed Transactions & Failure Safety:** Orchestrated **Checkout Saga** (atomic inventory hold, coupon hold, loyalty hold, Stripe PaymentIntent, and rollback compensation) and **4-Service RMA Return & Refund Saga** with step-wise checkpointing, idempotency keys, and Transactional Outbox.
- **Warehouse & Inventory Management (WMS):** Upgraded beyond flat stock counters to **5 isolated stock buckets** (`on_hand`, `reserved`, `pending_qc`, `rma_quarantine`, `clearance`, `damaged`), lot-level end-of-day **QC inspection**, **RMA return quarantine & disposition**, **FIFO batch consumption**, **aging-stock clearance alerts** (`30/60/90+ days`), and a non-destructive **Sale Price Toggle** (`sale_price_vnd`).
- **Hybrid Inter-Service Transport:** Low-latency **gRPC** with custom **Circuit Breaker** for synchronous reads/quotes + **RabbitMQ** durable command/event choreography + **CQRS** stock & catalog projections synced to **Elasticsearch**.
- **Agentic AI Shopping Assistant (`NikeAI`):** Multimodal visual sneaker search and tool-calling conversational assistant capable of product discovery, side-by-side comparison, live stock inspection, and direct cart additions.
- **Production-Style Security & Integrations:** Stateless **RS256 JWT + JWKS** auto-discovery, Firebase Google OAuth, anti-enumeration Guest Order lookup (`checkout_ref` + `timingSafeEqual`), live **Stripe** webhook verification, live **GHN (Giao Hàng Nhanh)** fee quotes & shipping orders, and **Prometheus + Grafana** observability.
- **Automated Verification:** **113+ unit, architecture, security & NFR tests** plus real PostgreSQL, RabbitMQ, and Elasticsearch integration suites (including 50-concurrent-buyer race condition tests).

---

## 🏛️ System Architecture

### 1. System Context & Microservices Topology
<p align="center">
  <img src="docs/diagrams/fig1_system_context.png" alt="System Context & Microservices Topology" width="100%" />
</p>

### 2. Logical Entity-Relationship Model (7 Bounded Contexts · 55 Tables · 0 Cross-DB FKs)
<p align="center">
  <img src="docs/diagrams/fig6_logical_erd.png" alt="Logical ERD — 7 Bounded Contexts, 55 Tables" width="100%" />
</p>

<details>
<summary><b>📐 Click to view Deep-Dive Architecture Diagrams (Checkout Saga, RMA Saga, Agentic AI & Deployment)</b></summary>
<br/>

#### Checkout Distributed Saga
<img src="docs/diagrams/fig2_checkout_saga.png" alt="Checkout Saga Sequence" width="100%" />

#### 4-Service Post-Delivery RMA & Settlement Saga
<img src="docs/diagrams/fig3_rma_saga.png" alt="RMA Settlement Saga" width="100%" />

#### Agentic NikeAI Multimodal Assistant Pipeline
<img src="docs/diagrams/fig4_agentic_nikeai.png" alt="Agentic NikeAI Architecture" width="100%" />

#### Containerized Deployment & Observability Topology
<img src="docs/diagrams/fig9_deployment_observability.png" alt="Deployment & Observability Topology" width="100%" />

</details>

---

## 🖥️ Feature Showcase & Screenshots

| Live Elasticsearch Search & Facets | Agentic NikeAI Visual & Spec Comparison |
| :---: | :---: |
| <img src="docs/report/screenshots/nike_search_live_results_verify.png" alt="Elasticsearch Live Search" width="100%" /> | <img src="docs/report/screenshots/nikeai_agentic_compare_verify.png" alt="NikeAI Product Comparison" width="100%" /> |

| AI Tool-Calling Add-to-Cart | Dual-BFF OpenAPI / Swagger Documentation |
| :---: | :---: |
| <img src="docs/report/screenshots/nikeai_cart_added_verify.png" alt="NikeAI Add to Cart" width="100%" /> | <img src="docs/report/screenshots/swagger_ui_verified.png" alt="Swagger OpenAPI Docs" width="100%" /> |

---

## 🧩 Microservices Directory

| Service | Port | Database | Transport | Core Responsibilities |
|---|---:|---|---|---|
| **Kong / Local Edge Proxy** | `4300` | — | HTTP | Unified API gateway, routing, CORS, rate-limiting, raw webhook passthrough |
| **Storefront BFF** | `4301` | — | HTTP → gRPC/RMQ | Customer-facing API composition, Redis HTTP caching, Swagger docs |
| **Admin BFF** | `4302` | — | HTTP → gRPC/RMQ | Admin RBAC gateway (`@Roles('ADMIN')`), zero-cache WMS/OMS aggregation |
| **Identity Service** | `4101` | `identity_db` | HTTP + RMQ | Registration, login, RS256 JWT + JWKS, refresh token rotation, Google OAuth |
| **Customer Service** | `4102` | `customer_db` | gRPC + RMQ | Profiles, shipping addresses, wishlist, persistent cart, loyalty wallet & ledger |
| **Catalog Service** | `4103` | `catalog_db` | gRPC + RMQ | Products, variants, categories, reviews, sale price toggle, Elasticsearch CQRS sync |
| **Inventory Service (WMS)** | `4104` | `inventory_db` | gRPC + RMQ | Atomic holds (TTL), 5-bucket stock, inbound QC batches, RMA quarantine, FIFO aging |
| **Order Service (Saga Hub)** | `4105` | `order_db` | gRPC + RMQ | Checkout Saga orchestrator, order lifecycle, GHN shipping adapter, RMA Settlement Saga |
| **Payment Service** | `4106` | `payment_db` | gRPC + RMQ | Stripe PaymentIntent, COD handling, idempotent webhook processing, refunds |
| **Promotion Service** | `4107` | `promotion_db` | gRPC + RMQ | Percentage/fixed coupons, atomic usage-limit holds & redemptions |
| **Notification Service** | `4108` | Stateless | RMQ Consumer | Event-driven transactional emails (verification, order confirmation, RMA updates) |
| **AI Assistant (`NikeAI`)** | `4109` | Stateless | HTTP → gRPC | Multimodal visual search & tool-calling shopping assistant |

---

## 🛠️ Engineering Challenges Solved

1. **Preventing Overselling Under High Concurrency:** Implemented row-level PostgreSQL locking (`FOR UPDATE`) and atomic conditional updates (`on_hand_qty - reserved_qty >= qty`) with TTL auto-expiration workers, verified with 50 concurrent buyers racing for the last unit.
2. **Eliminating Dual-Write Anomalies:** Used the **Transactional Outbox** pattern inside every state-mutating service (`inventory_outbox`, `catalog_outbox`, `order_outbox`) so database commits and RabbitMQ events stay consistent without 2PC.
3. **Warehouse Lot Traceability Without Breaking Microservice Boundaries:** Split flat `on_hand_qty` into 5 operational buckets backed by `inventory_batches` and `inventory_batch_allocations` (FIFO deduction), while enriching stock matrices with Catalog metadata via **API Composition** in `admin-bff` (zero cross-DB SQL).
4. **Resilient Post-Delivery Returns & Loyalty Clawback:** Built a checkpointed 4-service RMA Saga (`Payment Refund → Inventory RMA Quarantine → Loyalty Reversal/Credit → Notification`) with safe wallet clamping so partial failures can safely resume without double refunds.
5. **Security Hardening:** Enforced RS256 JWT verification via JWKS, prevented IDOR on order/loyalty endpoints, hardened guest order lookup against enumeration using cryptographically random `checkout_ref` tokens (`timingSafeEqual`), and verified Stripe/GHN webhook signatures.

---

## 💻 Tech Stack

- **Backend:** NestJS, TypeScript, Node.js 24, PostgreSQL 16 (`pg`), RabbitMQ, gRPC (`@grpc/grpc-js`), Redis, Elasticsearch 8.15
- **Frontend:** React, Vite, Tailwind CSS, Ant Design, Zustand, Axios, Playwright E2E
- **Infrastructure & Observability:** Docker Compose, Kong Gateway, Prometheus, Grafana, GitHub Actions CI
- **External Integrations:** Stripe API, Giao Hàng Nhanh (GHN) Shipping API, Firebase Auth, Cloudinary, Google Gemini API

---

## 🚀 Quick Start

### Prerequisites
- **Node.js 24+** & **npm**
- **Docker & Docker Compose** (PostgreSQL 16, RabbitMQ, Redis, Elasticsearch, Prometheus, Grafana)

### 1. Clone & Configure Environment
```bash
git clone https://github.com/letrunghungprovip123/adidas_clone.git
cd adidas_clone

cp AdidasCloneBackEnd/.env.example AdidasCloneBackEnd/.env
cp AdidasCloneBackEnd/infra/docker/.env.example AdidasCloneBackEnd/infra/docker/.env.local
```

### 2. Start Infrastructure Containers
```bash
cd AdidasCloneBackEnd
docker compose --env-file infra/docker/.env.local -f infra/docker/docker-compose.yml up -d postgres rabbitmq redis elasticsearch prometheus grafana
```

### 3. Install, Migrate & Start All 12 Backend Services
```bash
npm install
npm run build
npm run start:dev
```
- **API Edge Proxy:** `http://localhost:4300`
- **Storefront Swagger Docs:** `http://localhost:4301/api/docs`
- **Admin Swagger Docs:** `http://localhost:4302/api/docs`

### 4. Start Storefront & Admin Dashboards
```bash
# Terminal 2 — Customer Storefront (http://localhost:3001)
cd AdidasCloneFrontEnd && npm install && npm run dev

# Terminal 3 — Admin Operations & WMS Dashboard (http://localhost:3002)
cd Admin_Template && npm install && npm run dev
```

### 5. Run Automated Tests
```bash
cd AdidasCloneBackEnd
npm test                         # 113+ unit, architecture & security tests
npm run test:integration:inventory # Real PostgreSQL & RabbitMQ WMS/concurrency integration tests
```

---

## 📂 Repository Structure

```text
.
├── AdidasCloneBackEnd/          # NestJS Monorepo (12 microservices, gRPC protos, migrations, tests)
│   ├── apps/                    # 8 domain services + storefront-bff + admin-bff + ai-assistant-service
│   ├── libs/                    # Shared contracts, bff-core, observability, service-clients
│   ├── infra/                   # Docker Compose, Kong declarative config, Prometheus & Grafana
│   ├── scripts/                 # DB migrations, seeders & dev orchestrator
│   └── tests/                   # 113+ unit, security, gRPC, PostgreSQL & RabbitMQ tests
├── AdidasCloneFrontEnd/         # Customer Storefront (React + Vite + Tailwind + NikeAI)
├── Admin_Template/              # Admin Operations Dashboard (OMS, RMA, Analytics & 4-Tab WMS)
├── docs/
│   ├── diagrams/                # High-resolution system, ERD (55 tables), Saga & deployment diagrams
│   └── report/                  # Full architecture documentation & verification screenshots
└── .github/workflows/ci.yml     # GitHub Actions CI quality gate
```

---

## 👤 Author

- **Le Trung Hung** — Software Engineering Student, Ton Duc Thang University (TDTU)
- **GitHub:** [@letrunghungprovip123](https://github.com/letrunghungprovip123)
