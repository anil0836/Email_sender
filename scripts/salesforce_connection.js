import fs from 'fs';
import path from 'path';
import jsforce from 'jsforce';

/**
 * Load .env values only when Salesforce env variables are not already defined
 * (preserves explicit empty values passed by parent processes such as Laravel).
 */
export function loadFallbackEnv() {
    const hasExplicitSalesforceEnv =
        process.env.SF_CLIENT_ID !== undefined ||
        process.env.SALESFORCE_CLIENT_ID !== undefined ||
        process.env.SF_CLIENT_SECRET !== undefined ||
        process.env.SALESFORCE_CLIENT_SECRET !== undefined;

    if (hasExplicitSalesforceEnv) {
        return;
    }

    try {
        const envPath = path.resolve(process.cwd(), '.env');
        if (!fs.existsSync(envPath)) {
            return;
        }
        const envContent = fs.readFileSync(envPath, 'utf8');
        for (const line of envContent.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx <= 0) continue;

            const key = trimmed.slice(0, eqIdx).trim();
            let val = trimmed.slice(eqIdx + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
            }
            if (process.env[key] === undefined) {
                process.env[key] = val;
            }
        }
    } catch {
        // Ignore fallback .env parsing errors
    }
}

/**
 * Resolve Salesforce OAuth 2.0 Client Credentials configuration from environment variables.
 */
export function getSalesforceConfig() {
    loadFallbackEnv();

    const rawDomain =
        process.env.SF_MY_DOMAIN ??
        process.env.SALESFORCE_MY_DOMAIN ??
        process.env.SF_LOGIN_URL ??
        process.env.SALESFORCE_LOGIN_URL ??
        '';
    const rawClientId = process.env.SF_CLIENT_ID ?? process.env.SALESFORCE_CLIENT_ID ?? '';
    const rawClientSecret = process.env.SF_CLIENT_SECRET ?? process.env.SALESFORCE_CLIENT_SECRET ?? '';
    const rawVersion = process.env.SF_API_VERSION ?? process.env.SALESFORCE_API_VERSION ?? '61.0';

    return {
        myDomain: String(rawDomain).trim().replace(/\/+$/, ''),
        clientId: String(rawClientId).trim(),
        clientSecret: String(rawClientSecret).trim(),
        apiVersion: String(rawVersion).trim().replace(/^v/i, '') || '61.0',
    };
}

/**
 * Validate required OAuth 2.0 settings and return a descriptive error string when incomplete.
 */
export function getMissingCredentialsError(config) {
    const missing = [];
    if (!config.myDomain) missing.push('SALESFORCE_MY_DOMAIN');
    if (!config.clientId) missing.push('SALESFORCE_CLIENT_ID');
    if (!config.clientSecret) missing.push('SALESFORCE_CLIENT_SECRET');

    if (missing.length === 0) {
        return null;
    }

    return `Salesforce OAuth 2.0 credentials are not configured. Please set ${missing.join(', ')} in your .env file.`;
}

/**
 * Mask secrets in arbitrary text before returning or logging errors.
 */
export function maskSensitiveValues(text, config = {}) {
    let out = String(text ?? '');
    if (config.clientId) {
        out = out.split(config.clientId).join('***');
    }
    if (config.clientSecret) {
        out = out.split(config.clientSecret).join('***');
    }
    return out;
}

/**
 * Categorize and sanitize Salesforce OAuth 2.0 / API errors.
 */
export function sanitizeSalesforceError(err, config = {}, objectLabel = 'Salesforce') {
    const rawMsg = err?.message || String(err);
    const code = err?.errorCode || err?.name || '';
    const lower = `${code} ${rawMsg}`.toLowerCase();
    let friendlyMsg = rawMsg;

    if (lower.includes('invalid_client') || lower.includes('invalid_client_id')) {
        friendlyMsg = 'Salesforce OAuth 2.0 authentication failed: Invalid Client ID (Consumer Key) or Client Secret (Consumer Secret).';
    } else if (lower.includes('unsupported_grant_type') || lower.includes('client_credentials')) {
        friendlyMsg = 'Salesforce OAuth 2.0 Client Credentials flow is not enabled or requires your My Domain URL (e.g. https://your-domain.my.salesforce.com) instead of login.salesforce.com.';
    } else if (lower.includes('invalid_grant') || lower.includes('access_denied') || lower.includes('authentication failure')) {
        friendlyMsg = 'Salesforce OAuth 2.0 authorization failed: Verify Client Credentials flow permissions and run-as user assignment on your Connected App / External Client App.';
    } else if (rawMsg.includes('INVALID_FIELD') || rawMsg.includes('No such column')) {
        friendlyMsg = `Salesforce SOQL error: One or more requested fields are not accessible or do not exist on the ${objectLabel} object in this organization.`;
    } else if (rawMsg.includes('NOT_FOUND') || rawMsg.includes('sObject type') || rawMsg.includes('INVALID_TYPE')) {
        friendlyMsg = `Salesforce ${objectLabel} object is not accessible with the current OAuth app user permissions.`;
    } else if (rawMsg.includes('ENOTFOUND') || rawMsg.includes('ECONNREFUSED') || rawMsg.includes('ETIMEDOUT') || rawMsg.includes('fetch failed')) {
        friendlyMsg = `Unable to connect to Salesforce My Domain endpoint (${config.myDomain || 'unset'}). Please check your network connection and SALESFORCE_MY_DOMAIN.`;
    }

    return maskSensitiveValues(friendlyMsg, config);
}

/**
 * Request an OAuth 2.0 access token using the Client Credentials flow.
 */
export async function requestOAuthAccessToken(config) {
    let parsedUrl;
    try {
        parsedUrl = new URL(config.myDomain);
    } catch {
        const err = new Error(`Invalid Salesforce My Domain URL: "${config.myDomain}". Expected format: https://your-domain.my.salesforce.com`);
        err.errorCode = 'INVALID_MY_DOMAIN';
        err.httpStatus = 400;
        throw err;
    }

    if (!['https:', 'http:'].includes(parsedUrl.protocol)) {
        const err = new Error(`Invalid Salesforce My Domain protocol: "${parsedUrl.protocol}". Expected https://`);
        err.errorCode = 'INVALID_MY_DOMAIN';
        err.httpStatus = 400;
        throw err;
    }

    const tokenUrl = `${config.myDomain}/services/oauth2/token`;
    const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
        },
        body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: config.clientId,
            client_secret: config.clientSecret,
        }),
    });

    const rawText = await response.text();
    let data = null;
    try {
        data = JSON.parse(rawText);
    } catch {
        data = null;
    }

    if (!response.ok || !data?.access_token) {
        const errorCode = data?.error || `HTTP_${response.status}`;
        const description = data?.error_description || rawText.slice(0, 300) || response.statusText || 'OAuth token request failed';
        const err = new Error(`Login Error: ${errorCode} - ${description}`);
        err.name = errorCode;
        err.errorCode = errorCode;
        err.httpStatus = response.status || 401;
        throw err;
    }

    return data;
}

/**
 * Parse organizationId and userId from Salesforce's OAuth identity URL.
 */
export function parseIdentityUrl(idUrl) {
    if (typeof idUrl !== 'string' || !idUrl.trim()) {
        return { organizationId: '', userId: '' };
    }
    try {
        const pathname = new URL(idUrl).pathname;
        const segments = pathname.split('/').filter(Boolean);
        if (segments.length >= 2) {
            return {
                organizationId: segments[segments.length - 2],
                userId: segments[segments.length - 1],
            };
        }
    } catch {
        // Ignore malformed identity URL
    }
    return { organizationId: '', userId: '' };
}

/**
 * Obtain an OAuth 2.0 Bearer token and return an initialized JSforce Connection.
 */
export async function getSalesforceConnection(configOverride = null) {
    const config = configOverride ? { ...getSalesforceConfig(), ...configOverride } : getSalesforceConfig();
    const missingErr = getMissingCredentialsError(config);
    if (missingErr) {
        const err = new Error(missingErr);
        err.errorCode = 'CREDENTIALS_MISSING';
        err.httpStatus = 400;
        throw err;
    }

    const tokenData = await requestOAuthAccessToken(config);
    const { organizationId, userId } = parseIdentityUrl(tokenData.id);
    const instanceUrl = String(tokenData.instance_url || config.myDomain).replace(/\/+$/, '');

    const conn = new jsforce.Connection({
        instanceUrl,
        accessToken: tokenData.access_token,
        version: config.apiVersion,
        refreshFn: async (_conn, callback) => {
            try {
                const refreshed = await requestOAuthAccessToken(config);
                callback(null, refreshed.access_token, refreshed);
            } catch (refreshErr) {
                callback(refreshErr);
            }
        },
    });

    if (organizationId && userId) {
        conn.userInfo = {
            id: userId,
            organizationId,
            url: tokenData.id,
        };
    }

    return {
        conn,
        config,
        tokenData,
        organizationId,
        userId,
    };
}
