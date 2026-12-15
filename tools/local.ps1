[CmdletBinding()]
param(
    [ValidateSet('start','status','check','stop')]
    [string]$Action = 'status'
)
$ErrorActionPreference = 'Stop'
$manifest = Join-Path (Split-Path $PSScriptRoot) 'compose.local.yaml'
$docker = Get-Command docker.exe -ErrorAction SilentlyContinue
if ($docker) { $docker = $docker.Source }
else { $docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe' }
if (!(Test-Path -LiteralPath $docker)) { throw 'Install Docker Desktop and start its Linux engine.' }

# Pin local operations to Docker Desktop, even if the user normally uses a remote context.
$target = & $docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}'
if ($LASTEXITCODE -ne 0 -or $target -ne 'npipe:////./pipe/dockerDesktopLinuxEngine') {
    throw 'Expected the local Docker Desktop Linux engine. Check docker context ls.'
}
$compose = @('--context','desktop-linux','compose','--project-name','souqak-local','--file',$manifest)
function Invoke-SouqakCompose {
    & $docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw "Local Compose action failed ($LASTEXITCODE)." }
}

# The database volume and its matching encrypted password persist across sessions.
$secret = Join-Path $env:LOCALAPPDATA 'Souqak\local-postgres.dpapi'
if (!(Test-Path -LiteralPath $secret)) {
    if ($Action -ne 'start') { throw 'Run tools/local.ps1 start first.' }
    $volume = & $docker --context desktop-linux volume ls --quiet --filter name=souqak-local_postgres_data
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop first.' }
    if ($volume) { throw 'An existing local database needs its original password. Recover it before starting.' }
    $null = New-Item -ItemType Directory -Path (Split-Path $secret) -Force
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $encrypted = ConvertTo-SecureString -String ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | ConvertFrom-SecureString
    $null = New-Item -Path $secret -ItemType File -Value $encrypted
}
$previous = $env:SOUQAK_LOCAL_DB_PASSWORD
try {
    try {
        $protected = Get-Content -LiteralPath $secret -Raw | ConvertTo-SecureString
        if (!$protected -or !$protected.Length) { throw 'Empty credential' }
    } catch {
        throw 'Cannot read the local database credential. Recover the original file for this Windows user.'
    }
    $env:SOUQAK_LOCAL_DB_PASSWORD = [Net.NetworkCredential]::new('', $protected).Password
    Invoke-SouqakCompose config --quiet
    if ($Action -eq 'start') {
        Invoke-SouqakCompose up -d --wait --wait-timeout 120 database mailpit
    }
    if ($Action -eq 'stop') { Invoke-SouqakCompose stop }

    if ($Action -in 'start','check') {
        # Readiness alone cannot prove the saved credential matches the database volume.
        $query = 'SELECT system_user, inet_client_addr() <> inet_server_addr();'
        if ($Action -eq 'check') {
            $query += "`n" + @'
BEGIN;
CREATE TEMP TABLE probe (stock integer);
INSERT INTO probe VALUES (4);
SELECT current_database(), stock FROM probe;
SAVEPOINT before_update;
UPDATE probe SET stock = stock - 1;
SELECT stock FROM probe;
ROLLBACK TO SAVEPOINT before_update;
SELECT stock FROM probe;
ROLLBACK;
'@
        }
        Invoke-SouqakCompose exec -T database sh -ec 'test -r /run/secrets/db_password && test -s /run/secrets/db_password'
        # Shell assignments preserve whitespace and glob characters without quotes in Windows PowerShell's native argv.
        $command = 'PGPASSWORD=$(cat /run/secrets/db_password); PGPASSWORD=${PGPASSWORD:?Empty database credential}; export PGPASSWORD; exec psql -w -X -h database -U souqak_local -d souqak_dev -v ON_ERROR_STOP=1 -Atq'
        $result = @($query | & $docker @compose run --rm --no-deps -T database-client -ec $command)
        if ($LASTEXITCODE -ne 0 -or $result.Count -eq 0 -or ($Action -eq 'start' -and $result.Count -ne 1) -or
            $result[0] -cne 'scram-sha-256:souqak_local|t') {
            throw 'Expected password authentication from a separate PostgreSQL client.'
        }
        Write-Output 'PostgreSQL SCRAM authentication verified from a separate client.'
        if ($Action -eq 'check') {
            if ($result.Count -ne 4 -or ($result[1..3] -join ',') -ne 'souqak_dev|4,3,4') {
                throw 'Database check failed. Expected stock to change from 4 to 3 and return to 4.'
            }
            Write-Output 'Stock before update, after update, after rollback: 4, 3, 4'
            $info = Invoke-RestMethod -Uri 'http://127.0.0.1:18025/api/v1/info' -TimeoutSec 5
            if (!$info.Version) { throw 'Mailpit API did not return a version.' }
            Write-Output "Mailpit $($info.Version) is responding."
        }
    }
    Invoke-SouqakCompose ps --all
} finally {
    $env:SOUQAK_LOCAL_DB_PASSWORD = $previous
}
