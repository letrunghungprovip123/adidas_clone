#!/usr/bin/env python3
"""
Chapter 6 (Deployment, Observability, and Verification) +
Chapter 7 (Conclusion and Future Directions) +
References for TDTU SOA Report.
Written in clear, natural software engineering prose.
"""

from docx.enum.text import WD_ALIGN_PARAGRAPH
from doc_helpers import (
    add_chapter_heading,
    add_front_heading,
    add_h2,
    add_body,
    add_bullet,
    add_spec_table,
    add_figure_plate,
    format_paragraph_spacing,
    append_rich_runs,
)


def build_chapter_6(doc, diagrams_dir: str, screenshots_dir: str):
    add_chapter_heading(doc, 6, "DEPLOYMENT, OBSERVABILITY, AND VERIFICATION")

    # 6.1 Deployment Topology
    add_h2(doc, "6.1", "Containerized Runtime Topology and Persistent Volumes")
    add_body(
        doc,
        "The full backend and infrastructure stack runs inside Docker Compose across **19 containers** attached to "
        "an isolated bridge network, paired with **5 persistent named volumes** and **6 external cloud services**. "
        "**Figure 9** shows the UML 2.5 Deployment Diagram, separating loopback-bound host ports from internal-only "
        "container endpoints."
    )

    add_figure_plate(
        doc,
        9,
        "Containerized Deployment and Observability Topology (19 Containers)",
        f"{diagrams_dir}/fig9_deployment_observability.png",
        landscape=True,
    )

    add_body(
        doc,
        "Only `edge-gateway` (`127.0.0.1:4300 -> :8000`) exposes public application routes to the host machine. "
        "None of the three composition services (`storefront-bff :4301`, `admin-bff :4302`, `ai-assistant-service "
        ":4109`) or eight domain microservices (`:4101` to `:4108`, gRPC `:50052` to `:50057`) publish host ports. "
        "Keeping internal services off the host network guarantees that external callers cannot bypass Kong's rate "
        "limits or header sanitization rules. All eleven NestJS containers run on a multi-stage Node.js 24 Alpine "
        "image with privilege escalation disabled and 10-second HTTP `/health/ready` probes."
    )
    add_body(
        doc,
        "Stateful infrastructure stores data on five named Docker volumes: `postgres_data` (seven databases), "
        "`rabbitmq_data` (broker queues and bindings), `elasticsearch_data` (product search index), `prometheus_data` "
        "(time-series metrics), and `grafana_data` (monitoring dashboards). Redis (`redis:7-alpine`) runs purely "
        "in memory without disk persistence, since it holds short-lived rate-limit counters and replaceable "
        "storefront HTTP cache entries."
    )

    dep_rows = [
        ["`edge-gateway`", "`kong:3.8`", "`127.0.0.1:4300->8000`, `:8100`", "`kong health`", "Declarative gateway config"],
        ["`storefront-bff`", "Node.js 24 Alpine (NestJS)", "Internal `:4301`", "`GET /health/ready` (10s)", "Stateless"],
        ["`admin-bff`", "Node.js 24 Alpine (NestJS)", "Internal `:4302`", "`GET /health/ready` (10s)", "Stateless"],
        ["`ai-assistant-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4109`", "`GET /health/ready` (10s)", "Stateless"],
        ["`identity-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4101`", "`GET /health/ready` (10s)", "PostgreSQL `identity_db`"],
        ["`customer-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4102`, gRPC `:50052`", "`GET /health/ready` (10s)", "PostgreSQL `customer_db`"],
        ["`catalog-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4103`, gRPC `:50053`", "`GET /health/ready` (10s)", "PostgreSQL `catalog_db` + ES"],
        ["`inventory-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4104`, gRPC `:50054`", "`GET /health/ready` (10s)", "PostgreSQL `inventory_db`"],
        ["`order-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4105`, gRPC `:50055`", "`GET /health/ready` (10s)", "PostgreSQL `order_db`"],
        ["`payment-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4106`, gRPC `:50056`", "`GET /health/ready` (10s)", "PostgreSQL `payment_db`"],
        ["`promotion-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4107`, gRPC `:50057`", "`GET /health/ready` (10s)", "PostgreSQL `promotion_db`"],
        ["`notification-service`", "Node.js 24 Alpine (NestJS)", "Internal `:4108` + AMQP", "`GET /health/ready` (10s)", "Stateless"],
        ["`postgres`", "`postgres:16`", "Loopback `:5432`", "`pg_isready`", "Volume: `postgres_data`"],
        ["`rabbitmq`", "`rabbitmq:3-management`", "Loopback `:5679->5672`, `:15672`", "`rabbitmq-diagnostics ping`", "Volume: `rabbitmq_data`"],
        ["`redis`", "`redis:7-alpine`", "Internal `:6379`", "`redis-cli ping`", "In-memory cache & counters"],
        ["`elasticsearch`", "`elasticsearch:8.15.0`", "Loopback `:9200` (512 MB heap)", "Cluster HTTP health", "Volume: `elasticsearch_data`"],
        ["`prometheus`", "`prom/prometheus:v2.54.1`", "Loopback `:9090`", "HTTP readiness (`/-/ready`)", "Volume: `prometheus_data`"],
        ["`grafana`", "`grafana/grafana:11.1.0`", "Loopback `:3100->3000`", "HTTP health (`/api/health`)", "Volume: `grafana_data`"],
        ["`kibana`", "`kibana:8.15.0`", "Loopback `:5601`", "HTTP status probe", "Optional index viewer"],
    ]
    add_spec_table(
        doc,
        "Table 6.1",
        "Container Runtime, Network Port, Readiness, and Volume Matrix",
        ["Container", "Runtime Image", "Port Mapping", "Health Probe", "Storage / State"],
        dep_rows,
        [3.1, 3.3, 3.3, 3.0, 2.8],
        font_size=9.0,
    )

    # 6.2 Observability
    add_h2(doc, "6.2", "Metrics Collection, Dashboards, and Request Correlation")
    add_body(
        doc,
        "Debugging requests that cross an API gateway, a BFF, multiple gRPC services, and a RabbitMQ queue requires "
        "consistent correlation identifiers alongside service metrics. At the network edge, Kong generates or "
        "forwards an `X-Correlation-Id` header on every incoming call. The shared telemetry middleware propagates "
        "this correlation ID together with W3C `traceparent` headers across outbound HTTP requests, gRPC metadata, "
        "and RabbitMQ message envelopes. Each microservice writes structured JSON logs containing `service`, "
        "`correlation_id`, `trace_id`, `actor_kind`, and `duration_ms`, so all log entries produced by a single "
        "checkout or return request can be filtered by one ID."
    )
    add_body(
        doc,
        "For quantitative monitoring, Prometheus (`:9090`) scrapes `edge-gateway:8100/metrics` along with the "
        "`/metrics` endpoints of `storefront-bff:4301`, `admin-bff:4302`, and `ai-assistant-service:4109` every "
        "5 seconds. Grafana (`:3100`) loads a pre-configured operations dashboard at container startup to plot "
        "gateway request rate, p50/p95/p99 latency percentiles, HTTP `4xx` and `5xx` rates, Redis cache hit "
        "ratios, and NikeAI tool execution latency."
    )

    # 6.3 Automated Verification
    add_h2(doc, "6.3", "Automated Integration and Saga Verification")
    add_body(
        doc,
        "System behavior is verified by **33 backend test suites (183 automated test cases)** paired with **6 "
        "Playwright browser end-to-end suites**. Integration suites run directly against live PostgreSQL 16 "
        "databases, gRPC Protobuf servers, RabbitMQ exchanges, Elasticsearch indices, and Kong gateway rules to "
        "catch SQL constraint, serialization, and message-delivery bugs early. **Table 6.2** summarizes the "
        "automated verification coverage across domains."
    )

    test_rows = [
        ["Edge Routing & Perimeter Security", "5 backend suites", "Verifies Kong route matching, stripping of spoofed internal actor headers, `RS256` JWKS verification, non-admin `403` rejections, and rate limiting."],
        ["Identity & Email Notifications", "2 backend suites", "Tests signup, `scrypt` login throttling, refresh token family rotation and reuse revocation, outbox publishing, HTML escaping, retries, and dead-letter queues."],
        ["Catalog & Elasticsearch Sync", "4 backend suites", "Checks nested categories, SKU CRUD, `inventory_projection` event updates, Elasticsearch multi-facet search, and PostgreSQL search fallback."],
        ["Customer, Cart & Loyalty", "5 backend suites", "Tests guest-to-member cart merge, single-default-address partial index, loyalty holds, and the `loyalty_ledger` append-only trigger."],
        ["Inventory Concurrency", "2 backend suites", "Exercises concurrent `Reserve` calls on low-stock variants, 15-minute TTL hold expiration, non-zero movement checks, and outbox event emission."],
        ["Checkout Saga & Carrier Quotes", "6 backend suites", "Tests member and guest checkout, idempotency replay, GHN shipping fee calculation, reverse-order hold release on failure, and pre-shipment cancellation."],
        ["Payments & Promotions", "6 backend suites", "Verifies Stripe PaymentIntent creation, raw-body HMAC webhook deduplication, basis-point coupon discounts, usage limits, and optimistic locking."],
        ["RMA Return Settlement Saga", "1 backend suite", "Covers member and guest return requests, 14-day window checks, warehouse receipt, Stripe/bank/loyalty refunds, stock restock, and clamped loyalty clawback."],
        ["Conversational Assistant & Cache", "2 backend suites", "Validates all 9 NikeAI tools including multimodal visual search, JPEG/PNG/WebP magic-byte and size checks, 3-tier visual cascade matching, variant selection prompts, fallback routing, Prometheus metrics, and Redis cache."],
        ["Browser End-to-End Workflows", "6 Playwright suites", "Runs full browser flows across guest purchase and return, member loyalty checkout, faceted discovery, verified reviews, and admin catalog/order operations."],
    ]
    add_spec_table(
        doc,
        "Table 6.2",
        "Automated Verification Coverage Across 33 Backend Suites and 6 Browser Suites",
        ["Verification Area", "Suite Count", "Verified Invariants & Scenarios"],
        test_rows,
        [3.8, 2.5, 9.2],
        font_size=9.2,
    )

    # 6.4 Live UI & OpenAPI Verification
    add_h2(doc, "6.4", "Storefront, OpenAPI, and Conversational UI Verification")
    add_body(
        doc,
        "Runtime behavior was also verified interactively through the OpenAPI gateway interface and the React "
        "Storefront connected to port `:4300`. **Figure 10** shows Swagger UI exercising role-protected admin "
        "endpoints (`/api/v1/admin/orders`, `/api/v1/admin/inventory/{variantId}/adjust`, and "
        "`/api/v1/admin/analytics/summary`)."
    )

    add_figure_plate(
        doc,
        10,
        "OpenAPI Gateway Documentation and Administrative Analytics Verification",
        f"{screenshots_dir}/swagger_ui_verified.png",
        landscape=False,
        max_w_cm=15.0,
        max_h_cm=10.2,
    )

    add_body(
        doc,
        "**Figure 11** captures the live Storefront search overlay calling `GET /api/v1/catalog/search` through "
        "`storefront-bff` and `catalog-service` against Elasticsearch (`:9200`), displaying matching product cards "
        "and a direct prompt to open the query inside NikeAI."
    )

    add_figure_plate(
        doc,
        11,
        "Real-Time Faceted Search Overlay Backed by Elasticsearch",
        f"{screenshots_dir}/nike_search_live_results_verify.png",
        landscape=False,
        max_w_cm=15.0,
        max_h_cm=9.6,
    )

    add_body(
        doc,
        "**Figure 12** and **Figure 13** show live multi-turn sessions inside the NikeAI widget. In **Figure 12**, "
        "calling `compare_products` renders a side-by-side comparison card (`205 ms` tool execution time) with "
        "`VND` prices, materials, gender targets, and in-stock sizes fetched from `catalog_db` and `inventory_db`. "
        "In **Figure 13**, a Vietnamese add-to-cart request resolves `Nike Air Zoom Pegasus 43` (`Trắng · Size 41`), "
        "calls `add_to_cart`, updates the header bag badge (`1`), and displays a `cart_added` confirmation card."
    )

    add_figure_plate(
        doc,
        12,
        "Multi-Product Comparison Card Rendered by NikeAI",
        f"{screenshots_dir}/nikeai_agentic_compare_verify.png",
        landscape=False,
        max_w_cm=15.0,
        max_h_cm=9.6,
    )

    add_figure_plate(
        doc,
        13,
        "Conversational Variant Selection and Direct Cart Addition in NikeAI",
        f"{screenshots_dir}/nikeai_cart_added_verify.png",
        landscape=False,
        max_w_cm=15.0,
        max_h_cm=9.6,
    )


def build_chapter_7_and_refs(doc):
    add_chapter_heading(doc, 7, "CONCLUSION AND FUTURE DIRECTIONS")

    # 7.1 Results
    add_h2(doc, "7.1", "Summary of Engineering Results")
    add_body(
        doc,
        "In this project, we designed, built, containerized, and tested a distributed e-commerce and order "
        "management platform following Service Oriented Architecture principles. At the network perimeter, Kong 3.8 "
        "acts as the sole public entry point in front of separate `storefront-bff`, `admin-bff`, and "
        "`ai-assistant-service` processes. This layout keeps public rate limiting, administrative role checks, and "
        "long-running LLM calls isolated from one another while hiding internal microservice ports from external "
        "networks."
    )
    add_body(
        doc,
        "Across the domain layer, eight NestJS microservices divide identity, customer data, catalog search, "
        "warehouse stock, orders, payments, promotions, and email notifications across seven isolated PostgreSQL 16 "
        "databases (53 tables and 34 intra-database foreign keys, with zero cross-database foreign keys). Using "
        "64-bit integer minor units for money, sorted row locks for 15-minute stock holds, partial indexes on "
        "outbox queues, and an append-only database trigger on `loyalty_ledger` prevented race conditions and "
        "rounding errors at the database level."
    )
    add_body(
        doc,
        "For cross-service workflows, `order-service` coordinates checkout reservations and four-step RMA return "
        "settlements using idempotent gRPC holds, reverse-order compensation, checkpointed refund steps, and "
        "RabbitMQ outbox/inbox events. Combining these domain services with the multimodal NikeAI assistant (text "
        "and photo-based shoe search across nine tools) and verifying the stack with 33 backend suites (183 test "
        "cases) plus 6 Playwright browser suites confirmed that conversational features and distributed "
        "transactions coexist cleanly."
    )

    # 7.2 Limitations
    add_h2(doc, "7.2", "Architectural Trade-Offs and Current Limitations")
    add_bullet(
        doc, "Short Replication Delay on Stock Badges",
        "Category and search pages read stock availability from `catalog_inventory_projection`, which updates "
        "asynchronously over RabbitMQ a few hundred milliseconds after `inventory_db` changes. Checkout therefore "
        "always re-checks `inventory_stock` synchronously via `InventoryGrpcService.Reserve`."
    )
    add_bullet(
        doc, "Shared PostgreSQL Engine in Local Compose",
        "Although the seven databases have separate schemas, credentials, and zero cross-database foreign keys, "
        "the Docker Compose setup hosts them inside one `postgres:16` container so the 19-container stack fits "
        "comfortably within laptop RAM."
    )
    add_bullet(
        doc, "Single-Warehouse Stock and Coarse Admin Role",
        "`inventory_stock` currently tracks one aggregate stock pool per `variant_id` without multi-warehouse "
        "routing, and back-office authorization uses a single `ADMIN` role without finer-grained warehouse vs. "
        "finance staff permissions."
    )
    add_bullet(
        doc, "Polling-Based Outbox Publishers",
        "Outbox workers poll `WHERE published_at IS NULL` partial indexes on a short interval, which keeps "
        "deployment simple at moderate order volume; sustained high-throughput traffic would benefit from log-based "
        "Change Data Capture."
    )

    # 7.3 Future Directions
    add_h2(doc, "7.3", "Future Engineering Roadmap")
    add_bullet(
        doc, "Kubernetes Deployment and Horizontal Autoscaling",
        "Package the stateless BFF and domain services as Helm charts with Horizontal Pod Autoscalers driven by "
        "CPU and gRPC request rate, and separate the seven PostgreSQL databases onto managed instances."
    )
    add_bullet(
        doc, "OpenTelemetry Span Export and Trace Visualization",
        "Pair the existing W3C `traceparent` headers with an OpenTelemetry Collector and Grafana Tempo so operators "
        "can inspect end-to-end gRPC and RabbitMQ latency waterfalls directly from Grafana."
    )
    add_bullet(
        doc, "Multi-Depot Inventory and Granular Staff Roles",
        "Partition `inventory_stock` by fulfillment center (`warehouse_id`, `variant_id`) to route shipments from "
        "the nearest depot, and split `ADMIN` into dedicated catalog, warehouse, and finance permission scopes."
    )

    # REFERENCES
    add_front_heading(doc, "REFERENCES", page_break=True)
    refs = [
        "[1] S. Newman, **Building Microservices: Designing Fine-Grained Systems**, 2nd ed. Sebastopol, CA, USA: O'Reilly Media, 2021.",
        "[2] C. Richardson, **Microservices Patterns: With Examples in Java**. Shelter Island, NY, USA: Manning Publications, 2018.",
        "[3] M. Kleppmann, **Designing Data-Intensive Applications: The Big Ideas Behind Reliable, Scalable, and Maintainable Systems**. Sebastopol, CA, USA: O'Reilly Media, 2017.",
        "[4] V. Vernon, **Domain-Driven Design Distilled**, 1st ed. Boston, MA, USA: Addison-Wesley Professional, 2016.",
        "[5] IEEE Computer Society, **IEEE Std 1016-2009: Systems Design - Software Design Descriptions**, IEEE, 2009.",
        "[6] ISO/IEC/IEEE, **ISO/IEC/IEEE 42010:2022: Software, Systems and Enterprise - Architecture Description**, ISO/IEEE, 2022.",
        "[7] M. Jones, J. Bradley, and N. Sakimura, **JSON Web Token (JWT)**, IETF RFC 7519, May 2015.",
        "[8] M. Jones, **JSON Web Key (JWK)**, IETF RFC 7517, May 2015.",
        "[9] W3C Distributed Tracing Working Group, **Trace Context Specification**, W3C Recommendation, Nov. 2021.",
        "[10] Kamil Mysliwiec and NestJS Contributors, **NestJS Documentation: Microservices and gRPC Transport**, 2025. Available: https://docs.nestjs.com/microservices/basics",
        "[11] Cloud Native Computing Foundation (CNCF), **gRPC Core Concepts, Architecture and Lifecycle**, 2024. Available: https://grpc.io/docs/what-is-grpc/core-concepts/",
        "[12] Kong Inc., **Kong Gateway 3.8 DB-less and Declarative Configuration Reference**, 2024. Available: https://docs.konghq.com/gateway/",
        "[13] PostgreSQL Global Development Group, **PostgreSQL 16 Documentation: Explicit Locking and Triggers**, 2024. Available: https://www.postgresql.org/docs/16/",
        "[14] Broadcom, **RabbitMQ Reliability Guide: Publisher Confirms, Consumer Acknowledgements, and Dead Letter Exchanges**, 2024. Available: https://www.rabbitmq.com/docs/reliability",
        "[15] Vercel Inc., **Vercel AI SDK Core Documentation: Tool Calling and Multi-Step Generation**, 2025. Available: https://sdk.vercel.ai/docs",
        "[16] Stripe Inc., **Stripe API Reference: PaymentIntents, Refunds, and Webhook Signatures**, 2025. Available: https://docs.stripe.com/api",
        "[17] Microsoft, **Playwright End-to-End Testing Documentation**, 2025. Available: https://playwright.dev/docs/intro",
    ]
    Cm = __import__("docx.shared", fromlist=["Cm"]).Cm
    for ref in refs:
        p = doc.add_paragraph()
        format_paragraph_spacing(p, before_pt=0, after_pt=6, line_mult=1.3, align=WD_ALIGN_PARAGRAPH.JUSTIFY)
        p.paragraph_format.left_indent = Cm(0.85)
        p.paragraph_format.first_line_indent = Cm(-0.85)
        append_rich_runs(p, ref, base_size=12.5)
