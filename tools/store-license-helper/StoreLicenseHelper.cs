using System;
using Windows.Services.Store;

// Point One Microsoft Store license helper.
//
// A child process launched from a packaged MSIX inherits the package identity,
// so StoreContext.GetDefault() can read the current app's entitlement. This
// helper prints a single line of JSON consumed by the main process:
//
//   {"isActive":true,"isTrial":false}
//
// Build this into store-license-helper.exe and place it in resources/ so the
// main process finds it under process.resourcesPath. See README.md.
internal static class Program
{
    [STAThread]
    private static int Main()
    {
        try
        {
            StoreContext context = StoreContext.GetDefault();
            StoreAppLicense license = context.GetAppLicenseAsync().AsTask().GetAwaiter().GetResult();
            Console.WriteLine(
                "{\"isActive\":" + license.IsActive.ToString().ToLowerInvariant() +
                ",\"isTrial\":" + license.IsTrial.ToString().ToLowerInvariant() + "}");
            return 0;
        }
        catch (Exception error)
        {
            Console.WriteLine("{\"error\":" + System.Text.Json.JsonSerializer.Serialize(error.Message) + "}");
            return 1;
        }
    }
}
