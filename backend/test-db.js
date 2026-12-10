
const pool = require("./config/db");

async function testDatabase() {
    try {
        const result = await pool.query(
            "SELECT current_database(), current_user"
        );

        console.log("Database connected successfully!");
        console.log("Database:", result.rows[0].current_database);
        console.log("User:", result.rows[0].current_user);

    } catch (error) {
        console.error("Database connection failed:", error.message);
    } finally {
        await pool.end();
    }
}

testDatabase();
