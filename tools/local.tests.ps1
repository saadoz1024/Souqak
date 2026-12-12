# Run after local.ps1 start. Uses only the current development services and fake paths.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
try {
    $failures = @()
    foreach ($path in @('reference.png','vendor/references/example.png','nested/TEST.PNG','archive/test.postman_collection','tmp/test.dpapi')) {
        git check-ignore --no-index --quiet -- $path
        if ($LASTEXITCODE -ne 0) { $failures += "Unprotected local input: $path" }
    }
    $check = & "$PSScriptRoot\local.ps1" check
    if ($check -notcontains 'Stock before update, after update, after rollback: 4, 3, 4') {
        $failures += 'Missing verified before, updated and restored quantities.'
    }

    if ($check -notcontains 'PostgreSQL SCRAM authentication verified from a separate client.') {
        $failures += 'Local trust can hide an invalid credential. Require authenticated network access.'
    }
    $docker = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($docker) { $docker = $docker.Source }
    else { $docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe' }
    $metadata = & $docker --context desktop-linux inspect --format '{{json .Config.Env}}' souqak-local-database-1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or !$metadata) { throw 'Cannot inspect local PostgreSQL configuration.' }
    if ($metadata -match '^POSTGRES_PASSWORD=') { $failures += 'Database password exposed in container environment.' }
    if ($metadata -notcontains 'POSTGRES_PASSWORD_FILE=/run/secrets/db_password') {
        $failures += 'Database secret file unavailable.'
    }
    if ($failures.Count) { throw ($failures -join [Environment]::NewLine) }
    Write-Output 'Reference file exclusions, database rollback, Mailpit and credential checks passed.'
} finally { Pop-Location }
