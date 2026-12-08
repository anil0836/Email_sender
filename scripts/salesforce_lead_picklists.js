import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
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
            fields: {},
        }));
        process.exit(0);
    }

    try {
        const { conn } = await getSalesforceConnection(config);

        const meta = await conn.sobject('Lead').describe();

        const TARGET_FIELDS = [
            { key: 'deal_category', apiName: 'Deal_Category__c' },
            { key: 'region', apiName: 'Region__c' },
            { key: 'country', apiName: 'Country_Custom__c' },
        ];

        const fieldResults = {};

        for (const target of TARGET_FIELDS) {
            const field = (meta.fields || []).find(
                (f) => f.name.toLowerCase() === target.apiName.toLowerCase()
            );

            if (field) {
                const activeValues = (field.picklistValues || [])
                    .filter((pv) => pv.active !== false)
                    .map((pv) => ({
                        label: pv.label || pv.value,
                        value: pv.value,
                        defaultValue: Boolean(pv.defaultValue),
                        validFor: pv.validFor || null,
                    }));

                if (target.apiName.toLowerCase() === 'region__c') {
                    const customRegion = 'Far East Asia + Southeast Asia Countries + Latin America';
                    if (!activeValues.some((v) => v.value.toLowerCase() === customRegion.toLowerCase())) {
                        activeValues.push({
                            label: customRegion,
                            value: customRegion,
                            defaultValue: false,
                            validFor: null,
                        });
                    }
                    activeValues.sort((a, b) => a.label.localeCompare(b.label));
                }

                fieldResults[target.apiName] = {
                    key: target.key,
                    name: field.name,
                    label: field.label,
                    type: field.type,
                    controllerName: field.controllerName || null,
                    values: activeValues,
                };
            } else {
                fieldResults[target.apiName] = {
                    key: target.key,
                    name: target.apiName,
                    label: target.apiName,
                    type: 'picklist',
                    controllerName: null,
                    values: [],
                };
            }
        }

        const recordTypes = (meta.recordTypeInfos || []).map((rt) => ({
            recordTypeId: rt.recordTypeId,
            name: rt.name,
            developerName: rt.developerName,
            available: rt.available,
            defaultRecordTypeMapping: rt.defaultRecordTypeMapping,
            master: rt.master,
        }));

        console.log(JSON.stringify({
            success: true,
            object: 'Lead',
            fields: fieldResults,
            recordTypes,
        }));
    } catch (err) {
        const friendlyError = sanitizeSalesforceError(err, config, 'Lead');
        console.log(JSON.stringify({
            success: false,
            error: friendlyError,
            errorCode: err.errorCode || err.name || 'SALESFORCE_ERROR',
            fields: {},
        }));
    }
}

main().catch((err) => {
    console.log(JSON.stringify({
        success: false,
        error: 'Unexpected server-side error during Salesforce execution: ' + (err.message || String(err)),
        errorCode: 'UNEXPECTED_ERROR',
        fields: {},
    }));
});
