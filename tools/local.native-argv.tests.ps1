# Run with powershell.exe or pwsh.exe on Windows. The executable captures argv without using Docker.
$ErrorActionPreference = 'Stop'
$helper = Join-Path $PSScriptRoot 'local.ps1'
$manifest = Join-Path (Split-Path $PSScriptRoot) 'compose.local.yaml'
$compiler = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework C# compiler is required.' }

$tokens = $parseErrors = $null
$script = [System.Management.Automation.Language.Parser]::ParseFile($helper, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors) { throw 'Cannot parse local.ps1.' }
# Read the shell argument before PowerShell marshals it into the native command line.
$command = $script.Find({
    param($node)
    $node -is [System.Management.Automation.Language.AssignmentStatementAst] -and
        $node.Left.Extent.Text -ceq '$command'
}, $true)
$shellProgram = $command.Right.Expression.SafeGetValue()

$sandbox = Join-Path ([IO.Path]::GetTempPath()) ("souqak native argv " + [guid]::NewGuid().ToString('N'))
$credentialDir = Join-Path $sandbox 'Souqak'
$credentialFile = Join-Path $credentialDir 'local-postgres.dpapi'
$nativeSource = Join-Path $sandbox 'DockerArgv.cs'
$nativeDocker = Join-Path $sandbox 'docker.exe'
$capture = Join-Path $sandbox 'argv.txt'
$previous = @($env:Path, $env:LOCALAPPDATA, $env:SOUQAK_LOCAL_DB_PASSWORD, $env:SOUQAK_TEST_DB_PASSWORD)

function Get-Command {
    if ($args[0] -cne 'docker.exe') { throw 'Unexpected executable lookup.' }
    [pscustomobject]@{ Source = $nativeDocker }
}
function Invoke-RestMethod { [pscustomobject]@{ Version = 'offline' } }

try {
    $null = New-Item -ItemType Directory -Path $credentialDir
    [IO.File]::WriteAllText($nativeSource, @'
using System;
using System.IO;

public static class DockerArgv
{
    public static int Main(string[] args)
    {
        if (args.Length == 5 && args[0] == "context" && args[1] == "inspect")
        {
            Console.WriteLine("npipe:////./pipe/dockerDesktopLinuxEngine");
            return 0;
        }
        if (args.Length < 8 || args[2] != "compose") return 1;
        switch (args[7])
        {
            case "config":
            case "up":
            case "exec":
            case "ps":
                return 0;
            case "run":
                File.WriteAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "argv.txt"), args);
                if (Environment.GetEnvironmentVariable("SOUQAK_LOCAL_DB_PASSWORD") !=
                    Environment.GetEnvironmentVariable("SOUQAK_TEST_DB_PASSWORD")) return 2;
                string sql = Console.In.ReadToEnd();
                Console.WriteLine("scram-sha-256:souqak_local|t");
                if (sql.Contains("ROLLBACK TO SAVEPOINT"))
                {
                    Console.WriteLine("souqak_dev|4");
                    Console.WriteLine("3");
                    Console.WriteLine("4");
                }
                return 0;
            default:
                return 1;
        }
    }
}
'@)
    & $compiler /nologo /target:exe "/out:$nativeDocker" $nativeSource
    if ($LASTEXITCODE -ne 0) { throw 'Cannot compile the inert argv executable.' }

    $env:Path = $sandbox
    $env:LOCALAPPDATA = $sandbox
    $env:SOUQAK_TEST_DB_PASSWORD = '  synthetic-"'' $&;*?[]\=  '
    $marker = [guid]::NewGuid().ToString('N')
    $env:SOUQAK_LOCAL_DB_PASSWORD = $marker
    $protected = ConvertTo-SecureString $env:SOUQAK_TEST_DB_PASSWORD -AsPlainText -Force | ConvertFrom-SecureString
    [IO.File]::WriteAllText($credentialFile, $protected)

    $expectedArgs = @('--context', 'desktop-linux', 'compose', '--project-name', 'souqak-local',
        '--file', $manifest, 'run', '--rm', '--no-deps', '-T', 'database-client', '-ec', $shellProgram)
    $failures = @()
    foreach ($action in 'start', 'check') {
        [IO.File]::Delete($capture)
        $output = & $helper $action
        $actualArgs = [IO.File]::ReadAllLines($capture)
        if (($actualArgs -join "`0") -cne ($expectedArgs -join "`0")) {
            $failures += "Docker received changed native arguments for $action."
            continue
        }
        if ($env:SOUQAK_LOCAL_DB_PASSWORD -cne $marker -or !($output -cmatch 'SCRAM')) {
            throw "Authentication or environment restoration failed for $action."
        }
        Write-Output "PASS native argv for $action"
    }
    if ($failures.Count) { throw ($failures -join [Environment]::NewLine) }
} finally {
    $env:Path, $env:LOCALAPPDATA, $env:SOUQAK_LOCAL_DB_PASSWORD, $env:SOUQAK_TEST_DB_PASSWORD = $previous
    foreach ($path in $capture, $nativeDocker, $nativeSource, $credentialFile) {
        if (Test-Path -LiteralPath $path) { [IO.File]::Delete($path) }
    }
    if (Test-Path -LiteralPath $credentialDir) { [IO.Directory]::Delete($credentialDir) }
    if (Test-Path -LiteralPath $sandbox) { [IO.Directory]::Delete($sandbox) }
}
