const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const { authenticateCustomer } = require("../middleware/auth");

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Customer Registration
router.post("/register", async (req, res) => {
    try {
        const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
        const rawEmail = req.body.email ?? req.body.username;
        const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
        const password = typeof req.body.password === "string" ? req.body.password : "";
        const confirmPassword = req.body.confirmPassword;

        if (!name || !email || !password) {
            return res.status(400).json({
                message: "Full name, email address, and password are required."
            });
        }

        if (!EMAIL_RE.test(email)) {
            return res.status(400).json({
                message: "Please enter a valid email address."
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                message: "Password must be at least 6 characters long."
            });
        }

        if (confirmPassword !== undefined && password !== confirmPassword) {
            return res.status(400).json({
                message: "Password and Confirm Password do not match."
            });
        }

        const existingCustomer = await pool.query(
            "SELECT customer_id FROM customers WHERE LOWER(email) = LOWER($1)",
            [email]
        );

        if (existingCustomer.rows.length > 0) {
            return res.status(409).json({
                message: "Email is already registered."
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const result = await pool.query(
            `INSERT INTO customers (name, email, password_hash)
             VALUES ($1, $2, $3)
             RETURNING customer_id, name, email`,
            [name, email, passwordHash]
        );

        return res.status(201).json({
            message: "Registration Successful! Please Login.",
            customer: result.rows[0]
        });
    } catch (error) {
        console.error("Registration error:", error.message);
        return res.status(500).json({
            message: "Registration failed."
        });
    }
});

// Customer Login
router.post("/login", async (req, res) => {
    try {
        const rawEmail = req.body.email ?? req.body.username;
        const email = typeof rawEmail === "string" ? rawEmail.trim() : "";
        const password = typeof req.body.password === "string" ? req.body.password : "";

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required."
            });
        }

        const result = await pool.query(
            "SELECT customer_id, name, email, password_hash FROM customers WHERE LOWER(email) = LOWER($1)",
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                code: "NOT_REGISTERED",
                message: "You are not registered. Please create an account."
            });
        }

        const customer = result.rows[0];

        const passwordMatches = await bcrypt.compare(
            password,
            customer.password_hash
        );

        if (!passwordMatches) {
            return res.status(401).json({
                code: "INVALID_PASSWORD",
                message: "Incorrect password. Please try again."
            });
        }

        const secret = process.env.JWT_SECRET;
        if (!secret) {
            console.error("JWT_SECRET is not configured in backend/.env");
            return res.status(500).json({
                message: "Server authentication is not configured."
            });
        }

        const token = jwt.sign(
            {
                customer_id: customer.customer_id,
                email: customer.email,
                name: customer.name
            },
            secret,
            { expiresIn: "2h" }
        );

        return res.json({
            message: "Login successful!",
            token,
            customer: {
                customer_id: customer.customer_id,
                name: customer.name,
                email: customer.email
            }
        });
    } catch (error) {
        console.error("Login error:", error.message);
        return res.status(500).json({
            message: "Login failed."
        });
    }
});

// Verify active session & fetch current authenticated customer profile
router.get("/me", authenticateCustomer, async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT customer_id, name, email FROM customers WHERE customer_id = $1",
            [req.customer.customer_id]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({ message: "Account not found. Please log in again." });
        }

        return res.json({ customer: result.rows[0] });
    } catch (error) {
        console.error("Auth session check error:", error.message);
        return res.status(500).json({ message: "Could not verify session." });
    }
});

module.exports = router;
