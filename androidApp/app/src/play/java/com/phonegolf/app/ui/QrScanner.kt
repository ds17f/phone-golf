package com.phonegolf.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/**
 * The QR scanner of the Google Play build. Google Play services shows the
 * camera, thus the app needs no camera permission. The F-Droid build has
 * another scanner (src/foss).
 */
@Composable
fun rememberQrScanner(onScan: (String) -> Unit, onError: (String) -> Unit): () -> Unit {
    val context = LocalContext.current
    return {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(context, options).startScan()
            .addOnSuccessListener { onScan(it.rawValue.orEmpty()) }
            .addOnFailureListener { onError("Could not start the scanner: ${it.message}") }
    }
}
