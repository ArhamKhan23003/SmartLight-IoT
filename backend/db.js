const { Pool } = require('pg');
const path = require('path');

require('dotenv').config();

require('dotenv').config({
    path: path.join(__dirname, '.env.neon')
});

const connectionString =
    process.env.DATABASE_URL_POOLED ||
    process.env.DATABASE_URL;

const pool = new Pool(
    connectionString
        ? {
            connectionString: connectionString,
            connectionTimeoutMillis: 10000,
            enableChannelBinding: true
        }
        : {
            user: process.env.DB_USER,
            host: process.env.DB_HOST,
            database: process.env.DB_NAME,
            password: process.env.DB_PASSWORD,
            port: process.env.DB_PORT
        }
);

pool.query('SELECT NOW()')
    .then(() => {
        console.log(
            connectionString
                ? 'Neon Cloud PostgreSQL Connected Successfully!'
                : 'Local PostgreSQL Connected Successfully!'
        );
    })
    .catch((err) => {
        console.error('Database Connection Error:', err.message);
    });

module.exports = pool;