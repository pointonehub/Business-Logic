param([string]$ImagePath)

$ErrorActionPreference = 'Stop'

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    Add-Type -AssemblyName System.Drawing

    # Load WinRT assemblies
    [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
    [Windows.Media.Ocr.OcrEngine, Windows.Foundation.UniversalApiContract, ContentType = WindowsRuntime] | Out-Null
    [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation.UniversalApiContract, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null

    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $engine) {
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new("en-US"))
    }
    if (-not $engine) {
        Write-Error "Windows OCR engine not available on this system."
        [System.Environment]::Exit(1)
    }

    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { 
        $_.Name -eq 'AsTask' -and 
        $_.GetParameters().Count -eq 1 -and 
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' 
    })[0]

    $asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { 
        $_.Name -eq 'AsTask' -and 
        $_.GetParameters().Count -eq 1 -and 
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' 
    })[0]

    function Await-WinRt($winRtOp, $resultType) {
        $method = $asTaskGeneric.MakeGenericMethod($resultType)
        $task = $method.Invoke($null, @($winRtOp))
        $task.Wait()
        return $task.Result
    }

    function Await-Action($winRtOp) {
        $task = $asTaskAction.Invoke($null, @($winRtOp))
        $task.Wait()
    }

    $fullPath = [System.IO.Path]::GetFullPath($ImagePath)
    $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()

    $fileOp = [Windows.Storage.StorageFile]::GetFileFromPathAsync($fullPath)
    $storageFile = Await-WinRt $fileOp ([Windows.Storage.StorageFile])

    $stream = $null
    $previewDataUrl = $null

    if ($ext -eq '.pdf') {
        # PDF Document: Render page 0 directly to memory stream
        $pdfOp = [Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($storageFile)
        $pdfDoc = Await-WinRt $pdfOp ([Windows.Data.Pdf.PdfDocument])
        if ($pdfDoc.PageCount -eq 0) {
            Write-Error "PDF contains no pages."
            [System.Environment]::Exit(1)
        }
        $page = $pdfDoc.GetPage(0)
        $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
        Await-Action ($page.RenderToStreamAsync($stream))

        # Convert rendered stream to Base64 PNG dataUrl for instant visual preview
        $size = [uint32]$stream.Size
        $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
        $loadOp = $reader.LoadAsync($size)
        Await-WinRt $loadOp ([uint32]) | Out-Null
        $bytes = New-Object byte[] $size
        $reader.ReadBytes($bytes)
        $previewDataUrl = "data:image/png;base64," + [System.Convert]::ToBase64String($bytes)
    } else {
        # Standard image: Open file stream directly
        $streamOp = $storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)
        $stream = Await-WinRt $streamOp ([Windows.Storage.Streams.IRandomAccessStream])
    }

    $decoderOp = [Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)
    $decoder = Await-WinRt $decoderOp ([Windows.Graphics.Imaging.BitmapDecoder])

    $bitmapOp = $decoder.GetSoftwareBitmapAsync()
    $bitmap = Await-WinRt $bitmapOp ([Windows.Graphics.Imaging.SoftwareBitmap])

    $ocrOp = $engine.RecognizeAsync($bitmap)
    $ocrResult = Await-WinRt $ocrOp ([Windows.Media.Ocr.OcrResult])

    $imgW = [double]$decoder.PixelWidth
    $imgH = [double]$decoder.PixelHeight

    $blocks = @()
    $idx = 0
    foreach ($line in $ocrResult.Lines) {
        if (-not $line.Text -or $line.Text.Trim().Length -eq 0) { continue }
        
        $minX = 999999.0
        $minY = 999999.0
        $maxX = 0.0
        $maxY = 0.0

        foreach ($word in $line.Words) {
            $wx = [double]$word.BoundingRect.X
            $wy = [double]$word.BoundingRect.Y
            $ww = [double]$word.BoundingRect.Width
            $wh = [double]$word.BoundingRect.Height

            if ($wx -lt $minX) { $minX = $wx }
            if ($wy -lt $minY) { $minY = $wy }
            if (($wx + $ww) -gt $maxX) { $maxX = $wx + $ww }
            if (($wy + $wh) -gt $maxY) { $maxY = $wy + $wh }
        }

        if ($minX -ge $maxX -or $minY -ge $maxY) { continue }

        $boxW = $maxX - $minX
        $boxH = $maxY - $minY

        # Normalized coordinates in percentages (0.0 to 100.0)
        $pctX = [Math]::Round(($minX / $imgW) * 100.0, 3)
        $pctY = [Math]::Round(($minY / $imgH) * 100.0, 3)
        $pctW = [Math]::Round(($boxW / $imgW) * 100.0, 3)
        $pctH = [Math]::Round(($boxH / $imgH) * 100.0, 3)

        $blocks += @{
            id = "block-$idx"
            text = $line.Text.Trim()
            confidence = 0.95
            box = @{
                x = $pctX
                y = $pctY
                width = $pctW
                height = $pctH
            }
        }
        $idx++
    }

    $output = @{
        imageWidth = $imgW
        imageHeight = $imgH
        blocks = $blocks
    }

    if ($previewDataUrl) {
        $output["previewDataUrl"] = $previewDataUrl
    }

    Write-Output ($output | ConvertTo-Json -Depth 6 -Compress)
    [System.Environment]::Exit(0)
} catch {
    Write-Error $_.Exception.Message
    [System.Environment]::Exit(1)
}
