import pg from 'pg';

const { Pool } = pg;

const catalogPool = new Pool({
  connectionString: process.env.V2_CATALOG_DB_URL || 'postgres://v2_local:REPLACE_WITH_STRONG_LOCAL_PASSWORD@127.0.0.1:5432/catalog_db'
});

const inventoryPool = new Pool({
  connectionString: process.env.V2_INVENTORY_DB_URL || 'postgres://v2_local:REPLACE_WITH_STRONG_LOCAL_PASSWORD@127.0.0.1:5432/inventory_db'
});

async function main() {
  console.log('Seeding variants for products 21 to 39...');

  const { rows: products } = await catalogPool.query(
    'SELECT id, name, attributes FROM catalog_products WHERE id BETWEEN 21 AND 39 ORDER BY id'
  );

  const { rows: maxVar } = await catalogPool.query(
    'SELECT COALESCE(MAX(id), 0) as max_id FROM catalog_variants WHERE id < 900000000'
  );
  let nextId = Math.max(Number(maxVar[0].max_id) + 1, 500);

  for (const prod of products) {
    const { rows: existing } = await catalogPool.query(
      'SELECT id FROM catalog_variants WHERE product_id = $1',
      [prod.id]
    );

    if (existing.length > 0) {
      console.log(`Product ${prod.id} (${prod.name}) already has ${existing.length} variants. Skipping.`);
      continue;
    }

    const attrs = prod.attributes || {};
    let colors = [];
    if (Array.isArray(attrs.color)) {
      colors = attrs.color;
    } else if (typeof attrs.color === 'string' && attrs.color.trim()) {
      colors = [attrs.color.trim()];
    } else {
      colors = ['Mặc định'];
    }

    let sizes = [];
    if (Array.isArray(attrs.size)) {
      sizes = attrs.size;
    } else if (typeof attrs.size === 'string' && attrs.size.trim()) {
      sizes = [attrs.size.trim()];
    } else {
      sizes = ['One Size'];
    }

    console.log(`Adding variants for Product ${prod.id} (${prod.name}): ${colors.length} colors x ${sizes.length} sizes`);

    for (const color of colors) {
      for (const size of sizes) {
        const variantId = nextId++;
        const cleanSize = String(size).replace(/[^a-zA-Z0-9]/g, '');
        const cleanColor = String(color).substring(0, 3).toUpperCase();
        const randHash = Math.random().toString(36).substring(2, 6).toUpperCase();
        const sku = `NIKE-${prod.id}-${cleanSize}-${cleanColor}-${randHash}`;

        // Determine stock
        let stock = 30;
        if (prod.id === 38) {
          // Product 38: sizes 38 & 42 are OUT OF STOCK; sizes 39, 40, 41 are IN STOCK
          if (String(size) === '38' || String(size) === '42') {
            stock = 0;
          } else {
            stock = 25;
          }
        } else if (sizes.length > 2 && size === sizes[sizes.length - 1]) {
          // Last size is out of stock to demonstrate UI
          stock = 0;
        }

        // 1. Insert into catalog_variants
        await catalogPool.query(
          `INSERT INTO catalog_variants (id, product_id, sku, size, color, status, inventory_sync_status, version, inventory_status_synced_version)
           VALUES ($1, $2, $3, $4, $5, 'ACTIVE', 'SYNCED', 1, 1)`,
          [variantId, prod.id, sku, String(size), String(color)]
        );

        // 2. Insert into catalog_inventory_projection
        await catalogPool.query(
          `INSERT INTO catalog_inventory_projection (variant_id, on_hand_qty, reserved_qty, available_qty, stock_status, stock_version, updated_at)
           VALUES ($1, $2, 0, $2, 'ACTIVE', 1, NOW())
           ON CONFLICT (variant_id) DO UPDATE SET on_hand_qty = $2, available_qty = $2, stock_status = 'ACTIVE'`,
          [variantId, stock]
        );

        // 3. Insert into inventory_stock
        await inventoryPool.query(
          `INSERT INTO inventory_stock (variant_id, sku, on_hand_qty, reserved_qty, status, version, created_at, updated_at)
           VALUES ($1, $2, $3, 0, 'ACTIVE', 1, NOW(), NOW())
           ON CONFLICT (variant_id) DO UPDATE SET on_hand_qty = $3, status = 'ACTIVE'`,
          [variantId, sku, stock]
        );

        console.log(`  -> Variant ${variantId}: size=${size}, color=${color}, sku=${sku}, stock=${stock}`);
      }
    }
  }

  console.log('Seeding completed successfully!');
  await catalogPool.end();
  await inventoryPool.end();
}

main().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
