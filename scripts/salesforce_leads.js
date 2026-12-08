import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    sanitizeSalesforceError,
} from './salesforce_connection.js';

/**
 * Parse CLI arguments into key-value map
 */
function parseArgs() {
    const args = process.argv.slice(2);
    const params = {
        limit: 25,
        offset: 0,
        search: '',
        owner: '',
        primeOwnerId: '',
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--limit' && args[i + 1]) {
            params.limit = Math.max(1, Math.min(100, parseInt(args[i + 1], 10) || 25));
            i++;
        } else if (args[i] === '--offset' && args[i + 1]) {
            params.offset = Math.max(0, parseInt(args[i + 1], 10) || 0);
            i++;
        } else if (args[i] === '--search' && args[i + 1]) {
            params.search = args[i + 1].trim();
            i++;
        } else if (args[i] === '--owner' && args[i + 1]) {
            params.owner = args[i + 1].trim();
            i++;
        } else if (args[i] === '--prime-owner-id' && args[i + 1]) {
            params.primeOwnerId = args[i + 1].trim();
            i++;
        }
    }
    return params;
}

async function main() {
    const { limit, offset, search, owner, primeOwnerId } = parseArgs();

    // If no owner is specified, return empty result to guarantee no unauthorized exposure
    if (!owner && !primeOwnerId) {
        console.log(JSON.stringify({
            success: true,
            total: 0,
            limit,
            offset,
            page: Math.floor(offset / limit) + 1,
            totalPages: 1,
            records: [],
        }));
        process.exit(0);
    }

    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);

    if (missingError) {
        console.log(JSON.stringify({
            success: false,
            error: missingError,
            errorCode: 'CREDENTIALS_MISSING',
            total: 0,
            limit,
            offset,
            records: [],
        }));
        process.exit(0);
    }

    try {
        const { conn } = await getSalesforceConnection(config);

        const whereConditions = ['IsConverted = false'];

        if (owner && primeOwnerId) {
            const escapedOwner = owner.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const escapedPrime = primeOwnerId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            whereConditions.push(`(Custom_Owner__c = '${escapedOwner}' OR Prime_Owner__c = '${escapedPrime}' OR (Custom_Owner__c = NULL AND Owner.Name = '${escapedOwner}'))`);
        } else if (owner) {
            const escapedOwner = owner.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            whereConditions.push(`(Custom_Owner__c = '${escapedOwner}' OR (Custom_Owner__c = NULL AND Owner.Name = '${escapedOwner}'))`);
        } else if (primeOwnerId) {
            const escapedPrime = primeOwnerId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            whereConditions.push(`Prime_Owner__c = '${escapedPrime}'`);
        }

        if (search) {
            const escapedSearch = search.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            whereConditions.push(`(Name LIKE '%${escapedSearch}%' OR Company LIKE '%${escapedSearch}%' OR Email LIKE '%${escapedSearch}%' OR Status LIKE '%${escapedSearch}%')`);
        }
        const whereClause = ` WHERE ${whereConditions.join(' AND ')}`;

        let totalCount = 0;
        try {
            const countQuery = `SELECT COUNT() FROM Lead${whereClause}`;
            const countResult = await conn.query(countQuery);
            totalCount = countResult.totalSize || 0;
        } catch {
            totalCount = 0;
        }

        const soql = `
            SELECT
                Id,
                Name,
                FirstName,
                LastName,
                Company,
                Title,
                Email,
                Phone,
                MobilePhone,
                Status,
                LeadSource,
                OwnerId,
                Prime_Owner__c,
                Secondary_Owner__c,
                Custom_Owner__c,
                IsConverted,
                CreatedDate
            FROM Lead
            ${whereClause}
            ORDER BY CreatedDate DESC
            LIMIT ${limit}
            OFFSET ${offset}
        `.trim();

        const queryResult = await conn.query(soql);
        const rawRecords = queryResult.records || [];

        if (totalCount === 0) {
            totalCount = queryResult.totalSize || rawRecords.length;
        }

        const records = rawRecords.map((r) => ({
            Id: r.Id || '',
            Name: r.Name || (r.FirstName ? `${r.FirstName} ${r.LastName || ''}`.trim() : (r.LastName || 'Unknown')),
            FirstName: r.FirstName || '',
            LastName: r.LastName || '',
            Company: r.Company || '',
            Title: r.Title || '',
            Email: r.Email || '',
            Phone: r.Phone || '',
            MobilePhone: r.MobilePhone || '',
            Status: r.Status || 'New',
            LeadSource: r.LeadSource || '',
            OwnerId: r.OwnerId || '',
            PrimeOwnerId: r.Prime_Owner__c || '',
            SecondaryOwner: r.Secondary_Owner__c || '',
            CustomOwner: r.Custom_Owner__c || '',
            IsConverted: r.IsConverted === true || r.IsConverted === 'true',
            CreatedDate: r.CreatedDate || '',
        }));

        console.log(JSON.stringify({
            success: true,
            total: totalCount,
            limit,
            offset,
            page: Math.floor(offset / limit) + 1,
            totalPages: Math.max(1, Math.ceil(totalCount / limit)),
            records,
        }));
    } catch (err) {
        const friendlyError = sanitizeSalesforceError(err, config, 'Lead');
        console.log(JSON.stringify({
            success: false,
            error: friendlyError,
            errorCode: err.errorCode || err.name || 'SALESFORCE_ERROR',
            total: 0,
            limit,
            offset,
            records: [],
        }));
    }
}

main().catch((err) => {
    console.log(JSON.stringify({
        success: false,
        error: 'Unexpected server-side error during Salesforce execution: ' + (err.message || String(err)),
        errorCode: 'UNEXPECTED_ERROR',
        total: 0,
        records: [],
    }));
});
