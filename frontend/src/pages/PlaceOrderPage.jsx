import { useEffect, useRef, useState } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Divider,
  Alert,
  TextField,
  MenuItem,
  FormControlLabel,
  Checkbox,
  Chip,
  CircularProgress,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import WarehouseOutlinedIcon from "@mui/icons-material/WarehouseOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DashboardIcon from "@mui/icons-material/Dashboard";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import {
  DELIVERY_AREAS,
  formatCurrency,
  formatEta,
  makeRequestId,
  ordersApi,
} from "../api";
import { NAVY } from "../theme";

export default function PlaceOrderPage({
  auth,
  cartItems,
  cartTotal,
  onOrderComplete,
  onRefreshProducts,
  onNavigate,
}) {
  const [regionId, setRegionId] = useState(4);
  const [plus, setPlus] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [orderSummary, setOrderSummary] = useState(null);
  const [checkoutSeed, setCheckoutSeed] = useState(() => makeRequestId("chk"));
  const submittingRef = useRef(false);

  // Re-fetch latest stock when entering the Place Order confirmation page
  useEffect(() => {
    onRefreshProducts();
  }, [onRefreshProducts]);

  const stockIssues = cartItems.filter(
    (item) => Number(item.stock_quantity) <= 0 || item.qty > Number(item.stock_quantity)
  );

  const handleConfirmOrder = async () => {
    if (submittingRef.current || placing) return;
    setError("");

    if (!auth?.token || !auth?.customer?.customer_id) {
      setError("Please log in before placing an order.");
      return;
    }

    if (cartItems.length === 0) {
      setError("Your shopping cart is empty.");
      return;
    }

    if (stockIssues.length > 0) {
      setError("Some items exceed available stock. Please adjust quantities in your cart.");
      return;
    }

    submittingRef.current = true;
    setPlacing(true);

    const placedOrders = [];
    const succeededProductIds = [];

    try {
      for (const item of cartItems) {
        const res = await ordersApi.place(auth.token, {
          customer_id: auth.customer.customer_id,
          product_id: item.product_id,
          quantity: item.qty,
          region_id: regionId,
          tier: plus ? "PLUS" : "REGULAR",
          // Deterministic per checkout attempt + product so E1 deduplication blocks accidental repeats
          request_id: `${checkoutSeed}-p${item.product_id}`,
        });

        placedOrders.push({
          ...res.data,
          product_name: item.product_name,
          unit_price: item.price,
          subtotal: item.qty * Number(item.price),
        });
        succeededProductIds.push(item.product_id);
      }

      await onOrderComplete(succeededProductIds);
      setOrderSummary({
        orders: placedOrders,
        regionName: DELIVERY_AREAS.find((a) => a.id === regionId)?.name || `Region ${regionId}`,
        tier: plus ? "PLUS" : "REGULAR",
        totalAmount: placedOrders.reduce((s, o) => s + Number(o.subtotal || 0), 0),
      });
    } catch (err) {
      if (succeededProductIds.length > 0) {
        await onOrderComplete(succeededProductIds);
      }
      setCheckoutSeed(makeRequestId("chk"));
      setError(
        err.response?.data?.message ||
          "Order placement could not be completed. Please review your cart and try again."
      );
      await onRefreshProducts();
    } finally {
      submittingRef.current = false;
      setPlacing(false);
    }
  };

  // Post-order confirmation view (shown ONLY after backend confirms order placement)
  if (orderSummary) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <Alert
          icon={<CheckCircleIcon fontSize="inherit" />}
          severity="success"
          variant="filled"
          sx={{ borderRadius: 3, py: 2 }}
        >
          <Typography variant="h6">Order Placed Successfully!</Typography>
          <Typography variant="body2">
            Your order has been scheduled by E1 and allocated across warehouses by E2.
          </Typography>
        </Alert>

        <Card>
          <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 2,
                mb: 2,
              }}
            >
              <Box>
                <Typography variant="h5" sx={{ color: NAVY }}>
                  Order Confirmation Details
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Delivery Area: {orderSummary.regionName} · Tier: {orderSummary.tier}
                </Typography>
              </Box>
              <Typography variant="h5" sx={{ color: NAVY, fontWeight: 800 }}>
                Total Paid: {formatCurrency(orderSummary.totalAmount)}
              </Typography>
            </Box>

            <Divider sx={{ my: 2 }} />

            <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
              {orderSummary.orders.map((entry) => {
                const { order, allocation } = entry;
                return (
                  <Card key={order.order_id} variant="outlined" sx={{ bgcolor: "#f8fafc" }}>
                    <CardContent sx={{ p: 2.5 }}>
                      <Box
                        sx={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 1,
                          mb: 1.5,
                        }}
                      >
                        <Typography variant="h6" sx={{ color: NAVY }}>
                          Order #{order.order_id} · {entry.product_name} × {order.quantity}
                        </Typography>
                        <Box sx={{ display: "flex", gap: 1 }}>
                          <Chip label={order.status} color="success" size="small" />
                          <Chip
                            label={order.order_type || orderSummary.tier}
                            color={order.order_type === "PLUS" ? "primary" : "default"}
                            size="small"
                            variant="outlined"
                          />
                        </Box>
                      </Box>

                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                        Amount: {formatCurrency(entry.subtotal)}
                      </Typography>

                      {allocation ? (
                        <Box
                          sx={{
                            bgcolor: "#ffffff",
                            border: "1px solid #e2e8f0",
                            borderRadius: 2,
                            p: 2,
                          }}
                        >
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                            <LocalShippingOutlinedIcon color="primary" fontSize="small" />
                            <Typography variant="subtitle2" sx={{ color: NAVY }}>
                              Estimated Delivery: {formatEta(allocation.etaMin)}
                            </Typography>
                            {allocation.split && (
                              <Chip label="Multi-Warehouse Split" size="small" color="info" />
                            )}
                          </Box>

                          {Array.isArray(allocation.parts) &&
                            allocation.parts.map((part) => (
                              <Box
                                key={`${order.order_id}-${part.warehouseId}`}
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  flexWrap: "wrap",
                                  gap: 1,
                                  py: 0.5,
                                }}
                              >
                                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                  <WarehouseOutlinedIcon fontSize="small" color="action" />
                                  <Typography variant="body2">
                                    {part.warehouseName || `Warehouse #${part.warehouseId}`} (Shipment #
                                    {part.shipmentId})
                                  </Typography>
                                </Box>
                                <Typography variant="body2" color="text.secondary">
                                  Qty:{" "}
                                  {part.items?.reduce((s, it) => s + Number(it.quantity), 0) ||
                                    order.quantity}{" "}
                                  · ETA: {formatEta(part.etaMin)}
                                </Typography>
                              </Box>
                            ))}
                        </Box>
                      ) : (
                        <Alert severity="info">
                          Warehouse allocation is pending confirmation.
                        </Alert>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </Box>

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, mt: 3.5 }}>
              <Button
                variant="contained"
                startIcon={<ReceiptLongIcon />}
                onClick={() => onNavigate("/orders")}
                sx={{ bgcolor: NAVY, "&:hover": { bgcolor: "#1e3a8a" } }}
              >
                View My Orders
              </Button>
              <Button
                variant="outlined"
                startIcon={<DashboardIcon />}
                onClick={() => onNavigate("/dashboard")}
                sx={{ borderColor: NAVY, color: NAVY }}
              >
                Back to Dashboard
              </Button>
              <Button variant="text" onClick={() => onNavigate("/products")} sx={{ color: NAVY }}>
                Continue Shopping
              </Button>
            </Box>
          </CardContent>
        </Card>
      </Box>
    );
  }

  // Pre-submission verification & confirmation view
  if (cartItems.length === 0) {
    return (
      <Card>
        <CardContent sx={{ p: 5, textAlign: "center" }}>
          <Typography variant="h5" sx={{ color: NAVY, mb: 1 }}>
            No items to place an order
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Your shopping cart is empty. Add products before proceeding to checkout.
          </Typography>
          <Button
            variant="contained"
            onClick={() => onNavigate("/products")}
            sx={{ bgcolor: NAVY, "&:hover": { bgcolor: "#1e3a8a" } }}
          >
            Browse Products
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: { xs: "flex-start", sm: "center" },
          flexDirection: { xs: "column", sm: "row" },
          gap: 2,
        }}
      >
        <Box>
          <Typography variant="h4" sx={{ color: NAVY }}>
            Confirm &amp; Place Order
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Review your selected items, delivery area, and E2 delivery priority before confirming.
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<ArrowBackIcon />}
          onClick={() => onNavigate("/cart")}
          disabled={placing}
          sx={{ borderColor: NAVY, color: NAVY }}
        >
          Back to Cart
        </Button>
      </Box>

      {error && <Alert severity="error">{error}</Alert>}

      {stockIssues.length > 0 && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => onNavigate("/cart")}>
              Update Cart
            </Button>
          }
        >
          Insufficient stock for:{" "}
          {stockIssues
            .map((i) => `${i.product_name} (requested ${i.qty}, available ${i.stock_quantity})`)
            .join(", ")}
          .
        </Alert>
      )}

      <Box
        sx={{
          display: "grid",
          gap: 3,
          gridTemplateColumns: { xs: "1fr", md: "3fr 2fr" },
          alignItems: "start",
        }}
      >
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" sx={{ color: NAVY, mb: 2 }}>
              Order Items Review
            </Typography>

            {cartItems.map((item, idx) => (
              <Box key={item.product_id}>
                {idx > 0 && <Divider sx={{ my: 1.5 }} />}
                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 2,
                  }}
                >
                  <Box>
                    <Typography variant="subtitle1" fontWeight={600} sx={{ color: NAVY }}>
                      {item.product_name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {formatCurrency(item.price)} × {item.qty} (In Stock: {item.stock_quantity})
                    </Typography>
                  </Box>
                  <Typography variant="subtitle1" fontWeight={700} sx={{ color: NAVY }}>
                    {formatCurrency(item.qty * Number(item.price))}
                  </Typography>
                </Box>
              </Box>
            ))}

            <Divider sx={{ my: 2 }} />

            <Box sx={{ display: "flex", justifyContent: "space-between" }}>
              <Typography variant="h6" sx={{ color: NAVY }}>
                Order Total
              </Typography>
              <Typography variant="h5" sx={{ color: NAVY, fontWeight: 800 }}>
                {formatCurrency(cartTotal)}
              </Typography>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardContent sx={{ p: 3 }}>
            <Typography variant="h6" sx={{ color: NAVY, mb: 2 }}>
              Delivery &amp; Confirmation
            </Typography>

            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Customer: <strong>{auth?.customer?.name}</strong> ({auth?.customer?.email})
            </Typography>

            <TextField
              select
              label="Delivery Area"
              fullWidth
              size="small"
              value={regionId}
              onChange={(e) => setRegionId(Number(e.target.value))}
              disabled={placing}
              sx={{ mb: 2 }}
            >
              {DELIVERY_AREAS.map((area) => (
                <MenuItem key={area.id} value={area.id}>
                  {area.name}
                </MenuItem>
              ))}
            </TextField>

            <FormControlLabel
              control={
                <Checkbox
                  checked={plus}
                  onChange={(e) => setPlus(e.target.checked)}
                  disabled={placing}
                />
              }
              label="Plus Delivery (E1 priority queue + fastest E2 warehouse)"
              sx={{ mb: 2 }}
            />

            <Alert severity="info" sx={{ mb: 2.5 }}>
              Clicking confirm submits your order once through the E1 Order Scheduler and E2 Warehouse
              Allocation Engine.
            </Alert>

            <Button
              variant="contained"
              color="success"
              fullWidth
              size="large"
              disabled={placing || stockIssues.length > 0}
              startIcon={
                placing ? <CircularProgress size={18} color="inherit" /> : <CheckCircleIcon />
              }
              onClick={handleConfirmOrder}
              sx={{ py: 1.3 }}
            >
              {placing ? "Processing Order..." : "Confirm & Place Order"}
            </Button>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}
