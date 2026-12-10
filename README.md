# eCart + E1 Order Scheduler + E2 Warehouse Allocation Engine

React (Vite + MUI) frontend, Express + PostgreSQL backend. When a customer orders, the backend's
**E2 engine** (`backend/e2/`) picks the warehouse(s): shortest road path (Dijkstra), split across up to 3
warehouses, Plus vs Regular ranking, top-3 plans with failover, and a PICKED -> PACKED -> SHIPPED workflow.

## Setup (once)
1. **Database (pgAdmin):** open a Query Tool on your ecart database and run `backend/sql/e2_setup.sql`.
   It only ADDS tables/columns (warehouse, warehouse_stock, route, shipment, order_details ...). Safe to run twice.
2. **Backend:** in `backend/`: `npm install`, copy `.env.example` to `.env`, fill in `DATABASE_URL`, `JWT_SECRET`, `E2_TOKEN`.
3. **Frontend:** in `frontend/`: `npm install`.

## Run
- Backend:  `cd backend && npm start`   (http://localhost:5000)
- Frontend: `cd frontend && npm run dev`

## Demo script
1. Register / log in, add a product to the cart (order more than one warehouse holds to see a split).
2. Choose the delivery area, optionally tick **Plus delivery**, place the order. The message shows the delivery estimate and number of warehouses.
3. Click **My orders** to see which warehouses ship it.
4. Warehouse staff advance the stages (token = `E2_TOKEN`):
   `PUT /api/fulfilment/orders/:id/stage`  body `{"warehouseId":1,"stage":"PICKED"}` -> `PACKED` -> `SHIPPED`
   (`FAILED` twice shows the retry and then the failover to the next plan).
5. `GET /api/fulfilment/metrics` shows allocations, failovers and workload per warehouse.

## How it fits together
- `routes/order.js` saves the order (ecart's own `inventory` total is reduced as before), then calls `e2.allocate(...)`.
- `e2/e3Local.js` is the stock manager: it takes/returns stock in `warehouse_stock` and cancels an order (restoring the shop total) if no warehouse can supply it.
- `routes/fulfilment.js` is the warehouse-staff API (needs `Authorization: Bearer <E2_TOKEN>`).
- Tests: `cd backend && npm test` (31 engine tests, no database needed).


## E1 - Concurrent Order Process Scheduler (`backend/e1/`)
Every `POST /api/orders` goes through E1 before it touches the database:

`request -> validate -> duplicate check (request_id) -> queue (Plus before Regular) -> worker slot -> place order (E3 stock lock) -> E2 allocation`

- **Workers:** at most `E1_WORKERS` (default 4) orders are processed at the same time.
- **Exactly once:** each order click carries a `request_id`; a repeat is rejected with 409 and the order runs once.
- **Synchronisation:** two orders for the same product never run together (critical-section key `product:<id>`); different products run in parallel.
- **Overload:** more than `E1_QUEUE_CAPACITY` (default 500) waiting orders -> HTTP 503 with `Retry-After`.
- **Worker failure:** if the order transaction fails before COMMIT the order goes back to the queue once; after COMMIT it is never retried.
- **Status / metrics:** `GET /api/orders/status/:requestId` (QUEUED, RUNNING, DONE, FAILED) and `GET /api/orders/metrics` (staff token) give queue length, active workers, average and maximum wait, average turnaround, retries, duplicates and rejections.
- **Limits:** the queue lives in memory of ONE backend process (lost on restart, not shared between several instances).
- Tests: `cd backend && npm test` (12 E1 tests + 31 E2 tests, no database needed).

## Deploy (one backend process)
1. PostgreSQL: create the database, run your ecart schema, then `backend/sql/e2_setup.sql` (E1 needs no new tables).
2. Backend: `cd backend && npm install --omit=dev`, copy `.env.example` to `.env` and set `DATABASE_URL`, `JWT_SECRET`, `E2_TOKEN`, then `npm start` (keep it running with `pm2 start server.js --name ekart`).
3. Frontend: set the API URL, `cd frontend && npm install && npm run build`, and serve `frontend/dist` from any static host.
4. Run exactly ONE backend instance, because the E1 queue is in memory.
