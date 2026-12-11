import axios from "axios";

export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
export const AUTH_STORAGE_KEY = "ecart_auth";

// Delivery areas known to the E2 warehouse road map
export const DELIVERY_AREAS = [
  { id: 4, name: "Hubballi Area" },
  { id: 5, name: "Bengaluru Area" },
];

export function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatEta(minutes) {
  if (minutes == null || Number.isNaN(Number(minutes))) return "Pending";
  const total = Math.round(Number(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m} min`;
}

let requestCounter = 0;

export function makeRequestId(prefix = "req") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  requestCounter += 1;
  return `${prefix}-${Date.now()}-${requestCounter}`;
}

export function isTokenExpired(token) {
  if (!token || typeof token !== "string") return true;
  const parts = token.split(".");
  if (parts.length !== 3) return true;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64));
    if (!payload.exp) return false;
    return payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

export function loadSavedAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.customer?.customer_id || isTokenExpired(parsed.token)) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthSession(authData) {
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authData));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function authHeaders(token) {
  return { headers: { Authorization: `Bearer ${token}` } };
}

export const authApi = {
  login: (payload) => axios.post(`${API_URL}/api/auth/login`, payload),
  register: (payload) => axios.post(`${API_URL}/api/auth/register`, payload),
  me: (token) => axios.get(`${API_URL}/api/auth/me`, authHeaders(token)),
};

export const productsApi = {
  list: () => axios.get(`${API_URL}/api/products`),
};

export const cartApi = {
  get: (token) => axios.get(`${API_URL}/api/cart`, authHeaders(token)),
  addItem: (token, productId, quantity = 1) =>
    axios.post(`${API_URL}/api/cart/items`, { product_id: productId, quantity }, authHeaders(token)),
  setItemQty: (token, productId, quantity) =>
    axios.put(`${API_URL}/api/cart/items/${productId}`, { quantity }, authHeaders(token)),
  removeItem: (token, productId) =>
    axios.delete(`${API_URL}/api/cart/items/${productId}`, authHeaders(token)),
  clear: (token) => axios.delete(`${API_URL}/api/cart`, authHeaders(token)),
};

export const ordersApi = {
  place: (token, payload) => axios.post(`${API_URL}/api/orders`, payload, authHeaders(token)),
  mine: (token) => axios.get(`${API_URL}/api/orders/mine`, authHeaders(token)),
};
