package io.github.alijatt1149097.pcbb

import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * Finds out where PCBB lives today.
 *
 * The live server gets a new address every time it is re-created (it is
 * switched off between work sessions to save money). An app with one fixed
 * address would stop working each time. So the project's pipeline on GitHub
 * publishes a tiny file after every successful deploy:
 *
 *     { "siteUrl": "https://13-238-138-219.sslip.io" }
 *
 * and the app reads it when it starts, and again when the server does not
 * answer. The file is only read over HTTPS from the project's own GitHub
 * page, and whatever it says must pass the same strict check as any other
 * address (SiteAddress.parse).
 */
object ServerLookup {
    /** The real file is about 150 bytes. Anything much larger is not it. */
    private const val MAX_BYTES = 4096
    private const val TIMEOUT_MS = 6000

    /** Reads the address out of the file's text. Null when the text is not usable. */
    fun parse(body: String, allowHttp: Boolean = false): SiteAddress? {
        val siteUrl = try {
            JSONObject(body).optString("siteUrl")
        } catch (ignored: JSONException) {
            return null
        }
        return SiteAddress.parse(siteUrl, allowHttp)
    }

    /**
     * Downloads the file and reads it. Slow (it uses the network), so call it
     * away from the main thread. Returns null for any problem at all: the
     * caller then simply keeps the address it already has.
     */
    fun fetch(lookupUrl: String, allowHttp: Boolean = false): SiteAddress? {
        if (!lookupUrl.startsWith("https://")) return null
        var connection: HttpsURLConnection? = null
        return try {
            connection = URL(lookupUrl).openConnection() as HttpsURLConnection
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            if (connection.responseCode != 200) return null
            val bytes = connection.inputStream.use { readAtMost(it, MAX_BYTES) } ?: return null
            parse(String(bytes, Charsets.UTF_8), allowHttp)
        } catch (ignored: IOException) {
            null
        } catch (ignored: RuntimeException) {
            // A badly formed address or an answer that is not what was asked for.
            null
        } finally {
            connection?.disconnect()
        }
    }

    /** Reads a stream fully, or returns null as soon as it is longer than [limit]. */
    private fun readAtMost(stream: InputStream, limit: Int): ByteArray? {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(1024)
        while (true) {
            val count = stream.read(buffer)
            if (count == -1) return out.toByteArray()
            out.write(buffer, 0, count)
            if (out.size() > limit) return null
        }
    }
}
