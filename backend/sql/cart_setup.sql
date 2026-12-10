-- CART TABLE SETUP FOR EXISTING ECART DATABASE
-- Safe: only ADDS the cart_items table and index. Never drops or deletes existing data. Safe to run twice.

CREATE TABLE IF NOT EXISTS cart_items (
  cart_item_id  SERIAL PRIMARY KEY,
  customer_id   INT NOT NULL,
  product_id    INT NOT NULL,
  quantity      INT NOT NULL CHECK (quantity > 0),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (customer_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_customer ON cart_items (customer_id);
