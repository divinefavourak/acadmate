# Installs the new build on this machine and checks that it works. For GitHub's Windows machines.
$ErrorActionPreference = 'Stop'
$setup = (Get-ChildItem release/Acadmate-Setup-*.exe)[0].FullName
$installed = Start-Process $setup -ArgumentList '/S' -Wait -PassThru
if ($installed.ExitCode -ne 0) { throw "The installer ended with code $($installed.ExitCode)" }

$exe = "$env:ProgramFiles\Acadmate\Acadmate.exe"
$data = "$env:ProgramData\Acadmate"
if (!(Test-Path $exe)) { throw "$exe was not installed" }
if ((icacls $data | Out-String) -notmatch 'BUILTIN\\Users:\(OI\)\(CI\)\(M\)') { throw 'Other Windows accounts cannot use the data folder' }
$rules = @(Get-NetFirewallRule -DisplayName 'Acadmate' | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' })
if ($rules.Count -ne 2) { throw "Expected 2 firewall rules, found $($rules.Count)" }

'{"mode":"main"}' | Set-Content "$data\config.json" -Encoding ascii
$app = Start-Process $exe -PassThru
$hello = $null
foreach ($try in 1..40) {
  try { $hello = Invoke-RestMethod http://localhost:4700/api/hello; break } catch { Start-Sleep 1 }
}
if ($hello.app -ne 'acadmate' -or !$hello.needsSetup) { throw 'The app did not open' }
if ((Invoke-WebRequest http://localhost:4700/staff -UseBasicParsing).Content -notmatch 'Acadmate') { throw 'The screens are missing' }

# As a student PC would find it and reach it: over the network address, not localhost.
$found = node -e "import('./server/discovery.ts').then(async (d) => { const [f] = await d.search(3000); console.log(f ? f.address + ':' + f.port : '') })"
if (!$found -or $found -match '^127\.') { throw 'A student PC could not find it' }
if ((Invoke-RestMethod "http://$found/api/hello").app -ne 'acadmate') { throw "No answer on $found" }

# The admin, and a licence key that doesn't exist, which checks the machine id and the live service.
$pw = [guid]::NewGuid().ToString()
function Send($path, $body, $token) { Invoke-RestMethod "http://localhost:4700/api$path" -Method Post -ContentType 'application/json' -Headers @{ Authorization = "Bearer $token" } -Body ($body | ConvertTo-Json) -SkipHttpErrorCheck }
Send '/setup' @{ name = 'Check'; username = 'check'; password = $pw } | Out-Null
$token = (Send '/staff/sign-in' @{ username = 'check'; password = $pw }).token
$answer = Send '/licence/activate' @{ key = 'NOT-A-KEY' } $token
if ($answer.message -notmatch 'licence key') { throw "Unexpected answer about the licence: $($answer | ConvertTo-Json)" }

# Closing must save everything, and uninstalling must leave the school's data.
$app.CloseMainWindow() | Out-Null
if (!$app.WaitForExit(15000)) { throw 'The app did not close' }
Start-Process "$env:ProgramFiles\Acadmate\Uninstall Acadmate.exe" -ArgumentList '/S' -Wait
foreach ($try in 1..20) { if (!(Test-Path $exe)) { break }; Start-Sleep 1 }
if (Test-Path $exe) { throw 'Uninstalling left the app behind' }
if (!(Test-Path "$data\school.db")) { throw 'Uninstalling deleted the school data' }
Write-Host "Installed, opened, found at $found, and uninstalled with the data kept."
