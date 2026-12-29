package guide.lineup.firetv

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.AttributeSet
import android.view.KeyEvent
import android.view.View
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.concurrent.Executors

/**
 * The bar over a live channel: what is on, and a menu with Info, CC, Last 4, Favorites and Audio.
 * [showBar] shows just the top part for a moment. [openMenu] adds the menu, which then takes the keys.
 * roku/ has the same banner in InfoBanner.brs; keep the two alike.
 */
class InfoBanner(context: Context, attrs: AttributeSet?) : View(context, attrs) {
    /** A caption or audio track of the stream. */
    class Track(val name: String, val chosen: Boolean, val choose: () -> Unit)

    var captions: List<Track> = emptyList()
    var captionsOff: () -> Unit = {}
    var audio: List<Track> = emptyList()
    var onTune: (Channel) -> Unit = {}
    var onMoreInfo: (String) -> Unit = {}

    var isOpen = false; private set

    private class Row(val text: String, val link: Boolean = false, val action: () -> Unit)
    private class Panel(val text: String?, val rows: List<Row>)

    private val saved = SavedChannels(context)
    private var server = ""
    private var channel = Channel("", "")
    private var known = emptyMap<String, ChannelNow>()
    private var logo: Bitmap? = null
    private var logoUrl: String? = null
    private var tab = 0
    private var row = -1 // -1 is the menu itself

    private val main = Handler(Looper.getMainLooper())
    private val network = Executors.newSingleThreadExecutor()
    private val hide = Runnable { close() }
    private val tick = object : Runnable {
        override fun run() {
            if (known[channel.key]?.show?.let { it.stop <= System.currentTimeMillis() } == true) load()
            invalidate()
            main.postDelayed(this, 5000)
        }
    }

    fun setChannel(server: String, channel: Channel) {
        this.server = server
        this.channel = channel
        saved.watched(channel)
        logo = null
        logoUrl = null
    }

    fun showBar() = appear()

    fun openMenu() {
        tab = 0
        row = -1
        isOpen = true
        appear()
    }

    fun close() {
        main.removeCallbacksAndMessages(null)
        isOpen = false
        visibility = GONE
    }

    private fun appear() {
        visibility = VISIBLE
        main.removeCallbacks(tick)
        main.postDelayed(tick, 5000)
        stayAwhile()
        load()
        invalidate()
    }

    private fun stayAwhile() {
        main.removeCallbacks(hide)
        main.postDelayed(hide, if (isOpen) 15_000 else 4_000)
    }

    override fun onDetachedFromWindow() {
        main.removeCallbacksAndMessages(null)
        network.shutdownNow()
        super.onDetachedFromWindow()
    }

    // --- What is on ---

    /** Without an answer, as from an older server, the banner still has the channel's name. */
    private fun load() {
        val channels = if (isOpen) listOf(channel) + saved.recent + saved.favorites else listOf(channel)
        val url = "$server/api/now?" + channels.map { it.key }.distinct().joinToString("&") { "key=" + Uri.encode(it) }
        network.execute {
            val answer = runCatching { parseNow(String(fetch(url))) }.getOrNull() ?: return@execute
            post {
                known = known + answer
                loadLogo()
                invalidate()
            }
        }
    }

    private fun loadLogo() {
        val url = known[channel.key]?.logo
        if (url == null || url == logoUrl) return
        logoUrl = url
        network.execute {
            val bitmap = runCatching { decode(fetch(if (url.startsWith("/")) server + url else url)) }.getOrNull() ?: return@execute
            post { if (url == logoUrl) { logo = bitmap; invalidate() } }
        }
    }

    private fun fetch(url: String): ByteArray {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 10_000
        connection.readTimeout = 10_000
        try {
            return connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }

    /** Some logos are thousands of pixels wide, too much for a stick's memory. */
    private fun decode(data: ByteArray): Bitmap? {
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, options)
        options.inJustDecodeBounds = false
        options.inSampleSize = 1
        while (options.outWidth / (options.inSampleSize * 2) >= LOGO.width() && options.outHeight / (options.inSampleSize * 2) >= LOGO.height()) options.inSampleSize *= 2
        return BitmapFactory.decodeByteArray(data, 0, data.size, options)
    }

    private fun showOn(key: String) = known[key]?.show?.takeIf { it.stop > System.currentTimeMillis() }

    // --- Keys ---

    /** Whether the open menu used the key. */
    fun handleKey(code: Int): Boolean {
        if (!isOpen) return false
        val rows = panel().rows
        when (code) {
            KeyEvent.KEYCODE_BACK -> { close(); return true }
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
                tab = (tab + if (code == KeyEvent.KEYCODE_DPAD_LEFT) -1 else 1).coerceIn(TABS.indices)
                row = -1
            }
            KeyEvent.KEYCODE_DPAD_DOWN -> row = minOf(row + 1, rows.size - 1)
            KeyEvent.KEYCODE_DPAD_UP -> row = maxOf(row - 1, -1)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> rows.getOrNull(row)?.action?.invoke() ?: run { if (rows.isNotEmpty()) row = 0 }
            else -> return false
        }
        if (isOpen) stayAwhile()
        invalidate()
        return true
    }

    /** What the chosen menu item shows: some text, and the rows that can be chosen. */
    private fun panel(): Panel = when (TABS[tab]) {
        "Info" -> showOn(channel.key).let { show ->
            if (show == null) Panel("There is no guide information for this channel right now.", emptyList())
            else Panel(show.describe(), listOfNotNull(show.itemId?.let { id -> Row("More Info", link = true) { close(); onMoreInfo(id) } }))
        }
        "CC" ->
            if (captions.isEmpty()) Panel("This channel has no closed captions right now.", emptyList())
            else Panel(null, listOf(trackRow(Track("Off", captions.none { it.chosen }, captionsOff))) + captions.map(::trackRow))
        "Last 4" -> saved.recent.filter { it.key != channel.key }.take(4).map(::channelRow).let {
            Panel(if (it.isEmpty()) "The last channels you watch show up here." else null, it)
        }
        "Favorites" -> {
            val others = saved.favorites.filter { it.key != channel.key }
            val toggle = if (others.size == saved.favorites.size) "Add ${label(channel)} to Favorites" else "Remove ${label(channel)} from Favorites"
            Panel(null, listOf(Row(toggle) { saved.toggleFavorite(channel) }) + others.map(::channelRow))
        }
        else ->
            if (audio.size < 2) Panel("This channel has one audio track.", emptyList())
            else Panel(null, audio.map(::trackRow))
    }

    private fun trackRow(track: Track) = Row(track.name + if (track.chosen) "  ✓" else "") { track.choose() }

    /** "2 Northwave" */
    private fun label(channel: Channel) = known[channel.key]?.let { listOfNotNull(it.number, it.name).joinToString(" ") } ?: channel.title

    private fun channelRow(channel: Channel) =
        Row(listOfNotNull(label(channel), showOn(channel.key)?.title).joinToString("   |   ")) { close(); onTune(channel) }

    // --- Looks: drawn on a 1920x1080 screen, scaled to fit ---

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
    private val shade = Paint().apply {
        shader = LinearGradient(0f, 0f, 0f, 640f, intArrayOf(0xF5071A4C.toInt(), 0xEB0A2463.toInt(), 0x990A2463.toInt(), 0x000A2463), floatArrayOf(0f, .42f, .6f, 1f), Shader.TileMode.CLAMP)
    }
    private val regular = TextPaint(Paint.ANTI_ALIAS_FLAG)
    private val bold = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }

    private fun Canvas.rect(x: Float, y: Float, w: Float, h: Float, color: Int) {
        fill.color = color
        drawRect(x, y, x + w, y + h, fill)
    }

    /** One line around the middle line y, cut off with "…" at w. Returns how wide it came out. */
    private fun Canvas.line(text: String, x: Float, y: Float, w: Float, size: Float, color: Int = WHITE, paint: TextPaint = regular, right: Boolean = false): Float {
        paint.textSize = size
        paint.color = color
        val shown = TextUtils.ellipsize(text, paint, w, TextUtils.TruncateAt.END).toString()
        val width = paint.measureText(shown)
        drawText(shown, if (right) x + w - width else x, y - (paint.ascent() + paint.descent()) / 2, paint)
        return width
    }

    override fun onDraw(canvas: Canvas) {
        canvas.scale(width / 1920f, height / 1080f)
        canvas.drawRect(0f, 0f, 1920f, 640f, shade)

        val now = known[channel.key]
        val show = showOn(channel.key)
        val brand = canvas.line("LINEUP", LEFT, 83f, 200f, 30f, paint = bold)
        canvas.line("|  " + clock(System.currentTimeMillis()), LEFT + brand + 22, 83f, 220f, 30f)
        canvas.line(show?.title ?: channel.title, 540f, 82f, 900f, 46f)
        if (show != null) {
            val times = "${clock(show.start)} – ${clock(show.stop)}"
            canvas.line(listOfNotNull(times, show.rating, show.categories.take(3).joinToString(", ").ifEmpty { null }).joinToString("  |  "), 540f, 138f, 900f, 30f, SOFT)
        }
        now?.number?.let { canvas.line(it, 1440f, 154f, 140f, 40f, paint = bold, right = true) }
        val image = logo
        if (image != null) {
            val scale = minOf(LOGO.width() / image.width, LOGO.height() / image.height)
            val w = image.width * scale / 2
            val h = image.height * scale / 2
            canvas.drawBitmap(image, null, RectF(LOGO.centerX() - w, LOGO.centerY() - h, LOGO.centerX() + w, LOGO.centerY() + h), smooth)
        } else {
            canvas.line(now?.name ?: channel.title, LOGO.left, 154f, LOGO.width(), 32f, paint = bold)
        }
        if (isOpen) drawMenu(canvas)
    }

    private fun drawMenu(canvas: Canvas) {
        canvas.rect(LEFT, 248f, RIGHT - LEFT, 3f, 0xB06FA8FF.toInt())
        regular.textSize = 36f
        val widths = TABS.map { regular.measureText(it) }
        val gap = (RIGHT - LEFT - widths.sum()) / (TABS.size - 1)
        var x = LEFT
        var center = 0f
        TABS.forEachIndexed { i, name ->
            canvas.line(name, x, 300f, widths[i] + 1, 36f, if (i == tab) WHITE else SOFT)
            if (i == tab) {
                center = x + widths[i] / 2
                if (row < 0) canvas.rect(x, 328f, widths[i], 5f, UNDERLINE)
            }
            x += widths[i] + gap
        }

        val panel = panel()
        row = row.coerceAtMost(panel.rows.size - 1)
        val left = (center - PANEL_W / 2).coerceIn(LEFT, RIGHT - PANEL_W)
        val inside = PANEL_W - 2 * PAD
        val text = panel.text?.let {
            regular.textSize = 32f
            StaticLayout.Builder.obtain(it, 0, it.length, regular, inside.toInt())
                .setAlignment(Layout.Alignment.ALIGN_NORMAL).setLineSpacing(0f, 1.2f).setMaxLines(6).setEllipsize(TextUtils.TruncateAt.END).build()
        }
        val rows = panel.rows.drop((row - MAX_ROWS + 1).coerceAtLeast(0)).take(MAX_ROWS)
        val ruled = text != null && rows.isNotEmpty()
        var y = PANEL_Y + if (text != null) 28 + text.height + 24 + (if (ruled) 8 else 0) else 24
        canvas.rect(left, PANEL_Y, PANEL_W, y + rows.size * ROW_H + 20 - PANEL_Y, 0xE80A1F56.toInt())
        canvas.rect(left, PANEL_Y, PANEL_W, 3f, EDGE)
        drawCaret(canvas, (center - 30).coerceIn(left, left + PANEL_W - 60))
        if (text != null) {
            canvas.save()
            canvas.translate(left + PAD, PANEL_Y + 28)
            regular.color = WHITE
            text.draw(canvas)
            canvas.restore()
        }
        if (ruled) canvas.rect(left + PAD, y - 14, inside, 2f, 0x996FA8FF.toInt())
        for (item in rows) {
            val focused = item === panel.rows.getOrNull(row)
            if (focused && !item.link) canvas.rect(left + PAD - 16, y, inside + 32, ROW_H, FOCUS)
            val w = canvas.line(item.text, left + PAD, y + ROW_H / 2, inside, 32f)
            if (focused && item.link) canvas.rect(left + PAD, y + ROW_H - 9, w, 5f, UNDERLINE)
            y += ROW_H
        }
    }

    private fun drawCaret(canvas: Canvas, x: Float) {
        val path = Path().apply { moveTo(x, PANEL_Y + 2); lineTo(x + 30, PANEL_Y - 18); lineTo(x + 60, PANEL_Y + 2) }
        fill.color = 0xFF0A1F56.toInt()
        canvas.drawPath(path, fill)
        fill.color = EDGE
        fill.style = Paint.Style.STROKE
        fill.strokeWidth = 3f
        canvas.drawPath(path, fill)
        fill.style = Paint.Style.FILL
    }

    /** "7:30p", the guide's clock style. */
    private fun clock(time: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = time }
        val hour = c.get(Calendar.HOUR).let { if (it == 0) 12 else it }
        return "%d:%02d%s".format(hour, c.get(Calendar.MINUTE), if (c.get(Calendar.AM_PM) == Calendar.AM) "a" else "p")
    }

    private companion object {
        val TABS = listOf("Info", "CC", "Last 4", "Favorites", "Audio")
        const val LEFT = 72f
        const val RIGHT = 1848f
        const val PANEL_Y = 368f
        const val PANEL_W = 1260f
        const val PAD = 36f
        const val ROW_H = 60f
        const val MAX_ROWS = 6
        val LOGO = RectF(1598f, 116f, 1848f, 192f)
        const val WHITE = -1
        val SOFT = 0xFFDBE7FF.toInt()
        val EDGE = 0xFF8FC0FF.toInt()
        val UNDERLINE = 0xFF6FB4FF.toInt()
        val FOCUS = 0xFF2F6FD6.toInt()
    }
}
