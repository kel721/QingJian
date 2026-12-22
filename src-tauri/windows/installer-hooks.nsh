; Tauri includes this file before defining PRODUCTNAME and BUNDLEID.
LangString QingJianWelcome 2052 "欢迎安装轻笺。$\r$\n$\r$\n首次安装后，轻笺会在你登录 Windows 时自动在后台运行。你可以在轻笺的「偏好设置」中关闭开机自动启动。升级时会保留原有选择。"
LangString QingJianWelcome 1033 "Welcome to QingJian Setup.$\r$\n$\r$\nNew installations start in the background when you sign in to Windows. You can turn this off in Preferences. Upgrades keep your previous choice."
!define MUI_WELCOMEPAGE_TEXT "$(QingJianWelcome)"

LangString QingJianStartupError 2052 "轻笺已安装，但未能确认开机自动启动设置。请打开轻笺的「偏好设置」检查。"
LangString QingJianStartupError 1033 "QingJian is installed, but setup could not confirm its startup setting. Please check Preferences in QingJian."

!macro NSIS_HOOK_POSTINSTALL
  ; A normal upgrade can uninstall the old binary (and its Run value) first.
  ; Read the surviving preference without starting the desktop app.
  StrCpy $0 0
  ${If} ${FileExists} "$APPDATA\${BUNDLEID}\settings.json"
    ClearErrors
    ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --check-autostart-preference "$APPDATA\${BUNDLEID}\settings.json"' $0
    ${If} ${Errors}
      StrCpy $0 1
    ${EndIf}
  ${EndIf}

  ; Keep Windows' own StartupApproved decision intact. Tauri removes the
  ; matching PRODUCTNAME value during a normal uninstall.
  ${If} $0 = 0
    StrCpy $1 '"$INSTDIR\${MAINBINARYNAME}.exe" --autostart'
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" "$1"
    ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
    ${If} $1 != $2
      StrCpy $0 1
    ${EndIf}
  ${ElseIf} $0 = 10
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
    ReadRegStr $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
    ${If} $2 == ""
      StrCpy $0 0
    ${EndIf}
    ClearErrors
  ${EndIf}
  ${If} $0 != 0
    DetailPrint "$(QingJianStartupError)"
    ${If} $PassiveMode != 1
      MessageBox MB_ICONEXCLAMATION|MB_OK "$(QingJianStartupError)" /SD IDOK
    ${EndIf}
  ${EndIf}
!macroend
