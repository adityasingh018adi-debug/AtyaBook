; Dragon PRO – Windows installer (NSIS). Kept outside build/ because electron-builder
; treats build/installer.nsi as a full replacement for its own script. Used by scripts/build-installer.mjs when the
; installer is built on a non-Windows host. On Windows/CI, `npm run dist:win` (electron-builder) is used.
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APPNAME "Dragon PRO"
!define EXENAME "Dragon PRO.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.dragon.pro"
; VERSION, SRCDIR, OUTFILE, ICON are passed with /D on the command line

Name "${APPNAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\Dragon PRO"
InstallDirRegKey HKCU "Software\Dragon PRO" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Dragon PRO ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "CompanyName" "Dragon"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 Dragon"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Start Dragon PRO"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ; close a running instance (also used by the auto-updater)
  nsExec::Exec 'taskkill /F /IM "${EXENAME}"'
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall Dragon PRO.exe"
  CreateShortCut "$DESKTOP\Dragon PRO.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateDirectory "$SMPROGRAMS\Dragon PRO"
  CreateShortCut "$SMPROGRAMS\Dragon PRO\Dragon PRO.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateShortCut "$SMPROGRAMS\Dragon PRO\Uninstall Dragon PRO.lnk" "$INSTDIR\Uninstall Dragon PRO.exe"
  WriteRegStr HKCU "Software\Dragon PRO" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "Dragon"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall Dragon PRO.exe"'
  WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Dragon PRO.exe" /S'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" "$0"
  ; silent update (electron-updater passes --force-run): relaunch the app
  ${GetParameters} $R0
  ${GetOptions} $R0 "--force-run" $R1
  IfErrors +2 0
    Exec '"$INSTDIR\${EXENAME}"'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "${EXENAME}"'
  Delete "$DESKTOP\Dragon PRO.lnk"
  RMDir /r "$SMPROGRAMS\Dragon PRO"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\Dragon PRO"
  ; user data (%APPDATA%\Dragon PRO) is intentionally kept – delete it manually to remove all bookings
SectionEnd
