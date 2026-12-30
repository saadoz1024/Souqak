# V061 Product Options: offline draft fixture

Static Arabic (`ar.html`) and English (`en.html`) pages that share `product-options.css`. All data is fictional. There is no script, app mount, permission, integration or network request. Price and inventory fields are read-only. Option changes, save, publish, cart and step navigation are unavailable.

Open either page directly in Chrome. From the repository root in PowerShell:

```powershell
Start-Process chrome -ArgumentList "--incognito", "`"$((Resolve-Path fixtures/v061-product-options/ar.html).Path)`""
```

Fidelity is not approved. The pages use system fonts and CSS stand-ins. Native design rendering, fonts, prototype behaviour and original English and responsive layouts are unchecked.
