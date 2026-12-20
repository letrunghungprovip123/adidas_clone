<div align="center">

# Nền Tảng Thương Mại Điện Tử & Quản Lý Kho (WMS) Theo Kiến Trúc Microservices

**Hệ thống thương mại điện tử phân tán full-stack kết hợp quản lý kho vận (WMS), xây dựng trên NestJS Microservices, React, PostgreSQL (Database-per-Service), gRPC, RabbitMQ, Elasticsearch, Redis, Stripe, Giao Hàng Nhanh (GHN) và Trợ lý AI Đa phương thức.**

[![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-Microservices-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-Vite-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![RabbitMQ](https://img.shields.io/badge/RabbitMQ-AMQP-FF6600?logo=rabbitmq&logoColor=white)](https://www.rabbitmq.com/)
[![gRPC](https://img.shields.io/badge/gRPC-Protobuf-244C5A?logo=google&logoColor=white)](https://grpc.io/)
[![Elasticsearch](https://img.shields.io/badge/Elasticsearch-8.15-005571?logo=elasticsearch&logoColor=white)](https://www.elastic.co/)
[![Redis](https://img.shields.io/badge/Redis-Cache-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Stripe](https://img.shields.io/badge/Stripe-Payments-635BFF?logo=stripe&logoColor=white)](https://stripe.com/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![CI](https://img.shields.io/badge/Kiểm_thử_tự_động-113%2B_Test-2EA44F?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)

<br/>

[![Xem Video Demo trên YouTube](https://img.shields.io/badge/XEM_VIDEO_DEMO_TRÊN_YOUTUBE-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID)
[![Sơ đồ Kiến trúc](https://img.shields.io/badge/SƠ_ĐỒ_KIẾN_TRÚC-docs/diagrams-1E3A5F?style=for-the-badge&logo=diagramsdotnet&logoColor=white)](docs/diagrams)
[![Tài liệu API Swagger](https://img.shields.io/badge/TÀI_LIỆU_API-Swagger_OpenAPI-85EA2D?style=for-the-badge&logo=swagger&logoColor=black)](#hướng-dẫn-chạy-dự-án)

</div>

---

## <img src="https://api.iconify.design/lucide/play-circle.svg?color=%23DC2626" width="20" height="20" align="absmiddle" /> Video Demo Hệ Thống

> **Video trình diễn đầy đủ toàn bộ luồng nghiệp vụ:** duyệt sản phẩm trên Storefront, tìm kiếm thời gian thực với Elasticsearch, tìm kiếm bằng hình ảnh & tư vấn tự động với NikeAI, luồng đặt hàng Checkout Saga (Stripe/COD), tạo vận đơn trực tiếp qua Giao Hàng Nhanh (GHN), quy trình Đổi trả & Hoàn tiền RMA Saga 4 dịch vụ, và phân hệ Quản Lý Kho (WMS) 4 tab trên trang Quản trị.

<div align="center">
  <a href="https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID" target="_blank">
    <img src="docs/report/screenshots/nikeai_agentic_compare_verify.png" alt="Xem Video Demo Hệ Thống trên YouTube" width="85%" />
  </a>
  <br/>
  <sub><i>Nhấn vào ảnh phía trên hoặc <a href="https://www.youtube.com/watch?v=YOUR_YOUTUBE_VIDEO_ID">mở trực tiếp video demo trên YouTube</a></i></sub>
</div>

---

## <img src="https://api.iconify.design/lucide/award.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Điểm Nổi Bật Về Kỹ Thuật

- **Kiến trúc Microservices tách biệt hoàn toàn (12 Services · 7 Databases · 0 Khóa ngoại chéo DB):** Tuân thủ nghiêm ngặt mô hình *Database-per-Service* trên 7 cơ sở dữ liệu PostgreSQL độc lập (`identity_db`, `customer_db`, `catalog_db`, `inventory_db`, `order_db`, `payment_db`, `promotion_db` — tổng cộng 55 bảng), định tuyến qua **Kong Edge Gateway** và **Dual BFF** (`storefront-bff`, `admin-bff`).
- **Giao dịch phân tán an toàn & Chống sai lệch dữ liệu:** Triển khai **Checkout Saga** (giữ kho nguyên tử, giữ mã giảm giá, giữ điểm thưởng, khởi tạo thanh toán Stripe và tự động hoàn tác khi lỗi) cùng **RMA Settlement Saga 4 dịch vụ** với cơ chế lưu mốc (*checkpoint*), chống gọi trùng (*idempotency key*) và **Transactional Outbox**.
- **Hệ thống Quản Lý Kho (WMS) thực tế cho người dùng vận hành:** Tách tồn kho thành **5 ngăn độc lập** (`on_hand`, `reserved`, `pending_qc`, `rma_quarantine`, `clearance`, `damaged`), quản lý **Lô nhập & Kiểm định QC cuối ngày**, **Cách ly & phân loại hàng hoàn RMA**, **xuất kho FIFO theo lô**, **báo cáo tuổi tồn kho & xả hàng (`30/60/90+ ngày`)**, kết hợp **Công tắc Giá ưu đãi** (`sale_price_vnd`) giữ nguyên giá gốc.
- **Kết hợp đa giao thức (gRPC + RabbitMQ + CQRS):** Sử dụng **gRPC** kèm **Circuit Breaker** cho các tác vụ đọc/báo giá độ trễ thấp, **RabbitMQ** cho lệnh & sự kiện bền vững, đồng bộ mô hình đọc **CQRS** lên **Elasticsearch**.
- **Trợ lý mua sắm AI đa phương thức (`NikeAI`):** Hỗ trợ tìm giày bằng hình ảnh và gọi công cụ tự động (*tool-calling*): tìm kiếm sản phẩm, so sánh thông số, kiểm tra tồn kho trực tiếp theo size và thêm thẳng vào giỏ hàng.
- **Bảo mật & Tích hợp thực tế:** Xác thực **RS256 JWT + JWKS** phi trạng thái, đăng nhập Google qua Firebase OAuth, chống dò đơn hàng khách vãng lai (`checkout_ref` + `timingSafeEqual`), xác thực chữ ký webhook **Stripe** và kết nối trực tiếp API **Giao Hàng Nhanh (GHN)** cùng hệ thống giám sát **Prometheus + Grafana**.
- **Kiểm thử tự động toàn diện:** **113+ bài kiểm thử** đơn vị, kiến trúc, bảo mật cùng bộ kiểm thử tích hợp trên PostgreSQL, RabbitMQ và Elasticsearch thật (bao gồm kịch bản 50 người mua tranh chấp đồng thời sản phẩm cuối cùng).

---

## <img src="https://api.iconify.design/lucide/network.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Kiến Trúc Hệ Thống

### 1. Sơ đồ Ngữ cảnh Hệ thống & Liên kết Microservices
<p align="center">
  <img src="docs/diagrams/fig1_system_context.png" alt="Sơ đồ Ngữ cảnh Hệ thống và Microservices" width="100%" />
</p>

### 2. Mô hình Thực thể Liên kết Logic (7 Bounded Contexts · 55 Bảng · 0 Khóa ngoại chéo DB)
<p align="center">
  <img src="docs/diagrams/fig6_logical_erd.png" alt="Mô hình Logical ERD 7 Bounded Contexts 55 Bảng" width="100%" />
</p>

<details>
<summary><b>Xem thêm các sơ đồ kiến trúc chi tiết (Checkout Saga, RMA Saga, Agentic AI & Hạ tầng Triển khai)</b></summary>
<br/>

#### Luồng Giao dịch Phân tán Checkout Saga
<img src="docs/diagrams/fig2_checkout_saga.png" alt="Sơ đồ Tuần tự Checkout Saga" width="100%" />

#### Luồng Đổi trả & Hoàn tiền RMA Saga 4 Dịch vụ
<img src="docs/diagrams/fig3_rma_saga.png" alt="Sơ đồ Tuần tự RMA Settlement Saga" width="100%" />

#### Kiến trúc Trợ lý AI Đa phương thức NikeAI
<img src="docs/diagrams/fig4_agentic_nikeai.png" alt="Kiến trúc Agentic NikeAI" width="100%" />

#### Kiến trúc Triển khai Container & Giám sát (Observability)
<img src="docs/diagrams/fig9_deployment_observability.png" alt="Kiến trúc Triển khai Docker và Giám sát Prometheus Grafana" width="100%" />

</details>

---

## <img src="https://api.iconify.design/lucide/monitor.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Giao Diện Thực Tế

| Tìm kiếm & Lọc Thời gian thực (Elasticsearch) | Tư vấn & So sánh Sản phẩm bằng NikeAI |
| :---: | :---: |
| <img src="docs/report/screenshots/nike_search_live_results_verify.png" alt="Tìm kiếm Elasticsearch trực tiếp" width="100%" /> | <img src="docs/report/screenshots/nikeai_agentic_compare_verify.png" alt="So sánh sản phẩm với NikeAI" width="100%" /> |

| Thêm vào Giỏ hàng trực tiếp từ AI | Tài liệu API Chuẩn OpenAPI / Swagger |
| :---: | :---: |
| <img src="docs/report/screenshots/nikeai_cart_added_verify.png" alt="NikeAI thêm giỏ hàng tự động" width="100%" /> | <img src="docs/report/screenshots/swagger_ui_verified.png" alt="Tài liệu Swagger OpenAPI" width="100%" /> |

---

## <img src="https://api.iconify.design/lucide/boxes.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Danh Mục 12 Microservices

| Dịch vụ (Service) | Cổng | Cơ sở dữ liệu | Giao thức | Nhiệm vụ chính |
|---|---:|---|---|---|
| **Kong / Local Edge Proxy** | `4300` | — | HTTP | Cổng API hợp nhất, định tuyến, CORS, giới hạn lưu lượng, chuyển tiếp raw webhook |
| **Storefront BFF** | `4301` | — | HTTP → gRPC/RMQ | Tổng hợp API cho khách hàng, bộ đệm Redis HTTP, tài liệu Swagger |
| **Admin BFF** | `4302` | — | HTTP → gRPC/RMQ | Cổng quản trị phân quyền `@Roles('ADMIN')`, tổng hợp dữ liệu WMS/OMS không cache |
| **Identity Service** | `4101` | `identity_db` | HTTP + RMQ | Đăng ký, đăng nhập, phát hành RS256 JWT + JWKS, xoay vòng refresh token, Google OAuth |
| **Customer Service** | `4102` | `customer_db` | gRPC + RMQ | Hồ sơ người dùng, sổ địa chỉ, yêu thích, giỏ hàng lưu trữ, ví & sổ cái điểm thưởng |
| **Catalog Service** | `4103` | `catalog_db` | gRPC + RMQ | Sản phẩm, biến thể, danh mục, đánh giá, giá ưu đãi, đồng bộ tìm kiếm Elasticsearch |
| **Inventory Service (WMS)** | `4104` | `inventory_db` | gRPC + RMQ | Giữ kho có thời hạn (TTL), 5 ngăn tồn kho, kiểm định QC theo lô, cách ly RMA, FIFO |
| **Order Service (Saga Hub)** | `4105` | `order_db` | gRPC + RMQ | Điều phối Checkout Saga, vòng đời đơn hàng, tích hợp GHN, điều phối RMA Saga |
| **Payment Service** | `4106` | `payment_db` | gRPC + RMQ | Thanh toán Stripe PaymentIntent, COD, xử lý webhook chống lặp, hoàn tiền |
| **Promotion Service** | `4107` | `promotion_db` | gRPC + RMQ | Mã giảm giá theo phần trăm/số tiền cố định, giữ chỗ và đối soát giới hạn lượt dùng |
| **Notification Service** | `4108` | Phi trạng thái | RMQ Consumer | Gửi email giao dịch hướng sự kiện (xác thực tài khoản, xác nhận đơn, cập nhật RMA) |
| **AI Assistant (`NikeAI`)** | `4109` | Phi trạng thái | HTTP → gRPC | Tìm kiếm giày bằng hình ảnh và trợ lý tư vấn gọi công cụ tự động |

---

## <img src="https://api.iconify.design/lucide/wrench.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Các Bài Toán Kỹ Thuật Đã Giải Quyết

1. **Chống bán vượt tồn kho khi truy cập đồng thời cao:** Áp dụng khóa mức dòng PostgreSQL (`FOR UPDATE`) và cập nhật có điều kiện nguyên tử (`on_hand_qty - reserved_qty >= qty`) kèm worker tự động nhả chỗ hết hạn TTL — đã kiểm chứng với kịch bản 50 người mua đồng thời tranh chấp sản phẩm cuối cùng.
2. **Loại bỏ lỗi ghi kép (*Dual-Write*):** Áp dụng mẫu **Transactional Outbox** trong các dịch vụ thay đổi trạng thái (`inventory_outbox`, `catalog_outbox`, `order_outbox`) để đảm bảo ghi DB và phát sự kiện RabbitMQ luôn nhất quán mà không cần giao dịch 2 pha (2PC).
3. **Truy vết lô hàng & tuổi tồn kho không phá vỡ ranh giới Microservices:** Tách bộ đếm `on_hand_qty` thành 5 ngăn vận hành kết hợp bảng `inventory_batches` và `inventory_batch_allocations` (trừ lô theo FIFO), đồng thời ghép thông tin sản phẩm/size/màu bằng **API Composition** tại `admin-bff` (0 câu lệnh SQL nối chéo cơ sở dữ liệu).
4. **Hoàn tiền & thu hồi điểm thưởng chịu lỗi trong RMA Saga:** Xây dựng quy trình 4 bước có lưu mốc (*Hoàn tiền thanh toán → Cách ly hàng hoàn RMA → Thu hồi/cộng điểm thưởng an toàn không âm ví → Gửi thông báo*) cho phép chạy lại an toàn khi gặp sự cố mạng mà không bao giờ hoàn tiền 2 lần.
5. **Tăng cường bảo mật ứng dụng:** Xác thực JWT chữ ký bất đối xứng RS256 qua JWKS, chặn lỗ hổng IDOR trên đơn hàng/điểm thưởng, bảo vệ tra cứu đơn khách vãng lai bằng mã `checkout_ref` ngẫu nhiên mật mã học (`timingSafeEqual`), và xác thực chữ ký webhook Stripe/GHN.

---

## <img src="https://api.iconify.design/lucide/cpu.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Công Nghệ Sử Dụng

- **Backend:** NestJS, TypeScript, Node.js 24, PostgreSQL 16 (`pg`), RabbitMQ, gRPC (`@grpc/grpc-js`), Redis, Elasticsearch 8.15
- **Frontend:** React, Vite, Tailwind CSS, Ant Design, Zustand, Axios, Playwright E2E
- **Hạ tầng & Giám sát:** Docker Compose, Kong API Gateway, Prometheus, Grafana, GitHub Actions CI
- **Tích hợp bên thứ 3:** Stripe API, Giao Hàng Nhanh (GHN) API, Firebase Auth, Cloudinary, Google Gemini API

---

## <img src="https://api.iconify.design/lucide/terminal.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Hướng Dẫn Chạy Dự Án

### Yêu cầu môi trường
- **Node.js 24+** và **npm**
- **Docker & Docker Compose** (PostgreSQL 16, RabbitMQ, Redis, Elasticsearch, Prometheus, Grafana)

### 1. Tải mã nguồn & Tạo file cấu hình môi trường
```bash
git clone https://github.com/letrunghungprovip123/adidas_clone.git
cd adidas_clone

cp AdidasCloneBackEnd/.env.example AdidasCloneBackEnd/.env
cp AdidasCloneBackEnd/infra/docker/.env.example AdidasCloneBackEnd/infra/docker/.env.local
```

### 2. Khởi chạy hạ tầng Docker
```bash
cd AdidasCloneBackEnd
docker compose --env-file infra/docker/.env.local -f infra/docker/docker-compose.yml up -d postgres rabbitmq redis elasticsearch prometheus grafana
```

### 3. Cài đặt, Biên dịch & Khởi chạy 12 dịch vụ Backend
```bash
npm install
npm run build
npm run start:dev
```
- **Cổng API hợp nhất (Edge Proxy):** `http://localhost:4300`
- **Tài liệu Swagger Khách hàng:** `http://localhost:4301/api/docs`
- **Tài liệu Swagger Quản trị:** `http://localhost:4302/api/docs`

### 4. Khởi chạy Giao diện Khách hàng & Trang Quản trị
```bash
# Cửa sổ Terminal 2 — Trang Khách hàng (http://localhost:3001)
cd AdidasCloneFrontEnd && npm install && npm run dev

# Cửa sổ Terminal 3 — Trang Quản trị & Quản lý Kho WMS (http://localhost:3002)
cd Admin_Template && npm install && npm run dev
```

### 5. Chạy bộ Kiểm thử tự động
```bash
cd AdidasCloneBackEnd
npm test                           # 113+ bài test đơn vị, kiến trúc & bảo mật
npm run test:integration:inventory # Kiểm thử tích hợp PostgreSQL & RabbitMQ cho kho WMS & đồng thời
```

---

## <img src="https://api.iconify.design/lucide/folder-git-2.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Cấu Trúc Thư Mục

```text
.
├── AdidasCloneBackEnd/          # Monorepo NestJS (12 microservices, gRPC proto, migration SQL, kiểm thử)
│   ├── apps/                    # 8 dịch vụ nghiệp vụ + storefront-bff + admin-bff + ai-assistant-service
│   ├── libs/                    # Hợp đồng giao tiếp chung, bff-core, observability, service-clients
│   ├── infra/                   # Docker Compose, cấu hình Kong Gateway, Prometheus & Grafana
│   ├── scripts/                 # Script migration DB, nạp dữ liệu mẫu & điều phối chạy local
│   └── tests/                   # 113+ bài kiểm thử đơn vị, bảo mật, gRPC, PostgreSQL & RabbitMQ
├── AdidasCloneFrontEnd/         # Giao diện khách hàng (React + Vite + Tailwind + NikeAI)
├── Admin_Template/              # Giao diện quản trị (Đơn hàng, RMA, Thống kê & Quản Lý Kho 4 tab)
├── docs/
│   ├── diagrams/                # Bộ sơ đồ kiến trúc, ERD (55 bảng), Saga & hạ tầng độ phân giải cao
│   └── report/                  # Tài liệu thiết kế hệ thống & ảnh chụp kiểm chứng thực tế
└── .github/workflows/ci.yml     # Luồng CI kiểm tra chất lượng tự động trên GitHub Actions
```

---

## <img src="https://api.iconify.design/lucide/user.svg?color=%232563EB" width="20" height="20" align="absmiddle" /> Tác Giả

- **Lê Trung Hưng** — Sinh viên Kỹ thuật Phần mềm, Trường Đại học Tôn Đức Thắng (TDTU)
- **GitHub:** [@letrunghungprovip123](https://github.com/letrunghungprovip123)
