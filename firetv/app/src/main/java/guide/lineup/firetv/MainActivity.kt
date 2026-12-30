package guide.lineup.firetv

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import org.json.JSONObject

/** Shows the guide from the Lineup server, and hands full-screen video to [PlayerActivity]. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var error: View
    private var server: String? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = findViewById(R.id.web)
        error = findViewById(R.id.error)
        findViewById<View>(R.id.retry).setOnClickListener { load() }
        findViewById<View>(R.id.change_server).setOnClickListener { chooseServer() }

        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // the live preview starts by itself
            useWideViewPort = true // honour the page's viewport width
            loadWithOverviewMode = true
            textZoom = 100
        }
        web.addJavascriptInterface(Bridge(), "LineupNative")
        web.webViewClient = Client()
        web.webChromeClient = object : WebChromeClient() {
            /** Nothing, instead of a big grey play icon while the preview loads. */
            override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
        }

        server = Server.load(this)
        if (server == null) chooseServer() else load()
    }

    private fun load() {
        error.visibility = View.GONE
        web.visibility = View.VISIBLE
        web.requestFocus()
        web.loadUrl("$server/")
    }

    private fun showError() {
        findViewById<TextView>(R.id.error_text).text = getString(R.string.load_failed, server)
        web.visibility = View.INVISIBLE
        error.visibility = View.VISIBLE
        findViewById<View>(R.id.retry).requestFocus()
    }

    private fun chooseServer() = startActivityForResult(Intent(this, ServerActivity::class.java), REQUEST_SERVER)

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        when (requestCode) {
            REQUEST_SERVER -> {
                if (resultCode == RESULT_OK) {
                    server = Server.load(this)
                    load()
                } else if (server == null) {
                    finish()
                }
            }
            REQUEST_PLAYER -> {
                val detail = JSONObject()
                    .put("channel", data?.getStringExtra(PlayerActivity.CHANNEL))
                    .put("item", data?.getStringExtra(PlayerActivity.ITEM))
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('lineup-player-closed', {detail: $detail}))", null)
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        when (event.keyCode) {
            KeyEvent.KEYCODE_MENU -> {
                if (event.action == KeyEvent.ACTION_UP) chooseServer()
                return true
            }
            KeyEvent.KEYCODE_BACK -> if (web.visibility == View.VISIBLE) {
                if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) goBack()
                return true
            }
            // The page listens for Enter, which is what a keyboard's OK is.
            KeyEvent.KEYCODE_DPAD_CENTER -> if (web.visibility == View.VISIBLE) {
                return super.dispatchKeyEvent(
                    KeyEvent(event.downTime, event.eventTime, event.action, KeyEvent.KEYCODE_ENTER, event.repeatCount),
                )
            }
        }
        return super.dispatchKeyEvent(event)
    }

    /** Back is Escape in the page. If the page has nowhere to go back to, leave the app. */
    private fun goBack() = web.evaluateJavascript(
        "window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}))",
    ) { unhandled -> if (unhandled != "false") finish() }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    private inner class Bridge {
        /** Called by the page on a background thread. */
        @JavascriptInterface
        fun play(url: String, kind: String, title: String) = runOnUiThread {
            val base = server ?: return@runOnUiThread
            val absolute = if (url.startsWith("/")) base + url else url
            if (!Server.owns(base, absolute)) return@runOnUiThread
            startActivityForResult(PlayerActivity.intent(this@MainActivity, absolute, kind, title), REQUEST_PLAYER)
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
            !Server.owns(server.orEmpty(), request.url.toString())

        override fun onReceivedError(view: WebView, request: WebResourceRequest, e: WebResourceError) {
            if (request.isForMainFrame) showError()
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) showError()
        }

        /** A stick can run out of memory and kill the page. Start over instead of crashing. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private companion object {
        const val REQUEST_SERVER = 1
        const val REQUEST_PLAYER = 2
    }
}
