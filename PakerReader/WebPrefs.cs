using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace PakerReader;

/// <summary>
/// Pamięć interfejsu (położenie paska, tryb, język, powiększenie, podpisy). Serwer lokalny ma w każdym uruchomieniu inny port,
/// więc dla przeglądarki to za każdym razem nowa strona i localStorage byłby pusty. Trzymamy go w pliku programu.
/// </summary>
internal sealed class WebPrefs
{
    private const int MaxChars = 8_000_000;
    private readonly string _file;
    private readonly object _lock = new();
    public WebPrefs(string file) => _file = file;

    private Dictionary<string, string> Load()
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(_file)) ?? new(); } catch { return new(); }
    }

    /// <summary>Skrypt uruchamiany przed programem: wypełnia localStorage i odsyła każdą późniejszą zmianę.</summary>
    public byte[] Script()
    {
        string data; lock (_lock) data = JsonSerializer.Serialize(Load()); // domyślny zapis zamienia < i > na \u003C, \u003E
        return Encoding.UTF8.GetBytes("(()=>{const d=" + data + ",P=Storage.prototype,s=P.setItem,r=P.removeItem;" +
            "for(const k in d)try{s.call(localStorage,k,d[k])}catch{}" +
            "const o=(k,v)=>{try{window.external.sendMessage(JSON.stringify({cmd:'pref',key:k,value:v}))}catch{}};" +
            "P.setItem=function(k,v){const c=this===localStorage&&this.getItem(k)!==String(v);s.call(this,k,v);if(c)o(String(k),String(v))};" +
            "P.removeItem=function(k){const c=this===localStorage&&this.getItem(k)!==null;r.call(this,k);if(c)o(String(k),null)};})();");
    }

    public void Set(string key, string? value)
    {
        if (key.Length is 0 or > 300) return;
        lock (_lock)
        {
            var d = Load(); if (value == null) d.Remove(key); else d[key] = value;
            if (d.Sum(p => (long)p.Key.Length + p.Value.Length) > MaxChars) return;
            try { var tmp = _file + "." + Environment.ProcessId + ".tmp"; File.WriteAllText(tmp, JsonSerializer.Serialize(d)); File.Move(tmp, _file, true); } catch { }
        }
    }
}
