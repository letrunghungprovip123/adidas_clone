#!/usr/bin/env python3
"""
Chapter 2 (Distributed Sagas and Conversational Assistant) +
Chapter 3 (Use Case Modeling) for TDTU SOA Report.
Written in clear, natural software engineering prose.
"""

from doc_helpers import (
    add_chapter_heading,
    add_h2,
    add_body,
    add_spec_table,
    add_figure_plate,
)


def build_chapter_2(doc, diagrams_dir: str):
    add_chapter_heading(doc, 2, "DISTRIBUTED SAGAS AND CONVERSATIONAL ASSISTANT")

    # 2.1 Principles
    add_h2(doc, "2.1", "Distributed Transaction Coordination Principles")
    add_body(
        doc,
        "Splitting data across `order_db`, `inventory_db`, `promotion_db`, `customer_db`, and `payment_db` rules out "
        "single-database ACID transactions and makes two-phase commit (`2PC` / `XA`) impractical. Holding database "
        "locks open while waiting for external HTTPS calls to Stripe or GHN would quickly exhaust connection pools "
        "whenever an external provider slows down. To coordinate multi-service changes safely, `order-service` acts "
        "as a central saga orchestrator that pairs short gRPC reservation calls with asynchronous RabbitMQ settlement."
    )
    add_body(
        doc,
        "Four practical mechanisms keep these multi-service workflows consistent under retries and partial failures. "
        "First, every mutation request carries an `idempotency_key` derived from the checkout reference or return ID "
        "and stored in the receiving service's operations table (`order_operations`, `inventory_operations`, "
        "`payment_operations`, `promotion_operations`, `customer_operations`), so repeating a timed-out call returns "
        "the original result without double-charging or double-deducting stock. Second, scarce resources (SKU stock, "
        "coupon quotas, and loyalty points) use two-phase hold-and-commit states (`Reserve / CreateHold`, `Commit`, "
        "and `Release`) so concurrent shoppers cannot oversubscribe the last unit while card payment is still in "
        "progress. Third, if any pre-order step fails, `order-service` releases acquired holds in reverse order. "
        "Fourth, state transitions write domain changes and outbox rows inside one local database transaction, and "
        "RabbitMQ consumers record processed event IDs in inbox tables before applying side effects."
    )

    # 2.2 Checkout Saga
    add_h2(doc, "2.2", "Checkout and Inventory Reservation Saga")
    add_body(
        doc,
        "Placing a single order touches six internal microservices and two external APIs (GHN and Stripe). "
        "**Figure 2** shows the UML 2.5 sequence diagram covering synchronous resource holds, failure compensation, "
        "and asynchronous webhook finalization."
    )

    add_figure_plate(
        doc,
        2,
        "Distributed Checkout and Inventory Reservation Saga (UML Sequence)",
        f"{diagrams_dir}/fig2_checkout_saga.png",
        landscape=False,
        max_w_cm=15.3,
        max_h_cm=18.6,
    )

    add_body(
        doc,
        "When a shopper submits `POST /api/v1/orders` (or `/api/v1/orders/guest-checkout`) with an `Idempotency-Key`, "
        "Kong forwards the request to `storefront-bff :4301`, which calls `OrderGrpcService.Checkout` (`:50055`). "
        "`order-service` first checks `order_operations` for a cached replay, fetches current SKU prices through "
        "`CatalogGrpcService.GetCheckoutItems` (`:50053`), and calculates the GHN shipping fee. It then calls "
        "`InventoryGrpcService.Reserve` (`:50054`), which sorts the requested `variant_id` list in ascending order, "
        "locks the corresponding `inventory_stock` rows, and increments `reserved_qty` under a 15-minute TTL. If the "
        "buyer entered a coupon code or redeemed loyalty points, `PromotionGrpcService.CreateHold` (`:50057`) and "
        "`CustomerGrpcService.CreateLoyaltyHold` (`:50052`) reserve those quotas next."
    )
    add_body(
        doc,
        "If stock is short, a coupon limit has been reached, or `PaymentGrpcService.CreateIntent` (`:50056`) fails, "
        "`order-service` enters the failure compensation path (`alt [Reservation Failure]`). It calls "
        "`ReleaseLoyaltyHold`, `ReleaseHold`, and `InventoryGrpcService.Release` in reverse order so no orphan holds "
        "remain, then returns a `409` or `422` response. When all holds succeed, `order-service` writes the `orders` "
        "row (`status = 'PENDING_PAYMENT'` for card or `'CONFIRMED'` for COD), `order_items`, `order_status_history`, "
        "and `order_outbox` inside one `order_db` transaction."
    )
    add_body(
        doc,
        "For card checkouts, final commitment happens asynchronously when Stripe posts a signed callback to "
        "`POST /api/v1/webhooks/stripe`. `payment-service` verifies the `Stripe-Signature` HMAC over the raw request "
        "body, checks `payment_webhook_events` to ignore duplicate deliveries, marks the payment intent succeeded, "
        "and writes a settlement event to `payment_outbox`. Consuming that message from RabbitMQ, `order-service` "
        "moves the order to `CONFIRMED` (`saga_status = 'COMPLETED'`) and commits the held stock "
        "(`InventoryGrpcService.Commit`, deducting both `on_hand_qty` and `reserved_qty`), coupon hold, and loyalty "
        "hold. In parallel, `notification-service` (`:4108`) consumes the confirmation event and sends an HTML "
        "receipt over SMTP. Later, once carrier delivery completes (`DELIVERED`), `order-service` credits `1%` "
        "(`100 bps`) of net merchandise paid to the member's loyalty wallet."
    )

    # 2.3 RMA Saga
    add_h2(doc, "2.3", "Multi-Service RMA Return and Refund Settlement Saga")
    add_body(
        doc,
        "Post-purchase returns differ from checkout because days can pass between a customer's return request and "
        "physical parcel inspection at the warehouse. **Figure 3** shows the four-service Return Merchandise "
        "Authorization (RMA) saga across `order-service`, `payment-service`, `inventory-service`, `customer-service`, "
        "and `notification-service`."
    )

    add_figure_plate(
        doc,
        3,
        "Multi-Service RMA Return and Refund Settlement Saga (UML Sequence)",
        f"{diagrams_dir}/fig3_rma_saga.png",
        landscape=False,
        max_w_cm=15.4,
        max_h_cm=15.0,
    )

    add_body(
        doc,
        "A member initiates a return via `POST /api/v1/orders/:id/returns`, while a guest uses "
        "`POST /api/v1/orders/:id/guest-returns` verified by contact email or phone. `order-service` checks that the "
        "order reached `DELIVERED` within the 14-day return window and that each item's `return_qty` fits within "
        "the remaining unreturned quantity. It also validates the refund channel: card orders use `STRIPE_REFUND`, "
        "guest COD orders require `BANK_TRANSFER` (because guests do not have a loyalty wallet), and member COD "
        "orders allow either `BANK_TRANSFER` or `LOYALTY_CREDIT`. Valid requests insert `order_returns` (`status = "
        "'REQUESTED'`, `customer_id = NULL` for guests) and `order_return_items`. Through `admin-bff :4302`, an "
        "administrator approves or rejects the request (`PATCH /api/v1/admin/returns/:id/review`) and later confirms "
        "physical warehouse inspection (`PATCH /api/v1/admin/returns/:id/receive`, moving status to `RECEIVED`)."
    )
    add_body(
        doc,
        "Calling `POST /api/v1/admin/returns/:id/settle` runs four checkpointed steps recorded directly on the "
        "`order_returns` row so an interrupted settlement can be safely retried:"
    )
    add_body(
        doc,
        "1. **Payment Refund Checkpoint (`payment_refund_id`)**: If `payment_refund_id` is still null, `order-service` "
        "calls `PaymentGrpcService.CreateRefund` for Stripe orders or records the bank/loyalty settlement reference, "
        "then saves `payment_refund_id` immediately.",
        after_pt=4,
    )
    add_body(
        doc,
        "2. **Inventory Restock Checkpoint (`inventory_restocked`)**: If `inventory_restocked` is false, each returned "
        "SKU is added back to `on_hand_qty` in `inventory-service`, emitting an inventory update event that refreshes "
        "`catalog_inventory_projection`, before setting `inventory_restocked = TRUE`.",
        after_pt=4,
    )
    add_body(
        doc,
        "3. **Loyalty Reconciliation Checkpoint (`loyalty_reversed`)**: For member orders, `order-service` refunds any "
        "redeemed points, grants COD credit points if `LOYALTY_CREDIT` was chosen, and claws back points earned on "
        "the returned items. Because a member might have already spent part of those earned points on a newer order, "
        "`order-service` queries `available_points` first and clamps the clawback so the wallet balance never goes "
        "negative, recording the net delta in `loyalty_ledger` and setting `loyalty_reversed = TRUE`.",
        after_pt=4,
    )
    add_body(
        doc,
        "4. **Finalization and Notification (`REFUNDED`)**: A final local transaction marks `order_returns.status = "
        "'REFUNDED'`, updates `orders.return_status = 'REFUNDED'`, and writes an outbox event so `notification-service` "
        "emails the refund confirmation.",
        after_pt=6,
    )

    # 2.4 NikeAI
    add_h2(doc, "2.4", "Conversational Shopping Concierge (NikeAI)")
    add_body(
        doc,
        "A common failure mode of retail chatbots is inventing product names, quoting outdated prices, or guessing "
        "shoe size availability from model weights alone. To prevent hallucinated catalog data while supporting "
        "natural Vietnamese and English conversation as well as photo-based shoe lookup, `ai-assistant-service` "
        "(`:4109`) pairs Google Gemini vision and tool calling with live microservice queries behind "
        "`POST /api/v1/ai/chat`. **Figure 4** shows its internal component layout."
    )

    add_figure_plate(
        doc,
        4,
        "Conversational Shopping Concierge (NikeAI) Component Architecture",
        f"{diagrams_dir}/fig4_agentic_nikeai.png",
        landscape=True,
    )

    add_body(
        doc,
        "Each chat request passes through an optional JWKS token guard: anonymous guests can search products by "
        "text or photo, compare models, get size advice, check public vouchers, and add items to their session "
        "cart, while signed-in members also unlock personal order status, loyalty balance lookup, and server-side "
        "member cart writes. The Assistant Orchestrator trims user input (`<= 500` characters, `<= 10` text-only "
        "history turns) and passes page context (current URL path, viewed product ID, and cart summary) into the "
        "Vercel AI SDK `generateText` loop running `gemini-flash-lite-latest` with a 3-step limit and a 22-second "
        "total timeout."
    )
    add_body(
        doc,
        "When a shopper uploads, pastes, or drops a shoe photo in the Storefront chat panel, the browser resizes "
        "and compresses the image onto a Canvas surface (maximum 1024 px edge, JPEG) before transmission, keeping "
        "session storage lightweight and omitting large binary payloads from subsequent conversation history. "
        "At the backend edge, the request controller permits image-only submissions, checks MIME allow-lists "
        "(`JPEG`, `PNG`, `WebP`), enforces a `1.5 MB` decoded ceiling, verifies binary file magic bytes, and "
        "passes the image buffer cleanly to Gemini Vision. If the photo shows footwear or sportswear, Gemini calls "
        "`find_similar_products_by_image` with extracted model, color, category, and style hints; the tool runs "
        "a single-step 3-tier cascade over `CatalogGrpcService` (`exact` model and color, then `same_model_other_color` "
        "relaxing color or generation number, then `similar_style` ranked by category and color) and returns top "
        "matching live SKUs. Unrelated photos receive a polite decline without querying inventory."
    )
    add_body(
        doc,
        "Structured UI cards and cart actions are built inside the Domain Tool Registry from gRPC and HTTP "
        "service responses; the language model writes only the conversational reply and follow-up suggestions. "
        "When a shopper asks to add a shoe to the cart without specifying color or size, `add_to_cart` returns an "
        "interactive `variant_picker` card listing live in-stock variants; once both attributes are known, it writes "
        "to `customer-service` and returns a `cart_added` confirmation card. If Gemini times out or returns an "
        "upstream error, the Fallback Router handles both text and multimodal requests cleanly: photo-only queries "
        "receive a polite prompt asking for the shoe name or color, whereas photo queries paired with text "
        "fall back to keyword search immediately."
    )

    tool_rows = [
        ["`search_catalog`", "Read (Public)", "`CatalogGrpcService.SearchProducts`", "`product_carousel`", "Queries Elasticsearch (with PostgreSQL fallback) by keyword, gender, category, price cap, color, and size."],
        ["`get_product_detail_and_stock`", "Read (Public)", "`CatalogGrpcService.GetProduct` + `InventoryGrpcService`", "`product_carousel`", "Loads full variant matrix (`size`, `color`, `available_qty`) for a single product."],
        ["`compare_products`", "Read (Public)", "`CatalogGrpcService.GetProduct` (2 to 3 items)", "`comparison_table`", "Builds side-by-side comparison of price, target gender, material, colors, and in-stock sizes."],
        ["`get_active_promotions`", "Read (Public)", "`PromotionGrpcService.ListCoupons`", "`voucher_list`", "Lists active coupons, checks cart subtotal against `min_order_vnd`, and displays any shortfall."],
        ["`recommend_nike_size`", "Read (Public)", "Footwear Size Calculator + `CatalogGrpcService`", "`size_guide`", "Maps foot length (`cm`) and fit preference (`snug`, `regular`, `wide`) to EU/US size and checks live stock."],
        ["`get_my_orders`", "Read (Member)", "`OrderGrpcService.ListOrders`", "`order_status` / `login_prompt`", "Returns recent member orders and payment states, or prompts guests to sign in or use Track Order."],
        ["`get_my_loyalty`", "Read (Member)", "`CustomerGrpcService.GetLoyaltyBalance`", "`loyalty_summary` / `login_prompt`", "Returns member point balance, tier label, and configured `VND` redemption value."],
        ["`find_similar_products_by_image`", "Read / Vision (Public)", "`CatalogGrpcService.SearchProducts` + `ListProducts`", "`product_carousel`", "Runs a 3-tier visual cascade (`exact`, `same_model_other_color`, `similar_style`), ranks top 4 live SKUs, and declines non-product photos."],
        ["`add_to_cart`", "Write (Guest & Member)", "`CatalogGrpcService` + `CustomerGrpcService.AddCartItem`", "`variant_picker` / `cart_added`", "Checks color and size; returns `variant_picker` if incomplete, or updates the cart and emits `ADD_TO_CART`."],
    ]
    add_spec_table(
        doc,
        "Table 2.1",
        "NikeAI Domain Tool Registry and Structured UI Card Contracts",
        ["Tool Identifier", "Access Scope", "Downstream Service Contract", "Emitted UI Card", "Functional Behavior"],
        tool_rows,
        [3.1, 2.2, 3.5, 2.5, 4.2],
        font_size=9.5,
    )


def build_chapter_3(doc, diagrams_dir: str):
    add_chapter_heading(doc, 3, "USE CASE MODELING")

    # 3.1 Actor Generalization
    add_h2(doc, "3.1", "Actor Generalization and System Boundary")
    add_body(
        doc,
        "User and external system interactions are summarized in 24 use cases (`UC-01` through `UC-24`) arranged "
        "into four functional bands inside the **Nike Digital Commerce & OMS Platform** boundary: (1) *Authentication, "
        "Discovery & Cart*, (2) *Checkout & Payment Core*, (3) *Member Services*, and (4) *Operations & "
        "Administration*. Human actors sit on the left side of the boundary and external cloud or carrier systems "
        "sit on the right."
    )
    add_body(
        doc,
        "To keep the diagram uncluttered, `Registered Member` connects to `Guest Customer` with a UML 2.5 "
        "generalization arrow. Through this inheritance, a signed-in member retains every guest interaction "
        "(`UC-01` through `UC-07`, including order tracking and RMA submission in `UC-06`) while adding member-only "
        "capabilities (`UC-13` through `UC-17`). `Operations Admin` is linked to back-office management goals "
        "(`UC-18` through `UC-24`) and also connects to `UC-01` (`Authenticate`) to sign in with an `ADMIN` account."
    )

    # 3.2 Diagram
    add_h2(doc, "3.2", "System Use Case Diagram")
    add_body(
        doc,
        "**Figure 5** shows the system-wide UML 2.5 Use Case Diagram. Sub-steps that always execute as part of a "
        "parent workflow use dashed `«include»` arrows pointing to the included use case: `UC-07 Place Checkout "
        "Order` includes `UC-08 Reserve Inventory`, `UC-09 Quote Shipping Fee`, and `UC-10 Process Payment`, while "
        "`UC-04 Add Item via NikeAI` includes `UC-05 Manage Shopping Cart`. Optional behaviors triggered only under "
        "specific conditions use dashed `«extend»` arrows with guard labels pointing back to the base use case: "
        "`UC-04` extends `UC-03` when `[variant confirmed]`, `UC-11 Apply Coupon Code` extends `UC-07` when "
        "`[coupon entered]`, and `UC-13 Redeem Loyalty Points` extends `UC-07` when `[points redeemed]`."
    )

    add_figure_plate(
        doc,
        5,
        "System-Wide UML Use Case Diagram (24 Use Cases)",
        f"{diagrams_dir}/fig5_use_case.png",
        landscape=False,
        max_w_cm=15.4,
        max_h_cm=18.2,
    )

    # 3.3 Traceability Matrix
    add_h2(doc, "3.3", "Use Case Traceability Matrix")
    add_body(
        doc,
        "**Table 3.1** links each of the 24 use cases to its participating actors, UML relationships, entry service, "
        "and downstream microservices."
    )

    uc_rows = [
        ["`UC-01`", "Authenticate (Sign In / Register)", "Guest, Member, Admin; Firebase, SMTP", "Base", "`storefront-bff` -> `identity-service`, `notification-service`"],
        ["`UC-02`", "Browse & Search Catalog", "Guest, Member", "Base", "`storefront-bff` -> `catalog-service` + Elasticsearch"],
        ["`UC-03`", "Consult Agentic NikeAI Concierge", "Guest, Member; Gemini API", "Extended by `UC-04`", "`ai-assistant-service` -> `catalog`, `inventory`, `promotion`, `order`, `customer`"],
        ["`UC-04`", "Add Item via NikeAI", "Guest, Member", "`«extend» UC-03`, `«include» UC-05`", "`ai-assistant-service` -> `customer-service`"],
        ["`UC-05`", "Manage Shopping Cart", "Guest, Member", "Included by `UC-04`", "`storefront-bff` -> `customer-service`, `catalog-service`"],
        ["`UC-06`", "Track Order & Request RMA", "Guest, Member", "Base", "`storefront-bff` -> `order-service`"],
        ["`UC-07`", "Place Checkout Order", "Guest, Member; SMTP", "`«include» UC-08,09,10`", "`storefront-bff` -> `order-service` + `notification-service`"],
        ["`UC-08`", "Reserve Inventory", "System (`UC-07`)", "Included by `UC-07`", "`order-service` -> `inventory-service` (`:50054`)"],
        ["`UC-09`", "Quote Shipping Fee", "System (`UC-07`); GHN API", "Included by `UC-07`", "`order-service` -> GHN Logistics API"],
        ["`UC-10`", "Process Payment", "System (`UC-07`); Stripe API", "Included by `UC-07`", "`order-service` -> `payment-service` (`:50056`) -> Stripe"],
        ["`UC-11`", "Apply Coupon Code", "Guest, Member", "`«extend» [coupon entered] UC-07`", "`order-service` -> `promotion-service` (`:50057`)"],
        ["`UC-12`", "Finalize Async Payment (Webhook)", "Stripe API; SMTP", "Async webhook settlement", "`storefront-bff` -> `payment-service` -> RabbitMQ -> `order`, `inventory`, `notification`"],
        ["`UC-13`", "Redeem Loyalty Points", "Registered Member", "`«extend» [points redeemed] UC-07`", "`order-service` -> `customer-service` (`:50052`)"],
        ["`UC-14`", "View Loyalty Wallet", "Registered Member", "Base", "`storefront-bff` -> `customer-service`"],
        ["`UC-15`", "View Order History", "Registered Member", "Base", "`storefront-bff` -> `order-service`"],
        ["`UC-16`", "Manage Profile, Addresses & Wishlist", "Registered Member", "Base", "`storefront-bff` -> `customer-service`"],
        ["`UC-17`", "Submit Verified Product Review", "Registered Member", "Base", "`storefront-bff` -> `order-service` + `catalog-service`"],
        ["`UC-18`", "Dispatch & Fulfill Shipments", "Operations Admin; GHN API", "Base", "`admin-bff` -> `order-service` -> GHN Logistics API"],
        ["`UC-19`", "Process & Settle RMA Returns", "Operations Admin; Stripe, SMTP", "Base", "`admin-bff` -> `order-service` -> `payment`, `inventory`, `customer`, `notification`"],
        ["`UC-20`", "Manage Product Catalog", "Operations Admin; Cloudinary", "Base", "`admin-bff` -> `catalog-service`, `inventory-service`, Cloudinary CDN"],
        ["`UC-21`", "Adjust Inventory Stock", "Operations Admin", "Base", "`admin-bff` -> `inventory-service` -> RabbitMQ -> `catalog-service`"],
        ["`UC-22`", "Manage Promotions & Loyalty Rules", "Operations Admin", "Base", "`admin-bff` -> `promotion-service`, `customer-service`"],
        ["`UC-23`", "Moderate Product Reviews", "Operations Admin", "Base", "`admin-bff` -> `catalog-service`"],
        ["`UC-24`", "View Operations Analytics", "Operations Admin", "Base", "`admin-bff` -> SQL aggregation across `order`, `catalog`, `customer`"],
    ]
    add_spec_table(
        doc,
        "Table 3.1",
        "Use Case Traceability Matrix (UC-01 to UC-24)",
        ["ID", "Use Case Name", "Participating Actors", "UML Relationship", "Execution Path & Owning Services"],
        uc_rows,
        [1.4, 3.6, 3.1, 2.7, 4.7],
        font_size=9.2,
    )
