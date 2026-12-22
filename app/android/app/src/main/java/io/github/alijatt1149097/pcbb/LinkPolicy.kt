package io.github.alijatt1149097.pcbb

/** What the app does with an address the page wants to open. */
enum class LinkAction {
    /** A PCBB page: show it inside the app. */
    OPEN_IN_APP,

    /** Something else the phone can handle: pass it to the browser, the dialler, the mail app. */
    OPEN_OUTSIDE,

    /** Not allowed: do nothing. */
    BLOCK,
}

/**
 * The rule for every link: only PCBB is ever shown inside the app.
 *
 * Why it matters: the app has no address bar, so a person cannot see which
 * website a page comes from. If any website could appear inside it, a fake
 * sign-in page would look exactly like the real one. So another website
 * always opens in the phone's browser, where the address is visible.
 *
 * Anything that is not on the short list below is refused. That includes
 * the kinds of address that can run code or start another app in a way the
 * person did not ask for (javascript:, file:, content:, intent: and so on).
 */
object LinkPolicy {
    /** Links a phone has an app for: a call, an email, a text message, a place on a map. */
    private val HANDED_TO_THE_PHONE = setOf("tel", "mailto", "sms", "smsto", "geo")

    /**
     * Decides what to do with one address, given as its three parts.
     * [port] is -1 when the address does not name one.
     */
    fun decide(site: SiteAddress, scheme: String?, host: String?, port: Int): LinkAction {
        val kind = scheme?.lowercase() ?: return LinkAction.BLOCK
        return when {
            site.owns(kind, host, port) -> LinkAction.OPEN_IN_APP
            kind == "https" || kind == "http" -> if (host.isNullOrBlank()) LinkAction.BLOCK else LinkAction.OPEN_OUTSIDE
            kind in HANDED_TO_THE_PHONE -> LinkAction.OPEN_OUTSIDE
            else -> LinkAction.BLOCK
        }
    }
}
