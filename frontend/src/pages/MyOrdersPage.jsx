import { useEffect, useState } from "react";
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Chip,
  CircularProgress,
  Alert,
  Divider,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import WarehouseOutlinedIcon from "@mui/icons-material/WarehouseOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import { formatCurrency, formatEta, ordersApi } from "../api";
import { NAVY } from "../theme";

function statusColor(status) {
  switch (status) {
    case "SHIPPED":
    case "ALLOCATED":
      return "success";
    case "PACKED":
    case "PICKED":
      return "primary";
    case "CONFIRMED":
      return "info";
    case "CANCELLED":
    case "FAILED":
      return "error";
    default:
      return "default";
  }
}

export default function MyOrdersPage({ auth, onNavigate, onAuthError }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadOrders = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError("");
    try {
      const res = await ordersApi.mine(auth.token);
      setOrders(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      if (err.response?.status === 401) {
        onAuthError();
        return;
      }
      setError(err.response?.data?.message || "Could not load your orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      if (!auth?.token) return;
      try {
        const res = await ordersApi.mine(auth.token);
        if (active) setOrders(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        if (!active) return;
        if (err.response?.status === 401) {
          onAuthError();
          return;
        }
        setError(err.response?.data?.message || "Could not load your orders.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [auth?.token, onAuthError]);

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
            My Orders
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Order history, warehouse allocation, shipment status, and delivery estimates for{" "}
            {auth?.customer?.name}.
          </Typography>
        </Box>

        <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap" }}>
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={loadOrders}>
            Refresh
          </Button>
          <Button
            variant="outlined"
            startIcon={<ArrowBackIcon />}
            onClick={() => onNavigate("/dashboard")}
            sx={{ borderColor: NAVY, color: NAVY }}
          >
            Back to Dashboard
          </Button>
        </Box>
      </Box>

      {error && <Alert severity="error">{error}</Alert>}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
          <CircularProgress />
        </Box>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 7, px: 3, textAlign: "center" }}>
            <ReceiptLongOutlinedIcon sx={{ fontSize: 56, color: "#94a3b8", mb: 1.5 }} />
            <Typography variant="h6" sx={{ color: NAVY, mb: 1 }}>
              You haven&apos;t placed any orders yet
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              Browse available products and place your first order.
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
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
          {orders.map((order) => {
            const shipments = Array.isArray(order.shipments) ? order.shipments : [];
            const etaMin =
              order.delivery_eta_min ??
              shipments.reduce((max, s) => (s.eta_min > max ? s.eta_min : max), 0);

            return (
              <Card key={order.order_id}>
                <CardContent sx={{ p: 3 }}>
                  <Box
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: { xs: "flex-start", sm: "center" },
                      flexDirection: { xs: "column", sm: "row" },
                      gap: 1.5,
                      mb: 1.5,
                    }}
                  >
                    <Box>
                      <Typography variant="h6" sx={{ color: NAVY }}>
                        Order #{order.order_id}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Placed:{" "}
                        {order.created_at
                          ? new Date(order.created_at).toLocaleString()
                          : "Recently"}
                      </Typography>
                    </Box>

                    <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                      <Chip
                        label={`Status: ${order.status}`}
                        color={statusColor(order.status)}
                        size="small"
                      />
                      <Chip
                        label={order.order_type === "PLUS" ? "PLUS Delivery" : "REGULAR"}
                        color={order.order_type === "PLUS" ? "primary" : "default"}
                        variant="outlined"
                        size="small"
                      />
                    </Box>
                  </Box>

                  <Divider sx={{ my: 1.5 }} />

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
                      <Typography variant="subtitle1" fontWeight={700} sx={{ color: NAVY }}>
                        {order.product_name}
                      </Typography>
                      {order.product_description && (
                        <Typography variant="body2" color="text.secondary">
                          {order.product_description}
                        </Typography>
                      )}
                      <Typography variant="body2" sx={{ mt: 0.5 }}>
                        Quantity: <strong>{order.quantity}</strong>
                        {order.unit_price != null && (
                          <> · Unit Price: {formatCurrency(order.unit_price)}</>
                        )}
                      </Typography>
                    </Box>

                    {order.total_price != null && (
                      <Box sx={{ textAlign: { xs: "left", sm: "right" } }}>
                        <Typography variant="caption" color="text.secondary" display="block">
                          Order Total
                        </Typography>
                        <Typography variant="h6" sx={{ color: NAVY, fontWeight: 700 }}>
                          {formatCurrency(order.total_price)}
                        </Typography>
                      </Box>
                    )}
                  </Box>

                  {/* Warehouse allocation, shipment status & delivery estimate */}
                  <Box
                    sx={{
                      bgcolor: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: 2,
                      p: 2,
                    }}
                  >
                    <Box
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 1,
                        mb: shipments.length > 0 ? 1.5 : 0,
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <LocalShippingOutlinedIcon fontSize="small" color="primary" />
                        <Typography variant="subtitle2" sx={{ color: NAVY }}>
                          Warehouse Allocation &amp; Shipments
                        </Typography>
                      </Box>

                      {etaMin > 0 && (
                        <Chip
                          size="small"
                          color="info"
                          variant="outlined"
                          label={`Delivery Estimate: ${formatEta(etaMin)}`}
                        />
                      )}
                    </Box>

                    {shipments.length === 0 ? (
                      <Typography variant="body2" color="text.secondary">
                        {order.status === "CANCELLED"
                          ? "Order was cancelled — no active warehouse allocation."
                          : "Warehouse allocation details are pending."}
                      </Typography>
                    ) : (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        {shipments.map((sh) => (
                          <Box
                            key={sh.shipment_id}
                            sx={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: 1,
                              bgcolor: "#ffffff",
                              border: "1px solid #e2e8f0",
                              borderRadius: 1.5,
                              px: 1.5,
                              py: 1,
                            }}
                          >
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <WarehouseOutlinedIcon fontSize="small" color="action" />
                              <Typography variant="body2" fontWeight={600}>
                                {sh.warehouse_name || `Warehouse #${sh.warehouse_id}`}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                (Shipment #{sh.shipment_id})
                              </Typography>
                            </Box>

                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              {sh.eta_min != null && (
                                <Typography variant="caption" color="text.secondary">
                                  ETA: {formatEta(sh.eta_min)}
                                </Typography>
                              )}
                              <Chip
                                label={sh.status}
                                color={statusColor(sh.status)}
                                size="small"
                              />
                            </Box>
                          </Box>
                        ))}
                      </Box>
                    )}
                  </Box>
                </CardContent>
              </Card>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
