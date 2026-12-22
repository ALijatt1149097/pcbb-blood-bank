package io.github.alijatt1149097.pcbb

import org.junit.Assert.assertEquals
import org.junit.Test

class LinkPolicyTest {
    private val site = SiteAddress.parse("https://13-238-138-219.sslip.io")!!

    private fun decide(scheme: String?, host: String? = null, port: Int = -1) = LinkPolicy.decide(site, scheme, host, port)

    @Test
    fun `PCBB pages open inside the app`() {
        assertEquals(LinkAction.OPEN_IN_APP, decide("https", "13-238-138-219.sslip.io"))
        assertEquals(LinkAction.OPEN_IN_APP, decide("https", "13-238-138-219.sslip.io", 443))
    }

    @Test
    fun `any other website opens in the phone's browser, never inside the app`() {
        assertEquals(LinkAction.OPEN_OUTSIDE, decide("https", "accounts.google.com"))
        assertEquals(LinkAction.OPEN_OUTSIDE, decide("https", "wa.me"))
        assertEquals(LinkAction.OPEN_OUTSIDE, decide("http", "example.org"))
        assertEquals("a look-alike of PCBB", LinkAction.OPEN_OUTSIDE, decide("https", "13-238-138-219.sslip.io.evil.example"))
        assertEquals("PCBB over plain http", LinkAction.OPEN_OUTSIDE, decide("http", "13-238-138-219.sslip.io"))
        assertEquals("PCBB on another port", LinkAction.OPEN_OUTSIDE, decide("https", "13-238-138-219.sslip.io", 8443))
    }

    @Test
    fun `phone, mail, text and map links go to the phone's own apps`() {
        for (scheme in listOf("tel", "mailto", "sms", "smsto", "geo", "TEL")) {
            assertEquals(scheme, LinkAction.OPEN_OUTSIDE, decide(scheme))
        }
    }

    @Test
    fun `everything else is refused`() {
        for (scheme in listOf("javascript", "file", "content", "intent", "data", "blob", "about", "market", "whatsapp", "android-app", "ftp", "")) {
            assertEquals(scheme, LinkAction.BLOCK, decide(scheme, "anything"))
        }
        assertEquals(LinkAction.BLOCK, decide(null))
        assertEquals("a web address with no host", LinkAction.BLOCK, decide("https", null))
        assertEquals(LinkAction.BLOCK, decide("https", " "))
    }
}
