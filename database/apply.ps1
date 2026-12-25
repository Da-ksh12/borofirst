# ???????????????????????????????????????????????????????????????????????????
# apply.ps1 - migration runner and test harness (local PostgreSQL)
#
#   .\database\apply.ps1                  # rebuild + run both suites
#   .\database\apply.ps1 -SkipTests       # rebuild only
#
# Supabase note: skip 0000_local_validation_shim.sql - Supabase already
# provides auth.* and storage.*.
# ???????????????????????????????????????????????????????????????????????????
param(
  [string] $PgBin   = "F:\tooling\pg\x\pgsql\bin",
  [string] $PgHost  = "127.0.0.1",
  [int]    $Port    = 55432,
  [string] $User    = "postgres",
  [string] $Password = "borofirst",
  [switch] $SkipTests
)

# NOTE: deliberately NOT "Stop". psql writes NOTICE lines to stderr, and with
# 2>&1 under PowerShell 5.1 each becomes a NativeCommandError ErrorRecord --
# which "Stop" would treat as fatal even on a successful run. Success is
# determined by $LASTEXITCODE, which is the only reliable signal here.
$ErrorActionPreference = "Continue"
$env:PGPASSWORD = $Password
$psql = Join-Path $PgBin "psql.exe"
$root = Split-Path $PSScriptRoot -Parent

function Invoke-Sql([string]$Db, [string]$File) {
  $out = & $psql -h $PgHost -p $Port -U $User -d $Db -v ON_ERROR_STOP=1 -q -f $File 2>&1
  return @{ ok = ($LASTEXITCODE -eq 0); output = $out }
}

function New-Database([string]$Db) {
  & $psql -h $PgHost -p $Port -U $User -q -c "drop database if exists $Db;" -c "create database $Db;" 2>&1 | Out-Null
}

function Invoke-Migrations([string]$Db) {
  $failures = 0
  foreach ($f in (Get-ChildItem "$root\database\migrations\*.sql" | Sort-Object Name)) {
    $r = Invoke-Sql $Db $f.FullName
    if (-not $r.ok) {
      $failures++
      Write-Host "  FAIL $($f.BaseName)" -ForegroundColor Red
      $r.output | Select-String "ERROR" | Select-Object -First 3 | ForEach-Object { Write-Host "    $_" }
    }
  }
  return $failures
}

# ?? Main database ??????????????????????????????????????????????????????????
Write-Host "`n=== Applying migrations -> borofirst ===" -ForegroundColor Cyan
New-Database "borofirst"
$f = Invoke-Migrations "borofirst"
if ($f -eq 0) { Write-Host "  OK  all migrations applied" -ForegroundColor Green }
else { Write-Host "  $f migration failure(s)" -ForegroundColor Red; exit 1 }

& $psql -h $PgHost -p $Port -U $User -d borofirst -tAc @"
select '  tables=' || (select count(*) from pg_tables where schemaname in ('public','audit'))
 || ' policies=' || (select count(*) from pg_policies where schemaname in ('public','audit'))
 || ' triggers=' || (select count(*) from pg_trigger where not tgisinternal)
 || ' permissions=' || (select count(*) from permissions)
 || ' roles=' || (select count(*) from roles where deleted_at is null)
 || ' mappings=' || (select count(*) from role_permissions);
"@

if ($SkipTests) { exit 0 }

# ?? Test suites ????????????????????????????????????????????????????????????
# Each suite gets its OWN database. They install different fixtures: the Phase
# 04 smoke test deliberately creates an employee with NO role (to prove that
# can_access_case() grants access by assignment alone), which would violate the
# Phase 05 invariant "every active user holds a role". Both assertions are
# correct; they simply cannot share a database.

$suites = @(
  @{ db = "bf_test_rls";    file = "$root\database\tests\rls_smoke_test.sql"; name = "Phase 04 - schema & RLS smoke" },
  @{ db = "bf_test_iam";    file = "$root\database\tests\iam_test.sql";       name = "Phase 05 - IAM" },
  @{ db = "bf_test_engine"; file = "$root\database\tests\engine_test.sql";    name = "Phase 06 - business engine" },
  @{ db = "bf_test_loan";   file = "$root\database\tests\loan_processing_test.sql"; name = "Phase 08 - loan processing" },
  @{ db = "bf_test_prop";   file = "$root\database\tests\property_verification_test.sql"; name = "Phase 09 - property verification" },
  @{ db = "bf_test_fin";    file = "$root\database\tests\financial_operations_test.sql"; name = "Phase 10 - financial operations" },
  @{ db = "bf_test_leadconv"; file = "$root\database\tests\lead_conversion_test.sql"; name = "Lead conversion (0063)" },
  @{ db = "bf_test_onb";      file = "$root\database\tests\onboarding_test.sql"; name = "Partner onboarding (0078)" },
  @{ db = "bf_test_hr";       file = "$root\database\tests\hr_recruitment_test.sql"; name = "HR recruitment (0079)" },
  @{ db = "bf_test_leadref";  file = "$root\database\tests\lead_referral_test.sql"; name = "Lead referral controls (0080)" }
)

$anyFail = 0
foreach ($s in $suites) {
  Write-Host "`n=== $($s.name) ===" -ForegroundColor Cyan
  New-Database $s.db
  if ((Invoke-Migrations $s.db) -ne 0) { $anyFail++; continue }

  $r = Invoke-Sql $s.db $s.file
  $r.output | Select-String "PASS|FAIL|COMPLETE" | ForEach-Object {
    $line = "$_" -replace '^.*NOTICE:\s*', '  '
    if ($line -match 'FAIL') { Write-Host $line -ForegroundColor Red }
    else { Write-Host $line -ForegroundColor Green }
  }
  if (-not $r.ok) { $anyFail++ }
}

Write-Host ""
if ($anyFail -eq 0) {
  Write-Host "ALL SUITES PASSED" -ForegroundColor Green
  exit 0
} else {
  Write-Host "$anyFail suite(s) failed" -ForegroundColor Red
  exit 1
}
