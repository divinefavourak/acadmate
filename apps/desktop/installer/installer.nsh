; The school's data stays when Acadmate is uninstalled or updated.
!macro customInstall
  SetShellVarContext all
  CreateDirectory "$APPDATA\Acadmate"
  ; Any Windows account on this PC may use the school's data. S-1-5-32-545 is "Users" in every language.
  nsExec::Exec 'icacls "$APPDATA\Acadmate" /grant *S-1-5-32-545:(OI)(CI)M'
  ; Student PCs reach the main PC through these two ports, from private addresses only.
  ; Every profile, because Windows calls most school networks "Public" until someone changes it.
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Acadmate"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Acadmate" dir=in action=allow program="$INSTDIR\Acadmate.exe" protocol=TCP localport=4700 profile=any remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Acadmate" dir=in action=allow program="$INSTDIR\Acadmate.exe" protocol=UDP localport=4701 profile=any remoteip=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Acadmate"'
!macroend
