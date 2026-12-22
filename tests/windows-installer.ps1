# Run after building the Windows NSIS package. The fixture never touches real
# startup entries, shortcuts, uninstall records or the user's app data.
param([string]$MakeNSIS = "$env:LOCALAPPDATA\tauri\NSIS-3.13\makensis.exe")
$ErrorActionPreference = 'Stop'
$project = Resolve-Path -LiteralPath "$PSScriptRoot\..\src-tauri"
$script = (Get-Content -Raw -LiteralPath "$project\target\release\nsis\x64\installer.nsi").Replace("`r`n","`n")
$cleanup = @'
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}
'@
$cleanup = $cleanup.Replace("`r`n","`n")
if (!$script.Contains('windows\installer-hooks.nsh"') -or
    !$script.Contains('!insertmacro NSIS_HOOK_POSTINSTALL') -or
    !$script.Contains($cleanup)) {
    throw "Check Tauri's installer hook and uninstall cleanup."
}
$id = [guid]::NewGuid().ToString('N')
$work = (New-Item -ItemType Directory -Path "$project\target\autostart-test-$id\轻笺 Test").FullName
$testKey = "Software\QingJian-Test-$id"
$hook = Get-Content -Raw -LiteralPath "$project\windows\installer-hooks.nsh"
$hook += "`n!macro TestUninstall`n$cleanup`n!macroend`n"
$hook = $hook.Replace('Software\Microsoft\Windows\CurrentVersion\Run', $testKey).Replace('$APPDATA\${BUNDLEID}', '$EXEDIR')
if ($hook.Contains('CurrentVersion') -or $hook.Contains('$APPDATA') -or !$hook.Contains($testKey)) {
    throw 'Test fixture was not isolated.'
}
$fixture = @'
Unicode true
RequestExecutionLevel user
SilentInstall silent
OutFile "test.exe"
!include "MUI2.nsh"
!define PRODUCTNAME "轻笺"
!define MAINBINARYNAME "qingjian"
Var PassiveMode
Var UpdateMode
!include "fixture.nsh"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
Section
  SetRegView 64
  StrCpy $INSTDIR "$EXEDIR"
  StrCpy $PassiveMode 1
  ${If} ${FileExists} "$EXEDIR\uninstall.txt"
    ReadINIStr $UpdateMode "$EXEDIR\uninstall.txt" "Mode" "Update"
    !insertmacro TestUninstall
  ${Else}
    !insertmacro NSIS_HOOK_POSTINSTALL
    SetErrorLevel $0
  ${EndIf}
SectionEnd
'@
Set-Content -Encoding utf8BOM -LiteralPath "$work\fixture.nsh" -Value $hook
Set-Content -Encoding utf8BOM -LiteralPath "$work\test.nsi" -Value $fixture
Copy-Item -LiteralPath "$project\target\release\qingjian.exe" -Destination $work
& $MakeNSIS /V2 "$work\test.nsi"
if ($LASTEXITCODE -ne 0) { throw 'Failed to compile the test fixture.' }
$expected = '"' + $work + '\qingjian.exe" --autostart'
$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($testKey)
try {
    foreach ($case in @(
        @{ Name='Fresh install'; Expected=$expected },
        @{ Name='Upgrade with missing registration'; Json='{"autostart":true}'; Expected=$expected },
        @{ Name='Changed installation path'; Json='{"autostart":true}'; Old='other.exe'; Expected=$expected },
        @{ Name='Explicit opt-out'; Json='{"autostart":false}'; Old=$expected },
        @{ Name='Legacy settings'; Json='{"theme":"paper"}'; Expected=$expected },
        @{ Name='Invalid settings'; Json='{'; Code=1 }
        @{ Name='Uninstall during update'; Old=$expected; Update=1; Expected=$expected }
        @{ Name='Uninstall'; Old=$expected; Update=0 }
    )) {
        $key.DeleteValue('轻笺', $false)
        if ($case.Old) { $key.SetValue('轻笺', $case.Old) }
        if ($case.Json) { Set-Content -LiteralPath "$work\settings.json" -Value $case.Json -Encoding utf8NoBOM }
        if ($case.ContainsKey('Update')) {
            Set-Content -LiteralPath "$work\uninstall.txt" -Value "[Mode]`r`nUpdate=$($case.Update)" -Encoding ascii
        }
        $run = Start-Process -FilePath "$work\test.exe" -WindowStyle Hidden -Wait -PassThru
        if ($run.ExitCode -ne [int]$case.Code -or $key.GetValue('轻笺') -cne $case.Expected) {
            throw "Failed $($case.Name), exit $($run.ExitCode), value $($key.GetValue('轻笺'))"
        }
        Write-Output "PASS $($case.Name)"
    }
} finally {
    $key.Dispose()
    [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKey($testKey)
    foreach ($file in 'test.exe','qingjian.exe','fixture.nsh','test.nsi','settings.json','uninstall.txt') {
        $path = Join-Path $work $file
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    Remove-Item -LiteralPath $work
    Remove-Item -LiteralPath "$project\target\autostart-test-$id"
}
