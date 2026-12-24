<#
.SYNOPSIS
  Legt das DEV-Symbol an: eine Verknüpfung, die Thunderbird mit dem
  Entwicklungsprofil parallel zum Alltags-Thunderbird startet.

.DESCRIPTION
  - Sucht thunderbird.exe (Registry, dann Standardpfade) oder nimmt -ThunderbirdPath.
  - Kopiert dev-icon.ico nach %LOCALAPPDATA%\thunderbird-mail-addin-dev\,
    damit die Verknüpfung nicht vom Ort dieses Skripts abhängt.
  - Legt die Verknüpfung auf dem Desktop und im Startmenü an.
  - Mit -Remove werden Verknüpfungen und Icon-Kopie wieder entfernt.
    Das Profil selbst entfernst du im Profilmanager (siehe Anleitung).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1 -ThunderbirdPath "D:\Apps\Thunderbird\thunderbird.exe"

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\create-dev-shortcut.ps1 -Remove
#>
[CmdletBinding()]
param(
    [string]$ThunderbirdPath,
    [string]$ProfileName = 'mail-addin-dev',
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'

$shortcutName = 'Thunderbird DEV.lnk'
$iconDir = Join-Path $env:LOCALAPPDATA 'thunderbird-mail-addin-dev'
$iconTarget = Join-Path $iconDir 'dev-icon.ico'
$shortcutPaths = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) $shortcutName),
    (Join-Path ([Environment]::GetFolderPath('Programs')) $shortcutName)
)

function Find-Thunderbird {
    $regKeys = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\thunderbird.exe',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\thunderbird.exe'
    )
    foreach ($key in $regKeys) {
        $item = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
        if ($item -and $item.'(default)' -and (Test-Path $item.'(default)')) {
            return $item.'(default)'
        }
    }
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Mozilla Thunderbird\thunderbird.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Mozilla Thunderbird\thunderbird.exe')
    )
    foreach ($path in $candidates) {
        if ($path -and (Test-Path $path)) { return $path }
    }
    return $null
}

if ($Remove) {
    foreach ($path in $shortcutPaths) {
        if (Test-Path $path) {
            Remove-Item -LiteralPath $path
            Write-Host "Entfernt: $path"
        }
    }
    if (Test-Path $iconTarget) {
        Remove-Item -LiteralPath $iconTarget
        Write-Host "Entfernt: $iconTarget"
    }
    if ((Test-Path $iconDir) -and -not (Get-ChildItem -LiteralPath $iconDir)) {
        Remove-Item -LiteralPath $iconDir
    }
    Write-Host 'DEV-Symbol entfernt. Das Profil entfernst du im Profilmanager.'
    return
}

if (-not $ThunderbirdPath) { $ThunderbirdPath = Find-Thunderbird }
if (-not $ThunderbirdPath -or -not (Test-Path $ThunderbirdPath)) {
    throw 'thunderbird.exe nicht gefunden. Starte das Skript mit -ThunderbirdPath "<Pfad>\thunderbird.exe".'
}

$iconSource = Join-Path $PSScriptRoot 'dev-icon.ico'
if (-not (Test-Path $iconSource)) {
    throw "dev-icon.ico fehlt neben dem Skript ($iconSource)."
}
New-Item -ItemType Directory -Path $iconDir -Force | Out-Null
Copy-Item -LiteralPath $iconSource -Destination $iconTarget -Force

$shell = New-Object -ComObject WScript.Shell
foreach ($path in $shortcutPaths) {
    $shortcut = $shell.CreateShortcut($path)
    $shortcut.TargetPath = $ThunderbirdPath
    $shortcut.Arguments = "-P `"$ProfileName`" -no-remote"
    $shortcut.WorkingDirectory = Split-Path $ThunderbirdPath
    $shortcut.IconLocation = "$iconTarget,0"
    $shortcut.Description = "Thunderbird mit Entwicklungsprofil $ProfileName"
    $shortcut.Save()
    Write-Host "Angelegt: $path"
}
Write-Host "Thunderbird: $ThunderbirdPath"
Write-Host "Profil:      $ProfileName"
