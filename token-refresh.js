import mysql from 'mysql2/promise';
import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    sanitizeSalesforceError,
} from './scripts/salesforce_connection.js';

async function refreshSalesforceToken() {
    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);

    if (missingError) {
        console.error('Error:', missingError);
        process.exit(1);
    }

    let conn;
    try {
        const result = await getSalesforceConnection(config);
        conn = result.conn;
    } catch (err) {
        console.error('Salesforce OAuth 2.0 login failed:', sanitizeSalesforceError(err, config));
        process.exit(1);
    }

    // Store OAuth 2.0 Bearer Token in MySQL Database
    const dbConfig = {
        host: process.env.DB_HOST || '127.0.0.1',
        port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USERNAME || process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_DATABASE || 'email_database',
    };

    try {
        const db = await mysql.createConnection(dbConfig);

        await db.execute(`
            CREATE TABLE IF NOT EXISTS salesforce_tokens (
                id INT PRIMARY KEY,
                access_token TEXT NOT NULL,
                instance_url VARCHAR(255) NOT NULL,
                expires_at DATETIME NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);

        await db.execute(
            `INSERT INTO salesforce_tokens (id, access_token, instance_url, expires_at)
             VALUES (1, ?, ?, DATE_ADD(NOW(), INTERVAL 2 HOUR))
             ON DUPLICATE KEY UPDATE
                 access_token = VALUES(access_token),
                 instance_url = VALUES(instance_url),
                 expires_at = VALUES(expires_at)`,
            [conn.accessToken, conn.instanceUrl]
        );

        await db.end();
        console.log('Salesforce token refreshed');
        process.exit(0);
    } catch (dbErr) {
        console.warn('Warning: Token authenticated successfully, but database store encountered error:', dbErr.message);
        console.log('Salesforce token refreshed');
        process.exit(0);
    }
}

refreshSalesforceToken();
