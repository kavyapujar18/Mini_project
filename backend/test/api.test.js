"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.E2_TOKEN = process.env.E2_TOKEN || "test-e2-token";

const pool = require("../config/db");
const e2 = require("../e2");

// In-memory mock state for PostgreSQL pool queries so Express + E1 + E2 can be tested end-to-end without a live DB
function createMockState() {
  return {
    nextCustomerId: 1,
    nextOrderId: 100,
    nextShipmentId: 500,
    customers: [],
    products: [
      { product_id: 1, product_name: "Wireless Mouse", description: "Ergonomic mouse", price: 799, stock_quantity: 5 },
      { product_id: 2, product_name: "USB-C Hub", description: "7-in-1 hub", price: 1499, stock_quantity: 0 },
      { product_id: 3, product_name: "Mechanical Keyboard", description: "RGB keyboard", price: 2999, stock_quantity: 10 },
    ],
    cart: [], // { customer_id, product_id, quantity }
    orders: [], // { order_id, customer_id, product_id, quantity, status, order_type, shipping_region_id, created_at }
    shipments: [], // { shipment_id, order_id, warehouse_id, warehouse_name, status, eta_min, ship_date }
    warehouses: [
      { warehouse_id: 1, name: "Hubballi Warehouse" },
      { warehouse_id: 2, name: "Bengaluru Warehouse" },
    ],
  };
}

function installMocks(state) {
  const handleQuery = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("CREATE TABLE IF NOT EXISTS cart_items")) {
      return { rows: [], rowCount: 0 };
    }

    if (q.startsWith("SELECT customer_id FROM customers WHERE LOWER(email) = LOWER($1)")) {
      const email = String(params[0]).toLowerCase();
      const rows = state.customers.filter((c) => c.email.toLowerCase() === email).map((c) => ({ customer_id: c.customer_id }));
      return { rows, rowCount: rows.length };
    }

    if (q.startsWith("INSERT INTO customers (name, email, password_hash)")) {
      const customer = {
        customer_id: state.nextCustomerId++,
        name: params[0],
        email: params[1],
        password_hash: params[2],
      };
      state.customers.push(customer);
      return { rows: [{ customer_id: customer.customer_id, name: customer.name, email: customer.email }], rowCount: 1 };
    }

    if (q.startsWith("SELECT customer_id, name, email, password_hash FROM customers WHERE LOWER(email) = LOWER($1)")) {
      const email = String(params[0]).toLowerCase();
      const rows = state.customers.filter((c) => c.email.toLowerCase() === email);
      return { rows, rowCount: rows.length };
    }

    if (q.startsWith("SELECT customer_id, name, email FROM customers WHERE customer_id = $1")) {
      const rows = state.customers
        .filter((c) => c.customer_id === Number(params[0]))
        .map(({ customer_id, name, email }) => ({ customer_id, name, email }));
      return { rows, rowCount: rows.length };
    }

    if (q.includes("FROM products p JOIN inventory i ON p.product_id = i.product_id ORDER BY")) {
      return { rows: state.products.map((p) => ({ ...p })), rowCount: state.products.length };
    }

    if (q.includes("FROM cart_items c JOIN products p")) {
      const cid = Number(params[0]);
      const rows = state.cart
        .filter((c) => c.customer_id === cid)
        .map((c) => {
          const p = state.products.find((pr) => pr.product_id === c.product_id);
          return {
            product_id: p.product_id,
            quantity: c.quantity,
            product_name: p.product_name,
            description: p.description,
            price: p.price,
            stock_quantity: p.stock_quantity,
          };
        });
      return { rows, rowCount: rows.length };
    }

    if (q.includes("FROM products p JOIN inventory i ON i.product_id = p.product_id WHERE p.product_id = $1")) {
      const p = state.products.find((pr) => pr.product_id === Number(params[0]));
      return { rows: p ? [{ product_id: p.product_id, product_name: p.product_name, stock_quantity: p.stock_quantity }] : [], rowCount: p ? 1 : 0 };
    }

    if (q.startsWith("SELECT i.stock_quantity FROM inventory i WHERE i.product_id = $1")) {
      const p = state.products.find((pr) => pr.product_id === Number(params[0]));
      return { rows: p ? [{ stock_quantity: p.stock_quantity }] : [], rowCount: p ? 1 : 0 };
    }

    if (q.startsWith("SELECT quantity FROM cart_items WHERE customer_id = $1 AND product_id = $2")) {
      const row = state.cart.find((c) => c.customer_id === Number(params[0]) && c.product_id === Number(params[1]));
      return { rows: row ? [{ quantity: row.quantity }] : [], rowCount: row ? 1 : 0 };
    }

    if (q.startsWith("INSERT INTO cart_items")) {
      const [cid, pid, qty] = params.map(Number);
      const existing = state.cart.find((c) => c.customer_id === cid && c.product_id === pid);
      if (existing) existing.quantity = qty;
      else state.cart.push({ customer_id: cid, product_id: pid, quantity: qty });
      return { rows: [], rowCount: 1 };
    }

    if (q.startsWith("DELETE FROM cart_items WHERE customer_id = $1 AND product_id = $2")) {
      state.cart = state.cart.filter((c) => !(c.customer_id === Number(params[0]) && c.product_id === Number(params[1])));
      return { rows: [], rowCount: 1 };
    }

    if (q.startsWith("DELETE FROM cart_items WHERE customer_id = $1")) {
      state.cart = state.cart.filter((c) => c.customer_id !== Number(params[0]));
      return { rows: [], rowCount: 1 };
    }

    if (q.startsWith("UPDATE orders SET status = 'ALLOCATED' WHERE order_id = $1")) {
      const ord = state.orders.find((o) => o.order_id === Number(params[0]));
      if (ord) ord.status = "ALLOCATED";
      return { rows: [], rowCount: ord ? 1 : 0 };
    }

    if (q.startsWith("SELECT warehouse_id, name FROM warehouse WHERE warehouse_id = ANY")) {
      const ids = params[0].map(Number);
      const rows = state.warehouses.filter((w) => ids.includes(w.warehouse_id));
      return { rows, rowCount: rows.length };
    }

    if (q.includes("FROM orders o JOIN products p ON p.product_id = o.product_id")) {
      const cid = Number(params[0]);
      const rows = state.orders
        .filter((o) => o.customer_id === cid)
        .sort((a, b) => b.order_id - a.order_id)
        .map((o) => {
          const p = state.products.find((pr) => pr.product_id === o.product_id);
          const sh = state.shipments.filter((s) => s.order_id === o.order_id);
          const eta = sh.length ? Math.max(...sh.map((s) => s.eta_min)) : null;
          return {
            order_id: o.order_id,
            product_id: o.product_id,
            product_name: p.product_name,
            product_description: p.description,
            unit_price: p.price,
            total_price: o.quantity * p.price,
            quantity: o.quantity,
            status: o.status,
            order_type: o.order_type,
            shipping_region_id: o.shipping_region_id,
            created_at: o.created_at,
            delivery_eta_min: eta,
            shipments: sh,
          };
        });
      return { rows, rowCount: rows.length };
    }

    throw new Error(`Unhandled mock pool query: ${q}`);
  };

  pool.query = handleQuery;
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q === "BEGIN" || q === "COMMIT" || q === "ROLLBACK") return { rows: [], rowCount: 0 };
      if (q.startsWith("SELECT stock_quantity FROM inventory WHERE product_id = $1 FOR UPDATE")) {
        const p = state.products.find((pr) => pr.product_id === Number(params[0]));
        return { rows: p ? [{ stock_quantity: p.stock_quantity }] : [], rowCount: p ? 1 : 0 };
      }
      if (q.startsWith("UPDATE inventory SET stock_quantity = stock_quantity - $1")) {
        const p = state.products.find((pr) => pr.product_id === Number(params[1]));
        p.stock_quantity -= Number(params[0]);
        return { rows: [], rowCount: 1 };
      }
      if (q.startsWith("INSERT INTO orders")) {
        const ord = {
          order_id: state.nextOrderId++,
          customer_id: Number(params[0]),
          product_id: Number(params[1]),
          quantity: Number(params[2]),
          status: "CONFIRMED",
          order_type: params[3],
          shipping_region_id: Number(params[4]),
          created_at: new Date().toISOString(),
        };
        state.orders.push(ord);
        return { rows: [ord], rowCount: 1 };
      }
      if (q.startsWith("INSERT INTO order_details")) {
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`Unhandled mock client query: ${q}`);
    },
    release: () => {},
  });

  e2.allocate = async ({ orderId, items }) => {
    const shipmentId = state.nextShipmentId++;
    state.shipments.push({
      shipment_id: shipmentId,
      order_id: orderId,
      warehouse_id: 1,
      warehouse_name: "Hubballi Warehouse",
      status: "ALLOCATED",
      eta_min: 65,
      ship_date: null,
    });
    return {
      status: "ALLOCATED",
      orderId,
      round: 1,
      planRank: 1,
      etaMin: 65,
      split: false,
      parts: [{ warehouseId: 1, shipmentId, items, etaMin: 65 }],
    };
  };
}

function requestJson(baseUrl, method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => { raw += chunk; });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null });
          } catch {
            resolve({ status: res.statusCode, body: raw });
          }
        });
      }
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

test("eCart auth, cart, and E1+E2 order workflow integration", async () => {
  const state = createMockState();
  installMocks(state);
  const app = require("../server");

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Unregistered login returns exact prompt message
    const unregLogin = await requestJson(baseUrl, "POST", "/api/auth/login", {
      email: "newuser@example.com",
      password: "Password123",
    });
    assert.equal(unregLogin.status, 404);
    assert.equal(unregLogin.body.message, "You are not registered. Please create an account.");

    // 2. Register validation: password mismatch
    const mismatchReg = await requestJson(baseUrl, "POST", "/api/auth/register", {
      name: "Alice",
      email: "alice@example.com",
      password: "Password123",
      confirmPassword: "DifferentPassword",
    });
    assert.equal(mismatchReg.status, 400);

    // 3. Valid registration (does NOT return a login token)
    const reg = await requestJson(baseUrl, "POST", "/api/auth/register", {
      name: "Alice",
      email: "alice@example.com",
      password: "Password123",
      confirmPassword: "Password123",
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.message, "Registration Successful! Please Login.");
    assert.equal(reg.body.token, undefined);

    // 4. Duplicate registration rejected
    const dupReg = await requestJson(baseUrl, "POST", "/api/auth/register", {
      name: "Alice",
      email: "alice@example.com",
      password: "Password123",
      confirmPassword: "Password123",
    });
    assert.equal(dupReg.status, 409);

    // 5. Wrong password rejected
    const wrongPass = await requestJson(baseUrl, "POST", "/api/auth/login", {
      email: "alice@example.com",
      password: "WrongPassword",
    });
    assert.equal(wrongPass.status, 401);

    // 6. Successful login returns JWT + customer
    const login = await requestJson(baseUrl, "POST", "/api/auth/login", {
      email: "alice@example.com",
      password: "Password123",
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);
    assert.equal(login.body.customer.name, "Alice");
    const aliceToken = login.body.token;
    const aliceId = login.body.customer.customer_id;

    // 7. Protected endpoints reject missing/bad token
    const noAuthMe = await requestJson(baseUrl, "GET", "/api/auth/me");
    assert.equal(noAuthMe.status, 401);
    const noAuthOrders = await requestJson(baseUrl, "GET", "/api/orders/mine");
    assert.equal(noAuthOrders.status, 401);
    const validMe = await requestJson(baseUrl, "GET", "/api/auth/me", null, {
      Authorization: `Bearer ${aliceToken}`,
    });
    assert.equal(validMe.status, 200);
    assert.equal(validMe.body.customer.email, "alice@example.com");

    // 8. Cart stock validation & customer isolation
    const outOfStockAdd = await requestJson(
      baseUrl,
      "POST",
      "/api/cart/items",
      { product_id: 2, quantity: 1 },
      { Authorization: `Bearer ${aliceToken}` }
    );
    assert.equal(outOfStockAdd.status, 409);

    const addOk = await requestJson(
      baseUrl,
      "POST",
      "/api/cart/items",
      { product_id: 1, quantity: 2 },
      { Authorization: `Bearer ${aliceToken}` }
    );
    assert.equal(addOk.status, 200);
    assert.equal(addOk.body.items.length, 1);
    assert.equal(addOk.body.items[0].quantity, 2);

    const exceedStock = await requestJson(
      baseUrl,
      "PUT",
      "/api/cart/items/1",
      { quantity: 99 },
      { Authorization: `Bearer ${aliceToken}` }
    );
    assert.equal(exceedStock.status, 409);

    // Register & log in a second customer Bob to verify strict cart & order isolation
    await requestJson(baseUrl, "POST", "/api/auth/register", {
      name: "Bob",
      email: "bob@example.com",
      password: "Password123",
      confirmPassword: "Password123",
    });
    const bobLogin = await requestJson(baseUrl, "POST", "/api/auth/login", {
      email: "bob@example.com",
      password: "Password123",
    });
    const bobToken = bobLogin.body.token;
    const bobCart = await requestJson(baseUrl, "GET", "/api/cart", null, {
      Authorization: `Bearer ${bobToken}`,
    });
    assert.equal(bobCart.status, 200);
    assert.equal(bobCart.body.length, 0);

    // 9. Place order through E1 + E2, verify duplicate request_id blocked, stock updated, and My Orders isolated
    const orderPayload = {
      customer_id: aliceId,
      product_id: 1,
      quantity: 2,
      region_id: 4,
      tier: "PLUS",
      request_id: "chk-test-001",
    };
    const placed = await requestJson(baseUrl, "POST", "/api/orders", orderPayload, {
      Authorization: `Bearer ${aliceToken}`,
    });
    assert.equal(placed.status, 201);
    assert.equal(placed.body.order.status, "ALLOCATED");
    assert.equal(placed.body.allocation.etaMin, 65);
    assert.equal(placed.body.allocation.parts[0].warehouseName, "Hubballi Warehouse");
    assert.equal(state.products[0].stock_quantity, 3);

    const dupOrder = await requestJson(baseUrl, "POST", "/api/orders", orderPayload, {
      Authorization: `Bearer ${aliceToken}`,
    });
    assert.equal(dupOrder.status, 409);

    // Bob cannot place an order for Alice or see Alice's orders
    const spoofOrder = await requestJson(
      baseUrl,
      "POST",
      "/api/orders",
      { ...orderPayload, request_id: "chk-spoof-002" },
      { Authorization: `Bearer ${bobToken}` }
    );
    assert.equal(spoofOrder.status, 403);

    const aliceOrders = await requestJson(baseUrl, "GET", "/api/orders/mine", null, {
      Authorization: `Bearer ${aliceToken}`,
    });
    assert.equal(aliceOrders.status, 200);
    assert.equal(aliceOrders.body.length, 1);
    assert.equal(aliceOrders.body[0].delivery_eta_min, 65);
    assert.equal(aliceOrders.body[0].shipments[0].warehouse_name, "Hubballi Warehouse");

    const bobOrders = await requestJson(baseUrl, "GET", "/api/orders/mine", null, {
      Authorization: `Bearer ${bobToken}`,
    });
    assert.equal(bobOrders.status, 200);
    assert.equal(bobOrders.body.length, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
