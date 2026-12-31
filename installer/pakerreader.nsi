; Instalator „PDF Reader by Paker” – NSIS 3, kodowanie UTF-8
Unicode true
ManifestDPIAware true
!define APPNAME "PDF Reader by Paker"
!define EXE "PakerReader.exe"
!define PROGID "PakerReader.PDF"
!ifndef VERSION
  !define VERSION "0.11.4"
!endif
!ifndef SRCDIR
  !define SRCDIR "..\publish"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PakerReader"

Name "${APPNAME}"
!ifdef LEGACY ; 32 bity, Windows 7 i nowsze
OutFile "PDFReader-Windows7.exe"
InstallDir "$PROGRAMFILES32\PDF Reader by Paker"
!else
OutFile "PakerReader-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\PDF Reader by Paker"
!endif
InstallDirRegKey HKLM "${UNINSTKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "Instalator ${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright © 2026 PakerSoft (pakersoft.com) – licencja GPL v3"
VIAddVersionKey "CompanyName" "Paker"

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!ifdef LEGACY
  !include "WinVer.nsh"
!endif
!include "nsDialogs.nsh"
!include "skroty.nsh"
!include "wznowienie.nsh"

!define MUI_ICON "pakerreader.ico"
!define MUI_UNICON "pakerreader.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_REGISTRY_ROOT "HKLM"
!define MUI_LANGDLL_REGISTRY_KEY "Software\Paker\PDFReader"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"

!define MUI_WELCOMEPAGE_TITLE "$(T_WELCOME)"
!ifdef LEGACY
  !define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)$\r$\n$\r$\n$(T_WIN7)"
!else
  !define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)"
!endif

!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeAnimShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE WelcomeAnimLeave
!insertmacro MUI_PAGE_WELCOME
Page custom LangPageShow LangPageLeave

; ───── animowany ekran powitalny (6 klatek, kolejność tam i z powrotem) ─────
Var AnimIdx
Var AnimImg
Function WelcomeAnimShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\wa1.bmp" "welcome-1.bmp"
  File "/oname=$PLUGINSDIR\wa2.bmp" "welcome-2.bmp"
  File "/oname=$PLUGINSDIR\wa3.bmp" "welcome-3.bmp"
  File "/oname=$PLUGINSDIR\wa4.bmp" "welcome-4.bmp"
  File "/oname=$PLUGINSDIR\wa5.bmp" "welcome-5.bmp"
  File "/oname=$PLUGINSDIR\wa6.bmp" "welcome-6.bmp"
  StrCpy $AnimIdx 0
  StrCpy $AnimImg ""
  ${NSD_CreateTimer} WelcomeAnimTick 200
FunctionEnd
Function WelcomeAnimTick
  Push $0
  IntOp $AnimIdx $AnimIdx + 1
  ${If} $AnimIdx >= 10
    StrCpy $AnimIdx 0
  ${EndIf}
  ${If} $AnimIdx > 5
    IntOp $0 11 - $AnimIdx
  ${Else}
    IntOp $0 $AnimIdx + 1
  ${EndIf}
  ${If} $AnimImg != ""
    ${NSD_FreeImage} $AnimImg
  ${EndIf}
  ${NSD_SetStretchedImage} $mui.WelcomePage.Image "$PLUGINSDIR\wa$0.bmp" $AnimImg
  Pop $0
FunctionEnd
Function WelcomeAnimLeave
  ${NSD_KillTimer} WelcomeAnimTick
FunctionEnd

!insertmacro MUI_PAGE_LICENSE "license.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(T_FINISH)"
!define MUI_FINISHPAGE_TEXT "$(T_FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN ""
!define MUI_FINISHPAGE_RUN_TEXT "$(T_RUN)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunAsUser
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(T_DEFAULT)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION SetDefault
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishImgShow
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!define LP_FULL
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "Dutch"
!insertmacro MUI_LANGUAGE "Czech"
!insertmacro MUI_LANGUAGE "Slovak"
!insertmacro MUI_LANGUAGE "Ukrainian"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "Turkish"
!insertmacro MUI_LANGUAGE "SimpChinese"
!include "langpage.nsh"
!ifdef LEGACY
  !include "win7.nsh"
!endif
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString T_WELCOME ${LANG_POLISH} "Czytnik PDF by Paker"
LangString T_WELCOME ${LANG_ENGLISH} "PDF Reader by Paker"
LangString T_WELCOME_TEXT ${LANG_POLISH} "Darmowy czytnik plików PDF z rodziny programów Paker – bez konta.$\r$\n$\r$\nCzyta, wyszukuje i drukuje dokumenty, wypełnia formularze, pozwala zakreślać, dopisywać tekst i podpisywać.$\r$\n$\r$\nKliknij Dalej, aby kontynuować."
LangString T_WELCOME_TEXT ${LANG_ENGLISH} "A free PDF reader from the Paker family of programs – no account needed.$\r$\n$\r$\nIt reads, searches and prints documents, fills in forms, and lets you highlight, add text and sign.$\r$\n$\r$\nClick Next to continue."
LangString T_FINISH ${LANG_POLISH} "Gotowe"
LangString T_FINISH ${LANG_ENGLISH} "Done"
LangString T_FINISH_TEXT ${LANG_POLISH} "Czytnik PDF by Paker jest zainstalowany.$\r$\n$\r$\nAby pliki PDF otwierały się nim po dwukliku, zaznacz poniżej „Ustaw jako domyślny program do PDF” i wybierz go w oknie Ustawień Windows."
LangString T_FINISH_TEXT ${LANG_ENGLISH} "PDF Reader by Paker is installed.$\r$\n$\r$\nTo open PDF files with it by double-clicking, tick “Set as the default PDF program” below and choose it in the Windows Settings window."
LangString T_RUN ${LANG_POLISH} "Uruchom Czytnik PDF by Paker"
LangString T_RUN ${LANG_ENGLISH} "Run PDF Reader by Paker"
LangString T_DEFAULT ${LANG_POLISH} "Ustaw jako domyślny program do PDF"
LangString T_DEFAULT ${LANG_ENGLISH} "Set as the default PDF program"
LangString T_TYPE ${LANG_POLISH} "Dokument PDF"
LangString T_TYPE ${LANG_ENGLISH} "PDF document"
LangString M_X64 ${LANG_POLISH} "Ten program wymaga 64-bitowego Windows 10 lub 11."
LangString M_X64 ${LANG_ENGLISH} "This program requires 64-bit Windows 10 or 11."
LangString M_SHORTCUT ${LANG_POLISH} "Darmowy czytnik PDF"
LangString M_SHORTCUT ${LANG_ENGLISH} "Free PDF reader"

; pozostałe języki
LangString T_WELCOME ${LANG_GERMAN} "PDF-Leser by Paker"
LangString T_WELCOME_TEXT ${LANG_GERMAN} "Ein kostenloser PDF-Reader aus der Paker-Familie – ohne Konto.$\r$\n$\r$\nDokumente lesen, durchsuchen, drucken, Formulare ausfüllen, markieren, Text ergänzen und unterschreiben.$\r$\n$\r$\nKlicken Sie auf Weiter."
LangString T_FINISH ${LANG_GERMAN} "Fertig"
LangString T_FINISH_TEXT ${LANG_GERMAN} "PDF-Leser by Paker wurde installiert.$\r$\n$\r$\nDamit PDF-Dateien per Doppelklick damit geöffnet werden, aktiviere unten die Option und wähle das Programm in den Windows-Einstellungen."
LangString T_RUN ${LANG_GERMAN} "PDF-Leser by Paker starten"
LangString T_DEFAULT ${LANG_GERMAN} "Als Standard-PDF-Programm festlegen"
LangString T_TYPE ${LANG_GERMAN} "PDF-Dokument"
LangString M_X64 ${LANG_GERMAN} "Dieses Programm benötigt Windows 10 oder 11 (64 Bit)."
LangString M_SHORTCUT ${LANG_GERMAN} "Kostenloser PDF-Reader"
LangString T_WELCOME ${LANG_FRENCH} "Lecteur PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_FRENCH} "Un lecteur PDF gratuit de la famille Paker – sans compte.$\r$\n$\r$\nLire, chercher, imprimer, remplir des formulaires, surligner, ajouter du texte et signer.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
LangString T_FINISH ${LANG_FRENCH} "Terminé"
LangString T_FINISH_TEXT ${LANG_FRENCH} "Lecteur PDF by Paker est installé.$\r$\n$\r$\nPour ouvrir les PDF par double-clic, cochez l’option ci-dessous et choisissez le programme dans les Paramètres Windows."
LangString T_RUN ${LANG_FRENCH} "Lancer Lecteur PDF by Paker"
LangString T_DEFAULT ${LANG_FRENCH} "Définir comme lecteur PDF par défaut"
LangString T_TYPE ${LANG_FRENCH} "Document PDF"
LangString M_X64 ${LANG_FRENCH} "Ce programme nécessite Windows 10 ou 11 en 64 bits."
LangString M_SHORTCUT ${LANG_FRENCH} "Lecteur PDF gratuit"
LangString T_WELCOME ${LANG_SPANISH} "Lector de PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_SPANISH} "Un lector de PDF gratuito de la familia Paker, sin cuenta.$\r$\n$\r$\nLee, busca, imprime, rellena formularios, resalta, añade texto y firma.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
LangString T_FINISH ${LANG_SPANISH} "Listo"
LangString T_FINISH_TEXT ${LANG_SPANISH} "Lector de PDF by Paker está instalado.$\r$\n$\r$\nPara abrir los PDF con doble clic, marca la opción de abajo y elige el programa en la Configuración de Windows."
LangString T_RUN ${LANG_SPANISH} "Ejecutar Lector de PDF by Paker"
LangString T_DEFAULT ${LANG_SPANISH} "Usar como programa PDF predeterminado"
LangString T_TYPE ${LANG_SPANISH} "Documento PDF"
LangString M_X64 ${LANG_SPANISH} "Este programa requiere Windows 10 u 11 de 64 bits."
LangString M_SHORTCUT ${LANG_SPANISH} "Lector de PDF gratuito"
LangString T_WELCOME ${LANG_ITALIAN} "Lettore PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_ITALIAN} "Un lettore PDF gratuito della famiglia Paker – senza account.$\r$\n$\r$\nLegge, cerca, stampa, compila moduli, evidenzia, aggiunge testo e firma.$\r$\n$\r$\nFai clic su Avanti per continuare."
LangString T_FINISH ${LANG_ITALIAN} "Fine"
LangString T_FINISH_TEXT ${LANG_ITALIAN} "Lettore PDF by Paker è installato.$\r$\n$\r$\nPer aprire i PDF con doppio clic, spunta l’opzione qui sotto e scegli il programma nelle Impostazioni di Windows."
LangString T_RUN ${LANG_ITALIAN} "Avvia Lettore PDF by Paker"
LangString T_DEFAULT ${LANG_ITALIAN} "Imposta come programma PDF predefinito"
LangString T_TYPE ${LANG_ITALIAN} "Documento PDF"
LangString M_X64 ${LANG_ITALIAN} "Questo programma richiede Windows 10 o 11 a 64 bit."
LangString M_SHORTCUT ${LANG_ITALIAN} "Lettore PDF gratuito"
LangString T_WELCOME ${LANG_PORTUGUESEBR} "Leitor de PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_PORTUGUESEBR} "Um leitor de PDF gratuito da família Paker – sem conta.$\r$\n$\r$\nLê, pesquisa, imprime, preenche formulários, destaca, adiciona texto e assina.$\r$\n$\r$\nClique em Avançar para continuar."
LangString T_FINISH ${LANG_PORTUGUESEBR} "Concluído"
LangString T_FINISH_TEXT ${LANG_PORTUGUESEBR} "O Leitor de PDF by Paker está instalado.$\r$\n$\r$\nPara abrir PDFs com clique duplo, marque a opção abaixo e escolha o programa nas Configurações do Windows."
LangString T_RUN ${LANG_PORTUGUESEBR} "Executar Leitor de PDF by Paker"
LangString T_DEFAULT ${LANG_PORTUGUESEBR} "Definir como programa padrão de PDF"
LangString T_TYPE ${LANG_PORTUGUESEBR} "Documento PDF"
LangString M_X64 ${LANG_PORTUGUESEBR} "Este programa requer Windows 10 ou 11 de 64 bits."
LangString M_SHORTCUT ${LANG_PORTUGUESEBR} "Leitor de PDF gratuito"
LangString T_WELCOME ${LANG_DUTCH} "PDF-lezer by Paker"
LangString T_WELCOME_TEXT ${LANG_DUTCH} "Een gratis PDF-lezer uit de Paker-familie – zonder account.$\r$\n$\r$\nLezen, zoeken, afdrukken, formulieren invullen, markeren, tekst toevoegen en ondertekenen.$\r$\n$\r$\nKlik op Volgende om door te gaan."
LangString T_FINISH ${LANG_DUTCH} "Klaar"
LangString T_FINISH_TEXT ${LANG_DUTCH} "PDF-lezer by Paker is geïnstalleerd.$\r$\n$\r$\nWil je PDF’s met dubbelklikken openen, vink dan hieronder de optie aan en kies het programma in Windows-instellingen."
LangString T_RUN ${LANG_DUTCH} "PDF-lezer by Paker starten"
LangString T_DEFAULT ${LANG_DUTCH} "Instellen als standaard PDF-programma"
LangString T_TYPE ${LANG_DUTCH} "PDF-document"
LangString M_X64 ${LANG_DUTCH} "Dit programma vereist 64-bits Windows 10 of 11."
LangString M_SHORTCUT ${LANG_DUTCH} "Gratis PDF-lezer"
LangString T_WELCOME ${LANG_CZECH} "Čtečka PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_CZECH} "Bezplatná čtečka PDF z rodiny Paker – bez účtu.$\r$\n$\r$\nČte, hledá, tiskne, vyplňuje formuláře, zvýrazňuje, přidává text a podepisuje.$\r$\n$\r$\nPokračujte tlačítkem Další."
LangString T_FINISH ${LANG_CZECH} "Hotovo"
LangString T_FINISH_TEXT ${LANG_CZECH} "Čtečka PDF by Paker je nainstalován.$\r$\n$\r$\nAby se soubory PDF otevíraly dvojklikem, zaškrtněte volbu níže a vyberte program v Nastavení Windows."
LangString T_RUN ${LANG_CZECH} "Spustit Čtečka PDF by Paker"
LangString T_DEFAULT ${LANG_CZECH} "Nastavit jako výchozí program pro PDF"
LangString T_TYPE ${LANG_CZECH} "Dokument PDF"
LangString M_X64 ${LANG_CZECH} "Tento program vyžaduje 64bitový Windows 10 nebo 11."
LangString M_SHORTCUT ${LANG_CZECH} "Bezplatná čtečka PDF"
LangString T_WELCOME ${LANG_SLOVAK} "Čítačka PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_SLOVAK} "Bezplatná čítačka PDF z rodiny Paker – bez účtu.$\r$\n$\r$\nČíta, hľadá, tlačí, vypĺňa formuláre, zvýrazňuje, pridáva text a podpisuje.$\r$\n$\r$\nPokračujte tlačidlom Ďalej."
LangString T_FINISH ${LANG_SLOVAK} "Hotovo"
LangString T_FINISH_TEXT ${LANG_SLOVAK} "Čítačka PDF by Paker je nainštalovaný.$\r$\n$\r$\nAby sa súbory PDF otvárali dvojklikom, začiarknite voľbu nižšie a vyberte program v Nastaveniach Windows."
LangString T_RUN ${LANG_SLOVAK} "Spustiť Čítačka PDF by Paker"
LangString T_DEFAULT ${LANG_SLOVAK} "Nastaviť ako predvolený program pre PDF"
LangString T_TYPE ${LANG_SLOVAK} "Dokument PDF"
LangString M_X64 ${LANG_SLOVAK} "Tento program vyžaduje 64-bitový Windows 10 alebo 11."
LangString M_SHORTCUT ${LANG_SLOVAK} "Bezplatná čítačka PDF"
LangString T_WELCOME ${LANG_UKRAINIAN} "Переглядач PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_UKRAINIAN} "Безкоштовний переглядач PDF із родини Paker — без облікового запису.$\r$\n$\r$\nЧитає, шукає, друкує, заповнює форми, виділяє, додає текст і підписує.$\r$\n$\r$\nНатисніть «Далі», щоб продовжити."
LangString T_FINISH ${LANG_UKRAINIAN} "Готово"
LangString T_FINISH_TEXT ${LANG_UKRAINIAN} "Переглядач PDF by Paker встановлено.$\r$\n$\r$\nЩоб PDF відкривалися подвійним клацанням, позначте параметр нижче та виберіть програму в налаштуваннях Windows."
LangString T_RUN ${LANG_UKRAINIAN} "Запустити Переглядач PDF by Paker"
LangString T_DEFAULT ${LANG_UKRAINIAN} "Зробити типовою програмою для PDF"
LangString T_TYPE ${LANG_UKRAINIAN} "Документ PDF"
LangString M_X64 ${LANG_UKRAINIAN} "Для програми потрібна 64-бітна Windows 10 або 11."
LangString M_SHORTCUT ${LANG_UKRAINIAN} "Безкоштовний переглядач PDF"
LangString T_WELCOME ${LANG_RUSSIAN} "Просмотрщик PDF by Paker"
LangString T_WELCOME_TEXT ${LANG_RUSSIAN} "Бесплатная программа для чтения PDF из семейства Paker — без учётной записи.$\r$\n$\r$\nЧитает, ищет, печатает, заполняет формы, выделяет, добавляет текст и подписывает.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
LangString T_FINISH ${LANG_RUSSIAN} "Готово"
LangString T_FINISH_TEXT ${LANG_RUSSIAN} "Просмотрщик PDF by Paker установлен.$\r$\n$\r$\nЧтобы PDF открывались двойным щелчком, отметьте пункт ниже и выберите программу в параметрах Windows."
LangString T_RUN ${LANG_RUSSIAN} "Запустить Просмотрщик PDF by Paker"
LangString T_DEFAULT ${LANG_RUSSIAN} "Сделать программой для PDF по умолчанию"
LangString T_TYPE ${LANG_RUSSIAN} "Документ PDF"
LangString M_X64 ${LANG_RUSSIAN} "Для программы нужна 64-разрядная Windows 10 или 11."
LangString M_SHORTCUT ${LANG_RUSSIAN} "Бесплатный просмотрщик PDF"
LangString T_WELCOME ${LANG_TURKISH} "PDF Okuyucu by Paker"
LangString T_WELCOME_TEXT ${LANG_TURKISH} "Paker ailesinden ücretsiz bir PDF okuyucu – hesap gerekmez.$\r$\n$\r$\nOkur, arar, yazdırır, form doldurur, vurgular, metin ekler ve imzalar.$\r$\n$\r$\nDevam etmek için İleri’ye tıklayın."
LangString T_FINISH ${LANG_TURKISH} "Bitti"
LangString T_FINISH_TEXT ${LANG_TURKISH} "PDF Okuyucu by Paker kuruldu.$\r$\n$\r$\nPDF’lerin çift tıklamayla açılması için aşağıdaki seçeneği işaretleyip Windows Ayarları’nda programı seçin."
LangString T_RUN ${LANG_TURKISH} "PDF Okuyucu by Paker uygulamasını çalıştır"
LangString T_DEFAULT ${LANG_TURKISH} "Varsayılan PDF programı yap"
LangString T_TYPE ${LANG_TURKISH} "PDF belgesi"
LangString M_X64 ${LANG_TURKISH} "Bu program 64 bit Windows 10 veya 11 gerektirir."
LangString M_SHORTCUT ${LANG_TURKISH} "Ücretsiz PDF okuyucu"
LangString T_WELCOME ${LANG_SIMPCHINESE} "PDF 阅读器 by Paker"
LangString T_WELCOME_TEXT ${LANG_SIMPCHINESE} "Paker 系列的免费 PDF 阅读器,无需账号。$\r$\n$\r$\n可阅读、搜索、打印、填写表单、高亮、添加文字和签名。$\r$\n$\r$\n点击“下一步”继续。"
LangString T_FINISH ${LANG_SIMPCHINESE} "完成"
LangString T_FINISH_TEXT ${LANG_SIMPCHINESE} "PDF 阅读器 by Paker 已安装。$\r$\n$\r$\n要双击即可打开 PDF,请勾选下方选项,并在 Windows 设置中选择本程序。"
LangString T_RUN ${LANG_SIMPCHINESE} "运行 PDF 阅读器 by Paker"
LangString T_DEFAULT ${LANG_SIMPCHINESE} "设为默认 PDF 程序"
LangString T_TYPE ${LANG_SIMPCHINESE} "PDF 文档"
LangString M_X64 ${LANG_SIMPCHINESE} "本程序需要 64 位 Windows 10 或 11。"
LangString M_SHORTCUT ${LANG_SIMPCHINESE} "免费 PDF 阅读器"

LangString M_WEBVIEW ${LANG_POLISH} "Instalowanie składnika Microsoft Edge WebView2 (może potrwać kilka minut)…"
LangString M_WEBVIEW ${LANG_ENGLISH} "Installing the Microsoft Edge WebView2 component (this may take a few minutes)…"
LangString M_WEBVIEW ${LANG_GERMAN} "Microsoft Edge WebView2 wird installiert (kann einige Minuten dauern)…"
LangString M_WEBVIEW ${LANG_FRENCH} "Installation du composant Microsoft Edge WebView2 (quelques minutes)…"
LangString M_WEBVIEW ${LANG_SPANISH} "Instalando el componente Microsoft Edge WebView2 (puede tardar unos minutos)…"
LangString M_WEBVIEW ${LANG_ITALIAN} "Installazione del componente Microsoft Edge WebView2 (può richiedere alcuni minuti)…"
LangString M_WEBVIEW ${LANG_PORTUGUESEBR} "Instalando o componente Microsoft Edge WebView2 (pode levar alguns minutos)…"
LangString M_WEBVIEW ${LANG_DUTCH} "Microsoft Edge WebView2 wordt geïnstalleerd (dit kan enkele minuten duren)…"
LangString M_WEBVIEW ${LANG_CZECH} "Instaluje se součást Microsoft Edge WebView2 (může trvat několik minut)…"
LangString M_WEBVIEW ${LANG_SLOVAK} "Inštaluje sa súčasť Microsoft Edge WebView2 (môže trvať niekoľko minút)…"
LangString M_WEBVIEW ${LANG_UKRAINIAN} "Встановлення компонента Microsoft Edge WebView2 (може тривати кілька хвилин)…"
LangString M_WEBVIEW ${LANG_RUSSIAN} "Установка компонента Microsoft Edge WebView2 (может занять несколько минут)…"
LangString M_WEBVIEW ${LANG_TURKISH} "Microsoft Edge WebView2 bileşeni kuruluyor (birkaç dakika sürebilir)…"
LangString M_WEBVIEW ${LANG_SIMPCHINESE} "正在安装 Microsoft Edge WebView2 组件(可能需要几分钟)…"

; ───── składnik WebView2 (okno programu) ─────
; Windows 11 ma go zawsze, Windows 10 nie zawsze. $0 = "1", gdy jest wpis i prawdziwe pliki
; (sam wpis zostaje po programach „odchudzających” Windows, a instalator Microsoftu uznaje wtedy, że nie ma nic do zrobienia).
!define WV2KEY "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Function WebViewCheck
  Push $1
  Push $2
  StrCpy $0 ""
  SetRegView 32
  ReadRegStr $1 HKLM "${WV2KEY}" "pv"
  ReadRegStr $2 HKLM "${WV2KEY}" "location"
  ${If} $1 != ""
  ${AndIf} $1 != "0.0.0.0"
    ${If} $2 == ""
      StrCpy $2 "$PROGRAMFILES32\Microsoft\EdgeWebView\Application"
    ${EndIf}
    ${If} ${FileExists} "$2\$1\msedgewebview2.exe"
      StrCpy $0 "1"
    ${Else}
      DeleteRegValue HKLM "${WV2KEY}" "pv"
    ${EndIf}
  ${EndIf}
  SetRegView 64
  Pop $2
  Pop $1
FunctionEnd

Function WebViewInstall
!ifndef LEGACY ; starsze Windows: okno rysuje dołączony Electron 22
  Call WebViewCheck
  ${If} $0 != "1"
    DetailPrint "$(M_WEBVIEW)"
    InitPluginsDir
    File "/oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" "MicrosoftEdgeWebview2Setup.exe"
    ; bez internetu się nie uda – wtedy program sam zaproponuje instalację przy pierwszym uruchomieniu
    ClearErrors
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $0
    DetailPrint "WebView2: $0"
    ClearErrors
  ${EndIf}
!endif
FunctionEnd

; Uruchomienie programu na koncie użytkownika (bez uprawnień administratora) – przez Eksploratora.
Function RunAsUser
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${EXE}"'
FunctionEnd

Function SetDefault
  ; program sam pokaże krótką podpowiedź i pytanie Windows (na koncie użytkownika, nie administratora)
  FileOpen $0 "$INSTDIR\ustaw-domyslny.txt" w
  FileWrite $0 "1"
  FileClose $0
  ${NSD_GetState} $mui.FinishPage.Run $0
  ${If} $0 != ${BST_CHECKED}
    Call RunAsUser
  ${EndIf}
FunctionEnd

; ekran końcowy: obraz skalowany do panelu (domyślnie MUI rozciąga go z niskiej rozdzielczości i jest rozmyty)
Var FinImg
Function FinishImgShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\fin.bmp" "welcome.bmp"
  ${NSD_SetStretchedImage} $mui.FinishPage.Image "$PLUGINSDIR\fin.bmp" $FinImg
FunctionEnd

Section "Program" SecMain
  SectionIn RO
  SetShellVarContext all
  ; zamknij działającą wersję (aktualizacja)
  !insertmacro PakerZapiszPrace "PakerReader"
  nsExec::Exec 'taskkill /im ${EXE} /f'
  Sleep 400
  ; folder instalacji zawsze kończy się na „PDF Reader by Paker” – odinstalowanie nie usunie cudzych plików
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "PDF Reader by Paker"
    StrCpy $INSTDIR "$INSTDIR\PDF Reader by Paker"
  ${EndIf}
!ifdef LEGACY
  !insertmacro PakerInnaKopia "${UNINSTKEY}"
!endif
  SetOutPath "$INSTDIR"
  ; stary interfejs usuwany, by nie zostały nieużywane pliki po aktualizacji
  RMDir /r "$INSTDIR\web"
  File /r /x "*.pdb" "${SRCDIR}\*.*"
  File "license.txt"
  WriteUninstaller "$INSTDIR\Odinstaluj.exe"

  ; skojarzenie z plikami PDF (Otwórz za pomocą / Aplikacje domyślne)
  WriteRegStr HKLM "Software\Classes\${PROGID}" "" "$(T_TYPE)"
  WriteRegStr HKLM "Software\Classes\${PROGID}" "FriendlyTypeName" "$(T_TYPE)"
  WriteRegStr HKLM "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\pdffile.ico"
  WriteRegStr HKLM "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegNone HKLM "Software\Classes\.pdf\OpenWithProgids" "${PROGID}"
  WriteRegStr HKLM "Software\Classes\Applications\${EXE}" "FriendlyAppName" "${APPNAME}"
  ; ikona w pytaniu Windows „Jak chcesz otworzyć ten plik?”
  WriteRegStr HKLM "Software\Classes\Applications\${EXE}\DefaultIcon" "" "$INSTDIR\pakerreader.ico"
  WriteRegStr HKLM "Software\Classes\${PROGID}\Application" "ApplicationName" "${APPNAME}"
  WriteRegStr HKLM "Software\Classes\${PROGID}\Application" "ApplicationIcon" "$INSTDIR\pakerreader.ico"
  WriteRegStr HKLM "Software\Classes\Applications\${EXE}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKLM "Software\Classes\Applications\${EXE}\SupportedTypes" ".pdf" ""
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" "" "$INSTDIR\${EXE}"
  WriteRegStr HKLM "Software\Paker\PDFReader\Capabilities" "ApplicationName" "${APPNAME}"
  WriteRegStr HKLM "Software\Paker\PDFReader\Capabilities" "ApplicationDescription" "$(M_SHORTCUT)"
  WriteRegStr HKLM "Software\Paker\PDFReader\Capabilities" "ApplicationIcon" "$INSTDIR\pakerreader.ico"
  WriteRegStr HKLM "Software\Paker\PDFReader\Capabilities\FileAssociations" ".pdf" "${PROGID}"
  WriteRegStr HKLM "Software\RegisteredApplications" "${APPNAME}" "Software\Paker\PDFReader\Capabilities"

  CreateShortCut "$SMPROGRAMS\PDF Reader by Paker.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0 SW_SHOWNORMAL "" "$(M_SHORTCUT)"

  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "pakersoft.com"
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegStr HKLM "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Odinstaluj.exe" /S'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" "$0"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ; Windows zapamiętuje ikony, także te, których raz nie udało się wczytać (np. w trakcie aktualizacji)
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x1005, w "$INSTDIR\${EXE}", p 0)'
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'

  Call WebViewInstall
SectionEnd

; po cichej aktualizacji z programu (/S /RUN) – uruchom nową wersję na koncie użytkownika
Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RUN" $R1
  ${IfNot} ${Errors}
    Exec '"$WINDIR\explorer.exe" "$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Function .onInit
  Call LangParse
!ifdef LEGACY
  ${IfNot} ${AtLeastWin7}
    MessageBox MB_ICONSTOP "$(M_WIN7)"
    Abort
  ${EndIf}
  ${If} ${RunningX64} ; ten sam wpis co wydanie 64-bitowe, żeby widział go Menedżer
    SetRegView 64
  ${EndIf}
!else
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(M_X64)"
    Abort
  ${EndIf}
  SetRegView 64
!endif
FunctionEnd

Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
  ${If} ${RunningX64}
    SetRegView 64
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::Exec 'taskkill /im ${EXE} /f'
  Sleep 300
  DeleteRegKey HKLM "Software\Classes\${PROGID}"
  DeleteRegValue HKLM "Software\Classes\.pdf\OpenWithProgids" "${PROGID}"
  DeleteRegKey HKLM "Software\Classes\Applications\${EXE}"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}"
  DeleteRegValue HKLM "Software\RegisteredApplications" "${APPNAME}"
  DeleteRegKey HKLM "Software\Paker\PDFReader"
  !insertmacro PakerUsunSkroty "$INSTDIR\${EXE}" all
  Delete "$SMPROGRAMS\PDF Reader by Paker.lnk"
  ${un.GetFileName} "$INSTDIR" $0
  ${If} $0 == "PDF Reader by Paker"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\${EXE}"
    Delete "$INSTDIR\Odinstaluj.exe"
    Delete "$INSTDIR\ustaw-domyslny.txt"
    RMDir "$INSTDIR"
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
