using Android.App;
using Android.OS;
using Android.Views;
using Android.Window;

namespace PakerReader.Droid;

/// <summary>
/// Android 15+ (targetSdk 35/36): ekran „od krawędzi do krawędzi” jest obowiązkowy, a przycisk Wstecz
/// nie wywołuje już OnBackPressed. Ta klasa odsuwa zawartość od pasków systemowych i klawiatury
/// oraz podpina obsługę Wstecz przez OnBackInvokedCallback (Android 13+). Na starszych systemach nic nie zmienia.
/// </summary>
internal static class SystemUi
{
    /// <summary>Dodaje odstępy od paska stanu, paska nawigacji, wycięcia ekranu i klawiatury.</summary>
    public static void ApplyInsets(Activity activity, View content)
    {
        if (Build.VERSION.SdkInt < BuildVersionCodes.VanillaIceCream) return;
        content.SetOnApplyWindowInsetsListener(new InsetsListener(activity));
        content.RequestApplyInsets();
    }

    /// <summary>Obsługa Wstecz. handler zwraca true, gdy sam obsłużył cofnięcie; false – aplikacja idzie w tło.</summary>
    public static void HandleBack(Activity activity, Func<bool> handler)
    {
        if (Build.VERSION.SdkInt < BuildVersionCodes.Tiramisu) return; // starsze: działa OnBackPressed
        activity.OnBackInvokedDispatcher.RegisterOnBackInvokedCallback(
            IOnBackInvokedDispatcher.PriorityDefault, new BackCallback(activity, handler));
    }

    private sealed class InsetsListener : Java.Lang.Object, View.IOnApplyWindowInsetsListener
    {
        private readonly Activity _a;
        public InsetsListener(Activity a) => _a = a;

        public WindowInsets OnApplyWindowInsets(View v, WindowInsets insets)
        {
            var bars = insets.GetInsets(WindowInsets.Type.SystemBars() | WindowInsets.Type.DisplayCutout());
            var ime = insets.GetInsets(WindowInsets.Type.Ime());
            // Pasek tytułu (ActionBar) sam odsuwa się od paska stanu – wtedy nie dodajemy odstępu u góry.
            int top = _a.ActionBar?.IsShowing == true ? 0 : bars.Top;
            v.SetPadding(bars.Left, top, bars.Right, Math.Max(bars.Bottom, ime.Bottom));
            return WindowInsets.Consumed!;
        }
    }

    private sealed class BackCallback : Java.Lang.Object, IOnBackInvokedCallback
    {
        private readonly Activity _a;
        private readonly Func<bool> _handler;
        public BackCallback(Activity a, Func<bool> handler) { _a = a; _handler = handler; }

        public void OnBackInvoked()
        {
            if (!_handler()) _a.MoveTaskToBack(true);
        }
    }
}
