package guide.lineup.firetv

import android.content.Context
import java.net.URI

/** The Lineup server's base URL, such as http://192.168.1.50:8788, saved on the device. */
object Server {
    private const val PREFS = "lineup"
    private const val KEY = "server"
    private const val DEFAULT_PORT = 8788

    fun load(context: Context): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)

    fun save(context: Context, url: String) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, url).apply()

    /** Turns what someone types with a remote into a base URL, or null if it can't be one. */
    fun parse(input: String): String? {
        val text = input.trim().trimEnd('/')
        if (text.isEmpty()) return null
        val typedScheme = text.contains("://")
        val uri = runCatching { URI(if (typedScheme) text else "http://$text") }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        val host = uri.host ?: return null
        if (scheme != "http" && scheme != "https") return null
        val port = when {
            uri.port != -1 -> ":${uri.port}"
            typedScheme -> ""
            else -> ":$DEFAULT_PORT"
        }
        return "$scheme://$host$port"
    }

    /** Whether url is on the given server; the page may only navigate and play from there. */
    fun owns(server: String, url: String) = url == server || url.startsWith("$server/")
}
