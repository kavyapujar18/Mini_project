const jwt = require("jsonwebtoken");

/**
 * Verify JWT bearer token from the Authorization header and attach decoded customer to req.customer.
 */
function authenticateCustomer(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Please log in to continue." });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
        console.error("JWT_SECRET is not configured in backend/.env");
        return res.status(500).json({ message: "Server authentication is not configured." });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
        return res.status(401).json({ message: "Please log in to continue." });
    }

    try {
        req.customer = jwt.verify(token, secret);
        return next();
    } catch {
        return res.status(401).json({ message: "Session expired. Please log in again." });
    }
}

module.exports = { authenticateCustomer };
