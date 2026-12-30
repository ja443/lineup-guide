package guide.lineup.firetv

import org.junit.Assert.assertEquals
import org.junit.Test

class ShowTest {
    private val show = Show("Night Desk", 0, 1, desc = "A storm rolls in.")

    @Test fun `description starts with the episode`() {
        assertEquals("\"Pilot\" (S1 E1). A storm rolls in.", show.copy(subTitle = "Pilot", episode = "S1 E1").describe())
        assertEquals("S1 E1. A storm rolls in.", show.copy(episode = "S1 E1").describe())
        assertEquals("A storm rolls in.", show.describe())
    }

    @Test fun `without anything to tell it is the title`() = assertEquals("Night Desk", show.copy(desc = null).describe())
}
