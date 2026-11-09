# Microsoft Store license helper

The Store channel checks the Microsoft Store entitlement through a small native
helper that Electron's main process launches and reads. This is required because
Electron cannot call WinRT directly.

## Behavior

`StoreLicenseHelper.exe` prints one JSON line:

```json
{"isActive":true,"isTrial":false}
```

The main process (`src/main/licensing/store-provider.ts`) runs this helper from
`process.resourcesPath` and falls back to Electron's `process.windowsStore`
flag when the helper is not present.

## Build

The helper targets the Windows Runtime (`Windows.Services.Store`), so it must be
compiled with the Windows SDK references. Using the .NET SDK on a Windows build
machine:

```powershell
dotnet new console -o build
# Replace build/Program.cs with this file, then reference the Windows SDK:

dotnet publish build -c Release -r win-x64 --self-contained true `
  -p:UseWindowsForms=false -p:TargetFramework=net8.0-windows10.0.19041.0
```

Alternatively compile with `csc` and the SDK `Windows.winmd`:

```powershell
csc /target:exe /out:store-license-helper.exe `
  /r:"C:\Program Files (x86)\Windows Kits\10\UnionMetadata\10.0.19041.0\Windows.winmd" `
  StoreLicenseHelper.cs
```

Place the resulting `store-license-helper.exe` in `resources/` so it is bundled
and unpacked next to the app (`extraResources` already copies `resources/**`).

## Notes

- The helper only works inside a signed MSIX package because `StoreContext`
  requires a package identity.
- For a paid Store listing, installation itself requires purchase, so the
  `process.windowsStore` fallback is a reasonable interim check while the
  helper is being built.
