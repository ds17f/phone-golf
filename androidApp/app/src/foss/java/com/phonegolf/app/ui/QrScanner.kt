package com.phonegolf.app.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.runtime.Composable
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

/**
 * The QR scanner of the F-Droid and website build. ZXing is free software
 * (Apache 2.0). It asks for the camera on first use. The Google Play build
 * has another scanner (src/play).
 */
@Composable
fun rememberQrScanner(onScan: (String) -> Unit, @Suppress("UNUSED_PARAMETER") onError: (String) -> Unit): () -> Unit {
    // A null result: the player closed the scanner.
    val launcher = rememberLauncherForActivityResult(ScanContract()) { r -> r.contents?.let(onScan) }
    return {
        launcher.launch(
            ScanOptions()
                .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                .setPrompt("Scan the invite of your friend")
                .setBeepEnabled(false)
                .setOrientationLocked(false),
        )
    }
}
