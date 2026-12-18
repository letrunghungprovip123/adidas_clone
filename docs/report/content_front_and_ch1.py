#!/usr/bin/env python3
"""
Front Matter + Chapter 1 (System Specification) for TDTU SOA Report.
Written in clear, natural software engineering prose with verified codebase facts.
"""

from docx.enum.text import WD_ALIGN_PARAGRAPH
from doc_helpers import (
    add_front_heading,
    add_chapter_heading,
    add_h2,
    add_h3,
    add_body,
    add_bullet,
    add_numbered_rule,
    add_fr_block,
    add_spec_table,
    add_figure_plate,
    add_toc_field_and_entries,
    add_list_entry,
    close_front_matter_section,
    format_paragraph_spacing,
    set_run_font,
)


def _add_signature_block(doc, authors: list[tuple[str, str]], date_line="Ho Chi Minh City, 30th November 2026."):
    p_dt = doc.add_paragraph()
    format_paragraph_spacing(p_dt, before_pt=14, after_pt=2, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT, keep_with_next=True)
    r_dt = p_dt.add_run(date_line)
    set_run_font(r_dt, "Times New Roman", 13.0, italic=True)

    p_au = doc.add_paragraph()
    format_paragraph_spacing(p_au, before_pt=2, after_pt=1, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT, keep_with_next=True)
    r_au = p_au.add_run("Authors")
    set_run_font(r_au, "Times New Roman", 13.0, bold=True)

    p_sub = doc.add_paragraph()
    format_paragraph_spacing(p_sub, before_pt=0, after_pt=16, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT, keep_with_next=True)
    r_sub = p_sub.add_run("(Signature and full name)")
    set_run_font(r_sub, "Times New Roman", 12.0, italic=True)

    for full_name, sid in authors:
        p_nm = doc.add_paragraph()
        format_paragraph_spacing(p_nm, before_pt=10, after_pt=2, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT)
        r_nm = p_nm.add_run(f"{full_name} ({sid})")
        set_run_font(r_nm, "Times New Roman", 13.0, bold=True)


def build_front_matter(doc, authors: list[tuple[str, str]], advisor: str):
    # 1. ACKNOWLEDGEMENT
    add_front_heading(doc, "ACKNOWLEDGEMENT", page_break=False)
    add_body(
        doc,
        f"We would like to thank Ton Duc Thang University and the Faculty of Information Technology for providing "
        f"the academic environment and computing resources needed to complete this project. In particular, we thank "
        f"our instructor, {advisor}, for his clear lectures and practical feedback throughout the Service Oriented "
        f"Architecture course. His guidance on service boundaries, message-driven integration, and failure handling "
        f"helped us turn theoretical patterns into a working distributed system."
    )
    add_body(
        doc,
        "This report documents our own design and implementation work carried out during the semester. We take full "
        "responsibility for the architectural decisions, source code, and verification results presented in the "
        "following chapters."
    )
    _add_signature_block(doc, authors)

    # 2. DECLARATION OF AUTHORSHIP
    add_front_heading(doc, "DECLARATION OF AUTHORSHIP", page_break=True)
    add_body(
        doc,
        f"We hereby declare that this report and the accompanying software system are our own work, completed under "
        f"the supervision of {advisor}. All architectural diagrams, database schemas, service implementations, and "
        f"test results described here correspond directly to our project implementation."
    )
    add_body(
        doc,
        "Published books, protocol standards, and official framework documentation consulted during development are "
        "listed in the References section. We accept full responsibility for the integrity and originality of this "
        "submission."
    )
    _add_signature_block(doc, authors)

    # 3. TEACHER'S CONFIRMATION AND ASSESSMENT SECTION
    add_front_heading(doc, "TEACHER'S CONFIRMATION AND ASSESSMENT SECTION", page_break=True)
    add_body(doc, "**Instructor Confirmation**", before_pt=8, after_pt=4, align=WD_ALIGN_PARAGRAPH.LEFT)
    for _ in range(5):
        add_body(doc, "_" * 82, before_pt=4, after_pt=4, align=WD_ALIGN_PARAGRAPH.LEFT)

    p_ins = doc.add_paragraph()
    format_paragraph_spacing(p_ins, before_pt=12, after_pt=18, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT)
    r_ins = p_ins.add_run("Ho Chi Minh City, ...... November 2026\nInstructor (Signature and full name)")
    set_run_font(r_ins, "Times New Roman", 12.5, italic=True)

    add_body(doc, "**Examiner Evaluation**", before_pt=8, after_pt=4, align=WD_ALIGN_PARAGRAPH.LEFT)
    for _ in range(5):
        add_body(doc, "_" * 82, before_pt=4, after_pt=4, align=WD_ALIGN_PARAGRAPH.LEFT)

    p_ex = doc.add_paragraph()
    format_paragraph_spacing(p_ex, before_pt=12, after_pt=8, line_mult=1.2, align=WD_ALIGN_PARAGRAPH.RIGHT)
    r_ex = p_ex.add_run("Ho Chi Minh City, ...... November 2026\nExaminer (Signature and full name)")
    set_run_font(r_ex, "Times New Roman", 12.5, italic=True)

    # 4. SUMMARY
    add_front_heading(doc, "SUMMARY", page_break=True)
    add_body(
        doc,
        "This report presents the design and implementation of the **Nike Digital Commerce Platform**, a distributed "
        "retail and order management system built with Service Oriented Architecture (SOA) principles. All external "
        "client requests enter through a Kong 3.8 API Gateway (`:4300`), which handles rate limiting, request size "
        "checks, correlation IDs, and header sanitization. Behind Kong, two Backend-for-Frontend services "
        "(`storefront-bff` and `admin-bff`) and a separate conversational shopping assistant (`ai-assistant-service`) "
        "coordinate calls to internal services."
    )
    add_body(
        doc,
        "Business logic is divided across eight internal NestJS microservices: `identity-service`, "
        "`customer-service`, `catalog-service`, `inventory-service`, `order-service`, `payment-service`, "
        "`promotion-service`, and `notification-service`. Synchronous internal calls use Protocol Buffers over gRPC "
        "(`:50052` to `:50057`), while domain events and email notifications travel over RabbitMQ backed by "
        "transactional outbox and inbox tables. Each stateful service owns its own PostgreSQL 16 database, giving "
        "seven isolated databases with 53 tables and 34 intra-database foreign keys. Elasticsearch 8.15 supports "
        "faceted product search, and Redis 7 stores sliding-window rate counters and cached catalog responses."
    )
    add_body(
        doc,
        "Checkout and post-delivery Return Merchandise Authorization (RMA) workflows are coordinated by `order-service` "
        "using idempotent holds, reverse-order compensation on failure, and checkpointed refund settlement. The "
        "conversational assistant connects Google Gemini to nine live domain tools supporting text inquiries and "
        "visual shoe search from uploaded images alongside item comparison, footwear sizing, voucher lookup, order "
        "tracking, and cart additions, with a rule-based fallback router when external model calls fail. The full "
        "stack runs across 19 Docker containers monitored by Prometheus and Grafana and is verified by 33 automated "
        "backend suites and 6 browser end-to-end suites."
    )

    # 5. TABLE OF CONTENTS
    add_front_heading(doc, "TABLE OF CONTENTS", page_break=True)
    toc_entries = [
        (1, "CHAPTER 1. SYSTEM SPECIFICATION", "1"),
        (2, "1.1 Purpose and Scope", "1"),
        (2, "1.2 System Actors and Responsibilities", "2"),
        (2, "1.3 High-Level System Context and Technology Stack", "4"),
        (2, "1.4 Key Business Rules", "9"),
        (2, "1.5 Functional Requirements and Acceptance Criteria", "12"),
        (2, "1.6 Non-Functional Requirements", "21"),
        (1, "CHAPTER 2. DISTRIBUTED SAGAS AND CONVERSATIONAL ASSISTANT", "23"),
        (2, "2.1 Distributed Transaction Coordination Principles", "23"),
        (2, "2.2 Checkout and Inventory Reservation Saga", "24"),
        (2, "2.3 Multi-Service RMA Return and Refund Settlement Saga", "27"),
        (2, "2.4 Conversational Shopping Concierge (NikeAI)", "29"),
        (1, "CHAPTER 3. USE CASE MODELING", "33"),
        (2, "3.1 Actor Generalization and System Boundary", "33"),
        (2, "3.2 System Use Case Diagram", "34"),
        (2, "3.3 Use Case Traceability Matrix", "36"),
        (1, "CHAPTER 4. LOGICAL ENTITY RELATIONSHIP DESIGN", "39"),
        (2, "4.1 Bounded Context Ownership and Reference Semantics", "39"),
        (2, "4.2 Multi-Context Logical Entity Relationship Diagram", "40"),
        (2, "4.3 Cross-Service Event Projections and Consistency Model", "42"),
        (1, "CHAPTER 5. PHYSICAL DATABASE SPECIFICATION", "44"),
        (2, "5.1 Relational Storage Conventions and Reliability Tables", "44"),
        (2, "5.2 Core Commerce Schemas (Order, Inventory, Payment, Promotion)", "45"),
        (2, "5.3 Identity, Customer, and Catalog Physical Schemas", "49"),
        (1, "CHAPTER 6. DEPLOYMENT, OBSERVABILITY, AND VERIFICATION", "53"),
        (2, "6.1 Containerized Runtime Topology and Persistent Volumes", "53"),
        (2, "6.2 Metrics Collection, Dashboards, and Request Correlation", "57"),
        (2, "6.3 Automated Integration and Saga Verification", "58"),
        (2, "6.4 Storefront, OpenAPI, and Conversational UI Verification", "61"),
        (1, "CHAPTER 7. CONCLUSION AND FUTURE DIRECTIONS", "64"),
        (2, "7.1 Summary of Engineering Results", "64"),
        (2, "7.2 Architectural Trade-Offs and Current Limitations", "65"),
        (2, "7.3 Future Engineering Roadmap", "65"),
        (1, "REFERENCES", "67"),
    ]
    add_toc_field_and_entries(doc, toc_entries)

    # 6. LIST OF FIGURES
    add_front_heading(doc, "LIST OF FIGURES", page_break=True)
    figures = [
        ("Figure 1. High-Level System Context and Microservices Topology", "5"),
        ("Figure 2. Distributed Checkout and Inventory Reservation Saga (UML Sequence)", "25"),
        ("Figure 3. Multi-Service RMA Return and Refund Settlement Saga (UML Sequence)", "28"),
        ("Figure 4. Conversational Shopping Concierge (NikeAI) Component Architecture", "30"),
        ("Figure 5. System-Wide UML Use Case Diagram (24 Use Cases)", "35"),
        ("Figure 6. Logical Entity Relationship Diagram Across Seven Bounded Contexts", "41"),
        ("Figure 7. Physical Database Schema Part 1: Order, Inventory, Payment, and Promotion", "46"),
        ("Figure 8. Physical Database Schema Part 2: Identity, Customer, and Catalog", "50"),
        ("Figure 9. Containerized Deployment and Observability Topology (19 Containers)", "54"),
        ("Figure 10. OpenAPI Gateway Documentation and Administrative Analytics Verification", "61"),
        ("Figure 11. Real-Time Faceted Search Overlay Backed by Elasticsearch", "62"),
        ("Figure 12. Multi-Product Comparison Card Rendered by NikeAI", "62"),
        ("Figure 13. Conversational Variant Selection and Direct Cart Addition in NikeAI", "63"),
    ]
    for lbl, pg in figures:
        add_list_entry(doc, lbl, pg)

    # 7. LIST OF TABLES
    add_front_heading(doc, "LIST OF TABLES", page_break=False)
    tables = [
        ("Table 1.1. System Actor Catalog and Trust Boundaries", "3"),
        ("Table 1.2. Edge, BFF, Assistant, and Domain Microservice Catalog", "6"),
        ("Table 1.3. Inter-Service Communication Protocols and Security Controls", "8"),
        ("Table 2.1. NikeAI Domain Tool Registry and Structured UI Card Contracts", "31"),
        ("Table 3.1. Use Case Traceability Matrix (UC-01 to UC-24)", "36"),
        ("Table 4.1. Bounded Context Data Ownership and Logical Cross-Service References", "42"),
        ("Table 5.1. Core Commerce Physical Database Summary (24 Tables, 12 Foreign Keys)", "47"),
        ("Table 5.2. Identity, Customer, and Catalog Physical Summary (29 Tables, 22 Foreign Keys)", "51"),
        ("Table 6.1. Container Runtime, Network Port, Readiness, and Volume Matrix", "55"),
        ("Table 6.2. Automated Verification Coverage Across 33 Backend Suites and 6 Browser Suites", "59"),
    ]
    for lbl, pg in tables:
        add_list_entry(doc, lbl, pg)

    close_front_matter_section(doc)


def build_chapter_1(doc, diagrams_dir: str):
    add_chapter_heading(doc, 1, "SYSTEM SPECIFICATION", first_chapter=True)

    # 1.1 Purpose and Scope
    add_h2(doc, "1.1", "Purpose and Scope")
    add_body(
        doc,
        "Footwear e-commerce workloads are uneven by nature. Product browsing and search generate high read volume "
        "all day, while limited-stock releases, voucher redemptions, and checkout spikes put heavy write contention "
        "on inventory and order rows. Placing all of those workloads inside one shared database quickly leads to lock "
        "waits between catalog queries and checkout transactions. To avoid that bottleneck, the **Nike Digital "
        "Commerce Platform** splits retail operations into independent microservices aligned with Domain-Driven "
        "Design (DDD) bounded contexts."
    )
    add_body(
        doc,
        "The system supports three user-facing interfaces: the Customer Storefront web application, the Operations "
        "Admin Portal, and the embedded NikeAI Shopping Concierge. Together with the backend services, the platform "
        "covers eight functional areas:"
    )
    add_bullet(doc, "Identity and Access Management", "Account registration, Google social sign-in through Firebase OAuth, email verification, password reset challenges, 30-day rotating refresh sessions, and `RS256` JWT issuance with public JWKS discovery.")
    add_bullet(doc, "Product Catalog and Search", "Nested category trees, multi-variant SKUs (size, color, price, images), purchase-verified customer reviews, and full-text faceted search backed by Elasticsearch.")
    add_bullet(doc, "Customer Profile, Cart, and Loyalty", "Session-based guest carts and persistent member carts with login merge, delivery address books mapped to Vietnam administrative divisions, wishlists, and an append-only loyalty point ledger.")
    add_bullet(doc, "Checkout and Inventory Reservation", "Server-side order pricing quotes, live Giao Hang Nhanh (GHN) shipping fee calculation, row-locked stock holds with a 15-minute expiration window, and support for both member and guest checkout.")
    add_bullet(doc, "Payments and Promotions", "Cash-on-Delivery (COD) and Stripe card payment intents, HMAC-verified payment and shipping webhooks, and percentage or fixed-amount discount coupons with quota holds.")
    add_bullet(doc, "Post-Purchase Returns (RMA)", "Partial or full item return requests within 14 days of delivery for members and verified guests, warehouse inspection workflows, automated stock restocking, refund execution, and loyalty point reconciliation.")
    add_bullet(doc, "Conversational Shopping Concierge (NikeAI)", "A dedicated multimodal assistant connecting Google Gemini vision and tool calling to live catalog, inventory, promotion, order, loyalty, and cart services for text queries and visual shoe search from uploaded photos, backed by a rule-based fallback router.")
    add_bullet(doc, "Back-Office Operations and Analytics", "Admin management for products, Cloudinary image uploads, warehouse stock adjustments, coupons, order fulfillment statuses, review moderation, and SQL-aggregated revenue and order analytics.")

    # 1.2 Actors
    add_h2(doc, "1.2", "System Actors and Responsibilities")
    add_body(
        doc,
        "Three human roles and six external systems interact with the platform. On the storefront side, "
        "`Registered Member` extends `Guest Customer`: a signed-in member keeps every guest capability (browsing, "
        "cart management, checkout, and contact-verified order lookup) and gains profile management, saved addresses, "
        "wishlists, loyalty points, and verified product reviews. `Operations Administrator` is a separate back-office "
        "role whose token must carry the `ADMIN` role in `identity_accounts.roles` before `admin-bff` forwards any "
        "management request."
    )

    actor_rows = [
        [
            "**Guest Customer**",
            "Primary Human",
            "Storefront SPA via Kong (`:4300` -> `storefront-bff :4301` & `ai-assistant-service :4109`)",
            "Browses catalog, runs faceted search, manages session cart (`X-Session-Id`), quotes shipping fees, places guest orders, looks up or cancels orders via contact verification, submits guest RMA returns, and queries NikeAI by text or uploaded shoe photo."
        ],
        [
            "**Registered Member**",
            "Primary Human (inherits Guest)",
            "Storefront SPA with `RS256` Bearer JWT (`CUSTOMER` role)",
            "Merges guest cart at sign-in, edits profile and delivery addresses, maintains wishlists, earns and redeems loyalty points, writes verified reviews, and tracks member orders in Storefront and NikeAI."
        ],
        [
            "**Operations Administrator**",
            "Primary Human",
            "Admin Portal SPA with `RS256` Bearer JWT (`ADMIN` role -> `admin-bff :4302`)",
            "Creates and updates categories, products, variants, prices, and Cloudinary images; adjusts warehouse stock; manages coupons; updates order statuses; approves, receives, and settles RMA returns; moderates reviews; views analytics."
        ],
        [
            "**Google Gemini API**",
            "External System",
            "Outbound HTTPS from `ai-assistant-service` (`gemini-flash-lite-latest`)",
            "Runs multimodal vision analysis and multi-step tool calling (up to 3 steps per turn) across nine domain tools to compose bilingual shopping replies, visual shoe matches, comparisons, and sizing advice."
        ],
        [
            "**Firebase Auth**",
            "External System",
            "Outbound HTTPS token verification from `identity-service`",
            "Verifies Google OAuth identity tokens during social login before linking or creating an internal `identity_accounts` record."
        ],
        [
            "**Stripe Payment API**",
            "External System",
            "Outbound HTTPS from `payment-service`; inbound `POST /api/v1/webhooks/stripe`",
            "Creates and cancels card PaymentIntents, executes partial or full RMA refunds, and sends signed settlement webhooks."
        ],
        [
            "**GHN Logistics API**",
            "External System",
            "Outbound HTTPS from `order-service`; inbound `POST /api/v1/webhooks/ghn`",
            "Provides Vietnam province, district, and ward directory data, calculates carrier shipping fees, and posts parcel delivery status updates."
        ],
        [
            "**Cloudinary Media CDN**",
            "External System",
            "Outbound multipart HTTPS upload from `admin-bff`",
            "Stores and serves product gallery images uploaded by administrators (capped at 10 MB per upload request)."
        ],
        [
            "**SMTP Mail Server**",
            "External System",
            "Outbound SMTP (`:587`) from `notification-service`",
            "Delivers welcome messages, email verification challenges, password reset links, order confirmations, and RMA status updates."
        ],
    ]
    add_spec_table(
        doc,
        "Table 1.1",
        "System Actor Catalog and Trust Boundaries",
        ["Actor", "Classification", "Entry Channel / Protocol", "Core Responsibilities"],
        actor_rows,
        [3.1, 2.3, 3.8, 6.3],
        font_size=10.0,
    )

    # 1.3 System Context & Tech Stack
    add_h2(doc, "1.3", "High-Level System Context and Technology Stack")
    add_h3(doc, "1.3.1", "Architectural Layers and Perimeter Routing")
    add_body(
        doc,
        "The platform is organized into five layers: Client Web Applications, Edge API Gateway, BFF and AI "
        "Composition Services, Internal Domain Microservices, and Data and Messaging Infrastructure. **Figure 1** "
        "shows the complete topology, network ports, synchronous gRPC channels, asynchronous RabbitMQ flows, and "
        "external cloud integrations."
    )

    add_figure_plate(
        doc,
        1,
        "High-Level System Context and Microservices Topology",
        f"{diagrams_dir}/fig1_system_context.png",
        landscape=True,
    )

    add_body(
        doc,
        "All client HTTP traffic enters through `edge-gateway`, a Kong 3.8 instance running in declarative DB-less "
        "mode on port `:4300` (with internal health and Prometheus metrics on `:8100`). Kong applies CORS rules, "
        "attaches an `X-Correlation-Id` header to every request, and strips any client-supplied internal actor "
        "headers so external callers cannot impersonate upstream services. Route-level plugins enforce Redis-backed "
        "rate limits (`25 req/min` on `/api/v1/ai/chat`, `20 req/min` on login and credential routes, and "
        "`120 req/min` on general session, admin, and webhook routes) along with request body caps (`3 MB` for multimodal chat "
        "payloads and `10 MB` for product image uploads)."
    )
    add_body(
        doc,
        "Behind Kong, API composition is split across three stateless NestJS services: `storefront-bff` (`:4301`), "
        "`admin-bff` (`:4302`), and `ai-assistant-service` (`:4109`). We separated these three entry services "
        "because their traffic patterns and security rules differ sharply. Storefront browsing benefits from "
        "short-lived Redis response caching, whereas admin mutations require role checks and cache invalidation. "
        "Meanwhile, `ai-assistant-service` waits on external LLM calls that can take several seconds; isolating it "
        "in its own Node.js process prevents slow model responses from starving storefront checkout requests. All "
        "three services verify `RS256` access tokens locally using public keys fetched every 5 minutes from "
        "`identity-service` (`/.well-known/jwks.json`)."
    )

    svc_rows = [
        ["`edge-gateway`", "Edge Gateway", "Host `:4300->8000`, `:8100`", "Stateless (Redis rate counters)", "Declarative Kong 3.8 ingress, CORS, correlation IDs, header sanitization, body size caps, rate limiting."],
        ["`storefront-bff`", "Storefront BFF", "Internal HTTP `:4301`", "Redis HTTP cache (`:6379`)", "Customer API aggregation for auth, catalog, cart, profile, checkout, shipping, promotions, and webhooks."],
        ["`admin-bff`", "Admin BFF", "Internal HTTP `:4302`", "Cloudinary CDN + cache invalidation", "Admin-only (`ADMIN` role) endpoints for catalog CRUD, stock adjustments, orders, RMA, coupons, and analytics."],
        ["`ai-assistant-service`", "AI Concierge", "Internal HTTP `:4109`", "Stateless (calls domain gRPC/HTTP)", "NikeAI assistant running Vercel AI SDK with Gemini Vision (`gemini-flash-lite-latest`), 9 tools (including visual search), and fallback routing."],
        ["`identity-service`", "Domain Service", "Internal HTTP `:4101`", "PostgreSQL `identity_db` (6 tables)", "`scrypt` password auth, Firebase OAuth, email/reset challenges, 30-day refresh rotation, `RS256` JWT & JWKS."],
        ["`customer-service`", "Domain Service", "HTTP `:4102`, gRPC `:50052`", "PostgreSQL `customer_db` (12 tables)", "Member profiles, delivery addresses, guest and member carts, wishlists, loyalty holds, and immutable ledger."],
        ["`catalog-service`", "Domain Service", "HTTP `:4103`, gRPC `:50053`", "PostgreSQL `catalog_db` (11 tables) + ES `:9200`", "Categories, products, SKU variants, galleries, verified reviews, local stock projection, and Elasticsearch sync."],
        ["`inventory-service`", "Domain Service", "HTTP `:4104`, gRPC `:50054`", "PostgreSQL `inventory_db` (6 tables)", "Warehouse stock (`on_hand_qty`, `reserved_qty`), row-locked 15-minute checkout holds, commits, releases, restocks."],
        ["`order-service`", "Domain Service", "HTTP `:4105`, gRPC `:50055`", "PostgreSQL `order_db` (8 tables)", "Checkout and RMA saga coordinator, order quotes, GHN shipping integration, guest order lookup, return workflow."],
        ["`payment-service`", "Domain Service", "HTTP `:4106`, gRPC `:50056`", "PostgreSQL `payment_db` (6 tables)", "COD and Stripe PaymentIntent lifecycle, webhook HMAC verification, idempotent refunds, settlement events."],
        ["`promotion-service`", "Domain Service", "HTTP `:4107`, gRPC `:50057`", "PostgreSQL `promotion_db` (4 tables)", "Percentage (basis points) and fixed-amount coupons, usage limits, optimistic locking, and checkout holds."],
        ["`notification-service`", "Domain Service", "HTTP `:4108`, AMQP consumer", "Stateless (RabbitMQ + SMTP)", "Consumes domain events from RabbitMQ with retry and dead-letter queues to send HTML transactional emails."],
    ]
    add_spec_table(
        doc,
        "Table 1.2",
        "Edge, BFF, Assistant, and Domain Microservice Catalog",
        ["Service Name", "Tier", "Network Ports", "Owned State / Storage", "Primary Responsibility"],
        svc_rows,
        [3.0, 2.1, 2.7, 3.1, 4.6],
        font_size=9.5,
    )

    comm_rows = [
        ["North-South Public API", "HTTPS / HTTP 1.1 JSON", "Clients -> `edge-gateway :4300` -> BFFs / AI", "CORS policy, Redis sliding-window rate limits, payload caps, stripping spoofed internal headers."],
        ["East-West Synchronous RPC", "gRPC over HTTP/2 (Protobuf)", "BFFs & `order-service` -> `:50052..:50057`", "Typed `.proto` contracts, caller actor propagation, internal service token verification, 3s to 5s RPC timeouts."],
        ["Identity & JWKS Discovery", "HTTP 1.1 JSON (`RS256`)", "BFFs & AI -> `identity-service :4101`", "Public key discovery via `GET /.well-known/jwks.json` cached for 5 minutes; private signing key stays in `identity-service`."],
        ["Asynchronous Event Bus", "AMQP 0-9-1 (`RabbitMQ :5672`)", "Outbox Publishers -> Queue Consumers", "Transactional outbox tables, consumer inbox deduplication by event ID, bounded retries, and dead-letter queues."],
        ["External Webhooks", "HTTPS POST + Raw Body HMAC", "Stripe / GHN -> `:4300/api/v1/webhooks/*`", "`Stripe-Signature` HMAC-SHA256 verification and replay deduplication in `payment_webhook_events` and `order_inbox`."],
    ]
    add_spec_table(
        doc,
        "Table 1.3",
        "Inter-Service Communication Protocols and Security Controls",
        ["Interaction Plane", "Protocol", "Participating Nodes", "Reliability & Security Mechanism"],
        comm_rows,
        [3.1, 2.9, 3.7, 5.8],
        font_size=10.0,
    )

    add_h3(doc, "1.3.2", "Technology Stack")
    add_body(
        doc,
        "The client applications, backend microservices, data stores, and observability tools use the following "
        "software versions:"
    )
    add_bullet(doc, "Storefront & Admin Clients", "React 19 (Storefront SPA) and React 18 (Admin Portal), built with Vite, Tailwind CSS 4, Ant Design 5, TanStack Query 5, Zustand 5, ApexCharts, and Stripe.js.")
    add_bullet(doc, "Backend Runtime & Frameworks", "Node.js 24 (Alpine Linux containers), TypeScript, NestJS, gRPC (`@grpc/grpc-js`) with Protocol Buffers (`proto3`), and Vercel AI SDK (`ai`) integrated with Google Gemini (`gemini-flash-lite-latest`).")
    add_bullet(doc, "API Gateway & Security", "Kong Gateway 3.8 (DB-less declarative mode), asymmetric `RS256` JSON Web Tokens, JWKS key discovery, `scrypt` password key derivation, and Firebase Admin OAuth verification.")
    add_bullet(doc, "Data Stores & Messaging", "PostgreSQL 16 (7 isolated databases), Elasticsearch 8.15 (full-text and faceted search), RabbitMQ 3 with Management plugin (AMQP event broker), and Redis 7 Alpine (rate-limit counters and HTTP cache).")
    add_bullet(doc, "Observability & Testing", "Prometheus 2.54, Grafana 11.1, Kibana 8.15, W3C `traceparent` correlation logging, Node.js integration test runner (33 suites), and Playwright 1.65 for browser verification.")

    # 1.4 Key Business Rules
    add_h2(doc, "1.4", "Key Business Rules")
    add_body(
        doc,
        "Each microservice enforces its own domain rules in application logic and backs them with PostgreSQL `CHECK` "
        "constraints, unique indexes, and triggers so concurrent requests cannot corrupt inventory or financial records."
    )

    add_h3(doc, "1.4.1", "Identity, Authentication, and Session Governance")
    add_numbered_rule(doc, 1, "Account Uniqueness and Password Storage", [
        "Normalized email addresses (`LOWER(email)`) are unique across `identity_accounts`. Roles are restricted to `CUSTOMER` and `ADMIN`.",
        "Passwords require at least 8 characters and are hashed with `scrypt` (`N=32768, r=8, p=1`) and verified with constant-time comparison. Login requests for unknown emails still run a dummy `scrypt` digest so response timing does not leak registered addresses.",
        "New email accounts start unverified (`email_verified_at = NULL`) and receive a single-use SHA-256 hashed token in `identity_challenges`.",
    ])
    add_numbered_rule(doc, 2, "Token Rotation and Brute-Force Protection", [
        "`identity-service` signs short-lived `RS256` access tokens and 30-day refresh sessions (`identity_refresh_sessions`) grouped by `family_id`.",
        "Refreshing a session links the old row to its replacement (`replaced_by`); presenting a previously rotated token revokes the entire `family_id`.",
        "Repeated failed login attempts increment `identity_login_throttles` and block further attempts until `blocked_until` expires.",
    ])

    add_h3(doc, "1.4.2", "Monetary Precision, Pricing, and Promotional Rules")
    add_numbered_rule(doc, 3, "Integer Minor-Unit Monetary Storage", [
        "All monetary columns (`unit_price_minor`, `subtotal_minor`, `discount_minor`, `shipping_fee_minor`, `payable_minor`, `amount_minor`, `refund_minor`) use 64-bit signed integers (`BIGINT`) in minor `VND` units to avoid binary floating-point rounding errors.",
        "Percentage coupons store discount rates in integer basis points (`percent_bps` from `1` to `10000`, where `1000` equals `10.00%`), bounded by optional `max_discount_minor` and `min_order_minor` rules.",
    ])
    add_numbered_rule(doc, 4, "Coupon Quota Reservation and Concurrency", [
        "Applying a voucher during checkout creates a `promotion_holds` record after checking `status = 'ACTIVE'`, validity dates, global `usage_limit`, and `per_customer_limit`.",
        "Administrative edits to `promotion_coupons` check `expected_version` (optimistic locking) so concurrent updates cannot overwrite `reserved_count` or `redeemed_count`.",
    ])

    add_h3(doc, "1.4.3", "Inventory Reservation and Stock Integrity")
    add_numbered_rule(doc, 5, "Row-Locked Holds and Stock Ledger", [
        "`inventory_stock` enforces `CHECK (on_hand_qty >= 0)` and `CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty)`.",
        "Sellable quantity equals `on_hand_qty - reserved_qty`. Multi-item reservations sort `variant_id` in ascending order before acquiring row locks, preventing deadlocks when two buyers check out overlapping items at the same time.",
        "Checkout holds default to a 15-minute TTL (`900` seconds, configurable between `60` and `1800` seconds) and release automatically if payment expires or is cancelled.",
        "Every stock change writes an audit row in `inventory_stock_movements` requiring a non-zero delta (`delta_on_hand <> 0 OR delta_reserved <> 0`) and a unique `idempotency_key`.",
    ])

    add_h3(doc, "1.4.4", "Order Lifecycle, Guest Checkout, and Return Rules (RMA)")
    add_numbered_rule(doc, 6, "Member and Guest Orders", [
        "`orders.customer_id` is nullable (`BIGINT NULL`): member orders link to `customer_id`, while guest orders store `contact_email`, `contact_phone`, and a JSONB `shipping_address` snapshot.",
        "Guest order lookup and pre-shipment cancellation require both the order identifier and matching contact email or phone.",
        "`order_items` copies `product_name`, `sku`, `size`, `color`, and `unit_price_minor` at purchase time so later catalog edits do not change past invoices.",
    ])
    add_numbered_rule(doc, 7, "RMA Window, Refund Methods, and Settlement States", [
        "Customers may submit return requests (`order_returns`) only for `DELIVERED` orders within **14 days** of delivery, and requested quantities cannot exceed remaining unreturned units on each line item.",
        "Card orders refund via `STRIPE_REFUND`. Guest COD returns require `BANK_TRANSFER` (since guests have no member wallet), whereas member COD returns let the buyer choose `BANK_TRANSFER` or `LOYALTY_CREDIT`.",
        "Return status follows `REQUESTED -> APPROVED -> RECEIVED -> REFUNDED` (or `REJECTED` when declined during review).",
    ])

    add_h3(doc, "1.4.5", "Append-Only Loyalty Ledger and Conversational Assistant Guardrails")
    add_numbered_rule(doc, 8, "Loyalty Earning, Redemption, and Immutable Ledger", [
        "When a member order reaches `DELIVERED`, the member earns `1%` (`100 bps`) of net merchandise paid (`subtotal_minor - discount_minor - loyalty_discount_minor`). Point redemption value is configurable (`1 VND` per point by default).",
        "`loyalty_ledger` is protected by the `customer_immutable_ledger` trigger (`BEFORE UPDATE OR DELETE`), which rejects any modification or deletion. Point redemptions, refunds, and clawbacks always insert new compensating rows linked via `related_entry_id`.",
    ])
    add_numbered_rule(doc, 9, "Conversational Assistant Guardrails", [
        "`POST /api/v1/ai/chat` caps user messages at `500` characters, conversation history at `10` text-only turns, tool-calling depth at `3` steps, and total execution time at `22` seconds (`25 req/min` per client).",
        "Multimodal image inputs accept only `JPEG`, `PNG`, and `WebP` payloads up to `1.5 MB` decoded, checked against binary file magic bytes. Text input is optional when an image is attached, and Base64 image data is never written to logs or re-transmitted in follow-up history turns.",
        "Product prices, available sizes, and voucher codes shown in chat cards come directly from live domain service responses, preventing the model from inventing SKUs or discounts.",
        "When the external LLM times out or returns an error, the assistant switches to its rule-based fallback router so shoppers still receive accurate catalog, size, and order answers.",
    ])

    # 1.5 Functional Requirements
    add_h2(doc, "1.5", "Functional Requirements and Acceptance Criteria")
    add_body(
        doc,
        "Functional requirements are organized into nine modules (`FR-1` through `FR-9`). Each item lists its "
        "acceptance criteria (`AC`), the public HTTP route exposed at Kong (`:4300`), and the downstream service "
        "contract."
    )

    add_h3(doc, "FR-1", "Identity and Session Management")
    add_fr_block(
        doc, "FR-1.1", "Register Member Account and Send Verification Challenge",
        "New shoppers register with email, password, and full name, creating an account, a customer profile, and queued welcome and verification emails.",
        [
            ("AC1.1.1", "Validates email syntax and minimum 8-character password; returns `409 Conflict` if `LOWER(email)` already exists."),
            ("AC1.1.2", "Stores the `scrypt` password hash in `identity_accounts` with role `CUSTOMER`, queues welcome and verification events in `identity_outbox`, and creates a profile in `customer-service`."),
            ("AC1.1.3", "Returns an `RS256` access token and a 30-day refresh token."),
        ],
        "`POST /api/v1/auth/signup`",
        "`identity-service :4101` -> `CustomerGrpcService.EnsureProfile` & RabbitMQ notification events",
    )
    add_fr_block(
        doc, "FR-1.2", "Sign In with Password or Google OAuth",
        "Users sign in using email and password or a Firebase Google ID token to obtain `RS256` credentials.",
        [
            ("AC1.2.1", "Verifies the `scrypt` password digest in constant time or validates the Firebase OAuth token signature."),
            ("AC1.2.2", "Checks `identity_login_throttles` before authentication and logs outcomes in `identity_audit`."),
            ("AC1.2.3", "Issues a signed JWT containing `sub`, `email`, `roles`, and `token_version`, verifiable via `GET /.well-known/jwks.json`."),
        ],
        "`POST /api/v1/auth/login`, `POST /api/v1/auth/social-login`",
        "`identity-service :4101` (Kong rate limit: `20 req/min`)",
    )
    add_fr_block(
        doc, "FR-1.3", "Rotate Refresh Sessions, Verify Email, and Reset Password",
        "Users rotate refresh tokens to extend sessions, confirm email ownership, or reset forgotten passwords.",
        [
            ("AC1.3.1", "Refresh rotation marks `replaced_by` on the current `identity_refresh_sessions` row and issues a new token in the same `family_id`."),
            ("AC1.3.2", "Presenting an already rotated refresh token revokes every session in that `family_id` and returns `401 Unauthorized`."),
            ("AC1.3.3", "Email verification and password reset check SHA-256 `token_hash` and `expires_at` in `identity_challenges`, incrementing `token_version` on password change."),
        ],
        "`POST /api/v1/auth/refresh`, `POST /api/v1/auth/email-verification/confirm`, `POST /api/v1/auth/password-reset/confirm`",
        "`identity-service :4101` -> RabbitMQ password reset email",
    )

    add_h3(doc, "FR-2", "Product Catalog, Faceted Search, and Verified Reviews")
    add_fr_block(
        doc, "FR-2.1", "Browse Categories, Product Listings, and Variant Availability",
        "Shoppers browse nested categories, paginated product lists, and per-size/color stock counts.",
        [
            ("AC2.1.1", "Supports pagination (`page`, `limit`), sorting (`newest`, `price_asc`, `price_desc`), `gender`, and `category_id` filtering."),
            ("AC2.1.2", "Caches public catalog responses in Redis at `storefront-bff` and clears affected keys when an admin edits catalog data."),
            ("AC2.1.3", "Joins `catalog_variants` with `catalog_inventory_projection` to return current `available_qty` per SKU."),
        ],
        "`GET /api/v1/catalog/categories`, `GET /api/v1/catalog/products`, `GET /api/v1/catalog/products/:id`",
        "`CatalogGrpcService.GetCategories`, `ListProducts`, `GetProduct` (`:50053`)",
    )
    add_fr_block(
        doc, "FR-2.2", "Search Products with Multi-Attribute Facets",
        "Shoppers query products by keyword combined with brand, gender, category, size, color, price range, and stock status.",
        [
            ("AC2.2.1", "Executes multi-field search queries against Elasticsearch (`:9200`) across product names, brands, descriptions, and variant attributes."),
            ("AC2.2.2", "Applies `price_min`, `price_max`, `size`, `color`, and `in_stock` filters in one query."),
            ("AC2.2.3", "Falls back to bounded `ILIKE` queries on PostgreSQL (`catalog_db`) if Elasticsearch is unreachable."),
        ],
        "`GET /api/v1/catalog/search`",
        "`CatalogGrpcService.SearchProducts` (`:50053` -> Elasticsearch `:9200`)",
    )
    add_fr_block(
        doc, "FR-2.3", "Create Purchase-Verified Product Reviews",
        "Signed-in members rate (`1` to `5` stars) and review products from their delivered orders.",
        [
            ("AC2.3.1", "`storefront-bff` checks `OrderGrpcService.ListOrders` to confirm the member has a delivered order containing the target product."),
            ("AC2.3.2", "Inserts the review into `catalog_reviews` with `verified_purchase = TRUE`."),
            ("AC2.3.3", "Excludes moderated or hidden reviews from public listing responses."),
        ],
        "`GET /api/v1/catalog/reviews/:productId`, `POST /api/v1/catalog/reviews`",
        "`OrderGrpcService.ListOrders` (`:50055`) + `CatalogGrpcService.CreateReview` (`:50053`)",
    )

    add_h3(doc, "FR-3", "Shopping Cart, Address Book, and Member Profile")
    add_fr_block(
        doc, "FR-3.1", "Manage Guest and Member Carts with Sign-In Merge",
        "Shoppers add, update, remove, and merge SKU quantities across guest sessions and member accounts.",
        [
            ("AC3.1.1", "Identifies guest carts by `X-Session-Id` and member carts by authenticated customer ID."),
            ("AC3.1.2", "Checks SKU status and available stock via `CatalogGrpcService` and `InventoryGrpcService` before updating `customer_cart_items`."),
            ("AC3.1.3", "`POST /api/v1/cart/merge` folds guest cart items into the member cart on login and clears the guest cart."),
        ],
        "`GET /api/v1/cart`, `POST /api/v1/cart/items`, `PATCH /api/v1/cart/items/:id`, `POST /api/v1/cart/merge`",
        "`CustomerGrpcService.GetCart`, `AddCartItem`, `UpdateCartItem`, `MergeCart` (`:50052`)",
    )
    add_fr_block(
        doc, "FR-3.2", "Manage Delivery Addresses and Wishlists",
        "Members store multiple delivery addresses mapped to GHN location IDs and maintain a product wishlist.",
        [
            ("AC3.2.1", "Stores `province_id`, `district_id`, and `ward_code` required for GHN shipping quotes."),
            ("AC3.2.2", "Enforces a single default address per customer via a partial unique index `WHERE is_default = true`."),
            ("AC3.2.3", "Prevents duplicate wishlist entries via a `(customer_id, product_id)` unique constraint."),
        ],
        "`GET/POST/PATCH/DELETE /api/v1/customer/addresses`, `GET/POST/DELETE /api/v1/customer/wishlist`",
        "`CustomerGrpcService.ListAddresses`, `CreateAddress`, `SetDefaultAddress`, `GetWishlist` (`:50052`)",
    )

    add_h3(doc, "FR-4", "Shipping Quote, Checkout Saga, and Order Management")
    add_fr_block(
        doc, "FR-4.1", "Quote GHN Shipping Fees and Order Totals",
        "Shoppers preview item subtotals, GHN carrier tariffs, voucher discounts, and loyalty redemptions before placing an order.",
        [
            ("AC4.1.1", "Loads Vietnam provinces, districts, and wards and requests live parcel fees from GHN (`ShippingFeeQuote`)."),
            ("AC4.1.2", "Computes line totals from `catalog-service` `unit_price_minor` values, ignoring any client-sent prices."),
            ("AC4.1.3", "Returns itemized `subtotal_minor`, `discount_minor`, `loyalty_discount_minor`, `shipping_fee_minor`, and `payable_minor`."),
        ],
        "`POST /api/v1/shipping/fee-quote`, `POST /api/v1/orders/quote`",
        "`OrderGrpcService.ShippingFeeQuote`, `OrderGrpcService.Quote` (`:50055`)",
    )
    add_fr_block(
        doc, "FR-4.2", "Place Member or Guest Order via Checkout Saga",
        "Coordinates stock, coupon, loyalty, and payment holds across services and records the order.",
        [
            ("AC4.2.1", "Deduplicates repeated requests sharing the same `Idempotency-Key` in `order_operations`."),
            ("AC4.2.2", "Acquires a 15-minute stock hold (`InventoryGrpcService.Reserve`) plus optional coupon (`PromotionGrpcService.CreateHold`) and loyalty (`CustomerGrpcService.CreateLoyaltyHold`) holds."),
            ("AC4.2.3", "Releases acquired holds in reverse order if any reservation or payment step fails."),
            ("AC4.2.4", "Writes `orders`, `order_items`, `order_status_history`, and `order_outbox` in one local transaction."),
        ],
        "`POST /api/v1/orders`, `POST /api/v1/orders/guest-checkout`",
        "`OrderGrpcService.Checkout` (`:50055`) -> `:50053`, `:50054`, `:50057`, `:50052`, `:50056` + RabbitMQ",
    )
    add_fr_block(
        doc, "FR-4.3", "Track and Cancel Member or Guest Orders",
        "Buyers view order status history or cancel orders that have not yet shipped.",
        [
            ("AC4.3.1", "Guest lookup (`POST /api/v1/orders/lookup`) requires `order_code` plus matching `contact_email` or `contact_phone`."),
            ("AC4.3.2", "Permits customer cancellation prior to `SHIPPED` or `DELIVERED` states."),
            ("AC4.3.3", "Releases held inventory, coupon, and loyalty quotas and cancels open payment intents."),
        ],
        "`GET /api/v1/orders/:id`, `POST /api/v1/orders/lookup`, `POST /api/v1/orders/:id/cancel`, `POST /api/v1/orders/:id/guest-cancel`",
        "`OrderGrpcService.GetOrder`, `LookupOrder`, `CancelOrder`, `GuestCancelOrder` (`:50055`)",
    )

    add_h3(doc, "FR-5", "Payment Intents and Webhook Processing")
    add_fr_block(
        doc, "FR-5.1", "Create Stripe PaymentIntent and Finalize Signed Webhooks",
        "Card orders create a Stripe PaymentIntent and finalize resource commits when Stripe posts a verified settlement webhook.",
        [
            ("AC5.1.1", "`POST /api/v1/orders/paymentIntent` reads `payable_minor` from `OrderGrpcService.GetPaymentQuote` and creates a Stripe PaymentIntent."),
            ("AC5.1.2", "`POST /api/v1/webhooks/stripe` verifies `Stripe-Signature` against the raw HTTP body and deduplicates `provider_event_id` in `payment_webhook_events`."),
            ("AC5.1.3", "Upon payment success, publishes an outbox event over RabbitMQ so `order-service` commits stock, coupon, and loyalty holds and `notification-service` emails the receipt."),
        ],
        "`POST /api/v1/orders/paymentIntent`, `POST /api/v1/webhooks/stripe`, `POST /api/v1/webhooks/ghn`",
        "`PaymentGrpcService.CreateIntent`, `AcceptWebhook` (`:50056`); `OrderGrpcService.ShippingWebhook` (`:50055`)",
    )

    add_h3(doc, "FR-6", "Promotions and Member Loyalty")
    add_fr_block(
        doc, "FR-6.1", "Preview Coupon Discounts and Inspect Loyalty Wallet",
        "Shoppers check coupon eligibility at checkout and inspect their loyalty point balance and ledger entries.",
        [
            ("AC6.1.1", "Checks coupon status, active window, `min_order_minor`, and usage limits, returning `discount_minor` or the remaining subtotal needed."),
            ("AC6.1.2", "Returns `loyalty_wallets` balance, tier summary, and paginated `loyalty_ledger` history."),
        ],
        "`POST /api/v1/promotions/quote`, `GET /api/v1/customer/loyalty`, `GET /api/v1/customer/loyalty/ledger`",
        "`PromotionGrpcService.Quote` (`:50057`); `CustomerGrpcService.GetLoyaltyBalance`, `GetLoyaltyLedger` (`:50052`)",
    )

    add_h3(doc, "FR-7", "Post-Purchase Return Merchandise Authorization (RMA)")
    add_fr_block(
        doc, "FR-7.1", "Submit Member or Guest Return Request",
        "Buyers request partial or full returns on delivered orders within the 14-day return window.",
        [
            ("AC7.1.1", "Verifies the order is `DELIVERED` within 14 days and checks `return_qty <= ordered_qty` minus prior returns."),
            ("AC7.1.2", "Guest returns (`POST /api/v1/orders/:id/guest-returns`) verify contact email or phone and enforce `BANK_TRANSFER` for COD orders."),
            ("AC7.1.3", "Creates `order_returns` (`REQUESTED`) and `order_return_items` with calculated `refund_minor`."),
        ],
        "`POST /api/v1/orders/:id/returns`, `POST /api/v1/orders/:id/guest-returns`, `GET /api/v1/orders/:id/returns`",
        "`order-service` RMA endpoints (`:4105`)",
    )
    add_fr_block(
        doc, "FR-7.2", "Review, Receive, and Settle Multi-Service RMA Refund",
        "Administrators review return requests, confirm parcel receipt, and trigger checkpointed refund, restock, and loyalty settlement.",
        [
            ("AC7.2.1", "`PATCH /api/v1/admin/returns/:id/review` moves `REQUESTED` returns to `APPROVED` or `REJECTED`."),
            ("AC7.2.2", "`PATCH /api/v1/admin/returns/:id/receive` records physical warehouse receipt (`RECEIVED`)."),
            ("AC7.2.3", "`POST /api/v1/admin/returns/:id/settle` executes Stripe or bank/loyalty refund, restocks returned variants in `inventory-service`, reconciles loyalty points in `customer-service` (clamping clawbacks to available balance), marks the return `REFUNDED`, and sends a confirmation email."),
        ],
        "`PATCH /api/v1/admin/returns/:id/review`, `PATCH .../receive`, `POST .../settle`",
        "`admin-bff :4302` -> `order-service :4105` -> `:50056`, `:50054`, `:50052` + RabbitMQ",
    )

    add_h3(doc, "FR-8", "Back-Office Administration and Analytics")
    add_fr_block(
        doc, "FR-8.1", "Manage Catalog, Images, Inventory, Coupons, Orders, and Analytics",
        "Administrators manage catalog data, upload Cloudinary images, adjust stock, configure coupons, advance order statuses, and view business metrics.",
        [
            ("AC8.1.1", "`admin-bff` rejects unauthenticated (`401`) or non-`ADMIN` (`403`) requests before calling internal services."),
            ("AC8.1.2", "Uploads product images to Cloudinary (up to 10 MB), registers new variants in `inventory-service`, and triggers Elasticsearch re-indexing."),
            ("AC8.1.3", "`GET /api/v1/admin/analytics/summary` computes revenue, order status breakdown, top products, and loyalty metrics over `7d`, `30d`, `90d`, or `all` windows."),
        ],
        "`/api/v1/admin/catalog/*`, `/api/v1/admin/inventory/:variantId/adjust`, `/api/v1/admin/promotions/*`, `/api/v1/admin/orders/*`, `/api/v1/admin/analytics/summary`",
        "`admin-bff :4302` -> domain gRPC/HTTP services + Cloudinary API",
    )

    add_h3(doc, "FR-9", "Conversational Shopping Concierge (NikeAI)")
    add_fr_block(
        doc, "FR-9.1", "Answer Shopping Inquiries, Match Shoe Photos, and Add Variants to Cart via Chat",
        "Shoppers converse in Vietnamese or English, upload footwear images, compare models, check sizing, inspect vouchers or orders, and add resolved items to their cart.",
        [
            ("AC9.1.1", "Accepts a text prompt (`<= 500` chars), an uploaded/pasted shoe image (`JPEG`, `PNG`, or `WebP`, `<= 1.5 MB` decoded and verified via magic bytes), or both, enforcing `history <= 10` text-only turns and optional `CUSTOMER` JWT context."),
            ("AC9.1.2", "Calls up to 9 domain tools (`search_catalog`, `get_product_detail_and_stock`, `compare_products`, `get_active_promotions`, `get_my_orders`, `get_my_loyalty`, `recommend_nike_size`, `find_similar_products_by_image`, `add_to_cart`) within a 3-step, 22-second budget."),
            ("AC9.1.3", "For visual queries, rejects non-product photos politely without scanning inventory, and executes a 3-tier catalog cascade (`exact`, `same_model_other_color`, `similar_style`) for footwear images to return ranked live SKUs."),
            ("AC9.1.4", "Returns a `variant_picker` card if size or color is missing on an add-to-cart request, or writes to `customer-service` and returns a `cart_added` card once resolved."),
            ("AC9.1.5", "Switches automatically to the rule-based fallback router if the Gemini API times out or errors, providing text-based guidance when an image-only request cannot reach the vision model."),
        ],
        "`POST /api/v1/ai/chat`",
        "`ai-assistant-service :4109` -> `CatalogGrpcService`, `InventoryGrpcService`, `PromotionGrpcService`, `OrderGrpcService`, `CustomerGrpcService`",
    )

    # 1.6 Non-Functional Requirements
    add_h2(doc, "1.6", "Non-Functional Requirements")
    add_body(
        doc,
        "In addition to functional behavior, the architecture satisfies four operational quality targets:"
    )
    add_bullet(doc, "Perimeter and Internal Security", "Internal domain services expose zero host ports; external traffic must pass Kong (`:4300`). Access tokens use asymmetric `RS256` keys with 5-minute JWKS caching, passwords use `scrypt` with constant-time verification, internal calls attach signed actor headers, and uploaded assistant images undergo MIME, size, and binary magic-byte checks.")
    add_bullet(doc, "Data Isolation and Financial Accuracy", "Each stateful service owns a dedicated PostgreSQL database with zero cross-database foreign keys. All prices, discounts, and refunds use integer minor units (`BIGINT`), and `loyalty_ledger` blocks `UPDATE` and `DELETE` via database trigger.")
    add_bullet(doc, "Fault Tolerance and Graceful Degradation", "Catalog search falls back to PostgreSQL when Elasticsearch is unavailable, NikeAI falls back to rule-based intent routing when Gemini times out, and RabbitMQ consumers isolate poison messages in dead-letter queues.")
    add_bullet(doc, "Bounded Request Latency", "Internal gRPC calls enforce 3-second to 5-second timeouts, NikeAI bounds multi-step tool loops to 22 seconds, and Prometheus scrapes gateway and BFF latency histograms every 5 seconds.")
