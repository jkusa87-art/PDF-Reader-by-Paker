using PakerReader;
using System.Text;
static void Check(bool ok) { if (!ok) throw new Exception("Recovery assertion failed"); }
static void Reject(Action action) { try { action(); } catch (IOException) { return; } throw new Exception("Expected IOException"); }
string root = Path.Combine(Path.GetTempPath(), "paker-test-" + Guid.NewGuid().ToString("N"));
try {
    var a = new RecoveryFiles(root);
    var id = Guid.NewGuid().ToString("N");
    byte[] data = Encoding.ASCII.GetBytes("%PDF-1.7\n");
    Check(!a.Enabled);
    Reject(() => a.Put(id, "doc.pdf", data));
    Check(a.SetEnabled(true));
    a.Put(id, "/private/doc.pdf", data);
    var b = new RecoveryFiles(root);
    Check(b.Enabled && b.List().Count == 1);
    var (meta, bytes) = b.Get(id);
    Check((string?)meta["name"] == "doc.pdf" && bytes.SequenceEqual(data));
    Reject(() => b.Put(id, "bad", new byte[10]));
    Check(b.Get(id).bytes.SequenceEqual(data));
    Reject(() => b.Put("../unsafe", "doc.pdf", data));
    for (int i = 0; i < 7; i++) b.Put(Guid.NewGuid().ToString("N"), "doc.pdf", data);
    Reject(() => b.Put(Guid.NewGuid().ToString("N"), "doc.pdf", data));
    b.Put(id, "replacement.pdf", data);
    Check((string?)a.Get(id).meta["name"] == "replacement.pdf");
    b.Remove(id);
    Check(a.List().Count == 7 && !b.SetEnabled(false));
    Reject(() => a.Put(id, "doc.pdf", data));
    Console.WriteLine("Native recovery: PASS");
} finally { if (Directory.Exists(root)) Directory.Delete(root, true); }
