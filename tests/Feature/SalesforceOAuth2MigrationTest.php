<?php

namespace Tests\Feature;

use App\Services\SalesforceConfigService;
use App\Services\SalesforceLeadService;
use App\Services\SalesforceLeadSyncService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Symfony\Component\Process\Process;
use Tests\TestCase;

class SalesforceOAuth2MigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_salesforce_config_service_resolves_oauth2_credentials_and_masks_secrets(): void
    {
        Config::set('services.salesforce', [
            'my_domain' => 'https://example.my.salesforce.com/',
            'login_url' => 'https://example.my.salesforce.com/',
            'client_id' => 'CLIENT_ID_SECRET_ABC',
            'client_secret' => 'CLIENT_SECRET_XYZ_999',
            'api_version' => 'v61.0',
        ]);

        $service = app(SalesforceConfigService::class);
        $cfg = $service->getConfig();

        $this->assertSame('https://example.my.salesforce.com', $cfg['my_domain']);
        $this->assertSame('CLIENT_ID_SECRET_ABC', $cfg['client_id']);
        $this->assertSame('CLIENT_SECRET_XYZ_999', $cfg['client_secret']);
        $this->assertSame('61.0', $cfg['api_version']);
        $this->assertTrue($service->hasValidCredentials($cfg));

        $env = $service->buildProcessEnv($cfg);
        $this->assertSame('https://example.my.salesforce.com', $env['SF_MY_DOMAIN']);
        $this->assertSame('CLIENT_ID_SECRET_ABC', $env['SF_CLIENT_ID']);
        $this->assertSame('CLIENT_SECRET_XYZ_999', $env['SF_CLIENT_SECRET']);
        $this->assertSame('61.0', $env['SF_API_VERSION']);
        $this->assertArrayNotHasKey('SF_USERNAME', $env);
        $this->assertArrayNotHasKey('SF_PASSWORD', $env);

        $masked = $service->maskSecrets('Error for CLIENT_ID_SECRET_ABC with CLIENT_SECRET_XYZ_999');
        $this->assertStringNotContainsString('CLIENT_ID_SECRET_ABC', $masked);
        $this->assertStringNotContainsString('CLIENT_SECRET_XYZ_999', $masked);
    }

    public function test_salesforce_services_reject_missing_oauth2_credentials_cleanly(): void
    {
        Config::set('services.salesforce', [
            'my_domain' => '',
            'login_url' => '',
            'client_id' => '',
            'client_secret' => '',
            'api_version' => '61.0',
        ]);

        $leadService = app(SalesforceLeadService::class);

        $connRes = $leadService->testConnection();
        $this->assertFalse($connRes['success']);
        $this->assertSame('CREDENTIALS_MISSING', $connRes['errorCode']);
        $this->assertSame(400, $connRes['httpCode']);
        $this->assertStringContainsString('SALESFORCE_MY_DOMAIN', $connRes['error']);

        $leadsRes = $leadService->getLeads(25, 0, '', 'Ava');
        $this->assertFalse($leadsRes['success']);
        $this->assertSame('CREDENTIALS_MISSING', $leadsRes['errorCode']);

        $syncService = app(SalesforceLeadSyncService::class);
        $syncRes = $syncService->syncLeads(false, 'manual', 1);
        $this->assertFalse($syncRes['success']);
        $this->assertStringContainsString('SALESFORCE_CLIENT_ID', $syncRes['error']);
    }

    public function test_salesforce_test_route_uses_oauth2_client_credentials(): void
    {
        Config::set('services.salesforce', [
            'my_domain' => 'https://example.my.salesforce.com',
            'login_url' => 'https://example.my.salesforce.com',
            'client_id' => 'test-client-id-123',
            'client_secret' => 'test-client-secret-456',
            'api_version' => '61.0',
        ]);

        Http::fake([
            'https://example.my.salesforce.com/services/oauth2/token' => Http::response([
                'access_token' => '00Dxx0000001gPLEAY!AQ0AQFakeAccessTokenValue',
                'instance_url' => 'https://example.my.salesforce.com',
                'id' => 'https://login.salesforce.com/id/00Dxx0000001gPLEAY/005xx000001Sv8eAAC',
                'token_type' => 'Bearer',
                'scope' => 'api',
            ], 200),
            'https://login.salesforce.com/id/00Dxx0000001gPLEAY/005xx000001Sv8eAAC' => Http::response([
                'username' => 'oauth-user@example.com',
                'organization_id' => '00Dxx0000001gPLEAY',
                'user_id' => '005xx000001Sv8eAAC',
            ], 200),
        ]);

        $response = $this->get('/salesforce-test');
        $response->assertStatus(200);
        $response->assertSee('OAuth 2.0 Client Credentials');
        $response->assertSee('00Dxx0000001gPLEAY');
        $response->assertSee('005xx000001Sv8eAAC');
        $response->assertSee('oauth-user@example.com');
        $response->assertDontSee('test-client-secret-456');

        Http::assertSent(function ($request) {
            return $request->url() === 'https://example.my.salesforce.com/services/oauth2/token'
                && ($request['grant_type'] ?? null) === 'client_credentials'
                && ($request['client_id'] ?? null) === 'test-client-id-123'
                && ($request['client_secret'] ?? null) === 'test-client-secret-456';
        });
    }

    public function test_node_connection_script_reports_missing_credentials_without_fallback_leak(): void
    {
        $configService = app(SalesforceConfigService::class);
        $env = $configService->buildProcessEnv([
            'my_domain' => '',
            'client_id' => '',
            'client_secret' => '',
            'api_version' => '61.0',
        ]);

        $process = new Process(
            [$configService->resolveNodeBinary(), base_path('scripts/salesforce_test_connection.js')],
            base_path(),
            $env,
            null,
            15.0
        );
        $process->run();

        $this->assertTrue($process->isSuccessful(), $process->getErrorOutput());
        $json = json_decode(trim($process->getOutput()), true);

        $this->assertIsArray($json);
        $this->assertFalse($json['success']);
        $this->assertSame('CREDENTIALS_MISSING', $json['errorCode']);
    }
}
