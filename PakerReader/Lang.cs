using System.Collections.Generic;
using System.Globalization;

namespace PakerReader;

/// <summary>Teksty okien systemowych i błędów: język wybrany w programie, inaczej systemowy, a gdy go nie ma – angielski.</summary>
internal static class Lang
{
    // kolejność w tablicach: en, potem jak w web/i18n-more.js
    private static readonly string[] Codes = { "en", "de", "fr", "es", "it", "pt", "nl", "cs", "sk", "uk", "ru", "tr", "zh" };
    private static readonly Dictionary<string, string[]> Texts = new()
    {
        ["Otwórz plik PDF"] = new[] { "Open PDF file", "PDF-Datei öffnen", "Ouvrir un fichier PDF", "Abrir un archivo PDF", "Apri un file PDF", "Abrir um arquivo PDF", "Een PDF-bestand openen", "Otevřít soubor PDF", "Otvoriť súbor PDF", "Відкрити PDF-файл", "Открыть PDF-файл", "PDF dosyası aç", "打开 PDF 文件" },
        ["Pliki PDF"] = new[] { "PDF files", "PDF-Dateien", "Fichiers PDF", "Archivos PDF", "File PDF", "Arquivos PDF", "PDF-bestanden", "Soubory PDF", "Súbory PDF", "Файли PDF", "Файлы PDF", "PDF dosyaları", "PDF 文件" },
        ["Wszystkie pliki"] = new[] { "All files", "Alle Dateien", "Tous les fichiers", "Todos los archivos", "Tutti i file", "Todos os arquivos", "Alle bestanden", "Všechny soubory", "Všetky súbory", "Усі файли", "Все файлы", "Tüm dosyalar", "所有文件" },
        ["Zapisz plik PDF"] = new[] { "Save PDF file", "PDF-Datei speichern", "Enregistrer le PDF", "Guardar archivo PDF", "Salva file PDF", "Salvar arquivo PDF", "PDF-bestand opslaan", "Uložit soubor PDF", "Uložiť súbor PDF", "Зберегти PDF-файл", "Сохранить PDF-файл", "PDF dosyasını kaydet", "保存 PDF 文件" },
        ["Suma kontrolna się nie zgadza – plik jest uszkodzony."] = new[] { "Checksum mismatch – the file is damaged.", "Prüfsumme stimmt nicht – die Datei ist beschädigt.", "Somme de contrôle incorrecte – le fichier est endommagé.", "La suma de comprobación no coincide: el archivo está dañado.", "Checksum errato – il file è danneggiato.", "A soma de verificação não confere – o arquivo está danificado.", "Controlegetal klopt niet – het bestand is beschadigd.", "Kontrolní součet nesouhlasí – soubor je poškozený.", "Kontrolný súčet nesedí – súbor je poškodený.", "Контрольна сума не збігається — файл пошкоджено.", "Контрольная сумма не совпадает — файл повреждён.", "Sağlama toplamı uyuşmuyor – dosya bozuk.", "校验和不匹配,文件已损坏。" },
        ["Zapisz plik"] = new[] { "Save file", "Datei speichern", "Enregistrer le fichier", "Guardar archivo", "Salva file", "Salvar arquivo", "Bestand opslaan", "Uložit soubor", "Uložiť súbor", "Зберегти файл", "Сохранить файл", "Dosyayı kaydet", "保存文件" },
        ["Nie można zapisać pliku"] = new[] { "Could not save the file", "Datei kann nicht gespeichert werden", "Impossible d’enregistrer le fichier", "No se puede guardar el archivo", "Impossibile salvare il file", "Não é possível salvar o arquivo", "Kan het bestand niet opslaan", "Soubor nelze uložit", "Súbor sa nedá uložiť", "Неможливо зберегти файл", "Невозможно сохранить файл", "Dosya kaydedilemiyor", "无法保存文件" },
    };

    private static string _code = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;

    public static void Set(string code) { if (!string.IsNullOrEmpty(code)) _code = code; }

    public static string T(string pl)
    {
        if (_code == "pl") return pl;
        if (!Texts.TryGetValue(pl, out var t)) return pl;
        int i = System.Array.IndexOf(Codes, _code);
        return t[i < 0 ? 0 : i];
    }
}
