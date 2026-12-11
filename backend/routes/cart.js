const express = require("express");
const pool = require("../config/db");
const { authenticateCustomer } = require("../middleware/auth");

const router = express.Router();

let cartTableReady = false;

async function ensureCartTable() {
    if (cartTableReady) return;
    await pool.query(`
        CREATE TABLE IF NOT EXISTS cart_items (
            cart_item_id  SERIAL PRIMARY KEY,
            customer_id   INT NOT NULL,
            product_id    INT NOT NULL,
            quantity      INT NOT NULL CHECK (quantity > 0),
            updated_at    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (customer_id, product_id)
        );
        CREATE INDEX IF NOT EXISTS idx_cart_items_customer ON cart_items (customer_id);
    `);
    cartTableReady = true;
}

async function fetchCustomerCart(customerId) {
    await ensureCartTable();
    const result = await pool.query(
        `SELECT
            c.product_id,
            c.quantity,
            p.product_name,
            p.description,
            p.price,
            i.stock_quantity
         FROM cart_items c
         JOIN products p ON p.product_id = c.product_id
         JOIN inventory i ON i.product_id = c.product_id
         WHERE c.customer_id = $1
         ORDER BY c.cart_item_id ASC`,
        [customerId]
    );
    return result.rows;
}

router.use(authenticateCustomer);

// Get current authenticated customer's cart
router.get("/", async (req, res) => {
    try {
        const items = await fetchCustomerCart(req.customer.customer_id);
        return res.json(items);
    } catch (error) {
        console.error("Fetch cart error:", error.message);
        return res.status(500).json({ message: "Failed to load shopping cart." });
    }
});

// Add quantity to cart (or increment existing item) with stock validation
router.post("/items", async (req, res) => {
    const productId = Number(req.body.product_id);
    const delta = req.body.quantity === undefined ? 1 : Number(req.body.quantity);

    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(delta) || delta <= 0) {
        return res.status(400).json({ message: "Valid product_id and positive quantity are required." });
    }

    try {
        await ensureCartTable();

        const stockRes = await pool.query(
            `SELECT p.product_id, p.product_name, i.stock_quantity
             FROM products p
             JOIN inventory i ON i.product_id = p.product_id
             WHERE p.product_id = $1`,
            [productId]
        );

        if (stockRes.rows.length === 0) {
            return res.status(404).json({ message: "Product not found." });
        }

        const stock = Number(stockRes.rows[0].stock_quantity);
        if (stock <= 0) {
            return res.status(409).json({ message: "This product is currently out of stock." });
        }

        const existingRes = await pool.query(
            `SELECT quantity FROM cart_items WHERE customer_id = $1 AND product_id = $2`,
            [req.customer.customer_id, productId]
        );
        const currentQty = existingRes.rows.length > 0 ? Number(existingRes.rows[0].quantity) : 0;
        const nextQty = currentQty + delta;

        if (nextQty > stock) {
            return res.status(409).json({
                message: `Cannot exceed available stock (${stock} available).`
            });
        }

        await pool.query(
            `INSERT INTO cart_items (customer_id, product_id, quantity, updated_at)
             VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
             ON CONFLICT (customer_id, product_id)
             DO UPDATE SET quantity = $3, updated_at = CURRENT_TIMESTAMP`,
            [req.customer.customer_id, productId, nextQty]
        );

        const items = await fetchCustomerCart(req.customer.customer_id);
        return res.status(200).json({ message: "Cart updated.", items });
    } catch (error) {
        console.error("Add to cart error:", error.message);
        return res.status(500).json({ message: "Failed to add product to cart." });
    }
});

// Set exact quantity for a product in the customer's cart
router.put("/items/:productId", async (req, res) => {
    const productId = Number(req.params.productId);
    const quantity = Number(req.body.quantity);

    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity < 0) {
        return res.status(400).json({ message: "Valid product_id and non-negative quantity are required." });
    }

    try {
        await ensureCartTable();

        if (quantity === 0) {
            await pool.query(
                `DELETE FROM cart_items WHERE customer_id = $1 AND product_id = $2`,
                [req.customer.customer_id, productId]
            );
            const items = await fetchCustomerCart(req.customer.customer_id);
            return res.json({ message: "Product removed from cart.", items });
        }

        const stockRes = await pool.query(
            `SELECT i.stock_quantity FROM inventory i WHERE i.product_id = $1`,
            [productId]
        );
        if (stockRes.rows.length === 0) {
            return res.status(404).json({ message: "Product not found." });
        }

        const stock = Number(stockRes.rows[0].stock_quantity);
        if (stock <= 0) {
            return res.status(409).json({ message: "This product is currently out of stock." });
        }
        if (quantity > stock) {
            return res.status(409).json({
                message: `Cannot exceed available stock (${stock} available).`
            });
        }

        await pool.query(
            `INSERT INTO cart_items (customer_id, product_id, quantity, updated_at)
             VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
             ON CONFLICT (customer_id, product_id)
             DO UPDATE SET quantity = $3, updated_at = CURRENT_TIMESTAMP`,
            [req.customer.customer_id, productId, quantity]
        );

        const items = await fetchCustomerCart(req.customer.customer_id);
        return res.json({ message: "Cart quantity updated.", items });
    } catch (error) {
        console.error("Update cart error:", error.message);
        return res.status(500).json({ message: "Failed to update cart quantity." });
    }
});

// Remove one product from the customer's cart
router.delete("/items/:productId", async (req, res) => {
    const productId = Number(req.params.productId);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ message: "Valid product_id is required." });
    }

    try {
        await ensureCartTable();
        await pool.query(
            `DELETE FROM cart_items WHERE customer_id = $1 AND product_id = $2`,
            [req.customer.customer_id, productId]
        );
        const items = await fetchCustomerCart(req.customer.customer_id);
        return res.json({ message: "Product removed from cart.", items });
    } catch (error) {
        console.error("Remove cart item error:", error.message);
        return res.status(500).json({ message: "Failed to remove product from cart." });
    }
});

// Clear the authenticated customer's entire cart
router.delete("/", async (req, res) => {
    try {
        await ensureCartTable();
        await pool.query(`DELETE FROM cart_items WHERE customer_id = $1`, [req.customer.customer_id]);
        return res.json({ message: "Cart cleared.", items: [] });
    } catch (error) {
        console.error("Clear cart error:", error.message);
        return res.status(500).json({ message: "Failed to clear cart." });
    }
});

module.exports = router;
