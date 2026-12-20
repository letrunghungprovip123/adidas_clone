# Domain Ownership & Bounded Contexts Contract

Each business domain owns its dedicated logical database and enforces strict service boundaries.

| Business domain | Owns | Logical database |
|---|---|---|
| Identity | login, passwords, access/refresh tokens, roles, reset sessions | identity_db |
| Customer | profiles, addresses, wishlists, cart, loyalty account/holds/ledger | customer_db |
| Catalog | product/variant metadata, pricing, sale price, categories, reviews, images, Elasticsearch | catalog_db |
| Inventory | multi-bucket stock, reservations, batch QC, RMA quarantine, FIFO allocations, stock movements | inventory_db |
| Order | authoritative checkout quote, order snapshots, lifecycle, RMA, Saga | order_db |
| Payment | Stripe PaymentIntent/webhook, payment attempts, refunds | payment_db |
| Promotion | coupon rules, holds, redemptions | promotion_db |
| Notification | delivery of email notifications via events | stateless (event-driven) |

All cross-service references are scalar IDs, never cross-database FKs. Only the owning service may modify its records. No service may query another service's logical database. Gateways/BFFs must never receive a DATABASE_URL, Stripe key, SMTP credentials, or business price authority.

## Business acceptance gates
- Inventory: two buyers racing for the last unit -> one valid hold; commit/release idempotent.
- Payment: duplicate Stripe webhook -> one recorded business effect; Stripe signature verified.
- Order: Order before payment; server-derived monetary total in integer minor units; stored item/shipping snapshot; retries resume safely.
- Promotion/Customer: holds protect the last coupon slot/loyalty balance; failure releases exactly once.
- Notification: failed/repeated delivery never rolls back Order and never sends duplicates.

## Architecture invariants
- Eight business services, plus AI Assistant, Storefront BFF, Admin BFF, and Kong Edge Gateway.
- 7 logical PostgreSQL DBs following Database-per-Service isolation.
- Domain events: commerce.events topic exchange, distinct durable consumer queues.
- All critical commands: durable + persistent + manual ACK + idempotent behavior.
- Redis and Elasticsearch are read models / operational stores, never authoritative order/payment/inventory sources.
