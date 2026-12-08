import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    maskSensitiveValues,
    sanitizeSalesforceError,
} from './salesforce_connection.js';

async function main() {
    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);

    if (missingError) {
        console.log(JSON.stringify({
            success: false,
            error: missingError,
            errorCode: 'CREDENTIALS_MISSING',
            httpCode: 400,
        }));
        process.exit(0);
    }

    try {
        const { conn, tokenData, organizationId: parsedOrgId, userId: parsedUserId } = await getSalesforceConnection(config);

        let organizationId = parsedOrgId;
        let userId = parsedUserId;
        let username = '';

        try {
            const identity = await conn.identity();
            username = identity.username || '';
            organizationId = identity.organization_id || organizationId;
            userId = identity.user_id || userId;
        } catch {
            if (userId) {
                try {
                    const userRes = await conn.query(`SELECT Username FROM User WHERE Id = '${userId}' LIMIT 1`);
                    username = userRes.records?.[0]?.Username || '';
                } catch {
                    username = '';
                }
            }
        }

        const serverUrl = `${conn.instanceUrl}/services/data/v${config.apiVersion}`;
        const maskedSessionId = conn.accessToken
            ? `${conn.accessToken.substring(0, 20)}********************`
            : '';

        console.log(JSON.stringify({
            success: true,
            httpCode: 200,
            authFlow: 'oauth2_client_credentials',
            username: username || 'OAuth 2.0 Client Credentials',
            organizationId,
            userId,
            instanceUrl: conn.instanceUrl,
            serverUrl,
            maskedSessionId,
            tokenType: tokenData.token_type || 'Bearer',
            scope: tokenData.scope || '',
            apiVersion: config.apiVersion,
            loginUrl: config.myDomain,
            myDomain: config.myDomain,
        }));
    } catch (err) {
        const friendlyError = sanitizeSalesforceError(err, config);
        console.log(JSON.stringify({
            success: false,
            httpCode: err.httpStatus || 401,
            error: friendlyError,
            errorCode: err.errorCode || err.name || 'SALESFORCE_ERROR',
            rawError: maskSensitiveValues(err.message || err, config),
        }));
    }
}

main().catch((err) => {
    console.log(JSON.stringify({
        success: false,
        httpCode: 500,
        error: 'Unexpected server-side error: ' + (err.message || String(err)),
        errorCode: 'UNEXPECTED_ERROR',
    }));
});
