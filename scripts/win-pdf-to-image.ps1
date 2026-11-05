param(
    [string]$PdfPath,
    [string]$OutputPath,
    [int]$Quality = 92
)

$ErrorActionPreference = 'Stop'

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    Add-Type -AssemblyName System.Drawing

    [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime] | Out-Null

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

    $fullPath = [System.IO.Path]::GetFullPath($PdfPath)
    if (-not (Test-Path $fullPath)) {
        Write-Error "PDF file not found at: $fullPath"
        [System.Environment]::Exit(1)
    }

    $fileOp = [Windows.Storage.StorageFile]::GetFileFromPathAsync($fullPath)
    $storageFile = Await-WinRt $fileOp ([Windows.Storage.StorageFile])

    $pdfOp = [Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($storageFile)
    $pdfDoc = Await-WinRt $pdfOp ([Windows.Data.Pdf.PdfDocument])
    if ($pdfDoc.PageCount -eq 0) {
        Write-Error "PDF contains no pages."
        [System.Environment]::Exit(1)
    }

    $page = $pdfDoc.GetPage(0)
    $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()

    # Render at ~200 DPI instead of the Windows.Data.Pdf default (~96 DPI).
    # This keeps template text sharp in print while capping very large pages.
    $renderScale = 200.0 / 96.0
    $naturalWidth = [Math]::Max(1.0, $page.Size.Width * $renderScale)
    $naturalHeight = [Math]::Max(1.0, $page.Size.Height * $renderScale)
    $limitScale = [Math]::Min(1.0, [Math]::Min(2400.0 / $naturalWidth, 3400.0 / $naturalHeight))
    $targetWidth = [Math]::Max(1, [Math]::Round($naturalWidth * $limitScale))
    $targetHeight = [Math]::Max(1, [Math]::Round($naturalHeight * $limitScale))
    # Windows.Data.Pdf renders at 2x the requested DestinationWidth/Height.
    # Request half the target so the renderer produces the intended pixel size
    # directly instead of rendering four times the pixels and downscaling.
    $renderWidth = [Math]::Max(1, [Math]::Round($targetWidth / 2.0))
    $renderHeight = [Math]::Max(1, [Math]::Round($targetHeight / 2.0))
    $renderOptions = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
    $renderOptions.DestinationWidth = [uint32]$renderWidth
    $renderOptions.DestinationHeight = [uint32]$renderHeight
    Await-Action ($page.RenderToStreamAsync($stream, $renderOptions))

    # Read bytes from stream
    $size = [uint32]$stream.Size
    $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
    $loadOp = $reader.LoadAsync($size)
    Await-WinRt $loadOp ([uint32]) | Out-Null
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)

    # Convert rendered PNG stream to JPEG using System.Drawing
    $ms = New-Object System.IO.MemoryStream(,$bytes)
    $img = [System.Drawing.Image]::FromStream($ms)

    # If this Windows build does not apply the expected 2x supersampling, retry
    # at the full target size so the template never ends up at half resolution.
    if ($img.Width -lt [Math]::Floor($targetWidth * 0.9) -or $img.Height -lt [Math]::Floor($targetHeight * 0.9)) {
        $img.Dispose()
        $ms.Dispose()
        $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
        $renderOptions.DestinationWidth = [uint32]$targetWidth
        $renderOptions.DestinationHeight = [uint32]$targetHeight
        Await-Action ($page.RenderToStreamAsync($stream, $renderOptions))
        $size = [uint32]$stream.Size
        $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
        $loadOp = $reader.LoadAsync($size)
        Await-WinRt $loadOp ([uint32]) | Out-Null
        $bytes = New-Object byte[] $size
        $reader.ReadBytes($bytes)
        $ms = New-Object System.IO.MemoryStream(,$bytes)
        $img = [System.Drawing.Image]::FromStream($ms)
    }

    # Safety net: if the renderer returns a larger image than the target
    # (for example, a Windows build that ignores the half-size request),
    # downscale it to the intended size so the ~200 DPI target and cap hold.
    $finalImage = $img
    if ($img.Width -gt $targetWidth -or $img.Height -gt $targetHeight) {
        $resized = New-Object System.Drawing.Bitmap([int]$targetWidth, [int]$targetHeight)
        $graphics = [System.Drawing.Graphics]::FromImage($resized)
        try {
            $graphics.Clear([System.Drawing.Color]::White)
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $graphics.DrawImage($img, 0, 0, [int]$targetWidth, [int]$targetHeight)
        } finally {
            $graphics.Dispose()
        }
        $img.Dispose()
        $finalImage = $resized
    }

    $encoder = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.FormatDescription -eq 'JPEG' }
    $params = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)

    $outFull = [System.IO.Path]::GetFullPath($OutputPath)
    $outDir = [System.IO.Path]::GetDirectoryName($outFull)
    if (-not (Test-Path $outDir)) {
        [System.IO.Directory]::CreateDirectory($outDir) | Out-Null
    }

    $finalImage.Save($outFull, $encoder, $params)
    $width = $finalImage.Width
    $height = $finalImage.Height
    $finalImage.Dispose()
    $ms.Dispose()

    $result = @{
        success = $true
        outputPath = $outFull
        width = $width
        height = $height
        sizeBytes = (Get-Item $outFull).Length
    }
    Write-Output ($result | ConvertTo-Json -Compress)
    [System.Environment]::Exit(0)
} catch {
    Write-Error $_.Exception.Message
    [System.Environment]::Exit(1)
}
