# Creates backend\.env from secure input WITHOUT ever printing the password.
# Username is hardcoded to postgres (the verified role on pilss_db).
# Password is read via Read-Host -AsSecureString, URL-encoded, and written to
# the gitignored backend\.env. Never echoed to console or disk.
#
# Usage:  powershell -ExecutionPolicy Bypass -File backend\scripts\create_backend_env.ps1

$ErrorActionPreference = "Stop"

$backendRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$envPath = Join-Path $backendRoot ".env"
$user = "postgres"

Write-Host "TARIS backend/.env generator" -ForegroundColor Cyan
Write-Host "Will write: $envPath (gitignored, not tracked)" -ForegroundColor Cyan
Write-Host "Fixed username: $user" -ForegroundColor Yellow
Write-Host ""

$pwSecure = Read-Host "PostgreSQL password for '$user' (input is hidden)" -AsSecureString
if ($null -eq $pwSecure -or $pwSecure.Length -eq 0) { throw "Empty password - aborted." }
$pwPlain = [System.Net.NetworkCredential]::new("", $pwSecure).Password
$pwEncoded = [uri]::EscapeDataString($pwPlain)

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine("DATABASE_URL=postgresql+asyncpg://$user`:$pwEncoded@localhost:5434/taris_db")
[void]$sb.AppendLine("SQLITE_FALLBACK_URL=sqlite+aiosqlite:///./data/target_analysis.db")
[void]$sb.AppendLine("UPLOAD_DIR=uploads")

if (Test-Path $envPath) {
    $extra = Get-Content $envPath | Where-Object {
        $_ -notmatch "^\s*$" -and
        $_ -notmatch "^\s*DATABASE_URL\s*=" -and
        $_ -notmatch "^\s*SQLITE_FALLBACK_URL\s*=" -and
        $_ -notmatch "^\s*UPLOAD_DIR\s*="
    }
    foreach ($e in $extra) { [void]$sb.AppendLine($e) }
}

[System.IO.File]::WriteAllText($envPath, $sb.ToString(), [System.Text.UTF8Encoding]::new($false))

# scrub secrets from memory
$pwSecure.Dispose()
$pwPlain = $null
$pwEncoded = $null
[GC]::Collect()

Write-Host ""
Write-Host "Wrote backend/.env with:"
Write-Host "        DATABASE_URL=postgresql+asyncpg://$user`:***@localhost:5434/taris_db"
Write-Host "        SQLITE_FALLBACK_URL=sqlite+aiosqlite:///./data/target_analysis.db"
Write-Host "Password was never printed." -ForegroundColor Green