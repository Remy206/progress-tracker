# Builds ProgressFloat.exe next to this script with the C# compiler that ships with Windows
# (.NET Framework 4.x): nothing to download.
$ErrorActionPreference = 'Stop'
$dir = $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "csc.exe not found: $csc" }
Get-Process ProgressFloat -ErrorAction SilentlyContinue | Stop-Process -Force
& $csc /nologo /optimize+ /target:winexe /platform:x64 "/out:$dir\ProgressFloat.exe" `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll "$dir\ProgressFloat.cs"
if ($LASTEXITCODE -ne 0) { throw "build failed" }
"built: $dir\ProgressFloat.exe"
