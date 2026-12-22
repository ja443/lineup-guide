package guide.lineup.firetv

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView

/** Full-screen playback of a live channel ("ts") or a library title ("hls") with the device's own decoders. */
@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {
    private lateinit var view: PlayerView
    private lateinit var title: TextView
    private lateinit var status: TextView
    private val handler = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null
    private var retries = 0
    private var started = false // whether this connection has shown any video
    private var position = 0L
    private var pausedAt = 0L
    private val live get() = intent.getStringExtra(KIND) == "ts"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_player)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        view = findViewById(R.id.player)
        title = findViewById(R.id.title)
        status = findViewById(R.id.status)
        position = savedInstanceState?.getLong(POSITION) ?: 0L

        title.text = intent.getStringExtra(TITLE)
        if (live) {
            // Nothing to seek in a live channel, so show just its name for a moment.
            view.useController = false
            showTitle()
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
            .setUri(intent.getStringExtra(URL) + if (live && rejoin) "?fresh=1" else "")
            .apply { if (!live) setMimeType(MimeTypes.APPLICATION_M3U8) }
            .build()
        player = ExoPlayer.Builder(this)
            .setLoadControl(load)
            // The server keeps trying a slow channel for 45 seconds, so wait for it instead of starting over.
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(this, DefaultHttpDataSource.Factory().setReadTimeoutMs(60_000))))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .build()
            .also {
                view.player = it
                it.addListener(events)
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

        override fun onPlayerError(error: PlaybackException) {
            handler.removeCallbacks(stalled)
            retry()
        }
    }

    private val stalled = Runnable { retry() }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event)
        if (!live) return view.dispatchKeyEvent(event) || super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> togglePause()
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> if (retries >= MAX_RETRIES) { retries = 0; retry() } else showTitle()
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
        showTitle()
    }

    private val hideTitle = Runnable { title.visibility = View.GONE }

    private fun showTitle() {
        title.visibility = View.VISIBLE
        handler.removeCallbacks(hideTitle)
        handler.postDelayed(hideTitle, 4000)
    }

    companion object {
        private const val URL = "url"
        private const val KIND = "kind"
        private const val TITLE = "title"
        private const val POSITION = "position"
        private const val MAX_RETRIES = 5
        private const val STALL_MS = 20_000L
        private const val START_MS = 60_000L
        private const val REJOIN_MS = 20_000L

        fun intent(context: Context, url: String, kind: String, title: String): Intent =
            Intent(context, PlayerActivity::class.java).putExtra(URL, url).putExtra(KIND, kind).putExtra(TITLE, title)
    }
}
