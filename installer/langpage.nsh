; Wybór języka w dużym oknie instalatora (zamiast osobnego małego okienka).
; Zmiana języka = ponowne uruchomienie instalatora z parametrem /LANG=<id>.
Var LpCombo
Var LpId

Function LangParse
  ${GetParameters} $R0
  ${GetOptions} $R0 "/LANG=" $R1
  ${If} $R1 != ""
    StrCpy $LANGUAGE $R1
    StrCpy $LpId $R1
  ${EndIf}
FunctionEnd

Function LangPageShow
  ${If} $LpId != ""
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Język / Language" ""
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 10u 100% 24u "Wybierz język instalatora.$\r$\nSelect the installer language."
  Pop $0
  ${NSD_CreateDropList} 0 44u 60% 120u ""
  Pop $LpCombo
  ${NSD_CB_AddString} $LpCombo "Polski"
  ${NSD_CB_AddString} $LpCombo "English"
!ifdef LP_FULL
  ${NSD_CB_AddString} $LpCombo "Deutsch"
  ${NSD_CB_AddString} $LpCombo "Français"
  ${NSD_CB_AddString} $LpCombo "Español"
  ${NSD_CB_AddString} $LpCombo "Italiano"
  ${NSD_CB_AddString} $LpCombo "Português (Brasil)"
  ${NSD_CB_AddString} $LpCombo "Nederlands"
  ${NSD_CB_AddString} $LpCombo "Čeština"
  ${NSD_CB_AddString} $LpCombo "Slovenčina"
  ${NSD_CB_AddString} $LpCombo "Українська"
  ${NSD_CB_AddString} $LpCombo "Русский"
  ${NSD_CB_AddString} $LpCombo "Türkçe"
  ${NSD_CB_AddString} $LpCombo "简体中文"
!endif
  ${If} $LANGUAGE == 1045
    ${NSD_CB_SelectString} $LpCombo "Polski"
  ${ElseIf} $LANGUAGE == 1031
    ${NSD_CB_SelectString} $LpCombo "Deutsch"
  ${ElseIf} $LANGUAGE == 1036
    ${NSD_CB_SelectString} $LpCombo "Français"
  ${ElseIf} $LANGUAGE == 1034
    ${NSD_CB_SelectString} $LpCombo "Español"
  ${ElseIf} $LANGUAGE == 1040
    ${NSD_CB_SelectString} $LpCombo "Italiano"
  ${ElseIf} $LANGUAGE == 1046
    ${NSD_CB_SelectString} $LpCombo "Português (Brasil)"
  ${ElseIf} $LANGUAGE == 1043
    ${NSD_CB_SelectString} $LpCombo "Nederlands"
  ${ElseIf} $LANGUAGE == 1029
    ${NSD_CB_SelectString} $LpCombo "Čeština"
  ${ElseIf} $LANGUAGE == 1051
    ${NSD_CB_SelectString} $LpCombo "Slovenčina"
  ${ElseIf} $LANGUAGE == 1058
    ${NSD_CB_SelectString} $LpCombo "Українська"
  ${ElseIf} $LANGUAGE == 1049
    ${NSD_CB_SelectString} $LpCombo "Русский"
  ${ElseIf} $LANGUAGE == 1055
    ${NSD_CB_SelectString} $LpCombo "Türkçe"
  ${ElseIf} $LANGUAGE == 2052
    ${NSD_CB_SelectString} $LpCombo "简体中文"
  ${Else}
    ${NSD_CB_SelectString} $LpCombo "English"
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function LangPageLeave
  ${NSD_GetText} $LpCombo $0
  StrCpy $1 1033
  ${If} $0 == "Polski"
    StrCpy $1 1045
  ${ElseIf} $0 == "Deutsch"
    StrCpy $1 1031
  ${ElseIf} $0 == "Français"
    StrCpy $1 1036
  ${ElseIf} $0 == "Español"
    StrCpy $1 1034
  ${ElseIf} $0 == "Italiano"
    StrCpy $1 1040
  ${ElseIf} $0 == "Português (Brasil)"
    StrCpy $1 1046
  ${ElseIf} $0 == "Nederlands"
    StrCpy $1 1043
  ${ElseIf} $0 == "Čeština"
    StrCpy $1 1029
  ${ElseIf} $0 == "Slovenčina"
    StrCpy $1 1051
  ${ElseIf} $0 == "Українська"
    StrCpy $1 1058
  ${ElseIf} $0 == "Русский"
    StrCpy $1 1049
  ${ElseIf} $0 == "Türkçe"
    StrCpy $1 1055
  ${ElseIf} $0 == "简体中文"
    StrCpy $1 2052
  ${EndIf}
  ${If} $1 != $LANGUAGE
    Exec '"$EXEPATH" /LANG=$1'
    Quit
  ${EndIf}
FunctionEnd
