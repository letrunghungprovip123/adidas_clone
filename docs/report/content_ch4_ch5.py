#!/usr/bin/env python3
"""
Chapter 4 (Logical Entity Relationship Design) +
Chapter 5 (Physical Database Specification) for TDTU SOA Report.
Written in clear, natural software engineering prose.
"""

from doc_helpers import (
    add_chapter_heading,
    add_h2,
    add_body,
    add_bullet,
    add_spec_table,
    add_figure_plate,
)


def build_chapter_4(doc, diagrams_dir: str):
    add_chapter_heading(doc, 4, "LOGICAL ENTITY RELATIONSHIP DESIGN")

    # 4.1 Bounded Context Ownership
    add_h2(doc, "4.1", "Bounded Context Ownership and Reference Semantics")
    add_body(
        doc,
        "Data across the platform follows strict Database-per-Service ownership. Each stateful microservice manages "
        "its own PostgreSQL schema boundary (`Identity`, `Customer`, `Catalog`, `Inventory`, `Order`, `Payment`, "
        "and `Promotion`), whereas `notification-service` and `ai-assistant-service` stay stateless. Across all 53 "
        "relational tables, **zero cross-database foreign keys** exist at the SQL layer. Because no table references "
        "a table in another service's database, any bounded context can be moved onto a separate database server "
        "without schema changes."
    )
    add_body(
        doc,
        "To separate database-enforced constraints from cross-service identifiers, the logical ERD in **Figure 6** "
        "uses three line styles:"
    )
    add_bullet(
        doc, "Solid Crow's Foot Lines (Intra-Context Foreign Keys)",
        "Show database-enforced foreign keys inside the same bounded context (`||` mandatory one, `o|` optional "
        "zero-or-one, `|<` mandatory one-or-many, `o<` optional zero-or-many), such as `Order` to `OrderItem` or "
        "`Product` to `ProductVariant`."
    )
    add_bullet(
        doc, "Dashed Directed Arrows (Cross-Context Logical Identifiers)",
        "Show scalar ID columns (`identity_account_id`, `customer_id`, `variant_id`, `order_id`, `coupon_id`) "
        "verified across service boundaries through gRPC calls or preserved as point-in-time snapshots."
    )
    add_bullet(
        doc, "Dotted Amber Event-Sync Arrow (CQRS Stock Projection)",
        "Shows asynchronous event replication from `Inventory.Stock` (`inventory_outbox`) through RabbitMQ into "
        "`Catalog.InventoryProjection` (`catalog_inbox`), letting storefront catalog pages read product details "
        "and stock badges from one local database."
    )

    # 4.2 Diagram
    add_h2(doc, "4.2", "Multi-Context Logical Entity Relationship Diagram")
    add_body(
        doc,
        "**Figure 6** presents the domain entities, primary keys (`PK`), unique keys (`UK`), intra-context foreign "
        "keys (`FK`), and cross-service reference attributes (`Ref`) across all seven bounded contexts. Each "
        "context container also lists its supporting idempotency, inbox, and outbox tables in its footer."
    )

    add_figure_plate(
        doc,
        6,
        "Logical Entity Relationship Diagram Across Seven Bounded Contexts",
        f"{diagrams_dir}/fig6_logical_erd.png",
        landscape=True,
    )

    # 4.3 Cross-service consistency
    add_h2(doc, "4.3", "Cross-Service Event Projections and Consistency Model")
    add_body(
        doc,
        "Removing cross-database `JOIN` queries requires deliberate choices for read-heavy pages and historical "
        "records. On category and search pages, shoppers frequently filter for in-stock items. Calling "
        "`inventory-service` over gRPC for hundreds of variants on every page view would add unnecessary network "
        "round-trips. To keep browse queries local, `catalog_db` maintains a `1:0..1` read projection table "
        "(`Catalog.InventoryProjection`) that consumes stock update events from RabbitMQ. Storefront pages read "
        "from `catalog_db`, while `order-service` still locks the primary `inventory_stock` row in `inventory_db` "
        "at checkout."
    )
    add_body(
        doc,
        "Historical order accuracy is handled through value snapshots. `Order.OrderItem` stores `variant_id` as a "
        "plain reference alongside copied `product_name`, `sku`, `size`, `color`, and `unit_price_minor`. When an "
        "administrator later updates a product's price or renames a SKU, past customer invoices and RMA refund "
        "amounts remain unchanged. Similarly, `Customer.LoyaltyLedger` records every point earn, checkout redemption, "
        "and RMA adjustment as a new row; reversals point back to the original entry through the optional "
        "self-referencing `related_entry_id` (`0..1 -> 0..*`) column."
    )

    bc_rows = [
        ["**Identity** (`identity_db`)", "`identity-service`", "3 Domain + 3 Support (6)", "5", "Authentication root; exposes `account.id` referenced logically by `CustomerProfile`."],
        ["**Customer** (`customer_db`)", "`customer-service`", "8 Domain + 4 Support (12)", "9", "`identity_account_id -> Identity`; `product_id`, `variant_id -> Catalog`; `source_ref -> Order`."],
        ["**Catalog** (`catalog_db`)", "`catalog-service`", "7 Domain + 4 Support (11)", "8", "Self-ref `Category.parent_id`; `Review.customer_id -> Customer`; `InventoryProjection <- Inventory`."],
        ["**Inventory** (`inventory_db`)", "`inventory-service`", "4 Domain + 2 Support (6)", "4", "`variant_id -> Catalog.ProductVariant`; publishes stock change events via `inventory_outbox`."],
        ["**Order** (`order_db`)", "`order-service`", "5 Domain + 3 Support (8)", "5", "`customer_id (NULL for guests) -> Customer`; `variant_id -> Catalog`; `coupon_code -> Promotion`."],
        ["**Payment** (`payment_db`)", "`payment-service`", "3 Domain + 3 Support (6)", "2", "`order_id -> Order`; `customer_id -> Customer`; external `provider_intent_id -> Stripe`."],
        ["**Promotion** (`promotion_db`)", "`promotion-service`", "2 Domain + 2 Support (4)", "1", "`customer_id -> Customer`; `checkout_ref -> Order` checkout session."],
    ]
    add_spec_table(
        doc,
        "Table 4.1",
        "Bounded Context Data Ownership and Logical Cross-Service References",
        ["Bounded Context", "Owning Service", "Table Breakdown", "Foreign Keys", "Cross-Context Logical Links & Event Flows"],
        bc_rows,
        [3.1, 2.7, 2.8, 1.4, 5.5],
        font_size=9.5,
    )


def build_chapter_5(doc, diagrams_dir: str):
    add_chapter_heading(doc, 5, "PHYSICAL DATABASE SPECIFICATION")

    # 5.1 Storage Conventions
    add_h2(doc, "5.1", "Relational Storage Conventions and Reliability Tables")
    add_body(
        doc,
        "All seven databases run on PostgreSQL 16 and contain **53 tables and 34 intra-database foreign keys** in "
        "total. Five physical schema conventions are shared across every database:"
    )
    add_bullet(
        doc, "Integer Minor Units and Basis Points",
        "Monetary columns (`unit_price_minor`, `subtotal_minor`, `discount_minor`, `shipping_fee_minor`, "
        "`payable_minor`, `amount_minor`, `refund_minor`) use `BIGINT NOT NULL` with non-negative `CHECK` "
        "constraints. Percentage coupons store integer basis points (`percent_bps`)."
    )
    add_bullet(
        doc, "UTC Timestamps and JSONB Snapshots",
        "Lifecycle timestamps use `TIMESTAMPTZ` in UTC. Address snapshots (`orders.shipping_address`), refund bank "
        "details (`order_returns.bank_info`), and message payloads (`envelope JSONB`) use binary `JSONB`."
    )
    add_bullet(
        doc, "Partial Indexes on Active Rows",
        "Outbox tables index `(created_at, id) WHERE published_at IS NULL` so background publishers only scan "
        "unsent messages regardless of table growth. `customer_addresses` uses `UNIQUE (customer_id) WHERE "
        "is_default = true` to guarantee at most one default address per member."
    )
    add_bullet(
        doc, "Explicit Delete Rules",
        "Dependent child rows (`order_items`, `customer_cart_items`, `catalog_product_images`) use `ON DELETE CASCADE`. "
        "Financial and stock history tables (`payment_refunds`, `inventory_stock_movements`, `order_return_items`) "
        "use `ON DELETE RESTRICT` so historical records cannot be accidentally deleted. Audit logs (`identity_audit`) "
        "use `ON DELETE SET NULL`."
    )
    add_bullet(
        doc, "Idempotency, Outbox, and Inbox Support Tables",
        "Write-heavy services store processed request keys and cached responses in operations tables, publish "
        "domain events through outbox tables, and deduplicate incoming RabbitMQ or Stripe events in inbox and "
        "webhook tables."
    )

    # 5.2 Part 1
    add_h2(doc, "5.2", "Core Commerce Schemas (Order, Inventory, Payment, Promotion)")
    add_body(
        doc,
        "**Figure 7** shows the physical table structures, column types, keys, and `CHECK` constraints for the four "
        "core commerce databases (`order_db`, `inventory_db`, `payment_db`, and `promotion_db`), covering **24 "
        "tables and 12 foreign keys**."
    )

    add_figure_plate(
        doc,
        7,
        "Physical Database Schema Part 1: Order, Inventory, Payment, and Promotion",
        f"{diagrams_dir}/fig7_physical_db_part1.png",
        landscape=True,
    )

    add_body(
        doc,
        "In `order_db` (8 tables, 5 foreign keys), both `orders` and `order_returns` define `customer_id BIGINT NULL` "
        "so guest checkouts and contact-verified guest returns share the same relational tables as member orders. "
        "`orders` enforces `CHECK (payable_minor >= 0)` and tracks both fulfillment `status` and distributed "
        "`saga_status`, while `order_return_items` links to `order_returns(id)` (`CASCADE`) and `order_items(id)` "
        "(`RESTRICT`)."
    )
    add_body(
        doc,
        "In `inventory_db` (6 tables, 4 foreign keys), `inventory_stock` uses `variant_id BIGINT` as its primary key "
        "and enforces `CHECK (reserved_qty >= 0 AND reserved_qty <= on_hand_qty)`. Every reservation commit, release, "
        "admin adjustment, or RMA restock writes a row to `inventory_stock_movements` constrained by `CHECK "
        "(delta_on_hand <> 0 OR delta_reserved <> 0)` and `UNIQUE (idempotency_key)`. In `payment_db` (6 tables, "
        "2 foreign keys), `payment_intents` enforces `UNIQUE (order_id)` and links to `payment_attempts` and "
        "`payment_refunds` (`RESTRICT`), while `payment_webhook_events` deduplicates `provider_event_id`. In "
        "`promotion_db` (4 tables, 1 foreign key), `promotion_coupons` uses an integer `version` column alongside "
        "`promotion_holds` (`RESTRICT`) to guard coupon redemption quotas."
    )

    part1_rows = [
        ["`order_db`", "Domain (5)", "`orders`, `order_items`, `order_status_history`, `order_returns`, `order_return_items`", "5", "Nullable `customer_id` for guest orders & returns; `payable_minor >= 0`; item snapshots."],
        ["`order_db`", "Support (3)", "`order_operations`, `order_inbox`, `order_outbox`", "0", "Checkout/RMA idempotency cache, RabbitMQ inbox deduplication, partial outbox index."],
        ["`inventory_db`", "Domain (4)", "`inventory_stock`, `inventory_reservations`, `inventory_reservation_items`, `inventory_stock_movements`", "4", "`reserved_qty <= on_hand_qty`; 15m TTL holds; non-zero movement delta check."],
        ["`inventory_db`", "Support (2)", "`inventory_operations`, `inventory_outbox`", "0", "Deduplicates gRPC `Reserve/Commit/Release` calls; publishes stock update events."],
        ["`payment_db`", "Domain (3)", "`payment_intents`, `payment_attempts`, `payment_refunds`", "2", "`UNIQUE (order_id)` intents, gateway attempt records, and RMA refund rows."],
        ["`payment_db`", "Support (3)", "`payment_webhook_events`, `payment_operations`, `payment_outbox`", "0", "Deduplicates Stripe `provider_event_id` callbacks and publishes settlement events."],
        ["`promotion_db`", "Domain (2)", "`promotion_coupons`, `promotion_holds`", "1", "Uppercase coupon code check, `percent_bps` or fixed discount, optimistic `version`."],
        ["`promotion_db`", "Support (2)", "`promotion_operations`, `promotion_outbox`", "0", "Idempotent hold/admin mutations and coupon event publishing."],
    ]
    add_spec_table(
        doc,
        "Table 5.1",
        "Core Commerce Physical Database Summary (24 Tables, 12 Foreign Keys)",
        ["Database", "Category", "Physical Table Names", "FKs", "Key Constraints & Indexes"],
        part1_rows,
        [2.2, 2.1, 5.2, 1.0, 5.0],
        font_size=9.2,
    )

    # 5.3 Part 2
    add_h2(doc, "5.3", "Identity, Customer, and Catalog Physical Schemas")
    add_body(
        doc,
        "**Figure 8** presents the physical schemas for `identity_db`, `catalog_db`, and `customer_db`, containing "
        "the remaining **29 tables and 22 foreign keys**."
    )

    add_figure_plate(
        doc,
        8,
        "Physical Database Schema Part 2: Identity, Customer, and Catalog",
        f"{diagrams_dir}/fig8_physical_db_part2.png",
        landscape=True,
    )

    add_body(
        doc,
        "In `identity_db` (6 tables, 5 foreign keys), `identity_accounts` constrains `roles TEXT[]` to `CUSTOMER` "
        "and `ADMIN` and tracks `token_version` so password resets invalidate active tokens immediately. "
        "`identity_refresh_sessions` tracks session rotation chains using two self-referencing foreign keys "
        "(`parent_id` and `replaced_by`) plus a `family_id` index for token-reuse detection."
    )
    add_body(
        doc,
        "In `catalog_db` (11 tables, 8 foreign keys), `catalog_categories` models nested category trees via "
        "self-referencing `parent_id` (`SET NULL`). `catalog_variants` enforces unique `sku` and `(product_id, "
        "size, color)` combinations and pairs `1:0..1` with `catalog_inventory_projection` and "
        "`catalog_search_sync_state`. `catalog_reviews` stores `verified_purchase` alongside a flag separating "
        "order-verified buyer reviews from pre-imported catalog reviews. In `customer_db` (12 tables, 9 foreign "
        "keys), `customer_carts` supports both member (`customer_id`) and guest (`session_id`) carts, while "
        "`loyalty_ledger` enforces append-only accounting via the `customer_immutable_ledger` PL/pgSQL trigger "
        "and self-referencing `related_entry_id`."
    )

    part2_rows = [
        ["`identity_db`", "Domain (3)", "`identity_accounts`, `identity_refresh_sessions`, `identity_challenges`", "4", "`LOWER(email)` unique index; self-ref refresh rotation chain (`parent_id`, `replaced_by`)."],
        ["`identity_db`", "Security / Support (3)", "`identity_audit`, `identity_login_throttles`, `identity_outbox`", "1", "Brute-force login throttle (`blocked_until`), account audit trail, and email outbox."],
        ["`catalog_db`", "Domain (7)", "`catalog_categories`, `catalog_products`, `catalog_variants`, `catalog_product_images`, `catalog_price_history`, `catalog_reviews`, `catalog_inventory_projection`", "7", "Self-ref category tree; unique `(product_id, size, color)`; `1:0..1` stock projection."],
        ["`catalog_db`", "Sync / Support (4)", "`catalog_search_sync_state`, `catalog_operations`, `catalog_inbox`, `catalog_outbox`", "1", "Tracks per-product Elasticsearch sync state plus RabbitMQ inbox and outbox rows."],
        ["`customer_db`", "Domain (8)", "`customer_profiles`, `customer_addresses`, `customer_wishlists`, `customer_carts`, `customer_cart_items`, `loyalty_wallets`, `loyalty_holds`, `loyalty_ledger`", "9", "Single default address partial index; PL/pgSQL append-only trigger on `loyalty_ledger`."],
        ["`customer_db`", "Support (4)", "`customer_seed_loyalty_rows`, `customer_operations`, `customer_inbox`, `customer_outbox`", "0", "Batch loyalty import staging plus idempotency, inbox, and outbox support tables."],
    ]
    add_spec_table(
        doc,
        "Table 5.2",
        "Identity, Customer, and Catalog Physical Summary (29 Tables, 22 Foreign Keys)",
        ["Database", "Category", "Physical Table Names", "FKs", "Key Constraints & Triggers"],
        part2_rows,
        [2.2, 2.3, 5.0, 1.0, 5.0],
        font_size=9.2,
    )
