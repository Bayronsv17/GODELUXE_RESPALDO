# Mexico postal catalog

Postal data © [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: [MX.zip](https://download.geonames.org/export/zip/MX.zip). `source.json` records the download date, source checksum and record counts.

The app groups this data by five-digit postal code, Mexican state, municipality/city and settlement (colonia/localidad). State names are displayed in full. The catalog works offline and does not validate street addresses, house numbers, document ownership or agreement with an INE photo. GeoNames does not guarantee completeness or accuracy. Catalog updates require rebuilding the app.

To update, download and unzip the GeoNames archive, then run from DriverApp:

```powershell
node scripts/import-mexican-postal-catalog.mjs C:\path\to\MX.txt
```

Only the GeoNames-derived catalog is bundled. The SEPOMEX export has separate redistribution restrictions and must not be used as input to this script or packaged with the app.
