# Run in a separate PowerShell process. Only Compose configuration parsing uses the real CLI.
$ErrorActionPreference = 'Stop'
$dockerCli = (Get-Command docker.exe -ErrorAction SilentlyContinue).Source
if (!$dockerCli) { $dockerCli = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe' }
$manifest = Join-Path (Split-Path $PSScriptRoot) 'compose.local.yaml'
$model = & $dockerCli compose --file $manifest --profile '*' config --no-interpolate --format json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$model.services.database) { throw 'Cannot validate Compose configuration' }
$readiness = $model.services.database.healthcheck.test
if ($readiness.Count -ne 2 -or $readiness[0] -cne 'CMD-SHELL' -or
    $readiness[1] -cne 'pg_isready -h 127.0.0.1 -p 5432 -U souqak_local -d souqak_dev') {
    throw 'Database readiness must use TCP on 127.0.0.1:5432 to avoid the initialization socket'
}
Write-Output 'PASS database readiness targets TCP 127.0.0.1:5432'

function Test-LocalAction($action, $scenario, $expectedError) {
    # Even if command interception breaks, the helper cannot discover Docker via PATH or its fallback.
    function Get-Command {
        if ($args[0] -ne 'docker.exe') { throw 'Unexpected executable lookup' }
        [pscustomobject]@{ Source = Join-Path $PSScriptRoot 'tests\docker.ps1' }
    }
    function Invoke-RestMethod { [pscustomobject]@{ Version = 'offline' } }

    $observed = @{}
    $failure = $null
    if ($scenario -eq 'missing') { $env:LOCALAPPDATA = Join-Path $sandbox 'empty' }
    elseif ($scenario -eq 'blank') { $env:LOCALAPPDATA = Join-Path $sandbox 'blank' }
    else { $env:LOCALAPPDATA = $sandbox }
    try { $output = & "$PSScriptRoot\local.ps1" $action }
    catch { $failure = $_.Exception.Message }
    if ($env:SOUQAK_LOCAL_DB_PASSWORD -ne $marker) { throw 'Helper did not restore its caller environment' }
    if ($expectedError) {
        if (!$failure -or $failure -notmatch $expectedError) { throw "Expected rejection for $scenario. Got '$failure'" }
        if ($observed.finished) { throw 'Reported success after a failed check' }
        if ($scenario -eq 'blank' -and $observed.up) { throw 'Empty saved credential reached Compose up' }
        if ($scenario -eq 'missing' -and ($observed.up -or (Test-Path $env:LOCALAPPDATA))) {
            throw 'Missing credential with existing volume must fail before initialization'
        }
        return
    }
    if ($failure) { throw $failure }
    if (!$observed.finished -or !$observed.client -or !($output -match 'SCRAM')) {
        throw 'Missing authenticated result'
    }
    if ($action -eq 'start' -and !$observed.afterWait) { throw 'Startup must verify authentication after readiness' }
    $client = $model.services.($observed.client)
    if (!$client -or $client.volumes -or $client.volumes_from -or $client.ports) {
        throw 'Probe must run without data mounts or published ports'
    }
    $mount = $client.secrets | Where-Object { $_.target -eq '/run/secrets/db_password' }
    if (!$client.profiles -or $mount.source -ne 'db_password') {
        throw 'Probe must be opt-in and use the mounted secret'
    }
    if ($model.secrets.db_password.environment -cne 'SOUQAK_LOCAL_DB_PASSWORD' -or !$observed.forwarded) {
        throw 'Synthetic credential did not reach the client'
    }
}

$previous = @($env:Path, $env:LOCALAPPDATA, $env:SOUQAK_LOCAL_DB_PASSWORD)
$sandbox = Join-Path ([IO.Path]::GetTempPath()) ("souqak-offline-" + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $sandbox
$folder = $fixture = $blank = $null
$failures = @()
try {
    $env:Path = $sandbox
    $env:LOCALAPPDATA = $sandbox
    $marker = [guid]::NewGuid().ToString('N')
    $env:SOUQAK_LOCAL_DB_PASSWORD = $marker
    $folder = New-Item -ItemType Directory -Path (Join-Path $sandbox 'Souqak')
    $fixture = Join-Path $folder.FullName 'local-postgres.dpapi'
    $expectedValue = [guid]::NewGuid().ToString('N')
    $synthetic = ConvertTo-SecureString $expectedValue -AsPlainText -Force
    [IO.File]::WriteAllText($fixture, ($synthetic | ConvertFrom-SecureString))
    $blank = New-Item -ItemType File -Path (Join-Path $sandbox 'blank\Souqak\local-postgres.dpapi') -Force
    $cases = @(
        @('start','missing','existing local database'),
        @('start','blank','credential'),
        @('start','unreadable','Compose action failed'),
        @('start','rejected','authentication'),
        @('start','trust','authentication'),
        @('start','same-address','authentication'),
        @('start','wrong-role','authentication'),
        @('start','empty','authentication'),
        @('start','late-failure','authentication'),
        @('start','extra-result','authentication'),
        @('start','valid',$null),
        @('check','trust','authentication'),
        @('check','bad-rollback','Database check failed'),
        @('check','valid',$null)
    )
    foreach ($case in $cases) {
        $label = "$($case[0]) $($case[1])"
        try { Test-LocalAction @case; Write-Output "PASS $label" }
        catch { $failures += "$label - $($_.Exception.Message)" }
    }
} finally {
    $env:Path, $env:LOCALAPPDATA, $env:SOUQAK_LOCAL_DB_PASSWORD = $previous
    if ($fixture -and (Test-Path -LiteralPath $fixture)) { Remove-Item -LiteralPath $fixture }
    if ($blank) {
        Remove-Item -LiteralPath $blank.FullName
        [IO.Directory]::Delete($blank.DirectoryName, $false)
        [IO.Directory]::Delete((Join-Path $sandbox 'blank'), $false)
    }
    if ($folder) { [IO.Directory]::Delete($folder.FullName, $false) }
    [IO.Directory]::Delete($sandbox, $false)
}
if ($failures.Count) { throw ($failures -join [Environment]::NewLine) }
