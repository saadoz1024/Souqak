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
    $protected = Get-Content -LiteralPath $secret -Raw | ConvertTo-SecureString
    $env:SOUQAK_LOCAL_DB_PASSWORD = [Net.NetworkCredential]::new('', $protected).Password
    Invoke-SouqakCompose config --quiet
    switch ($Action) {
        'start' { Invoke-SouqakCompose up -d --wait --wait-timeout 120 }
        'stop' { Invoke-SouqakCompose stop }
        'check' {
            $savedPgPassword = $env:PGPASSWORD
            try {
                $env:PGPASSWORD = $env:SOUQAK_LOCAL_DB_PASSWORD
                $query = 'BEGIN; CREATE TEMP TABLE probe (stock integer); INSERT INTO probe VALUES (4); UPDATE probe SET stock = stock - 1; SELECT current_database(), stock FROM probe; ROLLBACK;'
                $result = $query | & $docker @compose exec -T -e PGPASSWORD database psql -X -h 127.0.0.1 -U souqak_local -d souqak_dev -v ON_ERROR_STOP=1 -Atq
                if ($LASTEXITCODE -ne 0 -or $result -ne 'souqak_dev|3') { throw 'Database transaction failed.' }
                Write-Output 'Database transaction and rollback passed.'
            } finally { $env:PGPASSWORD = $savedPgPassword }
            $info = Invoke-RestMethod -Uri 'http://127.0.0.1:18025/api/v1/info' -TimeoutSec 5
            if (!$info.Version) { throw 'Mailpit API did not return a version.' }
            Write-Output "Mailpit $($info.Version) is responding."
        }
    }
    Invoke-SouqakCompose ps --all
} finally {
    $env:SOUQAK_LOCAL_DB_PASSWORD = $previous
}
