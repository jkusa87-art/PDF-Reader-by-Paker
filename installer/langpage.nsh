; Wybór języka bezpośrednio na ekranie powitalnym (lista pod tekstem).
; Zmiana języka + „Dalej” = ponowne uruchomienie instalatora z parametrem /LANG=<id>.
Var LpCombo
Var LpId

!macro LpItem ID NAME
  SendMessage $LpCombo 0x143 0 "STR:${NAME}"
  ${If} $LANGUAGE == ${ID}
    SendMessage $LpCombo 0x14E $LpN 0
  ${EndIf}
  IntOp $LpN $LpN + 1
!macroend
!macro LpPick ID
  ${If} $LpN == $LpSel
    StrCpy $1 ${ID}
  ${EndIf}
  IntOp $LpN $LpN + 1
!macroend
Var LpN
Var LpSel

Function LangParse
  ${GetParameters} $R0
  ${GetOptions} $R0 "/LANG=" $R1
  ${If} $R1 != ""
    StrCpy $LANGUAGE $R1
  ${EndIf}
FunctionEnd

Function LangAddCombo
  ${IfNot} ${Silent}
  System::Call 'user32::GetParent(p $mui.WelcomePage.Text)p.r1'
  System::Call '*(i,i,i,i)p.r2'
  System::Call 'user32::GetWindowRect(p $mui.WelcomePage.Text,p r2)'
  System::Call 'user32::MapWindowPoints(p 0,p r1,p r2,i 2)'
  System::Call '*$2(i.r3,i.r4,i.r5,i.r6)'
  System::Call 'user32::GetClientRect(p r1,p r2)'
  System::Call '*$2(i,i,i.r7,i.r8)'
  System::Free $2
  System::Call 'user32::GetDpiForWindow(p r1)i.r9'
  ${If} $9 < 96
    StrCpy $9 96
  ${EndIf}
  IntOp $0 $9 * 150
  IntOp $0 $0 / 96
  IntOp $2 $5 - $3
  ${If} $2 > $0
    StrCpy $2 $0
  ${EndIf}
  IntOp $4 $9 * 60
  IntOp $4 $4 / 96
  IntOp $4 $6 - $4
  IntOp $5 $9 * 18
  IntOp $5 $5 / 96
  System::Call 'user32::CreateWindowEx(i0,t "STATIC",t "Język / Language:",i 0x50000000,i $3,i $4,i $2,i $5,p r1,p0,p0,p0)p.r0'
  System::Call 'user32::SendMessage(p r0,i 0x30,p 0,i 0)' ; (czcionka ustawiona niżej)
  SendMessage $mui.WelcomePage.Text 0x31 0 0 $R2
  SendMessage $0 0x30 $R2 1
  IntOp $4 $4 + $5
  IntOp $4 $4 + 4
  IntOp $5 $9 * 220
  IntOp $5 $5 / 96
  System::Call 'user32::CreateWindowEx(i0,t "COMBOBOX",t "",i 0x50210003,i $3,i $4,i $2,i $5,p r1,p0,p0,p0)p.r0'
  StrCpy $LpCombo $0
  SendMessage $LpCombo 0x30 $R2 1
  StrCpy $LpN 0
  !insertmacro LpItem 1045 "Polski"
  !insertmacro LpItem 1033 "English"
!ifdef LP_FULL
  !insertmacro LpItem 1031 "Deutsch"
  !insertmacro LpItem 1036 "Français"
  !insertmacro LpItem 1034 "Español"
  !insertmacro LpItem 1040 "Italiano"
  !insertmacro LpItem 1046 "Português (Brasil)"
  !insertmacro LpItem 1043 "Nederlands"
  !insertmacro LpItem 1029 "Čeština"
  !insertmacro LpItem 1051 "Slovenčina"
  !insertmacro LpItem 1058 "Українська"
  !insertmacro LpItem 1049 "Русский"
  !insertmacro LpItem 1055 "Türkçe"
  !insertmacro LpItem 2052 "简体中文"
!endif
  ${EndIf}
FunctionEnd

Function LangCheckLeave
  ${If} $LpCombo == ""
    Return
  ${EndIf}
  SendMessage $LpCombo 0x147 0 0 $LpSel
  StrCpy $LpN 0
  StrCpy $1 $LANGUAGE
  !insertmacro LpPick 1045
  !insertmacro LpPick 1033
!ifdef LP_FULL
  !insertmacro LpPick 1031
  !insertmacro LpPick 1036
  !insertmacro LpPick 1034
  !insertmacro LpPick 1040
  !insertmacro LpPick 1046
  !insertmacro LpPick 1043
  !insertmacro LpPick 1029
  !insertmacro LpPick 1051
  !insertmacro LpPick 1058
  !insertmacro LpPick 1049
  !insertmacro LpPick 1055
  !insertmacro LpPick 2052
!endif
  ${If} $1 != $LANGUAGE
    Exec '"$EXEPATH" /LANG=$1'
    Quit
  ${EndIf}
FunctionEnd
