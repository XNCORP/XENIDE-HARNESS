# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2026 Md Rashedul Islam

Add-Type -AssemblyName System.Drawing

$buildDir = Join-Path $PSScriptRoot '..\build'
$publicDir = Join-Path $PSScriptRoot '..\public'
$logoTsPath = Join-Path $PSScriptRoot '..\src\components\layout\logoBase64.ts'
$sourcePngPath = Join-Path $buildDir 'icon-source.png'

if (!(Test-Path $sourcePngPath)) {
    throw "Missing master logo source: $sourcePngPath"
}
if (!(Test-Path $buildDir)) { New-Item -ItemType Directory -Path $buildDir | Out-Null }
if (!(Test-Path $publicDir)) { New-Item -ItemType Directory -Path $publicDir | Out-Null }

$srcImg = [System.Drawing.Image]::FromFile($sourcePngPath)

function New-ResizedBitmap([System.Drawing.Image]$img, [int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.DrawImage($img, 0, 0, $size, $size)
    $g.Dispose()
    return $bmp
}

$sizes = @(256, 128, 64, 48, 32, 16)
$bitmaps = @()
foreach ($size in $sizes) {
    $bitmaps += (New-ResizedBitmap $srcImg $size)
}

# 256x256 app icon
$pngPath = Join-Path $buildDir 'icon.png'
$bitmaps[0].Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
Write-Host "Saved icon PNG: $pngPath"

# 128x128 favicon
$faviconPath = Join-Path $publicDir 'favicon.png'
$bitmaps[1].Save($faviconPath, [System.Drawing.Imaging.ImageFormat]::Png)
Write-Host "Saved favicon PNG: $faviconPath"

# 128x128 logoBase64.ts
$ms128 = New-Object System.IO.MemoryStream
$bitmaps[1].Save($ms128, [System.Drawing.Imaging.ImageFormat]::Png)
$b64 = [Convert]::ToBase64String($ms128.ToArray())
$ms128.Dispose()

$tsContent = @"
// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

export const XENIDE_LOGO_DATA_URL = 'data:image/png;base64,$b64';
"@
[System.IO.File]::WriteAllText($logoTsPath, $tsContent, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Saved logoBase64.ts: $logoTsPath"

# Package into Windows .ICO (PNG for 256x256, 32-bit BGRA BMP DIB for <= 128x128)
$icoPath = Join-Path $buildDir 'icon.ico'
$icoStream = New-Object System.IO.MemoryStream
$writer = New-Object System.IO.BinaryWriter($icoStream)

$writer.Write([uint16]0) # Reserved
$writer.Write([uint16]1) # Type: 1 = Icon
$writer.Write([uint16]$bitmaps.Count)

$frameBuffers = @()
for ($i = 0; $i -lt $bitmaps.Count; $i++) {
    $bmp = $bitmaps[$i]
    $sz = $sizes[$i]
    $ms = New-Object System.IO.MemoryStream
    if ($sz -ge 256) {
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    } else {
        $bw = New-Object System.IO.BinaryWriter($ms)
        $andRowBytes = [int]([Math]::Ceiling($sz / 32.0) * 4)
        $andBytes = $andRowBytes * $sz
        $xorBytes = $sz * $sz * 4

        # BITMAPINFOHEADER (40 bytes)
        $bw.Write([uint32]40)
        $bw.Write([int32]$sz)
        $bw.Write([int32]($sz * 2))
        $bw.Write([uint16]1)
        $bw.Write([uint16]32)
        $bw.Write([uint32]0)
        $bw.Write([uint32]$xorBytes)
        $bw.Write([int32]0)
        $bw.Write([int32]0)
        $bw.Write([uint32]0)
        $bw.Write([uint32]0)

        # Bottom-up 32bpp BGRA pixel data
        for ($y = $sz - 1; $y -ge 0; $y--) {
            for ($x = 0; $x -lt $sz; $x++) {
                $px = $bmp.GetPixel($x, $y)
                $bw.Write([byte]$px.B)
                $bw.Write([byte]$px.G)
                $bw.Write([byte]$px.R)
                $bw.Write([byte]$px.A)
            }
        }
        # AND mask (zeros, alpha channel handles transparency)
        $bw.Write((New-Object byte[] $andBytes))
        $bw.Flush()
    }
    $frameBuffers += ,($ms.ToArray())
    $ms.Dispose()
}

$offset = 6 + (16 * $bitmaps.Count)
for ($i = 0; $i -lt $bitmaps.Count; $i++) {
    $sz = $sizes[$i]
    $buf = $frameBuffers[$i]
    $w = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $h = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $writer.Write($w)
    $writer.Write($h)
    $writer.Write([byte]0) # ColorCount
    $writer.Write([byte]0) # Reserved
    $writer.Write([uint16]1) # Planes
    $writer.Write([uint16]32) # BitCount
    $writer.Write([uint32]$buf.Length)
    $writer.Write([uint32]$offset)
    $offset += $buf.Length
}

foreach ($buf in $frameBuffers) {
    $writer.Write($buf)
}

[System.IO.File]::WriteAllBytes($icoPath, $icoStream.ToArray())
$writer.Dispose()
$icoStream.Dispose()
foreach ($bmp in $bitmaps) { $bmp.Dispose() }
$srcImg.Dispose()
Write-Host "Saved icon ICO: $icoPath"
