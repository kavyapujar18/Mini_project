
const { Pool } = require("pg");
const path = require("path");
const dotenv = require("dotenv");

// Load backend/.env
dotenv.config({
    path: path.resolve(__dirname, "../.env")
});

const url = process.env.DATABASE_URL;

if (!url) {
    throw new Error("DATABASE_URL is missing in backend/.env");
}

const pool = new Pool({
    connectionString: url,
    ssl: false
});

pool.on("connect", () => {
    console.log("Connected to PostgreSQL");
});

pool.on("error", (err) => {
    console.error("PostgreSQL error:", err.message);
});

module.exports = pool;
