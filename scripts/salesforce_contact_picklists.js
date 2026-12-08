import {
    getMissingCredentialsError,
    getSalesforceConfig,
    getSalesforceConnection,
    sanitizeSalesforceError,
} from './salesforce_connection.js';

async function getContactPicklists() {
    const config = getSalesforceConfig();
    const missingError = getMissingCredentialsError(config);

    if (missingError) {
        return {
            success: false,
            error: missingError,
            errorCode: 'CREDENTIALS_MISSING',
            fields: {},
        };
    }

    try {
        const { conn } = await getSalesforceConnection(config);

        const contactMeta = await conn.sobject('Contact').describe();

        const fieldResults = {};

        // 1. Deal Category: Deal_Category__c
        const dealCatField = (contactMeta.fields || []).find(
            (f) => f.name.toLowerCase() === 'deal_category__c'
        );

        if (dealCatField && dealCatField.picklistValues && dealCatField.picklistValues.length > 0) {
            fieldResults['Deal_Category__c'] = {
                key: 'deal_category',
                name: dealCatField.name,
                label: dealCatField.label || 'Deal Category',
                type: dealCatField.type,
                controllerName: dealCatField.controllerName || null,
                values: dealCatField.picklistValues
                    .filter((pv) => pv.active !== false)
                    .map((pv) => ({
                        label: pv.label || pv.value,
                        value: pv.value,
                        defaultValue: Boolean(pv.defaultValue),
                        validFor: pv.validFor || null,
                    })),
            };
        } else {
            fieldResults['Deal_Category__c'] = {
                key: 'deal_category',
                name: 'Deal_Category__c',
                label: 'Deal Category',
                type: 'multipicklist',
                controllerName: null,
                values: [],
            };
        }

        // 2. Region: Region_Acc__c
        const regionAccField = (contactMeta.fields || []).find(
            (f) => f.name.toLowerCase() === 'region_acc__c'
        );

        let regionValues = [];

        if (regionAccField && regionAccField.picklistValues && regionAccField.picklistValues.length > 0) {
            regionValues = regionAccField.picklistValues
                .filter((pv) => pv.active !== false)
                .map((pv) => ({
                    label: pv.label || pv.value,
                    value: pv.value,
                    defaultValue: Boolean(pv.defaultValue),
                    validFor: pv.validFor || null,
                }));
        } else {
            try {
                const accRes = await conn.query('SELECT Region__c FROM Account WHERE Region__c != null GROUP BY Region__c ORDER BY Region__c ASC');
                const distinct = (accRes.records || []).map((r) => r.Region__c).filter(Boolean);
                if (distinct.length > 0) {
                    regionValues = distinct.map((rVal) => ({
                        label: rVal,
                        value: rVal,
                        defaultValue: false,
                        validFor: null,
                    }));
                }
            } catch {
                try {
                    const leadMeta = await conn.sobject('Lead').describe();
                    const leadReg = (leadMeta.fields || []).find((f) => f.name.toLowerCase() === 'region__c');
                    if (leadReg && leadReg.picklistValues) {
                        regionValues = leadReg.picklistValues
                            .filter((pv) => pv.active !== false)
                            .map((pv) => ({
                                label: pv.label || pv.value,
                                value: pv.value,
                                defaultValue: Boolean(pv.defaultValue),
                                validFor: pv.validFor || null,
                            }));
                    }
                } catch {
                    const standardRegions = ['APAC', 'Canada', 'CEE', 'Eurasia', 'LATAM', 'MEA', 'Sub-Saharan Africa', 'USA', 'West Europe', 'Other'];
                    regionValues = standardRegions.map((r) => ({ label: r, value: r, defaultValue: false, validFor: null }));
                }
            }
        }

        const customRegion = 'Far East Asia + Southeast Asia Countries + Latin America';
        if (!regionValues.some((v) => v.value.toLowerCase() === customRegion.toLowerCase())) {
            regionValues.push({
                label: customRegion,
                value: customRegion,
                defaultValue: false,
                validFor: null,
            });
        }
        regionValues.sort((a, b) => a.label.localeCompare(b.label));

        fieldResults['Region_Acc__c'] = {
            key: 'region',
            name: regionAccField ? regionAccField.name : 'Region_Acc__c',
            label: regionAccField ? regionAccField.label : 'Region',
            type: regionAccField ? regionAccField.type : 'string',
            controllerName: regionAccField ? regionAccField.controllerName : null,
            values: regionValues,
        };

        // 3. Country: MailingCountry
        const countryField = (contactMeta.fields || []).find(
            (f) => f.name.toLowerCase() === 'mailingcountry'
        );
        const countryCodeField = (contactMeta.fields || []).find(
            (f) => f.name.toLowerCase() === 'mailingcountrycode'
        );

        let countryValues = [];

        if (countryCodeField && countryCodeField.picklistValues && countryCodeField.picklistValues.length > 0) {
            countryValues = countryCodeField.picklistValues
                .filter((pv) => pv.active !== false)
                .map((pv) => ({
                    label: pv.label || pv.value,
                    value: pv.label || pv.value,
                    code: pv.value,
                    defaultValue: Boolean(pv.defaultValue),
                    validFor: pv.validFor || null,
                }));
        } else if (countryField && countryField.picklistValues && countryField.picklistValues.length > 0) {
            countryValues = countryField.picklistValues
                .filter((pv) => pv.active !== false)
                .map((pv) => ({
                    label: pv.label || pv.value,
                    value: pv.value,
                    code: pv.value,
                    defaultValue: Boolean(pv.defaultValue),
                    validFor: pv.validFor || null,
                }));
        } else {
            try {
                const ctyRes = await conn.query('SELECT MailingCountry FROM Contact WHERE MailingCountry != null GROUP BY MailingCountry ORDER BY MailingCountry ASC');
                const distinctCountries = (ctyRes.records || []).map((r) => r.MailingCountry).filter(Boolean);
                countryValues = distinctCountries.map((c) => ({
                    label: c,
                    value: c,
                    code: c,
                    defaultValue: false,
                    validFor: null,
                }));
            } catch {
                try {
                    const leadMeta = await conn.sobject('Lead').describe();
                    const leadCty = (leadMeta.fields || []).find((f) => f.name.toLowerCase() === 'country_custom__c');
                    if (leadCty && leadCty.picklistValues) {
                        countryValues = leadCty.picklistValues
                            .filter((pv) => pv.active !== false)
                            .map((pv) => ({
                                label: pv.label || pv.value,
                                value: pv.value,
                                code: pv.value,
                                defaultValue: Boolean(pv.defaultValue),
                                validFor: pv.validFor || null,
                            }));
                    }
                } catch {
                    countryValues = [];
                }
            }
        }

        fieldResults['MailingCountry'] = {
            key: 'country',
            name: countryField ? countryField.name : 'MailingCountry',
            label: countryField ? countryField.label : 'Country',
            type: countryField ? countryField.type : 'string',
            controllerName: countryField ? countryField.controllerName : null,
            stateCountryPicklistsEnabled: Boolean(countryCodeField && countryCodeField.picklistValues && countryCodeField.picklistValues.length > 0),
            values: countryValues,
        };

        const recordTypes = (contactMeta.recordTypeInfos || []).map((rt) => ({
            recordTypeId: rt.recordTypeId,
            name: rt.name,
            developerName: rt.developerName,
            available: rt.available,
            defaultRecordTypeMapping: rt.defaultRecordTypeMapping,
            master: rt.master,
        }));

        return {
            success: true,
            object: 'Contact',
            cachedAt: new Date().toISOString(),
            fields: fieldResults,
            recordTypes,
        };
    } catch (err) {
        return {
            success: false,
            error: sanitizeSalesforceError(err, config, 'Contact'),
            errorCode: err.errorCode || err.name || 'SALESFORCE_ERROR',
            fields: {},
        };
    }
}

async function main() {
    const result = await getContactPicklists();
    console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
    console.error(JSON.stringify({
        success: false,
        error: String(err),
        fields: {},
    }));
    process.exit(1);
});
