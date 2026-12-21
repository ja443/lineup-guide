package guide.lineup.firetv

import android.app.Activity
import android.os.Bundle
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Asks for the Lineup server's address and saves it once the server answers. */
class ServerActivity : Activity() {
    private lateinit var address: EditText
    private lateinit var connect: Button
    private lateinit var message: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_server)
        address = findViewById(R.id.address)
        connect = findViewById(R.id.connect)
        message = findViewById(R.id.message)

        if (savedInstanceState == null) address.setText(Server.load(this)?.removePrefix("http://"))
        address.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_GO).also { if (it) check() }
        }
        connect.setOnClickListener { check() }
    }

    private fun check() {
        val url = Server.parse(address.text.toString())
            ?: return message.setText(R.string.server_invalid)
        connect.isEnabled = false
        message.setText(R.string.server_checking)
        thread {
            val problem = probe(url)
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                connect.isEnabled = true
                if (problem == null) {
                    Server.save(this, url)
                    setResult(RESULT_OK)
                    finish()
                } else {
                    message.text = getString(R.string.server_unreachable, url, problem)
                }
            }
        }
    }

    /** Null if a Lineup server answers at url, otherwise what went wrong. */
    private fun probe(url: String): String? = try {
        val connection = URL("$url/api/status").openConnection() as HttpURLConnection
        connection.connectTimeout = 5000
        connection.readTimeout = 5000
        try {
            when {
                connection.responseCode != 200 -> "HTTP ${connection.responseCode}"
                !connection.inputStream.bufferedReader().readText().contains("\"channels\"") -> "something else is running there"
                else -> null
            }
        } finally {
            connection.disconnect()
        }
    } catch (e: Exception) {
        e.message ?: e.javaClass.simpleName
    }
}
