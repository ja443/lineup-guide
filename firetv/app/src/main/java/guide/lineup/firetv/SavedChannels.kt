package guide.lineup.firetv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** A channel as the guide names it, such as "Northwave". */
data class Channel(val key: String, val title: String)

/** The last channels watched and the favorites, kept on this device. */
class SavedChannels(context: Context) {
    private val prefs = context.getSharedPreferences("lineup", Context.MODE_PRIVATE)

    /** Newest first, starting with the one that is on. */
    var recent = read("recent"); private set
    var favorites = read("favorites"); private set

    fun watched(channel: Channel) {
        recent = (listOf(channel) + recent.filter { it.key != channel.key }).take(5)
        write("recent", recent)
    }

    fun toggleFavorite(channel: Channel) {
        val others = favorites.filter { it.key != channel.key }
        favorites = if (others.size == favorites.size) others + channel else others
        write("favorites", favorites)
    }

    private fun read(name: String): List<Channel> = runCatching {
        val list = JSONArray(prefs.getString(name, "[]"))
        (0 until list.length()).map { list.getJSONObject(it) }.map { Channel(it.getString("key"), it.getString("title")) }
    }.getOrDefault(emptyList())

    private fun write(name: String, list: List<Channel>) =
        prefs.edit().putString(name, JSONArray(list.map { JSONObject().put("key", it.key).put("title", it.title) }).toString()).apply()
}
