package guide.lineup.firetv

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.WindowManager
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.AudioAttributes
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.ui.PlayerView
import java.util.Locale

/** Full-screen playback of a live channel ("ts") or a library title ("hls") with the device's own decoders. */
@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {
    private lateinit var view: PlayerView
    private lateinit var title: TextView
    private lateinit var status: TextView
    private lateinit var banner: InfoBanner
    private val handler = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null
    private var retries = 0
    private var started = false // whether this connection has shown any video
    private var position = 0L
    private var pausedAt = 0L
    private var usedKey = KeyEvent.KEYCODE_UNKNOWN
    private var audioChoice: TrackSelectionOverride? = null
    private val prefs by lazy { getSharedPreferences("lineup", MODE_PRIVATE) }
    private val live get() = intent.getStringExtra(KIND) == "ts"

    // The channel that is on: the one the guide asked for, until another is picked in the banner.
    private lateinit var url: String
    private val server get() = url.substringBefore(LIVE_PATH)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_player)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        view = findViewById(R.id.player)
        title = findViewById(R.id.title)
        status = findViewById(R.id.status)
        position = savedInstanceState?.getLong(POSITION) ?: 0L

        url = savedInstanceState?.getString(URL) ?: intent.getStringExtra(URL).orEmpty()
        title.text = savedInstanceState?.getString(TITLE) ?: intent.getStringExtra(TITLE)
        banner = findViewById(R.id.banner)
        if (live) {
            // Nothing to seek in a live channel, so there is a banner about it instead.
            view.useController = false
            banner.onTune = ::tune
            banner.onMoreInfo = { id -> setResult(RESULT_OK, result().putExtra(ITEM, id)); finish() }
            banner.captionsOff = { setCaptions(null) }
            banner.setChannel(server, channel())
            banner.showBar()
        } else {
            view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { title.visibility = it })
            view.setShowNextButton(false)
            view.setShowPreviousButton(false)
        }
    }

    override fun onStart() {
        super.onStart()
        retries = 0
        start()
    }

    override fun onStop() {
        release()
        handler.removeCallbacksAndMessages(null)
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putLong(POSITION, player?.currentPosition ?: position)
        outState.putString(URL, url)
        outState.putString(TITLE, title.text.toString())
    }

    private fun channel() = Channel(Uri.decode(url.substringAfter(LIVE_PATH)), title.text.toString())

    /** Tells the guide which channel is on now. */
    private fun result() = Intent().putExtra(CHANNEL, channel().key)

    private fun tune(channel: Channel) {
        url = server + LIVE_PATH + Uri.encode(channel.key)
        title.text = channel.title
        setResult(RESULT_OK, result())
        audioChoice = null
        handler.removeCallbacksAndMessages(null)
        retries = 0
        banner.setChannel(server, channel)
        banner.showBar()
        start()
    }

    /** rejoin skips the recent video the server would send again, in case playback got stuck on it. */
    private fun start(rejoin: Boolean = false) {
        release()
        started = false
        if (live && retries == 0) status.setText(R.string.tuning)
        val load = DefaultLoadControl.Builder()
            .setBufferDurationsMs(30_000, 60_000, if (live) 4_000 else 2_500, 8_000)
            .build()
        val item = MediaItem.Builder()
            .setUri(url + if (live && rejoin) "?fresh=1" else "")
            .apply { if (!live) setMimeType(MimeTypes.APPLICATION_M3U8) }
            .build()
        // Broadcast captions travel inside the picture, and most streams don't announce them.
        val extractors = DefaultExtractorsFactory().setTsSubtitleFormats(listOf(BROADCAST_CAPTIONS))
        val source = DefaultDataSource.Factory(this, DefaultHttpDataSource.Factory().setReadTimeoutMs(60_000))
        player = ExoPlayer.Builder(this)
            .setLoadControl(load)
            // The server keeps trying a slow channel for 45 seconds, so wait for it instead of starting over.
            .setMediaSourceFactory(if (live) DefaultMediaSourceFactory(source, extractors) else DefaultMediaSourceFactory(source))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .build()
            .also {
                view.player = it
                it.addListener(events)
                if (live) {
                    val choices = it.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, !prefs.getBoolean(CAPTIONS, false))
                    audioChoice?.let(choices::addOverride)
                    it.trackSelectionParameters = choices.build()
                }
                it.setMediaItem(item, position)
                it.playWhenReady = true
                it.prepare()
            }
    }

    private fun release() {
        player?.let {
            if (!live) position = it.currentPosition
            // A slow release is reported as a playback error, which must not start a retry.
            it.removeListener(events)
            it.release()
        }
        player = null
        view.player = null
    }

    private fun retry() {
        if (retries >= MAX_RETRIES) return status.setText(R.string.no_signal)
        status.setText(R.string.reconnecting)
        handler.postDelayed({ start(rejoin = true) }, minOf(1000L shl retries, 8000L))
        retries++
    }

    private val events = object : Player.Listener {
        override fun onPlaybackStateChanged(state: Int) {
            handler.removeCallbacks(stalled)
            when (state) {
                Player.STATE_READY -> {
                    started = true
                    status.text = null
                    // Only a stream that keeps going has recovered.
                    handler.postDelayed({ if (player?.isPlaying == true) retries = 0 }, 10_000)
                }
                Player.STATE_BUFFERING -> if (live) handler.postDelayed(stalled, if (started) STALL_MS else START_MS)
                Player.STATE_ENDED -> if (live) retry() else finish()
            }
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (live) offerTracks(tracks)
        }

        override fun onPlayerError(error: PlaybackException) {
            handler.removeCallbacks(stalled)
            retry()
        }
    }

    private val stalled = Runnable { retry() }

    // --- Captions and audio of a live channel ---

    private fun offerTracks(tracks: Tracks) {
        val captions = tracks.playable(C.TRACK_TYPE_TEXT)
        val wanted = prefs.getBoolean(CAPTIONS, false)
        // With captions on, a new channel starts with its first ones.
        if (wanted && captions.isNotEmpty() && captions.none { (group, i) -> group.isTrackSelected(i) }) return setCaptions(captions[0])
        banner.captions = captions.mapIndexed { n, track ->
            val (group, i) = track
            InfoBanner.Track(name(group.getTrackFormat(i), if (captions.size == 1) "On" else "Captions ${n + 1}"), wanted && group.isTrackSelected(i)) { setCaptions(track) }
        }
        banner.audio = tracks.playable(C.TRACK_TYPE_AUDIO).mapIndexed { n, (group, i) ->
            InfoBanner.Track(name(group.getTrackFormat(i), "Audio ${n + 1}"), group.isTrackSelected(i)) {
                audioChoice = TrackSelectionOverride(group.mediaTrackGroup, i)
                choose { setOverrideForType(audioChoice!!) }
            }
        }
        banner.invalidate()
    }

    private fun Tracks.playable(type: Int): List<Pair<Tracks.Group, Int>> =
        groups.filter { it.type == type }.flatMap { group -> (0 until group.length).filter(group::isTrackSupported).map { group to it } }

    private fun name(format: Format, otherwise: String): String =
        format.label ?: format.language?.takeIf { it != C.LANGUAGE_UNDETERMINED }?.let { Locale.forLanguageTag(it).displayLanguage } ?: otherwise

    /** Stays the way it is set for other channels too. */
    private fun setCaptions(track: Pair<Tracks.Group, Int>?) {
        prefs.edit().putBoolean(CAPTIONS, track != null).apply()
        choose {
            setTrackTypeDisabled(C.TRACK_TYPE_TEXT, track == null)
            track?.let { (group, i) -> setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, i)) }
        }
    }

    private fun choose(change: TrackSelectionParameters.Builder.() -> Unit) {
        val p = player ?: return
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().apply(change).build()
    }

    // --- Keys ---

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (live && banner.isOpen && event.action == KeyEvent.ACTION_DOWN && banner.handleKey(event.keyCode)) {
            usedKey = event.keyCode
            return true
        }
        // The banner may have closed on the way down, but the way up still belongs to it.
        if (event.action == KeyEvent.ACTION_UP && event.keyCode == usedKey) {
            usedKey = KeyEvent.KEYCODE_UNKNOWN
            return true
        }
        if (event.keyCode == KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event)
        if (!live) return view.dispatchKeyEvent(event) || super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> togglePause()
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (retries >= MAX_RETRIES) { retries = 0; retry() } else banner.openMenu()
            else -> return super.dispatchKeyEvent(event)
        }
        return super.dispatchKeyEvent(event)
    }

    private fun togglePause() {
        val p = player ?: return
        if (p.isPlaying) {
            p.pause()
            pausedAt = System.currentTimeMillis()
        } else if (System.currentTimeMillis() - pausedAt > REJOIN_MS) {
            start(rejoin = true) // the buffer is stale and the server may have hung up, so rejoin live
        } else {
            p.play()
        }
        banner.showBar()
    }

    companion object {
        private const val URL = "url"
        private const val KIND = "kind"
        private const val TITLE = "title"
        private const val POSITION = "position"
        private const val CAPTIONS = "captions"
        private const val LIVE_PATH = "/api/live/"
        private val BROADCAST_CAPTIONS = Format.Builder().setSampleMimeType(MimeTypes.APPLICATION_CEA608).setAccessibilityChannel(1).build()

        /** In the result: the channel that was on last, and the title to open the page of. */
        const val CHANNEL = "channel"
        const val ITEM = "item"
        private const val MAX_RETRIES = 5
        private const val STALL_MS = 20_000L
        private const val START_MS = 60_000L
        private const val REJOIN_MS = 20_000L

        fun intent(context: Context, url: String, kind: String, title: String): Intent =
            Intent(context, PlayerActivity::class.java).putExtra(URL, url).putExtra(KIND, kind).putExtra(TITLE, title)
    }
}
