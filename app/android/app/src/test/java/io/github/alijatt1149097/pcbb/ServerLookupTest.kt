package io.github.alijatt1149097.pcbb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerLookupTest {
    @Test
    fun `reads the address from the published file`() {
        val file = """{ "siteUrl": "https://13-238-138-219.sslip.io", "updatedAt": "2026-12-22T09:00:00Z", "commit": "9b9c4d9" }"""
        assertEquals("https://13-238-138-219.sslip.io", ServerLookup.parse(file)!!.origin)
    }

    @Test
    fun `ignores a file that is not what was expected`() {
        val unusable = listOf(
            "",
            "Not Found",
            "<html><body>Sign in to GitHub</body></html>",
            "[]",
            "{}",
            """{ "siteUrl": 42 }""",
            """{ "siteUrl": "" }""",
            """{ "url": "https://13-238-138-219.sslip.io" }""",
        )
        for (body in unusable) assertNull(body, ServerLookup.parse(body))
    }

    @Test
    fun `refuses an address that is not a plain https server`() {
        val hostile = listOf(
            "http://13-238-138-219.sslip.io", // not encrypted
            "https://pcbb.example.org/fake-login", // a particular page
            "https://pcbb.example.org@evil.example",
            "javascript:alert(1)",
            "file:///data/data/app/cookies",
            "intent://evil#Intent;end",
        )
        for (address in hostile) assertNull(address, ServerLookup.parse("""{ "siteUrl": "$address" }"""))
    }

    @Test
    fun `only looks the address up over https`() {
        // Refused before any connection is made.
        assertNull(ServerLookup.fetch("http://example.org/server.json"))
        assertNull(ServerLookup.fetch(""))
    }
}
