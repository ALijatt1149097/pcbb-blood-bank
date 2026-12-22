package io.github.alijatt1149097.pcbb

import java.net.URI
import java.net.URISyntaxException

/**
 * The address of one PCBB server, for example https://13-238-138-219.sslip.io.
 *
 * It is only ever "which server": a scheme (https), a host and a port. There
 * is no page, no question mark and no user name in it. Keeping it this
 * strict means a wrong or hostile value cannot send the app to a particular
 * page of some other website.
 *
 * This file uses plain Kotlin only (nothing from Android), so its tests run
 * on the build computer in a second.
 */
class SiteAddress private constructor(
    private val scheme: String,
    private val host: String,
    private val port: Int,
) {
    /** The address as text, without a slash at the end. */
    val origin: String = buildString {
        append(scheme).append("://").append(host)
        if (port != usualPort(scheme)) append(':').append(port)
    }

    /** The host alone, to show to a person: 13-238-138-219.sslip.io. */
    val displayName: String get() = host

    /** The first page the app opens. */
    val homeUrl: String get() = "$origin/"

    /**
     * True when a web address belongs to this server: the same scheme, the same
     * host and the same port. Give it the three parts of the address ([port]
     * is -1 when the address does not name one).
     */
    fun owns(scheme: String?, host: String?, port: Int): Boolean {
        val otherScheme = scheme?.lowercase() ?: return false
        val otherHost = host?.lowercase() ?: return false
        val otherPort = if (port == -1) usualPort(otherScheme) else port
        return otherScheme == this.scheme && otherHost == this.host && otherPort == this.port
    }

    override fun equals(other: Any?): Boolean = other is SiteAddress && other.origin == origin
    override fun hashCode(): Int = origin.hashCode()
    override fun toString(): String = origin

    companion object {
        /**
         * Reads an address from text. Returns null when the text is not a
         * plain server address, so the caller must decide what to do instead.
         *
         * [allowHttp] is true only in the debug build, where a developer's
         * laptop serves the site without HTTPS.
         */
        fun parse(text: String?, allowHttp: Boolean = false): SiteAddress? {
            val trimmed = text?.trim()?.trimEnd('/') ?: return null
            if (trimmed.isEmpty() || trimmed.length > 255) return null
            val uri = try {
                URI(trimmed)
            } catch (ignored: URISyntaxException) {
                return null
            }
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "https" && !(allowHttp && scheme == "http")) return null
            val host = uri.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
            // Nothing but scheme://host[:port] is accepted.
            if (uri.userInfo != null || !uri.rawPath.isNullOrEmpty() || uri.rawQuery != null || uri.rawFragment != null) return null
            val port = if (uri.port == -1) usualPort(scheme) else uri.port
            if (port !in 1..65535) return null
            return SiteAddress(scheme, host, port)
        }

        /**
         * Picks the address to open when the app starts.
         *
         * The app remembers the last address it looked up. That memory is
         * only trusted when the same version of the app saved it: a newer
         * app was built with a newer address of its own.
         */
        fun choose(saved: String?, savedByVersion: Int, appVersion: Int, builtIn: SiteAddress, allowHttp: Boolean): SiteAddress {
            if (savedByVersion != appVersion) return builtIn
            return parse(saved, allowHttp) ?: builtIn
        }

        private fun usualPort(scheme: String): Int = if (scheme == "http") 80 else 443
    }
}
