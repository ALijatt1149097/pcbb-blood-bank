package io.github.alijatt1149097.pcbb

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

class PageRequestsTest {
    private fun base64(text: String) = Base64.getEncoder().encodeToString(text.toByteArray())

    private fun message(vararg fields: Pair<String, Any>) = JSONObject(mapOf(*fields)).toString()

    @Test
    fun `reads a file the page wants to save`() {
        val request = PageRequests.parse(
            message("type" to "save", "name" to "pcbb-recovery-code.txt", "mime" to "text/plain", "data" to base64("Code: ABCD-1234\n")),
        ) as PageRequests.SaveFile
        assertEquals("pcbb-recovery-code.txt", request.name)
        assertEquals("text/plain", request.mime)
        assertArrayEquals("Code: ABCD-1234\n".toByteArray(), request.bytes)
    }

    @Test
    fun `makes file names harmless`() {
        assertEquals("passwd", PageRequests.safeFileName("../../etc/passwd"))
        assertEquals("evil.txt", PageRequests.safeFileName("C:\\Users\\me\\evil.txt"))
        assertEquals("bashrc", PageRequests.safeFileName(".bashrc"))
        assertEquals("a_b_c.txt", PageRequests.safeFileName("a<b>c.txt"))
        assertEquals("pcbb-file", PageRequests.safeFileName(""))
        assertEquals("pcbb-file", PageRequests.safeFileName(null))
        assertEquals("pcbb-file", PageRequests.safeFileName("///"))
        assertEquals(80, PageRequests.safeFileName("x".repeat(500)).length)
    }

    @Test
    fun `an odd file type becomes a plain file`() {
        val odd = PageRequests.parse(message("type" to "save", "name" to "a.txt", "mime" to "text/plain\r\nX-Evil: 1", "data" to "")) as PageRequests.SaveFile
        assertEquals("application/octet-stream", odd.mime)
        val withCharset = PageRequests.parse(message("type" to "save", "name" to "a.txt", "mime" to "Text/Plain; charset=utf-8", "data" to "")) as PageRequests.SaveFile
        assertEquals("text/plain", withCharset.mime)
    }

    @Test
    fun `refuses a file that is damaged or too large`() {
        assertNull(PageRequests.parse(message("type" to "save", "name" to "a.txt", "mime" to "text/plain", "data" to "not base64!!")))
        val tooLarge = Base64.getEncoder().encodeToString(ByteArray(PageRequests.MAX_FILE_BYTES + 1))
        assertNull(PageRequests.parse(message("type" to "save", "name" to "big.bin", "mime" to "application/pdf", "data" to tooLarge)))
    }

    @Test
    fun `reads something to share, with the link under the text`() {
        val request = PageRequests.parse(
            message("type" to "share", "title" to "Give blood", "text" to "Blood is needed in Lahore", "url" to "https://pcbb.example.org/requests/7"),
        ) as PageRequests.Share
        assertEquals("Give blood", request.title)
        assertEquals("Blood is needed in Lahore\nhttps://pcbb.example.org/requests/7", request.text)
    }

    @Test
    fun `shares a link by itself, and cuts very long text`() {
        val linkOnly = PageRequests.parse(message("type" to "share", "url" to "https://pcbb.example.org/")) as PageRequests.Share
        assertEquals("https://pcbb.example.org/", linkOnly.text)
        val long = PageRequests.parse(message("type" to "share", "text" to "x".repeat(10_000))) as PageRequests.Share
        assertTrue(long.text.length <= 4000)
    }

    @Test
    fun `ignores anything else`() {
        assertNull(PageRequests.parse(null))
        assertNull(PageRequests.parse(""))
        assertNull(PageRequests.parse("hello"))
        assertNull(PageRequests.parse("[1, 2]"))
        assertNull(PageRequests.parse(message("type" to "share")))
        assertNull(PageRequests.parse(message("type" to "share", "title" to "only a title")))
        assertNull(PageRequests.parse(message("type" to "openCamera")))
        assertNull(PageRequests.parse(message("name" to "no-type.txt")))
    }

    @Test
    fun `reads which look the page is showing`() {
        assertTrue((PageRequests.parse(message("type" to "theme", "dark" to true)) as PageRequests.Look).dark)
        assertEquals(false, (PageRequests.parse(message("type" to "theme", "dark" to false)) as PageRequests.Look).dark)
    }

    @Test
    fun `a look that is not a plain yes or no is ignored`() {
        assertNull(PageRequests.parse(message("type" to "theme", "dark" to "true")))
        assertNull(PageRequests.parse(message("type" to "theme", "dark" to 1)))
        assertNull(PageRequests.parse(message("type" to "theme")))
    }
}
