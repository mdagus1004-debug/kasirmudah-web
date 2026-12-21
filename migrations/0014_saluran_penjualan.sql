-- 0014_saluran_penjualan.sql
-- Manual sales channels (GrabFood, foodpanda, ShopeeFood, GoFood, WhatsApp)
-- No external delivery API connections. Commission tracked separately from tax.

ALTER TABLE orders ADD COLUMN saluran TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN saluran_nama TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN saluran_order_no TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN saluran_komisen_persen REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN saluran_komisen_sen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN saluran_markup_persen REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN saluran_harga_manual INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_kedai_saluran ON orders (kedai, saluran, status, created_at);
