import fs from 'fs';
import path from 'path';
import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    sanitizeSalesforceError,
} from './salesforce_connection.js';

async function run() {
    const outputFile = process.argv[2] || path.join(process.cwd(), 'storage/app/salesforce/contact_custom_owners.jsonl');
    const dir = path.dirname(outputFile);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);
    if (missingError) {
        throw new Error(missingError);
    }

    const { conn } = await getSalesforceConnection(config);

    const writeStream = fs.createWriteStream(outputFile, { encoding: 'utf8' });
    let count = 0;

    await new Promise((resolve, reject) => {
        conn.query('SELECT Id, Custom_Owner__c FROM Contact')
            .on('record', (record) => {
                count++;
                const item = {
                    salesforce_id: record.Id,
                    Custom_Owner__c: record.Custom_Owner__c || null,
                };
                writeStream.write(JSON.stringify(item) + '\n');
            })
            .on('end', () => {
                writeStream.end(() => resolve());
            })
            .on('error', (err) => {
                writeStream.end();
                reject(err);
            })
            .run({ autoFetch: true, maxFetch: 100000 });
    });

    console.log(JSON.stringify({ success: true, count, outputFile }));
}

run().catch((err) => {
    const config = getSalesforceConfig();
    console.error(JSON.stringify({
        success: false,
        error: sanitizeSalesforceError(err, config, 'Contact'),
    }));
    process.exit(1);
});
