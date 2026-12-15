# Offline Docker boundary. No command is forwarded to the engine.
if ($args[0] -eq 'context' -and $args[1] -eq 'inspect') {
    'npipe:////./pipe/dockerDesktopLinuxEngine'
    exit 0
}
if ($args[0] -ne '--context' -or $args[1] -ne 'desktop-linux') { throw 'Unexpected Docker context' }
if ($args[2] -eq 'volume' -and $args[3] -eq 'ls') {
    'souqak-local_postgres_data'
    exit 0
}
if ($args[2] -ne 'compose') { throw 'Unexpected Docker command' }
switch ($args[7]) {
    'config' { exit 0 }
    'up' { $observed.up = $args -contains '--wait' }
    'exec' { if ($scenario -eq 'unreadable') { exit 1 } }
    'run' {
        if ($args -notcontains '--rm' -or $args -notcontains '--no-deps' -or $args -notcontains '-T') {
            throw 'Expected a disposable, noninteractive client without dependencies'
        }
        $observed.client = $args[[array]::IndexOf($args, '-ec') - 1]
        $observed.afterWait = $observed.up
        $observed.forwarded = $env:SOUQAK_LOCAL_DB_PASSWORD -ceq $expectedValue
        $sql = $input -join "`n"
        if ($sql -notmatch 'system_user' -or $sql -notmatch 'inet_client_addr') { throw 'Missing identity query' }
        if ($action -eq 'start' -and $sql -match 'BEGIN|CREATE|UPDATE') { throw 'Startup must only read identity' }
        if ($scenario -eq 'rejected') { exit 2 }
        switch ($scenario) {
            'trust' { '|t' }
            'same-address' { 'scram-sha-256:souqak_local|f' }
            'wrong-role' { 'scram-sha-256:other|t' }
            'empty' { exit 0 }
            default { 'scram-sha-256:souqak_local|t' }
        }
        if ($scenario -eq 'late-failure') { exit 1 }
        if ($scenario -eq 'extra-result') { 'unexpected' }
        if ($sql -match 'ROLLBACK TO SAVEPOINT') {
            'souqak_dev|4'
            '3'
            if ($scenario -eq 'bad-rollback') { '3' } else { '4' }
        }
    }
    'ps' { $observed.finished = $true }
    default { throw 'Unexpected Compose operation' }
}
exit 0
