package io.github.alijatt1149097.pcbb

import org.json.JSONException
import org.json.JSONObject
import java.util.Base64

/**
 * The few things a PCBB page may tell or ask the app, and the checks on each.
 *
 * A web page inside an app cannot save a file or open the phone's share
 * sheet by itself. So a small script (res/raw/page_helpers.js) passes these
 * two requests to the app as short JSON messages. Messages come from a web
 * page, so nothing in them is trusted: every field is checked, cut to a
 * sensible size, and the person still confirms each action on a system
 * screen (where to save, who to share with).
 */
object PageRequests {
    /** The largest file a page may hand over: 5 MB. */
    const val MAX_FILE_BYTES = 5 * 1024 * 1024
    private const val MAX_NAME_LENGTH = 80
    private const val MAX_SHARE_LENGTH = 4000

    class SaveFile(val name: String, val mime: String, val bytes: ByteArray)
    class Share(val title: String, val text: String)

    /** The page is showing its dark look (or its light one). The app matches the screen around it. */
    class Look(val dark: Boolean)

    /** Reads a message. Returns a [SaveFile], a [Share], a [Look], or null when it is none of them or not valid. */
    fun parse(message: String?): Any? {
        if (message == null || message.length > MAX_FILE_BYTES * 2) return null
        val json = try {
            JSONObject(message)
        } catch (ignored: JSONException) {
            return null
        }
        return when (json.optString("type")) {
            "save" -> saveFile(json)
            "share" -> share(json)
            "theme" -> look(json)
            else -> null
        }
    }

    private fun saveFile(json: JSONObject): SaveFile? {
        val bytes = try {
            Base64.getDecoder().decode(json.optString("data"))
        } catch (ignored: IllegalArgumentException) {
            return null
        }
        if (bytes.size > MAX_FILE_BYTES) return null
        return SaveFile(safeFileName(json.optString("name")), safeMime(json.optString("mime")), bytes)
    }

    /** Only a plain yes or no is accepted. The worst a page can do with this is change two colours. */
    private fun look(json: JSONObject): Look? = (json.opt("dark") as? Boolean)?.let { Look(it) }

    private fun share(json: JSONObject): Share? {
        // A link goes on its own line under the text, the way share sheets expect.
        val text = listOf(json.optString("text"), json.optString("url"))
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
            .take(MAX_SHARE_LENGTH)
        if (text.isEmpty()) return null
        return Share(json.optString("title").trim().take(200), text)
    }

    /**
     * Makes a file name harmless: no folders, no odd characters, not hidden,
     * not too long. "../../x" becomes "x".
     */
    fun safeFileName(name: String?): String {
        val last = (name ?: "").substringAfterLast('/').substringAfterLast('\\')
        val cleaned = last.replace(Regex("[^A-Za-z0-9 ._()-]"), "_").trim().trimStart('.').take(MAX_NAME_LENGTH)
        return cleaned.ifEmpty { "pcbb-file" }
    }

    /** Accepts a normal type such as text/plain. Anything else becomes "some file". */
    private fun safeMime(mime: String?): String {
        val value = (mime ?: "").substringBefore(';').trim().lowercase()
        return if (Regex("[a-z0-9.+-]+/[a-z0-9.+-]+").matches(value)) value else "application/octet-stream"
    }
}
