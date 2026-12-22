package io.github.alijatt1149097.pcbb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SiteAddressTest {
    private val site = SiteAddress.parse("https://13-238-138-219.sslip.io")!!

    @Test
    fun `reads a plain https address`() {
        assertEquals("https://13-238-138-219.sslip.io", site.origin)
        assertEquals("https://13-238-138-219.sslip.io/", site.homeUrl)
        assertEquals("13-238-138-219.sslip.io", site.displayName)
    }

    @Test
    fun `tidies capitals, spaces, the usual port and a slash at the end`() {
        assertEquals(site, SiteAddress.parse("  HTTPS://13-238-138-219.SSLIP.io:443/ "))
    }

    @Test
    fun `keeps an unusual port`() {
        assertEquals("https://pcbb.example.org:8443", SiteAddress.parse("https://pcbb.example.org:8443")!!.origin)
    }

    @Test
    fun `refuses plain http unless the build allows it`() {
        assertNull(SiteAddress.parse("http://10.0.2.2:8080"))
        assertEquals("http://10.0.2.2:8080", SiteAddress.parse("http://10.0.2.2:8080", allowHttp = true)!!.origin)
    }

    @Test
    fun `refuses anything that is more than a server address`() {
        val notAnAddress = listOf(
            null,
            "",
            "   ",
            "pcbb.example.org", // no scheme
            "https://", // no host
            "https://pcbb.example.org/login", // a page
            "https://pcbb.example.org/?next=x", // a question mark
            "https://pcbb.example.org#top",
            "https://someone@pcbb.example.org", // a user name
            "https://pcbb.example.org@evil.example", // a user name that looks like PCBB
            "https://pcbb.example.org:0",
            "https://pcbb.example.org:99999",
            "ftp://pcbb.example.org",
            "javascript:alert(1)",
            "file:///sdcard/page.html",
            "https://pcbb example.org",
            "https://" + "a".repeat(300) + ".example.org",
        )
        for (text in notAnAddress) assertNull("should refuse: $text", SiteAddress.parse(text, allowHttp = true))
    }

    @Test
    fun `knows which web addresses belong to the server`() {
        assertTrue(site.owns("https", "13-238-138-219.sslip.io", -1))
        assertTrue(site.owns("HTTPS", "13-238-138-219.SSLIP.IO", 443))
        assertFalse("another host", site.owns("https", "evil.example", -1))
        assertFalse("a look-alike host", site.owns("https", "13-238-138-219.sslip.io.evil.example", -1))
        assertFalse("a sub-domain", site.owns("https", "x.13-238-138-219.sslip.io", -1))
        assertFalse("plain http", site.owns("http", "13-238-138-219.sslip.io", -1))
        assertFalse("another port", site.owns("https", "13-238-138-219.sslip.io", 8443))
        assertFalse(site.owns(null, "13-238-138-219.sslip.io", -1))
        assertFalse(site.owns("https", null, -1))
    }

    @Test
    fun `starts with the remembered address when this version of the app saved it`() {
        val remembered = SiteAddress.choose("https://new.example.org", savedByVersion = 7, appVersion = 7, builtIn = site, allowHttp = false)
        assertEquals("https://new.example.org", remembered.origin)
    }

    @Test
    fun `a newer app trusts its own address over an old memory`() {
        assertEquals(site, SiteAddress.choose("https://old.example.org", savedByVersion = 6, appVersion = 7, builtIn = site, allowHttp = false))
    }

    @Test
    fun `falls back to the built-in address when the memory is empty or damaged`() {
        assertEquals(site, SiteAddress.choose(null, savedByVersion = -1, appVersion = 7, builtIn = site, allowHttp = false))
        assertEquals(site, SiteAddress.choose("not an address", savedByVersion = 7, appVersion = 7, builtIn = site, allowHttp = false))
        assertEquals(site, SiteAddress.choose("http://plain.example.org", savedByVersion = 7, appVersion = 7, builtIn = site, allowHttp = false))
        assertNotNull(SiteAddress.choose("http://plain.example.org", 7, 7, site, allowHttp = true))
    }
}
