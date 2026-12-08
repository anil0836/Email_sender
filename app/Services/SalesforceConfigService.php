<?php

namespace App\Services;

class SalesforceConfigService
{
    /**
     * Resolve normalized Salesforce OAuth 2.0 Client Credentials configuration.
     *
     * @return array{my_domain: string, client_id: string, client_secret: string, api_version: string}
     */
    public function getConfig(): array
    {
        $myDomainCfg = config('services.salesforce.my_domain');
        if ($myDomainCfg === null) {
            $myDomainCfg = config('services.salesforce.login_url');
        }
        $myDomain = (string) (
            $myDomainCfg !== null
                ? $myDomainCfg
                : env('SF_MY_DOMAIN', env('SALESFORCE_MY_DOMAIN', env('SF_LOGIN_URL', env('SALESFORCE_LOGIN_URL', ''))))
        );

        $clientIdCfg = config('services.salesforce.client_id');
        $clientId = (string) (
            $clientIdCfg !== null
                ? $clientIdCfg
                : env('SF_CLIENT_ID', env('SALESFORCE_CLIENT_ID', ''))
        );

        $clientSecretCfg = config('services.salesforce.client_secret');
        $clientSecret = (string) (
            $clientSecretCfg !== null
                ? $clientSecretCfg
                : env('SF_CLIENT_SECRET', env('SALESFORCE_CLIENT_SECRET', ''))
        );

        $apiVersionCfg = config('services.salesforce.api_version');
        $apiVersion = (string) (
            $apiVersionCfg !== null
                ? $apiVersionCfg
                : env('SF_API_VERSION', env('SALESFORCE_API_VERSION', '61.0'))
        );

        return [
            'my_domain' => rtrim(trim($myDomain), '/'),
            'client_id' => trim($clientId),
            'client_secret' => trim($clientSecret),
            'api_version' => ltrim(trim($apiVersion) ?: '61.0', 'vV'),
        ];
    }

    /**
     * Determine whether required OAuth 2.0 Client Credentials settings are populated.
     */
    public function hasValidCredentials(?array $config = null): bool
    {
        $cfg = $config ?? $this->getConfig();

        return $cfg['my_domain'] !== ''
            && $cfg['client_id'] !== ''
            && $cfg['client_secret'] !== '';
    }

    /**
     * Return a human-readable validation error when OAuth 2.0 settings are incomplete.
     */
    public function missingCredentialsMessage(?array $config = null): string
    {
        $cfg = $config ?? $this->getConfig();
        $missing = [];

        if ($cfg['my_domain'] === '') {
            $missing[] = 'SALESFORCE_MY_DOMAIN';
        }
        if ($cfg['client_id'] === '') {
            $missing[] = 'SALESFORCE_CLIENT_ID';
        }
        if ($cfg['client_secret'] === '') {
            $missing[] = 'SALESFORCE_CLIENT_SECRET';
        }

        $vars = !empty($missing)
            ? implode(', ', $missing)
            : 'SALESFORCE_MY_DOMAIN, SALESFORCE_CLIENT_ID, SALESFORCE_CLIENT_SECRET';

        return "Salesforce OAuth 2.0 credentials are not configured. Please set {$vars} in your .env file.";
    }

    /**
     * Build sanitized environment variables array for Node.js JSforce subprocesses.
     *
     * @return array<string, string>
     */
    public function buildProcessEnv(?array $config = null): array
    {
        $cfg = $config ?? $this->getConfig();
        $env = [];

        foreach ([
            'SystemRoot', 'WINDIR', 'TEMP', 'TMP',
            'HOME', 'USERPROFILE', 'APPDATA',
            'HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'NODE_EXTRA_CA_CERTS',
        ] as $key) {
            $val = getenv($key);
            if ($val !== false && $val !== '') {
                $env[$key] = $val;
            }
        }

        $pathVal = getenv('PATH');
        if ($pathVal === false || $pathVal === '') {
            $pathVal = getenv('Path') ?: ($_SERVER['PATH'] ?? '');
        }

        if (PHP_OS_FAMILY === 'Windows') {
            foreach (['C:\\Program Files\\nodejs', 'C:\\Windows\\system32', 'C:\\Windows'] as $extra) {
                if ($pathVal === '' || stripos($pathVal, $extra) === false) {
                    $pathVal = $pathVal !== '' ? ($pathVal . ';' . $extra) : $extra;
                }
            }
            $env['SystemRoot'] = $env['SystemRoot'] ?? 'C:\\Windows';
            $env['WINDIR'] = $env['WINDIR'] ?? 'C:\\Windows';
        } else {
            foreach (['/usr/local/bin', '/usr/bin', '/bin'] as $extra) {
                if ($pathVal === '' || !str_contains($pathVal, $extra)) {
                    $pathVal = $pathVal !== '' ? ($pathVal . ':' . $extra) : $extra;
                }
            }
        }

        if ($pathVal !== '') {
            $env['PATH'] = $pathVal;
        }

        $env['SF_MY_DOMAIN'] = $cfg['my_domain'];
        $env['SALESFORCE_MY_DOMAIN'] = $cfg['my_domain'];
        $env['SF_LOGIN_URL'] = $cfg['my_domain'];
        $env['SALESFORCE_LOGIN_URL'] = $cfg['my_domain'];
        $env['SF_CLIENT_ID'] = $cfg['client_id'];
        $env['SALESFORCE_CLIENT_ID'] = $cfg['client_id'];
        $env['SF_CLIENT_SECRET'] = $cfg['client_secret'];
        $env['SALESFORCE_CLIENT_SECRET'] = $cfg['client_secret'];
        $env['SF_API_VERSION'] = $cfg['api_version'];
        $env['SALESFORCE_API_VERSION'] = $cfg['api_version'];
        $env['NODE_PATH'] = base_path('node_modules');

        return $env;
    }

    /**
     * Resolve the Node.js binary path reliably across environments.
     */
    public function resolveNodeBinary(): string
    {
        $configured = trim((string) (config('services.salesforce.node_binary') ?? env('NODE_BINARY', '')));
        if ($configured !== '' && @file_exists($configured)) {
            return $configured;
        }

        $candidates = PHP_OS_FAMILY === 'Windows'
            ? [
                'C:\\Program Files\\nodejs\\node.exe',
                'C:\\Program Files (x86)\\nodejs\\node.exe',
                'C:\\Users\\lalee\\AppData\\Roaming\\nvm\\current\\node.exe',
            ]
            : [
                '/usr/local/bin/node',
                '/usr/bin/node',
                '/bin/node',
                '/opt/nodejs/bin/node',
            ];

        foreach ($candidates as $cand) {
            if (@file_exists($cand)) {
                return $cand;
            }
        }

        return 'node';
    }

    /**
     * Mask sensitive credential strings before logging or returning error text.
     *
     * @param array<int, string> $secrets
     */
    public function maskSecrets(string $text, array $secrets = []): string
    {
        $cfg = $this->getConfig();
        $allSecrets = array_merge($secrets, [
            $cfg['client_id'],
            $cfg['client_secret'],
        ]);

        foreach ($allSecrets as $secret) {
            if (is_string($secret) && trim($secret) !== '') {
                $text = str_replace($secret, '***', $text);
            }
        }

        return $text;
    }
}
