package guide.lineup.firetv

import org.json.JSONObject

/** What the server says about a channel: its name, its logo, and what is on now. */
data class ChannelNow(val number: String?, val name: String, val logo: String?, val show: Show?)

/** One programme in the guide. */
data class Show(
    val title: String,
    val start: Long,
    val stop: Long,
    val subTitle: String? = null,
    val episode: String? = null,
    val desc: String? = null,
    val rating: String? = null,
    val categories: List<String> = emptyList(),
    /** The library title it shows, if there is one. */
    val itemId: String? = null,
) {
    /** "Pilot" (S1 E1). What happens in it. */
    fun describe(): String {
        val quoted = subTitle?.let { "\"$it\"" }
        val number = if (quoted != null) episode?.let { "($it)" } else episode
        val label = listOfNotNull(quoted, number).joinToString(" ")
        return listOfNotNull(label.ifEmpty { null }?.let { "$it." }, desc).joinToString(" ").ifEmpty { title }
    }
}

private fun JSONObject.text(name: String) = if (isNull(name)) null else optString(name).ifEmpty { null }

/** The answer of /api/now, by channel key. */
fun parseNow(json: String): Map<String, ChannelNow> {
    val channels = JSONObject(json).getJSONArray("channels")
    return (0 until channels.length()).map { channels.getJSONObject(it) }.associate { c ->
        c.getString("key") to ChannelNow(c.text("number"), c.getString("name"), c.text("logo"), c.optJSONObject("now")?.let { p ->
            val categories = p.optJSONArray("categories")
            Show(
                title = p.getString("title"), start = p.getLong("start"), stop = p.getLong("stop"),
                subTitle = p.text("subTitle"), episode = p.text("episode"), desc = p.text("desc"), rating = p.text("rating"),
                categories = (0 until (categories?.length() ?: 0)).map { categories!!.getString(it) },
                itemId = p.text("itemId"),
            )
        })
    }
}
