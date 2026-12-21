package guide.lineup.firetv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerTest {
    @Test fun `bare address gets http and the default port`() =
        assertEquals("http://192.168.1.50:8788", Server.parse(" 192.168.1.50 "))

    @Test fun `typed port and scheme are kept`() {
        assertEquals("http://nas:9000", Server.parse("nas:9000/"))
        assertEquals("https://tv.example.com", Server.parse("https://tv.example.com/"))
    }

    @Test fun `junk is refused`() {
        assertNull(Server.parse(""))
        assertNull(Server.parse("not a server"))
        assertNull(Server.parse("ftp://nas"))
    }

    @Test fun `only the server's own urls are owned`() {
        assertTrue(Server.owns("http://nas:8788", "http://nas:8788/api/live/1"))
        assertFalse(Server.owns("http://nas:8788", "http://nas:87889/"))
        assertFalse(Server.owns("http://nas:8788", "http://nas:8788@evil.example/"))
    }
}
