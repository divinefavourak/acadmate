# Installs an older version, then lets it update itself to the one just built. For GitHub's Windows machines.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$new = (Get-ChildItem release/Acadmate-Setup-*.exe)[0]
$version = (Get-Content package.json | ConvertFrom-Json).version
$work = New-Item -ItemType Directory "$env:RUNNER_TEMP\update-check"
Copy-Item $new.FullName "$work\$($new.Name)"

$env:ACADMATE_RELEASE_PUBLIC_KEY = @(node release.mjs key --key "$work\key.txt")[-1]
$env:ACADMATE_RELEASES = 'http://127.0.0.1:4798/windows.txt'
node release.mjs sign --key "$work\key.txt" --installer "$work\$($new.Name)" --url "http://127.0.0.1:4798/$($new.Name)" --notes 'Checking updates.' --out "$work\windows.txt"

# The real installer is already made, so changing dist is harmless.
npm run build
npx electron-builder --win --publish never "-c.extraMetadata.version=0.0.1" "-c.directories.output=$work\old"
@'
const { createReadStream, existsSync, statSync } = require('fs');
const { basename, join } = require('path');
require('http').createServer((req, res) => {
  const file = join(__dirname, basename(req.url));
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-length': statSync(file).size });
  createReadStream(file).pipe(res);
}).listen(4798, '127.0.0.1');
'@ | Set-Content "$work\serve.cjs"
$web = Start-Process node -ArgumentList "`"$work\serve.cjs`"" -PassThru -WindowStyle Hidden

$data = "$env:ProgramData\Acadmate"
$exe = "$env:ProgramFiles\Acadmate\Acadmate.exe"
if (Test-Path $data) { Remove-Item $data -Recurse -Force }
$installed = Start-Process "$work\old\Acadmate-Setup-0.0.1.exe" -ArgumentList '/S' -Wait -PassThru
if ($installed.ExitCode -ne 0) { throw "The older installer ended with code $($installed.ExitCode)" }
'{"mode":"main"}' | Set-Content "$data\config.json" -Encoding ascii
Start-Process $exe

function Send($method, $path, $body, $token) {
  $more = if ($method -eq 'Post') { @{ Body = ($body | ConvertTo-Json) } } else { @{} }
  Invoke-RestMethod "http://localhost:4700/api$path" -Method $method -ContentType 'application/json' -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 60 @more
}
function WaitFor($what, $seconds, $check) {
  foreach ($try in 1..$seconds) { try { if (& $check) { return } } catch {}; Start-Sleep 1 }
  throw "Gave up waiting: $what"
}
WaitFor 'the older version to open' 40 { (Send Get '/hello').app -eq 'acadmate' }
$pw = [guid]::NewGuid().ToString()
Send Post '/setup' @{ name = 'Check'; username = 'check'; password = $pw } | Out-Null
$token = (Send Post '/staff/sign-in' @{ username = 'check'; password = $pw }).token
if ((Send Get '/updates' $null $token).version -ne '0.0.1') { throw 'The older version is not the one running' }
Send Post '/updates/check' @{} $token | Out-Null
$found = (Send Get '/updates' $null $token).newer.version
if ($found -ne $version) { throw "Found version '$found' instead of $version" }
Send Post '/updates/download' @{} $token | Out-Null
WaitFor 'the download' 90 { (Send Get '/updates' $null $token).ready }
if ((Invoke-WebRequest http://localhost:4700/setup/app -Method Head -UseBasicParsing).Headers['Content-Disposition'] -notmatch [regex]::Escape($new.Name)) { throw 'Student PCs cannot get the installer' }
Send Post '/updates/install' @{} $token | Out-Null

# The new one opens by itself, with the school still there. It has no release key of this check, so ask Windows for its version.
WaitFor 'the new version to be installed' 120 { (Get-Item $exe).VersionInfo.ProductVersion -like "$version*" }
WaitFor 'the new version to open' 60 { (Send Get '/hello').app -eq 'acadmate' }
if ((Send Get '/hello').needsSetup) { throw 'The school was lost in the update' }

# Old computers open the exam in Chrome. This machine has Chrome, so it can try the shortcut.
$file = "$work\Acadmate-Exam-Shortcut.cmd"
Invoke-WebRequest http://localhost:4700/setup/old -OutFile $file -UseBasicParsing
cmd /c "`"$file`" < nul"
$link = "$([Environment]::GetFolderPath('Desktop'))\Acadmate Exam.lnk"
if (-not (Test-Path $link)) { throw 'The shortcut for old computers was not made' }
Start-Process $link
WaitFor 'Chrome to open the exam full screen' 60 { Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match '--kiosk http://[\w.-]+:4700/' -and $_.CommandLine -match 'Acadmate Exam\\Chrome' } }
Write-Host 'The shortcut for old computers opens the exam in Chrome.'

if (!(Send Post '/staff/sign-in' @{ username = 'check'; password = $pw }).token) { throw 'The admin cannot sign in after the update' }

Get-Process Acadmate -ErrorAction SilentlyContinue | Stop-Process -Force
Stop-Process $web -Force
Write-Host "Version 0.0.1 updated itself to $version and kept the school."
