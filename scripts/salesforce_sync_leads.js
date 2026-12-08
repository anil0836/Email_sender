import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    sanitizeSalesforceError,
} from './salesforce_connection.js';

/**
 * Parse CLI arguments
 */
function parseArgs() {
    const args = process.argv.slice(2);
    const params = {
        since: null,
        limit: null,
        full: false,
        today: false,
        order: 'DESC',
    };

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--since' && args[i + 1]) {
            params.since = args[i + 1].trim();
            i++;
        } else if (args[i] === '--limit' && args[i + 1]) {
            params.limit = parseInt(args[i + 1], 10) || null;
            i++;
        } else if (args[i] === '--full') {
            params.full = true;
        } else if (args[i] === '--today' || args[i] === '--from-today') {
            params.today = true;
        } else if (args[i] === '--order' && args[i + 1]) {
            params.order = args[i + 1].trim().toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
            i++;
        }
    }
    return params;
}

async function main() {
    const { since, limit, full, today, order } = parseArgs();

    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);

    if (missingError) {
        console.log(JSON.stringify({
            success: false,
            error: missingError,
            errorCode: 'CREDENTIALS_MISSING',
            records: [],
        }));
        process.exit(0);
    }

    try {
        const { conn } = await getSalesforceConnection(config);

        const fields = [
            'Id',
            'FirstName',
            'LastName',
            'Name',
            'Company',
            'Title',
            'Email',
            'Phone',
            'MobilePhone',
            'Website',
            'LeadSource',
            'Industry',
            'Status',
            'Street',
            'City',
            'State',
            'PostalCode',
            'Country',
            'OwnerId',
            'Prime_Owner__c',
            'Secondary_Owner__c',
            'Custom_Owner__c',
            'IsConverted',
            'CreatedDate',
            'LastModifiedDate',
        ];

        const whereConditions = ['IsConverted = false'];
        if (today) {
            whereConditions.push('LastModifiedDate >= TODAY');
        } else if (!full && since) {
            const cleanSince = since.includes('T') ? since : `${since}T00:00:00Z`;
            whereConditions.push(`LastModifiedDate > ${cleanSince}`);
        }
        const whereClause = ` WHERE ${whereConditions.join(' AND ')}`;

        let limitClause = '';
        if (limit && limit > 0) {
            limitClause = ` LIMIT ${limit}`;
        }

        const sortOrder = order || 'DESC';
        const soql = `SELECT ${fields.join(', ')} FROM Lead${whereClause} ORDER BY LastModifiedDate ${sortOrder}${limitClause}`.trim();

        const records = [];
        let maxLastModified = null;

        await new Promise((resolve, reject) => {
            conn.query(soql)
                .on('record', (r) => {
                    const mapped = {
                        salesforce_id: r.Id || '',
                        first_name: r.FirstName || '',
                        last_name: r.LastName || '',
                        name: r.Name || `${r.FirstName || ''} ${r.LastName || ''}`.trim() || '',
                        company: r.Company || '',
                        title: r.Title || '',
                        email: r.Email || '',
                        phone: r.Phone || '',
                        mobile_phone: r.MobilePhone || '',
                        website: r.Website || '',
                        lead_source: r.LeadSource || '',
                        industry: r.Industry || '',
                        status: r.Status || 'New',
                        street: r.Street || '',
                        city: r.City || '',
                        state: r.State || '',
                        postal_code: r.PostalCode || '',
                        country: r.Country || '',
                        owner_id: r.OwnerId || '',
                        prime_owner_id: r.Prime_Owner__c || '',
                        secondary_owner: r.Secondary_Owner__c || '',
                        custom_owner: r.Custom_Owner__c || '',
                        Custom_Owner__c: r.Custom_Owner__c || '',
                        is_converted: r.IsConverted === true || r.IsConverted === 'true',
                        IsConverted: r.IsConverted === true || r.IsConverted === 'true',
                        salesforce_created_at: r.CreatedDate || null,
                        salesforce_updated_at: r.LastModifiedDate || null,
                    };

                    if (r.LastModifiedDate) {
                        if (!maxLastModified || r.LastModifiedDate > maxLastModified) {
                            maxLastModified = r.LastModifiedDate;
                        }
                    }

                    records.push(mapped);
                })
                .on('end', () => resolve())
                .on('error', (err) => reject(err))
                .run({ autoFetch: true, maxFetch: limit || 100000 });
        });

        console.log(JSON.stringify({
            success: true,
            totalFetched: records.length,
            lastModifiedCheckpoint: maxLastModified,
            records,
        }));
    } catch (err) {
        const friendlyError = sanitizeSalesforceError(err, config, 'Lead');
        console.log(JSON.stringify({
            success: false,
            error: friendlyError,
            errorCode: err.errorCode || err.name || 'SALESFORCE_ERROR',
            records: [],
        }));
    }
}

main().catch((err) => {
    console.log(JSON.stringify({
        success: false,
        error: 'Execution error: ' + (err.message || String(err)),
        records: [],
    }));
});
