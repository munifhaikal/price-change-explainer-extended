; Inno Setup script: wraps installer/build/app into PriceChangeExplainerExtended-Setup-<version>.exe
; Build:  cd src && npm run build && cd .. && node installer/build.mjs
;         "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" /DAppVersion=1.0.0 installer\setup.iss
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppName "Price Change Explainer Extended"

[Setup]
AppId={{5E0B7C61-2F4D-4B53-9D7E-6A1C3B8E2F90}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Munif (EEP Gen AI Capstone)
AppPublisherURL=https://github.com/munifhaikal/price-change-explainer-extended
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
; per-user install: no administrator rights needed
PrivilegesRequired=lowest
OutputDir=output
OutputBaseFilename=PriceChangeExplainerExtended-Setup-{#AppVersion}
SetupIconFile=app.ico
UninstallDisplayIcon={app}\app.ico
LicenseFile=..\LICENSE
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#AppName}
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"

[Files]
Source: "build\app\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion createallsubdirs
Source: "app.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"; Comment: "Start the system and open it in the browser"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Description: "Start {#AppName} now"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; stop a running copy first so its files can be removed
Filename: "{cmd}"; Parameters: "/c taskkill /f /fi ""WINDOWTITLE eq Price Change Explainer*"" >nul 2>&1"; Flags: runhidden; RunOnceId: "StopApp"

; Settings, the database and the AI run log live in %APPDATA%\PriceChangeExplainerExtended, outside the
; install folder, so an update keeps them. The uninstaller asks whether to remove them too (default: No).
[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\PriceChangeExplainerExtended');
    if DirExists(DataDir) then
      if MsgBox('Also remove my data?' + #13#10 + #13#10 +
                'This deletes the database (users, submissions, audit log), your saved AI key,' + #13#10 +
                'folder choices and backups in' + #13#10 + DataDir + #13#10 + #13#10 +
                'Choose No to keep them for a later reinstall.',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
