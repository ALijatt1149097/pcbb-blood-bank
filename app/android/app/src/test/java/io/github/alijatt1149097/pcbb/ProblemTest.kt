package io.github.alijatt1149097.pcbb

import org.junit.Assert.assertEquals
import org.junit.Test

class ProblemTest {
    // The numbers WebView uses for its errors (WebViewClient.ERROR_...).
    private val connect = -6
    private val hostLookup = -2
    private val timeout = -8
    private val failedSslHandshake = -11

    @Test
    fun `with no internet the phone is the problem, whatever the error`() {
        for (error in listOf(connect, hostLookup, timeout)) assertEquals(Problem.OFFLINE, Problem.fromLoadError(error, online = false))
    }

    @Test
    fun `with internet the server is the problem`() {
        for (error in listOf(connect, hostLookup, timeout)) assertEquals(Problem.UNREACHABLE, Problem.fromLoadError(error, online = true))
    }

    @Test
    fun `a failed security check is never blamed on the connection`() {
        assertEquals(Problem.NOT_SECURE, Problem.fromLoadError(failedSslHandshake, online = true))
        assertEquals(Problem.NOT_SECURE, Problem.fromLoadError(failedSslHandshake, online = false))
    }
}
