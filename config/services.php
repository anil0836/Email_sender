<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'salesforce' => [
        'my_domain' => env('SF_MY_DOMAIN', env('SALESFORCE_MY_DOMAIN', env('SF_LOGIN_URL', env('SALESFORCE_LOGIN_URL', '')))),
        'login_url' => env('SF_MY_DOMAIN', env('SALESFORCE_MY_DOMAIN', env('SF_LOGIN_URL', env('SALESFORCE_LOGIN_URL', '')))),
        'client_id' => env('SF_CLIENT_ID', env('SALESFORCE_CLIENT_ID')),
        'client_secret' => env('SF_CLIENT_SECRET', env('SALESFORCE_CLIENT_SECRET')),
        'api_version' => env('SF_API_VERSION', env('SALESFORCE_API_VERSION', '61.0')),
        'node_binary' => env('NODE_BINARY'),
    ],

];
